import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepCover, loadCover } from '../src/youtube/cover-store';

test('covers are kept for the list, another one takes the place of the old one, and only the newest stay', async () => {
  assert.equal(await loadCover('film-1'), null);
  await keepCover('film-1', new Blob(['one'], { type: 'image/jpeg' })); await keepCover('film-1', new Blob(['two'], { type: 'image/jpeg' }));
  const cover = await loadCover('film-1'); assert.deepEqual([await cover!.text(), cover!.type], ['two', 'image/jpeg']);
  await new Promise(done => setTimeout(done, 3)); for (let i = 2; i <= 18; i++) await keepCover(`film-${i}`, new Blob([`${i}`]));
  assert.equal(await loadCover('film-1'), null); assert.equal(await (await loadCover('film-18'))!.text(), '18');
});
