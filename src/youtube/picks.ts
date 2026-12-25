import type { Facts } from '../auto/known';
import { nameless } from '../auto/names';
import { confirmed } from '../auto/plan';
import { crisp } from '../auto/runner';
import { WHOLE, type Material } from './contracts';
import type { Clip } from '../metro-feed';
import { dice } from './phrases';

/**
 * Which recordings of the feed make the next film, and in which order they stand in it. Clips nobody has seen in a film come first, then those
 * whose last film is the longest ago. The dice give every film another opening and another order.
 */

/** So many seconds of recordings are gathered: more than ten minutes, because loading pictures, frozen moments and the longest walks without a fight go. */
export const GATHER = WHOLE.film + 150;
/** A phone picture turned round would stand between two wide blurred strips. */
export const WIDE = 1.2;
/** The hello takes so long, and nobody should die under it. So long is the goodbye. */
const HELLO = 8.5, BYE = 10;

export type Choosable = { clip: Clip; /** The time of its last film. */ last?: number };
const ownKills = (scan: Pick<Facts, 'events'>) => scan.events.filter(e => e.own && confirmed(e)).map(e => e.result).sort((a, b) => a - b);
/** Everything of the feed that may be in a film. `used` holds the time of the last film of a clip, `spoiled` the clips that were looked at and are no use. `aside` counts what is known to be soft or to carry a stranger's name that stays. */
export function lineUp(clips: readonly Clip[], known: ReadonlyMap<string, Facts>, used: ReadonlyMap<string, number>, spoiled: { has(id: string): boolean }, seed: number): { queue: Choosable[]; aside: number } {
  const next = dice(seed ^ 0x51ed27);
  let aside = 0;
  const rated = clips.flatMap(clip => {
    const facts = known.get(clip.id), ratio = facts ? facts.width / facts.height : clip.ratio, last = used.get(clip.id);
    if (spoiled.has(clip.id) || ratio < WIDE) return [];
    if (facts && !ownKills(facts).length) return [];
    if (facts && (!crisp(facts, facts.names) || !nameless(facts.names))) { aside++; return []; }
    // A clip of a few seconds is over before he has said that it begins.
    const seconds = facts?.duration ?? clip.duration; if (seconds < 14) return [];
    const worth = (facts ? Math.min(12, ownKills(facts).length) / 4 : 1) + (ratio > 1.55 ? 1 : 0) + clip.clarity + Math.min(1, seconds / 45) - Math.max(0, seconds - 120) / 60 - 5 * (facts?.names?.cut ?? 0);
    return [{ clip, last, value: worth * .5 + next() * 3 }];
  });
  return { queue: rated.sort((a, b) => (a.last ?? 0) - (b.last ?? 0) || b.value - a.value).map(({ clip, last }) => ({ clip, ...(last === undefined ? {} : { last }) })), aside };
}

/** Puts the recordings in order: one in front whose first kill leaves time for the hello, one at the end that goes on after its last kill, but not for minutes, and the others as the dice say. */
export function arrange(material: readonly Material[], seed: number): Material[] {
  if (material.length < 2) return [...material];
  const next = dice(seed ^ 0x7a3d11), all = material.map(m => { const kills = ownKills(m.scan); return { m, kills: kills.length, first: kills[0] ?? Infinity, rest: m.scan.duration - (kills[kills.length - 1] ?? 0), luck: next() }; });
  type Item = typeof all[number];
  const best = (list: readonly Item[], worth: (i: Item) => number) => list.reduce((a, b) => worth(b) > worth(a) ? b : a);
  const opening = best(all, i => (i.first >= HELLO ? 4 : 0) - Math.max(0, i.first - 25) / 12 + Math.min(8, i.kills) / 5 + i.luck * 1.6), others = all.filter(i => i !== opening);
  const ending = best(others, i => (i.rest >= BYE ? 4 : i.rest / BYE) - Math.max(0, i.rest - 40) / 12 + Math.min(8, i.kills) / 5 + i.luck * 1.6);
  return [opening, ...others.filter(i => i !== ending).sort((a, b) => a.luck - b.luck), ending].map(i => i.m);
}
