import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import { createNames, LOOKS_A_PIECE, momentsOf, WINDOW, windowOf, windowsOf, type NamesMessage } from './names';
import type { Range } from './shots';

// Looks closely at the pieces that will be shown, on this device. Nothing but the answer leaves this thread.
const post = (message: NamesMessage) => (self as unknown as { postMessage(m: NamesMessage): void }).postMessage(message);

onmessage = async ({ data: { file, pieces, wide } }: MessageEvent<{ file: File; pieces: Range[]; wide?: boolean }>) => {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack(), width = await video?.getDisplayWidth() ?? 0, height = await video?.getDisplayHeight() ?? 0, middle = video && windowOf(width, height), places = middle ? wide ? windowsOf(width, height) : [middle] : [], names = createNames(Math.max(1, places.length));
    if (video && places.length) {
      const canvas = new OffscreenCanvas(WINDOW.width, WINDOW.height).getContext('2d', { alpha: false, willReadFrequently: false })!;
      canvas.imageSmoothingQuality = 'high';
      // In the order of the recording nothing is decoded twice.
      const moments = [...pieces].sort((a, b) => a.start - b.start).flatMap(momentsOf);
      let at = 0;
      for await (const sample of new VideoSampleSink(video).samplesAtTimestamps(moments)) {
        if (at++ % LOOKS_A_PIECE === 0) names.piece();
        if (!sample) continue;
        try {
          for (const [i, place] of places.entries()) { sample.draw(canvas, place.x, 0, place.width, height, 0, 0, WINDOW.width, WINDOW.height); names.add(canvas.getImageData(0, 0, WINDOW.width, WINDOW.height).data, i); }
        } finally { sample.close(); }
      }
    }
    const found = names.finish(), stays = found.stays?.map(({ left, right, ...rest }) => { const n = Math.floor(left / 2), { x, width: wide } = places[n], at = (v: number) => (x + (v - n * 2) * wide) / width; return { left: at(left), right: at(right), ...rest }; });
    post({ names: stays ? { ...found, stays } : found });
  } catch (error) { post({ problem: error instanceof Error ? error.message : String(error) }); } finally { input.dispose(); }
};
