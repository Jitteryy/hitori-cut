/** What the finished edit really shows. A phrase may only say what is true for these numbers. */
export type Observed = {
  /** Eliminations the game itself confirmed on screen. */
  eliminations: number;
  /** No other elimination is in doubt, so the number can be said aloud: viewers count along. */
  exact: boolean;
  /** The first scene begins with two or three confirmed ones that follow each other at once: whoever reads it looks for them right there. */
  double: boolean; triple: boolean;
  knocks: number;
  /** The first thing that happens is a confirmed elimination within a second and a half, and one is the last thing before the card at the end. */
  quick: boolean; ending: boolean;
  seconds: number;
  /** The mode is known: the clip came from the Metro feed or shows its reward line. */
  metro: boolean;
  /** Enemy boxes were seen on the frames that made it into the edit. */
  overlay: boolean;
};
type Phrase = { text: string; when?: (seen: Observed) => boolean;
  /** How much it says about this very edit; 1 when nothing is given, 0 for a phrase that fits any video. */
  worth?: (seen: Observed) => number; /** Its number within its kind. */ place: number };
/**
 * So many reels in a row never share a title, even when each is made in a browser that knows nothing of the others:
 * a phrase is only for every twelfth of them. That is why every kind has at least twelve.
 */
export const TURNS = 12;
const kind = (texts: readonly string[], when?: Phrase['when'], worth?: Phrase['worth'], from = 0): Phrase[] => texts.map((text, i) => ({ text, when, worth, place: from + i }));

