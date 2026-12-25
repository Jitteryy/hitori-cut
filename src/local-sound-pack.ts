import {readSoundBackup, SOUND_BACKUP_LIMIT} from './sound-backup';
import {listSounds, saveSound, SOUND_LIBRARY_LIMITS} from './sound-library';
import {readSoundDuration} from './sound-metadata';

export const senderOrigin = 'http://127.0.0.1:18789';
export function fragmentToken(hash: string) {
  return /^#[a-f0-9]{64}$/.test(hash) && hash.length === 65 ? hash.slice(1) : null;
}

// null means ignore silently; an authenticated but invalid payload gets a generic error.
export function incomingPack(event: MessageEvent, opened: Window | null, token: string | null) {
  if (!opened || !token || event.source !== opened || event.origin !== senderOrigin) return null;
  const data = event.data;
  if (!data || data.type !== 'hitori-local-sound-pack-v1' || data.token !== token) return null;
  return {backup: data.backup instanceof Blob && data.backup.size > 0 && data.backup.size <= SOUND_BACKUP_LIMIT
    ? data.backup as Blob : null};
}

/** A copy begins with the newest sound, as the list does. The library puts the sound saved last at the top, so the copy is saved from its end. */
export const savingOrder = <T,>(tracks: readonly T[]): T[] => [...tracks].reverse();

export async function restoreLocalPack(backup: Blob, library = {listSounds, saveSound, readSoundDuration}) {
  const tracks = await readSoundBackup(backup);
  const existing = await library.listSounds();
  const ids = new Set(existing.map(sound => sound.id));
  const fresh = savingOrder(tracks.filter(({entry}) => {
    const id = `sound-${entry.sha256}`;
    if (ids.has(id)) return false;
    ids.add(id);
    return true;
  }));
  const bytes = existing.reduce((n, sound) => n + sound.size, 0) + fresh.reduce((n, track) => n + track.file.size, 0);
  if (bytes > SOUND_LIBRARY_LIMITS.totalBytes || existing.length + fresh.length > SOUND_LIBRARY_LIMITS.tracks) throw new Error('Capacity exceeded');
  const durations: number[] = [];
  for (const {file} of fresh) durations.push(await library.readSoundDuration(file));
  for (const [i, {file, entry}] of fresh.entries()) await library.saveSound(file, durations[i], entry.name);
  return {added: fresh.length, duplicates: tracks.length - fresh.length};
}
