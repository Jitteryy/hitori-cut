import { createSoundBackup, readSoundBackup, type BackupProgress, type BackupTrack } from '../sound-backup';
import { listSounds, loadSound, type SavedSound } from '../sound-library';
import { parseVoiceSubtitles, type SubtitleWord } from '../subtitles';

/**
 * Everything that is heard in the reels as one file: the narrations with their checked words and the tunes. It is an ordinary
 * copy of the sound library, so the library can restore it too; what each sound is for stands beside its name.
 */
export const PACK_TYPE = '.hitori-sounds';
export const isPack = (file: Pick<File, 'name'>): boolean => file.name.toLowerCase().endsWith(PACK_TYPE);
type Row = [start: number, end: number, text: string, accent?: 1];
type Part = { use: 'voice' | 'tune'; words?: Row[]; off?: true };
/** `use` is missing in a plain copy of the library. */
export type Packed = { file: File; name: string; use?: Part['use']; words?: SubtitleWord[]; off?: true };
export type Speaker = { soundId: string; name: string; words: readonly SubtitleWord[]; off?: true };

const short = (seconds: number) => Math.round(seconds * 1000) / 1000;
const rows = (words: readonly SubtitleWord[]): Row[] => words.map(w => [short(w.start), short(w.end), w.text, ...(w.accent ? [1] as const : [])] as Row);
/** The same for whoever reads them: a file keeps the times only to a thousandth of a second. */
export const sameWords = (a: readonly SubtitleWord[], b: readonly SubtitleWord[]): boolean => JSON.stringify(rows(a)) === JSON.stringify(rows(b));
/** An earlier version could move a very short word into the one before it. Such words are moved apart, or the whole narration would lose its corrections. */
export function apart(words: unknown): unknown {
  let end = 0;
  return Array.isArray(words) ? words.map(w => { const next = w && w.start < end && w.end > end ? { ...w, start: end } : w; end = next?.end ?? end; return next; }) : words;
}
/** Damaged words are only lost: the page then listens to the recording itself. */
function read(track: BackupTrack): Packed {
  const { use, words, off } = track.entry as BackupTrack['entry'] & Partial<Part>, plain: Packed = { file: track.file, name: track.entry.name };
  if (use === 'tune') return { ...plain, use };
  if (use !== 'voice') return plain;
  try {
    const list = (words as Row[]).map(([start, end, text, accent]) => ({ start, end, text, ...(accent ? { accent: true } : {}) }));
    return { ...plain, use, words: parseVoiceSubtitles({ soundId: 'sound-' + track.entry.sha256, words: apart(list) }).words, ...(off === true ? { off } : {}) };
  } catch { return { ...plain, use, ...(off === true ? { off } : {}) }; }
}

/** The files go in byte for byte. Sounds that are gone from the browser are left out. */
export async function createVoicePack(kit: { voices: readonly Speaker[]; tunes: readonly { soundId: string; name: string }[] }, options: { sounds?: readonly SavedSound[]; load?: (id: string) => Promise<File>; signal?: AbortSignal; onProgress?: BackupProgress } = {}): Promise<Blob> {
  const saved = new Map((options.sounds ?? await listSounds()).map(s => [s.id, s])), parts = new Map<string, Part>(), list: SavedSound[] = [];
  const take = (id: string, name: string, part: Part) => { const sound = saved.get(id); if (sound && !parts.has(id)) { parts.set(id, part); list.push({ ...sound, name }); } };
  for (const v of kit.voices) take(v.soundId, v.name, { use: 'voice', words: rows(v.words), ...(v.off ? { off: true } : {}) });
  for (const t of kit.tunes) take(t.soundId, t.name, { use: 'tune' });
  if (!list.length) throw new Error('В браузере не осталось ни одной озвучки. Добавь их ещё раз.');
  return createSoundBackup(list, options.load ?? loadSound, { signal: options.signal, onProgress: options.onProgress, about: sound => parts.get(sound.id)! });
}
/** Every sound is checked before anything is kept. */
export async function openVoicePack(file: Blob, options: { signal?: AbortSignal; onProgress?: BackupProgress } = {}): Promise<Packed[]> {
  return (await readSoundBackup(file, options)).map(read);
}
