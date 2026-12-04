package com.localai

import android.animation.ValueAnimator
import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.ClipData
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.pdf.PdfRenderer
import android.media.ExifInterface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.PowerManager
import android.provider.OpenableColumns
import android.provider.MediaStore
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import androidx.core.graphics.PathParser
import androidx.core.content.FileProvider
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.uimanager.annotations.ReactProp
import com.googlecode.tesseract.android.TessBaseAPI
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.InetAddress
import java.net.Proxy
import java.net.UnknownHostException
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.hypot
import kotlin.math.max
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

private const val MAX_BYTES = 5 * 1024 * 1024
private const val CHOOSE_DOCUMENT = 18412
private const val CHOOSE_PHOTO = 18413
private const val CHOOSE_VISION_PHOTO = 18414
private const val CAPTURE_VISION_PHOTO = 18415
private const val IMD_INDEX = "https://mausam.imd.gov.in/responsive/all_india_forcast_bulletin.php"

class VerdantMediaPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(VerdantMedia(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(VerdantSymbolViewManager(), VerdantMarkViewManager(), VerdantGlassViewManager())
}

private class VerdantMedia(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val worker = Executors.newSingleThreadExecutor()
  private val mainHandler = Handler(Looper.getMainLooper())
  private var documentPicker: Promise? = null
  private var photoPicker: Promise? = null
  private var visionPicker: Promise? = null
  private var cameraFile: File? = null
  private val voice = VerdantVoice(context)
  private var activeWaveView: ThemeWaveOverlayView? = null

  private val publicClient = OkHttpClient.Builder()
    .proxy(Proxy.NO_PROXY)
    .followRedirects(false)
    .followSslRedirects(false)
    .callTimeout(15, TimeUnit.SECONDS)
    .dns(object : Dns {
      override fun lookup(hostname: String): List<InetAddress> {
        val addresses = Dns.SYSTEM.lookup(hostname)
        if (addresses.isEmpty() || addresses.any { !publicAddress(it) }) throw UnknownHostException("Non-public address")
        return addresses
      }
    }).build()

  init {
    context.addActivityEventListener(object : BaseActivityEventListener() {
      override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == CHOOSE_VISION_PHOTO || requestCode == CAPTURE_VISION_PHOTO) {
          val promise = visionPicker ?: return
          visionPicker = null
          val capture = cameraFile
          cameraFile = null
          val uri = data?.data
          if (resultCode != Activity.RESULT_OK || (capture == null && uri == null)) {
            capture?.delete()
            promise.resolve(null)
            return
          }
          worker.execute {
            try {
              val bmp = decodePhoto {
                capture?.inputStream() ?: context.contentResolver.openInputStream(requireNotNull(uri))
              }
              val out = File(context.cacheDir, "verdant-vision-${UUID.randomUUID()}.jpg")
              try {
                out.outputStream().use { stream -> check(bmp.compress(Bitmap.CompressFormat.JPEG, 84, stream)) }
                promise.resolve(out.absolutePath)
              } catch (error: Exception) {
                out.delete()
                throw error
              } finally { bmp.recycle() }
            } catch (failure: Exception) {
              promise.reject("vision_photo", failure.message, failure)
            } finally {
              capture?.delete()
            }
          }
          return
        }
        if (requestCode == CHOOSE_PHOTO) {
          val promise = photoPicker ?: return
          photoPicker = null
          val uri = data?.data
          if (resultCode != Activity.RESULT_OK || uri == null) { promise.resolve(null); return }
          worker.execute {
            try {
              val resolver = context.contentResolver
              val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
              resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
              val dimension = maxOf(options.outWidth, options.outHeight)
              require(dimension > 0) { "This photo could not be sampled." }
              options.inJustDecodeBounds = false
              options.inSampleSize = 1
              while (dimension / options.inSampleSize > 64) options.inSampleSize *= 2
              val image = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
                ?: error("This photo could not be sampled.")
              try {
                var red = 0; var green = 0; var blue = 0; var total = 0
                for (y in 0 until image.height) for (x in 0 until image.width) {
                  val pixel = image.getPixel(x, y)
                  if (Color.alpha(pixel) < 240) continue
                  val r = Color.red(pixel); val g = Color.green(pixel); val b = Color.blue(pixel)
                  val weight = 1 + (maxOf(r, g, b) - minOf(r, g, b)) / 12
                  red += r * weight; green += g * weight; blue += b * weight; total += weight
                }
                require(total > 0) { "No opaque color was found." }
                promise.resolve("#%02X%02X%02X".format(red / total, green / total, blue / total))
              } finally { image.recycle() }
            } catch (failure: Exception) { promise.reject("photo_sample", failure.message, failure) }
          }
          return
        }
        if (requestCode != CHOOSE_DOCUMENT) return
        val promise = documentPicker ?: return
        documentPicker = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) {
          promise.resolve(null)
          return
        }
        worker.execute {
          try {
            val resolver = context.contentResolver
            val title = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
              if (it.moveToFirst()) it.getString(0) else null
            } ?: "Document"
            val document = resolver.openInputStream(uri)?.use { bounded(it) }
              ?: error("The selected document could not be read.")
            promise.resolve(stage(document, title, resolver.getType(uri)))
          } catch (failure: Exception) { promise.reject("document_import", failure.message, failure) }
        }
      }
    })
  }

  override fun getName() = "VerdantMedia"

  override fun invalidate() {
    voice.close()
    super.invalidate()
  }

  @ReactMethod
  fun hasOfflineVoice(promise: Promise) = voice.hasVoice(promise)

  @ReactMethod
  fun speakOffline(text: String, promise: Promise) = voice.speak(text, promise)

  @ReactMethod
  fun stopOfflineSpeech() = voice.stopSpeech()

  @ReactMethod
  fun startVoiceRecording(promise: Promise) = voice.startRecording(promise)

  @ReactMethod
  fun finishVoiceRecording(discard: Boolean, promise: Promise) = voice.finishRecording(discard, promise)

  @ReactMethod
  fun deviceMemoryMegabytes(promise: Promise) {
    try {
      val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
      val info = ActivityManager.MemoryInfo()
      manager?.getMemoryInfo(info)
      val mb = if (info.totalMem > 0) (info.totalMem / (1024L * 1024L)).toInt() else 4096
      promise.resolve(mb)
    } catch (_: Exception) {
      promise.resolve(4096)
    }
  }

  @ReactMethod
  fun triggerHaptic(kind: String) {
    mainHandler.post {
      val view = reactApplicationContext.currentActivity?.window?.decorView ?: return@post
      val flag = when (kind) {
        "light" -> HapticFeedbackConstants.KEYBOARD_TAP
        "medium" -> if (Build.VERSION.SDK_INT >= 23) HapticFeedbackConstants.CONTEXT_CLICK else HapticFeedbackConstants.KEYBOARD_TAP
        else -> if (Build.VERSION.SDK_INT >= 27) HapticFeedbackConstants.TEXT_HANDLE_MOVE else HapticFeedbackConstants.CLOCK_TICK
      }
      view.performHapticFeedback(flag)
    }
  }

  @ReactMethod
  fun prepareThemeWave(promise: Promise) {
    mainHandler.post {
      cleanupWave()
      val animatorScale = try {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
      } catch (_: Exception) { 1f }
      val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
      if (animatorScale == 0f || powerManager?.isPowerSaveMode == true) {
        promise.resolve(false)
        return@post
      }
      val decor = reactApplicationContext.currentActivity?.window?.decorView as? ViewGroup
      if (decor == null || decor.width <= 0 || decor.height <= 0) {
        promise.resolve(false)
        return@post
      }
      try {
        val bmp = Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        decor.draw(canvas)
        val overlay = ThemeWaveOverlayView(context, bmp)
        decor.addView(overlay, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        activeWaveView = overlay
        promise.resolve(true)
      } catch (_: Exception) {
        cleanupWave()
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun runThemeWave(x: Double, y: Double, durationMs: Double, promise: Promise) {
    mainHandler.post {
      val overlay = activeWaveView
      if (overlay == null) {
        promise.resolve(false)
        return@post
      }
      val w = overlay.width.toFloat()
      val h = overlay.height.toFloat()
      val density = context.resources.displayMetrics.density
      val cx = if (x >= 0) (x * density).toFloat() else w / 2f
      val cy = if (y >= 0) (y * density).toFloat() else h / 2f
      val maxR = hypot(max(cx, w - cx), max(cy, h - cy)) + 24f * density
      val dur = durationMs.toLong().coerceIn(180L, 650L)

      var settled = false
      fun finishWave() {
        if (settled) return
        settled = true
        if (activeWaveView === overlay) cleanupWave()
        promise.resolve(true)
      }
      overlay.startWave(cx, cy, maxR, dur) { finishWave() }
      mainHandler.postDelayed({ finishWave() }, dur + 150L)
    }
  }

  private fun cleanupWave() {
    val existing = activeWaveView ?: return
    activeWaveView = null
    existing.cancelAndRecycle()
    (existing.parent as? ViewGroup)?.removeView(existing)
  }

  @ReactMethod
  fun stageNote(text: String, title: String, promise: Promise) {
    worker.execute {
      try { promise.resolve(stage(text.toByteArray(Charsets.UTF_8), title, "text/plain")) }
      catch (failure: Exception) { promise.reject("document_note", failure.message, failure) }
    }
  }

  @ReactMethod
  fun pickVisionPhoto(promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null || visionPicker != null) {
      promise.reject("vision_photo", "The photo picker is unavailable.")
      return
    }
    visionPicker = promise
    try {
      val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        .setType("image/*").putExtra(Intent.EXTRA_LOCAL_ONLY, true)
      activity.startActivityForResult(pick, CHOOSE_VISION_PHOTO)
    } catch (failure: Exception) {
      visionPicker = null
      promise.reject("vision_photo", failure.message, failure)
    }
  }

  @ReactMethod
  fun captureVisionPhoto(promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null || visionPicker != null) {
      promise.reject("camera", "The camera is unavailable.")
      return
    }
    try {
      val directory = File(context.cacheDir, "camera")
      check(directory.isDirectory || directory.mkdirs())
      val target = File.createTempFile("verdant-camera-", ".jpg", directory)
      cameraFile = target
      visionPicker = promise
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.camera", target)
      val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
        .putExtra(MediaStore.EXTRA_OUTPUT, uri)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        .apply { clipData = ClipData.newRawUri("Camera photo", uri) }
      activity.startActivityForResult(intent, CAPTURE_VISION_PHOTO)
    } catch (failure: Exception) {
      cameraFile?.delete()
      cameraFile = null
      visionPicker = null
      promise.reject("camera", "Could not open a camera app.", failure)
    }
  }

  private fun decodePhoto(open: () -> InputStream?): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open()?.use { BitmapFactory.decodeStream(it, null, bounds) }
    val dimension = maxOf(bounds.outWidth, bounds.outHeight)
    require(dimension > 0) { "This photo could not be prepared." }
    var sample = 1
    while (dimension / sample > 1536) sample *= 2
    val orientation = runCatching {
      open()?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
    }.getOrNull()
    val bitmap = open()?.use {
      BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
    } ?: error("This photo could not be decoded.")
    val matrix = Matrix().apply {
      when (orientation) {
        ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)
        ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
        ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)
        ExifInterface.ORIENTATION_TRANSPOSE -> { postScale(-1f, 1f); postRotate(270f) }
        ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)
        ExifInterface.ORIENTATION_TRANSVERSE -> { postScale(-1f, 1f); postRotate(90f) }
        ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(270f)
        else -> return bitmap
      }
    }
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
      .also { if (it !== bitmap) bitmap.recycle() }
  }

  @ReactMethod
  fun stageVisionPhoto(path: String, title: String, promise: Promise) {
    worker.execute {
      try {
        val photo = File(path).canonicalFile
        require(photo.parentFile == context.cacheDir.canonicalFile &&
          photo.name.matches(Regex("verdant-vision-[a-fA-F0-9-]+\\.jpg"))) { "Choose a local attachment." }
        val bytes = photo.inputStream().use { bounded(it) }
        promise.resolve(stage(bytes, title, "image/jpeg"))
      } catch (failure: Exception) {
        promise.reject("photo_ocr", failure.message, failure)
      }
    }
  }

  @ReactMethod
  fun samplePhoto(promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null || photoPicker != null) {
      promise.reject("photo_picker", "The photo picker is unavailable.")
      return
    }
    photoPicker = promise
    try {
      val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        .setType("image/*").putExtra(Intent.EXTRA_LOCAL_ONLY, true)
      activity.startActivityForResult(pick, CHOOSE_PHOTO)
    } catch (failure: Exception) {
      photoPicker = null
      promise.reject("photo_picker", failure.message, failure)
    }
  }

  @ReactMethod
  fun pickDocument(promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null || documentPicker != null) {
      promise.reject("document_picker", "The document picker is unavailable.")
      return
    }
    documentPicker = promise
    try {
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("text/plain", "text/markdown", "application/pdf", "image/*", "application/octet-stream"))
        .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
      activity.startActivityForResult(intent, CHOOSE_DOCUMENT)
    } catch (failure: Exception) {
      documentPicker = null
      promise.reject("document_picker", failure.message, failure)
    }
  }

  @ReactMethod
  fun fetchDocument(address: String, promise: Promise) {
    worker.execute {
      try {
        val (bytes, url, mime) = download(address)
        promise.resolve(stage(bytes, url.pathSegments.last(), mime).apply { putString("fetchedFrom", url.toString()) })
      } catch (failure: Exception) { promise.reject("document_fetch", failure.message, failure) }
    }
  }

  @ReactMethod
  fun fetchImdIndex(promise: Promise) {
    worker.execute {
      try {
        val (bytes, url) = download(IMD_INDEX)
        require(url.toString() == IMD_INDEX && bytes.size <= 512 * 1024) { "The official IMD index changed." }
        promise.resolve(Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString())
      } catch (failure: Exception) { promise.reject("imd_index", failure.message, failure) }
    }
  }

  private fun download(address: String): Triple<ByteArray, HttpUrl, String?> {
    var url = address.toHttpUrl()
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(25)
    repeat(5) {
      requirePublicUrl(url)
      val remaining = deadline - System.nanoTime()
      require(remaining > 0) { "The document request timed out." }
      val call = publicClient.newCall(Request.Builder().url(url).get().build())
      call.timeout().timeout(minOf(remaining, TimeUnit.SECONDS.toNanos(15)), TimeUnit.NANOSECONDS)
      call.execute().use { response ->
        if (response.code in listOf(301, 302, 303, 307, 308)) {
          url = url.resolve(response.header("Location") ?: error("Missing redirect address."))
            ?: error("Invalid redirect address.")
        } else {
          require(response.code == 200) { "The document is unavailable." }
          val body = response.body ?: error("The document is empty.")
          require(body.contentLength() <= MAX_BYTES) { "The document exceeds 5 MiB." }
          val mime = body.contentType()?.let { type -> "${type.type}/${type.subtype}" }
          return Triple(bounded(body.byteStream()), url, mime)
        }
      }
    }
    error("The document source redirected too many times.")
  }

  private fun requirePublicUrl(url: HttpUrl) {
    require(url.isHttps && url.port == 443 && url.username.isEmpty() && url.password.isEmpty()
      && url.fragment == null && url.toString().length <= 2048
      && Regex("^[a-z0-9][a-z0-9.-]*\\.[a-z][a-z0-9-]*$").matches(url.host)
      && !Regex("(?:^|\\.)(localhost|local|internal|test|invalid|onion|home|lan)$").containsMatchIn(url.host)) {
      "Enter a public HTTPS document URL."
    }
  }

  private fun publicAddress(address: InetAddress): Boolean {
    if (address.isAnyLocalAddress || address.isLoopbackAddress || address.isLinkLocalAddress
      || address.isSiteLocalAddress || address.isMulticastAddress) return false
    val bytes = address.address.map { it.toInt() and 255 }
    if (bytes.size == 16) return (bytes[0] and 0xe0) == 0x20 && bytes.take(4) != listOf(0x20, 0x01, 0x0d, 0xb8)
    val a = bytes[0]
    val b = bytes[1]
    return a != 0 && a < 224 && !(a == 100 && b in 64..127)
      && !(a == 192 && b == 0) && !(a == 198 && b in 18..19)
  }

  private fun bounded(stream: InputStream): ByteArray {
    val body = ByteArrayOutputStream()
    val buffer = ByteArray(16384)
    while (true) {
      val size = stream.read(buffer)
      if (size < 0) break
      require(body.size() + size <= MAX_BYTES) { "The document exceeds 5 MiB." }
      body.write(buffer, 0, size)
    }
    require(body.size() > 0) { "The document is empty." }
    return body.toByteArray()
  }

  private fun stage(bytes: ByteArray, title: String, mime: String?): com.facebook.react.bridge.WritableMap {
    val staged = File.createTempFile("verdant-document-", ".tmp", context.cacheDir)
    try {
      staged.writeBytes(bytes)
      val pages = Arguments.createArray()
      fun add(locator: String, text: String) {
        pages.pushMap(Arguments.createMap().apply { putString("locator", locator); putString("text", text) })
      }
      if (bytes.size >= 5 && bytes.copyOf(5).decodeToString() == "%PDF-") {
        val descriptor = ParcelFileDescriptor.open(staged, ParcelFileDescriptor.MODE_READ_ONLY)
        val renderer = try { PdfRenderer(descriptor) } catch (failure: Exception) { descriptor.close(); throw failure }
        renderer.use {
          var budget = 400000
          var scannedPages = 0
          for (index in 0 until minOf(it.pageCount, 120)) {
            val text = it.openPage(index).use { page ->
              val extracted = if (Build.VERSION.SDK_INT >= 35) {
                page.textContents.asSequence().map { item -> item.text }.joinToString("\n")
              } else ""
              if (extracted.isNotBlank() || scannedPages >= 8) extracted else {
                scannedPages++
                val scale = 1440f / maxOf(page.width, page.height)
                val bitmap = Bitmap.createBitmap(maxOf(1, (page.width * scale).toInt()),
                  maxOf(1, (page.height * scale).toInt()), Bitmap.Config.ARGB_8888)
                try {
                  bitmap.eraseColor(Color.WHITE)
                  page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                  recognize(bitmap)
                } finally { bitmap.recycle() }
              }
            }.take(budget)
            budget -= text.length
            add("Page ${index + 1}", text)
            if (budget == 0) break
          }
        }
      } else if (mime?.startsWith("image/") == true) {
        val bitmap = decodePhoto { bytes.inputStream() }
        try { add("Image text", recognize(bitmap).take(400000)) }
        finally { bitmap.recycle() }
      } else {
        val known = title.substringAfterLast('.', "").lowercase() in listOf("txt", "md", "markdown")
        require(mime != "text/html" && (known || mime == "text/plain" || mime == "text/markdown")) {
          "Choose a UTF-8 TXT, Markdown or text PDF document."
        }
        val text = Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString()
        require(!text.contains('\u0000')) { "The document is not UTF-8 text." }
        add("Text", text.take(400000))
      }
      val hash = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
      return Arguments.createMap().apply {
        putString("path", staged.absolutePath); putString("title", title); putString("sha256", hash); putArray("pages", pages)
      }
    } catch (failure: Exception) {
      staged.delete()
      throw failure
    }
  }

  private fun recognize(bitmap: Bitmap): String {
    val directory = File(context.noBackupFilesDir, "ocr")
    val trained = File(directory, "tessdata/eng.traineddata")
    if (trained.length() != 4113088L) {
      check(trained.parentFile!!.isDirectory || trained.parentFile!!.mkdirs())
      val staged = File(trained.parentFile, "eng.traineddata.partial")
      try {
        context.assets.open("tessdata/eng.traineddata").use { source ->
          staged.outputStream().use { source.copyTo(it) }
        }
        check(staged.length() == 4113088L && staged.renameTo(trained)) { "Could not prepare the bundled OCR data." }
      } finally { staged.delete() }
    }
    val recognizer = TessBaseAPI()
    return try {
      check(recognizer.init(directory.absolutePath, "eng", TessBaseAPI.OEM_LSTM_ONLY)) { "Could not start local English OCR." }
      recognizer.setImage(bitmap)
      recognizer.getUTF8Text().orEmpty()
    } finally { recognizer.recycle() }
  }
}

