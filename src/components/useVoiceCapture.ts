import { useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { VOICE_MODELS, type VoiceModelInfo } from '../models';
import { cancelDownload, downloadModel, modelExists } from '../services/downloader';
import {
  finishRecording, removeRecording, startRecording, stopSpeaking, transcribeRecording, voiceCapabilities,
} from '../services/voice';

type Operation = {
  abort: AbortController;
  modelPath?: string;
  download?: NonNullable<VoiceModelInfo['asset']>;
  timer?: ReturnType<typeof setTimeout>;
  recording?: boolean;
};

export function useVoiceCapture(chatKey: string, onTranscript: (text: string) => void) {
  const [status, setStatus] = useState<string>();
  const [recording, setRecording] = useState(false);
  const current = useRef<Operation | null>(null);
  const capability = voiceCapabilities();

  useEffect(() => {
    setStatus(undefined);
    setRecording(false);
    function cancel() {
      const work = current.current;
      if (!work) return;
      work.abort.abort();
      if (work.timer !== undefined) clearTimeout(work.timer);
      if (work.download) cancelDownload(work.download).catch(() => {});
      if (work.recording) {
        work.recording = false;
        finishRecording(true).catch(() => {}).finally(() => {
          if (current.current === work) current.current = null;
        });
      }
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') {
        cancel();
        setRecording(false);
        setStatus(undefined);
      }
    });
    return () => { subscription.remove(); cancel(); };
  }, [chatKey]);

  const settle = (work: Operation) => {
    if (current.current !== work) return;
    current.current = null;
    if (work.timer !== undefined) clearTimeout(work.timer);
    if (!work.abort.signal.aborted) {
      setStatus(undefined);
      setRecording(false);
    }
  };

  const finish = async (work: Operation, discard = false) => {
    if (current.current !== work || !work.recording) return;
    work.recording = false;
    if (work.timer !== undefined) clearTimeout(work.timer);
    setRecording(false);
    setStatus(discard ? undefined : 'Transcribing offline…');
    if (discard) work.abort.abort();
    let audioPath: string | null | undefined;
    try {
      audioPath = await finishRecording(discard);
      if (!audioPath || !work.modelPath || work.abort.signal.aborted) return;
      const text = await transcribeRecording(audioPath, work.modelPath, work.abort.signal);
      if (work.abort.signal.aborted) return;
      if (text) onTranscript(text);
      else Alert.alert('Voice input', 'No speech was recognized.');
    } catch (error) {
      if (!work.abort.signal.aborted) Alert.alert('Voice input', error instanceof Error ? error.message : String(error));
    } finally {
      if (audioPath) await removeRecording(audioPath);
      settle(work);
    }
  };

  const start = async (work: Operation, choice: VoiceModelInfo) => {
    const asset = choice.asset;
    if (!asset || current.current !== work || work.abort.signal.aborted) { settle(work); return; }
    setStatus('Checking offline voice model…');
    try {
      const installed = await modelExists(asset);
      if (work.abort.signal.aborted) return;
      work.modelPath = installed.path;
      if (!installed.exists) {
        const approved = await new Promise<boolean>(resolve => Alert.alert(
          `Download ${choice.label}?`, `One-time model download (${choice.sizeLabel}). Recordings are transcribed on this device.`, [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Download', onPress: () => resolve(true) },
          ], { cancelable: true, onDismiss: () => resolve(false) },
        ));
        if (!approved || work.abort.signal.aborted) return;
        work.download = asset;
        setStatus('Downloading offline voice model…');
        work.modelPath = await downloadModel(asset, update => {
          if (!work.abort.signal.aborted) setStatus(`Downloading offline voice model · ${Math.round(update.fraction * 100)}%`);
        }, () => {});
        work.download = undefined;
      }
      if (work.abort.signal.aborted) return;
      stopSpeaking();
      setStatus('Opening microphone…');
      await startRecording();
      if (work.abort.signal.aborted) {
        await finishRecording(true);
        return;
      }
      work.recording = true;
      setRecording(true);
      setStatus('Recording · up to 60 seconds');
      work.timer = setTimeout(() => { finish(work); }, 60000);
    } catch (error) {
      if (!work.abort.signal.aborted) Alert.alert('Voice input', error instanceof Error ? error.message : String(error));
    } finally {
      if (!work.recording) settle(work);
    }
  };

  const cancel = () => {
    const work = current.current;
    if (!work) return;
    if (work.recording) { finish(work, true); return; }
    work.abort.abort();
    setStatus(undefined);
    if (work.download) cancelDownload(work.download).catch(() => {});
  };

  const open = () => {
    if (current.current?.recording) { finish(current.current); return; }
    if (current.current) return;
    if (!capability.sttSupported) {
      Alert.alert('Voice input', capability.gateNote);
      return;
    }
    const work: Operation = { abort: new AbortController() };
    current.current = work;
    Alert.alert('Offline voice input', 'Choose a model for this recording.', [
      ...VOICE_MODELS.filter(model => model.asset).map(model => ({
        text: model.id === 'whisper-tiny' ? 'Whisper Tiny' : 'Whisper Base',
        onPress: () => { start(work, model); },
      })),
      { text: 'Cancel', style: 'cancel', onPress: () => settle(work) },
    ], { cancelable: true, onDismiss: () => settle(work) });
  };

  return { open, cancel, status, recording, available: capability.sttSupported };
}
