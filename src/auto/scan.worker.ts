import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import { fightEvents, type Sample } from './events';
import { createLoudness, gunshots, type Loudness } from './gunfire';
import { NOTICE_AREA, readPlates } from './plates';
import type { Scan, ScanMessage } from './scan';
import { createLooker, createOverlay, findShots, LOOK } from './shots';

// Reads the whole recording once, on this device. Only small grids stay in memory, never the frames.
const post = (message: ScanMessage) => (self as unknown as { postMessage(m: ScanMessage): void }).postMessage(message);
const LOOKS = 30, READS = 10;
// Pictures are gathered on a sheet and read back together: every read makes the graphics card finish its queue.
const LOOK_ROWS = 16, CROP_ROWS = 6;

onmessage = async ({ data: { file, id } }: MessageEvent<{ file: File; id: string }>) => {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    if (!await input.canRead()) return post({ type: 'problem', kind: 'damaged' });
    const video = await input.getPrimaryVideoTrack();
    if (!video) return post({ type: 'problem', kind: 'empty' });
    if (!await video.canDecode()) return post({ type: 'problem', kind: 'codec', codec: await video.getCodec() ?? undefined });
    const stated = await input.computeDuration([video]), width = await video.getDisplayWidth(), height = await video.getDisplayHeight();
    // A file cut off while it was being copied has an index without an end.
    if (!(stated > 0)) return post({ type: 'problem', kind: 'damaged' });
    const sound = await listen(input, stated);
    // Not willReadFrequently: the frame stays on the graphics card, only the small picture is read back (four times faster).
    const small = new OffscreenCanvas(LOOK.width, LOOK.height * LOOK_ROWS).getContext('2d', { alpha: false, willReadFrequently: false })!;
    small.imageSmoothingQuality = 'high';
    const scale = Math.min(1, 720 / height), fw = Math.round(width * scale), fh = Math.round(height * scale);
    const x = Math.round(fw * NOTICE_AREA.left), y = Math.round(fh * NOTICE_AREA.top), w = Math.round(fw * (NOTICE_AREA.right - NOTICE_AREA.left)), h = Math.round(fh * (NOTICE_AREA.bottom - NOTICE_AREA.top));
    const crop = new OffscreenCanvas(w, h * CROP_ROWS).getContext('2d', { alpha: false, willReadFrequently: false })!;
    crop.imageSmoothingQuality = 'high';
    const looker = createLooker(), overlay = createOverlay(width / height), samples: Sample[] = [], grey = new Uint8Array(LOOK.width * LOOK.height);
    const lookTimes: number[] = [], cropTimes: number[] = [];
    const readLooks = () => {
      if (!lookTimes.length) return;
      const { data } = small.getImageData(0, 0, LOOK.width, LOOK.height * lookTimes.length);
      lookTimes.forEach((time, row) => {
        for (let i = 0, p = row * grey.length * 4; i < grey.length; i++, p += 4) grey[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
        if (looker.looks.length % 3 === 0) overlay.add(grey);
        looker.add(time, grey);
      });
      lookTimes.length = 0;
    };
    const readCrops = () => {
      if (!cropTimes.length) return;
      const { data } = crop.getImageData(0, 0, w, h * cropTimes.length), size = w * h * 4;
      cropTimes.forEach((time, row) => samples.push({ time, plates: readPlates({ data: data.subarray(row * size, (row + 1) * size), width: w, height: h, x, y, frameWidth: fw, frameHeight: fh }) }));
      cropTimes.length = 0;
    };
    let frames = 0, nextLook = 0, nextRead = 0, told = 0, first = -1, last = 0;
    for await (const sample of new VideoSampleSink(video).samples()) {
      try {
        const time = sample.timestamp;
        if (first < 0) first = time;
        frames++; last = time;
        if (time < nextLook - .004 && time < nextRead - .004) continue;
        if (time >= nextLook - .004) {
          nextLook = Math.max(nextLook + 1 / LOOKS, time + .5 / LOOKS);
          sample.draw(small, 0, lookTimes.length * LOOK.height, LOOK.width, LOOK.height);
          if (lookTimes.push(time) === LOOK_ROWS) readLooks();
        }
        if (time >= nextRead - .004) {
          nextRead = Math.max(nextRead + 1 / READS, time + .5 / READS);
          const top = cropTimes.length * h;
          crop.save(); crop.beginPath(); crop.rect(0, top, w, h); crop.clip();
          sample.draw(crop, -x, top - y, fw, fh);
          crop.restore();
          if (cropTimes.push(time) === CROP_ROWS) readCrops();
        }
        const now = performance.now();
        if (now - told > 120) { told = now; post({ type: 'progress', progress: Math.min(1, time / stated) }); }
      } finally { sample.close(); }
    }
    readLooks(); readCrops();
    if (!samples.length) return post({ type: 'problem', kind: 'empty' });
    // Nothing is planned beyond the last frame that really opened.
    const fps = frames > 1 ? (frames - 1) / (last - first) : 0, duration = fps ? Math.min(stated, last + 1 / fps) : stated;
    const { shots, cuts, jumps } = findShots(looker.looks, duration);
    const scan: Scan = {
      duration, width, height, fps, sound, clutter: overlay.share(),
      shots, cuts: cuts.map(c => c.time), jumps,
      events: fightEvents(id, { samples, shots, cuts: cuts.map(c => c.time), gunshots: gunshots(sound), width: fw, height: fh }),
    };
    post({ type: 'done', scan });
  } catch (error) {
    post({ type: 'problem', kind: 'damaged', detail: error instanceof Error ? error.message : String(error) });
  } finally { input.dispose(); }
};

/** A recording without sound, or with sound this browser cannot decode, is still analysed by its picture. */
async function listen(input: Input, duration: number): Promise<Loudness | null> {
  const track = await input.getPrimaryAudioTrack();
  if (!track || !await track.canDecode()) return null;
  let meter: ReturnType<typeof createLoudness> | undefined;
  try {
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        meter ??= createLoudness(sample.sampleRate);
        meter.skip(Math.min(duration, sample.timestamp));
        const mono = new Float32Array(sample.numberOfFrames), plane = new Float32Array(sample.numberOfFrames), channels = Math.min(2, sample.numberOfChannels);
        for (let c = 0; c < channels; c++) {
          sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
          for (let i = 0; i < mono.length; i++) mono[i] += plane[i] / channels;
        }
        meter.add(mono);
      } finally { sample.close(); }
    }
  } catch { /* A damaged sound track must not stop the picture. */ }
  return meter?.finish() ?? null;
}
