// Everything the page would find out about a clip, found out beforehand: the same rules, fed by FFmpeg instead of the browser's decoder.
// The moments of the frames come from the page's own reader of MP4 files, so a time here is the time of the very same frame there.
import { spawn } from 'node:child_process';
import { ALL_FORMATS, EncodedPacketSink, FilePathSource, Input } from 'mediabunny';
import type { Sample } from '../src/auto/events';
import { createLoudness, type Loudness } from '../src/auto/gunfire';
import { CLEAN, covering, createNames, LOOKS_A_PIECE, momentsOf, placed, WINDOW, windowsOf, type Names } from '../src/auto/names';
import { createObserver, LOOKS, READS } from '../src/auto/observe';
import { readPlates } from '../src/auto/plates';
import type { Scan } from '../src/auto/scan';
import { LOOK, type Range } from '../src/auto/shots';
import { SIGHTS } from '../src/auto/sight';
import { GLOW, glowBox, lightOf } from '../src/auto/sound/flash';
import type { Seen } from '../src/auto/sound/place-shots';
import { AROUND, countShots, GROUP, KEYS, looksAt, SHAPES, type Watched } from '../src/auto/sound/read-shots';
import { createPanelSearch, DIGITS, digitsOf, LINES, type Box, type Panel } from '../src/auto/sound/shotcounter';
import { SHAPE } from '../src/auto/sound/weapon';
import { CLOSE_READS, closeWindows, refine } from '../src/youtube/closer';
import { stretches } from '../src/youtube/fire';
import { GRID, searchStills } from '../src/youtube/stills';

const FFMPEG = process.env.FFMPEG ?? 'ffmpeg', THREADS = process.env.THREADS ?? '0';
const PLAIN = ['-f', 'mov,mp4,m4a,3gp,3g2,mj2'];
/** Loud colours keep their edges only when every point gets a colour of its own, as on a graphics card. */
const FINE = '+full_chroma_int+accurate_rnd';

/** Frames of one size, taken out of the recording at some places. */
type Job = { /** Numbers of the frames, in order. */ picks: readonly number[]; filter: string; width: number; height: number; take(rgba: Uint8ClampedArray, index: number): void };
/** One frame after another at an even pace is one term; so a list of thousands stays short. */
function chosen(picks: readonly number[]): string {
  const terms: string[] = [];
  for (let i = 0; i < picks.length;) {
    let last = i + 1;
    const step = picks[last] - picks[i];
    while (last + 1 < picks.length && picks[last + 1] - picks[last] === step) last++;
    if (last >= picks.length || last === i + 1) { terms.push(`eq(n\\,${picks[i]})`); i++; }
    else { terms.push(`between(n\\,${picks[i]}\\,${picks[last]})${step > 1 ? `*not(mod(n-${picks[i]}\\,${step}))` : ''}`); i = last + 1; }
  }
  return terms.join('+');
}
/** Runs FFmpeg once and hands every wanted picture out. All pictures of a job come in order. */
async function pictures(file: string, jobs: readonly Job[]): Promise<void> {
  const some = jobs.filter(j => j.picks.length);
  if (!some.length) return;
  const graph = [`[0:v:0]split=${some.length}${some.map((_, i) => `[a${i}]`).join('')}`, ...some.map((j, i) => `[a${i}]select='${chosen(j.picks)}',${j.filter}[b${i}]`)].join(';');
  const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-v', 'error', '-threads', THREADS, '-protocol_whitelist', 'file,pipe', ...PLAIN, '-i', file, '-filter_complex', graph, ...some.flatMap((_, i) => ['-map', `[b${i}]`, '-fps_mode', 'passthrough', '-f', 'rawvideo', `pipe:${i + 3}`])], { stdio: ['ignore', 'ignore', 'pipe', ...some.map(() => 'pipe' as const)] });
  const timer = setTimeout(() => child.kill('SIGKILL'), 600_000);
  let log = '';
  child.stderr!.on('data', (text: Buffer) => { log = (log + text.toString('utf8')).slice(-2000); });
  const counts = some.map((job, i) => {
    const piece = new Uint8ClampedArray(job.width * job.height * 4);
    let filled = 0, count = 0;
    (child.stdio[i + 3] as NodeJS.ReadableStream).on('data', (data: Buffer) => { for (let at = 0; at < data.length;) { const part = Math.min(piece.length - filled, data.length - at); piece.set(data.subarray(at, at + part), filled); filled += part; at += part; if (filled === piece.length) { if (count < job.picks.length) job.take(piece, job.picks[count]); count++; filled = 0; } } });
    return () => count;
  });
  await new Promise<void>((resolve, reject) => { child.on('error', reject); child.on('close', code => { if (code) reject(new Error(`ffmpeg ${code}: ${log.slice(-300)}`)); else resolve(); }); }).finally(() => clearTimeout(timer));
  some.forEach((job, i) => { if (counts[i]() !== job.picks.length) throw new Error(`${counts[i]()} pictures instead of ${job.picks.length}`); });
}

