/** What the panel remembers in this browser: the last choice, the finished videos with everything that is typed next to them, and what they were made of. */
export type Choice = {
  narrator: boolean;
  /** 'auto' takes another tune for every film, 'site-…' is one of the site, 'sound-…' one of the person's library, null is no music. */
  music: string | null;
  /** 'best' is 1080p with as many frames as the recordings have, 'light' is 720p with 30. */
  quality: 'best' | 'light';
  /** The game sounds as it was recorded, with the songs and voices in it. Without this only clean shots are heard. */
  recorded?: boolean;
};
export type PastFilm = { id: string; at: number; title: string; name: string; seconds: number; /** The copy in «Мои видео». */ video?: string; /** That is only a way to the file in the folder. */ linked?: true; /** Where its files lie in the folder for finished videos. */ folder?: string; /** The question of the invitation. */ invite?: string; description: string; chapters: string; subtitles: string; /** For the field of its own on YouTube. */ tags?: string; /** The first one below the video, to be pinned. */ comment?: string; /** Its lines by their ids: the next film says other ones. */ said?: string[]; /** How many covers were drawn: with another one the picture in the list is read anew. */ covers?: number };
/** What films were made of. The short videos have a memory of their own: a clip may be in both. */
export type Stock = { /** Clips of the feed and the time of their last film. */ clips: ReadonlyMap<string, number>; /** Titles of all films, the latest last: none is given twice. */ titles: readonly string[]; /** How many films were made: every one gets the next tune. */ films: number; /** How long the voice really speaks. */ voice: { pace: number; seconds: ReadonlyMap<string, number> } };
export type Store = Pick<Storage, 'getItem' | 'setItem'>;

const CHOICE = 'hitori-cut:youtube-choice:v2', PAST = 'hitori-cut:youtube-films:v1', ASIDE = 'hitori-cut:youtube-aside:v1', STOCK = 'hitori-cut:youtube-stock:v1', MOST = 12;
/** So many copies stay in «Мои видео» of films that lie safely in the person's folder. */
export const COPIES = 3;
const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';
const read = (key: string, store?: Store): unknown => { try { return JSON.parse(store?.getItem(key) ?? 'null'); } catch { return null; } };
/** Private browsing may refuse storage. The video itself must not fail because of that. */
const write = (key: string, value: unknown, store?: Store) => { try { store?.setItem(key, JSON.stringify(value)); } catch { /* It is only not remembered. */ } };

/** Only a number counts as a number. */
const number = (v: unknown): number => typeof v === 'number' ? v : 0;

export const readChoice = (store: Store | undefined = globalThis.localStorage): Choice => asChoice(read(CHOICE, store));
export function asChoice(value: unknown): Choice {
  const raw = (value ?? {}) as Partial<Choice>;
  return { narrator: true, quality: raw.quality === 'light' ? 'light' : 'best', music: raw.music === null ? null : typeof raw.music === 'string' && /^(?:sound-[a-f0-9]{64}|site-[\w-]{1,60})$/.test(raw.music) ? raw.music : 'auto', ...(raw.recorded === true ? { recorded: true } : {}) };
}
export const writeChoice = ({ music, quality, recorded }: Choice, store: Store | undefined = globalThis.localStorage): void => write(CHOICE, { music, quality, ...(recorded ? { recorded } : {}) }, store);

