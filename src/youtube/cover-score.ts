import { boxBlur, clamp, lumaOf, percentile, smooth, type Pixels } from './cover-pixels';

/** How good a frame is as the background of a thumbnail, 0..1, and why. */
export type FrameScore = { score: number; sharp: number; colour: number; light: number; clean: number; room: number };

/** The part of a recording that is looked at: around it stand the buttons of the game, and they are cut away anyway. */
const SEEN = { left: .24, right: .8, top: .16, bottom: .8 };

/**
 * Looks at a small copy of a frame (about 320 pixels wide) and says how it would do. Good: sharp, colourful, neither black nor
 * washed out, one calm side for the words. Bad: a menu, an open bag, a map, one colour of gas over everything, smoke.
 */
export function scoreFrame(pixels: Pixels): FrameScore {
  const { data, width: w, height: h } = pixels, luma = lumaOf(pixels), x0 = Math.floor(w * SEEN.left), x1 = Math.ceil(w * SEEN.right), y0 = Math.max(1, Math.floor(h * SEEN.top)), y1 = Math.min(h - 1, Math.ceil(h * SEEN.bottom)), n = (x1 - x0) * (y1 - y0);
  if (w < 64 || h < 32 || n < 64) return { score: 0, sharp: 0, colour: 0, light: 0, clean: 0, room: 0 };
  const inside = new Float32Array(n), edges = new Float32Array(w * h), hues = new Float32Array(12); let rich = 0, coloured = 0, dark = 0, white = 0, fine = 0, k = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * w + x, l = luma[i], r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], top = Math.max(r, g, b), low = Math.min(r, g, b), s = top ? (top - low) / top : 0;
    inside[k++] = l; if (l < .055) dark++; if (l > .93) white++;
    const depth = s * Math.min(1, top / 120); rich += depth;
    if (depth > .12) { const d = top - low, hue = top === r ? ((g - b) / d + 6) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4; hues[Math.min(11, Math.floor(hue * 2))] += depth; coloured += depth; }
    const dx = Math.abs(luma[i + 1] - luma[i - 1]), dy = Math.abs(luma[i + w] - luma[i - w]); edges[i] = Math.max(dx, dy); fine += Math.min(.3, Math.abs(4 * l - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w]));
  }
  const p5 = percentile(inside, .05), p50 = percentile(inside, .5), p95 = percentile(inside, .95), span = p95 - p5;
  const sharp = smooth(.02, .16, fine / n / Math.max(.35, span));
  // Rich, but not one colour over everything: poison gas makes a frame green from edge to edge.
  const most = coloured ? Math.max(...hues.map((v, i) => v + hues[(i + 1) % 12])) / coloured : 1, colour = smooth(.06, .4, rich / n) * (1 - .75 * smooth(.8, .97, most) * smooth(.3, .6, rich / n));
  const light = (.06 + .94 * smooth(.1, .3, p50 + .12 * span)) * (1 - smooth(.72, .92, p50)) * smooth(.12, .48, span) * (1 - smooth(.25, .7, dark / n)) * (1 - smooth(.12, .45, white / n));
  // Panels of a menu have several long level and upright borders. In the game itself hardly anything is exactly level, but the cross of a scope is: one line each way is forgiven.
  const lines = (count: number, long: number, length: number, at: (line: number, k: number) => number): number => {
    const seen: number[] = []; let last = -9;
    for (let line = 0; line < count; line++) { let run = 0, best = 0; for (let k = 0; k <= length; k++) { if (k < length && at(line, k) > .07) run++; else { if (run >= long) best = Math.max(best, run); run = 0; } } if (!best) continue; if (line - last <= 3) seen[seen.length - 1] = Math.max(seen[seen.length - 1], best); else seen.push(best); last = line; }
    return (seen.reduce((a, b) => a + b, 0) - Math.max(0, ...seen)) / length;
  };
  const level = lines(y1 - y0, Math.max(12, Math.round(w * .07)), x1 - x0, (line, k) => Math.abs(luma[(y0 + line) * w + x0 + k] - luma[(y0 + line - 1) * w + x0 + k])), upright = lines(x1 - x0 - 1, Math.max(8, Math.round(h * .1)), y1 - y0, (line, k) => Math.abs(luma[(y0 + k) * w + x0 + line + 1] - luma[(y0 + k) * w + x0 + line])), boards = Math.sqrt(level * upright);
  // Letters: small and bright strokes close together.
  const around = boxBlur(luma, w, h, Math.max(2, Math.round(w / 110))); let letters = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * w + x; if (luma[i] > .72 && luma[i] - around[i] > .17) letters++; }
  const clean = (1 - smooth(.3, 1.1, boards)) * (1 - .8 * smooth(.02, .075, letters / n));
  // The calmest of the four quarters is where the words go.
  let least = 1; const mx = x0 + x1 >> 1, my = y0 + y1 >> 1;
  for (const [a, b, c, d] of [[x0, mx, y0, my], [mx, x1, y0, my], [x0, mx, my, y1], [mx, x1, my, y1]]) { let sum = 0; for (let y = c; y < d; y++) for (let x = a; x < b; x++) sum += edges[y * w + x]; least = Math.min(least, sum / ((b - a) * (d - c))); }
  const room = 1 - .6 * smooth(.05, .16, least);
  return { score: clamp((.3 + .7 * sharp) * (.25 + .75 * colour) * light * clean * room), sharp, colour, light, clean, room };
}
