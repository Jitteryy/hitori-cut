export interface SavedSound {
  id: string;
  name: string;
  fileName: string;
  type: string;
  size: number;
  duration: number;
  createdAt: number;
}

export const SOUND_LIBRARY_LIMITS = Object.freeze({
  fileBytes: 150 * 1024 * 1024,
  totalBytes: 500 * 1024 * 1024,
  tracks: 100,
  nameLength: 160,
  fileNameLength: 255,
  duration: 3600,
});

interface StoredSound extends SavedSound { hash: string }
export interface SoundLibraryOptions {
  indexedDB?: IDBFactory | null;
  databaseName?: string;
  digest?: (bytes: ArrayBuffer) => Promise<ArrayBuffer>;
}

const METADATA = 'sounds';
const BLOBS = 'blobs';

function storageError(error: unknown): Error {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
  if (name === 'QuotaExceededError') {
    return new Error('Недостаточно места для аудиотеки. Удалите ненужные треки или освободите место на устройстве.');
  }
  if (name === 'SecurityError' || name === 'NotAllowedError' || name === 'InvalidStateError') {
    return new Error('Локальная аудиотека недоступна. Разрешите хранение данных в браузере.');
  }
  if (error instanceof Error && error.name === 'Error') return error;
  return new Error('Не удалось прочитать или сохранить локальную аудиотеку. Попробуйте ещё раз.');
}

function publicSound(sound: StoredSound): SavedSound {
  const { id, name, fileName, type, size, duration, createdAt } = sound;
  return { id, name, fileName, type, size, duration, createdAt };
}

function validName(name: string): string {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > SOUND_LIBRARY_LIMITS.nameLength || /[\x00-\x1f\x7f]/.test(name)) {
    throw new Error(`Название трека должно содержать от 1 до ${SOUND_LIBRARY_LIMITS.nameLength} символов без управляющих знаков.`);
  }
  return name.trim();
}

function validId(id: string): void {
  if (typeof id !== 'string' || !id || id.length > 128) throw new Error('Некорректный идентификатор трека.');
}

const TYPES = new Map([['mp3', 'audio/mpeg'], ['wav', 'audio/wav'], ['m4a', 'audio/mp4'], ['ogg', 'audio/ogg'], ['opus', 'audio/ogg'], ['aac', 'audio/aac'], ['flac', 'audio/flac']]);
/**
 * The audio type of a saved file, browsers name the same file differently:
 * its own without parameters, one by its name, or plain bytes, which a player still recognises.
 */
export function soundType(type: string, fileName: string): string {
  return /^audio\/[\w.-]+(?=\s*(?:;|$))/i.exec(type)?.[0] ?? TYPES.get(/\.([a-z0-9]+)$/i.exec(fileName)?.[1].toLowerCase() ?? '') ?? 'application/octet-stream';
}

