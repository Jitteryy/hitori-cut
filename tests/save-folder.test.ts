import assert from 'node:assert/strict';
import test from 'node:test';
import { createSaveFolder, fileName, numbered, type Handle } from '../src/save-folder';
import { readSeries, writeSeries } from '../src/series';

const fail = (name: string) => Object.assign(new Error(name), { name });
/** A folder of a disk in memory. */
function disk(name: string, options: { permission?: PermissionState; full?: boolean; /** Names that cannot be written to. */ stuck?: RegExp } = {}) {
  const files = new Map<string, Blob>(), folders = new Map<string, ReturnType<typeof disk>>();
  const handle = {
    name, kind: 'directory',
    queryPermission: async () => options.permission ?? 'granted', requestPermission: async () => { options.permission = 'granted'; return 'granted'; },
    getFileHandle: async (n: string, o?: { create?: boolean }) => {
      if (folders.has(n)) throw fail('TypeMismatchError');
      if (!files.has(n)) { if (!o?.create) throw fail('NotFoundError'); files.set(n, new Blob()); }
      return { getFile: async () => new File([files.get(n)!], n), createWritable: async () => { if (options.stuck?.test(n)) throw fail('NoModificationAllowedError'); let held = new Blob(); return { write: async (b: Blob) => { if (options.full) throw fail('QuotaExceededError'); held = b; }, close: async () => { files.set(n, held); }, abort: async () => {} }; } };
    },
    getDirectoryHandle: async (n: string, o?: { create?: boolean }) => { if (!folders.has(n)) { if (!o?.create) throw fail('NotFoundError'); folders.set(n, disk(n, options)); } return folders.get(n)!.handle; },
    removeEntry: async (n: string) => { if (folders.get(n)?.files.size) throw fail('InvalidModificationError'); if (!files.delete(n) && !folders.delete(n)) throw fail('NotFoundError'); },
  } as unknown as Handle;
  return { handle, files, folders };
}
const holding = (handle: Handle | null) => ({ read: async () => handle, write: async (next: Handle | null) => { handle = next; } });

