/** What the finished edit really shows. A phrase may only say what is true for these numbers. */
export type Observed = {
  /** Eliminations the game itself confirmed on screen. */
  eliminations: number;
  /** No other elimination is in doubt, so the number can be said aloud: viewers count along. */
  exact: boolean;
  /** Two or three confirmed ones that follow each other at once within one continuous scene. */
  double: boolean; triple: boolean;
  knocks: number;
  /** The first thing that happens is a confirmed elimination within a second and a half, and the last one closes the video. */
  quick: boolean; ending: boolean;
  seconds: number;
  /** The mode is known: the clip came from the Metro feed or shows its reward line. */
  metro: boolean;
  /** Enemy boxes were seen on the frames that made it into the edit. */
  overlay: boolean;
};
type Phrase = { text: string; when?: (seen: Observed) => boolean;
  /** How much it says about this very edit; 1 when nothing is given, 0 for a phrase that fits any video. */
  worth?: (seen: Observed) => number };

const metro = (seen: Observed) => seen.metro, overlay = (seen: Observed) => seen.overlay, double = (seen: Observed) => seen.double, triple = (seen: Observed) => seen.triple;
/** Many kills are worth naming; next to them two in a row are nothing special. */
const counted = (seen: Observed) => seen.eliminations >= 6 ? 4 : 2, pair = (seen: Observed) => seen.eliminations >= 6 ? 0 : 3, rare = () => 3, plain = () => 0;
const PHRASES: readonly Phrase[] = [
  { text: 'Минус {число} за {секунды}', when: seen => seen.exact && seen.eliminations >= 4, worth: counted },
  { text: 'Считай вместе со мной: {киллы}', when: seen => seen.exact && seen.eliminations >= 3, worth: counted },
  { text: 'Тут {киллы}, проверь сам', when: seen => seen.exact && seen.eliminations >= 3, worth: counted },
  { text: 'Парой пришли, парой легли', when: double, worth: pair },
  { text: 'Двое в одном прицеле', when: double, worth: pair },
  { text: 'Раз, два, кто третий?', when: seen => seen.double && !seen.triple, worth: pair },
  { text: 'Один лёг, второй следом', when: double, worth: pair },
  { text: 'Два килла подряд, засекай', when: double, worth: pair },
  { text: 'Трое подряд, не моргай', when: triple, worth: rare },
  { text: 'Первый, второй, третий, кто дальше?', when: triple, worth: rare },
  { text: 'Начинаю сразу с килла', when: seen => seen.quick },
  { text: 'Без разминки, сразу в бой', when: seen => seen.quick },
  { text: 'Досмотри до последнего килла', when: seen => seen.ending },
  { text: 'Самое вкусное в конце', when: seen => seen.ending },
  { text: 'Сначала нок, потом вопросы', when: seen => seen.knocks > 0 },
  { text: 'Сначала роняю, потом здороваюсь', when: seen => seen.knocks > 0 },
  { text: 'Стены тут ничего не решают', when: overlay },
  { text: 'Спрятаться тут не получится', when: overlay },
  { text: 'Вижу всех, кто спрятался', when: overlay },
  { text: 'За углом тоже видно', when: overlay },
  { text: 'Крысы, я вас вижу', when: overlay },
  { text: 'Угадай, кто за стеной', when: overlay },
  { text: 'С вх всё видно заранее', when: overlay },
  { text: 'Сквозь стены всё видно', when: overlay },
  { text: 'Прятаться уже поздно, ребята', when: overlay },
  { text: 'Играем в прятки, я вожу', when: overlay },
  { text: 'POV: видишь их раньше всех', when: overlay },
  { text: 'POV: стены больше не мешают', when: overlay },
  { text: 'Обычный вечер в метро', when: metro, worth: plain },
  { text: 'В метро сегодня неспокойно', when: metro, worth: plain },
  { text: 'Метро рояль без лишних слов', when: metro, worth: plain },
  { text: 'Захожу в метро на минутку', when: metro, worth: plain },
  { text: 'Кто последний в метро?', when: metro, worth: plain },
  { text: 'Следующая станция: лобби', when: metro, worth: plain },
  { text: 'Крысы, осторожно, двери закрываются', when: metro, worth: plain },
  { text: 'Конечная, всем выйти из метро', when: metro, worth: plain },
  { text: 'Метро закрыто, всем на выход', when: metro, worth: plain },
  { text: 'Проезд в метро сегодня платный', when: metro, worth: plain },
  { text: 'Без паники, это просто метро', when: metro, worth: plain },
  { text: 'Метро рояль на спокойном', when: metro, worth: plain },
  { text: 'POV: обычный заход в метро', when: metro, worth: plain },
  { text: 'Как тут вообще выжить?' },
  { text: 'Сколько их тут ещё?' },
  { text: 'Лут подождёт, сначала они' },
  { text: 'Спокойный лут отменяется' },
  { text: 'Тишина тут долго не живёт' },
  { text: 'Они даже не поняли откуда' },
  { text: 'Тут долго не задерживаются' },
  { text: 'Кто бы тут выжил?' },
  { text: 'Кто тут ещё живой?' },
  { text: 'Кто следующий на выход?' },
  { text: 'Следующий, не задерживай очередь' },
  { text: 'Лут сам себя не заберёт' },
  { text: 'Я только за лутом, честно' },
  { text: 'Иду за лутом, скоро вернусь' },
  { text: 'Захожу проверить, кто тут' },
];
export const BUILT_IN_PHRASES: readonly string[] = PHRASES.map(p => p.text);
/** Size of the list the first version stored in the browser. Untouched, it gives way to the present one. */
const FIRST_LIST = 22;
export const isBuiltIn = (phrases: readonly string[]): boolean => phrases.every(p => BUILT_IN_PHRASES.includes(p)) && (phrases.length === BUILT_IN_PHRASES.length || phrases.length === FIRST_LIST);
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

