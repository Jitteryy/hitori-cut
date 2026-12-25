import type { Area } from '../events';
import type { Loudness } from '../gunfire';
import type { ReelShot, ShotsFound, SoundPiece } from './contracts';
import type { GunClass } from './gunshots';
import type { Burst, Shot } from './shotcounter';
import type { Weapon, WeaponKind } from './weapon';

/** What was seen in one piece. `from` is null when neither a counter nor flashes were there; a counter that stands still gives no bursts. */
export type Seen = { from: 'counter' | 'flash' | null; bursts: Burst[]; weapon: Pick<Weapon, 'kind' | 'sure'> | null; /** Where the number of rounds stands, in shares of the recording. */ rounds?: Area };
/** What was seen in a stretch of a recording. Its shots count only between `start` and `end`; the reader looks a little further for the rhythm. */
export type Watched = { start: number; end: number; seen: Seen };
/** Two readings may differ by a hair about a shot on their border. Heard twice it becomes one again, lost it would be missing. */
const BORDER = .008;
/** What was seen between two moments, from all readings that reach there. */
export function seenIn(known: readonly Watched[], start: number, end: number): Seen {
  const parts = known.filter(w => w.start < end && w.end > start).map(w => ({ ...w.seen, bursts: w.seen.bursts.flatMap(b => { const shots = b.shots.filter(s => s.time >= w.start - BORDER && s.time < w.end + BORDER); return shots.length ? [{ ...b, shots }] : []; }) }));
  const from = parts.some(p => p.from === 'counter') ? 'counter' : parts.some(p => p.from) ? 'flash' : null, weapon = parts.flatMap(p => p.weapon ?? []).sort((a, b) => b.sure - a.sure)[0] ?? null, rounds = parts.find(p => p.rounds)?.rounds;
  return { from, bursts: parts.flatMap(p => p.bursts), weapon, ...(rounds ? { rounds } : {}) };
}
/** The shots of a reel out of what is already known about its recordings. Null when one of them was never read. */
export function placeKnown(pieces: readonly SoundPiece[], known: ReadonlyMap<File, readonly Watched[]>): ShotsFound | null {
  const files = [...new Set(pieces.map(p => p.file))];
  if (!files.length || !files.every(f => known.has(f))) return null;
  return arrange(pieces, files.map(file => { const own = pieces.flatMap((p, i) => p.file === file ? [i] : []); return { own, seen: own.map(i => seenIn(known.get(file)!, pieces[i].start, pieces[i].start + pieces[i].duration)) }; }));
}
/** Two pieces that touch may both show the picture of one shot. */
const ONE_SHOT = .035;

/** Which sound belongs to a weapon. Whether it has a silencer nobody can see, and a loud shot is wanted anyway. */
const SOUND: Record<WeaponKind, GunClass> = { marksman: 'mk14', rifle: 'rifle', machinegun: 'rifle', smg: 'smg', sniper: 'sniper', shotgun: 'shotgun' };
/** Known by its shape, or by a rate of fire or a magazine that a marksman rifle cannot have. A mere guess gives way to the usual weapon of these clips. */
const sure = (w: Seen['weapon']): w is NonNullable<Seen['weapon']> => !!w && w.sure >= (w.kind === 'smg' || w.kind === 'machinegun' ? .5 : .7);
/** The weapon of every piece. Where it was not recognised, the one that was seen most in the same recording, otherwise the marksman rifle. */
export function gunsOf(seen: readonly (Seen | null)[]): GunClass[] {
  const known = seen.map(s => s && sure(s.weapon) ? SOUND[s.weapon.kind] : null), often = known.filter(g => g !== null), most = [...often].sort((a, b) => often.filter(g => g === b).length - often.filter(g => g === a).length)[0] ?? 'mk14';
  return known.map(g => g ?? most);
}

