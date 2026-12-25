import type { PosterName } from './cover-poster';
import { dice, kills } from './phrases';
import { plural } from './numbers';

/** The titles of films. The first 45 letters are all that a phone shows, so the story stands there and the words for the search behind the line. */

/** Eliminations close together: how many, and in how many seconds by the clock of the recording. */
export type Burst = { kills: number; seconds: number };
export type Shown = { kills: number; seconds: number; recordings: number; /** What is known about the recordings (`proven`). Left out: nothing is said of it. */ whole?: boolean; sight?: boolean;
  /** The most eliminations in one of several recordings. */ best?: number; burst?: Burst; /** The player had no team. */ solo?: boolean };

/** Three to seven in a row, at most three seconds for each: the row that sounds best. `clocks`: the eliminations of every recording by its own clock, so different matches never make a row. */
export function burstOf(clocks: readonly (readonly number[])[]): Burst | undefined {
  return [3, 4, 5, 6, 7].map(n => ({ kills: n, seconds: Math.max(2, Math.ceil(Math.min(...clocks.flatMap(times => times.slice(n - 1).map((t, i) => t - times[i]))))) }))
    .filter(b => b.seconds <= b.kills * 3).sort((a, b) => b.kills / Math.sqrt(b.seconds) - a.kills / Math.sqrt(a.seconds))[0];
}
/** Трое, троих. */
export const PEOPLE: Record<number, readonly [string, string]> = { 3: ['трое', 'троих'], 4: ['четверо', 'четверых'], 5: ['пятеро', 'пятерых'], 6: ['шестеро', 'шестерых'], 7: ['семеро', 'семерых'] };
const COUNT = ['', '', 'ДВЕ', 'ТРИ', 'ЧЕТЫРЕ', 'ПЯТЬ', 'ШЕСТЬ', 'СЕМЬ', 'ВОСЕМЬ', 'ДЕВЯТЬ', 'ДЕСЯТЬ', 'ОДИННАДЦАТЬ', 'ДВЕНАДЦАТЬ', 'ТРИНАДЦАТЬ', 'ЧЕТЫРНАДЦАТЬ', 'ПЯТНАДЦАТЬ', 'ШЕСТНАДЦАТЬ'];
export const minutesOf = (seconds: number): number => Math.round(seconds / 60);

const lines = (text: string) => text.trim().split('\n').map(line => line.trim());
/** Boasting that is true of any film with a cheat. */
const BOLD = lines(`
  Самый НАГЛЫЙ читер в Метро. Это я
  Встретил читера в Метро? Это БЫЛ Я
  Да, я читер. И мне НЕ СТЫДНО
  День читера в Метро: БЕЗ ЖАЛОСТИ
  Включил читы, зашёл в Метро. Им КОНЕЦ
  Честные игроки, ПРОСТИТЕ. У меня чит
  Что будет, если дать чит САМОМУ наглому?
  Вот почему в Метро так БОЯТСЯ читеров
  С читами в Метро я ХИЩНИК, они добыча
  Думаешь, я профи? Нет, это ЧИТ
  Чит включён, совесть ВЫКЛЮЧЕНА
  Теперь правила в Метро ПИШУ Я
  Почему я больше НЕ ИГРАЮ без читов
  Один раз включишь чит и НЕ ВЫКЛЮЧИШЬ
  Ты учился играть ГОДАМИ. Я включил чит
  Скилл или чит? Сейчас всё РЕШИМ
  Захожу в Метро, как К СЕБЕ ДОМОЙ
  Не заходи в Метро, пока Я ЗДЕСЬ
  Им нужен скилл. Мне хватает ЧИТА
  Пришёл. Включил чит. УНИЗИЛ
  Прости, бро, но у меня ЧИТЫ
  Сегодня я в Метро ПЛОХОЙ парень
  Это честно? НЕТ. Это весело? Очень
  Унижаю с читами и даже НЕ ПОТЕЮ
  На моём месте мне было бы СТЫДНО. Но нет
  Смотри, что творит ЧИТ в наглых руках
  Я теперь ГЛАВНЫЙ на этой карте
  Исповедь читера: мне всё НРАВИТСЯ
  Заметил меня? Уже ПОЗДНО. Я с читами
  Весь твой отряд против моего ЧИТА
  Беги, пока я ДОБРЫЙ. У меня читы
  Включаю чит, и начинается ШОУ
  Как играть в Метро и НИКОГО не бояться
  Зачем мне удача? У меня ЧИТЫ
  Они играют в Метро, а я играю С НИМИ
  Я включил чит, и Метро стало МОИМ
  Лобби НЕ ГОТОВО к моим читам
  Бегали спокойно, пока не встретили МЕНЯ
  Метро на лёгком уровне: включаю ЧИТ
  Они просили честную игру. Я ОТКАЗАЛ
  Бог Метро существует. И он С ЧИТАМИ
  Худший день для честных игроков: Я В ИГРЕ`), BOLD_TOO = ['Играю с читами и НЕ СКРЫВАЮ этого', 'Попался мне в катке? СРАЗУ выходи'];
