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
/** Everything the one button needs. Chosen once, kept in this browser. */
export type Kit = {
  /** The current voice first. Earlier ones keep their corrected words. */
  voices: VoiceKit[];
  music: { soundId: string; name: string; volume: number } | null;
  logoOpacity: number; frame: FrameChoice; gameVolume: number | 'auto'; effects: boolean; phrases: string[];
  /** Seconds the enemy is seen before the first shot. */
  look: number;
  /** The number of kills on the picture, the invitation at the end, and the text to publish with the video. */
  counter: boolean; invite: Invite; post: string;
};
export type KitStore = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'hitori-cut:auto-kit:v1', MAX_VOICES = 5;
export const MIN_VOICE = 6, MAX_VOICE = 60, MIN_LOOK = .5, MAX_LOOK = 2.5;
export const EMPTY_KIT: Kit = { voices: [], music: null, logoOpacity: DEFAULT_LOGO_OPACITY, frame: 'auto', gameVolume: 'auto', effects: true, phrases: [...BUILT_IN_PHRASES], look: DEFAULT_LOOK, counter: true, invite: DEFAULT_INVITE, post: DEFAULT_POST };

const between = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const soundId = (value: unknown): value is string => typeof value === 'string' && /^sound-[a-f0-9]{64}$/.test(value);
const label = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 160) : '';
function parseVoice(value: unknown): VoiceKit | null {
  const v = value as Partial<VoiceKit> | null;
  if (!v || !soundId(v.soundId) || !label(v.name) || !between(v.duration, 1, 3600)) return null;
  try { return { soundId: v.soundId, name: label(v.name), duration: v.duration, level: between(v.level, -100, 0) ? v.level : -18, words: parseVoiceSubtitles({ soundId: v.soundId, words: v.words }).words }; }
  catch { return null; }
}
export function readKit(store: KitStore | undefined = globalThis.localStorage): Kit {
  let raw: Record<string, unknown> = {};
  try { const value = JSON.parse(store?.getItem(KEY) ?? '{}'); if (value && typeof value === 'object') raw = value; } catch { /* Damaged settings start over; the sounds stay in the library. */ }
  const music = raw.music as Kit['music'], phrases = Array.isArray(raw.phrases) ? raw.phrases.filter((p): p is string => typeof p === 'string' && !!p.trim()).map(p => p.slice(0, MAX_PHRASE)).slice(0, MAX_PHRASES) : [];
  return {
    voices: (Array.isArray(raw.voices) ? raw.voices : []).slice(0, MAX_VOICES).flatMap(v => parseVoice(v) ?? []),
    music: music && soundId(music.soundId) && label(music.name) && between(music.volume, 0, 1) ? { soundId: music.soundId, name: label(music.name), volume: music.volume } : null,
    logoOpacity: between(raw.logoOpacity, 0, 1) ? raw.logoOpacity : EMPTY_KIT.logoOpacity,
    frame: raw.frame === 'fill' || raw.frame === 'whole' ? raw.frame : 'auto',
    gameVolume: between(raw.gameVolume, 0, 1) ? raw.gameVolume : 'auto',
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

/** Something of the setup is gone or was never chosen. The text says what exactly to do. */
export class KitProblem extends Error {}
export type KitFiles = { voice: VoiceKit; voiceFile: File; musicFile?: File };
export async function openKit(kit: Kit, load: (id: string) => Promise<File> = loadSound): Promise<KitFiles> {
  const voice = kit.voices[0];
  if (!voice) throw new KitProblem('Сначала выбери озвучку. Это нужно сделать один раз.');
  let voiceFile: File, musicFile: File | undefined;
  try { voiceFile = await load(voice.soundId); }
  catch { throw new KitProblem(`Озвучки «${voice.name}» больше нет в браузере. Выбери этот файл ещё раз. Слова и настройки остались.`); }
  if (kit.music) try { musicFile = await load(kit.music.soundId); } catch { throw new KitProblem(`Фоновой музыки «${kit.music.name}» больше нет в «Твоих звуках». Добавь её снова или убери в настройках автомонтажа.`); }
  return { voice, voiceFile, musicFile };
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

const isAudio = (file: File) => file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(file.name);
/** From a folder or several files take the narration and its words. Pictures and videos are not read at all. */
export function pickSetupFiles(files: readonly File[]): { voice: File | null; words: File[] } {
  const sounds = files.filter(isAudio), named = sounds.find(f => /voice|voise|озвуч|голос|narrat/i.test(f.name));
  return { voice: named ?? (sounds.length === 1 ? sounds[0] : null), words: files.filter(f => /\.json$/i.test(f.name) && f.size < 1024 * 1024) };
}

/** Saves the voice, finds or recognises its words, and makes it the current one. */
export async function addVoice(files: readonly File[], signal: AbortSignal, report: (message: string) => void): Promise<Kit> {
  const { voice: file, words } = pickSetupFiles(files);
  if (!file) throw new Error(files.some(isAudio) ? 'Здесь несколько звуков. Выбери один файл с озвучкой.' : 'Здесь нет озвучки. Нужен звуковой файл: MP3, WAV или M4A.');
  report('Читаю озвучку…');
  const duration = await readSoundDuration(file, signal);
  signal.throwIfAborted();
  return useVoice(await saveSound(file, duration, file.name.replace(/\.[^.]+$/, '')), file, words, signal, report);
}
export async function useVoice(sound: SavedSound, file: File, words: readonly File[], signal: AbortSignal, report: (message: string) => void): Promise<Kit> {
  if (sound.duration < MIN_VOICE || sound.duration > MAX_VOICE) throw new Error(`Озвучка должна быть от ${MIN_VOICE} до ${MAX_VOICE} секунд. Эта длится ${Math.round(sound.duration)}.`);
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
  // Ask the browser not to clear the library when the disk runs low.
  void navigator.storage?.persist?.().catch(() => {});
  return next;
}
/** Sounds of the library that can serve as the voice. */
export const voiceCandidates = async (): Promise<SavedSound[]> => (await listSounds()).filter(s => s.duration >= MIN_VOICE && s.duration <= MAX_VOICE);
