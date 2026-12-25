import type { Facts } from '../auto/known';
import { nameless } from '../auto/names';
import { confirmed } from '../auto/plan';
import { crisp } from '../auto/runner';
import { LIMITS, WHOLE, type Material } from './contracts';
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
const brought = new WeakMap<Facts, number>();
/** Seconds of a clip that nobody would skip. */
export const brings = (scan: Facts): number => { let seconds = brought.get(scan); if (seconds === undefined) brought.set(scan, seconds = lively({ scan: { ...scan, sound: null, cuts: [] } })); return seconds; };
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
/** What a recording is worth in front or at the end, without any luck. */
function power(scan: Pick<Facts, 'events' | 'duration' | 'width' | 'height'>): { kills: number; first: number; rest: number; strong: number } {
  const kills = ownKills(scan), streak = Math.max(0, ...kills.map((k, i) => { let n = 1; while (kills[i + n] - kills[i + n - 1] < STREAK) n++; return n; }));
  return { kills: kills.length, first: kills[0] ?? Infinity, rest: scan.duration - (kills[kills.length - 1] ?? 0), strong: Math.min(5, streak) / 2 + Math.min(10, kills.length) / 4 + (scan.width / scan.height > 1.55 ? .8 : 0) };
}
/** How many films ago a recording stood in front. The one of the last film does not do it again, however strong it is. */
type Opened = ReadonlyMap<string, number>;
const front = ({ first, strong }: { first: number; strong: number }, id: string | undefined, opened?: Opened): number => (first >= HELLO ? 4 : 0) + strong - 8 / (opened?.get(id ?? '') ?? Infinity);
/**
 * A browser that is opened for the first time may still know the number of its film. What the films before were probably made of is worked out again,
 * one after another, so the next one begins with another strong recording and takes the clips that have waited longest. A number always gets the same answer.
 */
export function supposed(clips: readonly Clip[], known: ReadonlyMap<string, Facts>, spoiled: { has(id: string): boolean }, films: number): { used: Map<string, number>; opened: Map<string, number>; /** The dice of this film, for lineUp and arrange. */ seed: number } {
  const used = new Map<string, number>(), fronts = new Map<string, number>(), last = films % 300;
  for (let film = 0; film < last; film++) {
    const hand: Clip[] = [], ago = new Map([...fronts].map(([id, at]) => [id, film - at])); let have = 0;
    for (const { clip } of lineUp(clips, known, used, spoiled, film).queue) { const facts = known.get(clip.id); hand.push(clip); have += facts ? brings(facts) : clip.duration / 2; if (have >= GATHER || hand.length >= LIMITS.recordings) break; }
    const able = hand.flatMap(({ id }) => { const facts = known.get(id); return facts ? [{ id, worth: front(power(facts), id, ago) }] : []; });
    if (able.length) fronts.set(able.reduce((a, b) => b.worth > a.worth ? b : a).id, film);
    for (const { id } of hand) used.set(id, film + 1);
  }
  return { used, opened: new Map([...fronts].map(([id, at]) => [id, last - at])), seed: last };
}
/**
 * Puts the recordings in order: a strong one in front whose first kill leaves time for the hello, the strongest at the end, provided that it goes on after its last kill.
 * Between them it grows from the weakest to the strong ones, only the second place has a good one again: early on people leave most easily.
 * Clips of one author stand together, so that they feel like one match, but not one that has hardly a kill.
 */
export function arrange(material: readonly Material[], seed: number, opened?: Opened): Material[] {
  if (material.length < 2) return [...material];
  const next = dice(seed ^ 0x7a3d11), all = material.map(m => { const own = power(m.scan), luck = next(); return { m, ...own, front: front(own, m.clip?.id, opened) + (opened ? 0 : luck), /** Where the same clips come again, their order at least is another one. */ strong: own.strong + luck * (opened ? 3 : 1) }; });
  type Item = typeof all[number];
  const best = (list: readonly Item[], worth: (i: Item) => number) => list.reduce((a, b) => worth(b) > worth(a) ? b : a), friends = (a: Item, b: Item) => a !== b && a.kills > 2 && b.kills > 2 && !!a.m.clip?.author && a.m.clip.author === b.m.clip?.author;
  const opening = best(all, i => i.front), ending = best(all.filter(i => i !== opening), i => (i.rest >= BYE ? 4 : i.rest / BYE) + i.strong * 1.5);
  const others = all.filter(i => i !== opening && i !== ending).sort((a, b) => a.strong - b.strong), first = others.filter(i => friends(i, opening)), last = others.filter(i => friends(i, ending) && !friends(i, opening)), free = others.filter(i => !first.includes(i) && !last.includes(i));
  free.unshift(...free.splice(free.length >> 1, 1));
  const row = [opening, ...first, ...free, ...last, ending];
  return row.reduce<Item[]>((done, i) => { const at = i === ending ? -1 : done.map(d => friends(d, i)).lastIndexOf(true); return at < 0 ? [...done, i] : [...done.slice(0, at + 1), i, ...done.slice(at + 1)]; }, []).map(i => i.m);
}
