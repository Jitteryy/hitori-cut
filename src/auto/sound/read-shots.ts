import type { Range } from '../shots';
import { flashesIn, withFlashes } from './flash';
import type { Seen } from './place-shots';
import { createShotCounter, digitsOf, LINES, type Panel } from './shotcounter';
import { weaponOf } from './weapon';
import { KNOWN } from './weapon.shapes';

/* How the ammo counter of a recording is read, whoever opens its frames: the page with the browser's decoder, the search service on GitHub with FFmpeg. */

/** So much is read on both sides of a piece, in seconds: the rhythm of a burst is clearer when all of it is seen. */
export const AROUND = .25;
/** Looks at a piece to find the weapon. They are judged in groups, because a notice may lie on the weapon for half a piece. */
export const LOOKS = 18, GROUP = 6;
/** Looks at the whole recording when the pieces show no weapon. */
export const KEYS = 36;
/** Seconds from one look at the weapon's shape to the next. */
export const SHAPES = .25;
/** The moments to look for the weapon at. */
export const looksAt = ({ start, end }: Range): number[] => Array.from({ length: LOOKS }, (_, i) => start + (end - start) * (i + .5) / LOOKS);

type Picture = Uint8ClampedArray;
/** One piece as it was read: for every frame a crop of every counter and the light in the middle, and now and then the shape of every weapon. */
export type Watched = { start: number; end: number; times: number[]; crops: Picture[][]; light: Float32Array[]; shapes: Picture[][] };
/** The shots in some pieces of one recording. `steps` are the seconds from frame to frame. The crops are let go. */
export function countShots(panels: readonly Panel[], read: readonly Watched[], steps: readonly number[], joints: readonly number[], width: number, height: number): Seen[] {
  const frame = [...steps].sort((a, b) => a - b)[steps.length >> 1] ?? 1 / 30, counter = createShotCounter(panels, frame), k = height / LINES;
  for (const piece of read) { counter.piece(piece.start, piece.end); piece.times.forEach((time, i) => counter.add(time, piece.crops[i])); piece.crops = []; }
  return counter.finish(joints).map((piece, i) => {
    // The counter is right whenever it can be read, also when it stands still. Light counts only without one: it may belong to somebody else.
    const { panel, bursts: counted, numbers } = piece, rows = flashesIn(read[i].light, read[i].times, frame), bursts = withFlashes(piece, rows);
    if (!panel) return { from: rows.length ? 'flash' : null, bursts, weapon: null };
    const { kind, sure } = weaponOf(read[i].shapes[panels.indexOf(panel)] ?? [], KNOWN, counted, numbers.reduce((a, b) => Math.max(a, b), 0));
    const { x, y, width: w, height: h } = digitsOf(panel);
    return { from: 'counter', bursts, weapon: { kind, sure }, rounds: { left: x * k / width, top: (y + h * .1) * k / height, right: (x + w) * k / width, bottom: (y + h * .95) * k / height } };
  });
}