/** The factory allows isolated databases and deterministic hashing in storage tests. */
export function createSoundLibrary(options: SoundLibraryOptions = {}) {
  let database: IDBDatabase | undefined;
  let opening: Promise<IDBDatabase> | undefined;

  function openDatabase(): Promise<IDBDatabase> {
    if (database) return Promise.resolve(database);
    if (opening) return opening;
    const attempt = new Promise<IDBDatabase>((resolve, reject) => {
      let settled = false;
      try {
        const factory = options.indexedDB === undefined ? globalThis.indexedDB : options.indexedDB;
        if (!factory) throw new Error('Локальная аудиотека недоступна: браузер не поддерживает IndexedDB.');
        const request = factory.open(options.databaseName ?? 'hitori-cut-sound-library', 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          const sounds = db.createObjectStore(METADATA, { keyPath: 'id' });
          sounds.createIndex('hash', 'hash', { unique: true });
          db.createObjectStore(BLOBS);
        };
        request.onerror = () => {
          settled = true;
          reject(storageError(request.error));
        };
        request.onblocked = () => {
          settled = true;
          reject(new Error('Аудиотека заблокирована другой вкладкой. Закройте остальные вкладки приложения и повторите попытку.'));
        };
        request.onsuccess = () => {
          const db = request.result;
          // A blocked request can finish after its caller has already received an error.
          if (settled) { db.close(); return; }
          database = db;
          db.onversionchange = () => {
            db.close();
            if (database === db) database = undefined;
          };
          db.onclose = () => { if (database === db) database = undefined; };
          resolve(db);
        };
      } catch (error) {
        reject(storageError(error));
      }
    });
    opening = attempt;
    void attempt.then(
      () => { if (opening === attempt) opening = undefined; },
      () => { if (opening === attempt) opening = undefined; },
    );
    return attempt;
  }

  async function transaction<T>(
    stores: string[],
    mode: IDBTransactionMode,
    run: (tx: IDBTransaction, result: (value: T) => void, fail: (error: unknown) => void) => void,
  ): Promise<T> {
    const db = await openDatabase();
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try { tx = db.transaction(stores, mode); }
      catch (error) { reject(storageError(error)); return; }
      let value: T;
      let failure: Error | undefined;
      // Request success is not commit success: quota and abort errors may arrive later.
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(failure ?? storageError(tx.error));
      tx.onerror = () => { /* The default action aborts the transaction. */ };
      const fail = (error: unknown) => {
        failure = storageError(error);
        try { tx.abort(); } catch { reject(failure); }
      };
      try { run(tx, (result) => { value = result; }, fail); }
      catch (error) { fail(error); }
    });
  }

  async function listSounds(): Promise<SavedSound[]> {
    return transaction([METADATA], 'readonly', (tx, result) => {
      const request = tx.objectStore(METADATA).getAll();
      request.onsuccess = () => {
        const sounds = request.result as StoredSound[];
        result(sounds.map(publicSound).sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)));
      };
    });
  }

  async function saveSound(file: File, duration: number, initialName?: string): Promise<SavedSound> {
    if (!Number.isFinite(duration) || duration <= 0 || duration > SOUND_LIBRARY_LIMITS.duration) {
      throw new Error('Длительность трека должна быть больше 0 и не превышать 3600 секунд.');
    }
    // Do not use instanceof File: callers may provide a File from another window.
    if (!file || typeof file.arrayBuffer !== 'function' || !Number.isSafeInteger(file.size) || file.size <= 0) {
      throw new Error('Выберите непустой аудиофайл.');
    }
    if (file.size > SOUND_LIBRARY_LIMITS.fileBytes) throw new Error('Размер одного трека не должен превышать 150 МиБ.');
    if (typeof file.name !== 'string' || !file.name.trim() || file.name.length > SOUND_LIBRARY_LIMITS.fileNameLength || /[\x00-\x1f\x7f]/.test(file.name)) {
      throw new Error('Имя файла должно содержать от 1 до 255 символов без управляющих знаков.');
    }
    if (typeof file.type !== 'string' || file.type.length > 255) throw new Error('Некорректный тип файла.');
    // Backup restore may supply a saved display name, but only for a newly added record.
    // The duplicate branch below always returns existing metadata unchanged.
    const name = validName(initialName===undefined?file.name.trim().slice(0, SOUND_LIBRARY_LIMITS.nameLength):initialName);
    let hash: string;
    try {
      // The buffer is scoped to this await and is never retained in the library or database.
      const digest = options.digest ?? ((bytes: ArrayBuffer) => {
        if (!globalThis.crypto?.subtle) throw new Error('Не удалось сохранить трек: SHA-256 недоступен. Откройте приложение по HTTPS или на localhost.');
        return globalThis.crypto.subtle.digest('SHA-256', bytes);
      });
      const bytes = new Uint8Array(await digest(await file.arrayBuffer()));
      if (bytes.length !== 32) throw new Error('Не удалось вычислить SHA-256 файла.');
      hash = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Не удалось')) throw error;
      throw new Error('Не удалось прочитать файл или вычислить SHA-256. Попробуйте выбрать файл заново.');
    }
    const sound: StoredSound = {
      id: `sound-${hash}`, hash, name, fileName: file.name, type: file.type,
      size: file.size, duration, createdAt: Date.now(),
    };
    return transaction([METADATA, BLOBS], 'readwrite', (tx, result, fail) => {
      const metadata = tx.objectStore(METADATA);
      const duplicate = metadata.index('hash').get(hash);
      duplicate.onsuccess = () => {
        if (duplicate.result) { result(publicSound(duplicate.result)); return; }
        const all = metadata.getAll();
        all.onsuccess = () => {
          try {
            const sounds = all.result as StoredSound[];
            if (sounds.length >= SOUND_LIBRARY_LIMITS.tracks) throw new Error('В аудиотеке можно хранить не более 100 треков. Удалите ненужные треки.');
            const total = sounds.reduce((sum, item) => sum + item.size, 0);
            if (total + sound.size > SOUND_LIBRARY_LIMITS.totalBytes) throw new Error('Общий размер аудиотеки не должен превышать 500 МиБ. Удалите ненужные треки.');
            metadata.add(sound);
            tx.objectStore(BLOBS).add(new Blob([file], { type: file.type }), sound.id);
            result(publicSound(sound));
          } catch (error) { fail(error); }
        };
      };
    });
  }

  async function loadSound(id: string): Promise<File> {
    validId(id);
    return transaction([METADATA, BLOBS], 'readonly', (tx, result, fail) => {
      const metadata = tx.objectStore(METADATA).get(id);
      metadata.onsuccess = () => {
        if (!metadata.result) { fail(new Error('Трек не найден в аудиотеке.')); return; }
        const sound = metadata.result as StoredSound;
        const bytes = tx.objectStore(BLOBS).get(id);
        bytes.onsuccess = () => {
          try {
            if (!(bytes.result instanceof Blob)) throw new Error('Файл трека отсутствует или повреждён. Удалите трек и добавьте его заново.');
            if (typeof File === 'undefined') throw new Error('Загрузка аудиотеки недоступна: браузер не поддерживает File.');
            result(new File([bytes.result], sound.fileName, { type: soundType(sound.type, sound.fileName), lastModified: sound.createdAt }));
          } catch (error) { fail(error); }
        };
      };
    });
  }

  async function renameSound(id: string, name: string): Promise<SavedSound> {
    validId(id);
    const nextName = validName(name);
    return transaction([METADATA], 'readwrite', (tx, result, fail) => {
      const store = tx.objectStore(METADATA);
      const request = store.get(id);
      request.onsuccess = () => {
        try {
          if (!request.result) throw new Error('Трек не найден в аудиотеке.');
          const sound: StoredSound = { ...request.result, name: nextName };
          store.put(sound);
          result(publicSound(sound));
        } catch (error) { fail(error); }
      };
    });
  }

  async function deleteSound(id: string): Promise<void> {
    validId(id);
    return transaction([METADATA, BLOBS], 'readwrite', (tx, result) => {
      tx.objectStore(METADATA).delete(id);
      tx.objectStore(BLOBS).delete(id);
      result(undefined);
    });
  }

  async function close(): Promise<void> {
    const db = database ?? (opening ? await opening : undefined);
    db?.close();
    if (database === db) database = undefined;
  }

  return { listSounds, saveSound, loadSound, renameSound, deleteSound, close };
}

const library = createSoundLibrary();
export const listSounds = library.listSounds;
export const saveSound = library.saveSound;
export const loadSound = library.loadSound;
export const renameSound = library.renameSound;
export const deleteSound = library.deleteSound;
