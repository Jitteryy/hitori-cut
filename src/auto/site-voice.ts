import { encodeWav } from '../audio-clean-dsp';
import type { SubtitleWord } from '../subtitles';
import { SAYINGS } from '../youtube/bragger';
import type { Line, Spoken } from '../youtube/contracts';
import { RATE, recorded } from '../youtube/narrator';
import { unmarked } from '../youtube/phrases';

/**
 * Narrations for whoever has none of their own: sayings of the recorded narrator, put together to the length of a reel. The first one of each
 * catches the ear, none says where the link is (in a film that is the description, under a reel it is not), the card at the end does.
 */
export const SITE_VOICES: readonly { name: string; says: readonly string[] }[] = [
  { name: 'стена это окно', says: ['cheat-2', 'cheat-5', 'cheat-15', 'cheat-22'] },
  { name: 'меню и прицел', says: ['cheat-57', 'cheat-9', 'cheat-7', 'cheat-51'] },
  { name: 'умирать надоело', says: ['cheat-3', 'cheat-8', 'cheat-53', 'viewer-5'] },
  { name: 'ничего личного', says: ['honest-5', 'cheat-21', 'honest-7', 'cheat-16'] },
  { name: 'две минуты без чита', says: ['cheat-54', 'cheat-14', 'cheat-20', 'cheat-1'] },
  { name: 'Айфон и Андроид', says: ['cheat-12', 'cheat-11', 'cheat-56', 'viewer-3'] },
];
/** Between two sayings, in seconds. */
export const BREATH = .22;

const ids = (theme: string, numbers: string) => numbers.split(' ').map(n => `${theme}-${n}`);
/** Who hears one of these first knows at once that it is about a cheat, and wants to hear how it goes on. */
const HOOKS = [...ids('cheat', '2 54 5 14 3 20 53 13 24 15 49 17 55 21 23 44 26 58 45 56 48'), 'viewer-9'];
/** One joke each, on no matter which fight. */
const JOKES = [...ids('boast', '4 5 8 1 10 12 6 16 7 15 17 2 18 9 19 20'), ...ids('honest', '6 11 15 14 7 13'), 'cheat-16'];
/** They end where the card begins: how to get the same. */
const LAST = [...ids('cheat', '8 51 18 57 12 22 11'), ...ids('viewer', '5 14 3 16 17'), 'honest-16'];
/** Whoever swipes on does it in the first seconds, so a reel stays short. */
export const SHORT = { least: 12, most: 15.4 };
/**
 * The sayings of the n-th narration, for many reels that may not sound alike: something about the cheat, one or two jokes, and what leads to
 * the card at the end. Four in a row share nothing, and an opening comes again only after all the others. `seconds` is how long a saying lasts.
 */
export function narrationOf(n: number, seconds: (id: string) => number): string[] {
  const round = Math.floor(n / HOOKS.length), first = HOOKS[n % HOOKS.length], last = LAST[(n + round) % LAST.length], own = JOKES.filter((_, i) => i % 4 === n % 4), jokes = own.map((_, i) => own[(Math.floor(n / 4) + i) % own.length]);
  const long = (says: readonly string[]) => says.reduce((sum, id) => sum + seconds(id) + BREATH, -BREATH), fits = (says: readonly string[]) => long(says) >= SHORT.least && long(says) <= SHORT.most;
  for (const [i, joke] of jokes.entries()) {
    for (const other of jokes.slice(0, i)) if (fits([first, other, joke, last])) return [first, other, joke, last];
    if (fits([first, joke, last])) return [first, joke, last];
  }
  return [first, jokes[0], last];
}
const all = new Map(Object.values(SAYINGS).flat().map(s => [s.id, s.text])), line = (id: string): Line => ({ id, spoken: all.get(id)!, shown: unmarked(all.get(id)!), style: 'lively' });

/** One sound out of several sayings, with the time of every word for the captions. They show no full stops, like the words of a narration that was listened to. */
export function joinSayings(said: readonly Spoken[]): { pcm: Float32Array<ArrayBuffer>; words: SubtitleWord[] } {
  const gap = Math.round(BREATH * RATE), pcm = new Float32Array(said.reduce((sum, s) => sum + s.pcm.length + gap, -gap)), words: SubtitleWord[] = [];
  let at = 0;
  for (const s of said) {
    pcm.set(s.pcm, at);
    for (const { word, from, to } of s.words ?? []) {
      const start = Math.max(words.at(-1)?.end ?? 0, at / RATE + from), text = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}?]+$/gu, '');
      if (text) words.push({ start, end: Math.max(start + .04, at / RATE + to), text });
    }
    at += s.pcm.length + gap;
  }
  return { pcm, words };
}
export async function makeSiteVoices(signal: AbortSignal, onProgress: (share: number) => void, say = recorded, list: readonly { name: string; says: readonly string[] }[] = SITE_VOICES): Promise<{ name: string; file: File; seconds: number; words: SubtitleWord[] }[]> {
  const said = await say(list.flatMap(v => v.says.map(line)), signal, onProgress);
  return list.flatMap(({ name, says }) => {
    // A saying that could not be decoded takes its narration along: half a thought is worse than five narrations.
    if (!says.every(id => said.has(id))) return [];
    const { pcm, words } = joinSayings(says.map(id => said.get(id)!));
    return [{ name, file: new File([encodeWav([pcm], RATE)], `${name}.wav`, { type: 'audio/wav' }), seconds: pcm.length / RATE, words }];
  });
}
