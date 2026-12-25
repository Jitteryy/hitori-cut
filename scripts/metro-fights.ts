// Counts kills in the clips of the public library with the site's own rules, so the site can take the best clip at once.
// Runs on a GitHub runner after every search. Downloads only clips that are already in the library, keeps numbers and never a picture.
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLoudness, type Loudness } from '../src/auto/gunfire';
import { packFacts, RULES, type Facts } from '../src/auto/known';
import { CLEAN, createNames, LOOKS_A_PIECE, WINDOW, windowOf, type Names } from '../src/auto/names';
import { createObserver, LOOKS, READS } from '../src/auto/observe';
import { planEdits } from '../src/auto/plan';
import type { Scan } from '../src/auto/scan';
import { LOOK, type Range } from '../src/auto/shots';

/** An edit for a narration of the usual length tells how good a clip is. */
const USUAL = 18.5, LARGEST = 400 * 1024 * 1024, TRIES = 3;
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg', THREADS = process.env.THREADS ?? '0';

/** Raw output of FFmpeg in pieces of equal size. */
function read(args: readonly string[], size: number, take: (piece: Uint8Array, index: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    // Only a plain local MP4 may be opened, whatever the file claims to be.
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-threads', THREADS, '-protocol_whitelist', 'file,pipe', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const piece = new Uint8Array(size), timer = setTimeout(() => child.kill('SIGKILL'), 300_000);
    let filled = 0, index = 0, log = '';
    child.stderr.on('data', (text: Buffer) => { log = (log + text.toString('utf8')).slice(-60_000); });
    child.stdout.on('data', (data: Buffer) => {
      for (let at = 0; at < data.length;) {
        const part = Math.min(size - filled, data.length - at);
        piece.set(data.subarray(at, at + part), filled); filled += part; at += part;
        if (filled === size) { take(piece, index++); filled = 0; }
      }
    });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    // A process that was killed, by the timer above or for want of memory, has a signal and no code.
    child.on('close', (code, signal) => { clearTimeout(timer); if (code === 0) resolve(log); else reject(new Error(`ffmpeg ${code ?? signal}: ${log.slice(-300)}`, { cause: signal })); });
  });
}