const even = (v: number) => Math.floor(v / 2) * 2;
type Video = { file: string; width: number; height: number; /** Every frame, in the order they are shown. */ times: readonly number[]; keys: readonly number[]; stated: number; /** Hint for FFmpeg. */ colours: string; rate: number };
export async function open(file: string): Promise<Video | null> {
  const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(file) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) return null;
    const times: number[] = [], keys: number[] = [], width = await video.getDisplayWidth(), height = await video.getDisplayHeight(), { matrix } = await video.getColorSpace();
    for await (const { timestamp, type } of new EncodedPacketSink(video).packets(undefined, undefined, { metadataOnly: true })) { times.push(timestamp); if (type === 'key') keys.push(timestamp); }
    // Without a note in the file a browser takes the colours of a large picture for BT.709, FFmpeg takes them for BT.601.
    return { file, width, height, times: times.sort((a, b) => a - b), keys, stated: await input.computeDuration([video]), colours: !matrix && height >= 720 ? ':in_color_matrix=bt709' : '', rate: await (await input.getPrimaryAudioTrack())?.getSampleRate() ?? 0 };
  } finally { input.dispose(); }
}

/** The frame that is on the screen at a moment, -1 before the first one. */
function shownAt(times: readonly number[], time: number): number {
  let low = -1, high = times.length;
  while (high - low > 1) { const middle = low + high >> 1; if (times[middle] <= time) low = middle; else high = middle; }
  return low;
}
/** The frames the page takes at so many looks a second between two moments. */
function paced(times: readonly number[], rate: number, start = 0, end = Infinity): number[] {
  const out: number[] = [];
  let next = start;
  for (let i = Math.max(0, start ? shownAt(times, start) : 0); i < times.length && times[i] < end; i++) if (times[i] >= next - .004) { next = Math.max(next + 1 / rate, times[i] + .5 / rate); out.push(i); }
  return out;
}
/** Pictures at some moments, in the order of the moments. */
async function at(video: Video, moments: readonly number[], jobs: readonly (Pick<Job, 'filter' | 'width' | 'height'> & { take(rgba: Uint8ClampedArray, look: number): void })[]): Promise<void> {
  const frames = moments.map(m => shownAt(video.times, m)), looks = new Map<number, number[]>();
  frames.forEach((f, look) => { if (f >= 0) looks.set(f, [...looks.get(f) ?? [], look]); });
  const picks = [...looks.keys()].sort((a, b) => a - b);
  await pictures(video.file, jobs.map(job => ({ ...job, picks, take: (rgba: Uint8ClampedArray, f: number) => { for (const look of looks.get(f)!) job.take(rgba, look); } })));
}

