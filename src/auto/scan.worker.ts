import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import { createLoudness, type Loudness } from './gunfire';
import { createObserver, LOOKS, READS } from './observe';
import type { ScanMessage } from './scan';
import { LOOK } from './shots';
import { SIGHTS } from './sight';

// Reads the whole recording once, on this device. Only small grids stay in memory, never the frames.
const post = (message: ScanMessage) => (self as unknown as { postMessage(m: ScanMessage): void }).postMessage(message);
// Pictures are gathered on a sheet and read back together: every read makes the graphics card finish its queue.
const LOOK_ROWS = 16, CROP_ROWS = 6, MARK_ROWS = 6;
/** The part of the work that is the sound of the whole recording. The page gives up on a worker that is silent for long, so a long recording has to speak up here as well. */
const HEARD = .06;

onmessage = async ({ data: { file, id } }: MessageEvent<{ file: File; id: string }>) => {
  post({ type: 'progress', progress: 0 });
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
    const observer = createObserver(id, width, height), { frame, crop: { x, y, width: w, height: h } } = observer;
    const crop = new OffscreenCanvas(w, h * CROP_ROWS).getContext('2d', { alpha: false, willReadFrequently: false })!;
    crop.imageSmoothingQuality = 'high';
    const { frame: tiny, crop: part } = observer.sight, marks = new OffscreenCanvas(part.width, part.height * MARK_ROWS).getContext('2d', { alpha: false, willReadFrequently: false })!, markTimes: number[] = [];
    marks.imageSmoothingQuality = 'high';
    const grey = new Uint8Array(LOOK.width * LOOK.height);
    const lookTimes: number[] = [], cropTimes: number[] = [];
    const readLooks = () => {
      if (!lookTimes.length) return;
      const { data } = small.getImageData(0, 0, LOOK.width, LOOK.height * lookTimes.length);
      lookTimes.forEach((time, row) => {
        for (let i = 0, p = row * grey.length * 4; i < grey.length; i++, p += 4) grey[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
        observer.look(time, grey);
      });
      lookTimes.length = 0;
    };
    const readCrops = () => {
      if (!cropTimes.length) return;
      const { data } = crop.getImageData(0, 0, w, h * cropTimes.length), size = w * h * 4;
      cropTimes.forEach((time, row) => observer.read(time, data.subarray(row * size, (row + 1) * size)));
      cropTimes.length = 0;
    };
    const readMarks = () => {
      if (!markTimes.length) return;
      const { data } = marks.getImageData(0, 0, part.width, part.height * markTimes.length), size = part.width * part.height * 4;
      markTimes.forEach((time, row) => observer.mark(time, data.subarray(row * size, (row + 1) * size)));
      markTimes.length = 0;
    };
    const begun = sound ? HEARD : 0;
    let frames = 0, nextLook = 0, nextRead = 0, nextMark = 0, told = 0, first = -1, last = 0;
    // A recording cut without writing it anew still holds what was cut off, before zero. No player shows it.
    for await (const sample of new VideoSampleSink(video).samples(0)) {
      try {
        const time = Math.max(0, sample.timestamp);
        if (first < 0) first = time;
        frames++; last = time;
        if (time < nextLook - .004 && time < nextRead - .004 && time < nextMark - .004) continue;
        if (time >= nextLook - .004) {
          nextLook = Math.max(nextLook + 1 / LOOKS, time + .5 / LOOKS);
          sample.draw(small, 0, lookTimes.length * LOOK.height, LOOK.width, LOOK.height);
          if (lookTimes.push(time) === LOOK_ROWS) readLooks();
        }
        if (time >= nextRead - .004) {
          nextRead = Math.max(nextRead + 1 / READS, time + .5 / READS);
          const top = cropTimes.length * h;
          crop.save(); crop.beginPath(); crop.rect(0, top, w, h); crop.clip();
          sample.draw(crop, -x, top - y, frame.width, frame.height);
          crop.restore();
          if (cropTimes.push(time) === CROP_ROWS) readCrops();
        }
        if (time >= nextMark - .004) {
          nextMark = Math.max(nextMark + 1 / SIGHTS, time + .5 / SIGHTS);
          const top = markTimes.length * part.height;
          marks.save(); marks.beginPath(); marks.rect(0, top, part.width, part.height); marks.clip();
          sample.draw(marks, -part.x, top - part.y, tiny.width, tiny.height);
          marks.restore();
          if (markTimes.push(time) === MARK_ROWS) readMarks();
        }
        const now = performance.now();
        if (now - told > 120) { told = now; post({ type: 'progress', progress: begun + (1 - begun) * Math.min(1, time / stated) }); }
      } finally { sample.close(); }
    }
    readLooks(); readCrops(); readMarks();
    // Putting a long recording together takes a while too.
    post({ type: 'progress', progress: 1 });
    // Nothing is planned beyond the last frame that really opened.
    const fps = frames > 1 ? (frames - 1) / (last - first) : 0, scan = observer.finish(fps ? Math.min(stated, last + 1 / fps) : stated, fps, sound);
    post(scan ? { type: 'done', scan } : { type: 'problem', kind: 'empty' });
  } catch (error) {
    post({ type: 'problem', kind: 'damaged', detail: error instanceof Error ? error.message : String(error) });
  } finally { input.dispose(); }
};

/** A recording without sound, or with sound this browser cannot decode, is still analysed by its picture. */
async function listen(input: Input, duration: number): Promise<Loudness | null> {
  const track = await input.getPrimaryAudioTrack();
  if (!track || !await track.canDecode()) return null;
  let meter: ReturnType<typeof createLoudness> | undefined, told = performance.now();
  try {
    for await (const sample of new AudioSampleSink(track).samples(0)) {
      try {
        const early = Math.min(sample.numberOfFrames, Math.max(0, Math.round(-sample.timestamp * sample.sampleRate)));
        meter ??= createLoudness(sample.sampleRate);
        meter.skip(Math.min(duration, Math.max(0, sample.timestamp)));
        const mono = new Float32Array(sample.numberOfFrames), plane = new Float32Array(sample.numberOfFrames), channels = Math.min(2, sample.numberOfChannels);
        for (let c = 0; c < channels; c++) {
          sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
          for (let i = 0; i < mono.length; i++) mono[i] += plane[i] / channels;
        }
        meter.add(mono.subarray(early));
        const now = performance.now();
        if (now - told > 800) { told = now; post({ type: 'progress', progress: HEARD * Math.min(1, sample.timestamp / duration) }); }
      } finally { sample.close(); }
    }
  } catch { /* A damaged sound track must not stop the picture. */ }
  return meter?.finish() ?? null;
}
