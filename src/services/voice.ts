import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';

type VoiceBridge = {
  hasOfflineVoice(): Promise<boolean>;
  speakOffline(text: string): Promise<boolean>;
  stopOfflineSpeech(): void;
  startVoiceRecording(): Promise<void>;
  finishVoiceRecording(discard: boolean): Promise<string | null>;
};

type WhisperBinding = {
  initWhisper(options: { filePath: string; useGpu: boolean; useCoreMLIos: boolean }): Promise<{
    transcribe(path: string, options: { language: string; maxThreads: number }): {
      stop(): Promise<void>;
      promise: Promise<{ result: string; isAborted: boolean }>;
    };
    release(): Promise<void>;
  }>;
};

function bridge(): Partial<VoiceBridge> | undefined {
  return Platform.OS === 'web' ? undefined : NativeModules.VerdantMedia;
}

export function shouldUseOcrForImage(prompt: string): boolean {
  return /\b(ocr|read|text|transcribe|scan|receipt|invoice|page|document|letter|sign|label|extract)\b/i.test(prompt)
    || /what does it say|copy the words/i.test(prompt);
}

export function voiceCapabilities() {
  const media = bridge();
  return {
    sttSupported: Boolean(media?.startVoiceRecording && media.finishVoiceRecording
      && require('whisper.rn/NativeRNWhisper').default),
    ttsSupported: Boolean(media?.hasOfflineVoice && media.speakOffline),
    gateNote: Platform.OS === 'web' ? 'Offline voice is available in the native app. Browser speech is disabled.'
      : 'Offline voice requires a build with the native speech and Whisper bindings.',
  };
}

export async function hasOfflineVoice() {
  return await bridge()?.hasOfflineVoice?.().catch(() => false) ?? false;
}

let playback = 0;

export function stopSpeaking() {
  playback += 1;
  bridge()?.stopOfflineSpeech?.();
}

export async function speakText(text: string) {
  const clean = text.replace(/[*_`#>[\]]/g, '').trim();
  const speak = bridge()?.speakOffline;
  if (!clean || !speak) return false;
  const current = ++playback;
  let offset = 0;
  while (offset < clean.length && current === playback) {
    const limit = Math.min(offset + 2400, clean.length);
    const space = clean.lastIndexOf(' ', limit);
    let end = limit < clean.length && space > offset + 1200 ? space : limit;
    if (end < clean.length && /[\uD800-\uDBFF]/.test(clean.charAt(end - 1))) end -= 1;
    if (!await speak(clean.slice(offset, end).trim())) return false;
    offset = end;
  }
  return current === playback;
}

export async function startRecording() {
  if (Platform.OS === 'android') {
    const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Microphone permission is required for offline transcription.');
  }
  const start = bridge()?.startVoiceRecording;
  if (!start) throw new Error('Local recording is unavailable in this build.');
  await start();
}

export async function finishRecording(discard: boolean) {
  return await bridge()?.finishVoiceRecording?.(discard);
}

export async function removeRecording(path: string) {
  if (/\/verdant-recording-[a-f0-9-]+\.wav$/i.test(path)) {
    await ReactNativeBlobUtil.fs.unlink(path).catch(() => {});
  }
}

export async function transcribeRecording(path: string, modelPath: string, signal: AbortSignal) {
  const { initWhisper } = require('whisper.rn/index') as WhisperBinding;
  const context = await initWhisper({ filePath: modelPath, useGpu: false, useCoreMLIos: false });
  try {
    if (signal.aborted) return '';
    const task = context.transcribe(path, { language: 'auto', maxThreads: 2 });
    const stop = () => { task.stop().catch(() => {}); };
    signal.addEventListener('abort', stop, { once: true });
    try {
      const result = await task.promise;
      return signal.aborted || result.isAborted ? '' : result.result.trim();
    } finally {
      signal.removeEventListener('abort', stop);
    }
  } finally {
    await context.release();
  }
}
