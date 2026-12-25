import test from 'node:test';
import assert from 'node:assert/strict';
import { extreme, strokes } from '../src/youtube/cover';

/** Every value of the square looked at, one after another: slow and plain. */
function plainly(from: Float32Array, w: number, h: number, r: number, most: boolean): Float32Array {
  const across = new Float32Array(from.length), out = new Float32Array(from.length), pick = most ? Math.max : Math.min;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = from[y * w + x]; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) v = pick(v, from[y * w + k]); across[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = across[y * w + x]; for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) v = pick(v, across[k * w + x]); out[y * w + x] = v; }
  return out;
}
const bits = (values: Float32Array) => new Uint32Array(values.buffer);
function randoms(seed: number) { let s = seed; return () => (s = (s * 48271) % 2147483647) / 2147483647; }

test('the sliding square finds the same values to the last bit, at every size, at the edges and with odd numbers', () => {
  const random = randoms(11);
  for (const [w, h] of [[1, 1], [1, 9], [9, 1], [7, 5], [40, 23], [64, 36], [129, 71]]) for (const r of [1, 2, 3, 4, 10, 30]) {
    const plane = Float32Array.from({ length: w * h }, () => { const v = random(); return v < .03 ? -0 : v < .06 ? 0 : v < .08 ? -random() : v < .5 ? Math.round(random() * 255) / 255 : random(); });
    for (const most of [false, true]) assert.deepEqual(bits(extreme(plane, w, h, r, most)), bits(plainly(plane, w, h, r, most)), `${w}x${h}, ${r} around, ${most ? 'greatest' : 'least'}`);
  }
});
test('every value is read once, however large the square is', () => {
  const w = 120, h = 68, plane = Float32Array.from({ length: w * h }, randoms(5));
  for (const r of [2, 10, 25]) {
    let reads = 0;
    const counted = new Proxy(plane, { get(target, key) { if (typeof key === 'string' && /^\d+$/.test(key)) reads++; return Reflect.get(target, key); } });
    extreme(counted, w, h, r, true);
    assert.equal(reads, w * h, `${r} around: ${reads / w / h} reads a value`);
  }
});
test('letters are still found as thin strokes', () => {
  const w = 130, h = 74, data = new Uint8ClampedArray(w * h * 4).fill(60);
  for (let y = 30; y < 32; y++) for (let x = 20; x < 90; x++) data.fill(250, (y * w + x) * 4, (y * w + x) * 4 + 3);
  for (let y = 45; y < 70; y++) for (let x = 20; x < 90; x++) data.fill(250, (y * w + x) * 4, (y * w + x) * 4 + 3);
  const signs = strokes({ data, width: w, height: h } as Parameters<typeof strokes>[0], 4);
  assert.equal(signs[31 * w + 50], 1, 'a thin line'); assert.equal(signs[57 * w + 50], 0, 'a wide area');
});
