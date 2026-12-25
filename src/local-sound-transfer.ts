import {SOUND_BACKUP_LIMIT} from './sound-backup';
import {senderOrigin} from './local-sound-pack';

export function trustedNavigation(referrer: string, topLevel: boolean) {
  if (!topLevel) return false;
  try {
    const url = new URL(referrer);
    return url.origin === senderOrigin && !url.username && !url.password && !url.search && !url.hash &&
      (url.pathname === '/' || url.pathname.startsWith('/start/'));
  } catch { return false; }
}

export const localRequest = {mode:'cors', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', cache:'no-store'} as const;

export async function boundedBackup(response: Response) {
  const length = response.headers.get('Content-Length') ?? '';
  const size = Number(length);
  if (!response.ok || !response.body || !/^\d+$/.test(length) || !Number.isSafeInteger(size) || size <= 0 || size > SOUND_BACKUP_LIMIT) {
    await response.body?.cancel();
    throw new Error('Invalid response');
  }
  const reader = response.body.getReader();
  let received = 0;
  const parts: BlobPart[] = [];
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > size) { await reader.cancel(); throw new Error('Invalid size'); }
      parts.push(value);
    }
    if (received !== size) throw new Error('Incomplete response');
    return new Blob(parts);
  } finally { reader.releaseLock(); }
}
