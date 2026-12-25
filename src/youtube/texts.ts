import { proven, type Material, type YouTubeProject } from './contracts';
import { seedOf } from './montage';
import { dice, kills } from './phrases';
import { plural } from './numbers';
import { lengthOf } from './timeline';
import { burstOf, minutesOf, PEOPLE } from './titles';

export { filmTitle, type Shown } from './titles';

/** Everything that is typed next to the video on YouTube, and the subtitles file. */

const two = (n: number) => String(n).padStart(2, '0');
const stamp = (seconds: number) => { const ms = Math.max(0, Math.round(seconds * 1000)); return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`; };
const clock = (seconds: number) => `${two(Math.floor(seconds / 60))}:${two(Math.floor(seconds) % 60)}`;

/** Two rows of this many letters are read at a glance. */
const ROW = 42;
function rows(text: string): string[] {
  const words = text.trim().split(/\s+/), lines = [''];
  for (const word of words) { const last = lines[lines.length - 1]; if (last && last.length + 1 + word.length > ROW) lines.push(word); else lines[lines.length - 1] = last ? `${last} ${word}` : word; }
  return lines;
}
/** A long phrase in parts of two rows and about the same length, if it can be with whole sentences: a last word on its own would only flash. */
function parts(text: string): string[][] {
  const words = text.trim().split(/\s+/), whole = words.join(' ').length;
  for (let n = Math.ceil(rows(text).length / 2); ; n++) {
    const out: string[][] = [];
    for (let from = 0, k = 1, done = 0; from < words.length; k++) {
      let best = words.length, least = Infinity, length = done;
      if (k < n) for (let to = from + 1; to < words.length; to++) { length += words[to - 1].length + 1; const off = Math.abs(length - whole * k / n) - (/[.!?…]$/.test(words[to - 1]) ? ROW / 3 : 0); if (off < least) { least = off; best = to; } }
      const part = words.slice(from, best).join(' ');
      out.push(rows(part)); done += part.length + 1; from = best;
    }
    if (n >= words.length || out.every(p => p.length < 3)) return out;
  }
}
/** The narrator's words with their times. A long phrase is shown in parts, each as long as its share of the letters. */
export function srt(project: Pick<YouTubeProject, 'narration'>): string {
  const cues = project.narration.flatMap(({ at, seconds, shown }) => {
    const all = parts(shown), letters = all.map(p => p.join('').length), whole = letters.reduce((a, b) => a + b, 0) || 1;
    let from = at;
    return all.filter(p => p[0]).map((part, i) => { const to = from + seconds * letters[i] / whole, cue = { from, to, text: part.join('\n') }; from = to; return cue; });
  });
  return cues.map(({ from, to, text }, i) => `${i + 1}\n${stamp(from)} --> ${stamp(to)}\n${text}\n`).join('\n');
}

/** YouTube takes chapters only from 00:00 on, at least three and each of ten seconds or more. */
export function chapterList(project: Pick<YouTubeProject, 'chapters' | 'shots' | 'fps'>): string {
  const total = lengthOf(project), kept: { at: number; title: string }[] = [];
  for (const { at, title } of project.chapters) { const start = Math.floor(at), last = kept[kept.length - 1]; if (!last ? true : start - last.at >= 10 && total - start >= 10) kept.push({ at: last ? start : 0, title }); }
  return kept.length < 3 ? '' : kept.map(c => `${clock(c.at)} ${c.title}`).join('\n');
}

const joined = (tags: readonly string[]) => tags.join(', ');
/** YouTube takes 500 letters, and a tag of several words has quotes there. */
const room = (tags: readonly string[]) => tags.reduce((n, t) => n + t.length + (t.includes(' ') ? 3 : 1), 0);
/** What people type into the search, the most important first. */
const WORDS = 'метро рояль, метро рояль с читами, метро рояль читы, metro royale, читы метро рояль, метро рояль играю с читами, читер в метро рояль, metro royale с читом, пабг метро рояль с читами, метро рояль читеры, читы на метро рояль, пабг мобайл, pubg mobile, читы пабг мобайл, читы на пабг мобайл, читы пабг мобайл айфон, metro royale cheat, pubg mobile metro royale cheat, pubg metro royale, пабг метро, вх пабг, metro royale читы'.split(', ');
/** `used`: the recordings that are seen. Only one whole match is called so. */
export function tagsOf(project: Pick<YouTubeProject, 'cards'>, used: readonly Material[]): string {
  const own = project.cards.length ? 'метро рояль катки подряд' : proven(used).whole ? 'целая катка метро рояль' : '', tags: string[] = [];
  for (const tag of [...WORDS.slice(0, 6), ...own ? [own] : [], ...WORDS.slice(6)]) if (room([...tags, tag]) <= 500) tags.push(tag);
  return joined(tags);
}
/** Everything that is typed on YouTube, as one file beside the video. */
export const textFile = ({ title, description, tags, comment }: { title: string; description: string; tags?: string; comment?: string }): string => `НАЗВАНИЕ\n${title}\n\nОПИСАНИЕ\n${description}\n${tags ? `\nТЕГИ\n${tags}\n` : ''}${comment ? `\nПЕРВЫЙ КОММЕНТАРИЙ (закрепи его)\n${comment}\n` : ''}`.replace(/\n/g, '\r\n');

/* Wordings take turns: every list has another length, so the same ones do not meet again for a long time. */
const nth = <T,>(list: readonly T[], turn: number): T => list[turn % list.length];
/** The first line below a video, with the link behind it. */
const INVITES = ['Читы для Метро тут:', 'Хочешь играть так же? Читы здесь:', 'Где взять чит? В моём Telegram:', 'Надоело умирать в Метро? Заходи:', 'Мои читы, цены и отзывы:', 'Сначала чит, потом Метро:', 'Хватит терпеть, включай чит:', 'Все читы лежат в моём Telegram:', 'Хочешь быть читером, а не жертвой? Сюда:'];
const LEADS: readonly ((what: string) => string)[] = [
  what => `Всем привет! Сегодня унижаю с читами в Метро Рояль: ${what}.`, what => `Метро Рояль с читами и без капли стыда: ${what}.`, what => `Захожу с читами в Метро Рояль, выхожу довольный: ${what}.`, what => `Самая наглая игра с читами в Метро Рояль: ${what}.`,
  what => `Включил читы, зашёл в Метро Рояль и понеслось: ${what}.`, what => `Метро Рояль, чит включён, совесть выключена: ${what}.`, what => `Показываю, как играть в Метро Рояль с читами: ${what}.`,
];
/** Only what the cheat really does. */
const CHEAT = [
  'Что умеет чит:\n• показывает игроков сквозь стены\n• помогает целиться, силу выбираешь сам\n• ставит скины\n• всё включается в удобном меню\nРаботает на Android без root и на iPhone через TestFlight.',
  'С читом ты видишь врага раньше, чем он тебя. Прицел помогает, насколько сам настроишь. Ещё есть скины и удобное меню.\nСтавится на Android без root и на iPhone через TestFlight.',
  'Почему с читами легче:\n1. Видно, кто сидит за стеной.\n2. Прицел помогает попадать.\n3. Скины и меню уже внутри.\nЕсть для Android без root и для iPhone через TestFlight.',
  'Крыса в углу? С читом её видно сквозь стену. Прицел настраиваешь под себя, скины и меню тоже есть.\nИграть можно на Android без root и на iPhone через TestFlight.',
];
/** Questions that are easy to answer: every answer lifts the video. */
const QUESTIONS = ['Какой у тебя рекорд киллов за катку? Только честно.', 'Кто бесит больше: крысы или читеры?', 'Включишь чит хотя бы на одну катку? Да или нет?', 'Играешь на Android или на iPhone?', 'Какая пушка в Метро самая сильная?', 'Честная игра или победа? Выбери одно.', 'На какой карте Метро тебя убивают чаще всего?', 'Что сделаешь, если встретишь меня в катке?', 'Сколько уже играешь в Метро: месяц, год, дольше?', 'Оцени мою наглость от 1 до 10.', 'С читами пойдёшь один или с друзьями?'];
const questionsFor = (many: boolean, sight: boolean) => [...many ? ['В какой катке я самый наглый?'] : [], ...sight ? ['Где от меня можно спрятаться? Есть идеи?'] : [], ...QUESTIONS];
const COMMENTS = ['Сразу отвечаю, где взять читы:', 'Кому чит, тому сюда:', 'Хочешь так же? Всё тут:', 'Цены, отзывы и обзоры читов:', 'Ссылка на читы, чтобы не искать:', 'Устал умирать в Метро? Тебе сюда:', 'Читы для Android и iPhone:', 'Досмотрел? Теперь твоя очередь:'];

const links = (material: readonly Material[]) => [...new Set(material.flatMap(m => m.clip?.url ?? []))];
const channel = (outro: YouTubeProject['outro']) => outro && /^@\w{4,}$/.test(outro.name) ? `https://t.me/${outro.name.slice(1)}` : '';
const invitation = ({ outro }: Pick<YouTubeProject, 'outro'>) => outro ? [outro.heading, outro.note, channel(outro) ? `Telegram: ${channel(outro)}` : outro.name].filter(Boolean).join('\n') : '';
/** YouTube refuses these two signs and everything beyond `most` letters. */
const typed = (text: string, most: number) => text.replace(/[<>]/g, '').slice(0, most).trim();
const shownIn = (project: YouTubeProject, material: readonly Material[]) => material.filter(m => project.shots.some(s => s.sourceId === m.id));

/** The text below whole recordings: as brazen as the film, with the times of its matches or fights. Two lines are seen without a click: the link and what is shown. `turn`: how many films were made before. */
export function description(project: YouTubeProject, material: readonly Material[], credit?: string, turn = seedOf(project.title)): string {
  const used = shownIn(project, material), total = project.shots.reduce((n, s) => n + (s.kills?.length ?? 0), 0), sources = links(used), many = used.length > 1, minutes = minutesOf(lengthOf(project)), link = channel(project.outro), { whole, sight } = proven(used);
  const what = many ? `${used.length} ${plural(used.length, 'катка', 'катки', 'каток')}${total ? `, ${kills(total)[1]}` : ''}${minutes ? ` за ${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')}` : ''}` : `${whole ? 'целая катка' : 'катка'} по порядку${total ? `, ${kills(total)[1]}` : ''}`;
  const chapters = chapterList(project) || (many || !total ? '' : project.chapters.map(c => `${clock(c.at)} ${c.title}`).join('\n'));
  return typed([
    `${link ? `${nth(INVITES, turn)} ${link}\n` : ''}${nth(LEADS, turn)(what)}`,
    `${nth(CHEAT, turn)}${link ? '\nЦены, отзывы, видеообзоры и инструкции лежат в Telegram.' : ''}`,
    invitation(project),
    chapters && `${many ? 'Катки' : 'Киллы'} по времени:\n${chapters}`,
    `${nth(questionsFor(many, sight), turn)} Пиши в комментариях.`,
    sources.length ? `Исходные записи:\n${sources.join('\n')}` : '',
    credit ? `Музыка: ${credit}` : '',
    project.narration.length ? 'Голос за кадром синтезирован на компьютере.' : '',
    '#МетроРояль #читы #PUBGMobile #MetroRoyale #ПабгМобайл',
  ].filter(Boolean).join('\n\n'), 5000);
}
/** The owner's own first comment, to be pinned: the link again and another question than below the video. */
export function firstComment(project: YouTubeProject, material: readonly Material[], turn = seedOf(project.title)): string {
  const used = shownIn(project, material), link = channel(project.outro);
  return typed(`${link ? `${nth(COMMENTS, turn)} ${link}\n\n` : ''}${nth(questionsFor(used.length > 1, proven(used).sight), turn + 5)} Пиши ниже 👇`, 1000);
}

/* ---- names of chapters ---- */

const inSeconds = (n: number) => `за ${n} ${plural(n, 'секунду', 'секунды', 'секунд')}`;
/** Names for the matches of a film. `clocks`: the eliminations of every one by its own clock. No name comes twice. */
export function matchNames(clocks: readonly (readonly number[])[], seed: number): string[] {
  const next = dice(seed ^ 0x51ab3), counts = clocks.map(c => c.length), top = Math.max(...counts), given = new Set<string>(), wording = (name: string) => /за \d+ сек/.test(name) ? name : name.replace(/\d+(?: килл[а-я]*)?/g, '#');
  return clocks.map((times, i) => {
    const n = times.length, k = kills(n)[1], burst = burstOf([times]), first = i === 0, last = i === clocks.length - 1;
    const best = n === top && n >= 5 && counts.filter(c => c === top).length === 1, they = burst && PEOPLE[burst.kills][0], quick = burst ? inSeconds(burst.seconds) : '';
    const special = best ? [`Лучшая катка: ${k}`, `Самая жирная катка: ${k}`, `Вот тут пик: ${k}`, `Главный разнос: ${k}`] : first && n ? [`Погнали: ${k} с читами`, `Захожу с читами: ${k}`, `Для начала ${k}`] : last && n > 1 ? [`Напоследок ${k}`, `Финал: ${k}`, `И на прощание ${k}`]
      : burst && they ? n > burst.kills ? [`${k}, ${they} ${quick}`, `${they[0].toUpperCase()}${they.slice(1)} ${quick} и ещё ${n - burst.kills}`] : [n === 3 ? `Тройной ${quick}` : `${they[0].toUpperCase()}${they.slice(1)} ${quick}`] : [];
    const plain = n >= 5 ? [`${k} с читами`, `${k}, и мне мало`, `${k} без жалости`, `Ещё ${k}, легко`, `${k}, даже не вспотел`, `Тут я разошёлся: ${k}`, `Минус ${n} и дальше`, `Разнос на ${k}`, `${k}: им не повезло`]
      : n > 1 ? [`${k} между делом`, `${k}, коротко и ясно`, `${k} по пути`, `Быстро: ${k}`, `Ещё ${k} в копилку`, `Заглянул на ${k}`, `${k}, и побежал дальше`, `Скромно: ${k}`, `Мелочь, но приятно: ${k}`] : n ? ['Один килл, зато какой', 'Хватило одного килла', 'Зашёл за одним киллом'] : ['Захожу с читами', 'Ищу, кого обидеть', 'Тихо, но ненадолго'];
    const turned = (list: string[]) => { const from = Math.floor(next() * list.length); return list.map((_, j) => list[(from + j) % list.length]); };
    const name = [...turned(special), ...turned(plain)].find(t => !given.has(wording(t))) ?? `Катка ${i + 1}: ${n ? k : 'с читами'}`;
    given.add(wording(name)); return name;
  });
}
const NUMBERS = ['Первый', 'Второй', 'Третий', 'Четвёртый', 'Пятый', 'Шестой', 'Седьмой', 'Восьмой', 'Девятый', 'Десятый'];
/** Eliminations closer than this belong to one fight. */
const FIGHT = 12;
/** The fights of one match: the time of the first elimination, and a name with the score after it. */
export function fightNames(times: readonly number[]): { at: number; title: string }[] {
  const fights: number[][] = []; for (const t of times) { const last = fights[fights.length - 1]; if (last && t - last[last.length - 1] <= FIGHT) last.push(t); else fights.push([t]); }
  let score = 0;
  return fights.map((fight, i) => {
    const n = fight.length, seconds = Math.max(2, Math.ceil(fight[n - 1] - fight[0])), before = score; score += n;
    const what = n === 1 ? i && i === fights.length - 1 ? 'Последний килл' : `${NUMBERS[before] ?? `${score}-й`} килл` : `${n === 2 ? 'Двойной' : n === 3 ? 'Тройной' : kills(n)[1]} ${inSeconds(seconds)}`;
    return { at: fight[0], title: score > 1 && (n > 1 || i === fights.length - 1) && score > n ? `${what}, всего ${score}` : what };
  });
}
