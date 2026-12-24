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
/** The narrator's words with their times. A long phrase is shown in parts, each as long as its share of the letters. */
export function srt(project: Pick<YouTubeProject, 'narration'>): string {
  const cues = project.narration.flatMap(({ at, seconds, shown }) => {
    const all = rows(shown), parts = all.flatMap((_, i) => i % 2 ? [] : [all.slice(i, i + 2)]), letters = parts.map(p => p.join('').length), whole = letters.reduce((a, b) => a + b, 0) || 1;
    let from = at;
    return parts.filter(p => p[0]).map((part, i) => { const to = from + seconds * letters[i] / whole, cue = { from, to, text: part.join('\n') }; from = to; return cue; });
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

/** Short and only what is true: counted eliminations, how it was made, where the recordings come from. */
export function description(project: YouTubeProject, material: readonly Material[]): string {
  const counted = new Set(project.shots.flatMap(s => (s.kills ?? []).map(k => `${s.sourceId} ${k}`))).size, used = material.filter(m => project.shots.some(s => s.sourceId === m.id)), links = [...new Set(used.flatMap(m => m.clip?.url ?? []))];
  const seen = used.some(m => m.sight || m.scan.events.some(e => (e.visible ?? 0) >= .7) || m.clip?.moments.length), chapters = chapterList(project), { outro } = project;
  const about = `${counted ? `${kills(counted)[1]} в Метро Рояль` : 'Бои в Метро Рояль'}${used.length > 1 ? `, ${used.length} ${plural(used.length, 'запись', 'записи', 'записей')} в одном видео` : ''}. Скучное вырезано, самый сильный бой в конце.`;
  return [
    seen ? `${about}\nИгра идёт с читом: врагов видно сквозь стены.` : about,
    outro ? [outro.heading, outro.note, /^@\w{4,}$/.test(outro.name) ? `Telegram: https://t.me/${outro.name.slice(1)}` : outro.name].filter(Boolean).join('\n') : '',
    chapters,
    links.length ? `Исходные записи:\n${links.join('\n')}` : '',
    project.narration.length ? 'Голос за кадром синтезирован на компьютере.' : '',
    '#MetroRoyale #МетроРояль #PUBGMobile',
  ].filter(Boolean).join('\n\n');
}
