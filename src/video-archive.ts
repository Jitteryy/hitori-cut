export type ArchivedVideo = {
  id: string;
  name: string;
  size: number;
  duration: number;
  savedAt: number;
};

/** Without the extension and without the date that the montage puts before the caption: it stands below anyway. */
export const videoTitle = (name: string) => { const bare = name.replace(/\.(mp4|webm|mov|m4v|mkv)$/i, ''); return bare.replace(/^\p{L}+ \d\d\.\d\d\.\d{4} \d\d-\d\d-\d\d /u, '') || bare; };
const names = new Intl.Collator('ru', {numeric: true, sensitivity: 'base'});
/** By what the person reads: the hidden date would sort the reels by the day of the month. */
export const byTitle = (a: Pick<ArchivedVideo, 'name'>, b: Pick<ArchivedVideo, 'name'>) => names.compare(videoTitle(a.name), videoTitle(b.name));

const META = 'videos';
const BLOBS = 'blobs';
const GiB = 1024 ** 3;
const maxVideos = 200;
const maxTotalBytes = 4 * GiB;

class ArchiveError extends Error {}

function friendly(error: unknown): Error {
  if (error instanceof ArchiveError) return error;
  const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
  if (name === 'QuotaExceededError') return new Error('Недостаточно места для видео. Освободите место или удалите ненужное видео из архива.');
  if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'NotAllowedError') {
    return new Error('Архив недоступен. Разрешите браузеру сохранять данные сайта.');
  }
  return new Error('Не удалось открыть или изменить архив видео. Попробуйте ещё раз.');
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) throw new ArchiveError('Браузер не поддерживает локальный архив видео.');
    const request = indexedDB.open('hitori-cut-video-archive', 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new ArchiveError('Архив заблокирован. Закройте другие вкладки приложения и повторите попытку.'));
    };
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      // Insertion order provides a stable tie-break when saves share a timestamp.
      db.createObjectStore(META, { autoIncrement: true }).createIndex('id', 'id', { unique: true });
      db.createObjectStore(BLOBS);
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

async function transaction<T>(stores: string[], mode: IDBTransactionMode,
  run: (tx: IDBTransaction, done: (result: T) => void, abort: (error: unknown) => void) => void,
): Promise<T> {
  let db: IDBDatabase | undefined;
  try {
    db = await openDatabase();
    const tx = db.transaction(stores, mode);
    return await new Promise<T>((resolve, reject) => {
      let value: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(failure ?? tx.error);
      const abort = (error: unknown) => { failure = error; tx.abort(); };
      try { run(tx, result => { value = result; }, abort); }
      catch (error) { abort(error); }
    });
  } catch (error) { throw friendly(error); }
  finally { db?.close(); }
}

export function listVideos(): Promise<ArchivedVideo[]> {
  return transaction([META], 'readonly', (tx, done) => {
    const req = tx.objectStore(META).getAll();
    req.onsuccess = () => done((req.result as ArchivedVideo[]).reverse().sort((a, b) => b.savedAt - a.savedAt));
  });
}

/** With `instead` the copy with this ID gets the new file and keeps its ID and its place; if it is gone, a new copy is saved. */
export async function saveVideo(blob: Blob, name: string, duration: number, instead?: string): Promise<ArchivedVideo> {
  if (!(blob instanceof Blob) || !Number.isSafeInteger(blob.size) || blob.size <= 0) throw new ArchiveError('Выберите непустой видеофайл.');
  if (blob.size > GiB) throw new ArchiveError('Размер одного видео не должен превышать 1 ГиБ.');
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 255 || /[\x00-\x1f\x7f]/.test(name)) {
    throw new ArchiveError('Введите название видео длиной до 255 символов без управляющих знаков.');
  }
  if (!Number.isFinite(duration) || duration <= 0 || duration > 24 * 3600) throw new ArchiveError('Длительность видео должна быть больше нуля и не превышать 24 часа.');

  return transaction([META, BLOBS], 'readwrite', (tx, done, abort) => {
    const meta = tx.objectStore(META);
    const old = instead ? meta.index('id').openCursor(instead) : null, req = meta.getAll();
    req.onsuccess = () => {
      // Check limits inside the write transaction so parallel saves cannot both claim the same space.
      try {
        const existing = (req.result as ArchivedVideo[]).filter(video => video.id !== instead), cursor = old?.result;
        if (existing.length >= maxVideos || existing.reduce((sum, video) => sum + video.size, blob.size) > maxTotalBytes) {
          throw new ArchiveError('Архив заполнен (до 200 видео и 4 ГиБ). Удалите ненужное видео и повторите попытку.');
        }
        if (cursor) {
          const video: ArchivedVideo = { ...cursor.value, size: blob.size, duration };
          cursor.update(video);
          tx.objectStore(BLOBS).put(blob, video.id);
          done(video);
          return;
        }
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
        const video = { id, name: name.trim(), size: blob.size, duration, savedAt: Date.now() };
        meta.add(video);
        tx.objectStore(BLOBS).add(blob, id);
        done(video);
      } catch (error) { abort(error); }
    };
  });
}

function checkId(id: string) {
  if (typeof id !== 'string' || !id || id.length > 128) throw new ArchiveError('Некорректный идентификатор видео.');
}

export async function loadVideo(id: string): Promise<Blob> {
  checkId(id);
  return transaction([BLOBS], 'readonly', (tx, done, abort) => {
    const req = tx.objectStore(BLOBS).get(id);
    req.onsuccess = () => {
      if (req.result instanceof Blob) done(req.result);
      else abort(new ArchiveError('Видео не найдено в архиве.'));
    };
  });
}

export async function deleteVideo(id: string): Promise<void> {
  checkId(id);
  return transaction([META, BLOBS], 'readwrite', (tx, done, abort) => {
    const meta = tx.objectStore(META);
    const req = meta.index('id').getKey(id);
    req.onsuccess = () => {
      try {
        if (req.result !== undefined) meta.delete(req.result);
        tx.objectStore(BLOBS).delete(id);
        done();
      } catch (error) { abort(error); }
    };
  });
}
