import test from 'node:test';
import assert from 'node:assert/strict';
import { File as NodeFile } from 'node:buffer';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { createSoundLibrary, SOUND_LIBRARY_LIMITS } from '../src/sound-library';

const file = (bytes = 'audio bytes', name = 'track.mp3', type = 'audio/mpeg') =>
  new NodeFile([bytes], name, { type }) as File;

function fixture() {
  const indexedDB = new IDBFactory();
  const databaseName = 'test-sound-library';
  return { indexedDB, databaseName, library: createSoundLibrary({ indexedDB, databaseName }) };
}

function open(indexedDB: IDBFactory, name: string, version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

// File's real size cannot be faked by browser users. These tiny fixtures exercise
// the 500 MiB accounting boundary without allocating half a gigabyte in tests.
function sizedFile(size: number, unique: string): File {
  const value = file(unique, `${unique}.mp3`);
  Object.defineProperty(value, 'size', { value: size });
  return value;
}

test('restored display names apply only to new audio and never overwrite a duplicate',async()=>{
  const {library}=fixture();const audio=file('unique backup bytes','original.wav','audio/wav');
  const first=await library.saveSound(audio,8,'Saved custom title');assert.equal(first.name,'Saved custom title');assert.equal(first.fileName,'original.wav');
  const duplicate=await library.saveSound(audio,8,'Different restored title');assert.equal(duplicate.name,'Saved custom title');assert.equal(duplicate.id,first.id);
  await assert.rejects(library.saveSound(file('other bytes'),8,'bad\nname'));assert.equal((await library.listSounds()).length,1);await library.close();
});

test('CRUD preserves Blob bytes and original metadata across connection reloads', async () => {
  const { library, indexedDB, databaseName } = fixture();
  const original = file('\u0000sound\u00ff', 'original.wav', 'audio/wav');
  const before = Date.now();
  const saved = await library.saveSound(original, 12.25);
  assert.match(saved.id, /^sound-[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(saved).sort(), ['createdAt', 'duration', 'fileName', 'id', 'name', 'size', 'type']);
  assert.equal(saved.name, 'original.wav');
  assert.equal(saved.duration, 12.25);
  assert.equal(saved.size, original.size);
  assert.ok(saved.createdAt >= before && saved.createdAt <= Date.now());
  const renamed = await library.renameSound(saved.id, '  My sound  ');
  assert.equal(renamed.name, 'My sound');
  assert.equal(renamed.fileName, 'original.wav');
  await library.close();

  const reloaded = createSoundLibrary({ indexedDB, databaseName });
  assert.deepEqual(await reloaded.listSounds(), [renamed]);
  const loaded = await reloaded.loadSound(saved.id);
  assert.ok(loaded instanceof File);
  assert.equal(loaded.name, original.name);
  assert.equal(loaded.type, original.type);
  assert.equal(loaded.lastModified, saved.createdAt);
  assert.deepEqual(await loaded.arrayBuffer(), await original.arrayBuffer());
  await reloaded.deleteSound(saved.id);
  await reloaded.close();

  const final = createSoundLibrary({ indexedDB, databaseName });
  assert.deepEqual(await final.listSounds(), []);
  await assert.rejects(final.loadSound(saved.id), /Трек не найден/);
  // Deletion is idempotent.
  await final.deleteSound(saved.id);
  const raw = await open(indexedDB, databaseName);
  const tx = raw.transaction('blobs', 'readonly');
  const count = tx.objectStore('blobs').count();
  await completed(tx);
  assert.equal(count.result, 0);
  raw.close();
  await final.close();
});

test('deduplication hashes content, not filename, MIME, duration, or display name', async () => {
  const { library } = fixture();
  const saved = await library.saveSound(file('identical', 'one.mp3'), 10);
  const renamed = await library.renameSound(saved.id, 'Renamed');
  const duplicate = await library.saveSound(file('identical', 'two.wav', 'audio/wav'), 20);
  assert.deepEqual(duplicate, renamed);
  const different = await library.saveSound(file('different', 'one.mp3'), 10);
  assert.notEqual(different.id, saved.id);
  assert.equal((await library.listSounds()).length, 2);
  await library.close();
});

test('simultaneous identical saves in independent connections create one record', async () => {
  const { library, indexedDB, databaseName } = fixture();
  const other = createSoundLibrary({ indexedDB, databaseName });
  const saved = await Promise.all([
    library.saveSound(file('same', 'first.mp3'), 10),
    other.saveSound(file('same', 'second.mp3'), 20),
    library.saveSound(file('same', 'third.mp3'), 30),
  ]);
  assert.deepEqual(saved[0], saved[1]);
  assert.deepEqual(saved[1], saved[2]);
  assert.equal((await other.listSounds()).length, 1);
  await library.close();
  await other.close();
});

test('listing uses only the metadata store and returns no Blob or private hash', async (t) => {
  const { library } = fixture();
  const saved = await library.saveSound(file(), 10);
  const stores: string[] = [];
  const originalGetAll = IDBObjectStore.prototype.getAll;
  const originalGet = IDBObjectStore.prototype.get;
  t.mock.method(IDBObjectStore.prototype, 'getAll', function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['getAll']>) {
    stores.push(this.name);
    return originalGetAll.apply(this, args);
  });
  t.mock.method(IDBObjectStore.prototype, 'get', function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['get']>) {
    stores.push(this.name);
    return originalGet.apply(this, args);
  });
  const listed = await library.listSounds();
  assert.deepEqual(listed, [saved]);
  assert.deepEqual(stores, ['sounds']);
  assert.ok(!('hash' in listed[0]));
  await library.close();
});

