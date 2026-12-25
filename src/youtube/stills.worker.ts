import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, VideoSampleSink } from 'mediabunny';
import type { Range } from '../auto/shots';
import { GRID, same, stillRanges, type Look, type StillsMessage } from './stills';

const post = (message: StillsMessage) => (self as unknown as { postMessage(m: StillsMessage): void }).postMessage(message);
/** Seconds between two close looks, between two key frames when a recording has hardly any, and to a key frame so far away that a whole loading picture fits in between. */
const STEP = .5, RARE = 4, FAR = 3;

onmessage = async ({ data: { file } }: MessageEvent<{ file: File }>) => {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) return post({ problem: 'no video' });
    const { width, height } = GRID, sink = new VideoSampleSink(video), packets = new EncodedPacketSink(video), only = { metadataOnly: true }, duration = await input.computeDuration([video]);
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { alpha: false, willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'medium';
    let told = 0;
    const look = async (times: readonly number[]): Promise<Look[]> => {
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
      }
      return out;
    };
    let keys: number[] = [];
    for (let p = await packets.getFirstPacket(only); p; p = await packets.getNextKeyPacket(p, only)) if (!keys.length || p.timestamp - keys[keys.length - 1] >= 1) keys.push(p.timestamp);
    if (duration / keys.length > 12) keys = Array.from({ length: Math.ceil(duration / RARE) }, (_, i) => i * RARE);
    // A loading picture often has a single key frame, and the next one comes with the game: there a second look half a second later tells.
    const rough = await look(keys.flatMap((at, i) => (keys[i + 1] ?? duration) - at >= FAR ? [at, at + STEP] : [at])), still: Range[] = [], reach = Math.max(4, 2 * duration / keys.length);
    for (let i = 1; i < rough.length; i++) {
      if (!same(rough[i - 1].grid, rough[i].grid) || still.some(s => s.start < rough[i].time && s.end > rough[i - 1].time)) continue;
      // From here on in small steps, as far to both sides as the picture stands still. Half a second without a move is nothing special, so there only the next few are opened at first.
      const brief = rough[i].time - rough[i - 1].time < STEP + .1;
      let from = Math.max(0, rough[i - 1].time - (brief ? 0 : reach)), to = Math.min(duration, rough[i].time + (brief ? RARE : reach)), found: Range[] = [];
      for (let round = 0; round < 20; round++) {
        const times = Array.from({ length: Math.floor((to - from) / STEP) + 1 }, (_, k) => from + k * STEP);
        found = stillRanges(await look(times));
        const more = found.some(s => s.end > to - 1.5 * STEP) && to < duration - STEP, less = found.some(s => s.start < from + 1.5 * STEP) && from > STEP;
        if (!more && !less) break;
        if (more) to = Math.min(duration, to + reach); if (less) from = Math.max(0, from - reach);
      }
      still.push(...found);
    }
    post({ still: still.sort((a, b) => a.start - b.start) });
  } catch (error) { post({ problem: error instanceof Error ? error.message : String(error) }); } finally { input.dispose(); }
};
