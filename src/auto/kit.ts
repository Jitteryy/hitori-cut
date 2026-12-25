import { listSounds, loadSound, saveSound, type SavedSound } from '../sound-library';
import { siteStore } from '../site-store';
import { readSoundDuration } from '../sound-metadata';
import { createRecognizedSubtitles, parseVoiceSubtitles, type SubtitleWord } from '../subtitles';
import { readSubtitleDictionary } from '../subtitle-dictionary';
import { DEFAULT_LOGO_OPACITY } from '../branding';
import type { FrameChoice } from './layout';
import { suggestAccents, tidyWords } from './captions';
import { createLoudness } from './gunfire';
import { BUILT_IN_PHRASES, isBuiltIn, MAX_PHRASES, shortPhrase } from './titles';
import { DEFAULT_LOOK } from './plan';
import { DEFAULT_INVITE, DEFAULT_POST, FIRST_POST, MAX_POST, readInvite, type Invite } from './invite';
import { isPack, openVoicePack, sameWords } from './voice-pack';

/** The words belong to one exact recording: the sound ID is a hash of the file. */
export type VoiceKit = { soundId: string; name: string; duration: number; /** Average level of the speech, in decibels. */ level: number; words: SubtitleWord[]; /** It stays in the list and takes no turns. */ off?: true };
export type Tune = { soundId: string; name: string };
/** How loud a track is: 1 is the automatic balance, 0 is silence, 2 the most. */
export type Track = { on: boolean; volume: number };
/** Everything the one button needs. Chosen once, kept in this browser. */
export type Kit = {
  /** They take turns, one in a reel. */
  voices: VoiceKit[];
  /** Tunes for the background, the current one first. */
  tunes: Tune[];
  music: Track; shots: Track;
  logoOpacity: number; frame: FrameChoice; effects: boolean; phrases: string[];
  /** Seconds the enemy is seen before the first shot. */
  look: number;
  /** The number of kills on the picture, the invitation at the end, and the text to publish with the video. */
  counter: boolean; invite: Invite; post: string;
};
export type KitStore = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'hitori-cut:auto-kit:v1', AUTO: Track = { on: true, volume: 1 };
export const MAX_VOICES = 24, MAX_TUNES = 8, MIN_TUNE = 15, MAX_TRACK = 2;
export const MIN_VOICE = 6, MAX_VOICE = 60, MIN_LOOK = .5, MAX_LOOK = 2.5;
export const EMPTY_KIT: Kit = { voices: [], tunes: [], music: AUTO, shots: AUTO, logoOpacity: DEFAULT_LOGO_OPACITY, frame: 'auto', effects: true, phrases: [...BUILT_IN_PHRASES], look: DEFAULT_LOOK, counter: true, invite: DEFAULT_INVITE, post: DEFAULT_POST };