test('track budget is race-safe across connections, including dedupe at capacity', async () => {
  const { library, indexedDB, databaseName } = fixture();
  const other = createSoundLibrary({ indexedDB, databaseName });
  for (let i = 0; i < 99; i++) await library.saveSound(file(`bytes-${i}`), 1);
  const results = await Promise.allSettled([
    library.saveSound(file('hundredth'), 1),
    other.saveSound(file('hundred-and-first'), 1),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
  assert.match(rejected.reason.message, /не более 100 треков/);
  assert.equal((await library.listSounds()).length, 100);
  const duplicate = await other.saveSound(file('bytes-0', 'renamed.mp3'), 2);
  assert.equal(duplicate.duration, 1);
  await library.deleteSound(duplicate.id);
  await other.saveSound(file('replacement'), 1);
  assert.equal((await library.listSounds()).length, 100);
  await library.close();
  await other.close();
});

test('aggregate byte budget is race-safe, inclusive at 500 MiB, and reclaimed on delete', async () => {
  const { library, indexedDB, databaseName } = fixture();
  const other = createSoundLibrary({ indexedDB, databaseName });
  const mib = 1024 * 1024;
  for (let i = 0; i < 3; i++) await library.saveSound(sizedFile(150 * mib, `big-${i}`), 1);
  const results = await Promise.allSettled([
    library.saveSound(sizedFile(50 * mib, 'last-a'), 1),
    other.saveSound(sizedFile(50 * mib, 'last-b'), 1),
  ]);
  const winners = results.filter((result) => result.status === 'fulfilled');
  assert.equal(winners.length, 1);
  const loser = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
  assert.match(loser.reason.message, /500 МиБ/);
  const sounds = await library.listSounds();
  assert.equal(sounds.reduce((sum, sound) => sum + sound.size, 0), SOUND_LIBRARY_LIMITS.totalBytes);
  await assert.rejects(other.saveSound(file('one-byte-too-many'), 1), /500 МиБ/);
  await library.deleteSound((winners[0] as PromiseFulfilledResult<{ id: string }>).value.id);
  await other.saveSound(sizedFile(50 * mib, 'replacement'), 1);
  assert.equal((await library.listSounds()).length, 4);
  await library.close();
  await other.close();
});

test('validation rejects empty/oversized files, invalid durations, names, and identifiers', async () => {
  let digests = 0;
  const library = createSoundLibrary({ indexedDB: new IDBFactory(), digest: async (bytes) => {
    digests++;
    return crypto.subtle.digest('SHA-256', bytes);
  } });
  for (const duration of [0, -1, NaN, Infinity, -Infinity, 3600.001, '5' as unknown as number]) {
    await assert.rejects(library.saveSound(file(), duration), /Длительность/);
  }
  await assert.rejects(library.saveSound(file(''), 1), /непустой/);
  await assert.rejects(library.saveSound(sizedFile(SOUND_LIBRARY_LIMITS.fileBytes + 1, 'oversize'), 1), /150 МиБ/);
  await assert.rejects(library.saveSound(file('x', ''), 1), /Имя файла/);
  await assert.rejects(library.saveSound(file('x', 'a'.repeat(256)), 1), /Имя файла/);
  await assert.rejects(library.saveSound(file('x', 'bad\u0000name'), 1), /Имя файла/);
  assert.equal(digests, 0, 'validation precedes byte reads and digest');
  const saved = await library.saveSound(file('valid'), 3600);
  for (const name of ['', '   ', 'x'.repeat(161), 'a\nb', null as unknown as string]) {
    await assert.rejects(library.renameSound(saved.id, name), /Название/);
  }
  assert.equal((await library.renameSound(saved.id, 'x'.repeat(160))).name.length, 160);
  for (const id of ['', 'x'.repeat(129), null as unknown as string]) {
    await assert.rejects(library.loadSound(id), /идентификатор/);
    await assert.rejects(library.renameSound(id, 'ok'), /идентификатор/);
    await assert.rejects(library.deleteSound(id), /идентификатор/);
  }
  await assert.rejects(library.renameSound('missing', 'ok'), /не найден/);
  await library.close();
});

test('default display names are bounded; arbitrary content is not claimed to be audio', async () => {
  const { library } = fixture();
  const saved = await library.saveSound(file('plain content', 'a'.repeat(255), 'text/plain'), 0.01);
  assert.equal(saved.fileName.length, 255);
  assert.equal(saved.name.length, 160);
  assert.equal(saved.type, 'text/plain');
  await library.close();
});

test('every loaded sound has a type a player knows', async () => {
  const { library } = fixture();
  for (const [name, given, type] of [
    ['a.mp3', 'audio/mpeg', 'audio/mpeg'], ['a.m4a', 'audio/x-m4a', 'audio/x-m4a'], ['a', 'audio/ogg; codecs=opus', 'audio/ogg'],
    ['a.ogg', 'video/ogg', 'audio/ogg'], ['a.OPUS', '', 'audio/ogg'], ['a.wav', 'text/plain', 'audio/wav'], ['a.flac', 'audio/mpeg,text/plain', 'audio/flac'],
    ['a', 'audio/x+y', 'application/octet-stream'], ['a.constructor', 'text/plain', 'application/octet-stream'],
  ]) {
    const saved = await library.saveSound(file(`${name} ${given}`, name, given), 1), loaded = await library.loadSound(saved.id);
    assert.deepEqual([saved.type, loaded.type, loaded.name, await loaded.text()], [given, type, name, `${name} ${given}`]);
  }
  await library.close();
});

test('storage operations do not require a global File except for reconstruction', async (t) => {
  const { library } = fixture();
  t.mock.property(globalThis, 'File', undefined);
  const saved = await library.saveSound(file('from another realm'), 1);
  assert.deepEqual(await library.listSounds(), [saved]);
  assert.equal((await library.renameSound(saved.id, 'Still available')).name, 'Still available');
  await assert.rejects(library.loadSound(saved.id), /не поддерживает File/);
  await library.deleteSound(saved.id);
  await library.close();
});

test('unavailable IndexedDB and security failures have clear Russian errors', async () => {
  await assert.rejects(createSoundLibrary({ indexedDB: null }).listSounds(), /недоступна.*IndexedDB/);
  const indexedDB = { open() { throw new DOMException('Denied', 'SecurityError'); } } as unknown as IDBFactory;
  await assert.rejects(createSoundLibrary({ indexedDB }).listSounds(), /недоступна.*Разрешите/);
});

test('digest and file-read failures are localized and never write metadata', async () => {
  const library = createSoundLibrary({ indexedDB: new IDBFactory(), digest: async () => {
    throw new DOMException('Crypto unavailable', 'NotSupportedError');
  } });
  await assert.rejects(library.saveSound(file(), 1), /Не удалось прочитать файл или вычислить SHA-256/);
  assert.deepEqual(await library.listSounds(), []);
  await library.close();
  const { library: normal } = fixture();
  const broken = file();
  Object.defineProperty(broken, 'arrayBuffer', { value: async () => { throw new Error('Unreadable file'); } });
  await assert.rejects(normal.saveSound(broken, 1), /Не удалось прочитать файл/);
  assert.deepEqual(await normal.listSounds(), []);
  await normal.close();
});

test('quota failure aborts metadata and Blob together', async (t) => {
  const { library } = fixture();
  const originalAdd = IDBObjectStore.prototype.add;
  const mocked = t.mock.method(IDBObjectStore.prototype, 'add', function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['add']>) {
    if (this.name === 'blobs') throw new DOMException('Disk full', 'QuotaExceededError');
    return originalAdd.apply(this, args);
  });
  await assert.rejects(library.saveSound(file(), 1), /Недостаточно места/);
  mocked.mock.restore();
  assert.deepEqual(await library.listSounds(), []);
  // An aborted transaction must not leave a phantom duplicate or consume budget.
  await library.saveSound(file(), 1);
  assert.equal((await library.listSounds()).length, 1);
  await library.close();
});

test('request success followed by transaction abort does not report save success', async (t) => {
  const { library } = fixture();
  const originalAdd = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, 'add', function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['add']>) {
    const request = originalAdd.apply(this, args);
    if (this.name === 'blobs') request.addEventListener('success', () => this.transaction.abort());
    return request;
  });
  await assert.rejects(library.saveSound(file(), 1), /Не удалось прочитать или сохранить/);
  assert.deepEqual(await library.listSounds(), []);
  await library.close();
});

