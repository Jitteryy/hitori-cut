import { listSounds, loadSound, saveSound, type SavedSound } from '../sound-library';
import { readSoundDuration } from '../sound-metadata';
import { createRecognizedSubtitles, parseVoiceSubtitles, type SubtitleWord } from '../subtitles';
import { readSubtitleDictionary } from '../subtitle-dictionary';
import { DEFAULT_LOGO_OPACITY } from '../branding';
import type { FrameChoice } from './layout';
import { suggestAccents, tidyWords } from './captions';
import { createLoudness } from './gunfire';
import { BUILT_IN_PHRASES, isBuiltIn, MAX_PHRASE, MAX_PHRASES } from './titles';
import { DEFAULT_LOOK } from './plan';
import { DEFAULT_INVITE, DEFAULT_POST, MAX_POST, readInvite, type Invite } from './invite';

/** The words belong to one exact recording: the sound ID is a hash of the file. */
export type VoiceKit = { soundId: string; name: string; duration: number; /** Average level of the speech, in decibels. */ level: number; words: SubtitleWord[] };
export type Tune = { soundId: string; name: string };
/** How loud a track is: 1 is the automatic balance, 0 is silence, 2 the most. */
export type Track = { on: boolean; volume: number };
/** Everything the one button needs. Chosen once, kept in this browser. */
export type Kit = {
  /** The current voice first. Earlier ones keep their corrected words. */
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
const KEY = 'hitori-cut:auto-kit:v1', MAX_VOICES = 5, AUTO: Track = { on: true, volume: 1 };
export const MAX_TUNES = 8, MIN_TUNE = 15, MAX_TRACK = 2;
export const MIN_VOICE = 6, MAX_VOICE = 60, MIN_LOOK = .5, MAX_LOOK = 2.5;
export const EMPTY_KIT: Kit = { voices: [], tunes: [], music: AUTO, shots: AUTO, logoOpacity: DEFAULT_LOGO_OPACITY, frame: 'auto', effects: true, phrases: [...BUILT_IN_PHRASES], look: DEFAULT_LOOK, counter: true, invite: DEFAULT_INVITE, post: DEFAULT_POST };

const between = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const soundId = (value: unknown): value is string => typeof value === 'string' && /^sound-[a-f0-9]{64}$/.test(value);
const label = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 160) : '';
function parseVoice(value: unknown): VoiceKit | null {
  const v = value as Partial<VoiceKit> | null;
  if (!v || !soundId(v.soundId) || !label(v.name) || !between(v.duration, 1, 3600)) return null;
  try { return { soundId: v.soundId, name: label(v.name), duration: v.duration, level: between(v.level, -100, 0) ? v.level : -18, words: parseVoiceSubtitles({ soundId: v.soundId, words: v.words }).words }; }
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
export function readKit(store: KitStore | undefined = globalThis.localStorage): Kit {
  let raw: Record<string, unknown> = {};
  try { const value = JSON.parse(store?.getItem(KEY) ?? '{}'); if (value && typeof value === 'object') raw = value; } catch { /* Damaged settings start over; the sounds stay in the library. */ }
  const phrases = Array.isArray(raw.phrases) ? raw.phrases.filter((p): p is string => typeof p === 'string' && !!p.trim()).map(p => p.slice(0, MAX_PHRASE)).slice(0, MAX_PHRASES) : [];
  return {
    voices: (Array.isArray(raw.voices) ? raw.voices : []).slice(0, MAX_VOICES).flatMap(v => parseVoice(v) ?? []),
    // Earlier there was one tune, and it was kept in `music`.
    tunes: parseTunes(raw.tunes ?? [raw.music]), music: parseTrack(raw.music), shots: parseTrack(raw.shots),
    logoOpacity: between(raw.logoOpacity, 0, 1) ? raw.logoOpacity : EMPTY_KIT.logoOpacity,
    frame: raw.frame === 'fill' || raw.frame === 'whole' ? raw.frame : 'auto',
    effects: raw.effects !== false, phrases: phrases.length && !isBuiltIn(phrases) ? phrases : [...BUILT_IN_PHRASES],
    look: between(raw.look, MIN_LOOK, MAX_LOOK) ? raw.look : EMPTY_KIT.look,
    counter: raw.counter !== false, invite: readInvite(raw.invite), post: typeof raw.post === 'string' && raw.post.trim() ? raw.post.slice(0, MAX_POST) : DEFAULT_POST,
  };
}
export function writeKit(kit: Kit, store: KitStore | undefined = globalThis.localStorage): void {
  try { store?.setItem(KEY, JSON.stringify(kit)); }
  catch { throw new Error('Браузер не сохранил настройки автомонтажа. Проверь, что сайту разрешено хранить данные.'); }
}
export const withVoice = (kit: Kit, voice: VoiceKit): Kit => ({ ...kit, voices: [voice, ...kit.voices.filter(v => v.soundId !== voice.soundId)].slice(0, MAX_VOICES) });

/** The tune becomes the current one and is heard. */
export const withTune = (kit: Kit, tune: Tune): Kit => ({ ...kit, tunes: [tune, ...kit.tunes.filter(t => t.soundId !== tune.soundId)].slice(0, MAX_TUNES), music: { on: true, volume: kit.music.volume || 1 } });
/** Both volumes as the mix wants them: a track that is switched off is at zero. */
export const kitVolumes = ({ shots, music }: Pick<Kit, 'shots' | 'music'>): { shots: number; music: number } => ({ shots: shots.on ? shots.volume : 0, music: music.on ? music.volume : 0 });

/** Something of the setup is gone or was never chosen. The text says what exactly to do. */
export class KitProblem extends Error {}
export type KitFiles = { voice: VoiceKit; voiceFile: File; tune?: { file: File; name: string; soundId: string }; /** Tunes that are gone from the browser. The next one plays, or none. */ lost?: string[] };
/** Without the narration there is no reel. Without a tune there is one, so a lost tune only gives way to the next. */
export async function openKit(kit: Kit, load: (id: string) => Promise<File> = loadSound): Promise<KitFiles> {
  const voice = kit.voices[0];
  if (!voice) throw new KitProblem('Сначала выбери озвучку. Это нужно сделать один раз.');
  let voiceFile: File;
  try { voiceFile = await load(voice.soundId); }
  catch { throw new KitProblem(`Озвучки «${voice.name}» больше нет в браузере. Выбери этот файл ещё раз. Слова и настройки остались.`); }
  const lost: string[] = [];
  if (kit.music.on) for (const tune of kit.tunes) {
    try { return { voice, voiceFile, tune: { file: await load(tune.soundId), ...tune }, ...(lost.length ? { lost } : {}) }; }
    catch { lost.push(tune.name); }
  }
  return { voice, voiceFile, ...(lost.length ? { lost } : {}) };
}

const WORDS_FORMAT = 'hitori-cut-voice-words';
/** The checked words as a small file. It works without the speech model on another computer. */
export const wordsFile = (voice: VoiceKit): string => JSON.stringify({ format: WORDS_FORMAT, version: 1, sound: voice.soundId, name: voice.name, duration: voice.duration, words: voice.words }, null, 1);
export function parseWordsFile(text: string): { sound: string; words: SubtitleWord[] } | null {
  if (text.length > 1024 * 1024) return null;
  try {
    const value = JSON.parse(text);
    if (value?.format !== WORDS_FORMAT || !soundId(value.sound)) return null;
    return { sound: value.sound, words: parseVoiceSubtitles({ soundId: value.sound, words: value.words }).words };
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

const AUDIO = /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i, VOICE_NAME = /voice|voise|озвуч|голос|narrat/i;
const isAudio = (file: File) => file.type.startsWith('audio/') || AUDIO.test(file.name);
/** `night_drive.mp3` is read as `night drive`. */
export const readable = (name: string): string => name.replace(AUDIO, '').replace(/[_\s]+/g, ' ').trim().slice(0, 160) || 'Мелодия';
const soundIdOf = async (file: File) => 'sound-' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('');
/** From a folder or several files take the narration, its words and the tunes. Pictures and videos are not read at all. */
export async function pickSetupFiles(files: readonly File[], idOf: (file: File) => Promise<string> = soundIdOf): Promise<{ voice: File | null; words: File[]; tunes: File[] }> {
  const sounds = files.filter(isAudio), named = sounds.filter(f => VOICE_NAME.test(f.name)), words = files.filter(f => /\.json$/i.test(f.name) && f.size < 1024 * 1024);
  let voice: File | null = null;
  if (sounds.length > 1 && words.length) {
    const spoken = new Set((await Promise.all(words.map(async f => parseWordsFile(await f.text())?.sound))).filter(id => id !== undefined));
    // The words know their recording. One with the right name is most likely the one, so the big songs are rarely read.
    if (spoken.size) for (const file of [...named, ...sounds.filter(f => !named.includes(f))].slice(0, 30)) if (file.size < 60e6 && spoken.has(await idOf(file).catch(() => ''))) { voice = file; break; }
  }
  voice ??= named[0] ?? (sounds.length === 1 ? sounds[0] : null);
  // Another narration must never play under the narration, so nothing named like a voice becomes a tune by itself.
  return { voice, words, tunes: sounds.filter(f => f !== voice && !named.includes(f)) };
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
type Report = (message: string) => void;
/** What came out of the chosen files. The note tells what was left out. */
export type Added = { kit: Kit; note?: string; /** The tunes that were chosen, also when one was in the list before. */ tunes?: Tune[] };
const checkVoice = (duration: number) => {
  if (duration > MAX_VOICE * 1.5) throw new Error(`Это похоже на мелодию: она длится ${Math.round(duration)} секунд. Сначала нужна озвучка, от ${MIN_VOICE} до ${MAX_VOICE} секунд. Мелодию можно выбрать вместе с ней.`);
  if (duration < MIN_VOICE || duration > MAX_VOICE) throw new Error(`Озвучка должна быть от ${MIN_VOICE} до ${MAX_VOICE} секунд. Эта длится ${Math.round(duration)}.`);
};
// Ask the browser not to clear the library when the disk runs low.
const keepForever = () => void globalThis.navigator?.storage?.persist?.().catch(() => {});

/** Saves the voice, finds or recognises its words, and makes it the current one. Tunes that were chosen with it are taken too. */
export async function addSetup(files: readonly File[], signal: AbortSignal, report: Report): Promise<Added> {
  const { voice: file, words, tunes } = await pickSetupFiles(files);
  if (!file) throw new Error(files.some(isAudio) ? 'Не понимаю, где озвучка. Выбери её одну или назови файл «voice».' : 'Здесь нет озвучки. Нужен звуковой файл: MP3, WAV или M4A.');
  report('Читаю озвучку…');
  const duration = await readSoundDuration(file, signal);
  signal.throwIfAborted();
  checkVoice(duration);
  const kit = await useVoice(await saveSound(file, duration, file.name.replace(/\.[^.]+$/, '')), file, words, signal, report);
  if (!tunes.length) return { kit };
  const { saved, problems } = await saveTunes(tunes, signal, report), all = joinTunes(readKit(), saved);
  writeKit(all);
  return { kit: all, note: problems[0] };
}
/** The tune the person listens to now stays the current one, the new ones stand after it. */
export const joinTunes = (kit: Kit, tunes: readonly Tune[]): Kit => ({ ...kit, tunes: [...kit.tunes, ...tunes.filter(t => !kit.tunes.some(x => x.soundId === t.soundId))].slice(0, MAX_TUNES) });
/** The person chose these files as background tunes. The first one becomes the current tune, unless they are for the long video: then the short one keeps its own. */
export async function addTunes(files: readonly File[], signal: AbortSignal, report: Report, aside = false): Promise<Added> {
  const sounds = files.filter(isAudio);
  if (!sounds.length) throw new Error('Нужен звуковой файл: MP3, WAV или M4A.');
  const { saved, problems, short } = await saveTunes(sounds, signal, report);
  if (!saved.length) throw new Error(problems[0] ?? (short ? `Мелодия слишком короткая. Нужно хотя бы ${MIN_TUNE} секунд.` : 'Это озвучка, она уже стоит. Выбери файл с музыкой.'));
  const kit = aside ? joinTunes(readKit(), saved) : [...saved].reverse().reduce(withTune, readKit());
  writeKit(kit);
  return { kit, note: problems[0], tunes: saved };
}
async function saveTunes(files: readonly File[], signal: AbortSignal, report: Report): Promise<{ saved: Tune[]; problems: string[]; short: boolean }> {
  const voices = new Set(readKit().voices.map(v => v.soundId)), saved: Tune[] = [], problems: string[] = [];
  let short = false;
  // A folder may hold hundreds of sounds: after enough tunes the rest is not even opened.
  for (const file of files.slice(0, 60)) {
    if (saved.length >= MAX_TUNES) break;
    const name = readable(file.name);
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
export async function useVoice(sound: SavedSound, file: File, words: readonly File[], signal: AbortSignal, report: Report): Promise<Kit> {
  checkVoice(sound.duration);
  const kit = readKit(), known = kit.voices.find(v => v.soundId === sound.id);
  let list: SubtitleWord[] | undefined;
  for (const item of words) { const parsed = parseWordsFile(await item.text()); if (parsed?.sound === sound.id) list = parsed.words; }
  list ??= known?.words;
  if (!list) {
    report('Распознаю слова. В первый раз загрузится модель, 225 МБ…');
    const { transcribeVoice } = await import('../transcribe');
    const heard = await transcribeVoice(file, signal, report);
    if (!heard.length) throw new Error('В этой озвучке не слышно речи. Проверь, тот ли файл выбран.');
    list = suggestAccents(tidyWords(createRecognizedSubtitles(sound.id, heard, undefined, readSubtitleDictionary()).words));
  }
  signal.throwIfAborted();
  const next = withVoice(readKit(), { soundId: sound.id, name: sound.name, duration: sound.duration, level: known?.level ?? await measureVoice(file), words: list });
  signal.throwIfAborted();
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