const metro = (seen: Observed) => seen.metro, overlay = (seen: Observed) => seen.overlay, double = (seen: Observed) => seen.double, triple = (seen: Observed) => seen.triple;
const sure = (least: number) => (seen: Observed) => seen.exact && seen.eliminations >= least;
/** Many kills are worth naming; next to them two in a row are nothing special. */
const counted = (seen: Observed) => seen.eliminations >= 6 ? 4 : seen.eliminations >= 4 ? 3 : 2, pair = (seen: Observed) => seen.eliminations >= 6 ? 0 : 3, rare = () => 3, plain = () => 0;
const PHRASES: readonly Phrase[] = [
  ...kind([
    'Минус {число} за {секунды}', '{киллы} за {секунды}', 'За {секунды} минус {число}',
  ], sure(4), counted),
  ...kind([
    'Считай вместе со мной: {киллы}', 'Тут {киллы}, проверь сам', '{киллы}, и мне мало', 'Норма читера: {киллы}', 'С читом легко: {киллы}', '{киллы}, и я не вспотел', 'Чит дал мне {киллы}',
    '{киллы} с читом. Честно? Нет', '{киллы} на одном дыхании', '{киллы}, и все мои', 'Сколько у тебя? Тут {киллы}', 'Лобби минус {число}', 'Минус {число}, и это разминка',
    'Минус {число}, кто следующий?', 'Досчитай со мной до {число}', 'Мой счёт тут: {киллы}', '{киллы}, засекай время', 'Не моргай: тут {киллы}', 'Минус {число}, и тишина',
    'Было тихо, стало минус {число}', 'Заметишь все {киллы}?', '{киллы} в одном ролике', 'Угадай, кто сделал {киллы}', 'Минус {число}, никто не понял', 'Вот так делают {киллы}',
    '{киллы} для разогрева', 'Минус {число}, зовите следующих', '{киллы}, оцени по десятке', '{киллы}: много или мало?', 'А ты сделаешь {киллы}?', 'Минус {число}, иду дальше',
    'Дали чит, вышло {киллы}', 'Чит включён, минус {число}', '{киллы}, и это не предел', 'Минус {число}. Это много?', 'Лут потом, сначала {киллы}', 'Разбор полётов: {киллы}',
    'Итог ролика: {киллы}', 'Плюс {киллы} в копилку', '{киллы}, и пульс ровный', 'Минус {число}, можно выдыхать', 'Кто просил {киллы}? Держи', '{киллы} вместо доброго утра',
    'Сегодня в меню {киллы}', 'Тут минус {число}, пересчитай',
  ], sure(3), counted, 3),
  ...kind([
    'Парой пришли, парой легли', 'Двое в одном прицеле', 'Один лёг, второй следом', 'Двое подряд, засекай время', 'Двое сразу? С читом легко', 'Двое подряд, оба мои',
    'Один за другим, по очереди', 'Двое ушли друг за другом', 'Двое одним махом', 'Второй даже не успел понять', 'Дубль за пару секунд', 'Первый лёг, второй задумался',
    'Двое легли почти разом', 'Сразу двое, удобно же', 'Хлоп, хлоп, и двое лежат', 'Скидка: двое по цене одного', 'Минус один, минус второй', 'Беру сразу двоих',
    'Двое на прицеле, двое в лобби', 'Двое против чита, без шансов', 'Пара секунд, и двоих нет', 'Второго долго ждать не пришлось', 'Дуо не сложилось, бывает',
  ], double, pair),
  ...kind(['Раз, два, кто третий?'], seen => seen.double && !seen.triple, pair, 23),
  ...kind(['Два килла подряд, засекай'], seen => seen.double && seen.exact, pair, 24),
  ...kind([
    'Трое подряд, не моргай', 'Первый, второй, третий, кто дальше?', 'Трое легли и не поняли', 'Трое против одного чита', 'Трое, и без лишних слов', 'Раз, два, три, готово',
    'Трое сразу, кто ещё?', 'Сразу трое, красиво вышло', 'Трое легли один за другим', 'Троих как не бывало', 'Трое пришли в гости. Зря', 'Беру троих и дальше',
  ], triple, rare),
  ...kind([
    'Начинаю сразу с килла', 'Без разминки, сразу в бой', 'Моргнул, и уже минус один', 'Первый килл уже в начале', 'Секунда, и первый готов', 'Здравствуйте, минус один', 'С порога и в бой',
    'Видео началось, уже минус один', 'Вот вам килл для начала', 'Сразу к делу, без заставок', 'Открываю счёт с первой секунды', 'Первому не повезло сразу же',
  ], seen => seen.quick),
  ...kind([
    'Досмотри до последнего килла', 'Самое вкусное в конце', 'Последний килл самый наглый', 'Не листай, в конце килл', 'Дождись конца, там килл', 'Главное в самом конце',
    'Последний килл на десерт', 'Конец ролика не пропусти', 'Последнему не повезло больше всех', 'Последний килл самый красивый', 'Под конец самое интересное', 'Кто досмотрит, тот увидит',
  ], seen => seen.ending),
  ...kind([
    'Сначала нок, потом вопросы', 'Сначала роняю, потом здороваюсь', 'Упал? Сейчас подойду', 'Нок есть, дальше дело техники', 'На колени, разговор короткий', 'Роняю и иду дальше',
    'Ползти уже некуда, ребята', 'Ноги тут долго не держат', 'Кто-то прилёг отдохнуть', 'Кто упал, тот сам виноват', 'Полежи, я сейчас вернусь', 'Вставать уже нет смысла',
  ], seen => seen.knocks > 0),
  ...kind([
    'Стены тут ничего не решают', 'Спрятаться тут не получится', 'Вижу всех, кто спрятался', 'За углом тоже видно', 'Крысы, я вас вижу', 'Угадай, кто за стеной', 'С вх всё видно заранее',
    'Сквозь стены всё видно', 'Прятаться уже поздно, ребята', 'Играем в прятки, я вожу', 'POV: видишь их раньше всех', 'POV: стены больше не мешают', 'Он сидит тихо, я смотрю',
    'Он думает, я не вижу', 'Так видит метро читер', 'Я знаю, где ты сидишь', 'POV: ты включил вх', 'Стена есть, толку нет', 'Сидишь в углу? Я вижу', 'Где крыса? Вот же она',
    'Подсветка есть, вопросов нет', 'Вижу контур, дальше просто', 'Стена от меня не спасёт', 'Прячься лучше, я же вижу',
  ], overlay),
  ...kind([
    'Обычный вечер в метро', 'В метро сегодня неспокойно', 'Захожу в метро на минутку', 'Метро рояль на спокойном', 'POV: обычный заход в метро', 'Метро моё, вы в гостях',
    'Унижаю метро и не краснею', 'Лучше не заходи в метро', 'В метро сегодня я главный', 'POV: ты встретил читера', 'Метро рояль с читом', 'Так играют в метро читеры',
    'Хозяин метро снова дома',
  ], metro, plain),
  ...kind([
    'Как тут вообще выжить?', 'Они даже не поняли откуда', 'Кто тут ещё живой?', 'Кто следующий на выход?', 'Лут подождёт, сначала они', 'Тут долго не задерживаются', 'Им просто не повезло',
    'Честно? Нет. Весело? Да', 'Беги, пока я добрый', 'Увидел меня? Уже поздно', 'Простите, но мне мало', 'Они не были готовы', 'Ну и кто следующий?', 'Зря вы сюда пришли',
    'Мне даже не стыдно', 'Смотри, как надо играть', 'Кто хотел честной игры?',
  ]),
];
const KNOWN = new Map(PHRASES.map(p => [p.text, p]));
export const BUILT_IN_PHRASES: readonly string[] = PHRASES.map(p => p.text);
/** Lines of earlier lists: riddles about stations and doors, which nobody found funny. */
const RETIRED = ['Метро рояль без лишних слов', 'Кто последний в метро?', 'Следующая станция: лобби', 'Крысы, осторожно, двери закрываются', 'Конечная, всем выйти из метро', 'Метро закрыто, всем на выход', 'Проезд в метро сегодня платный', 'Без паники, это просто метро', 'Сколько их тут ещё?', 'Спокойный лут отменяется', 'Тишина тут долго не живёт', 'Кто бы тут выжил?', 'Следующий, не задерживай очередь', 'Лут сам себя не заберёт', 'Я только за лутом, честно', 'Иду за лутом, скоро вернусь', 'Захожу проверить, кто тут'];
/** Sizes of the lists that earlier versions stored in the browser. Untouched, they give way to the present one. */
const EARLIER = [22, 56, 78];
export const isBuiltIn = (phrases: readonly string[]): boolean => phrases.every(p => BUILT_IN_PHRASES.includes(p) || RETIRED.includes(p)) && [BUILT_IN_PHRASES.length, ...EARLIER].includes(phrases.length);
export const MAX_PHRASES = 240, MAX_PHRASE = 60;