const between = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const soundId = (value: unknown): value is string => typeof value === 'string' && /^sound-[a-f0-9]{64}$/.test(value);
const label = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 160) : '';
/** An earlier version could move a very short word into the one before it, and then the whole narration was gone after a restart. */
function apart(words: unknown): unknown {
  let end = 0;
  return Array.isArray(words) ? words.map(w => { const next = w && w.start < end && w.end > end ? { ...w, start: end } : w; end = next?.end ?? end; return next; }) : words;
}
/** A corrected word stays between its neighbours, also where they leave it hardly any room. */
export function changedWord(words: readonly SubtitleWord[], at: number, patch: Partial<SubtitleWord>, duration: number): SubtitleWord[] {
  const low = words[at - 1]?.end ?? 0, high = words[at + 1]?.start ?? duration, least = Math.min(.04, high - low), next = { ...words[at], ...patch };
  if ((patch.start ?? patch.end) !== undefined && least > 0) {
    next.start = Math.max(low, Math.min(next.start, high - least));
    next.end = Math.min(high, Math.max(next.start + least, next.end));
  }
  if (!next.accent) delete next.accent;
  return words.map((w, i) => i === at ? next : w);
}
function parseVoice(value: unknown): VoiceKit | null {
  const v = value as Partial<VoiceKit> | null;
  if (!v || !soundId(v.soundId) || !label(v.name) || !between(v.duration, 1, 3600)) return null;
  try { return { soundId: v.soundId, name: label(v.name), duration: v.duration, level: between(v.level, -100, 0) ? v.level : -18, words: parseVoiceSubtitles({ soundId: v.soundId, words: apart(v.words) }).words, ...(v.off === true ? { off: true as const } : {}) }; }
  catch { return null; }
}
function parseTunes(value: unknown): Tune[] {
  const list = (Array.isArray(value) ? value : []).flatMap((t: Partial<Tune> | null) => t && soundId(t.soundId) && label(t.name) ? [{ soundId: t.soundId, name: label(t.name) }] : []);
  return list.filter((t, i) => list.findIndex(x => x.soundId === t.soundId) === i).slice(0, MAX_TUNES);
}
/** Volumes of earlier versions had another meaning, so without the switch the track starts at the automatic balance. */
function parseTrack(value: unknown): Track {
  const t = value as Partial<Track> | null | undefined;
  return typeof t?.on === 'boolean' ? { on: t.on, volume: between(t.volume, 0, MAX_TRACK) ? t.volume : 1 } : AUTO;
}
export function readKit(store: KitStore | undefined = siteStore()): Kit {
  let raw: Record<string, unknown> = {};
  try { const value = JSON.parse(store?.getItem(KEY) ?? '{}'); if (value && typeof value === 'object') raw = value; } catch { /* Damaged settings start over; the sounds stay in the library. */ }
  const phrases = Array.isArray(raw.phrases) ? raw.phrases.filter((p): p is string => typeof p === 'string' && !!p.trim()).map(shortPhrase).filter(Boolean).slice(0, MAX_PHRASES) : [];
  return {
    // Earlier only the first one was used, the others were former narrations that had kept their words.
    voices: (Array.isArray(raw.voices) ? raw.voices : []).slice(0, MAX_VOICES).flatMap(v => parseVoice(v) ?? []).map((v, i) => raw.turns === true || !i ? v : { ...v, off: true as const }),
    // Earlier there was one tune, and it was kept in `music`.
    tunes: parseTunes(raw.tunes ?? [raw.music]), music: parseTrack(raw.music), shots: parseTrack(raw.shots),
    logoOpacity: between(raw.logoOpacity, 0, 1) ? raw.logoOpacity : EMPTY_KIT.logoOpacity,
    frame: raw.frame === 'fill' || raw.frame === 'whole' ? raw.frame : 'auto',
    effects: raw.effects !== false, phrases: phrases.length && !isBuiltIn(phrases) ? phrases : [...BUILT_IN_PHRASES],
    look: between(raw.look, MIN_LOOK, MAX_LOOK) ? raw.look : EMPTY_KIT.look,
    counter: raw.counter !== false, invite: readInvite(raw.invite), post: typeof raw.post === 'string' && raw.post.trim() && raw.post !== FIRST_POST ? raw.post.slice(0, MAX_POST) : DEFAULT_POST,
  };
}
export function writeKit(kit: Kit, store: KitStore | undefined = siteStore()): void {
  try { store?.setItem(KEY, JSON.stringify({ ...kit, turns: true })); }
  catch { throw new Error('Браузер не сохранил настройки автомонтажа. Проверь, что сайту разрешено хранить данные.'); }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** What the person changed, laid over what is there now. */
function laidOver<T extends object>(before: T, after: T, now: T): T {
  const next = { ...now } as Record<string, unknown>, a = before as Record<string, unknown>, b = after as Record<string, unknown>;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[key], b[key])) { if (b[key] === undefined) delete next[key]; else next[key] = b[key]; }
  return next as T;
}
/** The page may have read the settings long ago: a change of hers touches only itself, and narrations or tunes that came in since then stay. */
export function changedKit(before: Kit, after: Kit, now: Kit = readKit()): Kit {
  const list = <T extends { soundId: string }>(old: readonly T[], next: readonly T[], here: readonly T[]): T[] => same(old, next) ? [...here] : [
    ...next.flatMap(item => { const was = old.find(x => x.soundId === item.soundId), is = here.find(x => x.soundId === item.soundId); return !was ? [item] : is ? [laidOver(was, item, is)] : same(was, item) ? [] : [item]; }),
    ...here.filter(x => ![...old, ...next].some(y => y.soundId === x.soundId))];
  return { ...laidOver(before, after, now), voices: list(before.voices, after.voices, now.voices).slice(0, MAX_VOICES), tunes: list(before.tunes, after.tunes, now.tunes).slice(0, MAX_TUNES) };
}
/** A known narration keeps its place, a new one stands at the end. */
export const withVoice = (kit: Kit, voice: VoiceKit): Kit => ({ ...kit, voices: kit.voices.some(v => v.soundId === voice.soundId) ? kit.voices.map(v => v.soundId === voice.soundId ? voice : v) : [...kit.voices, voice].slice(0, MAX_VOICES) });
/** The narrations that are switched on. The last one cannot be silenced: without a narration there is no reel. */
export const speaking = (voices: readonly VoiceKit[]): readonly VoiceKit[] => { const on = voices.filter(v => !v.off); return on.length ? on : voices; };
/**
 * Whose turn it is: the one that was silent for the longest time comes first. New ones stand in the order of their IDs, which are hashes:
 * a mixed order, but always the same one, so the page can name the next narration beforehand. Of equal ones goes first what is least alike
 * the last four, the newest of them above all: another speaker with another text. `failed` has just not fitted anything and waits for the others.
 */