private class ThemeWaveOverlayView(context: Context, private var snapshot: Bitmap?) : View(context) {
  private val clipPath = Path()
  private var animator: ValueAnimator? = null
  private var cx = 0f
  private var cy = 0f
  private var radius = 0f

  init {
    isClickable = false
    isFocusable = false
  }

  fun startWave(x: Float, y: Float, maxR: Float, durationMs: Long, onDone: () -> Unit) {
    cx = x; cy = y
    animator?.cancel()
    animator = ValueAnimator.ofFloat(1f, maxR).apply {
      duration = durationMs
      interpolator = PathInterpolator(0.22f, 1f, 0.36f, 1f)
      addUpdateListener { anim ->
        radius = anim.animatedValue as Float
        invalidate()
      }
      addListener(object : android.animation.AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: android.animation.Animator) { onDone() }
        override fun onAnimationCancel(animation: android.animation.Animator) { onDone() }
      })
      start()
    }
  }

  fun cancelAndRecycle() {
    animator?.cancel()
    animator = null
    snapshot?.recycle()
    snapshot = null
  }

  override fun onDraw(canvas: Canvas) {
    val bmp = snapshot ?: return
    if (bmp.isRecycled) return
    clipPath.reset()
    clipPath.fillType = Path.FillType.EVEN_ODD
    clipPath.addRect(0f, 0f, width.toFloat(), height.toFloat(), Path.Direction.CW)
    if (radius > 0f) clipPath.addCircle(cx, cy, radius, Path.Direction.CW)
    canvas.save()
    canvas.clipPath(clipPath)
    canvas.drawBitmap(bmp, 0f, 0f, null)
    canvas.restore()
  }
}