async function listen({ file, rate, stated }: Video): Promise<Loudness | null> {
  if (!rate) return null;
  const meter = createLoudness(rate), size = 16384, block = new Uint8Array(size);
  let filled = 0, heard = false;
  await new Promise<void>(resolve => {
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-v', 'error', '-threads', '1', '-protocol_whitelist', 'file,pipe', ...PLAIN, '-i', file, '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', String(rate), '-t', String(stated), '-f', 'f32le', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', (data: Buffer) => { for (let from = 0; from < data.length;) { const part = Math.min(size - filled, data.length - from); block.set(data.subarray(from, from + part), filled); filled += part; from += part; if (filled === size) { heard = true; meter.add(new Float32Array(block.buffer)); filled = 0; } } });
    // A clip without sound is judged by its picture.
    child.on('error', () => resolve()); child.on('close', () => resolve());
  });
  return heard ? meter.finish() : null;
}

/** The first look: the fights, the cuts, the light. And one small grid of every frame, for the still pictures. */
export async function firstLook(video: Video, id: string): Promise<{ scan: Scan | null; still: Range[] }> {
  const { times, width, height, colours, stated } = video, observer = createObserver(id, width, height), { frame, crop, sight: { frame: tiny, crop: part } } = observer, grey = new Uint8Array(LOOK.width * LOOK.height), grids: Uint8Array[] = [];
  const small = (w: number, h: number, flags = 'area') => `scale=${w}:${h}:flags=${flags}${FINE}${colours},format=rgba`, all = times.map((_, i) => i);
  // A pure colour is only found when the points get their colours first and are made smaller then.
  const colour = `scale=${even(width)}:${even(height)}:flags=bicubic${FINE}${colours},format=rgba`;
  const [sound] = await Promise.all([listen(video), pictures(video.file, [
    { picks: paced(times, LOOKS), filter: small(LOOK.width, LOOK.height), ...LOOK, take(data, i) { for (let k = 0, p = 0; k < grey.length; k++, p += 4) grey[k] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8; observer.look(times[i], grey); } },
    { picks: paced(times, READS), filter: `${small(frame.width, frame.height, 'bicubic')},crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`, width: crop.width, height: crop.height, take: (data, i) => observer.read(times[i], data) },
    { picks: paced(times, SIGHTS), filter: `${colour},scale=${tiny.width}:${tiny.height}:flags=area,crop=${part.width}:${part.height}:${part.x}:${part.y}`, width: part.width, height: part.height, take: (data, i) => observer.mark(times[i], data) },
    { picks: all, filter: small(GRID.width, GRID.height), ...GRID, take: data => { grids.push(Uint8Array.from({ length: GRID.width * GRID.height }, (_, k) => (data[k * 4] * 2 + data[k * 4 + 1] * 5 + data[k * 4 + 2]) >> 3)); } },
  ])]);
  const last = times[times.length - 1], fps = times.length > 1 ? (times.length - 1) / (last - times[0]) : 0, keys = video.keys.filter((k, i, list) => !i || k - list[i - 1] >= 1);
  const still = await searchStills(keys, stated, async moments => moments.flatMap(m => { const n = shownAt(times, m); return n < 0 ? [] : [{ time: times[n], grid: grids[n] }]; }));
  return { scan: observer.finish(fps ? Math.min(stated, last + 1 / fps) : stated, fps, sound), still };
}

/** The closer look at every result. */
export async function closer(video: Video, scan: Scan): Promise<Scan> {
  const { times, width, height, colours } = video, { frame, crop } = createObserver('', width, height), samples: Sample[] = [], windows = closeWindows(scan), picks = [...new Set(windows.flatMap(w => paced(times, CLOSE_READS, w.start, w.end)))].sort((a, b) => a - b);
  await pictures(video.file, [{ picks, filter: `scale=${frame.width}:${frame.height}:flags=bicubic${FINE}${colours},format=rgba,crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`, width: crop.width, height: crop.height,
    take: (data, i) => { samples.push({ time: times[i], plates: readPlates({ data, ...crop, frameWidth: frame.width, frameHeight: frame.height }) }); } }]);
  return windows.length ? refine(scan, samples, frame) : scan;
}

