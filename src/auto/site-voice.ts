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
export async function makeSiteVoices(signal: AbortSignal, onProgress: (share: number) => void, say = recorded): Promise<{ name: string; file: File; seconds: number; words: SubtitleWord[] }[]> {
  const said = await say(SITE_VOICES.flatMap(v => v.says.map(line)), signal, onProgress);
  return SITE_VOICES.flatMap(({ name, says }) => {
    // A saying that could not be decoded takes its narration along: half a thought is worse than five narrations.
    if (!says.every(id => said.has(id))) return [];
    const { pcm, words } = joinSayings(says.map(id => said.get(id)!));
    return [{ name, file: new File([encodeWav([pcm], RATE)], `${name}.wav`, { type: 'audio/wav' }), seconds: pcm.length / RATE, words }];
  });
}