class VerdantSymbolViewManager : SimpleViewManager<VerdantSymbolAndroidView>() {
  override fun getName() = "VerdantSymbolView"
  override fun createViewInstance(reactContext: ThemedReactContext) = VerdantSymbolAndroidView(reactContext)

  @ReactProp(name = "symbolPaths")
  fun setSymbolPaths(view: VerdantSymbolAndroidView, paths: String?) {
    view.setPaths(paths)
  }

  @ReactProp(name = "symbolColor", customType = "Color")
  fun setSymbolColor(view: VerdantSymbolAndroidView, color: Int?) {
    view.setColor(color ?: Color.WHITE)
  }

  @ReactProp(name = "weight")
  fun setWeight(view: VerdantSymbolAndroidView, weight: String?) {
    view.setWeight(weight ?: "regular")
  }
}

class VerdantSymbolAndroidView(context: Context) : View(context) {
  private val paths = mutableListOf<Path>()
  private val matrix = android.graphics.Matrix()
  private var isFill = false
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
    color = Color.WHITE
  }

  init {
    isClickable = false
    isFocusable = false
  }

  fun setPaths(raw: String?) {
    paths.clear()
    isFill = raw == "M7 7h10v10H7z"
    paint.style = if (isFill) Paint.Style.FILL else Paint.Style.STROKE
    raw?.split('|')?.forEach { d ->
      if (d.isNotBlank()) {
        try { PathParser.createPathFromPathData(d)?.let { paths.add(it) } } catch (_: Exception) {}
      }
    }
    invalidate()
  }

  fun setColor(color: Int) {
    paint.color = color
    invalidate()
  }

  fun setWeight(weight: String) {
    val factor = when (weight) {
      "semibold" -> 2.1f
      "medium" -> 1.85f
      else -> 1.65f
    }
    paint.strokeWidth = factor
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val size = minOf(width, height).toFloat()
    if (size <= 0f || paths.isEmpty()) return
    val scale = size / 24f
    matrix.reset()
    matrix.setScale(scale, scale)
    val savedWidth = paint.strokeWidth
    paint.strokeWidth = (if (savedWidth > 0f) savedWidth else 1.65f) * scale
    for (p in paths) {
      val transformed = Path(p)
      transformed.transform(matrix)
      canvas.drawPath(transformed, paint)
    }
    paint.strokeWidth = savedWidth
  }
}