export function plural(n: number, one: string, few: string, many: string): string {
  const tail = n % 100 > 10 && n % 100 < 20 ? 0 : n % 10;
  return tail === 1 ? one : tail > 1 && tail < 5 ? few : many;
}
const NUMBERS = /\{(?:число|киллы)\}/;
/** The title gives a number of kills, in figures or in words, so the viewers look for it on the picture. */
export const namesKills = (phrase: string): boolean => NUMBERS.test(phrase) || /(?:два|три|двойной|тройной) килл/i.test(phrase);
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
  const known = KNOWN.get(text);
  return known ? !known.when || known.when(seen) : !NUMBERS.test(text) || seen.exact && seen.eliminations >= 2;
}
/** No longer than fits. A mark like `{киллы}` stays whole or goes. */
export const shortPhrase = (text: string): string => text.length <= MAX_PHRASE ? text : text.slice(0, MAX_PHRASE).replace(/\{[^}]*$/, '').trim();
/** One phrase a line, as typed in the settings. Empty input returns the original list. */
export function parsePhrases(text: string): string[] {
  const seen = new Set<string>();
  const lines = text.split('\n').map(line => shortPhrase(line.replace(/\s+/g, ' ').trim())).filter(line => line && !seen.has(line.toLowerCase()) && seen.add(line.toLowerCase()));
  return lines.length ? lines.slice(0, MAX_PHRASES) : [...BUILT_IN_PHRASES];
}

/** Where a browser that has made nothing yet begins: far apart for any two edits. */
export const spread = (text: string): number => [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
/**
 * The phrase that fits and was not used for the longest time. `recent` lists used phrases, the newest last.
 * Among unused ones those that say most about this very edit go first, and `turn`, the number of the reel, decides between them.
 */
export function chooseTitle(phrases: readonly string[], seen: Observed, recent: readonly string[], turn = 0): { phrase: string; title: string } {
  const list = (phrases.length ? phrases : BUILT_IN_PHRASES).filter(text => phraseFits(text, seen));
  const usable = (list.length ? list : ['Как тут вообще выжить?']).map((phrase, i) => {
    const known = KNOWN.get(phrase);
    return { phrase, used: recent.lastIndexOf(phrase), worth: known?.worth?.(seen) ?? (known?.when ? 1 : 0), place: known?.place ?? i };
  });
  const rested = Math.min(...usable.map(p => p.used)), free = usable.filter(p => p.used === rested), most = Math.max(...free.map(p => p.worth)), best = free.filter(p => p.worth === most);
  const own = best.filter(p => p.place % TURNS === turn % TURNS), { phrase } = own.length ? own[Math.floor(turn / TURNS) % own.length] : best[turn % best.length];
  return { phrase, title: fill(phrase, seen) };
}
