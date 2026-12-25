import type { Pan, Segment } from '../contracts';
import { MAX_PAN } from '../picture';
import type { FightEvent } from './events';
import { SIGHTS, type Seen } from './sight';

/**
 * A phone shows about a third of a wide recording. Before the shooting the enemy often stands at the side of it or just outside, and the viewer looks at a wall.
 * The narrow window then goes a little towards him, slowly, and is back in the middle when he falls: there the aim and the game's own line are.
 * Only the one who falls is followed: his marks are traced back from the aim, look by look. Another enemy or a sign of the game at the side moves nothing.
 */
const STEP = 1 / SIGHTS;
/** He may stand so far from the middle before anything moves, and the window goes no further than this. In heights of the recording. */
const CALM = .09, REACH = .16;
/** At the result he is under the aim: so near to the middle, and not longer ago than this. */
const AIM = .1, LATE = .9;
/** So far a mark goes at most between two looks while the camera turns, and so long it may be hidden. */
const TURN = .22, GAP = .4;
/** The middle belongs to the result from so long before it until its line has been read. */
const BEFORE = .45, AFTER = .8;
/** How slowly the window goes, and what is too little to be worth a move. */
const SOFT = .3, WORTH = .045;

/** Where the one who falls at `result` stood before, from the last look to the first. */
export function traceBack(marks: readonly Seen[], result: number, from: number): { time: number; x: number }[] {
  const track: { time: number; x: number }[] = [];
  let hidden = false;
  for (let i = marks.length - 1; i >= 0; i--) {
    const { time, x, all = x === undefined ? [] : [x] } = marks[i], last = track[track.length - 1];
    if (time > result + .06) continue;
    if (time < from || (last ? last.time - time > GAP : result - time > LATE)) break;
    if (!all.length) { hidden = true; continue; }
    const goal = last?.x ?? 0, near = all.reduce((a, b) => Math.abs(b - goal) < Math.abs(a - goal) ? b : a);
    // While nothing was seen of him he may have gone farther; a mark elsewhere is somebody else.
    if (Math.abs(near - goal) <= (last ? TURN * (hidden ? 2 : 1) : AIM)) { track.push({ time, x: near }); hidden = false; }
  }
  return track;
}

/** Where the window of one piece goes, or nothing when he is in the middle anyway. `stays` is the share of the height that is left after the cuts. */
export function follow({ start, duration }: Pick<Segment, 'start' | 'duration'>, marks: readonly Seen[], events: readonly Pick<FightEvent, 'result'>[], stays = 1): Pan | undefined {
  const count = Math.ceil(duration / STEP) + 1, at = (i: number) => start + i * STEP, results = events.map(e => e.result).filter(r => r > start && r < start + duration);
  const near = marks.filter(m => m.time > start - .6 && m.time < start + duration), tracks = results.map(r => traceBack(near, r, start - .6));
  const goal = Array.from({ length: count }, (_, i) => {
    const time = at(i), next = results.findIndex(r => r >= time);
    // After the last result there is nobody left to look for.
    if (next < 0 || results.some(r => time > r - BEFORE && time < r + AFTER)) return 0;
    // Where his trace begins later than the piece, the window already waits on that side, unless somebody is seen elsewhere meanwhile.
    const x = tracks[next].reduce<{ time: number; x: number } | undefined>((a, b) => !a || Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a, undefined);
    const elsewhere = !!x && near.some(m => m.time > time - STEP / 2 && m.time < x.time - STEP / 2 && m.x !== undefined && !(m.all ?? [m.x]).some(v => v * x.x > 0));
    return x && !elsewhere && Math.abs(x.time - time) <= 1 ? Math.sign(x.x) * Math.min(REACH, Math.max(0, Math.abs(x.x) - CALM)) : 0;
  });
  const reach = Math.ceil(SOFT * 2.5 / STEP), weights = Array.from({ length: reach * 2 + 1 }, (_, k) => Math.exp(-.5 * ((k - reach) * STEP / SOFT) ** 2)), all = weights.reduce((a, b) => a + b, 0);
  const path = goal.map((_, i) => weights.reduce((sum, w, k) => sum + w * goal[Math.min(count - 1, Math.max(0, i + k - reach))], 0) / all);
  if (Math.max(...path.map(Math.abs)) < WORTH) return undefined;
  // Where a name and black bars are cut away less of the height is left, and the same way is a larger share of it: beyond this the export refuses the piece.
  return path.map((x, i) => [Math.round(at(i) * 1e4) / 1e4, Math.round(Math.min(MAX_PAN, Math.max(-MAX_PAN, x / stays)) * 1e4) / 1e4] as const);
}