class VerdantMarkViewManager : SimpleViewManager<VerdantMarkAndroidView>() {
  override fun getName() = "VerdantMarkView"
  override fun createViewInstance(reactContext: ThemedReactContext) = VerdantMarkAndroidView(reactContext)

  @ReactProp(name = "primaryColor", customType = "Color")
  fun setPrimaryColor(view: VerdantMarkAndroidView, color: Int?) {
    view.primaryColor = color ?: Color.WHITE
    view.invalidate()
  }

  @ReactProp(name = "secondaryColor", customType = "Color")
  fun setSecondaryColor(view: VerdantMarkAndroidView, color: Int?) {
    view.secondaryColor = color ?: Color.GREEN
    view.invalidate()
  }
}

class VerdantMarkAndroidView(context: Context) : View(context) {
  var primaryColor: Int = Color.WHITE
  var secondaryColor: Int = Color.GREEN
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val leftRaw = PathParser.createPathFromPathData("M21 30 C31 41 41 56 49 73 C48.5 57 42 41 29 25 C24 27 22 28.5 21 30 Z")
  private val rightRaw = PathParser.createPathFromPathData("M51.5 65 C56 48 67 34 80 26 C76 43 67 57 53.5 70 C52 68 51.6 66.5 51.5 65 Z")
  private val matrix = android.graphics.Matrix()

