import type { Feedback } from '../discovery';
import { appeal, hiddenClips, learnTaste, type Clip } from '../metro-feed';
import type { Rules } from './ratings';

export const BATCH = 10, BATCHES = 3;
/**
 * The small adapter to the feed. The search service has already checked moving frames of every clip here;
 * this only decides which originals are worth downloading first. It reads the votes and never changes them.
 */
export function shortlist(clips: readonly Clip[], feedback: Feedback, avoid: ReadonlySet<string>, rules: Rules, length: number, poor: ReadonlySet<string> = new Set(), limit = BATCH, /** So many clips of one author. */ each = 3): Clip[] {
  const all = [...clips], hidden = hiddenClips(feedback), taste = learnTaste(all, feedback), newest = Math.max(1, ...all.map(c => c.added));
  const value = (c: Clip) => {
    // A reel needs several fights: about one checked moment for every three seconds of voice.
    const fights = Math.min(1, c.moments.length / 8), fresh = Math.max(0, 1 - (newest - c.added) / (14 * 86400));
    // Of two equal clips the shorter one is several times faster to download and to look through.
    const long = Math.min(1, Math.max(0, (c.duration - 75) / 150));
    return appeal(c, taste) + .35 * fights + rules.clarityWeight * c.clarity + .1 * fresh - .2 * long - (poor.has(c.id) ? 100 : 0);
  };
  const suitable = (c: Clip) => !hidden.has(c.id) && !avoid.has(c.id) && c.duration >= length * .8 && c.duration <= 290 && c.moments.length >= 3 && c.clarity >= rules.minClarity;
  const authors = new Map<string, number>(), seen = new Set<string>();
  return all.filter(suitable).map(c => ({ c, v: value(c) })).sort((a, b) => b.v - a.v || (a.c.id < b.c.id ? -1 : 1)).filter(({ c }) => {
    // The same author, length and title under two IDs is one video posted twice.
    const copy = `${c.author ?? ''}|${c.title}|${Math.round(c.duration)}`;
    if (seen.has(copy)) return false;
    seen.add(copy);
    const n = authors.get(c.author ?? c.id) ?? 0;
    authors.set(c.author ?? c.id, n + 1);
    return n < each;
  }).slice(0, limit).map(({ c }) => c);
}
