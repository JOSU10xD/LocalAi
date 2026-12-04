import { NativeModules, Platform } from 'react-native';
import { hasOfflineVoice, removeRecording, speakText, stopSpeaking, transcribeRecording, voiceCapabilities } from '../src/services/voice';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { initWhisper } from 'whisper.rn/index';

jest.mock('whisper.rn/index', () => ({ initWhisper: jest.fn() }));

const originalOS = Platform.OS;
const originalMedia = NativeModules.VerdantMedia;

afterEach(() => {
  Object.assign(Platform, { OS: originalOS });
  NativeModules.VerdantMedia = originalMedia;
  jest.clearAllMocks();
});

it('keeps browser recognition and playback unavailable even when a bridge is present', async () => {
  Object.assign(Platform, { OS: 'web' });
  const speakOffline = jest.fn();
  NativeModules.VerdantMedia = { speakOffline };
  expect(voiceCapabilities()).toMatchObject({ sttSupported: false, ttsSupported: false });
  await expect(speakText('Private reply')).resolves.toBe(false);
  expect(speakOffline).not.toHaveBeenCalled();
});

it('uses the native speech bridge for playback and cancellation', async () => {
  NativeModules.VerdantMedia = {
    hasOfflineVoice: jest.fn().mockResolvedValue(true),
    speakOffline: jest.fn().mockResolvedValue(true),
    stopOfflineSpeech: jest.fn(),
  };
  await expect(hasOfflineVoice()).resolves.toBe(true);
  await expect(speakText('**Private reply**')).resolves.toBe(true);
  expect(NativeModules.VerdantMedia.speakOffline).toHaveBeenCalledWith('Private reply');
  stopSpeaking();
  expect(NativeModules.VerdantMedia.stopOfflineSpeech).toHaveBeenCalledTimes(1);
});

it('stops queuing reply segments when playback is cancelled', async () => {
  let complete!: (success: boolean) => void;
  const speakOffline = jest.fn().mockReturnValue(new Promise<boolean>(resolve => { complete = resolve; }));
  NativeModules.VerdantMedia = { speakOffline, stopOfflineSpeech: jest.fn() };
  const playback = speakText('An offline reply with several words. '.repeat(150));
  stopSpeaking();
  complete(true);
  await expect(playback).resolves.toBe(false);
  expect(speakOffline).toHaveBeenCalledTimes(1);
  expect(speakOffline.mock.calls[0][0].length).toBeLessThanOrEqual(2400);
});

it('aborts an in-flight Whisper job, releases the context and limits cleanup to recording files', async () => {
  const stop = jest.fn().mockResolvedValue(undefined);
  const release = jest.fn().mockResolvedValue(undefined);
  let finish!: (value: { result: string; isAborted: boolean }) => void;
  const promise = new Promise<{ result: string; isAborted: boolean }>(resolve => { finish = resolve; });
  const transcribe = jest.fn().mockReturnValue({ stop, promise });
  jest.mocked(initWhisper).mockResolvedValue({ transcribe, release } as unknown as Awaited<ReturnType<typeof initWhisper>>);
  const signal = new AbortController();
  const path = '/cache/verdant-recording-abcd-1234.wav';
  const processing = transcribeRecording(path, '/models/ggml-tiny.bin', signal.signal);
  await Promise.resolve();
  signal.abort();
  finish({ result: 'Discard this', isAborted: true });
  await expect(processing).resolves.toBe('');
  expect(stop).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
  jest.mocked(ReactNativeBlobUtil.fs.unlink).mockResolvedValue(undefined);
  await removeRecording('/user/other.wav');
  await removeRecording(path);
  expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledTimes(1);
  expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith(path);
});
