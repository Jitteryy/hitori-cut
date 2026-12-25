import { siteStore } from '../site-store';
import { sameFights, type Trace } from './reposts';

/** What was made and what the person said about it. Everything stays in this browser. */
export type Complaint = 'kills' | 'gaps' | 'quality' | 'effects';
export type ReelRecord = {
  id: string; at: number; title: string; phrase: string; /** The question of the invitation at the end. */ invite?: string;
  /** The narration that is heard in it: the ID of the sound and its name at that time. */ voice?: string; told?: string;
  /** Feed clips inside, and the moments of the kills in every recording: a repost has the same pattern. */
  clips: string[]; patterns: number[][];
  signature: string; opening: string;
  /** The results in the video, by the time in the recording: another edit prefers the ones nobody has seen. */
  shown?: number[];
  /** The copy in «Мои видео». */
  video?: string; /** Where the file lies by itself: the folder the person chose. */ folder?: string; name: string; duration: number; draft?: true;
  complaints: Complaint[];
};
/** 'file' is one bad download, 'busy' means that nothing could be downloaded at that time, 'poor' is a clip only for the lack of a clearer one, 'name' one that leads the viewers to somebody else, which cannot be cut away. */
export type Unsuitable = { id: string; at: number; why: 'fights' | 'codec' | 'file' | 'busy' | 'poor' | 'name'; /** It had too few fights for a reel of so many seconds. A shorter one may still come out of it. */ length?: number };
export type Memory = {
  reels: ReelRecord[]; unsuitable: Unsuitable[];
  /** Clips of videos that were made elsewhere, for example in another browser. The person gave their links. */
  used: string[];
  /** The number of the first reel made here, when several browsers share one work: the titles go on from there. */ turn?: number;
  /** How often such browsers were given a clip before this one. Each made a reel of the best that was left in it, so here only the rest is for use. */ elsewhere?: Record<string, number>;
  /** Only in the notes of earlier versions: complaints about reels made before this time were reset. They are dropped on reading, and it is 0 from then on. */ forgiven: number;
};
export type MemoryStore = Pick<Storage, 'getItem' | 'setItem'>;

const KEY = 'hitori-cut:auto-memory:v1', MAX_REELS = 150, MAX_UNSUITABLE = 400, MAX_USED = 2000;
const LASTS: Record<Unsuitable['why'], number> = { fights: Infinity, codec: Infinity, file: 86_400_000, busy: 600_000, poor: 0, name: 0 };
/** Raise it when clips are refused by other rules: whatever was refused for its fights or a name before gets another chance. */
const REFUSALS = 3;
/** So much shorter a reel has to be before a refused clip is worth another download. */
const SHORTER = .85;
const COMPLAINTS: readonly Complaint[] = ['kills', 'gaps', 'quality', 'effects'];
const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';
const time = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
const rows = (value: unknown, max: number) => Array.isArray(value) ? value.slice(-max) as Record<string, unknown>[] : [];

