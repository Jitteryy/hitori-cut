import { LIGHT_STEP } from './shots';

/** What tells the fights of a recording: the moments of the results and, where it is known, the brightness of the picture twice a second. */
export type Trace = { times: readonly number[]; light?: readonly number[] };

/** How exactly the same result is found again in another copy, in seconds. */
const NEAR = .15;
const inside = (times: readonly number[], from: number, to: number) => times.filter(t => t >= from - NEAR && t <= to + NEAR).length;

/** How alike the picture gets brighter and darker, −1..1. `shift` is added to the times of `b`. Nothing when less than eight seconds can be compared. */
function likeness(a: readonly number[], b: readonly number[], shift: number): number | undefined {
  const x: number[] = [], y: number[] = [];
  for (let i = 0; i < a.length; i++) {
    const at = i - shift / LIGHT_STEP, j = Math.floor(at);
    if (j >= 0 && j + 1 < b.length) { x.push(a[i]); y.push(b[j] + (b[j + 1] - b[j]) * (at - j)); }
  }
  if (x.length * LIGHT_STEP < 8) return undefined;
  const mean = (v: number[]) => v.reduce((sum, n) => sum + n, 0) / v.length, mx = mean(x), my = mean(y);
  let both = 0, xx = 0, yy = 0;
  x.forEach((v, i) => { both += (v - mx) * (y[i] - my); xx += (v - mx) ** 2; yy += (y[i] - my) ** 2; });
  return xx && yy ? both / Math.sqrt(xx * yy) : undefined;
}

/**
 * The same fights under another ID, possibly trimmed: the results follow each other in the same rhythm.
 * Kills come in bursts everywhere, so a few of them also fall into step by chance: the brightness has to agree. Where it is not known, the rhythm must be nearly complete on both sides.
 */
export function sameFights(a: Trace, b: Trace): boolean {
  if (a.times.length < 4 || b.times.length < 4) return false;
  const need = Math.max(4, Math.ceil(Math.min(a.times.length, b.times.length) * .7));
  for (const x of a.times) for (const y of b.times) {
    const shift = x - y, moved = b.times.map(t => t + shift);
    let hits = 0, j = 0;
    for (const at of a.times) { while (j < moved.length && moved[j] < at - NEAR) j++; if (j < moved.length && Math.abs(moved[j] - at) <= NEAR) { hits++; j++; } }
    if (hits < need) continue;
    const alike = likeness(a.light ?? [], b.light ?? [], shift);
    if (alike !== undefined) { if (alike >= .7) return true; continue; }
    const from = Math.max(a.times[0], moved[0]), to = Math.min(a.times.at(-1)!, moved.at(-1)!);
    if (hits >= 5 && hits >= .75 * Math.max(inside(a.times, from, to), inside(moved, from, to))) return true;
  }
  return false;
}