/** Only when the cheat is seen in the picture. */
const SIGHT = lines(`
  Спрятался? Я СМОТРЮ прямо на тебя
  Сидишь за углом? Я тебя УЖЕ ВИЖУ
  Рентген в Метро: вижу ВСЕХ сквозь стены
  Стена между нами? Мне ВСЁ РАВНО
  Крысы, выходите. Я вас ВИЖУ
  Почему крысы в Метро меня НЕНАВИДЯТ
  Лучшее укрытие в Метро? Его НЕТ
  Он сидел тихо, но я ВСЁ ВИДЕЛ
  Угадай, кто за стеной. А я УЖЕ ЗНАЮ
  Вот что видит ЧИТЕР, когда ты прячешься
  Метро глазами читера: стен НЕТ
  Засада на меня? Я вижу её ЗАРАНЕЕ
  Прятки с читером: у них НЕТ ШАНСОВ
  Они НЕ ЗНАЛИ, что я вижу сквозь стены
  Тихо сидишь? Я тебя всё равно ВИЖУ
  Они думали, что спрятались. А у меня ЧИТЫ`);

/** What a title is about. */
export type Theme = 'bold' | 'sight' | 'kills' | 'burst' | 'minutes' | 'matches' | 'whole' | 'solo';
/** `more`: stories that need still another fact, and those that sound like one of another theme. Two videos in a row could be too much alike with them, so by the number of the video they come last. */
type Group = { about: Theme; list: readonly string[]; more: readonly string[] };
/** Stories by what they are about. A number is only there when it was counted in this film, and a story without its fact is not told. */
function groupsOf({ kills: n, seconds, recordings, whole, sight, best = 0, burst, solo }: Shown): Group[] {
  const minutes = minutesOf(seconds), k = kills(n)[1], K = k.toUpperCase(), long = `${minutes} ${plural(minutes, 'минута', 'минуты', 'минут')}`, within = `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')}`, every = n ? Math.ceil(seconds / n) : 0;
  const many = recordings > 1, matches = `${recordings} ${plural(recordings, 'катка', 'катки', 'каток')}`, B = kills(best)[1].toUpperCase(), all: Group[] = [], add = (about: Theme, list: readonly string[], more: readonly string[] = []) => void all.push({ about, list, more });
  add('bold', BOLD, BOLD_TOO);
  if (sight) add('sight', SIGHT);
  if (n >= 5) add('kills', [
    `${k}, и я только РАЗОГРЕЛСЯ`, `Включил чит и собрал ${K}`, `${k} и НИ ОДНОГО извинения`, `Как я сделал ${K} и не вспотел`,
    `Они бегут, а я считаю: ${K}`, `${k}: мой чит против ВСЕГО Метро`, `Никого не хотел обижать. Вышло ${K}`, `Досчитай до ${n} и НЕ МОРГАЙ`, `${k} за одно видео. Читер В УДАРЕ`,
    `Думал, будет скучно. Сделал ${K}`, `Норма читера на сегодня: ${K}`, `Хотел поиграть спокойно. Вышло ${K}`, `Чит на максимум: ${K}`, `Сижу, болтаю и забираю ${K}`, `Для меня ${K} это РАЗМИНКА`, 'Сколько киллов даёт ЧИТ? Считай сам',
    ...minutes >= 3 ? [`${k} за ${within}. Вот что делает ЧИТ`, `За ${within} я сделал ${K} с читами`, `${k} за ${within}: чит НЕ УСТАЁТ`, `Дай мне чит и ${within}. Будет ${K}`] : [],
  ], [
    `${k} с читами. Честно? НЕТ`, `Минус ${n}. И мне ни капли НЕ СТЫДНО`, `Обещал не наглеть. И вот ${K}`, `${n} ${plural(n, 'причина', 'причины', 'причин')} НЕ ЗАХОДИТЬ ко мне в катку`, ...minutes >= 3 ? [`${long}, ${k}, НОЛЬ стыда`] : [],
    ...minutes >= 3 && every <= 30 ? [`Килл каждые ${every} ${plural(every, 'СЕКУНДУ', 'СЕКУНДЫ', 'СЕКУНД')} в среднем. Это чит`] : [],
  ]);
  const people = burst && PEOPLE[burst.kills];
  if (burst && people) {
    const [they, them] = people, s = burst.seconds, S = plural(s, 'СЕКУНДУ', 'СЕКУНДЫ', 'СЕКУНД'), They = they[0].toUpperCase() + they.slice(1), Them = them[0].toUpperCase() + them.slice(1), just = `${s} ${plural(s, 'секунда', 'секунды', 'секунд')}`;
    add('burst', [
      `Моргнул, и минус ${burst.kills}. Мой чит НЕ ЖДЁТ`, `${just}, и ${them} НЕТ`, `${They} против чита: хватило ${s} ${plural(s, 'СЕКУНДЫ', 'СЕКУНД', 'СЕКУНД')}`, `Вынес ${them} за ${s} ${S} и пошёл дальше`,
      `${Them} за ${s} ${plural(s, 'секунду', 'секунды', 'секунд')}? С читами ЛЕГКО`, `Засекай: ${they} легли за ${s} ${S}`, `Было ${they}. Прошло ${just}. НИКОГО`,
    ], [`${kills(burst.kills)[1]} за ${s} ${S}. Они не поняли`]);
  }
  if (minutes >= 5) add('minutes', [
    `${long} играю с читами В ОТКРЫТУЮ`, `${long}, после которых ты ЗАХОЧЕШЬ чит`, `Дай мне чит на ${within}, и будет ШОУ`, `${long} БЕЗ ПОЩАДЫ: играю с читами`, `Выжить со мной ${within}? УДАЧИ`,
    `${long} в Метро, и каждая МОЯ`, `Посмотри ${within} и попробуй НЕ ЗАХОТЕТЬ чит`,
  ], [`${long} из жизни НАГЛОГО читера`, `${long}, за которые мне НЕ СТЫДНО`]);
  if (recordings > 2) add('matches', [
    `${matches} с читами. В какой я НАГЛЕЕ?`, `${matches}, один чит и НОЛЬ жалости`, 'Ещё одна катка, и я спать. Я СОВРАЛ', 'Катка за каткой: читера НЕ ОСТАНОВИТЬ',
    'Меняю катки, но не меняю ЧИТ', `${matches} в одном видео: унижаю ВЕЗДЕ`, 'Одной катки с читами мне МАЛО',
  ], [`${matches}, и в каждой Я ГЛАВНЫЙ`, ...COUNT[recordings] ? [`Зашёл на одну катку. Сыграл ${COUNT[recordings]}`] : [], ...best >= 8 && best < n ? [`${B} в одной катке. И это НЕ ВСЁ`, `Сделал ${B} и пошёл в следующую катку`, `Лучшая катка: ${B}. Угадай, какая`] : []]);
  if (whole && !many) add('whole', ['Целая катка с читами: от начала до КОНЦА', 'Показываю ВСЮ катку с читами', 'Вся катка читера. Смотри, КАК НАДО', 'Прожил целую катку С ЧИТАМИ и доволен', 'Что творит чит за ОДНУ катку', 'Одна катка с читами, и ты ВСЁ поймёшь'], n >= 5 ? [`${k} за одну катку. У меня ЧИТЫ`, `За одну катку ${K}. И мне МАЛО`] : []);
  if (solo) add('solo', ['Один против ВСЕХ. Но у меня чит', 'Соло против сквадов: чит РЕШАЕТ', 'Их отряд, а я один. Им НЕ ПОВЕЗЛО', 'Сквад против ОДНОГО читера', 'Соло против сквадов С ЧИТАМИ: кто кого?', 'Зачем мне отряд? У меня ЧИТ']);
  return all;
}
export const stories = (shown: Shown): string[][] => groupsOf(shown).map(({ list, more }) => [...list, ...more]);

