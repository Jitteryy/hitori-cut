import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { byTitle, listVideos, saveVideo, loadVideo, deleteVideo, videoTitle } from '../src/video-archive';

function setup() {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
}
const clip = (bytes: string) => new Blob([bytes], { type: 'video/mp4' });

test('same-name saves persist distinct blobs and list newest metadata first without loading blobs', async t => {
  setup();
  const first = await saveVideo(clip('first'), '  test.mp4 ', 2.5);
  const second = await saveVideo(clip('second'), 'test.mp4', 3);
  assert.equal(first.name, 'test.mp4');
  assert.equal(first.duration, 2.5);
  assert.equal(first.size, 5);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(Object.keys(first).sort(), ['duration', 'id', 'name', 'savedAt', 'size']);
  assert.equal(typeof second.savedAt, 'number');
  const original = IDBObjectStore.prototype.getAll;
  const getAll = t.mock.method(IDBObjectStore.prototype, 'getAll', function(this: IDBObjectStore) {
    assert.notEqual(this.name, 'blobs');
    return original.call(this);
  });
  assert.deepEqual(await listVideos(), [second, first]);
  getAll.mock.restore();
  const stored = await loadVideo(first.id);
  assert.equal(stored.type, 'video/mp4');
  assert.equal(await stored.text(), 'first');
  await deleteVideo(first.id);
  await deleteVideo(first.id);
  assert.deepEqual(await listVideos(), [second]);
  await assert.rejects(loadVideo(first.id), /не найдено/);
  assert.equal(await (await loadVideo(second.id)).text(), 'second');
});

test('blob write quota failure rolls back metadata and leaves earlier records intact', async t => {
  setup();
  const saved = await saveVideo(clip('old'), 'old', 1);
  const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, 'add', function(this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    if (this.name === 'blobs') throw new DOMException('quota', 'QuotaExceededError');
    return original.call(this, value, key);
  });
  await assert.rejects(saveVideo(clip('new'), 'new', 1), /Недостаточно места/);
  assert.deepEqual(await listVideos(), [saved]);
  assert.equal(await (await loadVideo(saved.id)).text(), 'old');
});

test('a video with another sound takes the place of the earlier copy', async () => {
  setup();
  const first = await saveVideo(clip('first'), 'reel.mp4', 18.5), other = await saveVideo(clip('other'), 'other.mp4', 3);
  const again = await saveVideo(clip('louder'), 'another name.mp4', 18.5, first.id);
  assert.deepEqual(again, { ...first, size: 6 });
  assert.equal((await listVideos()).length, 2);
  assert.equal(await (await loadVideo(first.id)).text(), 'louder');
  assert.equal(await (await loadVideo(other.id)).text(), 'other');
  // The person deleted the copy in between: the new sound is saved as a new one.
  await deleteVideo(first.id);
  const fresh = await saveVideo(clip('again'), 'reel.mp4', 18.5, first.id);
  assert.notEqual(fresh.id, first.id);
  assert.equal(await (await loadVideo(fresh.id)).text(), 'again');
  assert.equal((await listVideos()).length, 2);
});

test('rejects invalid input without creating records', async () => {
  setup();
  const blob = clip('content');
  for (const duration of [NaN, Infinity, 0, -1, 86401]) {
    await assert.rejects(saveVideo(blob, 'имя', duration), /Длительность/);
  }
  for (const name of ['', '  ', 'a\nb', 'a'.repeat(256)]) {
    await assert.rejects(saveVideo(blob, name, 1), /название/);
  }
  await assert.rejects(saveVideo(clip(''), 'имя', 1), /непустой/);
  Object.defineProperty(blob, 'size', { value: 1024 ** 3 + 1 });
  await assert.rejects(saveVideo(blob, 'имя', 1), /1 ГиБ/);
  assert.deepEqual(await listVideos(), []);
});

test('racing saves respect total byte limit without eviction', async () => {
  setup();
  const blob = clip('tiny test fixture');
  Object.defineProperty(blob, 'size', { value: 1024 ** 3 });
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => saveVideo(blob, 'video', 20)));
  const failed = results.filter(result => result.status === 'rejected');
  assert.equal(failed.length, 1);
  assert.match(failed[0].reason.message, /Архив заполнен/);
  const saved = await listVideos();
  assert.equal(saved.length, 4);
  assert.deepEqual(new Set(saved.map(item => item.id)), new Set(results.flatMap(result => result.status === 'fulfilled' ? [result.value.id] : [])));
  await deleteVideo(saved[0].id);
  await saveVideo(blob, 'new', 20);
  assert.equal((await listVideos()).length, 4);
});

test('sorting by name follows what stands under the pictures, not the date in front of it', () => {
  const names = ['YouTube 24.12.2026 21-00-07 Трое против одного.mp4', 'Автомонтаж 09.12.2026 18-00-07 Ждал его за дверью.mp4', 'Автомонтаж 02.12.2026 12-00-07 Я бы так не смог.mp4',
    'Автомонтаж 01.12.2026 09-30-00 Ждал его за дверью.mp4', 'Автомонтаж 30.11.2026 23-00-07 Один патрон остался.mp4', 'Арена 2.mp4', 'Арена 10.mov'];
  const sorted = names.map(name => ({ name })).sort(byTitle).map(video => video.name);
  assert.deepEqual(sorted.map(videoTitle), ['Арена 2', 'Арена 10', 'Ждал его за дверью', 'Ждал его за дверью', 'Один патрон остался', 'Трое против одного', 'Я бы так не смог']);
  // The list comes newest first, and equal captions keep that order.
  assert.deepEqual(sorted.slice(2, 4), [names[1], names[3]]);
  assert.equal(videoTitle('Автомонтаж 24.12.2026 03-00-07.mp4'), 'Автомонтаж 24.12.2026 03-00-07');
});