/** What somebody laid over some pieces, in the whole width. */
export async function overlays(video: Video, pieces: readonly Range[]): Promise<Names> {
  const { width, height, colours } = video, places = windowsOf(width, height), order = [...pieces].sort((a, b) => a.start - b.start), looks: Uint8ClampedArray[][] = [];
  if (!places.length || !order.length) return CLEAN;
  await at(video, order.flatMap(momentsOf), places.map((place, i) => ({ ...WINDOW, filter: `crop=${Math.round(place.width)}:ih:${Math.round(place.x)}:0:exact=1,scale=${WINDOW.width}:${WINDOW.height}:flags=area${FINE}${colours},format=rgba`, take: (data: Uint8ClampedArray, look: number) => { (looks[look] ??= [])[i] = data.slice(); } })));
  const names = createNames(places.length);
  for (let look = 0; look < order.length * LOOKS_A_PIECE; look++) { if (look % LOOKS_A_PIECE === 0) names.piece(); looks[look]?.forEach((data, i) => names.add(data, i)); }
  return covering(placed(names.finish(), places, width));
}

/** A part of a picture at another size, every new point a mean of what lies under it, as a canvas draws it. */
function drawn(from: Uint8ClampedArray, wide: number, high: number, box: Box, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const weights = (start: number, length: number, size: number, most: number) => Array.from({ length: size }, (_, i) => {
    const scale = length / size, reach = Math.max(1, scale), middle = start + (i + .5) * scale - .5, out: [number, number][] = [];
    for (let k = Math.ceil(middle - reach); k <= Math.floor(middle + reach); k++) { const w = 1 - Math.abs(k - middle) / reach; if (w > 0) out.push([Math.min(most - 1, Math.max(0, k)), w]); }
    const sum = out.reduce((n, [, w]) => n + w, 0);
    return out.map(([k, w]) => [k, w / sum] as const);
  });
  const across = weights(box.x, box.width, width, wide), down = weights(box.y, box.height, height, high), rows = new Float32Array(width * high * 3), out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < high; y++) for (let x = 0; x < width; x++) for (const [k, w] of across[x]) for (let c = 0; c < 3; c++) rows[(y * width + x) * 3 + c] += from[(y * wide + k) * 4 + c] * w;
  for (let y = 0, p = 0; y < height; y++) for (let x = 0; x < width; x++, p += 4) { for (let c = 0; c < 3; c++) { let v = 0; for (const [k, w] of down[y]) v += rows[(k * width + x) * 3 + c] * w; out[p + c] = v; } out[p + 3] = 255; }
  return out;
}