export function readMemory(store: MemoryStore | undefined = siteStore()): Memory {
  let raw: Record<string, unknown> = {};
  try { const value = JSON.parse(store?.getItem(KEY) ?? '{}'); if (value && typeof value === 'object' && !Array.isArray(value)) raw = value; } catch { /* A damaged note starts over. */ }
  return {
    reels: rows(raw.reels, MAX_REELS).flatMap(r => r && text(r.id, 60) && time(r.at) ? [{
      id: text(r.id, 60), at: time(r.at), title: text(r.title, 120), phrase: text(r.phrase, 120), name: text(r.name, 255), duration: time(r.duration),
      clips: rows(r.clips, 10).flatMap(id => typeof id === 'string' ? [(id as string).slice(0, 64)] : []),
      patterns: rows(r.patterns, 10).map(p => Array.isArray(p) ? (p as unknown[]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).slice(0, 60) : []),
      signature: text(r.signature, 600), opening: text(r.opening, 120), ...(text(r.video, 128) ? { video: text(r.video, 128) } : {}), ...(text(r.invite, 60) ? { invite: text(r.invite, 60) } : {}), ...(text(r.voice, 80) ? { voice: text(r.voice, 80) } : {}), ...(text(r.told, 160) ? { told: text(r.told, 160) } : {}), ...(text(r.folder, 200) ? { folder: text(r.folder, 200) } : {}), ...(r.draft === true ? { draft: true as const } : {}),
      ...(Array.isArray(r.shown) ? { shown: (r.shown as unknown[]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).slice(0, 60) } : {}),
      complaints: COMPLAINTS.filter(c => time(r.at) > time(raw.forgiven) && Array.isArray(r.complaints) && (r.complaints as unknown[]).includes(c)),
    }] : []),
    unsuitable: rows(raw.unsuitable, MAX_UNSUITABLE).flatMap(r => r && text(r.id, 64) && time(r.at) && typeof r.why === 'string' && Object.hasOwn(LASTS, r.why) && (r.why !== 'fights' && r.why !== 'name' || raw.refusals === REFUSALS) ? [{ id: text(r.id, 64), at: time(r.at), why: r.why as Unsuitable['why'], ...(time(r.length) ? { length: time(r.length) } : {}) }] : []),
    used: (rows(raw.used, MAX_USED) as unknown[]).filter((id): id is string => typeof id === 'string' && /^3x[a-z0-9]{13}$/.test(id)),
    ...(Number.isSafeInteger(raw.turn) && raw.turn as number >= 0 ? { turn: raw.turn as number } : {}),
    ...(raw.elsewhere && typeof raw.elsewhere === 'object' ? { elsewhere: Object.fromEntries(Object.entries(raw.elsewhere).filter(([id, times]) => /^3x[a-z0-9]{13}$/.test(id) && Number.isSafeInteger(times) && times > 0).slice(-MAX_USED)) } : {}),
    forgiven: 0,
  };
}
/** Private browsing may refuse storage. The edit itself must not fail because of that. */
export function writeMemory(memory: Memory, store: MemoryStore | undefined = siteStore()): boolean {
  try { store?.setItem(KEY, JSON.stringify({ reels: memory.reels.slice(-MAX_REELS), unsuitable: memory.unsuitable.slice(-MAX_UNSUITABLE), used: memory.used.slice(-MAX_USED), turn: memory.turn, elsewhere: memory.elsewhere, forgiven: memory.forgiven, refusals: REFUSALS })); return true; }
  catch { return false; }
}

