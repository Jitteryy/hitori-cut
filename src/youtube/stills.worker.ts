import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, VideoSampleSink } from 'mediabunny';
import { GRID, searchStills, type Look, type StillsMessage } from './stills';

const post = (message: StillsMessage) => (self as unknown as { postMessage(m: StillsMessage): void }).postMessage(message);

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
    const keys: number[] = [];
    for (let p = await packets.getFirstPacket(only); p; p = await packets.getNextKeyPacket(p, only)) if (!keys.length || p.timestamp - keys[keys.length - 1] >= 1) keys.push(p.timestamp);
    post({ still: await searchStills(keys, duration, look) });
  } catch (error) { post({ problem: error instanceof Error ? error.message : String(error) }); } finally { input.dispose(); }
};