test('names fit Windows and never replace what lies there', async () => {
  assert.equal(fileName('Метро: 5 киллов? "Да".'), 'Метро 5 киллов Да');
  assert.equal(numbered('Ролик 2.0.mp4', 2), 'Ролик 2.0 (2).mp4');
  const d = disk('Готовые'), folder = createSaveFolder(holding(d.handle));
  assert.equal(await folder.save([{ name: 'Ролик.mp4', blob: new Blob(['a']) }]), 'Готовые');
  await folder.save([{ name: 'Ролик.mp4', blob: new Blob(['b']) }]);
  assert.deepEqual([...d.files.keys()], ['Ролик.mp4', 'Ролик (2).mp4']);
  assert.equal(await d.files.get('Ролик.mp4')!.text(), 'a');
});
test('a name has nothing that the browser refuses', () => {
  // A family is three faces held together by a sign without a width.
  assert.equal(fileName('Семья \u{1F468}\u200d\u{1F469}\u200d\u{1F467} тащит.mp4'), 'Семья \u{1F468}\u{1F469}\u{1F467} тащит.mp4');
  assert.equal(fileName('\ufeff.~Катка\u0085\u202e~ '), 'Катка');
  assert.equal(fileName('\u200d'), 'Видео');
});
test('a film with its cover and texts gets a folder of its own', async () => {
  const d = disk('Готовые'), folder = createSaveFolder(holding(d.handle)), film = [{ name: 'Видео.mp4', blob: new Blob(['v']) }, { name: 'Обложка.jpg', blob: new Blob(['c']) }];
  assert.equal(await folder.save(film, 'Целая катка'), 'Готовые/Целая катка');
  assert.equal(await folder.save(film, 'Целая катка'), 'Готовые/Целая катка (2)');
  assert.deepEqual([...d.folders.get('Целая катка (2)')!.files.keys()], ['Видео.mp4', 'Обложка.jpg']);
});
test('says what is wrong: no folder, no permission, no room', async () => {
  const one = [{ name: 'a.mp4', blob: new Blob(['a']) }];
  await assert.rejects(createSaveFolder(holding(null)).save(one), /не выбрана/);
  const asks = disk('Видео', { permission: 'prompt' }), folder = createSaveFolder(holding(asks.handle));
  assert.deepEqual(await folder.state(), { name: 'Видео', ready: false });
  await assert.rejects(folder.save(one), /разрешить папку «Видео»/);
  assert.equal(await folder.allow(), true);
  await folder.save(one);
  const full = disk('Полная', { full: true });
  await assert.rejects(createSaveFolder(holding(full.handle)).save(one), /не хватает места/);
  assert.equal(full.files.size, 0, 'half a file does not stay');
});
test('a file that could not be begun leaves nothing behind, whole files stay', async () => {
  const film = [{ name: 'Видео.mp4', blob: new Blob(['v']) }, { name: 'Обложка.jpg', blob: new Blob(['c']) }];
  const none = disk('Готовые', { stuck: /./ }), folder = createSaveFolder(holding(none.handle));
  await assert.rejects(folder.save(film), /не записалось/); assert.equal(none.files.size, 0);
  await assert.rejects(folder.save(film, 'Катка'), /не записалось/); assert.equal(none.folders.size, 0, 'no empty folder');
  const cover = disk('Готовые', { stuck: /jpg/ });
  await assert.rejects(createSaveFolder(holding(cover.handle)).save(film, 'Катка'), /не записалось/);
  assert.deepEqual([...cover.folders.get('Катка')!.files.keys()], ['Видео.mp4']);
});
test('the film can be opened where it lies', async () => {
  const d = disk('Готовые'), placed = await createSaveFolder(holding(d.handle)).place([{ name: 'Видео.mp4', blob: new Blob(['film']) }, { name: 'Обложка.jpg', blob: new Blob(['c']) }], 'Катка');
  assert.equal(placed.path, 'Готовые/Катка'); assert.equal(await (await placed.video!.getFile()).text(), 'film');
});
test('a folder that was deleted is told, one that does not answer or only refuses is not', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const d = disk('Готовые'), folder = createSaveFolder(holding(d.handle)), first = (next: () => Promise<unknown>) => Object.assign(d.handle, { keys: () => ({ next }) }), here = { name: 'Готовые', ready: true };
  first(async () => ({ done: true })); assert.deepEqual(await folder.state(), here); first(async () => { throw fail('NotAllowedError'); }); assert.deepEqual(await folder.state(), here);
  first(async () => { throw fail('NotFoundError'); }); assert.deepEqual(await folder.state(), { ...here, gone: true });
  first(() => new Promise(() => {})); const state = folder.state(); for (let i = 0; i < 9; i++) await Promise.resolve(); t.mock.timers.tick(3000); assert.deepEqual(await state, here, 'a drive that is away does not hold the page');
  // Without a permission nobody can look.
  const asks = disk('Видео', { permission: 'prompt' }); Object.assign(asks.handle, { keys: () => assert.fail('not allowed') }); assert.deepEqual(await createSaveFolder(holding(asks.handle)).state(), { name: 'Видео', ready: false });
});
test('halves of a crashed visit go away, whole files and strange ones stay', async () => {
  const kept = new Map<string, string>(), notes = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  const crash = (inside: string | undefined, files: string[], root = 'Готовые') => notes.setItem('hitori-cut:folder-writing:v1', JSON.stringify({ root, inside, files }));
  const d = disk('Готовые'), folder = createSaveFolder(holding(d.handle), notes);
  await folder.save([{ name: 'a.mp4', blob: new Blob(['a']) }], 'Целое'); assert.equal(kept.size, 0, 'after a whole file nothing is noted');
  const half = (await d.handle.getDirectoryHandle('Половина', { create: true })), files = d.folders.get('Половина')!.files; await half.getFileHandle('b.mp4', { create: true }); files.set('b.mp4.crswap', new Blob(['half']));
  crash('Половина', ['b.mp4']); await folder.sweep(); assert.deepEqual([...d.folders.keys()], ['Целое']); assert.equal(kept.size, 0);
  // The film itself was whole, only the cover was not.
  crash('Целое', ['a.mp4', 'Обложка.jpg']); d.folders.get('Целое')!.files.set('Обложка.jpg', new Blob()); await folder.sweep(); assert.deepEqual([...d.folders.get('Целое')!.files.keys()], ['a.mp4']);
  d.files.set('чужое.mp4', new Blob()); d.files.set('ролик.mp4', new Blob()); crash(undefined, ['ролик.mp4']); await folder.sweep(); assert.deepEqual([...d.files.keys()], ['чужое.mp4']);
  d.files.set('ролик.mp4', new Blob()); crash(undefined, ['ролик.mp4'], 'Другая'); await folder.sweep(); assert.equal(d.files.size, 2, 'another folder was chosen since then');
});
test('a browser that keeps nothing for sites still opens the page', async t => {
  const own = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => { if (own) Object.defineProperty(globalThis, 'localStorage', own); else Reflect.deleteProperty(globalThis, 'localStorage'); });
  Object.defineProperty(globalThis, 'localStorage', { get() { throw fail('SecurityError'); }, configurable: true });
  const d = disk('Готовые');
  assert.equal(await createSaveFolder(holding(d.handle)).save([{ name: 'a.mp4', blob: new Blob(['a']) }]), 'Готовые');
});
test('the length of a series is remembered, nonsense is one', () => {
  const kept = new Map<string, string>(), store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  assert.equal(readSeries('a', store), 1); writeSeries('a', 0, store); assert.equal(readSeries('a', store), 0);
  store.setItem('a', '7'); assert.equal(readSeries('a', store), 1);
});
