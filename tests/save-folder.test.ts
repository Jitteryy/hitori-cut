import assert from 'node:assert/strict';
import test from 'node:test';
import { createSaveFolder, fileName, numbered, type Handle } from '../src/save-folder';
import { readSeries, writeSeries } from '../src/series';

const fail = (name: string) => Object.assign(new Error(name), { name });
/** A folder of a disk in memory. */
function disk(name: string, options: { permission?: PermissionState; full?: boolean } = {}) {
  const files = new Map<string, Blob>(), folders = new Map<string, ReturnType<typeof disk>>();
  const handle = {
    name, kind: 'directory',
    queryPermission: async () => options.permission ?? 'granted', requestPermission: async () => { options.permission = 'granted'; return 'granted'; },
    getFileHandle: async (n: string, o?: { create?: boolean }) => {
      if (folders.has(n)) throw fail('TypeMismatchError');
      if (!files.has(n)) { if (!o?.create) throw fail('NotFoundError'); files.set(n, new Blob()); }
      return { createWritable: async () => { let held = new Blob(); return { write: async (b: Blob) => { if (options.full) throw fail('QuotaExceededError'); held = b; }, close: async () => { files.set(n, held); }, abort: async () => {} }; } };
    },
    getDirectoryHandle: async (n: string, o?: { create?: boolean }) => { if (!folders.has(n)) { if (!o?.create) throw fail('NotFoundError'); folders.set(n, disk(n, options)); } return folders.get(n)!.handle; },
    removeEntry: async (n: string) => { files.delete(n); },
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
test('the length of a series is remembered, nonsense is one', () => {
  const kept = new Map<string, string>(), store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  assert.equal(readSeries('a', store), 1); writeSeries('a', 0, store); assert.equal(readSeries('a', store), 0);
  store.setItem('a', '7'); assert.equal(readSeries('a', store), 1);
});