test('missing Blob data is reported instead of returning an empty file', async () => {
  const { library, indexedDB, databaseName } = fixture();
  const saved = await library.saveSound(file(), 1);
  const raw = await open(indexedDB, databaseName);
  const tx = raw.transaction('blobs', 'readwrite');
  tx.objectStore('blobs').delete(saved.id);
  await completed(tx);
  raw.close();
  await assert.rejects(library.loadSound(saved.id), /отсутствует или повреждён/);
  await library.close();
});

test('versionchange closes the cached connection so upgrades are not blocked', async () => {
  const { library, indexedDB, databaseName } = fixture();
  await library.listSounds();
  const upgraded = await open(indexedDB, databaseName, 2);
  assert.equal(upgraded.version, 2);
  upgraded.close();
  await library.close();
});

test('blocked opening rejects promptly and closes the eventual late connection', async () => {
  // Drive this event explicitly: a fresh version-1 database cannot naturally
  // have an older connection blocking its first schema upgrade.
  const request = {} as IDBOpenDBRequest;
  const indexedDB = {
    open() {
      queueMicrotask(() => request.onblocked?.call(request, new Event('blocked') as IDBVersionChangeEvent));
      return request;
    },
  } as unknown as IDBFactory;
  const library = createSoundLibrary({ indexedDB });
  await assert.rejects(library.listSounds(), /заблокирована.*вкладк/);
  let closed = false;
  Object.defineProperty(request, 'result', { value: { close() { closed = true; } } });
  request.onsuccess?.call(request, new Event('success'));
  assert.equal(closed, true);
});