export function voiceTurns(voices: readonly VoiceKit[], reels: readonly { voice?: string }[], failed: ReadonlySet<string> = new Set()): VoiceKit[] {
  const spoken = reels.map(r => r.voice), parts = (v?: VoiceKit) => v?.name.split(' / ') ?? [], recent = spoken.slice(-4).reverse().map(id => parts(voices.find(v => v.soundId === id)));
  const rank = (v: VoiceKit) => ({ v, failed: Number(failed.has(v.soundId)), used: spoken.lastIndexOf(v.soundId), alike: recent.reduce((sum, said, i) => sum + parts(v).filter(part => said.includes(part)).length * 2 ** -i, 0) });
  return speaking(voices).map(rank).sort((a, b) => a.failed - b.failed || a.used - b.used || a.alike - b.alike || (a.v.soundId < b.v.soundId ? -1 : 1)).map(r => r.v);
}

/** The tune becomes the current one and is heard. */
export const withTune = (kit: Kit, tune: Tune): Kit => ({ ...kit, tunes: [tune, ...kit.tunes.filter(t => t.soundId !== tune.soundId)].slice(0, MAX_TUNES), music: { on: true, volume: kit.music.volume || 1 } });
/** Both volumes as the mix wants them: a track that is switched off is at zero. */
export const kitVolumes = ({ shots, music }: Pick<Kit, 'shots' | 'music'>): { shots: number; music: number } => ({ shots: shots.on ? shots.volume : 0, music: music.on ? music.volume : 0 });

/** Something of the setup is gone or was never chosen. The text says what exactly to do. */
export class KitProblem extends Error {}
export type KitFiles = { voice: VoiceKit; voiceFile: File; tune?: { file: File; name: string; soundId: string }; /** Tunes that are gone from the browser. The next one plays, or none. */ lost?: string[]; /** Narrations that are gone. The next one speaks. */ gone?: string[] };
/** Without the narration there is no reel: a lost one gives its turn to the next. Without a tune there is one, so a lost tune only gives way to the next. */
export async function openKit(kit: Kit, load: (id: string) => Promise<File> = loadSound, turns: readonly VoiceKit[] = speaking(kit.voices)): Promise<KitFiles> {
  if (!turns.length) throw new KitProblem('Сначала выбери озвучку. Это нужно сделать один раз.');
  const silent: string[] = [];
  let voice = turns[0], voiceFile: File | undefined;
  for (voice of turns) { try { voiceFile = await load(voice.soundId); break; } catch { silent.push(voice.name); } }
  if (!voiceFile) throw new KitProblem(`${silent.length > 1 ? `Озвучек больше нет в браузере: ${silent.length}. Выбери их файл` : `Озвучки «${voice.name}» больше нет в браузере. Выбери этот файл`} ещё раз. Слова и настройки остались.`);
  const gone = silent.length ? { gone: silent } : {};
  const lost: string[] = [];
  if (kit.music.on) for (const tune of kit.tunes) {
    try { return { voice, voiceFile, ...gone, tune: { file: await load(tune.soundId), ...tune }, ...(lost.length ? { lost } : {}) }; }
    catch { lost.push(tune.name); }
  }
  return { voice, voiceFile, ...gone, ...(lost.length ? { lost } : {}) };
}

