// look.ts <part> <parts> <out>: every reading of the game's own line in the clips of the library, with the line itself as a small grey picture, and two pictures of the band for every result. For an eye and for the rules; it leaves the machine only encrypted.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { createLoudness } from '../src/auto/gunfire';
import { createObserver, LOOKS, READS } from '../src/auto/observe';
import { readNotices } from '../src/auto/events';
import { LOOK } from '../src/auto/shots';
function read(args: readonly string[], size: number, take: (piece: Uint8Array, index: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-nostdin', '-protocol_whitelist', 'file,pipe', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let piece = new Uint8Array(size), filled = 0, index = 0, log = '';
    child.stderr.on('data', (text: Buffer) => { log = (log + text.toString('utf8')).slice(-60_000); });
    child.stdout.on('data', (data: Buffer) => { for (let at = 0; at < data.length;) { const part = Math.min(size - filled, data.length - at); piece.set(data.subarray(at, at + part), filled); filled += part; at += part; if (filled === size) { take(piece, index++); piece = new Uint8Array(size); filled = 0; } } });
    child.on('error', reject); child.on('close', code => code ? reject(new Error(`ffmpeg ${code}: ${log.slice(-300)}`)) : resolve(log));
  });
}
const [part, parts, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]]; mkdirSync(out, { recursive: true });
const items = (JSON.parse(readFileSync('library.json', 'utf8')).items as { id: string; p: string; m?: number[] }[]).sort((a, b) => a.id < b.id ? -1 : 1).filter((_, i) => i % parts === part), only = process.env.ONLY?.split(',').filter(Boolean);
for (const { id, p } of items) {
  if (only?.length && !only.some(o => id.includes(o))) continue;
  const begun = Date.now();
  try {
    const url = new URL(p); if (url.protocol !== 'https:') throw new Error('address');
    const answer = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(180_000) }); if (!answer.ok) throw new Error(`answer ${answer.status}`);
    const file = '/tmp/clip.mp4'; writeFileSync(file, new Uint8Array(await answer.arrayBuffer()));
    const input = ['-f', 'mov,mp4,m4a,3gp,3g2,mj2', '-i', file], about = await read([...input, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'], 1, () => {});
    const line = /Stream #0:\d+.*?: Video: (.+)/.exec(about)?.[1] ?? '', size = /, (\d{2,5})x(\d{2,5})/.exec(line), frames = Number([...about.matchAll(/frame=\s*(\d+)/g)].pop()?.[1] ?? 0);
    if (!size || frames < 30) throw new Error('no picture');
    const turned = /rotation of -?(?:90|270)/.test(about), width = Number(size[turned ? 2 : 1]), height = Number(size[turned ? 1 : 2]), colours = !/bt709|smpte170m|bt470bg|bt2020/.test(line) && height >= 720 ? ':in_color_matrix=bt709' : '';
    const observer = createObserver(id, width, height) as ReturnType<typeof createObserver> & { samples: any[] }, { frame, crop, samples } = observer, meter = createLoudness(48_000), kept = new Map<number, Uint8Array>();
    let looks = 0, heard = false;
    await Promise.all([
      read([...input, '-map', '0:v:0', '-vf', `fps=${LOOKS}:start_time=0,scale=${LOOK.width}:${LOOK.height}:flags=area${colours},format=gray`, '-f', 'rawvideo', 'pipe:1'], LOOK.width * LOOK.height, (grey, i) => { looks = i + 1; observer.look(i / LOOKS, grey); }),
      read([...input, '-map', '0:v:0', '-vf', `fps=${READS}:start_time=0,scale=${frame.width}:${frame.height}:flags=bicubic${colours},crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}:exact=1,format=rgba`, '-f', 'rawvideo', 'pipe:1'], crop.width * crop.height * 4, (rgba, i) => { observer.read(i / READS, new Uint8ClampedArray(rgba.buffer)); const s = samples[samples.length - 1]; if (s.plates.notice || s.plates.reward || s.sentence) kept.set(i, rgba); }),
      read([...input, '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'], 4096 * 4, mono => { heard = true; meter.add(new Float32Array(mono.buffer)); }).catch(() => ''),
    ]);
    const duration = looks / LOOKS, scan = observer.finish(duration, frames / duration, heard ? meter.finish() : null); if (!scan) throw new Error('nothing seen');
    // The line: three heights in front of its first letter, twenty after it, and a third above and below. How light blue every pixel is.
    const index: number[][] = [], grey: Buffer[] = [];
    for (const [i, data] of kept) {
      const n = samples[i].plates.notice; if (!n) continue;
      const h = n.height, x0 = Math.round(n.x - crop.x - 3 * h), y0 = Math.round(n.y - crop.y - .34 * h), w = Math.round(23 * h), t = Math.round(1.7 * h), g = Buffer.alloc(w * t);
      for (let y = 0; y < t; y++) for (let x = 0; x < w; x++) { const X = x + x0, Y = y + y0; if (X < 0 || Y < 0 || X >= crop.width || Y >= crop.height) continue; const q = (Y * crop.width + X) * 4; g[y * w + x] = Math.max(0, Math.min(255, Math.round((Math.min(data[q + 1], data[q + 2]) - data[q]) * 255 / 110))); }
      index.push([i, x0 + crop.x, y0 + crop.y, w, t, h]); grey.push(g);
    }
    writeFileSync(path.join(out, id + '.json.gz'), gzipSync(JSON.stringify({ id, frame, crop, scan: { ...scan, sound: null }, samples, index }, (_, v) => v instanceof Uint8Array ? [...v] : v)));
    writeFileSync(path.join(out, id + '.line.gz'), gzipSync(Buffer.concat(grey)));
    // Two moments of every result: the whole band with reward, line and counter.
    const notices = readNotices(samples, [...scan.cuts, ...scan.shots.map(s => s.start)]).filter(n => n.kind !== 'unclear'), said = scan.events.filter(e => (e.kind === 'elimination' || e.kind === 'knock') && !notices.some(n => Math.abs(n.time - e.result) < .05)), band = Math.round(frame.height * .17), half = Math.round(Math.min(frame.width / 2 - crop.x, frame.height * .4)), left = Math.round(frame.width / 2 - crop.x - half), shots: Buffer[] = [], list: unknown[] = [];
    for (const n of [...notices.map(n => ({ t: n.time, u: n.until, k: n.kind, b: n.badge, r: n.reward, c: n.counter, own: n.own, sure: n.certain, box: n.box })), ...said.map(e => ({ t: e.result, u: e.end, k: e.kind, b: 'said', r: false, c: false, own: e.own, sure: e.confidence >= .8, box: e.area && { y: e.area.top * frame.height, height: (e.area.bottom - e.area.top) * frame.height } }))].sort((a, b) => a.t - b.t)) {
      for (const off of [.45, 1.15]) {
        const want = Math.round(Math.min(n.t + off, n.u - .05) * READS), i = [...kept.keys()].reduce((a, b) => Math.abs(b - want) < Math.abs(a - want) ? b : a, -999), data = kept.get(i), m = samples[i]?.plates.notice ?? n.box; if (!data || !m) continue;
        const top = Math.max(0, Math.min(crop.height - band, Math.round(m.y + m.height / 2 - crop.y - band * .45))), g = Buffer.alloc(band * half * 2 * 3);
        for (let y = 0; y < band; y++) for (let x = 0; x < half * 2; x++) { const q = ((y + top) * crop.width + x + left) * 4, o = (y * half * 2 + x) * 3; if (x + left < 0 || x + left >= crop.width) continue; g[o] = data[q]; g[o + 1] = data[q + 1]; g[o + 2] = data[q + 2]; }
        shots.push(g); list.push({ ...n, box: undefined, at: i / READS });
      }
    }
    writeFileSync(path.join(out, id + '.band.gz'), gzipSync(Buffer.concat(shots))); writeFileSync(path.join(out, id + '.band.json'), JSON.stringify({ id, width: half * 2, height: band, list }));
    console.log(`${items.findIndex(i => i.id === id) + 1} of ${items.length}: ${duration.toFixed(0)} s, ${notices.length} lines, ${said.length} sentences, ${((Date.now() - begun) / 1000).toFixed(0)} s of work`);
  } catch (error) { console.log(`${items.findIndex(i => i.id === id) + 1} of ${items.length} failed: ${error instanceof Error ? error.message.slice(0, 160) : error}`); }
}