/** So many heavy letters fill the width of the picture; up to the second number they only get a little smaller. */
const LINE = 16, LONG_LINE = 18, MOST_LINES = 3;
type Lines = { longest: number; price: number; lines: string[] };
/** Breaks a long title into lines of similar length: gladly after a comma, never after a preposition, «не» or a number that counts what follows. */
export function titleLines(text: string): string {
  const words = text.trim().split(/\s+/), most = Math.min(MOST_LINES, words.length);
  const price = (word: string, next: string) => /[,:.!?]$/.test(word) ? -1.5 : /^\d+$/.test(word) ? next.length > 2 ? 6 : 0 : word.length <= 2 ? 6 : 0;
  const split = (from: number, left: number): Lines => {
    if (left === 1) { const line = words.slice(from).join(' '); return { longest: line.length, price: 0, lines: [line] }; }
    let best: Lines | undefined;
    for (let to = from + 1; to <= words.length - left + 1; to++) {
      const line = words.slice(from, to).join(' '), rest = split(to, left - 1);
      const next = { longest: Math.max(line.length, rest.longest), price: price(words[to - 1], words[to]) + rest.price, lines: [line, ...rest.lines] };
      if (!best || next.longest + next.price < best.longest + best.price) best = next;
    }
    return best!;
  };
  for (let count = Math.min(most, Math.ceil(text.trim().length / LINE)); ; count++) {
    const { longest, lines } = split(0, count);
    if (longest <= LONG_LINE || count >= most) return lines.join('\n');
  }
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
 * Among unused ones the phrase that says most about this very edit goes first.
 */
export function chooseTitle(phrases: readonly string[], seen: Observed, recent: readonly string[], seed = 0): { phrase: string; title: string } {
  const list = (phrases.length ? phrases : BUILT_IN_PHRASES).filter(text => phraseFits(text, seen));
  const usable = list.length ? list : ['Как тут вообще выжить?'];
  const ranked = usable.map((phrase, i) => {
    const known = PHRASES.find(p => p.text === phrase), worth = known?.worth?.(seen) ?? (known?.when ? 1 : 0);
    return { phrase, used: recent.lastIndexOf(phrase), worth, order: (i + seed) % usable.length };
  }).sort((a, b) => a.used - b.used || b.worth - a.worth || a.order - b.order);
  return { phrase: ranked[0].phrase, title: fill(ranked[0].phrase, seen) };
}