/** The oldest records give way, but their clips stay used. */
function withReels(memory: Memory, reels: ReelRecord[]): Memory {
  const old = reels.slice(0, -MAX_REELS);
  return { ...(old.length ? addUsed(memory, old.flatMap(r => r.clips)) : memory), reels: reels.slice(-MAX_REELS) };
}
export const addReel = (memory: Memory, reel: ReelRecord): Memory => withReels(memory, [...memory.reels.filter(r => r.id !== reel.id), reel]);
/** Two open tabs share one memory, and what only one of them knows must not get lost. Of a reel that both know the record of `first` counts. */
export function joinMemory(first: Memory, second: Memory): Memory {
  const known = new Set(first.reels.map(r => r.id)), clips = new Map(first.unsuitable.map(u => [u.id, u]));
  for (const item of second.unsuitable) if ((clips.get(item.id)?.at ?? -1) < item.at) clips.set(item.id, item);
  return withReels({ ...addUsed(first, second.used), unsuitable: [...clips.values()].sort((a, b) => a.at - b.at) },
    [...first.reels, ...second.reels.filter(r => !known.has(r.id))].sort((a, b) => a.at - b.at));
}
export const addUnsuitable = (memory: Memory, item: Unsuitable): Memory => ({ ...memory, unsuitable: [...memory.unsuitable.filter(u => u.id !== item.id), item] });
/** Links to clips in any text, such as `used-sources.txt`. */
export const linkedClips = (text: string): string[] => [...new Set(Array.from(text.matchAll(/short-video\/(3x[a-z0-9]{13})(?![A-Za-z0-9_-])/g), m => m[1]))];
export const addUsed = (memory: Memory, ids: readonly string[]): Memory => ({ ...memory, used: [...new Set([...memory.used, ...ids])] });
/** Every clip that is already in a video, with the number of the videos made here. */
export function usedClips(memory: Memory): Map<string, number> {
  const times = new Map(memory.used.map(id => [id, 1]));
  for (const id of memory.reels.flatMap(r => r.clips)) times.set(id, (times.get(id) ?? 0) + 1);
  return times;
}
/** How long ago a clip was used last: the number of its newest reel. A clip of a video made elsewhere counts as the oldest. */
export function lastUses(memory: Memory): Map<string, number> {
  const last = new Map(memory.used.map(id => [id, -1]));
  memory.reels.forEach((r, i) => { for (const id of r.clips) last.set(id, i); });
  return last;
}
/** Used clips never come back by themselves. A failed download may be tried again later, and a clip with few fights for a reel that is `length` seconds long, when that is clearly shorter. */
export function avoidedClips(memory: Memory, now = Date.now(), length = Infinity): Set<string> {
  return new Set([...usedClips(memory).keys(), ...memory.unsuitable.filter(u => now - u.at < LASTS[u.why] && !(u.length && length < u.length * SHORTER)).map(u => u.id)]);
}
/** Clips that could not be read, downloaded or rendered a short time ago. */
export const failedClips = (memory: Memory, now = Date.now()): Set<string> => new Set(memory.unsuitable.filter(u => (u.why === 'codec' || u.why === 'file' || u.why === 'busy') && now - u.at < LASTS[u.why]).map(u => u.id));
/** Seen before and left for a clearer one: they come last. */
export const poorClips = (memory: Memory): Set<string> => new Set(memory.unsuitable.filter(u => u.why === 'poor' || u.why === 'name').map(u => u.id));
/** Somebody else is advertised in them: only the person takes such a clip. One that was too short for `length` seconds as well may be clean by itself in a clearly shorter reel. */
export const namedClips = (memory: Memory, length = Infinity): Set<string> => new Set(memory.unsuitable.filter(u => u.why === 'name' && !(u.length && length < u.length * SHORTER)).map(u => u.id));
/** The same fights are in a video made here, or in a clip from the list of links. `trace` tells what is known about a clip of the feed. */
export function alreadyUsed(memory: Memory, mine: Trace, trace: (id: string) => Trace | undefined): boolean {
  return memory.reels.some(r => r.patterns.some((times, i) => sameFights({ light: r.clips.length === r.patterns.length ? trace(r.clips[i])?.light : undefined, times }, mine)))
    || memory.used.some(id => { const other = trace(id); return !!other && sameFights(other, mine); });
}

export function toggleComplaint(memory: Memory, id: string, complaint: Complaint): Memory {
  return { ...memory, reels: memory.reels.map(r => r.id !== id ? r : { ...r, complaints: r.complaints.includes(complaint) ? r.complaints.filter(c => c !== complaint) : [...r.complaints, complaint] }) };
}
export type Ratings = Record<Complaint, number>;
/** How often each complaint was made since the last reset. */
export function countRatings(memory: Memory): Ratings {
  const counts: Ratings = { kills: 0, gaps: 0, quality: 0, effects: 0 };
  for (const reel of memory.reels) for (const c of reel.complaints) counts[c]++;
  return counts;
}
/** The complaints themselves go, so a new one counts, whenever its reel was made. */
export const forgetRatings = (memory: Memory): Memory => ({ ...memory, reels: memory.reels.map(r => ({ ...r, complaints: [] })) });