  init {
    isClickable = false
    isFocusable = false
  }

  override fun onDraw(canvas: Canvas) {
    val size = minOf(width, height).toFloat()
    if (size <= 0f) return
    matrix.reset()
    matrix.setScale(size / 100f, size / 100f)
    leftRaw?.let {
      val p = Path(it); p.transform(matrix); paint.color = primaryColor; canvas.drawPath(p, paint)
    }
    rightRaw?.let {
      val p = Path(it); p.transform(matrix); paint.color = secondaryColor; canvas.drawPath(p, paint)
    }
  }
}

class VerdantGlassViewManager : SimpleViewManager<VerdantGlassAndroidView>() {
  override fun getName() = "VerdantGlassView"
  override fun createViewInstance(reactContext: ThemedReactContext) = VerdantGlassAndroidView(reactContext)

  @ReactProp(name = "material")
  fun setMaterial(view: VerdantGlassAndroidView, material: String?) {
    view.update(material = material ?: "frosted")
  }

  @ReactProp(name = "intensity")
  fun setIntensity(view: VerdantGlassAndroidView, intensity: String?) {
    view.update(intensity = intensity ?: "subtle")
  }

  @ReactProp(name = "isDark")
  fun setIsDark(view: VerdantGlassAndroidView, isDark: Boolean) {
    view.update(isDark = isDark)
  }

