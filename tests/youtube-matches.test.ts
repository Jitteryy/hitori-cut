import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMatches, parseMatches } from '../src/youtube/matches';

const id = (n: number) => `3x${String(n).padStart(13, '0')}`;
const row = (n: number, more: object = {}) => ({ id: id(n), t: '地铁逃生 整局', a: '小陈', d: 1210.4, p: `https://txmov2.a.kwimgs.com/upic/2026/${n}_b.mp4`, n: 1800000000 + n, s: 97, z: 30, c: 61, f: 88, r: 50, x: 2.22, m: [30, 700, 1190], v: 'fwAA', b: 181.5, ...more });
const list = (items: unknown[]) => ({ version: 2, updated: 1800003600, checked: 340, rounds: [[1800003600, 0, 20, 1]], items });
const signal = () => new AbortController().signal;

test('a whole match comes with everything a clip has and with its size', () => {
  const [match] = parseMatches(list([row(1)]));
  assert.deepEqual([match.id, match.duration, match.ratio, match.moments, match.bytes], [id(1), 1210.4, 2.22, [30, 700, 1190], 181.5 * 1024 ** 2]);
  assert.equal(match.preview, 'https://txmov2.a.kwimgs.com/upic/2026/1_b.mp4');
});
test('what cannot become a film is not on the list: short, endless, upright, foreign or too heavy to load', () => {
  assert.deepEqual(parseMatches(list([row(1, { d: 400 }), row(2, { d: 2500 }), row(3, { x: .56 }), row(4, { p: 'https://evil.example/upic/a.mp4' }), row(5, { b: 251 }), null, 7])), []);
  assert.deepEqual(parseMatches(list([row(1, { b: 251 }), row(2, { b: 'x' })]), 300 * 1024 ** 2).map(m => [m.id, m.bytes > 0]), [[id(1), true], [id(2), false]]);
  for (const value of [null, {}, [], { ...list([]), version: 1 }]) assert.throws(() => parseMatches(value), /автопоиска/);
});
test('no list yet means no matches, a broken answer is an error', async t => {
  let status = 404;
  const asked: RequestInit[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-index/matches.json');
    asked.push(init); return Response.json(list([row(1)]), { status });
  });
  assert.deepEqual(await loadMatches(signal()), []);
  assert.deepEqual([asked[0].credentials, asked[0].referrerPolicy], ['omit', 'no-referrer']);
  status = 503; await assert.rejects(loadMatches(signal(), []), /недоступен/);
  status = 200; assert.equal((await loadMatches(signal())).length, 1);
});
