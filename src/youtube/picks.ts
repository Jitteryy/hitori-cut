import type { Facts } from '../auto/known';
import { nameless } from '../auto/names';
import { confirmed } from '../auto/plan';
import { crisp } from '../auto/runner';
import { WHOLE, type Material } from './contracts';
import type { Clip } from '../metro-feed';
import { dice } from './phrases';
import { lively } from './whole';

/**
 * Which recordings of the feed make the next film, and in which order they stand in it. Clips nobody has seen in a film come first, then those
 * whose last film is the longest ago. The dice give every film another opening and another order.
 */

/** So many seconds worth showing are gathered (`lively`): the long waits between the fights stay out of a film. */
export const GATHER = WHOLE.film + 10;
/** A phone picture turned round would stand between two wide blurred strips. */
export const WIDE = 1.2;
/** The hello takes so long, and nobody should die under it. So long is the goodbye. */
const HELLO = 8.5, BYE = 10;

/** So many seconds of a short clip are enough for a word about it and for its kills. */
const FULL = 8.5;

export type Choosable = { clip: Clip; /** The time of its last film. */ last?: number };
const ownKills = (scan: Pick<Facts, 'events'>) => scan.events.filter(e => e.own && confirmed(e)).map(e => e.result).sort((a, b) => a - b);
/** Seconds of a clip that nobody would skip. */
export const brings = (scan: Facts): number => lively({ scan: { ...scan, sound: null, cuts: [] } });
/** Everything of the feed that may be in a film. `used` holds the time of the last film of a clip, `spoiled` the clips that were looked at and are no use. `aside` counts what is known to be soft or to carry a stranger's name that stays. */
export function lineUp(clips: readonly Clip[], known: ReadonlyMap<string, Facts>, used: ReadonlyMap<string, number>, spoiled: { has(id: string): boolean }, seed: number): { queue: Choosable[]; aside: number } {
  const next = dice(seed ^ 0x51ed27);
  let aside = 0;
  const rated = clips.flatMap(clip => {
    const facts = known.get(clip.id), ratio = facts ? facts.width / facts.height : clip.ratio, last = used.get(clip.id);
    if (spoiled.has(clip.id) || ratio < WIDE) return [];
    if (facts && !ownKills(facts).length) return [];
    if (facts && (!crisp(facts, facts.names) || !nameless(facts.names))) { aside++; return []; }
    // A clip of a few seconds is over before he has said that it begins, unless one kill follows the other.
    const seconds = facts?.duration ?? clip.duration; if (seconds < 14 && !(facts && ownKills(facts).length > 1 && brings(facts) >= FULL)) return [];
    const worth = (facts ? Math.min(12, ownKills(facts).length) / 4 + 2 * brings(facts) / seconds : 2) + (ratio > 1.55 ? 1 : 0) + clip.clarity + Math.min(1, seconds / 45) - Math.max(0, seconds - 120) / 60 - 5 * (facts?.names?.cut ?? 0);
    return [{ clip, last, value: worth * .5 + next() * 3 }];
  });
  return { queue: rated.sort((a, b) => (a.last ?? 0) - (b.last ?? 0) || b.value - a.value).map(({ clip, last }) => ({ clip, ...(last === undefined ? {} : { last }) })), aside };
}

/** Kills with less between them are one streak. */
const STREAK = 4;
/**
 * Puts the recordings in order: a strong one in front whose first kill leaves time for the hello, the strongest at the end, provided that it goes on after its last kill.
 * Between them it grows from the weakest to the strong ones, only the second place has a good one again: early on people leave most easily.
 * Clips of one author stand together, so that they feel like one match, but not one that has hardly a kill.
 */
export function arrange(material: readonly Material[], seed: number): Material[] {
  if (material.length < 2) return [...material];
  const next = dice(seed ^ 0x7a3d11), all = material.map(m => {
    const kills = ownKills(m.scan), streak = Math.max(0, ...kills.map((k, i) => { let n = 1; while (kills[i + n] - kills[i + n - 1] < STREAK) n++; return n; }));
    return { m, kills: kills.length, first: kills[0] ?? Infinity, rest: m.scan.duration - (kills[kills.length - 1] ?? 0), strong: Math.min(5, streak) / 2 + Math.min(10, kills.length) / 4 + (m.scan.width / m.scan.height > 1.55 ? .8 : 0) + next() };
  });
  type Item = typeof all[number];
  const best = (list: readonly Item[], worth: (i: Item) => number) => list.reduce((a, b) => worth(b) > worth(a) ? b : a), friends = (a: Item, b: Item) => a !== b && a.kills > 2 && b.kills > 2 && !!a.m.clip?.author && a.m.clip.author === b.m.clip?.author;
  const opening = best(all, i => (i.first >= HELLO ? 4 : 0) + i.strong), ending = best(all.filter(i => i !== opening), i => (i.rest >= BYE ? 4 : i.rest / BYE) + i.strong * 1.5);
  const others = all.filter(i => i !== opening && i !== ending).sort((a, b) => a.strong - b.strong), first = others.filter(i => friends(i, opening)), last = others.filter(i => friends(i, ending) && !friends(i, opening)), free = others.filter(i => !first.includes(i) && !last.includes(i));
  free.unshift(...free.splice(free.length >> 1, 1));
  const row = [opening, ...first, ...free, ...last, ending];
  return row.reduce<Item[]>((done, i) => { const at = i === ending ? -1 : done.map(d => friends(d, i)).lastIndexOf(true); return at < 0 ? [...done, i] : [...done.slice(0, at + 1), i, ...done.slice(at + 1)]; }, []).map(i => i.m);
}
