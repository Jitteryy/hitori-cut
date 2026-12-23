/** What the finished edit really shows. A phrase may only say what is true for these numbers. */
export type Observed = {
  /** Eliminations the game itself confirmed on screen. */
  eliminations: number;
  /** No other elimination is in doubt, so the number can be said aloud: viewers count along. */
  exact: boolean;
  /** Two confirmed ones within one continuous scene. */
  double: boolean;
  knocks: number;
  seconds: number;
  /** The mode is known: the clip came from the Metro feed or shows its reward line. */
  metro: boolean;
  /** Enemy boxes were seen on the frames that made it into the edit. */
  overlay: boolean;
};
type Phrase = { text: string; when?: (seen: Observed) => boolean };

const metro = (seen: Observed) => seen.metro, overlay = (seen: Observed) => seen.overlay;
const PHRASES: readonly Phrase[] = [
  { text: 'Минус {число} за {секунды}', when: seen => seen.exact && seen.eliminations >= 4 },
  { text: 'Считай вместе со мной: {киллы}', when: seen => seen.exact && seen.eliminations >= 3 },
  { text: 'Парой пришли, парой легли', when: seen => seen.double },
  { text: 'Двое в одном прицеле', when: seen => seen.double },
  { text: 'Сначала нок, потом вопросы', when: seen => seen.knocks > 0 },
  { text: 'Стены тут ничего не решают', when: overlay },
  { text: 'Спрятаться тут не получится', when: overlay },
  { text: 'Вижу всех, кто спрятался', when: overlay },
  { text: 'За углом тоже видно', when: overlay },
  { text: 'Обычный вечер в метро', when: metro },
  { text: 'В метро сегодня неспокойно', when: metro },
  { text: 'Метро рояль без лишних слов', when: metro },
  { text: 'Захожу в метро на минутку', when: metro },
  { text: 'Кто последний в метро?', when: metro },
  { text: 'Как тут вообще выжить?' },
  { text: 'Сколько их тут ещё?' },
  { text: 'Лут подождёт, сначала они' },
  { text: 'Спокойный лут отменяется' },
  { text: 'Тишина тут долго не живёт' },
  { text: 'Они даже не поняли откуда' },
  { text: 'Тут долго не задерживаются' },
  { text: 'Кто бы тут выжил?' },
];
export const BUILT_IN_PHRASES: readonly string[] = PHRASES.map(p => p.text);
export const MAX_PHRASES = 80, MAX_PHRASE = 60;

export function plural(n: number, one: string, few: string, many: string): string {
  const tail = n % 100 > 10 && n % 100 < 20 ? 0 : n % 10;
  return tail === 1 ? one : tail > 1 && tail < 5 ? few : many;
}
const NUMBERS = /\{(?:число|киллы)\}/;
const fill = (text: string, seen: Observed) => text
  .replaceAll('{число}', String(seen.eliminations))
  .replaceAll('{киллы}', `${seen.eliminations} ${plural(seen.eliminations, 'килл', 'килла', 'киллов')}`)
  .replaceAll('{секунды}', `${Math.floor(seen.seconds)} ${plural(Math.floor(seen.seconds), 'секунду', 'секунды', 'секунд')}`);

const LINE = 24;
/** Breaks a long title into lines of similar length, and never after a preposition or a number. */
export function titleLines(text: string): string {
  const words = text.trim().split(/\s+/), lines = Math.min(3, words.length, Math.ceil(text.trim().length / LINE));
  const split = (from: number, left: number): { cost: number; lines: string[] } => {
    if (left === 1) { const line = words.slice(from).join(' '); return { cost: line.length, lines: [line] }; }
    let best: { cost: number; lines: string[] } | undefined;
    for (let to = from + 1; to <= words.length - left + 1; to++) {
      const line = words.slice(from, to).join(' '), rest = split(to, left - 1), last = words[to - 1];
      const cost = Math.max(line.length, rest.cost) + (last.length <= 2 || /^\d+$/.test(last) ? 6 : 0);
      if (!best || cost < best.cost) best = { cost, lines: [line, ...rest.lines] };
    }
    return best!;
  };
  return lines < 2 ? words.join(' ') : split(0, lines).lines.join('\n');
}

/** The person's own lines count as true, but a line with a number still needs confirmed kills and no doubtful ones. */
export function phraseFits(text: string, seen: Observed): boolean {
  const known = PHRASES.find(p => p.text === text);
  return known ? !known.when || known.when(seen) : !NUMBERS.test(text) || seen.exact && seen.eliminations >= 2;
}
/** One phrase a line, as typed in the settings. Empty input returns the original list. */
export function parsePhrases(text: string): string[] {
  const seen = new Set<string>();
  const lines = text.split('\n').map(line => line.replace(/\s+/g, ' ').trim().slice(0, MAX_PHRASE)).filter(line => line && !seen.has(line.toLowerCase()) && seen.add(line.toLowerCase()));
  return lines.length ? lines.slice(0, MAX_PHRASES) : [...BUILT_IN_PHRASES];
}

/**
 * The phrase that fits and was not used for the longest time. `recent` lists used phrases, the newest last.
 * Among unused ones a phrase about this very edit goes before a general one.
 */
export function chooseTitle(phrases: readonly string[], seen: Observed, recent: readonly string[], seed = 0): { phrase: string; title: string } {
  const list = (phrases.length ? phrases : BUILT_IN_PHRASES).filter(text => phraseFits(text, seen));
  const usable = list.length ? list : ['Как тут вообще выжить?'];
  const ranked = usable.map((phrase, i) => {
    const special = PHRASES.find(p => p.text === phrase)?.when && !/метро/i.test(phrase) ? 1 : 0;
    return { phrase, used: recent.lastIndexOf(phrase), special, order: (i + seed) % usable.length };
  }).sort((a, b) => a.used - b.used || b.special - a.special || a.order - b.order);
  return { phrase: ranked[0].phrase, title: fill(ranked[0].phrase, seen) };
}
