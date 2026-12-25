import assert from 'node:assert/strict';
import { test } from 'node:test';
import { patiently } from '../src/ask';
import { fetchLibrary } from '../src/metro-feed';

test('an error of a second does not stop the work, and a lasting one is told', async () => {
  let asked = 0;
  const going = new AbortController().signal, ask = async () => { asked++; if (asked < 3) throw new Error('503'); return 'list'; };
  assert.equal(await patiently(ask, going, [1, 1, 1]), 'list'); assert.equal(asked, 3);
  asked = 0; await assert.rejects(patiently(async () => { throw new Error('no ' + ++asked); }, going, [1, 1]), /no 1/); assert.equal(asked, 3);
});
test('a stop ends the waiting at once', async () => {
  const stop = new AbortController(), began = Date.now(); let asked = 0;
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(patiently(async () => { asked++; throw new Error('503'); }, stop.signal, [60_000]), /503/);
  assert.equal(asked, 1); assert.ok(Date.now() - began < 5000);
});
test('the feed of the first visit survives an error of the server', async t => {
  let asked = 0;
  t.mock.method(globalThis, 'fetch', async () => ++asked < 3 ? new Response('', { status: 503 }) : Response.json({ version: 2, updated: 1, checked: 1, rounds: [], items: [] }));
  assert.equal((await fetchLibrary(new AbortController().signal, [1])).checked, 1);
});
