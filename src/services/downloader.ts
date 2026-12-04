import type { ModelInfo } from '../models';
import { checkDownloadControl, discardTransfer, resumableOffset, transferAsset, type DownloadControl, type TransferIO } from './downloadTransfer';
import { backgroundDownloads, backgroundDownloadStatus, followBackground } from './backgroundDownloads';

function blobUtil(): typeof import('react-native-blob-util').default {
  return require('react-native-blob-util').default;
}

type ModelFile = Pick<ModelInfo, 'fileName' | 'sizeBytes' | 'sha256'>;
type Asset = ModelFile & Pick<ModelInfo, 'url'>;

export interface DownloadProgress {
  fraction: number;
  bytesWritten: number;
  contentLength: number;
}

function modelFilePath(dirs: { DocumentDir: string }, fileName: string): string {
  if (!/^[a-z0-9][a-z0-9_.-]*\.(?:gguf|bin)$/i.test(fileName)) throw new Error('Invalid model filename.');
  return `${dirs.DocumentDir}/models/${fileName}`;
}

export async function modelExists(model: ModelFile) {
  const { fs } = blobUtil();
  const path = modelFilePath(fs.dirs, model.fileName);
  const stat = await fs.stat(path).catch(() => null);
  if (stat?.type !== 'file' || Number(stat.size) !== model.sizeBytes) return { exists: false, path };
  const signature = verifiedSignature(model, stat.lastModified);
  const marker = path + '.verified';
  if (await fs.readFile(marker, 'utf8').catch(() => null) === signature) return { exists: true, path };
  const exists = (await fs.hash(path, 'sha256').catch(() => '')).toLowerCase() === model.sha256.toLowerCase();
  if (exists) await fs.writeFile(marker, signature, 'utf8').catch(() => {});
  return { exists, path };
}

function verifiedSignature(model: ModelFile, modified: number) {
  return JSON.stringify([model.sha256.toLowerCase(), model.sizeBytes, modified]);
}

async function markVerified(model: ModelFile, path: string) {
  const { fs } = blobUtil();
  const stat = await fs.stat(path);
  if (stat.type !== 'file' || Number(stat.size) !== model.sizeBytes) throw new Error('The installed model is incomplete.');
  await fs.writeFile(path + '.verified', verifiedSignature(model, stat.lastModified), 'utf8').catch(() => {});
}

function nativeTransfer(): TransferIO {
  const { fs, config } = blobUtil();
  return {
    async size(path) {
      const stat = await fs.stat(path).catch(() => null);
      return stat?.type === 'file' ? Number(stat.size) : null;
    },
    read: path => fs.readFile(path, 'utf8').catch(() => null),
    async write(path, value) { await fs.writeFile(path, value, 'utf8'); },
    async remove(path) { if (await fs.exists(path)) await fs.unlink(path); },
    append: (path, source) => fs.appendFile(path, source, 'uri'),
    async move(source, path) { await fs.mv(source, path); },
    hash: path => fs.hash(path, 'sha256'),
    async freeBytes() {
      const report = await fs.df().catch(() => null);
      const available = Number(report?.free ?? report?.internal_free);
      return Number.isFinite(available) ? available : undefined;
    },
    async request(url, path, headers, received, control) {
      const task = config({ path, overwrite: true, timeout: 120000 }).fetch('GET', url, headers);
      control.abort = () => { task.cancel().catch(() => {}); };
      task.progress({ interval: 250 }, count => received(Number(count)));
      const info = (await task).info();
      return { status: info.status, headers: (info.headers ?? {}) as Record<string, string> };
    },
  };
}

export async function partialDownloadBytes(model: Asset) {
  const { fs } = blobUtil();
  const background = await backgroundDownloadStatus(model).catch(() => undefined);
  if (background && background.phase !== 'installed') return background.bytes;
  return resumableOffset(nativeTransfer(), modelFilePath(fs.dirs, model.fileName), model);
}

export async function deleteModel(fileName: string): Promise<void> {
  const { fs } = blobUtil();
  const path = modelFilePath(fs.dirs, fileName);
  await backgroundDownloads()?.stopModelDownload(fileName, true);
  if (await fs.exists(path)) await fs.unlink(path);
  await nativeTransfer().remove(path + '.verified');
  await discardTransfer(nativeTransfer(), path);
}

type AssetDownload = DownloadControl & { fileName: string };
let activeJob: AssetDownload | null = null;

export function pauseDownload(model: ModelFile) {
  if (activeJob?.fileName === model.fileName && !activeJob.stopped) {
    activeJob.stopped = 'pause';
    activeJob.abort?.();
  }
}

export async function cancelDownload(model?: ModelFile) {
  if (activeJob && (!model || activeJob.fileName === model.fileName)) {
    activeJob.stopped = 'cancel';
    activeJob.abort?.();
    return;
  }
  if (!model) return;
  await backgroundDownloads()?.stopModelDownload(model.fileName, true);
  await discardTransfer(nativeTransfer(), modelFilePath(blobUtil().fs.dirs, model.fileName));
}

export async function downloadModel(
  model: Asset,
  onProgress: (progress: DownloadProgress) => void,
  onVerifying: () => void,
  attach = false,
): Promise<string> {
  if (activeJob) throw new Error('A model download is already in progress.');
  const { fs } = blobUtil();
  const dir = `${fs.dirs.DocumentDir}/models`;
  const dest = modelFilePath(fs.dirs, model.fileName);
  const io = nativeTransfer();
  const job: AssetDownload = { fileName: model.fileName };
  activeJob = job;
  try {
    if (!(await fs.exists(dir))) await fs.mkdir(dir);
    if (await fs.exists(dest)) {
      const present = await fs.stat(dest);
      if (present.type !== 'file') throw new Error('Model path is occupied by a directory.');
      if ((await modelExists(model)).exists) return dest;
      await io.remove(dest + '.verified');
      await fs.unlink(dest);
    }
    checkDownloadControl(job);
    const onBytes = (bytesWritten: number) => onProgress({
      bytesWritten, fraction: bytesWritten / model.sizeBytes, contentLength: model.sizeBytes,
    });
    const native = backgroundDownloads();
    const offset = await resumableOffset(io, dest, model);
    if (native && (attach || offset === 0)) {
      await followBackground(native, model, job, onBytes, onVerifying, attach);
    } else {
      await transferAsset(model, dest, io, job, onBytes, onVerifying);
    }
    await markVerified(model, dest);
    return dest;
  } finally {
    activeJob = null;
  }
}

export function formatBytes(n: number): string {
  if (!n || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u += 1;
  }
  return `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10} ${units[u]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}
