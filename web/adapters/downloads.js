const installed = new Set(['minicpm-1b-Q4_K_M.gguf']);
const partials = new Map();
let control;

export async function modelExists(asset) {
  return { exists: installed.has(asset.fileName), path: '/preview/models/' + asset.fileName };
}

export async function partialDownloadBytes(asset) { return partials.get(asset.fileName) ?? 0; }
export async function deleteModel(file) { installed.delete(file); partials.delete(file); }
export function pauseDownload(asset) {
  if (control?.fileName === asset.fileName) control.stop = 'paused';
}
export async function cancelDownload(asset) {
  if (control && (!asset || control.fileName === asset.fileName)) control.stop = 'cancelled';
  if (asset) partials.delete(asset.fileName);
}

export async function downloadModel(asset, onProgress, onVerifying) {
  if (control) throw new Error('A simulated download is already running.');
  const run = { fileName: asset.fileName };
  control = run;
  try {
    const initial = partials.get(asset.fileName) ?? 0;
    for (let step = 1; step <= 8; step += 1) {
      await new Promise(resolve => setTimeout(resolve, 150));
      if (run.stop) {
        if (run.stop === 'cancelled') partials.delete(asset.fileName);
        throw new Error('Download ' + run.stop + '.');
      }
      const bytesWritten = Math.round(initial + (asset.sizeBytes - initial) * step / 8);
      partials.set(asset.fileName, bytesWritten);
      onProgress({ fraction: bytesWritten / asset.sizeBytes, bytesWritten, contentLength: asset.sizeBytes });
    }
    onVerifying?.();
    installed.add(asset.fileName);
    partials.delete(asset.fileName);
    return '/preview/models/' + asset.fileName;
  } finally {
    control = undefined;
  }
}

export function formatBytes(bytes) {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** unit;
  return `${value >= 100 ? Math.round(value) : Math.round(value * 10) / 10} ${units[unit]}`;
}
