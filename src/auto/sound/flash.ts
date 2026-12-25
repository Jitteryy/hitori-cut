/**
 * Own shots without a counter: the warm light of the muzzle, which comes back in the steady rhythm of the weapon.
 * Only for weapons without a silencer that are seen through a sight or close to the middle; everything else stays unknown.
 */
import type { Burst, PieceShots } from './shotcounter';

/** The middle of the picture, 1.2 times as wide as it is high at most, from a fifth of the height down, brought to this size. */
export const GLOW = { width: 96, height: 54 } as const;
export const glowBox = (width: number, height: number) => { const w = Math.min(width, height * 1.2); return { x: (width - w) / 2, y: height * .2, width: w, height: height * .675 }; };
/** The picture is looked at in cells of this size: a flash lights a small part of it, and in the sum of all of it a bright meadow would hide it. */
const CELL = { width: 8, height: 6 }, ACROSS = GLOW.width / CELL.width, DOWN = GLOW.height / CELL.height;
/** How much warm or glaring light there is in every cell, row by row. Four bytes a point. */
export function lightOf(data: Uint8ClampedArray | Uint8Array): Float32Array {
  const cells = new Float32Array(ACROSS * DOWN);
  for (let p = 0, i = 0; i < GLOW.width * GLOW.height; i++, p += 4) {
    const red = data[p], warm = Math.min(red - data[p + 2] - 45, red - 110, 120);
    cells[Math.floor(i / GLOW.width / CELL.height) * ACROSS + Math.floor(i % GLOW.width / CELL.width)] += Math.max(0, warm) + Math.max(0, red - 170);
  }
  return cells.map(v => v / CELL.width / CELL.height);
}
const middle = (v: readonly number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;
const SHORT = .045, LONG = .16, LEAST = 5;
/** Rows of flashes with one rhythm. A flash that was not seen between two others is filled in with little confidence. */
export function flashRows(warm: readonly number[], times: readonly number[], frame: number): Burst[] {
  const count = warm.length, rise = warm.map((v, i) => i ? v - warm[i - 1] : 0), usual = middle(rise.map(Math.abs)) * 1.5 + .12, fast = frame < .025, seen: number[] = [];
  for (let i = 1; i < count - 2; i++) {
    // It rises within two pictures and is gone within a tenth of a second.
    const all = Math.max(0, rise[i]) + (fast ? Math.max(0, rise[i + 1]) : 0);
    if (!(rise[i] > usual * .5 && all > usual * 2 && rise[i - 1] < rise[i] * .6 + .02 || rise[i] > usual * 2 && rise[i - 1] <= usual * .5)) continue;
    const top = Math.max(...warm.slice(i, i + 3)), after = Math.min(...warm.slice(i + 1, i + 1 + Math.max(3, Math.round(.1 / frame))));
    if (top - after > .45 * (top - warm[i - 1]) && (!seen.length || times[i] - seen[seen.length - 1] >= SHORT - .002)) seen.push(times[i]);
  }
  const rows: number[][] = [];
  for (const t of seen) { const row = rows[rows.length - 1]; if (row && t - row[row.length - 1] < LONG * 2.2) row.push(t); else rows.push([t]); }
  return rows.flatMap(row => {
    if (row.length < LEAST) return [];
    const gaps = row.slice(1).map((t, i) => t - row[i]).filter(g => g >= SHORT && g <= LONG); if (gaps.length < row.length * .5) return [];
    let period = middle(gaps), start = row[0], keep = row.map((t, i) => ({ t, k: i }));
    // Which beat every flash is, then the line through them; twice, because the first period is rough.
    for (let round = 0; round < 3; round++) {
      let k = 0; keep = row.map((t, i) => { if (i) k += Math.max(1, Math.round((t - row[i - 1]) / period)); return { t, k }; });
      const k0 = keep.reduce((n, v) => n + v.k, 0) / keep.length, t0 = keep.reduce((n, v) => n + v.t, 0) / keep.length;
      period = keep.reduce((n, v) => n + (v.k - k0) * (v.t - t0), 0) / keep.reduce((n, v) => n + (v.k - k0) ** 2, 0); start = t0 - k0 * period;
    }
    const good = keep.filter(v => Math.abs(v.t - start - v.k * period) <= frame * 1.3 + .004), last = keep[keep.length - 1].k;
    if (period < SHORT || period > LONG || good.length < keep.length * .75 || good.length < (last + 1) * .6 || good.length < LEAST) return [];
    const at = new Map(keep.map(v => [v.k, v.t]));
    return [{ period, shots: Array.from({ length: last + 1 }, (_, k) => ({ time: at.get(k) ?? start + k * period, even: start + k * period, left: -1, confidence: at.has(k) ? .8 : .4 })) }];
  });
}
/** A flash is as large as a square of so many cells. So many squares, which overlap, have to show the same shot. */
const PATCH = 3, AGREE = 3;
/** The rows of flashes that several neighbouring parts of the picture show. Where two of them contradict each other, the one that is seen better stays. */
export function flashesIn(cells: readonly ArrayLike<number>[], times: readonly number[], frame: number): Burst[] {
  const all: { part: number; row: Burst }[] = [], near = frame * 1.3 + .004, ends = ({ shots }: Pick<Burst, 'shots'>) => [shots[0].time, shots[shots.length - 1].time] as const;
  // Not at the edges: the sky and the buttons are there.
  for (let y = 2; y + PATCH <= DOWN; y++) for (let x = 2; x + PATCH <= ACROSS - 2; x++) {
    const light = cells.map(c => { let sum = 0; for (let i = 0; i < PATCH * PATCH; i++) sum += c[(y + Math.floor(i / PATCH)) * ACROSS + x + i % PATCH]; return sum / PATCH ** 2; });
    for (const row of flashRows(light, times, frame)) all.push({ part: y * ACROSS + x, row });
  }
  const rows = all.flatMap(({ row }) => {
    const alike = all.filter(o => Math.abs(o.row.period - row.period) < .12 * row.period);
    const seen = row.shots.map(s => ({ s, parts: new Set(alike.filter(o => o.row.shots.some(t => Math.abs(t.even - s.even) <= near)).map(o => o.part)).size }));
    while (seen.length && seen[0].parts < AGREE) seen.shift();
    while (seen.length && seen[seen.length - 1].parts < AGREE) seen.pop();
    return seen.filter(({ s }) => s.confidence > .5).length < LEAST ? [] : [{ period: row.period, shots: seen.map(({ s }) => s), score: seen.reduce((sum, { parts }) => sum + Math.min(parts, 12) - AGREE / 2, 0) }];
  }).sort((a, b) => b.score - a.score), kept: Burst[] = [];
  for (const { period, shots } of rows) {
    const [from, to] = ends({ shots });
    if (kept.every(k => ends(k)[0] > to + SHORT || ends(k)[1] < from - SHORT)) kept.push({ period, shots });
  }
  return kept.sort((a, b) => a.shots[0].time - b.shots[0].time);
}
/** The counter decides while it can be read. Where it was hidden for a while, by a title or by smoke, the light fills the gap. */
export function withFlashes(piece: Pick<PieceShots, 'bursts' | 'numbers' | 'times' | 'panel'>, rows: readonly Burst[]): Burst[] {
  if (!piece.panel) return [...rows];
  const { times, numbers, bursts } = piece, own = bursts.flatMap(b => b.shots.map(s => s.time));
  const hidden = (t: number) => { let i = 0; while (i < times.length - 1 && times[i + 1] <= t + .001) i++; return numbers[i] === -1; };
  const more = rows.flatMap(row => { const shots = row.shots.filter(s => hidden(s.time) && own.every(t => Math.abs(t - s.time) > row.period * .6)); return shots.length >= 4 ? [{ period: row.period, shots }] : []; });
  return [...bursts, ...more].sort((a, b) => a.shots[0].time - b.shots[0].time);
}
