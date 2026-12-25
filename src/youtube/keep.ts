import { WHOLE } from './contracts';

/** What a video is made of: one whole match in its own order, or only the fights of several recordings. */
export type Kind = 'whole' | 'fights';
/** What the panel remembers in this browser: the last choice, and the finished videos with everything that is typed next to them. */
export type Choice = {
  /** Absent as long as the length of the recording decides. */
  kind?: Kind;
  minutes: 3 | 5 | 8; narrator: boolean;
  /** A sound of the library, null without music. */
  music: string | null;
  /** 'best' is 1080p with as many frames as the recordings have, 'light' is 720p with 30. */
  quality: 'best' | 'light';
  /** The enemies are highlighted in the person's own recordings, so the narrator may say so. */
  sight?: boolean;
  /** The game sounds as it was recorded, with the songs and voices in it. Without this only clean shots are heard. */
  recorded?: boolean;
};
export type PastFilm = { id: string; at: number; title: string; name: string; seconds: number; /** The copy in «Мои видео». */ video?: string; /** The question of the invitation. */ invite?: string; description: string; chapters: string; subtitles: string; /** For the field of its own on YouTube. */ tags?: string; /** The lines of a whole match by their ids: the next film says other ones. */ said?: string[] };
export type Store = Pick<Storage, 'getItem' | 'setItem'>;

const CHOICE = 'hitori-cut:youtube-choice:v1', PAST = 'hitori-cut:youtube-films:v1', ASIDE = 'hitori-cut:youtube-aside:v1', MOST = 8;
export const LENGTHS = [3, 5, 8] as const;
const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';
const read = (key: string, store?: Store): unknown => { try { return JSON.parse(store?.getItem(key) ?? 'null'); } catch { return null; } };
/** One long recording is a whole match. What the person has chosen counts more. */
export const kindFor = (chosen: Kind | undefined, seconds: readonly number[]): Kind => chosen ?? (seconds.length === 1 && seconds[0] >= WHOLE.recording ? 'whole' : 'fights');
/** Private browsing may refuse storage. The video itself must not fail because of that. */
const write = (key: string, value: unknown, store?: Store) => { try { store?.setItem(key, JSON.stringify(value)); } catch { /* It is only not remembered. */ } };

/** `music` is taken from the settings of the short video as long as nothing else was chosen here. */
export function readChoice(music: string | null = null, store: Store | undefined = globalThis.localStorage): Choice {
  const raw = (read(CHOICE, store) ?? {}) as Partial<Choice>;
  return {
    minutes: LENGTHS.find(n => n === raw.minutes) ?? 5, narrator: raw.narrator !== false, quality: raw.quality === 'light' ? 'light' : 'best',
    music: raw.music === null ? null : typeof raw.music === 'string' && /^sound-[a-f0-9]{64}$/.test(raw.music) ? raw.music : music,
    ...(raw.kind === 'whole' || raw.kind === 'fights' ? { kind: raw.kind } : {}), ...(raw.sight === true ? { sight: true } : {}), ...(raw.recorded === true ? { recorded: true } : {}),
  };
}
export const writeChoice = (choice: Choice, store: Store | undefined = globalThis.localStorage): void => write(CHOICE, choice, store);

export function readPast(store: Store | undefined = globalThis.localStorage): PastFilm[] {
  const raw = read(PAST, store);
  return (Array.isArray(raw) ? raw.slice(-MOST) as Partial<PastFilm>[] : []).flatMap(f => f && text(f.id, 60) && Number(f.at) > 0 && Number(f.seconds) > 0 ? [{
    id: text(f.id, 60), at: Number(f.at), title: text(f.title, 120), name: text(f.name, 255), seconds: Number(f.seconds), ...(text(f.video, 128) ? { video: text(f.video, 128) } : {}), ...(text(f.invite, 60) ? { invite: text(f.invite, 60) } : {}),
    description: text(f.description, 5000), chapters: text(f.chapters, 3000), subtitles: text(f.subtitles, 60_000), ...(text(f.tags, 500) ? { tags: text(f.tags, 500) } : {}), ...(Array.isArray(f.said) ? { said: f.said.slice(0, 400).flatMap(id => text(id, 40) || []) } : {}),
  }] : []);
}
export const writePast = (films: readonly PastFilm[], store: Store | undefined = globalThis.localStorage): void => write(PAST, films.slice(-MOST), store);

/** Clips of the feed that are no use for a wide picture, so they are not downloaded a second time. The short video, which shows only the middle, does not have to know. */
export function readAside(store: Store | undefined = globalThis.localStorage): Set<string> {
  const raw = read(ASIDE, store);
  return new Set((Array.isArray(raw) ? raw.slice(-300) : []).flatMap(id => text(id, 64) || []));
}
export const addAside = (id: string, store: Store | undefined = globalThis.localStorage): void => write(ASIDE, [...readAside(store)].filter(i => i !== id).concat(id).slice(-300), store);
