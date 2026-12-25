import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, VideoSampleSink } from 'mediabunny';
import type { Range } from '../auto/shots';
import { GRID, same, stillRanges, type Look, type StillsMessage } from './stills';

const post = (message: StillsMessage) => (self as unknown as { postMessage(m: StillsMessage): void }).postMessage(message);
/** Seconds between two close looks, to a key frame so far away that a whole loading picture fits in between, and without a move that are more than a short rest of the player. */
const STEP = .5, FAR = 3, REST = 1.5;
/** Pictures without a move take hardly a tenth of the bytes of a game that runs. */
const LIGHT = .3;

onmessage = async ({ data: { file } }: MessageEvent<{ file: File }>) => {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) return post({ problem: 'no video' });
    const { width, height } = GRID, sink = new VideoSampleSink(video), packets = new EncodedPacketSink(video), only = { metadataOnly: true }, duration = await input.computeDuration([video]);
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { alpha: false, willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'medium';
    let told = 0;
    /** `calm`: only as long as the picture stays the same. */
    const look = async (times: readonly number[], calm = false): Promise<Look[]> => {
      const out: Look[] = [];
      for await (const sample of sink.samplesAtTimestamps(times)) {
        if (!sample) continue;
        try {
          sample.draw(ctx, 0, 0, width, height);
          const { data } = ctx.getImageData(0, 0, width, height);
          out.push({ time: sample.timestamp, grid: Uint8Array.from({ length: width * height }, (_, i) => (data[i * 4] * 2 + data[i * 4 + 1] * 5 + data[i * 4 + 2]) >> 3) });
        } finally { sample.close(); }
        const now = performance.now();
        if (now - told > 500) { told = now; post({ progress: 0 }); }
        if (calm && !same(out[0].grid, out[out.length - 1].grid)) break;
      }
      return out;
    };
    /** Bytes a second between these seconds, key frames aside. Nothing is opened for that. Some recorders write no picture at all while nothing moves: then the last one before counts for nothing. */
    const weight = async (from: number, to: number): Promise<number> => {
      let bytes = 0;
      for (let p = await packets.getPacket(from, only) ?? await packets.getFirstPacket(only); p && p.timestamp < to; p = await packets.getNextPacket(p, only)) if (p.type === 'delta' && p.timestamp >= from) bytes += p.byteLength;
      return bytes / (to - from);
    };
    const all: number[] = [], every = (from: number, to: number) => Array.from({ length: Math.floor((to - from) / STEP) + 1 }, (_, k) => from + k * STEP);
    for (let p = await packets.getFirstPacket(only); p; p = await packets.getNextKeyPacket(p, only)) all.push(p.timestamp);
    const lonely = new Set(all.filter((at, i) => (all[i + 1] ?? duration) - at >= FAR)), keys: number[] = [];
    for (const at of all) if (!keys.length || lonely.has(at) || at - keys[keys.length - 1] >= 1) keys.push(at);
    // With hardly any key frames every picture has to be opened anyway, and once is enough. What changes slowly is no still picture.
    if (duration / keys.length > 12) { const looks = await look(every(0, duration)), far = FAR / STEP; return post({ still: stillRanges(looks).filter(s => looks.some((l, i) => l.time >= s.start && looks[i + far]?.time <= s.end && same(l.grid, looks[i + far].grid))) }); }
    // A loading picture often has a single key frame, and the next one comes with the game: there a second look half a second later tells.
    const rough = await look(keys.flatMap(at => lonely.has(at) ? [at, at + STEP] : [at])), still: Range[] = [], reach = Math.max(4, 2 * duration / keys.length);
    for (let i = 1; i < rough.length; i++) {
      if (!same(rough[i - 1].grid, rough[i].grid) || still.some(s => s.start < rough[i].time && s.end > rough[i - 1].time)) continue;
      const { time, grid } = rough[i - 1];
      if (rough[i].time - time < STEP + .1) {
        // Half a second without a move is nothing special: first only as long as it lasts. If that is not enough, the same picture has to stand before the key frame. After a short rest it is only looked for where hardly anything moved.
        const calm = await look(every(time, Math.min(duration, time + FAR)), true), end = calm[calm.length - 1], before = end ? end.time - FAR : 0;
        if (!end || !same(grid, end.grid) && (before < 0 || end.time - time < REST && await weight(before, time) > LIGHT * await weight(end.time, Math.min(duration, end.time + 1)) || !(await look([before])).some(l => same(grid, l.grid)))) continue;
      }
      // From here on in small steps, as far to both sides as the picture stands still.
      let from = Math.max(0, time - reach), to = Math.min(duration, rough[i].time + reach), found: Range[] = [];
      for (let round = 0; round < 20; round++) {
        found = stillRanges(await look(every(from, to)));
        const more = found.some(s => s.end > to - 1.5 * STEP) && to < duration - STEP, less = found.some(s => s.start < from + 1.5 * STEP) && from > STEP;
        if (!more && !less) break;
        if (more) to = Math.min(duration, to + reach); if (less) from = Math.max(0, from - reach);
      }
      still.push(...found);
    }
    post({ still: still.sort((a, b) => a.start - b.start) });
  } catch (error) { post({ problem: error instanceof Error ? error.message : String(error) }); } finally { input.dispose(); }
};
