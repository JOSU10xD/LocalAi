import { AppState, NativeModules, Platform } from 'react-native';
import { checkDownloadControl, type DownloadControl } from './downloadTransfer';
import type { ModelInfo } from '../models';

type Asset = Pick<ModelInfo, 'fileName' | 'url' | 'sizeBytes' | 'sha256'>;
type BackgroundStatus = {
  phase: 'running' | 'paused' | 'failed' | 'interrupted' | 'installed';
  bytes: number;
  sha256: string;
  message?: string;
};
type BackgroundDownloads = {
  startModelDownload(name: string, url: string, size: number, sha256: string): Promise<void>;
  modelDownloadStatus(name: string): Promise<BackgroundStatus | null>;
  stopModelDownload(name: string, discard: boolean): Promise<void>;
};

export function backgroundDownloads(): BackgroundDownloads | undefined {
  const native = Platform.OS === 'ios' ? NativeModules.VerdantMedia as Partial<BackgroundDownloads> | undefined : undefined;
  return native?.modelDownloadStatus && native.startModelDownload && native.stopModelDownload
    ? native as BackgroundDownloads : undefined;
}

export async function backgroundDownloadStatus(model: Pick<Asset, 'fileName' | 'sha256'>) {
  const status = await backgroundDownloads()?.modelDownloadStatus(model.fileName);
  return status?.sha256 === model.sha256.toLowerCase() ? status : undefined;
}

export async function followBackground(native: BackgroundDownloads, model: Asset, job: DownloadControl,
  onBytes: (bytes: number) => void, onVerifying: () => void, attach: boolean) {
  if (!attach) await native.startModelDownload(model.fileName, model.url, model.sizeBytes, model.sha256);
  let stopping: Promise<void> | undefined;
  let discarding = false;
  job.abort = () => {
    if (stopping) return;
    discarding = job.stopped === 'cancel';
    stopping = native.stopModelDownload(model.fileName, discarding);
    stopping.catch(() => {});
  };
  try {
    let shownVerification = false;
    while (!job.stopped) {
      const state = await native.modelDownloadStatus(model.fileName);
      if (job.stopped) break;
      if (state?.sha256 !== model.sha256.toLowerCase()) throw new Error('The model download was interrupted. Tap Retry.');
      onBytes(state.bytes);
      if (!shownVerification && state.bytes >= model.sizeBytes) {
        shownVerification = true;
        onVerifying();
      }
      if (state.phase === 'installed') return;
      if (state.phase === 'paused') throw new Error('Download paused.');
      if (state.phase !== 'running') throw new Error(state.message ?? 'The model download was interrupted. Tap Retry.');
      await new Promise<void>(resolve => setTimeout(resolve, AppState.currentState === 'active' ? 500 : 1500));
    }
    job.abort();
    await stopping;
    if (job.stopped === 'cancel' && !discarding) await native.stopModelDownload(model.fileName, true);
    checkDownloadControl(job);
  } finally {
    job.abort = undefined;
  }
}