/** The first covers take turns from video to video, and this is what each of them says. The title of that video is about something else. */
const COVERS: readonly { name: PosterName; says: readonly Theme[] }[] = [{ name: 'number', says: ['kills'] }, { name: 'board', says: ['kills', 'burst'] }, { name: 'split', says: ['sight'] }, { name: 'crowd', says: ['bold'] }, { name: 'aim', says: ['sight'] }];
/** Enemies behind a wall are only drawn where the cheat shows them. */
export const coversFor = (sight?: boolean) => COVERS.filter(c => sight || c.name !== 'split' && c.name !== 'aim');
/** What the titles of the even and of the odd videos are about, one after another. */
const PLAN: readonly (readonly Theme[])[] = [['sight', 'kills', 'burst', 'sight', 'kills', 'minutes', 'kills', 'burst', 'sight', 'minutes'], ['bold', 'matches', 'bold', 'matches', 'bold']];
/** The same two sides, in the order in which one stands in for what a film lacks. */
const SIDES: readonly (readonly Theme[])[] = [['minutes', 'burst', 'kills', 'sight'], ['matches', 'whole', 'solo', 'bold']];
const from = <T,>(list: readonly T[], first: number): T[] => list.map((_, i) => list[(first + i) % list.length]);
/**
 * The stories for the video with this number, the best first. Nobody has to know the titles before it: the even and the odd videos have themes of
 * their own, so two in a row are never about the same, and a theme starts with its next story every time. What the cover of this number says comes last.
 */
