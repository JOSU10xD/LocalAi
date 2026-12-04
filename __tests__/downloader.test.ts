import { createHash } from 'node:crypto';
import { createServer, get, type Server } from 'node:http';
import { mkdtemp, readFile, readdir, rename, rmdir, stat, unlink, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import blobUtil from 'react-native-blob-util';
import { DEFAULT_MODEL } from '../src/models';
import { modelExists } from '../src/services/downloader';
import { followBackground } from '../src/services/backgroundDownloads';
import { resumableOffset, stagedPaths, transferAsset, type DownloadAsset, type DownloadControl, type TransferIO } from '../src/services/downloadTransfer';

const data = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz');
const digest = (value: Buffer) => createHash('sha256').update(value).digest('hex');
let root: string;
let destination: string;
let server: Server;
let asset: DownloadAsset;
let io: TransferIO;
let calls: Array<{ range?: string; validator?: string }>;
let version: string;
let refuseRange: boolean;
let truncate: boolean;
let space: number;

it('reattaches to an iOS transfer and does not start a second download', async () => {
  const native = {
    startModelDownload: jest.fn(),
    stopModelDownload: jest.fn(),
    modelDownloadStatus: jest.fn().mockResolvedValue({
      phase: 'installed', bytes: DEFAULT_MODEL.sizeBytes, sha256: DEFAULT_MODEL.sha256,
    }),
  };
  const verifying = jest.fn();
  const onBytes = jest.fn();
  await followBackground(native, DEFAULT_MODEL, {}, onBytes, verifying, true);
  expect(native.startModelDownload).not.toHaveBeenCalled();
  expect(onBytes).toHaveBeenCalledWith(DEFAULT_MODEL.sizeBytes);
  expect(verifying).toHaveBeenCalledTimes(1);
});

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'verdant-download-fixture-'));
  destination = join(root, 'model.gguf');
  calls = [];
  version = '"model-v1"';
  refuseRange = false;
  truncate = false;
  space = 1000;
  server = createServer((request, response) => {
    calls.push({ range: request.headers.range, validator: request.headers['if-range'] });
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '');
    if (!range || refuseRange) {
      response.writeHead(200, { 'Content-Length': data.length, ETag: version });
      response.end(data);
      return;
    }
    const first = Number(range[1]), end = Number(range[2]);
    const result = data.subarray(first, end + (truncate ? 0 : 1));
    response.writeHead(206, {
      'Content-Range': `bytes ${first}-${end}/${data.length}`, 'Content-Length': result.length, ETag: version,
    });
    response.end(result);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No fixture server');
  asset = { url: `http://127.0.0.1:${address.port}/model`, sizeBytes: data.length, sha256: digest(data) };
  io = {
    size: async file => (await stat(file).catch(() => null))?.size ?? null,
    read: file => readFile(file, 'utf8').catch(() => null),
    write: (file, contents) => writeFile(file, contents),
    remove: file => unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; }),
    append: async (file, source) => appendFile(file, await readFile(source)),
    move: rename,
    hash: async file => digest(await readFile(file)),
    freeBytes: async () => space,
    request: (url, file, headers, _received, control) => new Promise((resolve, reject) => {
      const request = get(url, { headers }, response => {
        const body: Buffer[] = [];
        response.on('data', chunk => body.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const resultHeaders = Object.fromEntries(Object.entries(response.headers).map(([key, value]) => [key, String(value)]));
          writeFile(file, Buffer.concat(body)).then(() => resolve({ status: response.statusCode!, headers: resultHeaders }), reject);
        });
      });
      control.abort = () => request.destroy(new Error('Aborted'));
      request.on('error', reject);
    }),
  };
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  for (const file of await readdir(root)) await unlink(join(root, file));
  await rmdir(root);
});

function download(control: DownloadControl = {}, onBytes: (bytes: number) => void = () => {}) {
  return transferAsset(asset, destination, io, control, onBytes, () => {}, 8);
}

async function pauseAfterFirst() {
  const control: DownloadControl = {};
  await expect(download(control, bytes => { if (bytes === 8) control.stopped = 'pause'; })).rejects.toThrow('paused');
  expect(await resumableOffset(io, destination, asset)).toBe(8);
}

it('pauses a validated prefix and resumes with If-Range after a restart', async () => {
  await pauseAfterFirst();
  await expect(download()).resolves.toBe(destination);
  expect(calls[1]).toEqual({ range: 'bytes=8-15', validator: version });
  expect(digest(await readFile(destination))).toBe(asset.sha256);
  expect(await readdir(root)).toEqual(['model.gguf']);
});

it('restarts when a partial response has a changed validator', async () => {
  await pauseAfterFirst();
  version = '"model-v2"';
  await download();
  expect(calls.slice(1, 3)).toEqual([
    { range: 'bytes=8-15', validator: '"model-v1"' }, { range: 'bytes=0-7', validator: undefined },
  ]);
  expect(await readFile(destination)).toEqual(data);
});

it('installs a verified full response when the server refuses ranges', async () => {
  await pauseAfterFirst();
  refuseRange = true;
  await download();
  expect(calls).toHaveLength(2);
  expect(await readFile(destination)).toEqual(data);
});

it('rejects a truncated response and keeps the validated prefix available for retry', async () => {
  await pauseAfterFirst();
  truncate = true;
  await expect(download()).rejects.toThrow('truncated');
  expect(await resumableOffset(io, destination, asset)).toBe(8);
  expect(await io.size(destination)).toBeNull();
  truncate = false;
  await download();
  expect(await readFile(destination)).toEqual(data);
});

it('checks free space before issuing a request', async () => {
  space = 20;
  await expect(download()).rejects.toThrow('free storage');
  expect(calls).toEqual([]);
  expect(await io.size(destination)).toBeNull();
});

it('discards partials after cancellation or an invalid final checksum', async () => {
  const control: DownloadControl = {};
  await expect(download(control, bytes => { if (bytes === 8) control.stopped = 'cancel'; })).rejects.toThrow('cancelled');
  expect(await readdir(root)).toEqual([]);
  asset.sha256 = '0'.repeat(64);
  await expect(download()).rejects.toThrow('integrity check');
  expect(await readdir(root)).toEqual([]);
});

it('rejects incompatible sidecars and keeps truncated legacy files out of the installed model view', async () => {
  await pauseAfterFirst();
  const { metadata } = stagedPaths(destination);
  await writeFile(metadata, JSON.stringify({ assetKey: 'different model', etag: version }));
  await download();
  expect(calls[1].range).toBe('bytes=0-7');
  const legacy = '/documents/models/' + DEFAULT_MODEL.fileName;
  jest.mocked(blobUtil.fs.stat).mockResolvedValue({
    path: legacy, filename: DEFAULT_MODEL.fileName, type: 'file', size: 64 * 1024 * 1024, lastModified: 1,
  });
  await expect(modelExists(DEFAULT_MODEL)).resolves.toEqual({ exists: false, path: legacy });
});
