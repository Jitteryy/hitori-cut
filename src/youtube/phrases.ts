import { cardinal, plural } from './numbers';

/** What every part that speaks or writes needs: words without their stress marks, counted kills, repeatable dice and the length of a spoken phrase. */

export const unmarked = (text: string): string => text.replaceAll('+', '');
/** Spoken words and what the subtitles show for them. */
type Said = readonly [spoken: string, shown: string];
export const kills = (n: number): Said => { const word = plural(n, 'килл', 'к+илла', 'к+иллов'); return [`${cardinal(n)} ${word}`, `${n} ${unmarked(word)}`]; };

/** Small and repeatable: the same seed tells the same story. */
export function dice(seed: number): () => number {
  let state = seed >>> 0;
  return () => { state = state + 0x6d2b79f5 >>> 0; let t = Math.imul(state ^ state >>> 15, 1 | state); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/** How well something is remembered that was in some of the last films (true, the latest last): 1 when it was in the film right before, then less and less. */
export const lately = (films: readonly boolean[]): number => { const at = films.lastIndexOf(true); return at < 0 ? 0 : .85 ** (films.length - 1 - at); };
/**
 * How long the voice needs for a phrase, measured on all of them: usually right within .2 s.
 * Only for planning; the real length is known after the voice has spoken.
 */
export const estimate = (spoken: string): number => { const count = (what: RegExp) => spoken.match(what)?.length ?? 0; return count(/[аеёиоуыэюя]/gi) * .1155 + count(/[.!?…]+(?=\s)/g) * .53 + count(/[,:](?=\s)/g) * .31 + .25; };
