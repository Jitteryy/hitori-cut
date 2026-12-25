import type { SubtitleWord } from '../subtitles';

const clean = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}-]/gu, '');

/** Slips the speech model makes in any recording: a syllable said twice in one word, split ordinals, and a cheat that is heard as a shield. With a shield one would say «со щитом». */
export function tidyWords(words: readonly SubtitleWord[]): SubtitleWord[] {
  const out: SubtitleWord[] = [];
  for (const word of words) {
    const before = out[out.length - 1];
    if (before && clean(before.text) === 'во' && /^(перв|втор|треть|четв[её]рт)ых$/.test(clean(word.text)) && word.start - before.end < .4) {
      out[out.length - 1] = { ...before, end: word.end, text: `${before.text}-${word.text}` };
      continue;
    }
    const plain = word.manual ? word.text : word.text.replace(/(\p{L}{4,})\1/gu, '$1').replace(/(ни)\1(?=[иеяюй])/giu, '$1');
    const text = !word.manual && before && clean(before.text) === 'с' ? plain.replace(/^щ(?=ит(?:ом|ами)(?!\p{L}))/iu, 'ч') : plain;
    out.push(text === word.text ? { ...word } : { ...word, text });
  }
  return out;
}

/** One word stays until the next one instead of blinking off between them. */
export function steadyWords(words: readonly SubtitleWord[], duration: number): SubtitleWord[] {
  return words.map((word, i) => {
    const next = words[i + 1]?.start ?? duration, gap = next - word.end;
    return { ...word, end: gap <= .32 ? next : Math.min(next, word.end + .16) };
  });
}

/** While the invitation is on screen the word that says where to go carries the colour. Of three coloured words the middle one gives its place. */
export function accentInvitation(words: readonly SubtitleWord[], from: number): SubtitleWord[] {
  const late = (word: SubtitleWord) => word.start >= from - .05, at = words.findIndex(w => late(w) && /^(профил|канал|телегра|тг|ссылк)/.test(clean(w.text)));
  if (at < 0 || words.some(w => w.accent && late(w))) return [...words];
  const marked = words.flatMap((w, i) => w.accent ? [i] : []), dropped = marked.length === 3 ? marked[1] : -1;
  return words.map((word, i) => { if (i === at) return { ...word, accent: true as const }; if (i !== dropped) return word; const { accent: _accent, ...plain } = word; return plain; });
}

const COMMON = new Set('кстати также если чтобы только когда потому который которые намного очень просто можно нужно почему этого того тебя меня'.split(' '));
/** Two or three words worth a colour, far apart from each other. The person can move them. */
export function suggestAccents(words: readonly SubtitleWord[]): SubtitleWord[] {
  const plain = words.map(({ accent: _accent, ...word }) => word as SubtitleWord), count = plain.length < 12 ? 1 : plain.length < 30 ? 2 : 3;
  const picked = new Set<number>();
  for (let part = 0; part < count; part++) {
    const from = Math.floor(plain.length * part / count), to = Math.floor(plain.length * (part + 1) / count);
    let best = -1, top = 0;
    for (let i = from; i < to; i++) {
      const text = clean(plain[i].text), score = COMMON.has(text) ? 0 : Math.min(11, text.length) + Math.min(.5, plain[i].end - plain[i].start) * 4;
      if (text.length >= 5 && score > top && !picked.has(i - 1) && !picked.has(i - 2)) { top = score; best = i; }
    }
    if (best >= 0) picked.add(best);
  }
  return plain.map((word, i) => picked.has(i) ? { ...word, accent: true } : word);
}