export async function analyse(file: string, id: string): Promise<Scan | null> {
  const input = ['-f', 'mov,mp4,m4a,3gp,3g2,mj2', '-i', file], about = await read([...input, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'], 1, () => {});
  const line = /Stream #0:\d+.*?: Video: (.+)/.exec(about)?.[1] ?? '', size = /, (\d{2,5})x(\d{2,5})/.exec(line), frames = Number([...about.matchAll(/frame=\s*(\d+)/g)].pop()?.[1] ?? 0);
  if (!size || frames < 30) return null;
  const turned = /rotation of -?(?:90|270)/.test(about), width = Number(size[turned ? 2 : 1]), height = Number(size[turned ? 1 : 2]);
  // Without a note in the file a browser takes the colours of a large picture for BT.709, FFmpeg takes them for BT.601.
  const colours = !/bt709|smpte170m|bt470bg|bt2020/.test(line) && height >= 720 ? ':in_color_matrix=bt709' : '';
  const observer = createObserver(id, width, height), { frame, crop } = observer, meter = createLoudness(48_000);
  let looks = 0, heard = false;
  await Promise.all([
    read([...input, '-map', '0:v:0', '-vf', `fps=${LOOKS}:start_time=0,scale=${LOOK.width}:${LOOK.height}:flags=area${colours},format=gray`, '-f', 'rawvideo', 'pipe:1'], LOOK.width * LOOK.height, (grey, i) => { looks = i + 1; observer.look(i / LOOKS, grey); }),
    read([...input, '-map', '0:v:0', '-vf', `fps=${READS}:start_time=0,scale=${frame.width}:${frame.height}:flags=bicubic${colours},crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}:exact=1,format=rgba`, '-f', 'rawvideo', 'pipe:1'], crop.width * crop.height * 4, (rgba, i) => observer.read(i / READS, new Uint8ClampedArray(rgba.buffer))),
    // A clip without sound is judged by its picture. When FFmpeg was killed, nobody knows whether there is any.
    read([...input, '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'], 4096 * 4, mono => { heard = true; meter.add(new Float32Array(mono.buffer)); }).catch((error: Error) => { if (error.cause) throw error; return ''; }),
  ]);
  const duration = looks / LOOKS, sound: Loudness | null = heard ? meter.finish() : null;
  return observer.finish(duration, frames / duration, sound);
}
/** The finder's own network says how clearly a cheat is drawn before every result. The page has no such network and takes these numbers. */
export async function sights(file: string, scan: Scan): Promise<Scan> {
  if (!scan.events.length) return scan;
  const text = await new Promise<string>((resolve, reject) => execFile(process.env.PYTHON ?? 'python3', [path.join(import.meta.dirname, 'metro_visible.py'), file, ...scan.events.map(e => e.result.toFixed(2))],
    { timeout: 300_000, maxBuffer: 1 << 20 }, (error, answer, log) => error ? reject(new Error(`network: ${log.slice(-200) || error.message}`)) : resolve(answer)));
  const seen = JSON.parse(text) as (number | null)[];
  return { ...scan, events: scan.events.map((e, i) => typeof seen[i] === 'number' ? { ...e, visible: seen[i] } : e) };
}
/** The same close look at the pieces of an edit as on the page. */
export async function inspect(file: string, { width, height }: Pick<Scan, 'width' | 'height'>, pieces: readonly Range[]): Promise<Names> {
  if (!windowOf(width, height)) return CLEAN;
  const names = createNames();
  for (const { start, end } of pieces) {
    names.piece();
    await read(['-ss', start.toFixed(3), '-t', (end - start).toFixed(3), '-f', 'mov,mp4,m4a,3gp,3g2,mj2', '-i', file, '-map', '0:v:0', '-vf', `fps=${LOOKS_A_PIECE / (end - start)},crop='min(iw,ih*9/16)':ih:(iw-ow)/2:0,scale=${WINDOW.width}:${WINDOW.height}:flags=area,format=rgba`, '-frames:v', String(LOOKS_A_PIECE), '-f', 'rawvideo', 'pipe:1'],
      WINDOW.width * WINDOW.height * 4, rgba => names.add(new Uint8ClampedArray(rgba.buffer)));
  }
  return names.finish();
}
export async function facts(scan: Scan, file: string, id: string, moments: readonly number[]): Promise<Facts> {
  const best = planEdits([{ sourceId: id, duration: scan.duration, events: scan.events, shots: scan.shots, moments, jumps: scan.jumps, light: scan.light, words: scan.words.times }], USUAL, scan.fps >= 50 ? 60 : 30, undefined, 1)[0];
  return { ...scan, score: Math.max(0, best?.score ?? 0), ...(best ? { names: await inspect(file, scan, best.segments.map(s => ({ start: s.start, end: s.start + s.duration }))) } : {}) };
}

type Item = { id: string; p: string; n: number; m?: number[] };
/** `r` are the rules a clip was judged by; `x` counts its own failures in a row, `y` tells under which rules they happened, `z` counts those of the connection. */
type Row = { r: number; x?: number; y?: number; z?: number } & Record<string, unknown>;
const tries = (row: Row | undefined) => row?.y === RULES ? row.x ?? 0 : 0;
/** A clip that the connection failed three times is not given up. It waits behind all others, and there the one tried least goes first. */
const late = (row: Row | undefined) => row?.z && row.z >= TRIES ? row.z : 0;
export async function main(folder: string): Promise<void> {
  const library = JSON.parse(await readFile(path.join(folder, 'library.json'), 'utf8')) as { items: Item[] }, file = path.join(folder, 'fights.json');
  let known: Record<string, Row> = {};
  try { const value = JSON.parse(await readFile(file, 'utf8')); if (value?.version === 1 && value.clips) known = value.clips; } catch { /* The first run starts from nothing. */ }
  const started = Date.now(), minutes = Number(process.env.MINUTES) || 12, clips: Record<string, Row> = {};
  for (const { id } of library.items) if (known[id]) clips[id] = known[id];
  // Clips nobody looked at go first, the newest at the head, then those judged by older rules.
  const waiting = library.items.filter(({ id }) => clips[id]?.r !== RULES && tries(clips[id]) < TRIES)
    .sort((a, b) => late(clips[a.id]) - late(clips[b.id]) || Number(!!clips[a.id]) - Number(!!clips[b.id]) || b.n - a.n);
  const place = await mkdtemp(path.join(tmpdir(), 'fights-')), hopeful = waiting.filter(({ id }) => !late(clips[id])).length;
  let done = 0, failed = 0, gone = 0;
  for (const item of waiting) {
    if (Date.now() - started > minutes * 60_000) break;
    const url = new URL(item.p), copy = path.join(place, 'clip.mp4'), begun = Date.now(), row = clips[item.id] ?? { r: 0 };
    // What is to blame when the clip cannot be read: the connection, its server that has no such file or one that is too large, or the file.
    let fault: 'connection' | 'gone' | 'file' = url.protocol === 'https:' ? 'connection' : 'gone';
    try {
      if (fault === 'gone') throw new Error('address');
      const answer = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(180_000) });
      if (answer.status === 404 || answer.status === 410 || Number(answer.headers.get('content-length')) > LARGEST) fault = 'gone';
      if (fault === 'gone' || !answer.ok) throw new Error(`answer ${answer.status}`);
      await writeFile(copy, new Uint8Array(await answer.arrayBuffer())); fault = 'file';
      const loaded = Date.now(), fights = await analyse(copy, item.id);
      if (!fights) throw new Error('nothing to look at');
      const scan = await sights(copy, fights);
      const found = await facts(scan, copy, item.id, item.m ?? []), kills = scan.events.filter(e => e.own && e.kind === 'elimination').length;
      clips[item.id] = { r: RULES, ...packFacts(found) as object };
      done++;
      console.log(item.id, `${scan.width}x${scan.height} ${scan.fps.toFixed(0)} fps ${scan.duration.toFixed(0)} s, ${(await stat(copy)).size >> 20} MB, kills ${kills}, cheat seen at ${scan.events.filter(e => e.own && e.kind !== 'action' && (e.visible ?? 0) >= .6).length} of ${scan.events.filter(e => e.own && e.kind !== 'action').length}, score ${found.score.toFixed(2)}${found.names ? `, cut ${(found.names.cut * 100).toFixed(0)} %${found.names.left ? ' and more' : ''}` : ''}, ${((loaded - begun) / 1000).toFixed(0)}+${((Date.now() - loaded) / 1000).toFixed(0)} s`);
    } catch (error) {
      failed++; if (fault === 'gone') gone++;
      // Older numbers stay useful; a clip that cannot be read is not tried for ever. The connection may fail as often as it likes.
      clips[item.id] = fault === 'connection' ? { ...row, z: (row.z ?? 0) + 1 } : { ...row, x: tries(row) + 1, y: RULES, z: undefined };
      console.log(item.id, 'failed:', error instanceof Error ? error.message.slice(0, 200) : error);
      // One clip at the end of the queue tells enough. The next would most likely fail as well, and each may take three minutes.
      if (fault === 'connection' && late(row)) break;
    } finally { await rm(copy, { force: true }); }
  }
  await rm(place, { recursive: true, force: true });
  if (hopeful > 5 && !done && failed >= hopeful && gone < failed) throw new Error('No clip could be read; keeping the previous numbers');
  await writeFile(file, JSON.stringify({ version: 1, updated: Math.floor(Date.now() / 1000), clips }) + '\n');
  console.log(`clips ${library.items.length}, looked through ${done}, failed ${failed}, still waiting ${waiting.length - done - failed}`);
}
if (process.argv[1]?.endsWith('metro-fights.ts')) await main(process.argv[2]);