  @ReactProp(name = "cornerRadius")
  fun setCornerRadius(view: VerdantGlassAndroidView, radius: Float) {
    view.update(cornerRadius = radius)
  }

  @ReactProp(name = "fallbackColor", customType = "Color")
  fun setFallbackColor(view: VerdantGlassAndroidView, color: Int?) {
    view.update(fallbackColor = color ?: Color.TRANSPARENT)
  }

  @ReactProp(name = "glassTint", customType = "Color")
  fun setGlassTint(view: VerdantGlassAndroidView, color: Int?) {
    view.update(glassTint = color ?: Color.TRANSPARENT)
  }
}

class VerdantGlassAndroidView(context: Context) : View(context) {
  private var materialMode = "frosted"
  private var intensityMode = "subtle"
  private var darkMode = false
  private var radiusDp = 20f
  private var baseColor = Color.TRANSPARENT
  private var tintColor = Color.TRANSPARENT
  private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val rect = android.graphics.RectF()
  private val rimRect = android.graphics.RectF()
  private val density = context.resources.displayMetrics.density

  init {
    isClickable = false
    isFocusable = false
  }

  fun update(
    material: String = materialMode,
    intensity: String = intensityMode,
    isDark: Boolean = darkMode,
    cornerRadius: Float = radiusDp,
    fallbackColor: Int = baseColor,
    glassTint: Int = tintColor,
  ) {
    materialMode = material
    intensityMode = intensity
    darkMode = isDark
    radiusDp = cornerRadius
    baseColor = fallbackColor
    tintColor = glassTint
    rebuildShader()
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    rect.set(0f, 0f, w.toFloat(), h.toFloat())
    rebuildShader()
  }

