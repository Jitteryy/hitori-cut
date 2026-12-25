import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import { countLight, gradeOf } from '../grade';
import { blackBorders, greyOf } from './borders';
import type { Area } from './events';
import { covering, createNames, LOOKS_A_PIECE, momentsOf, WINDOW, windowOf, windowsOf, type Names, type NamesMessage } from './names';
import type { Range } from './shots';

/** The whole recording, small: enough to see black bars. Three looks at every piece. */
const WHOLE = { width: 160, height: 480 } as const, SPARSE = LOOKS_A_PIECE / 3;
/** The compass and the buttons say nothing about the light of a scene, and black bars even less: how high they are is known at the end, so the light is counted by rows. Both pictures have the same number of them. */
const SCENE = { from: .08, to: .86 }, HEIGHT = WINDOW.height;

// Looks closely at the pieces that will be shown, on this device. Nothing but the answer leaves this thread.
const post = (message: NamesMessage) => (self as unknown as { postMessage(m: NamesMessage): void }).postMessage(message);

onmessage = async ({ data: { file, pieces, wide } }: MessageEvent<{ file: File; pieces: Range[]; wide?: boolean }>) => {
  post({ progress: 0 });
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack(), width = await video?.getDisplayWidth() ?? 0, height = await video?.getDisplayHeight() ?? 0, middle = video && windowOf(width, height), places = middle ? wide ? windowsOf(width, height) : [middle] : [], names = createNames(Math.max(1, places.length)), looks: Uint8Array[] = [], light: Names['light'] = [];
    if (video && (places.length || !wide)) {
      const [canvas, whole] = [WINDOW, WHOLE].map(size => { const c = new OffscreenCanvas(size.width, size.height).getContext('2d', { alpha: false, willReadFrequently: false })!; c.imageSmoothingQuality = 'high'; return c; });
      // In the order of the recording nothing is decoded twice.
      const order = [...pieces].sort((a, b) => a.start - b.start), counts = order.map(() => new Uint32Array(wide ? 0 : HEIGHT * 256)), count = (data: Uint8ClampedArray, piece: Uint32Array) => { const row = data.length / HEIGHT; for (let y = 0; y < HEIGHT; y++) countLight(data.subarray(y * row, (y + 1) * row), piece.subarray(y * 256, (y + 1) * 256)); };
      let at = 0, told = performance.now();
      for await (const sample of new VideoSampleSink(video).samplesAtTimestamps(order.flatMap(momentsOf))) {
        const piece = counts[Math.floor(at / LOOKS_A_PIECE)], look = at++ % LOOKS_A_PIECE;
        if (!look) names.piece();
        if (!sample) continue;
        try {
          if (look % SPARSE === 1) { sample.draw(whole, 0, 0, width, height, 0, 0, WHOLE.width, WHOLE.height); const { data } = whole.getImageData(0, 0, WHOLE.width, WHOLE.height); looks.push(greyOf(data)); if (!places.length) count(data, piece); }
          for (const [i, place] of places.entries()) { sample.draw(canvas, place.x, 0, place.width, height, 0, 0, WINDOW.width, WINDOW.height); const { data } = canvas.getImageData(0, 0, WINDOW.width, WINDOW.height); names.add(data, i); if (!wide && !i) count(data, piece); }
        } finally { sample.close(); }
        const now = performance.now();
        if (now - told > 500) { told = now; post({ progress: at }); }
      }
      if (!wide) {
        const { top, bottom } = blackBorders(looks, WHOLE.width, WHOLE.height), [from, to] = [SCENE.from, SCENE.to].map(v => Math.round(HEIGHT * (top + (1 - top - bottom) * v)));
        for (const [i, { start }] of order.entries()) { const all = new Uint32Array(256); for (let n = from * 256; n < to * 256; n++) all[n % 256] += counts[i][n]; const grade = gradeOf(all); if (grade) light.push({ start, grade }); }
      }
    }
    const { top, bottom } = blackBorders(looks, WHOLE.width, WHOLE.height), found = names.finish({ top, bottom }), whole = (list?: Area[]) => list?.map(({ left, right, ...rest }) => { const n = Math.floor(left / 2), { x, width: wide } = places[n], at = (v: number) => (x + (v - n * 2) * wide) / width; return { left: at(left), right: at(right), ...rest }; }), stays = whole(found.stays), covers = whole(found.covers);
    post({ names: covering({ ...found, ...(stays ? { stays } : {}), ...(covers ? { covers } : {}), ...(!wide && (top || bottom) ? { bars: found.bars ?? { top, bottom } } : {}), ...(light.length ? { light } : {}) }) });
  } catch (error) { post({ problem: error instanceof Error ? error.message : String(error) }); } finally { input.dispose(); }
};
