import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import { createNames, LOOKS_A_PIECE, momentsOf, WINDOW, windowOf, type NamesMessage } from './names';
import type { Range } from './shots';

// Looks closely at the pieces that will be shown, on this device. Nothing but the answer leaves this thread.
const post = (message: NamesMessage) => (self as unknown as { postMessage(m: NamesMessage): void }).postMessage(message);

onmessage = async ({ data: { file, pieces } }: MessageEvent<{ file: File; pieces: Range[] }>) => {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack(), names = createNames(), height = await video?.getDisplayHeight() ?? 0, place = video && windowOf(await video.getDisplayWidth(), height);
    if (video && place) {
      const canvas = new OffscreenCanvas(WINDOW.width, WINDOW.height).getContext('2d', { alpha: false, willReadFrequently: false })!;
      canvas.imageSmoothingQuality = 'high';
      // In the order of the recording nothing is decoded twice.
      const moments = [...pieces].sort((a, b) => a.start - b.start).flatMap(momentsOf);
      let at = 0;
      for await (const sample of new VideoSampleSink(video).samplesAtTimestamps(moments)) {
        if (at++ % LOOKS_A_PIECE === 0) names.piece();
        if (!sample) continue;
        try { sample.draw(canvas, place.x, 0, place.width, height, 0, 0, WINDOW.width, WINDOW.height); } finally { sample.close(); }
        names.add(canvas.getImageData(0, 0, WINDOW.width, WINDOW.height).data);
      }
    }
    post({ names: names.finish() });
  } catch (error) { post({ problem: error instanceof Error ? error.message : String(error) }); } finally { input.dispose(); }
};