function byNumber(groups: readonly Group[], turn: number, sight?: boolean): Group[] {
  const side = turn % 2, step = Math.floor(turn / 2), covers = coversFor(sight), { says } = covers[turn % covers.length], wish = [PLAN[side][step % PLAN[side].length], ...SIDES[side], ...[...SIDES[1 - side]].reverse()];
  const place = (g: Group) => wish.indexOf(g.about) + (says.includes(g.about) ? wish.length : 0);
  return groups.map(g => ({ ...g, list: from(g.list, step + (SIDES[side].includes(g.about) ? 0 : g.list.length >> 1)) })).sort((a, b) => place(a) - place(b));
}

/** Behind the line stand the words people search for, and none that the story has said. */
const tailsOf = (story: string): string[] => {
  const cheat = /чит/i.test(story.replace(/считай|досчитай|считаю/gi, '')), metro = /метро/i.test(story);
  return cheat ? metro ? ['PUBG Metro Royale', 'Metro Royale PUBG Mobile', 'Metro Royale'] : ['Метро Рояль', 'Метро Рояль PUBG Mobile', 'Метро Рояль ПАБГ Мобайл'] : metro ? ['Metro Royale с читами', 'Metro Royale читы', 'PUBG Metro Royale с читами'] : ['Метро Рояль с читами', 'Читы Метро Рояль', 'Метро Рояль читы', 'PUBG Метро Рояль с читами'];
};
/** The story without its numbers and without what stands behind the line. */
const storyOf = (title: string) => title.split(' | ')[0].replace(/\d+(?: [а-яё]+)?/gi, '#').replace(/(?:тр|четвер|пятер|шестер|семер)(?:ое|оих|о|ых)(?![а-яё])/gi, '#').replace(/сыграл [а-яё]+/i, 'сыграл #').toLowerCase();
/** Every story there is, and what it is about. */
const ABOUT = new Map([{ recordings: 8 }, { recordings: 1, whole: true }].flatMap(r => groupsOf({ kills: 40, seconds: 660, sight: true, best: 10, burst: { kills: 3, seconds: 2 }, solo: true, ...r })).flatMap(({ about, list, more }) => [...list, ...more].map(s => [storyOf(s), about] as const)));
/** What this title is about. Undefined when the person wrote it. */
export const aboutOf = (title: string): Theme | undefined => ABOUT.get(storyOf(title));
const startOf = (title: string) => /[а-яёa-z]+|\d/i.exec(title)?.[0].toLowerCase() ?? '';
/** So many titles in a row begin differently. */
const APART = 4;

/** The title of a film: at most 80 letters, never one of `before`, and an old story only when all others were told. Two films in a row have different kinds of stories. `turn`: the number of the video, without it the dice choose. */
export function filmTitle(shown: Shown, seed = 1, before: readonly string[] = [], turn?: number): string {
  const next = dice(seed ^ 0x2f6e2b1), mixed = <T,>(list: readonly T[]): T[] => list.map(v => ({ v, order: next() })).sort((a, b) => a.order - b.order).map(o => o.v);
  const taken = new Set(before), told = new Map(before.map((t, i) => [storyOf(t), i])), latest = before.slice(-APART).map(startOf), last = before.length ? storyOf(before[before.length - 1]) : '';
  const number = turn === undefined ? undefined : Math.max(0, Math.floor(turn)), groups = groupsOf(shown), ranked = number === undefined ? mixed(groups).map(g => mixed([...g.list, ...g.more])) : byNumber(groups, number, shown.sight).map(g => [...g.list, ...g.more]);
  const all = ranked.flatMap(group => { const same = group.some(s => storyOf(s) === last); return group.flatMap(story => (number === undefined ? mixed(tailsOf(story)) : from(tailsOf(story), number)).map(tail => ({ story, same, title: `${story} | ${tail}` }))); }).filter(t => t.title.length <= 80);
  const open = all.filter(t => !taken.has(t.title)), fresh = open.filter(t => !told.has(storyOf(t.story))), apart = fresh.filter(t => !latest.includes(startOf(t.story)));
  const found = apart.find(t => !t.same) ?? apart[0] ?? fresh.find(t => startOf(t.story) !== latest[latest.length - 1]);
  if (found) return found.title;
  // Every story was told: the one of the longest ago comes back with other words behind it.
  const old = open.filter(t => !latest.includes(startOf(t.story))).sort((a, b) => (told.get(storyOf(a.story)) ?? -1) - (told.get(storyOf(b.story)) ?? -1))[0];
  return old?.title ?? `${all[0].story} | Метро Рояль, часть ${before.length + 1}`;
}
