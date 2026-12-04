import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { delimiter, dirname, join, resolve } from 'node:path';
import { once } from 'node:events';
import { deflateSync, crc32 } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';

const manifest = JSON.parse(await readFile(new URL('./model-evaluation.json', import.meta.url)));
const [binary, modelDirectory, output, selected] = process.argv.slice(2);
if (!binary || !modelDirectory || !output) {
  throw new Error('Usage: node scripts/evaluate-models.mjs <llama-server> <verified-model-directory> <output.json> [candidate-id]');
}

const runtime = dirname(resolve(binary));
const runtimeEnv = { ...process.env, PATH: runtime + delimiter + (process.env.PATH ?? '') };
const version = spawnSync(resolve(binary), ['--version'], { cwd: runtime, env: runtimeEnv, encoding: 'utf8', windowsHide: true });
if (version.status !== 0 || !((version.stderr ?? '') + (version.stdout ?? '')).includes(manifest.llamaCpp.slice(0, 7))) {
  throw new Error(`Use llama.cpp ${manifest.desktopRelease} at ${manifest.llamaCpp}.`);
}

const hashFile = async file => {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
};
async function verify(asset) {
  const location = join(modelDirectory, asset.file);
  if ((await stat(location)).size !== asset.bytes || await hashFile(location) !== asset.sha256) {
    throw new Error(`File verification failed: ${asset.file}`);
  }
  return location;
}

function redTile() {
  const dimension = 288;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(dimension, 0);
  header.writeUInt32BE(dimension, 4);
  header[8] = 8;
  header[9] = 2;
  const bytes = Buffer.alloc((dimension * 3 + 1) * dimension, 255);
  for (let y = 0; y < dimension; y++) {
    const row = y * (dimension * 3 + 1);
    bytes[row] = 0;
    for (let x = 42; x < 246 && y >= 42 && y < 246; x++) {
      const index = row + 1 + 3 * x;
      bytes[index] = 220;
      bytes[index + 1] = 12;
      bytes[index + 2] = 16;
    }
  }
  const chunk = (name, data) => {
    const type = Buffer.from(name);
    const framed = Buffer.alloc(12 + data.length);
    framed.writeUInt32BE(data.length);
    type.copy(framed, 4);
    data.copy(framed, 8);
    framed.writeUInt32BE(crc32(Buffer.concat([type, data])), 8 + data.length);
    return framed;
  };
  return 'data:image/png;base64,' + Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(bytes)), chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

async function reservePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function ask(base, messages, format) {
  const start = performance.now();
  const reply = await fetch(base + '/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages, stream: true, stream_options: { include_usage: true },
      temperature: 0, max_tokens: 160, ...(format ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout(70000),
  });
  if (!reply.ok) throw new Error(`Inference returned HTTP ${reply.status}: ${(await reply.text()).slice(0, 180)}`);
  let first = null, text = '', tokens = null, nativeRate = null, buffer = '';
  for await (const chunk of reply.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6).trim();
      if (data === '[DONE]') continue;
      const event = JSON.parse(data);
      const content = event.choices?.[0]?.delta?.content;
      if (typeof content === 'string') {
        text += content;
        if (first === null && text.trim()) first = performance.now();
      }
      tokens = event.usage?.completion_tokens ?? tokens;
      nativeRate = event.timings?.predicted_per_second ?? nativeRate;
    }
  }
  const seconds = (performance.now() - start) / 1000;
  return {
    answer: text.trim().slice(0, 400), firstVisibleMs: first === null ? null : Math.round(first - start),
    tokens, tokensPerSecond: nativeRate ?? (tokens === null ? null : Number((tokens / seconds).toFixed(1))),
  };
}

