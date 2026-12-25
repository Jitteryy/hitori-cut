import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import type { Sample } from '../auto/events';
import { createObserver } from '../auto/observe';
import { readPlates } from '../auto/plates';
import type { Range } from '../auto/shots';
import { CLOSE_READS, type CloserMessage } from './closer';

// Reads the game's lines around the results at nearly every frame, on this device.
const post = (message: CloserMessage) => (self as unknown as { postMessage(m: CloserMessage): void }).postMessage(message);
const ROWS = 6;

onmessage = async ({ data: { file, windows } }: MessageEvent<{ file: File; windows: Range[] }>) => {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) return post({ problem: 'no video' });
    const { frame, crop: { x, y, width: w, height: h } } = createObserver('', await video.getDisplayWidth(), await video.getDisplayHeight()), samples: Sample[] = [], times: number[] = [], sink = new VideoSampleSink(video);
    const sheet = new OffscreenCanvas(w, h * ROWS).getContext('2d', { alpha: false, willReadFrequently: false })!;
    sheet.imageSmoothingQuality = 'high';
    const read = () => {
      if (!times.length) return;
      const { data } = sheet.getImageData(0, 0, w, h * times.length), size = w * h * 4;
      times.forEach((time, row) => samples.push({ time, plates: readPlates({ data: data.subarray(row * size, (row + 1) * size), width: w, height: h, x, y, frameWidth: frame.width, frameHeight: frame.height }) }));
      times.length = 0;
    };
    const all = windows.reduce((sum, r) => sum + r.end - r.start, 0);
    let done = 0, told = 0;
    for (const { start, end } of windows) {
      let next = start;
      for await (const sample of sink.samples(start, end)) {
        try {
          const time = sample.timestamp;
          if (time < next - .004) continue;
          next = Math.max(next + 1 / CLOSE_READS, time + .5 / CLOSE_READS);
          const top = times.length * h;
          sheet.save(); sheet.beginPath(); sheet.rect(0, top, w, h); sheet.clip();
          sample.draw(sheet, -x, top - y, frame.width, frame.height);
          sheet.restore();
          if (times.push(time) === ROWS) read();
          const now = performance.now();
          if (now - told > 200) { told = now; post({ progress: Math.min(1, (done + time - start) / all) }); }
        } finally { sample.close(); }
      }
      read(); done += end - start;
    }
    post({ samples, frame });
  } catch (error) { post({ problem: error instanceof Error ? error.message : String(error) }); } finally { input.dispose(); }
};