export function readPast(store: Store | undefined = globalThis.localStorage): PastFilm[] {
  const raw = read(PAST, store);
  return (Array.isArray(raw) ? raw.slice(-MOST) as Partial<PastFilm>[] : []).flatMap(f => f && text(f.id, 60) && number(f.at) > 0 && number(f.seconds) > 0 ? [{
    id: text(f.id, 60), at: number(f.at), title: text(f.title, 120), name: text(f.name, 255), seconds: number(f.seconds), ...(text(f.video, 128) ? { video: text(f.video, 128) } : {}), ...(f.linked === true ? { linked: true as const } : {}), ...(text(f.folder, 400) ? { folder: text(f.folder, 400) } : {}), ...(text(f.invite, 60) ? { invite: text(f.invite, 60) } : {}),
    description: text(f.description, 5000), chapters: text(f.chapters, 3000), subtitles: text(f.subtitles, 60_000), ...(text(f.tags, 500) ? { tags: text(f.tags, 500) } : {}), ...(text(f.comment, 1000) ? { comment: text(f.comment, 1000) } : {}), ...(Array.isArray(f.said) ? { said: f.said.slice(0, 400).flatMap(id => text(id, 40) || []) } : {}), ...(number(f.covers) > 1 ? { covers: number(f.covers) } : {}),
  }] : []);
}
export const recent = (films: readonly PastFilm[]): PastFilm[] => films.slice(-MOST);
export const writePast = (films: readonly PastFilm[], store: Store | undefined = globalThis.localStorage): void => write(PAST, recent(films), store);

export function readStock(store: Store | undefined = globalThis.localStorage): Stock {
  const raw = (read(STOCK, store) ?? {}) as { clips?: unknown; titles?: unknown; films?: unknown; pace?: unknown; seconds?: unknown }, rows = (value: unknown, most: number) => (Array.isArray(value) ? value.slice(-most) as unknown[] : []), pair = (row: unknown): [string, number][] => Array.isArray(row) && text(row[0], 64) && number(row[1]) > 0 ? [[text(row[0], 64), number(row[1])]] : [];
  return { clips: new Map(rows(raw.clips, 1000).flatMap(pair)), titles: rows(raw.titles, 300).flatMap(t => text(t, 120) || []), films: Number.isSafeInteger(raw.films) && Number(raw.films) > 0 ? Number(raw.films) : 0, voice: { pace: number(raw.pace) > .5 && number(raw.pace) < 2 ? number(raw.pace) : 1, seconds: new Map(rows(raw.seconds, 1000).flatMap(pair)) } };
}
export const writeStock = ({ clips, titles, films, voice }: Stock, store: Store | undefined = globalThis.localStorage): void => write(STOCK, { clips: [...clips].slice(-1000), titles: titles.slice(-300), films, pace: voice.pace, seconds: [...voice.seconds].slice(-1000) }, store);
/** A film more: its clips are used, its title is taken. A clip that is used again counts as the latest. */
export const withFilm = (stock: Stock, film: { clips: readonly string[]; title: string; at: number }): Stock => { const clips = new Map(stock.clips); for (const id of film.clips) { clips.delete(id); clips.set(id, film.at); } return { ...stock, clips, titles: [...stock.titles, film.title], films: stock.films + 1 }; };
/** What was just spoken is known to the second from now on, and tells how the voice compares with the guesses. */
export function withVoice(stock: Stock, spoken: readonly { id: string; seconds: number; guess: number }[]): Stock {
  if (!spoken.length) return stock;
  const seconds = new Map(stock.voice.seconds); for (const { id, seconds: long } of spoken) { seconds.delete(id); seconds.set(id, Math.round(long * 100) / 100); }
  const real = spoken.reduce((n, s) => n + s.seconds, 0), guess = spoken.reduce((n, s) => n + s.guess, 0);
  return { ...stock, voice: { pace: spoken.length >= 8 && guess > 0 ? Math.round(Math.min(1.6, Math.max(.6, real / guess)) * 1000) / 1000 : stock.voice.pace, seconds } };
}

/** Clips of the feed that are no use for a wide picture, so they are not downloaded a second time. The short video, which shows only the middle, does not have to know. */
export function readAside(store: Store | undefined = globalThis.localStorage): Set<string> {
  const raw = read(ASIDE, store);
  return new Set((Array.isArray(raw) ? raw.slice(-300) : []).flatMap(id => text(id, 64) || []));
}
export const addAside = (id: string, store: Store | undefined = globalThis.localStorage): void => write(ASIDE, [...readAside(store)].filter(i => i !== id).concat(id).slice(-300), store);
