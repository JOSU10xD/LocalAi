package com.localai

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import com.facebook.react.bridge.Promise
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.Future

private const val SAMPLE_RATE = 16000
private const val MAX_AUDIO_BYTES = SAMPLE_RATE * 2 * 60

internal class VerdantVoice(private val context: Context) {
  private val main = Handler(Looper.getMainLooper())
  private val audio = Executors.newSingleThreadExecutor()
  private var engine: TextToSpeech? = null
  private var initialized = false
  private var closed = false
  private val checks = mutableListOf<(TextToSpeech?) -> Unit>()
  private var speaking: Pair<String, Promise>? = null
  private var recording: Recording? = null

  private class Recording(val file: File) {
    @Volatile var stopped = false
    @Volatile var discard = false
    lateinit var result: Future<Int>
  }

  private fun withEngine(action: (TextToSpeech?) -> Unit) {
    if (closed) { action(null); return }
    if (initialized) { action(engine); return }
    checks.add(action)
    if (engine != null) return
    try {
      engine = TextToSpeech(context) { status ->
        main.post {
          if (!closed && !initialized) settleEngine(status == TextToSpeech.SUCCESS)
        }
      }
      main.postDelayed({ if (!initialized && !closed) settleEngine(false) }, 5000)
    } catch (_: RuntimeException) {
      settleEngine(false)
    }
  }

  private fun settleEngine(success: Boolean) {
    initialized = true
    if (!success) {
      engine?.shutdown()
      engine = null
    }
    val pending = checks.toList()
    checks.clear()
    pending.forEach { it(engine) }
  }

  private fun localVoice(tts: TextToSpeech?): Voice? {
    val local = tts?.voices.orEmpty().filter {
      !it.isNetworkConnectionRequired && !it.features.orEmpty().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
    }
    val locale = Locale.getDefault()
    return local.firstOrNull { it.locale == locale } ?: local.firstOrNull { it.locale.language == locale.language }
      ?: local.firstOrNull { it.locale == Locale.US }
  }

  fun hasVoice(promise: Promise) {
    main.post { withEngine { tts -> promise.resolve(runCatching { localVoice(tts) != null }.getOrDefault(false)) } }
  }

  fun speak(text: String, promise: Promise) {
    main.post {
      withEngine { tts ->
        stopCurrentSpeech()
        try {
          val voice = localVoice(tts)
          if (tts == null || voice == null || recording != null || tts.setVoice(voice) != TextToSpeech.SUCCESS) {
            promise.resolve(false)
          } else {
            val id = UUID.randomUUID().toString()
            speaking = id to promise
            tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
              override fun onStart(utteranceId: String?) {}
              override fun onDone(utteranceId: String?) { main.post { finishSpeech(utteranceId, true) } }
              @Deprecated("Android listener requires this overload")
              override fun onError(utteranceId: String?) { main.post { finishSpeech(utteranceId, false) } }
              override fun onStop(utteranceId: String?, interrupted: Boolean) { main.post { finishSpeech(utteranceId, false) } }
            })
            if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) finishSpeech(id, false)
          }
        } catch (_: RuntimeException) {
          speaking = null
          promise.resolve(false)
        }
      }
    }
  }

  private fun finishSpeech(id: String?, success: Boolean) {
    val pending = speaking ?: return
    if (pending.first != id) return
    speaking = null
    pending.second.resolve(success)
  }

  private fun stopCurrentSpeech() {
    finishSpeech(speaking?.first, false)
    engine?.stop()
  }

  fun stopSpeech() {
    main.post { stopCurrentSpeech() }
  }

  @SuppressLint("MissingPermission")
  fun startRecording(promise: Promise) {
    main.post {
      if (closed || recording != null || context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        promise.reject("recording", "The microphone is unavailable or permission was denied.")
        return@post
      }
      stopCurrentSpeech()
      var recorder: AudioRecord? = null
      var path: File? = null
      try {
        val channel = AudioFormat.CHANNEL_IN_MONO
        val format = AudioFormat.ENCODING_PCM_16BIT
        val minimum = AudioRecord.getMinBufferSize(SAMPLE_RATE, channel, format)
        require(minimum > 0) { "This device could not open a 16 kHz microphone." }
        val mic = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE, channel, format, maxOf(minimum, 4096))
        recorder = mic
        check(mic.state == AudioRecord.STATE_INITIALIZED) { "Could not initialize the microphone." }
        val file = File(context.cacheDir, "verdant-recording-${UUID.randomUUID()}.wav")
        path = file
        val next = Recording(file)
        mic.startRecording()
        check(mic.recordingState == AudioRecord.RECORDSTATE_RECORDING) { "Could not start the microphone." }
        next.result = audio.submit<Int> { capture(next, mic) }
        recording = next
        promise.resolve(null)
      } catch (failure: Exception) {
        recorder?.release()
        path?.delete()
        promise.reject("recording", failure.message, failure)
      }
    }
  }

  private fun capture(next: Recording, mic: AudioRecord): Int {
    try {
      return RandomAccessFile(next.file, "rw").use { output ->
        output.seek(44)
        val buffer = ByteArray(4096)
        var written = 0
        while (!next.stopped && written < MAX_AUDIO_BYTES) {
          val count = mic.read(buffer, 0, minOf(buffer.size, MAX_AUDIO_BYTES - written))
          check(count > 0) { "The microphone stopped recording." }
          output.write(buffer, 0, count)
          written += count
        }
        output.seek(0)
        output.write(waveHeader(written))
        written
      }
    } finally {
      runCatching { mic.stop() }
      mic.release()
    }
  }

  fun finishRecording(discard: Boolean, promise: Promise) {
    main.post {
      val current = recording
      if (current == null) { promise.resolve(null); return@post }
      current.stopped = true
      if (discard) current.discard = true
      audio.execute {
        try {
          val bytes = current.result.get()
          if (current.discard || bytes == 0) current.file.delete()
          promise.resolve(if (current.discard || bytes == 0) null else current.file.absolutePath)
        } catch (failure: Exception) {
          current.file.delete()
          if (current.discard) promise.resolve(null) else promise.reject("recording", "Could not save the recording.", failure)
        } finally {
          main.post { if (recording === current) recording = null }
        }
      }
    }
  }

  fun close() {
    main.post {
      closed = true
      stopCurrentSpeech()
      settleEngine(false)
      recording?.let { current ->
        current.discard = true
        current.stopped = true
        audio.execute { current.file.delete() }
      }
      audio.shutdown()
    }
  }
}

private fun waveHeader(bytes: Int) = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
  .put("RIFF".toByteArray(Charsets.US_ASCII)).putInt(36 + bytes)
  .put("WAVEfmt ".toByteArray(Charsets.US_ASCII)).putInt(16)
  .putShort(1).putShort(1).putInt(SAMPLE_RATE).putInt(SAMPLE_RATE * 2).putShort(2).putShort(16)
  .put("data".toByteArray(Charsets.US_ASCII)).putInt(bytes).array()