const WORDS_FORMAT = 'hitori-cut-voice-words';
/** The checked words as a small file. It works without the speech model on another computer. */
export const wordsFile = (voice: VoiceKit): string => JSON.stringify({ format: WORDS_FORMAT, version: 1, sound: voice.soundId, name: voice.name, duration: voice.duration, words: voice.words }, null, 1);
export function parseWordsFile(text: string): { sound: string; words: SubtitleWord[] } | null {
  if (text.length > 1024 * 1024) return null;
  try {
    const value = JSON.parse(text);
    if (value?.format !== WORDS_FORMAT || !soundId(value.sound)) return null;
    return { sound: value.sound, words: parseVoiceSubtitles({ soundId: value.sound, words: apart(value.words) }).words };
  } catch { return null; }
}

/** The level of the speech itself: pauses do not count. */
export function speechLevel(samples: Float32Array, sampleRate: number): number {
  const meter = createLoudness(sampleRate);
  meter.add(samples);
  const { all } = meter.finish(), top = all.reduce((a, b) => Math.max(a, b), -100), loud = all.filter(v => v > top - 30);
  return loud.length ? Math.round(10 * Math.log10(loud.reduce((sum, v) => sum + 10 ** (v / 10), 0) / loud.length) * 10) / 10 : -100;
}
async function measureVoice(file: File): Promise<number> {
  const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await file.arrayBuffer());
  const mono = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) { const plane = audio.getChannelData(c); for (let i = 0; i < mono.length; i++) mono[i] += plane[i] / audio.numberOfChannels; }
  return speechLevel(mono, audio.sampleRate);
}

// «Минус 8» and «Track 3» are names of narrations as well, so there the length and the speech decide.
const AUDIO = /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i, VOICE_NAME = /voice|voise|озвуч|голос|narrat/i, TUNE_NAME = /музык|мелоди|минусовк|music|melody|tune|beat|phonk|фонк|instrumental/i;
const isAudio = (file: File) => file.type.startsWith('audio/') || AUDIO.test(file.name);
/** `night_drive.mp3` is read as `night drive`. */
export const readable = (name: string): string => name.replace(AUDIO, '').replace(/[_\s]+/g, ' ').trim().slice(0, 160) || 'Мелодия';
const soundIdOf = async (file: File) => 'sound-' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('');
/** The way to the file inside the folder that was chosen or dropped. */
const pathOf = (file: File) => (file.webkitRelativePath || file.name).replaceAll('\\', '/');
/** `Энергичный 1/Текст 3.mp3` lies among others with the same name, so its folder belongs to the name. The chosen folder itself says little about a file with a name of its own. */
export function voiceName(file: File): string {
  const way = pathOf(file).split('/'), name = readable(way[way.length - 1]), inside = way[way.length - 2];
  return inside && (way.length > 2 || /^\D{0,12}\d{1,3}$/.test(name)) ? `${readable(inside)} / ${name}`.slice(0, 160) : name;
}
/** What was put aside by the person stays aside. */
const ASIDE = /^(стар(ое|ые|ая)|old|архив|archive|брак|не то)$/i, MOST = 200;
const inOrder = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
export type Pile = { packs: File[]; words: File[]; /** `sure` by the name, by the words or because it was chosen alone. Otherwise only the length says so. */ voices: { file: File; seconds: number; sure: boolean }[]; tunes: File[]; problems: string[] };
/**
 * From a folder or several files take the narrations, their words and the tunes. Pictures and videos are not read at all. A song is longer than
 * a narration, so without a telling name the length decides; and what turns out to have no speech in it becomes a tune.
 */