/** So many small pictures wait before they are counted, as on the page. */
const HELD = 6000;
/** Every own shot of the whole recording. */
export async function watch(video: Video, duration: number, joints: readonly number[]): Promise<(Range & { seen: Seen })[]> {
  const { times, width, height, colours, file } = video, k = height / LINES, pieces = stretches([{ start: 0, end: duration }]);
  const find = async (moments: readonly number[], whole: boolean): Promise<Panel[]> => {
    const search = createPanelSearch(width, height, whole), { box } = search, looks: Uint8ClampedArray[] = [], tall = LINES, wide = Math.round(width * LINES / height);
    await at(video, moments, [{ filter: `scale=${wide}:${tall}:flags=bilinear${FINE}${colours},format=rgba,crop=${Math.min(box.width, wide - box.x)}:${box.height}:${box.x}:${box.y}`, width: Math.min(box.width, wide - box.x), height: box.height, take: (data, look) => { looks[look] = data.slice(); } }]);
    moments.forEach((_, look) => { if (look % GROUP === 0) search.piece(); if (looks[look]) search.add(looks[look]); });
    return search.finish();
  };
  const moments = pieces.flatMap(looksAt);
  let panels = await find(moments, false);
  if (!panels.length) {
    const length = video.stated, keys = [...new Set(Array.from({ length: KEYS }, (_, i) => video.keys[shownAt(video.keys, (i + .5) * length / KEYS)]).filter(v => v !== undefined))].sort((a, b) => a - b);
    panels = await find(keys, false);
    if (!panels.length) panels = await find(moments, true);
  }
  // One even box around the counter and the weapon of every panel; the exact places are cut out of it here.
  const scaled = ({ x, y, width: w, height: h }: Box): Box => ({ x: x * k, y: y * k, width: w * k, height: h * k }), boxes = panels.map(p => { const { x, y, width: w, height: h } = scaled(p), left = Math.max(0, even(x) - 4), top = Math.max(0, even(y) - 4); return { x: left, y: top, width: Math.min(even(width) - left, even(w + x - left) + 8), height: Math.min(even(height) - top, even(h + y - top) + 8) }; });
  const inside = (box: Box, own: Box): Box => ({ ...own, x: own.x - box.x, y: own.y - box.y }), glow = glowBox(width, height), light: Float32Array[] = [], digits: Uint8ClampedArray[][] = panels.map(() => []), all: Seen[] = [], read: Watched[] = [], steps: number[] = [];
  // Which frames show the shape of the weapon, as the page picks them.
  const owner = new Int32Array(times.length).fill(-1), shape = new Set<number>(), reach = pieces.map(({ start, end }) => ({ from: Math.max(0, shownAt(times, Math.max(0, start - AROUND))), to: shownAt(times, end + AROUND - 1e-9) + 1 }));
  pieces.forEach(({ start, end }, n) => { let next = start; for (let i = reach[n].from; i < reach[n].to; i++) { owner[i] = n; if (times[i] >= next && times[i] < end) { next = times[i] + SHAPES; shape.add(i); } } });
  const shapes = panels.map(() => new Map<number, Uint8ClampedArray>()), picks = times.map((_, i) => i).filter(i => owner[i] >= 0);
  let counted = 0, waiting = 0;
  /** Counts what is complete: a piece needs its last frame from every one of the pictures. */
  const count = (frame: number) => {
    while (read.length + counted < pieces.length && frame >= reach[read.length + counted].to - 1) {
      const n = read.length + counted, { start, end } = pieces[n], { from, to } = reach[n], own = Array.from({ length: to - from }, (_, i) => from + i);
      own.slice(1).forEach(i => steps.push(times[i] - times[i - 1]));
      read.push({ start: Math.max(0, start - AROUND), end: end + AROUND, times: own.map(i => times[i]), light: own.map(i => light[i]), crops: own.map(i => digits.map(d => d[i] as Uint8ClampedArray)), shapes: shapes.map(s => own.flatMap(i => times[i] >= start && times[i] < end && shape.has(i) ? [s.get(i)!] : [])) });
      waiting += own.length * panels.length;
      if (waiting < HELD && n < pieces.length - 1) continue;
      all.push(...countShots(panels, read, steps, joints, width, height)); counted += read.length; read.length = waiting = 0;
      const keep = reach[n + 1]?.from ?? to;
      for (const list of [light, ...digits] as unknown[][]) for (let i = from - 1; i >= 0 && list[i] !== undefined; i--) delete list[i];
      for (const list of [light, ...digits] as unknown[][]) for (let i = from; i < keep; i++) delete list[i];
    }
  };
  const latest = [-1, ...panels.map(() => -1)], done = (job: number, i: number) => { latest[job] = i; count(Math.min(...latest)); };
  await pictures(file, [
    { picks, filter: `crop=${even(glow.width)}:${even(glow.height)}:${even(glow.x)}:${even(glow.y)},scale=${GLOW.width}:${GLOW.height}:flags=area${FINE}${colours},format=rgba`, ...GLOW, take: (data, i) => { light[i] = lightOf(data); done(0, i); } },
    ...boxes.map((box, p) => ({ picks, filter: `crop=${box.width}:${box.height}:${box.x}:${box.y},scale=${box.width}:${box.height}:flags=bicubic${FINE}${colours},format=rgba`, width: box.width, height: box.height, take: (data: Uint8ClampedArray, i: number) => {
      digits[p][i] = drawn(data, box.width, box.height, inside(box, scaled(digitsOf(panels[p]))), DIGITS.width, DIGITS.height);
      if (shape.has(i)) shapes[p].set(i, drawn(data, box.width, box.height, inside(box, scaled(panels[p])), SHAPE.width, SHAPE.height));
      done(p + 1, i);
    } })),
  ]);
  return pieces.map((piece, n) => ({ ...piece, seen: all[n] }));
}
