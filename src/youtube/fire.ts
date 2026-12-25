import type { Loudness } from '../auto/gunfire';
import type { ShotsFound, SoundPiece } from '../auto/sound/contracts';
import { arrange, type Seen } from '../auto/sound/place-shots';
import type { Shot } from './contracts';
import { goesOn, type Place } from './timeline';

/*
 * The shots of a long video. The parts of the short one find and play them (src/auto/sound). Here is only what a long one needs besides:
 * which stretches of the recordings have to be read, what is known from the last time, and where a shot stands when the picture runs slower or faster.
 */

export type Stretch = { start: number; end: number };
/** What was seen in a stretch. Its shots count only between `start` and `end`; the reader looks a little further for the rhythm. */
export type Watched = Stretch & { seen: Seen };
/** By the id of the recording. */
export type Fire = ReadonlyMap<string, readonly Watched[]>;

/** Under a held picture nobody shoots, and a silent piece needs nothing. */
const fires = (shot: Shot | undefined): shot is Shot => !!shot && shot.hold === undefined && shot.sound > 0;
/** Seconds that are read beyond a cut, a gap that is read along, the longest reading in one go, and the shortest one that may still show where the counter is. */
const BEYOND = .05, GAP = .5, LONGEST = 20, LEAST = 4;
/** Two readings may differ by a hair about a shot on their border. Heard twice it becomes one again, lost it would be missing. */
const BORDER = .008;

/** What is left of some stretches when others are taken away. */
const without = <T extends Stretch>(list: readonly T[], away: readonly Stretch[]): T[] =>
  away.reduce<T[]>((rest, { start, end }) => rest.flatMap(s => [{ ...s, end: Math.min(s.end, start) }, { ...s, start: Math.max(s.start, end) }].filter(s => s.end - s.start > 1e-6)), [...list]);
/** What still has to be read for these shots, in the order of every recording. A moment that is shown twice is read once. */
export function unread(shots: readonly Shot[], known: Fire): Map<string, Stretch[]> {
  const all = new Map<string, Stretch[]>();
  for (const id of new Set(shots.map(s => s.sourceId))) {
    const open = shots.filter(s => s.sourceId === id && fires(s)).flatMap(s => {
      const whole = { start: Math.max(0, s.from - BEYOND), end: s.to + BEYOND };
      return without([whole], known.get(id) ?? []).map(({ start, end }) => { const from = Math.max(whole.start, Math.min(start, end - LEAST)); return { start: from, end: Math.min(whole.end, Math.max(end, from + LEAST)) }; });
    }).sort((a, b) => a.start - b.start), whole: Stretch[] = [];
    for (const s of open) { const last = whole.at(-1); if (last && s.start - last.end < GAP) last.end = Math.max(last.end, s.end); else whole.push({ ...s }); }
    const parts = whole.flatMap(({ start, end }) => { const n = Math.ceil((end - start) / LONGEST), step = (end - start) / n; return Array.from({ length: n }, (_, i) => ({ start: start + i * step, end: i === n - 1 ? end : start + (i + 1) * step })); });
    if (parts.length) all.set(id, parts);
  }
  return all;
}
/** New readings only fill what was not known: a short one may miss the counter that a longer one has found. So no shot is known twice either. */
export function learn(known: readonly Watched[], fresh: readonly Watched[]): Watched[] {
  return [...known, ...without(fresh, known)].sort((a, b) => a.start - b.start);
}

/** What was seen between two moments, from all readings that reach there. */
function seenIn(known: readonly Watched[], start: number, end: number): Seen {
  const parts = known.filter(w => w.start < end && w.end > start).map(w => ({ ...w.seen, bursts: w.seen.bursts.flatMap(b => { const shots = b.shots.filter(s => s.time >= w.start - BORDER && s.time < w.end + BORDER); return shots.length ? [{ ...b, shots }] : []; }) }));
  const from = parts.some(p => p.from === 'counter') ? 'counter' : parts.some(p => p.from) ? 'flash' : null, weapon = parts.flatMap(p => p.weapon ?? []).sort((a, b) => b.sure - a.sure)[0] ?? null;
  return { from, bursts: parts.flatMap(p => p.bursts), weapon };
}

/**
 * Every shot on the time line of the finished video. Slow motion pulls the shots apart, a hurried piece brings them together, the gun itself always sounds the same.
 * `leads`: how far ahead of the plan the pictures of every place are read. `loud`: the loudness of the recordings, for a video in which nothing was seen at all.
 */
export function shotsOf(places: readonly Place[], fps: number, fire: Fire, leads: readonly number[] = [], loud?: ReadonlyMap<string, Loudness | null>): ShotsFound {
  const pieces: Omit<SoundPiece, 'file'>[] = [], recordings = new Map<string, { own: number[]; seen: Seen[] }>();
  places.forEach(({ shot, start, seconds, exact }, i) => {
    if (!fires(shot)) return;
    const before = places[i - 1]?.shot, from = shot.from + (start - exact) * shot.speed + (leads[i] ?? 0), duration = seconds * shot.speed, one = recordings.get(shot.sourceId) ?? { own: [], seen: [] };
    recordings.set(shot.sourceId, one);
    one.own.push(pieces.length); one.seen.push(seenIn(fire.get(shot.sourceId) ?? [], from - BEYOND, from + duration + BEYOND));
    pieces.push({ start: from, duration, at: start, fps, speed: shot.speed, ...(fires(before) && goesOn(before, shot) ? { joined: before.speed } : {}), gain: 20 * Math.log10(shot.sound), sound: loud?.get(shot.sourceId) });
  });
  return arrange(pieces, [...recordings.values()]);
}
/** Recordings that are shown without a single shot. */
export function silentOnes(places: readonly Place[], { shots }: Pick<ShotsFound, 'shots'>): string[] {
  const heard = new Set(places.filter(({ start, seconds }) => shots.some(s => s.time >= start - 1e-6 && s.time < start + seconds)).map(p => p.shot.sourceId));
  return [...new Set(places.map(p => p.shot.sourceId))].filter(id => !heard.has(id));
}
