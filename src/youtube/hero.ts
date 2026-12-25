import type * as Ort from 'onnxruntime-web/wasm';
import type { Make } from './cover-art';
import type { Cut } from './cover-hero';
import { clamp, guided, lumaOf, type Pixels } from './cover-pixels';
import assets from './hero-assets.json';

/**
 * Cuts the player out of a frame for the thumbnail. U2-Net in its small form (4.6 MB, Apache-2.0) says what stands in front of the
 * rest; it runs on this device, on one thread, only in the worker of the covers, and goes with it. What it answers is only a guess:
 * cover-hero.ts decides whether it may be shown.
 */
type Box = Cut['box'];
export type Cutter = { /** Null when nothing stands out. */ cut(picture: CanvasImageSource, box: Box): Promise<Cut | null>; release(): Promise<void> };

/** The network looks at squares of this size. */
export const LOOK = 320;
const MEAN = [.485, .456, .406], SPREAD = [.229, .224, .225];
/** Three planes, as the network was taught: the brightest value of the picture is its white. */
export function networkInput({ data }: Pixels): Float32Array {
  const n = data.length / 4, out = new Float32Array(n * 3);
  let top = 1; for (let i = 0; i < data.length; i++) if (i % 4 !== 3 && data[i] > top) top = data[i];
  for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) out[q * n + i] = (data[i * 4 + q] / top - MEAN[q]) / SPREAD[q];
  return out;
}
/** Below this the network has seen nothing that stands out, and its answer must not be stretched into something. */
const SURE = .5;
/** The answer as shares, its darkest place 0 and its lightest 1. */
export function networkAnswer(plane: ArrayLike<number>): Float32Array | null {
  let low = Infinity, high = -Infinity; for (let i = 0; i < plane.length; i++) { if (plane[i] < low) low = plane[i]; if (plane[i] > high) high = plane[i]; }
  if (!(high >= SURE) || high - low < SURE / 2) return null;
  return Float32Array.from(plane, v => (v - low) / (high - low));
}
/** The square answer over a larger picture. Its soft edge is pulled to the real edge of the picture, otherwise a halo of grass stays around the hero. */
export function overPicture(answer: Float32Array, side: number, pixels: Pixels): Uint8Array {
  const { width: w, height: h } = pixels, wide = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = clamp((y + .5) / h * side - .5, 0, side - 1), y0 = Math.floor(v), y1 = Math.min(side - 1, y0 + 1), ty = v - y0;
    for (let x = 0; x < w; x++) { const u = clamp((x + .5) / w * side - .5, 0, side - 1), x0 = Math.floor(u), x1 = Math.min(side - 1, x0 + 1), tx = u - x0; wide[y * w + x] = (answer[y0 * side + x0] * (1 - tx) + answer[y0 * side + x1] * tx) * (1 - ty) + (answer[y1 * side + x0] * (1 - tx) + answer[y1 * side + x1] * tx) * ty; }
  }
  const fine = guided(wide, lumaOf(pixels), w, h, Math.max(2, Math.round(w / 110)), .0012);
  return Uint8Array.from(fine, v => Math.round(clamp(v) * 255));
}

/** Larger masks than this only cost time. */
const WIDEST = 640;
export async function createCutter(ort: typeof Ort, model: Uint8Array, make: Make = (width, height) => new OffscreenCanvas(width, height)): Promise<Cutter> {
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableCpuMemArena: false });
  const read = (picture: CanvasImageSource, { x, y, width, height }: Box, w: number, h: number): Pixels => {
    const ctx = make(w, h).getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, x, y, width, height, 0, 0, w, h); const pixels = ctx.getImageData(0, 0, w, h); ctx.canvas.width = ctx.canvas.height = 1; return pixels;
  };
  return {
    async cut(picture, box) {
      const input = new ort.Tensor('float32', networkInput(read(picture, box, LOOK, LOOK)), [1, 3, LOOK, LOOK]);
      try {
        const [name] = session.outputNames, out = await session.run({ [session.inputNames[0]]: input }, [name]);
        try {
          const answer = networkAnswer(out[name].data as Float32Array); if (!answer) return null;
          const k = Math.min(1, WIDEST / box.width), width = Math.max(1, Math.round(box.width * k)), height = Math.max(1, Math.round(box.height * k));
          return { box, width, height, mask: overPicture(answer, LOOK, read(picture, box, width, height)) };
        } finally { out[name].dispose(); }
      } finally { input.dispose(); }
    },
    release: () => session.release(),
  };
}

const models = () => new URL(`${import.meta.env.BASE_URL}models/`, self.location.origin);
/** The network of this site. Null, with a word in the console, when it cannot be had: a cover comes without it as well. */
export async function openCutter(): Promise<Cutter | null> {
  try {
    const response = await fetch(new URL(`cutout-${assets.sha256.slice(0, 12)}/${assets.file}`, models()), { cache: 'force-cache', mode: 'same-origin', credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const model = new Uint8Array(await response.arrayBuffer()), hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', model)), x => x.toString(16).padStart(2, '0')).join('');
    if (hash !== assets.sha256) throw new Error('other bytes');
    const root = new URL('ort-1.31.1/', models()), ort: typeof Ort = await import(/* @vite-ignore */ new URL('ort.wasm.min.mjs', root).href);
    ort.env.wasm.wasmPaths = root.href; ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;
    return await createCutter(ort, model);
  } catch (error) { console.warn('Герой для обложки:', error); return null; }
}
