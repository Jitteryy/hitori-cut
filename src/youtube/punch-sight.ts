import type { Area } from '../auto/events';
import type { Sight } from './punch';

/**
 * Where enemies stand on a picture of the film: the cheats of these recordings draw boxes and plates in pure green or red over them. Every mark
 * is kept free of words; `sure` ones are really a box or a plate and not blood, smoke or a sign of the game, so an arrow may point at them.
 */
export const LOOK = { width: 960, height: 540 } as const;
const CELL = 6, AROUND = 14, GREEN = 48, RED = 84;
/** Signs of the game itself, as shares of the frame: compass, map, counter, weapons. */
const OWN: readonly Area[] = [{ left: 0, right: 1, top: 0, bottom: .075 }, { left: .73, right: 1, top: 0, bottom: .235 }, { left: 0, right: .17, top: 0, bottom: .19 }, { left: .2, right: 1, top: .84, bottom: 1 }];
export type Mark = Area & { sure: boolean };

/** `data`: RGBA of the picture at LOOK size, before anything of ours is drawn on it. */
export function marksIn(data: Uint8ClampedArray, w: number = LOOK.width, h: number = LOOK.height): Mark[] {
  const hits = new Uint8Array(w * h), pure = new Int16Array(w * h), sums = new Int32Array((w + 1) * (h + 1));
  for (const [kind, level] of [GREEN, RED].entries()) {
    for (let i = 0, p = 0; i < w * h; i++, p += 4) pure[i] = kind ? data[p] - Math.max(data[p + 1], data[p + 2]) : data[p + 1] - Math.max(data[p], data[p + 2]);
    for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += Math.max(0, pure[y * w + x]); sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = pure[y * w + x]; if (v <= level) continue;
      const left = Math.max(0, x - AROUND), right = Math.min(w, x + AROUND + 1), top = Math.max(0, y - AROUND), bottom = Math.min(h, y + AROUND + 1);
      // It stands out from what is around it: grass, smoke and blood have soft edges and are everywhere.
      if (v > 1.7 * (sums[bottom * (w + 1) + right] - sums[top * (w + 1) + right] - sums[bottom * (w + 1) + left] + sums[top * (w + 1) + left]) / ((bottom - top) * (right - left))) hits[y * w + x] = kind + 1;
    }
  }
  return [1, 2].flatMap(kind => groups(hits, kind, w, h));
}
function groups(hits: Uint8Array, kind: number, w: number, h: number): Mark[] {
  const columns = Math.floor(w / CELL), rows = Math.floor(h / CELL), live = new Set<number>(), found: Mark[] = [];
  for (let y = 0; y < rows * CELL; y++) for (let x = 0; x < columns * CELL; x++) if (hits[y * w + x] === kind) live.add(Math.floor(y / CELL) * columns + Math.floor(x / CELL));
  for (const first of live) {
    live.delete(first);
    const open = [first]; let left = columns, right = 0, top = rows, bottom = 0, size = 0;
    for (let i = open.pop(); i !== undefined; i = open.pop()) {
      const x = i % columns, y = Math.floor(i / columns); left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); size++;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = x + dx, ny = y + dy, n = ny * columns + nx; if (nx >= 0 && nx < columns && ny >= 0 && ny < rows && live.delete(n)) open.push(n); }
    }
    const area = { left: left / columns, right: right / columns, top: top / rows, bottom: bottom / rows }, x = (area.left + area.right) / 2, y = (area.top + area.bottom) / 2;
    if (size < 3 || OWN.some(o => x > o.left && x < o.right && y > o.top && y < o.bottom) || area.right - area.left > .4) continue;
    found.push({ ...area, sure: isDrawn(hits, kind, w, left * CELL, top * CELL, right * CELL, bottom * CELL) });
  }
  return found;
}
/** A plate is a long bar that is full of its colour. A box has two thin upright lines of about one length and nothing between them; its plate may hang on it. */
function isDrawn(hits: Uint8Array, kind: number, w: number, left: number, top: number, right: number, bottom: number): boolean {
  const wide = right - left, tall = bottom - top;
  if (wide < 12 || tall < 12 || wide > w * .22 || tall > w * .3) return false;
  const run = (from: number, step: number, n: number) => { let best = 0, now = 0, gap = 0; for (let i = 0; i < n; i++) if (hits[from + i * step] === kind) { now += gap + 1; gap = 0; best = Math.max(best, now); } else if (++gap > 1) { now = 0; gap = 0; } return best; };
  let level = 0; const upright: { from: number; to: number }[] = [];
  for (let y = top; y < bottom; y++) if (run(y * w + left, 1, wide) >= Math.max(9, wide * .5)) level++;
  for (let x = left; x < right; x++) if (run(top * w + x, w, tall) >= Math.max(9, tall * .4)) { const last = upright[upright.length - 1]; if (last && x - last.to <= 1) last.to = x; else upright.push({ from: x, to: x }); }
  if (wide > tall * 2 && level >= tall * .4 && wide < w * .17) return true;
  const lines = upright.filter(l => l.to - l.from < 5), [a, b] = [lines[0], lines[lines.length - 1]];
  if (upright.length > 3 || lines.length < 2 || b.from - a.to < 5 || !level) return false;
  let filled = 0; for (let y = top; y < bottom; y++) for (let x = a.to + 1; x < b.from; x++) if (hits[y * w + x] === kind) filled++;
  return filled < (b.from - a.to - 1) * tall * .4;
}

/** So far a man on the picture moves from one look to the next, as a share of the frame. */
const STEP = .11;
/** The marks of all looks of one punch line. The one nearest to the crosshair that is there in every look is the one of whom the narrator speaks. */
export function sightsOf(looks: readonly { at: number; marks: readonly Mark[] }[]): { areas: Area[]; aim?: Sight[] } {
  const areas = looks.flatMap(l => l.marks.map(({ sure: _, ...area }) => area)), sight = (at: number, m: Mark): Sight => ({ at, x: (m.left + m.right) / 2, y: (m.top + m.bottom) / 2, width: m.right - m.left, height: m.bottom - m.top });
  const far = (s: Sight) => Math.hypot(s.x - .5, (s.y - .48) * .7), seen = looks.map(l => l.marks.filter(m => m.sure && m.top > .1 && m.left > .05 && m.right < .95).map(m => sight(l.at, m)));
  for (const first of [...seen[0] ?? []].sort((a, b) => far(a) - far(b))) {
    const aim = [first];
    for (const next of seen.slice(1)) { const last = aim[aim.length - 1], away = (s: Sight) => Math.hypot(s.x - last.x, s.y - last.y), [near] = [...next].sort((a, b) => away(a) - away(b)); if (!near || away(near) > STEP) break; aim.push(near); }
    if (aim.length === looks.length) return { areas, aim };
  }
  return { areas };
}
/** The moments of a punch line at which the picture is looked at. */
export const momentsToLook = ({ at, seconds }: { at: number; seconds: number }): number[] => [0, 1, 2, 3, 4].map(i => at + (seconds - .1) * i / 4);
/** Between two looks he walks evenly. */
export function sightAt(aim: readonly Sight[], time: number): Sight {
  const i = aim.findIndex(s => s.at > time); if (i <= 0) return i ? aim[aim.length - 1] : aim[0];
  const a = aim[i - 1], b = aim[i], t = (time - a.at) / (b.at - a.at), mix = (p: number, q: number) => p + (q - p) * t;
  return { at: time, x: mix(a.x, b.x), y: mix(a.y, b.y), width: mix(a.width, b.width), height: mix(a.height, b.height) };
}
