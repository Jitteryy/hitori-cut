import type { Material, YouTubeProject } from './contracts';
import { dice, kills } from './phrases';
import { plural } from './numbers';
import { lengthOf } from './timeline';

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

type Counted = { eliminations: number; knocks: number; recordings: number; sight: boolean };
/** At most 60 letters, a real number first. The number is what the counter on the picture ends with. */
export function titleFor({ eliminations, knocks, recordings, sight }: Counted, seed = 1): string {
  const what = eliminations ? kills(eliminations)[1] : `${knocks} ${plural(knocks, 'нокаут', 'нокаута', 'нокаутов')}`;
  const endings = [
    'в Метро Рояль. Лучший бой в конце', 'в Метро Рояль без остановок | Metro Royale', 'за одно видео | Метро Рояль, Metro Royale',
    ...recordings > 1 ? [`из ${recordings} записей | Метро Рояль, Metro Royale`, `в Метро Рояль: ${recordings} записи подряд`.replace(/([5-8]) записи/, '$1 записей')] : ['в Метро Рояль, бой за боем | Metro Royale'],
    ...sight ? ['с подсветкой врагов | Метро Рояль', 'в Метро Рояль, где врагов видно заранее'] : [],
  ].filter(e => what.length + 1 + e.length <= 60);
  return `${what} ${endings[Math.floor(dice(seed ^ 0x2f6e2b1)() * endings.length)]}`;
}

export type Shown = { kills: number; seconds: number; recordings: number };
/** One story per title, told by the same cheeky man. Numbers are counted in the film itself; nothing is promised and nothing is made up. */
function stories({ kills: n, seconds, recordings }: Shown): string[] {
  const minutes = Math.floor(seconds / 60), counted = kills(n)[1], many = recordings > 1, long = `${minutes} ${plural(minutes, 'минута', 'минуты', 'минут')}`;
  return [
    'Включил читы и зашёл в Метро. Им стало ПЛОХО', 'Они думали, что спрятались. А у меня ЧИТЫ', 'Враги за стеной? Я вижу ВСЕХ', 'Спрятаться от меня НЕЛЬЗЯ: вижу сквозь стены', 'Зашёл в Метро с читами и никого НЕ ПОЖАЛЕЛ',
    'Честная игра закончилась. Я включил ЧИТЫ', 'Вот что делает ЧИТ в Метро Рояль', 'Метро глазами читера: видно ВСЁ', 'Они НЕ ЗНАЛИ, что я вижу их сквозь стены', 'Я включил чит, и Метро стало МОИМ', 'Хожу в Метро с читами, как в МАГАЗИН',
    'Угол их НЕ СПАС: я играю с читами', 'Чит включён, совесть ВЫКЛЮЧЕНА', 'Сегодня в Метро одно правило: ПРАВ Я', 'УНИЖАЮ с читами и даже не краснею', 'Лобби НЕ ГОТОВО к моим читам', 'Они бежали за лутом, а прибежали КО МНЕ',
    'Сразу говорю честно: играю С ЧИТАМИ', 'Смотри, как играет КОРОЛЬ Метро', 'Зачем мне план? У меня ЧИТЫ', 'Стены больше НЕ ПОМОГАЮТ', 'Я знал, где они сидят. Они не знали, что я ЗНАЮ', 'Включаю чит, и начинается ШОУ', 'Бегали честно, пока не встретили МЕНЯ',
    'Я тут БОГ, и мне не стыдно', 'Тихо сидишь? Я тебя всё равно ВИЖУ', 'Моя тактика простая: ВИЖУ и забираю', 'Не прячься, я УЖЕ ТЕБЯ ВИЖУ', 'Играю с читами и болтаю. Им НЕ ДО СМЕХА', 'Ты бы вышел из этой катки. Там Я',
    ...n >= 5 ? [`Зашёл с читами и забрал ${counted.toUpperCase()}`, `${counted.toUpperCase()} с читами: лобби опустело`, `Они прятались, а я их видел. ${counted.toUpperCase()}`, `Обычный день читера: ${counted.toUpperCase()}`, `Сижу, болтаю и забираю ${counted.toUpperCase()}`, `Считай вместе со мной: ${counted.toUpperCase()}`, `Хотел поиграть спокойно. Вышло ${counted.toUpperCase()}`, `${counted.toUpperCase()}, и мне мало`, `Чит на максимум: ${counted.toUpperCase()}`] : [],
    ...minutes >= 5 ? [`${long} самой НАГЛОЙ игры с читами`, `${long}, за которые мне НЕ СТЫДНО`, `${long} в Метро глазами БОГА`] : [],
    ...many ? [`${recordings} ${plural(recordings, 'катка', 'катки', 'каток')} с читами подряд. Я НЕ УСТАЛ`, `Катка за каткой с читами, БЕЗ ЖАЛОСТИ`, 'Ещё одна катка, и я спать. Я СОВРАЛ'] : ['Целая катка с читами: от начала до ПОСЛЕДНЕГО', 'Показываю ВСЮ катку с читами, ничего не прячу'],
  ];
}
const TAILS = ['Метро Рояль', 'Metro Royale', 'Метро Рояль с читами', 'PUBG Metro Royale', 'Читы Метро Рояль', 'Метро Рояль PUBG Mobile'];
/** The story without its numbers and without what stands behind the line. */
const storyOf = (title: string) => title.split(' | ')[0].replace(/\d+ [а-яё]+/gi, '#').toLowerCase();
/** The title of a film: at most 80 letters, never one of `before`, and an old story only when all others were told. */
export function filmTitle(shown: Shown, seed = 1, before: readonly string[] = []): string {
  const next = dice(seed ^ 0x2f6e2b1), mixed = <T,>(list: readonly T[]): T[] => list.map(v => ({ v, order: next() })).sort((a, b) => a.order - b.order).map(o => o.v);
  const taken = new Set(before), told = new Map(before.map((t, i) => [storyOf(t), i])), all = mixed(stories(shown)).flatMap(story => mixed(TAILS).slice(0, 3).map(tail => `${story} | ${tail}`)).filter(t => t.length <= 80);
  const open = all.filter(t => !taken.has(t)), fresh = open.find(t => !told.has(storyOf(t)));
  if (fresh) return fresh;
  // Every story was told: the one of the longest ago comes back with other words behind it.
  const old = open.sort((a, b) => told.get(storyOf(a))! - told.get(storyOf(b))!)[0];
  return old ?? `${all[0].split(' | ')[0]} | Метро Рояль, часть ${before.length + 1}`;
}
/** What is typed into the field for tags. YouTube takes 500 letters. */
const WORDS = 'метро рояль, metro royale, метро рояль с читами, читы метро рояль, читы на метро рояль, metro royale читы, пабг мобайл, pubg mobile, читы пабг мобайл, pubg metro royale, метро рояль пабг, чит метро рояль, metro royale cheats';
export const TAGS = `${WORDS}, целая катка метро рояль`;
export const tagsOf = (project: Pick<YouTubeProject, 'cards'>): string => project.cards.length ? `${WORDS}, метро рояль катки подряд` : TAGS;
/** Everything that is typed on YouTube, as one file beside the video. */
export const textFile = ({ title, description, tags }: { title: string; description: string; tags?: string }): string => `НАЗВАНИЕ\n${title}\n\nОПИСАНИЕ\n${description}\n${tags ? `\nТЕГИ\n${tags}\n` : ''}`.replace(/\n/g, '\r\n');

