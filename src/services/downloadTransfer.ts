export interface DownloadAsset { url: string; sizeBytes: number; sha256: string }
export type DownloadControl = { stopped?: 'pause' | 'cancel'; abort?: () => void };
export interface TransferIO {
  size(path: string): Promise<number | null>;
  read(path: string): Promise<string | null>;
  write(path: string, value: string): Promise<void>;
  remove(path: string): Promise<void>;
  append(path: string, source: string): Promise<unknown>;
  move(source: string, path: string): Promise<void>;
  hash(path: string): Promise<string>;
  freeBytes(): Promise<number | undefined>;
  request(url: string, path: string, headers: Record<string, string>, received: (bytes: number) => void,
    control: DownloadControl): Promise<{ status: number; headers: Record<string, string> }>;
}

const segmentBytes = 16 * 1024 * 1024;
const strongETag = (value?: string) => typeof value === 'string' && /^"[^"\r\n]+"$/.test(value);

export function checkDownloadControl(control: DownloadControl) {
  if (control.stopped) throw new Error(control.stopped === 'pause' ? 'Download paused.' : 'Download cancelled.');
}

export function stagedPaths(destination: string) {
  return { partial: `${destination}.part`, metadata: `${destination}.resume.json`, segment: `${destination}.segment` };
}

export async function discardTransfer(io: TransferIO, destination: string) {
  const { partial, metadata, segment } = stagedPaths(destination);
  // Remove the validator first so an interrupted discard cannot reattach to an old partial.
  await io.remove(metadata);
  await io.remove(partial);
  await io.remove(segment);
}

async function resumeState(io: TransferIO, destination: string, asset: DownloadAsset) {
  const { partial, metadata } = stagedPaths(destination);
  const assetKey = JSON.stringify([asset.url, asset.sizeBytes, asset.sha256]);
  const size = await io.size(partial) ?? 0;
  if (size > 0 && size <= asset.sizeBytes) {
    try {
      const record = JSON.parse(await io.read(metadata) ?? 'null');
      if (record?.assetKey === assetKey && strongETag(record.etag)) return { offset: size, etag: record.etag as string, assetKey };
    } catch {
      // A corrupt sidecar cannot authorize a range request.
    }
  }
  return { offset: 0, etag: undefined, assetKey };
}

export async function resumableOffset(io: TransferIO, destination: string, asset: DownloadAsset) {
  return (await resumeState(io, destination, asset)).offset;
}

export async function transferAsset(asset: DownloadAsset, destination: string, io: TransferIO, control: DownloadControl,
  onBytes: (bytes: number) => void, onVerifying: () => void, chunkSize = segmentBytes) {
  const { partial, metadata, segment } = stagedPaths(destination);
  let allowRanges = true;
  let restarted = false;
  let installed = false;
  try {
    checkDownloadControl(control);
    const resume = await resumeState(io, destination, asset);
    const { assetKey } = resume;
    let { offset, etag } = resume;
    if (!offset) await discardTransfer(io, destination);
    onBytes(offset);

    let staged = partial;
    while (offset < asset.sizeBytes) {
      checkDownloadControl(control);
      const end = Math.min(offset + chunkSize, asset.sizeBytes) - 1;
      const remaining = asset.sizeBytes - offset;
      const free = await io.freeBytes();
      if (free !== undefined && free < remaining + (allowRanges ? Math.min(chunkSize, remaining) : 0)) {
        throw new Error('Not enough free storage to finish this download.');
      }
      const headers: Record<string, string> = { 'Accept-Encoding': 'identity' };
      if (allowRanges) headers.Range = `bytes=${offset}-${end}`;
      if (allowRanges && offset && etag) headers['If-Range'] = etag;
      await io.remove(segment);
      const reply = await io.request(asset.url, segment, headers, bytes => {
        if (!control.stopped) onBytes(Math.min(asset.sizeBytes, offset + bytes));
      }, control);
      control.abort = undefined;
      checkDownloadControl(control);
      const response = Object.fromEntries(Object.entries(reply.headers).map(([key, value]) => [key.toLowerCase(), value]));
      const bytes = await io.size(segment);
      if (response['content-encoding'] && response['content-encoding'].toLowerCase() !== 'identity') {
        throw new Error('The server encoded the model response unexpectedly.');
      }
      if (reply.status === 200) {
        if (bytes !== asset.sizeBytes) throw new Error('Downloaded file has the wrong size. Please retry.');
        // A full response starts at zero, including when the server declined If-Range.
        if (offset) { await io.remove(metadata); await io.remove(partial); }
        staged = segment;
        offset = asset.sizeBytes;
        break;
      }
      if (reply.status !== 206 && reply.status !== 416) {
        throw new Error(`Download failed (HTTP ${reply.status}). Check connection and retry.`);
      }
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response['content-range'] ?? '');
      const validRange: boolean = reply.status === 206 && allowRanges && range !== null && Number(range[1]) === offset
        && Number(range[2]) === end && Number(range[3]) === asset.sizeBytes;
      const validator = response.etag;
      if (!validRange || !strongETag(validator) || (etag && validator !== etag)) {
        if (restarted) throw new Error('The server returned an invalid byte range.');
        restarted = true;
        await discardTransfer(io, destination);
        // A changed validator may now have a valid first range. Servers without a usable range get a full retry.
        allowRanges = Boolean(offset && validRange && strongETag(validator));
        etag = undefined;
        offset = 0;
        onBytes(0);
        continue;
      }
      if (bytes !== end - offset + 1) throw new Error('Download was truncated. Please resume to retry this range.');
      if (!offset) {
        etag = validator;
        await io.write(metadata, JSON.stringify({ assetKey, etag }));
        await io.move(segment, partial);
      } else {
        await io.append(partial, segment);
        await io.remove(segment);
      }
      offset = end + 1;
      if (await io.size(partial) !== offset) throw new Error('Could not store the downloaded range.');
      onBytes(offset);
    }
    checkDownloadControl(control);
    onVerifying();
    if (await io.size(staged) !== asset.sizeBytes) throw new Error('Downloaded file has the wrong size. Please retry.');
    if ((await io.hash(staged)).toLowerCase() !== asset.sha256.toLowerCase()) {
      await discardTransfer(io, destination);
      throw new Error('Downloaded file failed its integrity check. Please retry.');
    }
    checkDownloadControl(control);
    await io.move(staged, destination);
    installed = true;
    return destination;
  } catch (error) {
    checkDownloadControl(control);
    throw error;
  } finally {
    control.abort = undefined;
    if (control.stopped === 'cancel' || installed) await discardTransfer(io, destination);
    else await io.remove(segment);
  }
}