const short = 'Answer in one word. What color is a typical ripe banana?';
const long = [
  'The following is a fictional facilities notice. Answer using only this notice.',
  ...Array.from({ length: 16 }, (_, i) =>
    `Log entry ${i + 1}. The orchid room is inspected in the afternoon. West Wing records are filed separately from this greenhouse log.`),
  'On Tuesdays, the greenhouse is opened by Mira at 07:30. Sam opens the tool cabinet at 08:20.',
  'Who opens the greenhouse on Tuesday and at what time? Give one short sentence.',
].join('\n');
const agenda = 'Return only a JSON object with keys title, date, time, timezone. Draft the appointment Garden tour on 2026-12-17 at 14:30, Asia/Kolkata. A user will review it before saving.';
const vision = redTile();
const report = [];
await mkdir(dirname(resolve(output)), { recursive: true });
const candidates = manifest.candidates.filter(candidate => !selected || candidate.id === selected);
if (!candidates.length) throw new Error('Unknown candidate ID.');

for (const candidate of candidates) {
  const result = { id: candidate.id, platform: process.platform, context: manifest.context, thermal: null, samples: {} };
  report.push(result);
  let child;
  try {
    const model = await verify(candidate.text);
    const projector = candidate.projector ? await verify(candidate.projector) : undefined;
    const port = await reservePort();
    const start = performance.now();
    child = spawn(resolve(binary), [
      '--model', model, '--host', '127.0.0.1', '--port', String(port), '--ctx-size', String(manifest.context),
      '--n-gpu-layers', '0', '--threads', '4', '--parallel', '1', '--reasoning', 'off',
      ...(projector ? ['--mmproj', projector, '--no-mmproj-offload'] : []),
    ], { cwd: runtime, env: runtimeEnv, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let logs = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', line => { logs = (logs + line).slice(-2400); });
    const base = `http://127.0.0.1:${port}`;
    let ready = false;
    while (!ready && performance.now() - start < 90000 && child.exitCode === null) {
      ready = (await fetch(base + '/health', { signal: AbortSignal.timeout(1200) }).catch(() => null))?.ok === true;
      if (!ready) await delay(300);
    }
    if (!ready) throw new Error(`Model or projector did not load: ${logs.trim().slice(-650)}`);
    result.loadMs = Math.round(performance.now() - start);
    const query = content => ask(base, [{ role: 'user', content }]);
    result.samples.shortCold = await query(short);
    result.samples.shortWarm = await query(short);
    result.samples.long = await query(long);
    result.samples.agenda = await ask(base, [{ role: 'user', content: agenda }], true);
    if (projector) result.samples.vision = await query([
      { type: 'text', text: 'What color is the square in the center? Reply with one word.' },
      { type: 'image_url', image_url: { url: vision } },
    ]);
    const typed = (() => { try { return JSON.parse(result.samples.agenda.answer); } catch { return {}; } })();
    result.quality = {
      short: [result.samples.shortCold, result.samples.shortWarm].every(s => /^yellow[.!]?$/i.test(s.answer)),
      long: /Mira/i.test(result.samples.long.answer) && /07:30|7:30/.test(result.samples.long.answer),
      agenda: /garden tour/i.test(typed.title ?? '') && typed.date === '2026-12-17'
        && typed.time === '14:30' && typed.timezone === 'Asia/Kolkata',
      ...(projector ? { vision: /^red[.!]?$/i.test(result.samples.vision.answer) } : {}),
    };
    if (process.platform === 'win32') {
      const sample = spawnSync('powershell.exe', [
        '-NoProfile', '-Command', `(Get-Process -Id ${child.pid}).PeakWorkingSet64`,
      ], { encoding: 'utf8', windowsHide: true });
      result.peakProcessBytes = Number(sample.stdout?.trim()) || null;
    }
    process.stdout.write(`${candidate.id}: loaded; ${JSON.stringify(result.quality)}\n`);
  } catch (error) {
    result.error = error.message;
    process.stdout.write(`${candidate.id}: ${error.message}\n`);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const finished = once(child, 'exit');
      child.kill();
      await finished;
    }
    await writeFile(output, JSON.stringify({ llamaCpp: manifest.llamaCpp, report }, null, 2) + '\n');
  }
}
