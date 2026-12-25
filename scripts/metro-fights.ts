// Counts kills in the clips of the public library with the site's own rules, so the site can take the best clip at once.
// Runs on a GitHub runner after every search. Downloads only clips that are already in the library, keeps numbers and never a picture.
// fights.json says a little about every clip, clips/<id>.json says all the page needs to know about one, so it need not look through it again.
import { execFile, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EXACT, packExact, type Exact } from '../src/auto/exact';
import { packFacts, RULES, type Facts } from '../src/auto/known';
import { CLEAN, createNames, LOOKS_A_PIECE, WINDOW, windowOf, type Names } from '../src/auto/names';
import { planEdits } from '../src/auto/plan';
import type { Scan } from '../src/auto/scan';
import type { Range } from '../src/auto/shots';
import { lookedAt } from '../src/youtube/runner';
import { closer, firstLook, open, overlays, watch } from './metro-exact';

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
    child.on('close', code => { clearTimeout(timer); if (code) reject(new Error(`ffmpeg ${code}: ${log.slice(-300)}`)); else resolve(log); });
  });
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
/** Everything the page would find out about this file. */
export async function exactly(file: string, id: string): Promise<Exact> {
  const video = await open(file), { scan: fights, still } = video ? await firstLook(video, id) : { scan: null, still: [] };
  if (!video || !fights) throw new Error('nothing to look at');
  const scan = await sights(file, fights), dated = await closer(video, scan);
  return { size: (await stat(file)).size, scan, dated, names: await overlays(video, lookedAt(scan)), still, watched: await watch(video, dated.duration, dated.cuts) };
}
export async function facts(scan: Scan, file: string, id: string, moments: readonly number[]): Promise<Facts> {
  const best = planEdits([{ sourceId: id, duration: scan.duration, events: scan.events, shots: scan.shots, moments, jumps: scan.jumps, light: scan.light, words: scan.words.times }], USUAL, scan.fps >= 50 ? 60 : 30, undefined, 1)[0];
  return { ...scan, score: Math.max(0, best?.score ?? 0), ...(best ? { names: await inspect(file, scan, best.segments.map(s => ({ start: s.start, end: s.start + s.duration }))) } : {}) };
}

type Item = { id: string; p: string; n: number; m?: number[] };
/** `r` are the rules a clip was judged by; `x` counts failures in a row, `y` tells under which rules they happened. */
type Row = { r: number; x?: number; y?: number } & Record<string, unknown>;
/** Several runners share the work: each one takes the clips whose turn it is. */
const [PART, PARTS] = (process.env.PART ?? '1/1').split('/').map(Number);
const tries = (row: Row | undefined) => row?.y === RULES ? row.x ?? 0 : 0;
async function main(folder: string): Promise<void> {
  const library = JSON.parse(await readFile(path.join(folder, 'library.json'), 'utf8')) as { items: Item[] }, file = path.join(folder, 'fights.json');
  let known: Record<string, Row> = {};
  try { const value = JSON.parse(await readFile(file, 'utf8')); if (value?.version === 1 && value.clips) known = value.clips; } catch { /* The first run starts from nothing. */ }
  const started = Date.now(), minutes = Number(process.env.MINUTES) || 12, clips: Record<string, Row> = {};
  for (const { id } of library.items) if (known[id]) clips[id] = known[id];
  // What is known exactly, by rules that still hold. Anything else goes, on every runner alike, so a file is never there in two states.
  const single = path.join(folder, 'clips'), sure = new Set<string>();
  await mkdir(single, { recursive: true });
  for (const name of await readdir(single)) {
    const id = name.slice(0, -5);
    if (library.items.some(i => i.id === id) && clips[id]?.r === RULES && (await readFile(path.join(single, name), 'utf8')).startsWith(`{"v":${EXACT},`)) sure.add(id); else await rm(path.join(single, name));
  }
  // Clips nobody looked at go first, the newest at the head, then those judged by older rules.
  const waiting = library.items.filter(({ id }) => !sure.has(id) && tries(clips[id]) < TRIES)
    .sort((a, b) => Number(!!clips[a.id]) - Number(!!clips[b.id]) || b.n - a.n).filter((_, i) => i % PARTS === PART - 1);
  const place = await mkdtemp(path.join(tmpdir(), 'fights-'));
  let done = 0, failed = 0;
  for (const item of waiting) {
    if (Date.now() - started > minutes * 60_000) break;
    const url = new URL(item.p), copy = path.join(place, 'clip.mp4'), begun = Date.now();
    try {
      if (url.protocol !== 'https:') throw new Error('address');
      const answer = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(180_000) });
      if (!answer.ok || Number(answer.headers.get('content-length')) > LARGEST) throw new Error(`answer ${answer.status}`);
      await writeFile(copy, new Uint8Array(await answer.arrayBuffer()));
      const loaded = Date.now(), exact = await exactly(copy, item.id), { scan } = exact;
      await writeFile(path.join(single, `${item.id}.json`), JSON.stringify(packExact(exact)) + '\n');
      const found = await facts(scan, copy, item.id, item.m ?? []), kills = scan.events.filter(e => e.own && e.kind === 'elimination').length;
      clips[item.id] = { r: RULES, ...packFacts(found) as object };
      done++;
      console.log(item.id, `${scan.width}x${scan.height} ${scan.fps.toFixed(0)} fps ${scan.duration.toFixed(0)} s, ${(await stat(copy)).size >> 20} MB, kills ${kills}, cheat seen at ${scan.events.filter(e => e.own && e.kind !== 'action' && (e.visible ?? 0) >= .6).length} of ${scan.events.filter(e => e.own && e.kind !== 'action').length}, score ${found.score.toFixed(2)}${found.names ? `, cut ${(found.names.cut * 100).toFixed(0)} %${found.names.left ? ' and more' : ''}` : ''}, ${((loaded - begun) / 1000).toFixed(0)}+${((Date.now() - loaded) / 1000).toFixed(0)} s`);
    } catch (error) {
      failed++;
      // Older numbers stay useful; a clip that cannot be read is not tried for ever.
      clips[item.id] = { ...(clips[item.id] ?? { r: 0 }), x: tries(clips[item.id]) + 1, y: RULES };
      console.log(item.id, 'failed:', error instanceof Error ? error.message.slice(0, 200) : error);
    } finally { await rm(copy, { force: true }); }
  }
  await rm(place, { recursive: true, force: true });
  if (waiting.length > 5 && failed === waiting.length) throw new Error('No clip could be read; keeping the previous numbers');
  // A part says only what it has found out itself; the parts are put together afterwards.
  await writeFile(PARTS > 1 ? path.join(folder, `part-${PART}.json`) : file, JSON.stringify({ version: 1, updated: Math.floor(Date.now() / 1000), clips: PARTS > 1 ? Object.fromEntries(waiting.flatMap(({ id }) => clips[id] ? [[id, clips[id]]] : [])) : clips }) + '\n');
  console.log(`clips ${library.items.length}, looked through ${done}, failed ${failed}, still waiting ${waiting.length - done - failed}`);
}
if (process.argv[1]?.endsWith('metro-fights.ts')) await main(process.argv[2]);
