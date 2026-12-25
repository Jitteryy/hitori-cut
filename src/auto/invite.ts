import { DEFAULT_OUTRO, MAX_OUTRO, OUTRO_LIMITS, type Outro } from '../outro';
import type { SubtitleWord } from '../subtitles';

/** Questions over the last seconds. They promise nothing and are about what the viewer has just seen. */
export const BUILT_IN_HEADINGS: readonly string[] = ['Хочешь так же?', 'Хочешь видеть всех?', 'Надоело умирать?', 'Теперь твоя очередь', 'Хватит быть крысой', 'Попробуешь сам?'];
export const MAX_HEADINGS = 30, MAX_POST = 600;
export type InviteTexts = Pick<Outro, 'name' | 'note' | 'button' | 'link'>;
/** The invitation to the channel: chosen once, a new question every time. */
export type Invite = InviteTexts & { on: boolean; headings: string[] };
const { name, note, button, link } = DEFAULT_OUTRO;
export const DEFAULT_INVITE: Invite = { on: true, headings: [...BUILT_IN_HEADINGS], name, note, button, link };
/** {надпись} is the title of the reel, {призыв} the question at its end. */
export const DEFAULT_POST = '{надпись} {призыв} Ссылка в профиле 🔗\n#метророяль #metroroyale #pubgmobile #пабгмобайл';

const line = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';
/** One question a line, as typed in the settings. Empty input returns the original list. */
export function parseHeadings(text: string): string[] {
  const seen = new Set<string>(), list = text.split('\n').map(t => line(t, OUTRO_LIMITS.heading)).filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
  return list.length ? list.slice(0, MAX_HEADINGS) : [...BUILT_IN_HEADINGS];
}
/** Stored settings of any age. An empty line is allowed: that part is simply not shown. */
export function readInvite(value: unknown): Invite {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Invite>;
  const text = (key: keyof InviteTexts) => typeof raw[key] === 'string' ? line(raw[key], OUTRO_LIMITS[key]) : DEFAULT_INVITE[key];
  return {
    on: raw.on !== false, headings: parseHeadings(Array.isArray(raw.headings) ? raw.headings.filter(h => typeof h === 'string').join('\n') : ''),
    name: text('name') || DEFAULT_INVITE.name, note: text('note'), button: text('button') || DEFAULT_INVITE.button, link: text('link'),
  };
}

/** The question that was not used for the longest time. `recent` lists the used ones, the newest last. */
export const chooseHeading = (headings: readonly string[], recent: readonly string[]): string =>
  (headings.length ? headings : BUILT_IN_HEADINGS).map((text, i) => ({ text, i, used: recent.lastIndexOf(text) })).sort((a, b) => a.used - b.used || a.i - b.i)[0].text;

/** Long enough to be read, short enough to leave the fight alone. */
const SHORTEST = 2, LONGEST = 3.1, EARLY = .1;
/**
 * The invitation comes with the last phrase of the voice: it starts after the longest pause near the end.
 * The words are the original ones, because the captions fill the pauses.
 */
export function inviteSeconds(words: readonly Pick<SubtitleWord, 'start' | 'end'>[], length: number): number {
  let best = DEFAULT_OUTRO.seconds, pause = .12;
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].start - words[i - 1].end, seconds = length - words[i].start + Math.min(EARLY, gap / 2);
    if (gap >= pause && seconds >= SHORTEST && seconds <= LONGEST) { pause = gap; best = seconds; }
  }
  return Math.round(Math.min(MAX_OUTRO, best) * 1000) / 1000;
}

const ended = (text: string) => !text || /[.!?…]$/.test(text) ? text : `${text}.`;
/** The text to publish next to the video. */
export const postText = (template: string, title: string, heading = ''): string => template
  .replaceAll('{надпись}', () => ended(title.trim())).replaceAll('{призыв}', () => ended(heading.trim()))
  .split('\n').map(row => row.replace(/ {2,}/g, ' ').trim()).join('\n').trim();