export async function sortSetupFiles(files: readonly File[], lengthOf: (file: File) => Promise<number>, idOf: (file: File) => Promise<string> = soundIdOf): Promise<Pile> {
  const list = [...files].filter(f => !pathOf(f).split('/').slice(1, -1).some(part => ASIDE.test(part.trim()))).sort((a, b) => inOrder.compare(pathOf(a), pathOf(b)));
  const words = list.filter(f => /\.json$/i.test(f.name) && f.size < 1024 * 1024), sounds = list.filter(f => isAudio(f) && !isPack(f)), pile: Pile = { packs: list.filter(isPack), words, voices: [], tunes: [], problems: [] };
  const spoken = new Set((await Promise.all(words.map(async f => parseWordsFile(await f.text())?.sound))).filter(id => id !== undefined));
  for (const file of sounds.slice(0, MOST)) {
    let seconds: number;
    try { seconds = await lengthOf(file); } catch (error) { if ((error as Error)?.name === 'AbortError') throw error; pile.problems.push(`«${readable(file.name)}» не добавилась. ${messageOf(error)}`); continue; }
    const fits = seconds >= MIN_VOICE && seconds <= MAX_VOICE, named = VOICE_NAME.test(file.name) && !TUNE_NAME.test(file.name);
    const sure = named || sounds.length === 1 || fits && (VOICE_NAME.test(pathOf(file)) && !TUNE_NAME.test(file.name) || spoken.size > 0 && spoken.has(await idOf(file).catch(() => '')));
    // Another narration must never play under the narration, so nothing named like a voice becomes a tune by itself.
    if (sure || fits && !TUNE_NAME.test(file.name)) pile.voices.push({ file, seconds, sure }); else pile.tunes.push(file);
  }
  return pile;
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
type Report = (message: string) => void;
/** What came out of the chosen files. The note tells what was left out. */
export type Added = { kit: Kit; note?: string; /** How many narrations came in. */ voices?: number; /** The tunes that were chosen, also when one was in the list before. */ tunes?: Tune[] };
const checkVoice = (duration: number) => {
  if (duration > MAX_VOICE * 1.5) throw new Error(`Это похоже на мелодию: она длится ${Math.round(duration)} секунд. Сначала нужна озвучка, от ${MIN_VOICE} до ${MAX_VOICE} секунд. Мелодию можно выбрать вместе с ней.`);
  // 60,04 must not read as 60.
  const said = duration > MAX_VOICE ? Math.ceil(duration * 10) / 10 : Math.floor(duration * 10) / 10;
  if (duration < MIN_VOICE || duration > MAX_VOICE) throw new Error(`Озвучка должна быть от ${MIN_VOICE} до ${MAX_VOICE} секунд. Эта длится ${said.toLocaleString('ru-RU')}.`);
};
// Ask the browser not to clear the library when the disk runs low.
const keepForever = () => void globalThis.navigator?.storage?.persist?.().catch(() => {});

class NoSpeech extends Error {}
class FullList extends Error { constructor() { super(`Помещается ${MAX_VOICES} озвучки, остальные не взял. Убери лишние и добавь ещё раз.`); } }
/** In a full list a narration whose sound is gone from the browser gives its place to a new one, unless its own file is being added right now. Null when there is no place. */
const withRoom = (kit: Kit, id: string, kept: ReadonlySet<string>, coming: ReadonlySet<string>): Kit | null => {
  if (kit.voices.length < MAX_VOICES || kit.voices.some(v => v.soundId === id)) return kit;
  const lost = kit.voices.find(v => !kept.has(v.soundId) && !coming.has(v.soundId));
  return lost ? { ...kit, voices: kit.voices.filter(v => v !== lost) } : null;
};
const keptSounds = async () => new Set((await listSounds()).map(s => s.id));
/** What became of the words in the files. The only narration cannot be taken off the list, so its words have to come in a file of their own. */
function wordsNote(taken: readonly string[], kept: readonly string[], only: boolean): string {
  const of = (names: readonly string[]) => `${names.length > 1 ? 'озвучек' : 'озвучки'} ${names.slice(0, 2).map(name => `«${name}»`).join(', ')}${names.length > 2 ? ` и ещё ${names.length - 2}` : ''}`;
  const how = only ? 'Чтобы заменить их, нажми «Слова в файл» в браузере, где они верные, и добавь этот файл сюда.' : `Чтобы взять слова из файла, открой ${kept.length > 1 ? 'каждую' : 'озвучку'} на вкладке «Звук», нажми «Убрать из списка» и добавь файл ещё раз.`;
  return [taken.length ? `Слова ${of(taken)} взял из ${taken.length > 1 ? 'файлов' : 'файла'}.` : '', kept.length ? `У ${of(kept)} оставил прежние слова, в файле они другие. ${how}` : ''].filter(Boolean).join(' ');
}
/** Takes whatever was chosen: one file with everything, a folder, or many sounds at once. Narrations are kept with their words, and tunes that lie beside them are taken too. */
export async function addSetup(files: readonly File[], signal: AbortSignal, report: Report): Promise<Added> {
  report('Читаю файлы…');
  const pile = await sortSetupFiles(files, file => readSoundDuration(file, signal)), problems = [...pile.problems], tunes: { file: File; name: string }[] = pile.tunes.map(file => ({ file, name: readable(file.name) }));
  const voices: { file: File; name: string; seconds?: number; sure: boolean; words?: SubtitleWord[]; off?: true }[] = [];
  for (const pack of pile.packs) try {
    for (const { file, name, use, words, off } of await openVoicePack(pack, { signal, onProgress: (done, total) => report(`Открываю файл с озвучками: ${done} из ${total}`) })) {
      const seconds = use ? undefined : await readSoundDuration(file, signal).catch(() => 0);
      if (use === 'voice' || seconds && seconds >= MIN_VOICE && seconds <= MAX_VOICE) voices.push({ file, name, seconds, sure: use === 'voice', words, off }); else tunes.push({ file, name: readable(name) });
    }
  } catch (error) { signal.throwIfAborted(); problems.push(`«${pack.name}» не открылся. ${messageOf(error)}`); }
  voices.push(...pile.voices.map(v => ({ ...v, name: voiceName(v.file) })));
  // A file with words is meant to replace the words in the list. Those inside a pack only come along with the sounds.
  const meant = new Map<string, SubtitleWord[]>(), along = new Map<string, SubtitleWord[]>(), here = await keptSounds(), came = new Set<string>();
  for (const item of pile.words) { const said = parseWordsFile(await item.text()); if (said) meant.set(said.sound, said.words); }
  const fits = readKit().voices.some(v => here.has(v.soundId) && meant.has(v.soundId));
  if (!voices.length && !tunes.length && meant.size && !fits) throw new Error(problems[0] ?? 'Это слова к озвучке. Выбери их вместе с самой записью.');
  if (!voices.length && !fits && (!tunes.length || !readKit().voices.length)) throw new Error(problems[0] ?? (tunes.length ? 'Это только музыка. Сначала нужна озвучка, мелодию можно выбрать вместе с ней.' : files.some(f => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)) ? 'Здесь только видео, а нужна озвучка: MP3, WAV или M4A. Видео перетащи сюда, когда озвучка уже есть.' : 'Здесь нет озвучки. Нужен файл с озвучками, MP3, WAV или M4A.'));
  // Whoever adds the lost files again gets each narration back with its words, so those do not give way to a new one.
  const coming = new Set<string>(), ids = new Map<File, string>();
  if (readKit().voices.length + voices.length > MAX_VOICES) for (const { file } of voices) { const id = await soundIdOf(file); signal.throwIfAborted(); ids.set(file, id); coming.add(id); }
  let added = 0, failed = 0, skipped = 0, full = false;
  for (const [i, voice] of voices.entries()) {
    const say = (message: string) => report(voices.length > 1 ? `Озвучка ${i + 1} из ${voices.length}. ${message}` : message);
    if (full && !readKit().voices.some(v => v.soundId === ids.get(voice.file))) continue;
    say('Читаю…');
    try {
      const seconds = voice.seconds ?? await readSoundDuration(voice.file, signal);
      checkVoice(seconds);
      // Before the long work: is there a place at all?
      if (ids.size && !withRoom(readKit(), ids.get(voice.file)!, await keptSounds(), coming)) throw new FullList();
      const sound = await saveSound(voice.file, seconds, voice.name), known = readKit().voices.find(v => v.soundId === sound.id);
      if (known && voice.words) along.set(sound.id, voice.words);
      // What stands in the list was corrected by hand: a file that comes again only brings the sound back.
      await useVoice(sound, voice.file, known ? [] : pile.words, signal, say, known ?? voice, coming);
      here.add(sound.id); came.add(sound.id); added++; failed = 0;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof FullList) { problems.unshift(error.message); full = true; continue; }
      if (error instanceof NoSpeech && !voice.sure) { tunes.push({ file: voice.file, name: readable(voice.file.name) }); continue; }
      problems.push(voices.length > 1 ? `«${voice.name}» не добавилась. ${messageOf(error)}` : messageOf(error));
      // The model that hears the words does not load, or the storage is full: the others would fail alike.
      if (++failed >= 3) { skipped = voices.length - i - 1; break; }
    }
  }
  const told = () => { const more = problems.length - 1 + skipped; return more > 1 ? `${problems[0]} И ещё не добавилось: ${more}.` : problems.join(' ') || undefined; };
  if (!readKit().voices.length) throw new Error(told() ?? 'В этих файлах не слышно речи. Выбери озвучку.');
  if (tunes.length) { const { saved, problems: more } = await saveTunes(tunes, signal, report); problems.push(...more); writeKit(joinTunes(readKit(), saved)); }
  const taken: string[] = [], kept: string[] = [];
  for (const v of readKit().voices) {
    const words = here.has(v.soundId) ? meant.get(v.soundId) : undefined, other = along.get(v.soundId);
    if (words && (!voices.length || !sameWords(words, v.words))) { writeKit(withVoice(readKit(), { ...v, words })); came.add(v.soundId); taken.push(v.name); }
    else if (!words && other && !sameWords(other, v.words)) kept.push(v.name);
  }
  // Whoever speaks is gone from the browser: then what was just chosen speaks, even if it had been switched off.
  const kit = readKit();
  if (!speaking(kit.voices).some(v => here.has(v.soundId))) writeKit({ ...kit, voices: kit.voices.map(({ off, ...v }) => off && !came.has(v.soundId) ? { ...v, off } : v) });
  if (!added && !tunes.length && !taken.length && problems.length) throw new Error(told());
  // Whoever brings narrations wants to hear those: the voice of the site steps aside and stays in the list.
  const now = readKit().voices;
  if (added && now.some(v => !v.off && !ofSite(v)) && now.some(v => !v.off && ofSite(v))) writeKit({ ...readKit(), voices: now.map(v => ofSite(v) ? { ...v, off: true as const } : v) });
  return { kit: readKit(), voices: added, note: [told(), wordsNote(taken, kept, kit.voices.length < 2)].filter(Boolean).join(' ') || undefined };
}
const SITE = 'Голос сайта: ', ofSite = (voice: Pick<VoiceKit, 'name'>) => voice.name.startsWith(SITE);
/** Ready narrations and two tunes, so that the big button works without any file. */
export async function addSiteVoices(signal: AbortSignal, report: Report): Promise<Added> {
  report('Загружаю голос сайта…');
  const { makeSiteVoices } = await import('./site-voice'), made = await makeSiteVoices(signal, share => report(`Загружаю голос сайта: ${Math.round(share * 100)}%`));
  if (!made.length) throw new Error('Этот браузер не открыл голос сайта. Попробуй свежий Chrome или Edge.');
  let voices = 0;
  for (const { name, file, seconds, words } of made) try { await useVoice(await saveSound(file, seconds, SITE + name), file, [], signal, report, { name: SITE + name, words: suggestAccents(words) }); voices++; }
  catch (error) { if (!voices || !(error instanceof FullList)) throw error; break; }
  // Without a tune there is a reel all the same.
  if (!readKit().tunes.length) try {
    report('Загружаю музыку…');
    const { loadSiteTune, SITE_TUNES } = await import('../youtube/music-library'), tunes: { file: File; name: string }[] = [];
    for (const { id, name } of SITE_TUNES.filter(t => t.mood === 'fight').slice(0, 2)) tunes.push({ file: await loadSiteTune(id, signal), name });
    const { saved } = await saveTunes(tunes, signal, report); writeKit(joinTunes(readKit(), saved));
  } catch { signal.throwIfAborted(); }
  return { kit: readKit(), voices };
}
/** The tune the person listens to now stays the current one, the new ones stand after it. */
export const joinTunes = (kit: Kit, tunes: readonly Tune[]): Kit => ({ ...kit, tunes: [...kit.tunes, ...tunes.filter(t => !kit.tunes.some(x => x.soundId === t.soundId))].slice(0, MAX_TUNES) });
/** The person chose these files as background tunes. The first one becomes the current tune, unless they are for the long video: then the short one keeps its own. */
export async function addTunes(files: readonly File[], signal: AbortSignal, report: Report, aside = false): Promise<Added> {
  const sounds = files.filter(isAudio);
  if (!sounds.length) throw new Error('Нужен звуковой файл: MP3, WAV или M4A.');
  const { saved, problems, short } = await saveTunes(sounds.map(file => ({ file, name: readable(file.name) })), signal, report);
  if (!saved.length) throw new Error(problems[0] ?? (short ? `Мелодия слишком короткая. Нужно хотя бы ${MIN_TUNE} секунд.` : 'Это озвучка, она уже стоит. Выбери файл с музыкой.'));
  const kit = aside ? joinTunes(readKit(), saved) : [...saved].reverse().reduce(withTune, readKit());
  writeKit(kit);
  return { kit, note: problems[0], tunes: saved };
}
async function saveTunes(files: readonly { file: File; name: string }[], signal: AbortSignal, report: Report): Promise<{ saved: Tune[]; problems: string[]; short: boolean }> {
  const voices = new Set(readKit().voices.map(v => v.soundId)), saved: Tune[] = [], problems: string[] = [];
  let short = false;
  // A folder may hold hundreds of sounds: after enough tunes the rest is not even opened.
  for (const { file, name } of files.slice(0, 60)) {
    if (saved.length >= MAX_TUNES) break;
    report(`Добавляю мелодию «${name}»…`);
    try {
      const duration = await readSoundDuration(file, signal);
      signal.throwIfAborted();
      if (duration < MIN_TUNE) { short = true; continue; }
      const { id } = await saveSound(file, duration, name);
      if (!voices.has(id) && !saved.some(t => t.soundId === id)) saved.push({ soundId: id, name });
    } catch (error) { signal.throwIfAborted(); problems.push(`«${name}» не добавилась. ${messageOf(error)}`); }
  }
  signal.throwIfAborted();
  if (saved.length) keepForever();
  return { saved, problems, short };
}
/** Finds or recognises the words of a narration and puts it among those that take turns. `given` is what a file with everything said about it. */
export async function useVoice(sound: SavedSound, file: File, words: readonly File[], signal: AbortSignal, report: Report, given: { name?: string; words?: SubtitleWord[]; off?: true } = {}, coming: ReadonlySet<string> = new Set()): Promise<Kit> {
  checkVoice(sound.duration);
  const known = readKit().voices.find(v => v.soundId === sound.id);
  let list = given.words;
  for (const item of words) { const parsed = parseWordsFile(await item.text()); if (parsed?.sound === sound.id) list = parsed.words; }
  list ??= known?.words;
  if (!list) {
    report('Распознаю слова. В первый раз загрузится модель, 225 МБ…');
    const { transcribeVoice } = await import('../transcribe');
    const heard = await transcribeVoice(file, signal, report);
    // A narration has two or three words a second. A song gives now and then one.
    if (heard.length < Math.max(1, sound.duration * .5)) throw new NoSpeech('В этой озвучке не слышно речи. Проверь, тот ли файл выбран.');
    list = suggestAccents(tidyWords(createRecognizedSubtitles(sound.id, heard, undefined, readSubtitleDictionary()).words));
  }
  const level = known?.level ?? await measureVoice(file), kept = await keptSounds();
  signal.throwIfAborted();
  // The settings are read only now: during the long work the person may have changed them. One write puts the new one in the place of a lost one.
  const room = withRoom(readKit(), sound.id, kept, coming);
  if (!room) throw new FullList();
  const next = withVoice(room, { soundId: sound.id, name: given.name ?? sound.name, duration: sound.duration, level, words: list, ...(given.off ? { off: true as const } : {}) });
  writeKit(next);
  keepForever();
  return next;
}
/** Sounds of the library that can serve as the voice. */
export const voiceCandidates = async (): Promise<SavedSound[]> => { const tunes = new Set(readKit().tunes.map(t => t.soundId)); return (await listSounds()).filter(s => s.duration >= MIN_VOICE && s.duration <= MAX_VOICE && !tunes.has(s.id)); };
/** And those that can play in the background. */
export const tunesAmong = (sounds: readonly SavedSound[], kit: Pick<Kit, 'voices' | 'tunes'>): Tune[] => {
  const taken = new Set([...kit.voices, ...kit.tunes].map(s => s.soundId));
  return sounds.filter(s => s.duration >= MIN_TUNE && !taken.has(s.id)).map(s => ({ soundId: s.id, name: readable(s.name) }));
};