  private fun blendColor(color: Int, alphaFraction: Float): Int {
    val a = (alphaFraction.coerceIn(0f, 1f) * 255f).toInt()
    return Color.argb(a, Color.red(color), Color.green(color), Color.blue(color))
  }

  private fun rebuildShader() {
    val h = height.toFloat()
    if (h <= 0f) return
    val powerSave = (context.getSystemService(Context.POWER_SERVICE) as? PowerManager)?.isPowerSaveMode == true
    if (materialMode == "solid" || powerSave) {
      fillPaint.shader = null
      fillPaint.color = if (materialMode == "solid") baseColor else blendColor(baseColor, if (darkMode) 0.86f else 0.88f)
      rimPaint.shader = null
      rimPaint.color = Color.TRANSPARENT
      return
    }
    val isOverlay = intensityMode == "overlay"
    if (materialMode == "frosted") {
      val top = blendColor(baseColor, if (isOverlay) (if (darkMode) 0.86f else 0.88f) else (if (darkMode) 0.78f else 0.82f))
      val bot = blendColor(baseColor, if (isOverlay) (if (darkMode) 0.82f else 0.84f) else (if (darkMode) 0.72f else 0.76f))
      fillPaint.shader = android.graphics.LinearGradient(0f, 0f, 0f, h, top, bot, android.graphics.Shader.TileMode.CLAMP)
      rimPaint.color = Color.argb(if (darkMode) 22 else 110, 255, 255, 255)
      rimPaint.strokeWidth = 1f * density
      return
    }
    val topHighlight = if (darkMode) {
      Color.argb(if (isOverlay) 24 else 34, 255, 255, 255)
    } else {
      Color.argb(if (isOverlay) 216 else 196, 255, 255, 255)
    }
    val midBody = blendColor(baseColor, if (isOverlay) (if (darkMode) 0.86f else 0.90f) else (if (darkMode) 0.36f else 0.44f))
    val tintBottom = if (isOverlay && tintColor != Color.TRANSPARENT) {
      blendColor(tintColor, if (darkMode) 0.88f else 0.92f)
    } else {
      blendColor(baseColor, if (isOverlay) (if (darkMode) 0.82f else 0.86f) else (if (darkMode) 0.42f else 0.50f))
    }
    fillPaint.shader = android.graphics.LinearGradient(
      0f, 0f, width.toFloat(), h,
      intArrayOf(topHighlight, midBody, tintBottom),
      floatArrayOf(0f, 0.48f, 1f),
      android.graphics.Shader.TileMode.CLAMP,
    )
    rimPaint.color = Color.argb(if (darkMode) 76 else 224, 255, 255, 255)
    rimPaint.strokeWidth = 1.25f * density
  }

  override fun onDraw(canvas: Canvas) {
    if (width <= 0 || height <= 0) return
    val r = radiusDp * density
    canvas.drawRoundRect(rect, r, r, fillPaint)
    if (rimPaint.color != Color.TRANSPARENT) {
      val inset = rimPaint.strokeWidth * 0.5f
      rimRect.set(rect)
      rimRect.inset(inset, inset)
      canvas.drawRoundRect(rimRect, (r - inset).coerceAtLeast(0f), (r - inset).coerceAtLeast(0f), rimPaint)
    }
  }
}