/** Changes of the number below this confidence are nearly always a mistake. */
const DOUBT = .3;
/** Seen shots on the time line of the reel, in the even rhythm of the weapon. A shot belongs to a piece when it is fired while the piece is shown. */
export function placeShown(pieces: readonly Place[], bursts: readonly (readonly Burst[])[], guns: readonly GunClass[]): ReelShot[] {
  return merged(pieces.flatMap((piece, i) => bursts[i].flatMap(({ shots }) => {
    const sure = shots.filter(s => s.confidence >= DOUBT), late = lateness(piece, sure);
    return sure.flatMap(s => inside(piece, s.even, guns[i], late));
  })));
}
type Place = Pick<SoundPiece, 'start' | 'duration' | 'at' | 'fps' | 'speed' | 'joined' | 'gain'>;
/** The reel has whole frames, and a picture of the recording comes up at the next one. By so much a burst is seen later than it was recorded, on the average. */
function lateness({ start, duration, fps, speed = 1 }: Place, shots: readonly Shot[]): number {
  const waits = shots.filter(s => fps && s.time > start && s.time < start + duration).map(({ time }) => Math.max(0, Math.ceil((time - start - 1e-7) / speed * fps!) / fps! - (time - start) / speed));
  return waits.reduce((a, b) => a + b, 0) / (waits.length || 1);
}
function inside({ start, duration, at, fps, speed = 1, joined, gain }: Place, time: number, gun: GunClass, late = 0): ReelShot[] {
  // The first picture of a piece may already show a shot that was fired a moment before it. Where the picture goes on, the last one of the piece before did not show it yet.
  const early = (joined && fps ? joined / fps + .004 : .012) / speed, shown = (time - start) / speed;
  return shown > -early && shown + late < duration / speed - .004 ? [{ time: at + Math.max(0, shown + late), gun, ...(gain !== undefined ? { gain } : {}) }] : [];
}
/** In order, and one shot is not played twice. */
export const merged = (shots: readonly ReelShot[]): ReelShot[] => [...shots].sort((a, b) => a.time - b.time).filter((s, i, all) => !i || s.time - all[i - 1].time > ONE_SHOT);

/** So much louder than the quiet part of the recording it has to be, in decibels, and for so long, in seconds. */
const LOUD = 10, LONG = .35;
/** The usual pace of automatic fire. */
const PACE = .1;
/**
 * Stretches of a recording where somebody clearly shoots without a pause. Under a song nothing stands out, and then there is nothing.
 * Single shots cannot be told by ear in these recordings: bangs are as frequent between the bursts as in them.
 */
export function loudStretches({ sharp, rate }: Loudness): { start: number; end: number }[] {
  const heard = Array.from(sharp).filter(v => v > -90).sort((a, b) => a - b), quiet = heard[Math.floor(heard.length * .3)], found: { start: number; end: number }[] = [], sums = [0], reach = Math.round(rate * .06);
  if (heard.length < rate) return [];
  for (const v of sharp) sums.push(sums[sums.length - 1] + Math.max(-90, v));
  let from = -1, last = -1;
  for (let i = 0; i <= sharp.length; i++) {
    const a = Math.max(0, i - reach), b = Math.min(sharp.length, i + reach);
    if (i < sharp.length && (sums[b] - sums[a]) / (b - a) > quiet + LOUD) { if (from < 0) from = i; last = i; }
    else if (from >= 0 && (i - last > .08 * rate || i === sharp.length)) { if (last - from >= LONG * rate) found.push({ start: from / rate, end: last / rate }); from = -1; }
  }
  return found;
}

/** What was read in one recording: `own` are the numbers of its pieces, in the order of `seen`. */
export type Recording = { own: number[]; seen: Seen[] | null };
/**
 * 1. The ammo counter falls in the very picture of the shot. 2. Where it cannot be read, an even row of flashes at the muzzle counts.
 * 3. Only if nothing at all was seen in the whole reel, automatic fire is laid over the loud stretches, so that a reel full of shooting is not silent.
 *    How late the sound of such a recording is nobody knows, so the person is asked to check it.
 */
export function arrange(pieces: readonly Omit<SoundPiece, 'file'>[], recordings: readonly Recording[]): ShotsFound {
  const bursts: Burst[][] = pieces.map(() => []), guns: GunClass[] = pieces.map(() => 'mk14'), ways = new Set<'counter' | 'flash'>(), blind: number[] = [];
  for (const { own, seen } of recordings) {
    const all = own.map((_, n) => seen?.[n] ?? null), kinds = gunsOf(all);
    own.forEach((i, n) => { const s = all[n]; guns[i] = kinds[n]; if (!s?.from) blind.push(i); else if (s.bursts.length) { bursts[i] = s.bursts; ways.add(s.from); } });
  }
  const shots = placeShown(pieces, bursts, guns), rounds = recordings.flatMap(r => r.seen ?? []).flatMap(s => s.rounds ?? []), found = rounds.length ? { rounds } : {};
  if (shots.length) return { shots, by: ways.size > 1 ? 'mixed' : ways.has('flash') ? 'flash' : 'counter', ...found };
  const loud = new Map<Loudness, ReturnType<typeof loudStretches>>(), heard = merged(blind.flatMap(i => {
    const { sound, start, duration } = pieces[i];
    if (!sound) return [];
    if (!loud.has(sound)) loud.set(sound, loudStretches(sound));
    return loud.get(sound)!.filter(l => l.end > start && l.start < start + duration).flatMap(l => Array.from({ length: Math.ceil((l.end - l.start) / PACE) }, (_, n) => l.start + n * PACE)).flatMap(t => inside(pieces[i], t, guns[i]));
  }));
  return { shots: heard, by: heard.length ? 'sound' : 'none', ...found };
}