const links = (material: readonly Material[]) => [...new Set(material.flatMap(m => m.clip?.url ?? []))];
const invitation = ({ outro }: Pick<YouTubeProject, 'outro'>) => outro ? [outro.heading, outro.note, /^@\w{4,}$/.test(outro.name) ? `Telegram: https://t.me/${outro.name.slice(1)}` : outro.name].filter(Boolean).join('\n') : '';
const HOOKS = ['Садись поудобнее, будет нагло.', 'Комментирую каждый килл и ни о чём не жалею.', 'Скромности в этом видео нет.', 'Они прятались, а я смотрел.', 'Смотри до конца, там самое весёлое.'];
/** The text below whole recordings: as brazen as the film, with the times of its matches or kills. The first lines are seen without a click, so the link stands there. */
function wholeDescription(project: YouTubeProject, used: readonly Material[], credit?: string): string {
  const total = project.shots.reduce((n, s) => n + (s.kills?.length ?? 0), 0), sources = links(used), many = used.length > 1, minutes = Math.floor(lengthOf(project) / 60), name = project.outro?.name ?? '';
  const what = many ? `${used.length} ${plural(used.length, 'катка', 'катки', 'каток')} подряд${total ? `, ${kills(total)[1]}` : ''}${minutes ? ` за ${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')}` : ''}` : `Целая катка по порядку${total ? `, ${kills(total)[1]}` : ''}`, chapters = chapterList(project);
  return [
    `Всем привет! Сегодня унижаю с читами в Метро Рояль. ${what}. ${HOOKS[project.title.length % HOOKS.length]}${/^@\w{4,}$/.test(name) ? `\nЧиты из видео лежат в моём Telegram: https://t.me/${name.slice(1)}` : ''}`,
    'Врагов видно сквозь стены, прицел помогает, есть скины и удобное меню. Читы есть на Android без root и на iPhone.',
    invitation(project),
    many ? chapters && `Катки по времени:\n${chapters}` : total ? `Киллы по времени:\n${project.chapters.map(c => `${clock(c.at)} ${c.title}`).join('\n')}` : '',
    sources.length ? `Исходные записи:\n${sources.join('\n')}` : '',
    credit ? `Музыка: ${credit}` : '',
    project.narration.length ? 'Голос за кадром синтезирован на компьютере.' : '',
    '#МетроРояль #MetroRoyale #PUBGMobile #читы',
  ].filter(Boolean).join('\n\n');
}

/** Short and only what is true: counted eliminations, how it was made, where the recordings come from. */
export function description(project: YouTubeProject, material: readonly Material[], credit?: string): string {
  const counted = new Set(project.shots.flatMap(s => (s.kills ?? []).map(k => `${s.sourceId} ${k}`))).size, used = material.filter(m => project.shots.some(s => s.sourceId === m.id)), sources = links(used);
  if (project.whole) return wholeDescription(project, used, credit);
  const seen = used.some(m => m.sight || m.scan.events.some(e => (e.visible ?? 0) >= .7) || m.clip?.moments.length), chapters = chapterList(project);
  const about = `${counted ? `${kills(counted)[1]} в Метро Рояль` : 'Бои в Метро Рояль'}${used.length > 1 ? `, ${used.length} ${plural(used.length, 'запись', 'записи', 'записей')} в одном видео` : ''}. Скучное вырезано, самый сильный бой в конце.`;
  return [
    seen ? `${about}\nИгра идёт с читом: врагов видно сквозь стены.` : about,
    invitation(project),
    chapters,
    sources.length ? `Исходные записи:\n${sources.join('\n')}` : '',
    project.narration.length ? 'Голос за кадром синтезирован на компьютере.' : '',
    '#MetroRoyale #МетроРояль #PUBGMobile',
  ].filter(Boolean).join('\n\n');
}
