import test from 'node:test';
import assert from 'node:assert/strict';
import type { Make } from '../src/youtube/cover';
import type { Cut, Figure } from '../src/youtube/cover-hero';
import { BACK, fixedOf, scenesOf, stands, type Still } from '../src/youtube/cover-scenes';
import type { Pixels } from '../src/youtube/cover-pixels';
import { momentsToSee } from '../src/youtube/cover.worker';
import { createCutter, LOOK, networkAnswer, networkInput, overPicture, type Cutter } from '../src/youtube/hero';
import { coversOf, type CoverInput } from '../src/youtube/make-cover';

/** A picture that is a formula: a canvas reads any part of it at any size. */
type Paint = (u: number, v: number) => readonly [number, number, number];
const read = (paint: Paint, w: number, h: number, [x, y, wide, tall]: readonly number[] = [0, 0, 1, 1]): Pixels => { const data = new Uint8ClampedArray(w * h * 4); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const [r, g, b] = paint(x + (i + .5) / w * wide, y + (j + .5) / h * tall), p = (j * w + i) * 4; data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255; } return { data, width: w, height: h }; };
const W = 1280, H = 576;
const make = ((width: number, height: number) => {
  let shown: Paint = () => [0, 0, 0], part: number[] = [0, 0, 1, 1]; const canvas = { width, height, getContext: () => ctx }, ctx: Record<string, unknown> = { canvas, drawImage: (picture: { paint: Paint }, x: number, y: number, w: number, h: number) => { shown = picture.paint; part = [x / W, y / H, w / W, h / H]; }, getImageData: (_x: number, _y: number, w: number, h: number) => read(shown, w, h, part) };
  return canvas;
}) as unknown as Make;
const noise = (x: number, y: number) => { const v = Math.sin(Math.floor(x) * 12.9898 + Math.floor(y) * 78.233) * 43758.5453; return v - Math.floor(v); };
/** Grass that moves on from frame to frame, a sky, and the player's back in the middle. */
const land = (shift: number, more: Paint | null = null): Paint => (u, v) => { const own = more?.(u, v); if (own) return own; const n = noise(u * 260 + shift * 37, v * 120 + shift * 11) * 90 + (Math.floor(u * 6 + shift) % 2 ? 70 : 0); return v < .4 ? [60, 120 + v * 100, 205] : [50 + n * .7, 70 + n * .7, 22 + n * .2]; };
const still = (time: number, paint: Paint, more: Partial<Still> = {}): Still => ({ picture: { paint } as unknown as CanvasImageSource, width: W, height: H, reel: 0, time, since: 99, until: 99, ...more });
/** What a good network answers about the player: a head and a back in the box that it was given. */
const person = (u: number, v: number) => Math.hypot((u - .455) * W, (v - .55) * H) < 24 || (Math.abs(u - .455) * W < 58 && v > .585);
const cutOf = (box: Cut['box'], at: (u: number, v: number) => boolean): Cut => ({ box, width: 200, height: 175, mask: Uint8Array.from({ length: 200 * 175 }, (_, i) => at((box.x + (i % 200 + .5) / 200 * box.width) / W, (box.y + (Math.floor(i / 200) + .5) / 175 * box.height) / H) ? 255 : 0) });
const cutter = (at: (u: number, v: number) => boolean, seen: Cut['box'][] = []): Cutter => ({ cut: async (_, box) => { seen.push(box); return cutOf(box, at); }, release: async () => {} });

test('the network gets three planes as it was taught, and its answer becomes shares', () => {
  const input = networkInput({ data: new Uint8ClampedArray([200, 100, 0, 255, 0, 0, 200, 255]), width: 2, height: 1 }); assert.equal(input.length, 6);
  for (const [i, v] of [(1 - .485) / .229, -.485 / .229, (.5 - .456) / .224, -.456 / .224, -.406 / .225, (1 - .406) / .225].entries()) assert.ok(Math.abs(input[i] - v) < 1e-5, `${i}`);
  assert.deepEqual([...networkAnswer([.1, .5, .9])!].map(v => +v.toFixed(5)), [0, .5, 1]); assert.equal(networkAnswer([.01, .2, .3]), null, 'nothing stands out'); assert.equal(networkAnswer([.9, .95, .92]), null, 'everything is the same'); assert.equal(networkAnswer([Number.NaN, Number.NaN]), null);
});
test('the coarse answer is pulled to the edge of the picture', () => {
  // The answer of 100 columns has a slope about 13 pixels wide, the picture has its edge in the middle of it: there the mask falls much faster than the answer.
  const side = 100, answer = Float32Array.from({ length: side * side }, (_, i) => Math.min(1, Math.max(0, (50.5 - i % side) / 2))), pixels = read(u => u < .5 ? [40, 50, 40] : [200, 210, 220], 640, 200), mask = overPicture(answer, side, pixels), at = (x: number) => mask[100 * 640 + x], blank = overPicture(answer, side, read(() => [90, 90, 90], 640, 200));
  assert.equal(mask.length, 640 * 200); assert.ok(at(250) > 250 && at(390) < 5); assert.ok(at(318) - at(321) > (blank[64318] - blank[64321]) * 1.6, `${at(318)} ${at(321)} ${blank[64318]} ${blank[64321]}`);
});
test('the engine is asked once for a frame, and everything it gives is given back', async () => {
  let open = 0; const asked: unknown[] = []; class Tensor { constructor(public type: string, public data: Float32Array, public dims: number[]) { open++; } dispose() { open--; } }
  const ort = { Tensor, InferenceSession: { create: async (_: Uint8Array, how: { executionProviders: string[] }) => { assert.deepEqual(how.executionProviders, ['wasm']); return { inputNames: ['in'], outputNames: ['out', 'more'], run: async (feeds: Record<string, Tensor>, names: string[]) => { asked.push([feeds.in.dims.join(), names.join()]); return { out: new Tensor('float32', Float32Array.from({ length: LOOK * LOOK }, (_, i) => i % LOOK < 160 ? .9 : 0), [1, 1, LOOK, LOOK]) }; }, release: async () => { open = -1; } }; } } };
  const c = await createCutter(ort as unknown as Parameters<typeof createCutter>[0], new Uint8Array(1), make), cut = (await c.cut(still(0, land(0)).picture, { x: 100, y: 100, width: 800, height: 400 }))!;
  assert.deepEqual([cut.width, cut.height, cut.mask.length], [640, 320, 640 * 320]); assert.ok(cut.mask[160 * 640 + 60] > 200 && cut.mask[160 * 640 + 600] < 40); assert.deepEqual(asked, [[`1,3,${LOOK},${LOOK}`, 'out']]); assert.equal(open, 0); await c.release(); assert.equal(open, -1);
});

test('buttons are what stands still while the match goes on', () => {
  const button: Paint = (u, v) => Math.abs(Math.hypot((u - .85) * W, (v - .8) * H) - 40) < 5 ? [230, 230, 230] : undefined as never, frames = Array.from({ length: 12 }, (_, i) => still(i, land(i, button)));
  const fixed = fixedOf(frames, make)!, at = (u: number, v: number) => fixed.at[Math.floor(v * fixed.height) * fixed.width + Math.floor(u * fixed.width)]; assert.ok(at(.85 + 40 / W, .8) > .5, 'the ring'); assert.ok(at(.3, .7) < .2 && at(.5, .55) < .2, 'the grass is free'); assert.equal(fixedOf(frames.slice(0, 5), make), null, 'five frames tell nothing');
});
test('a cut-out counts only where the player stands', () => {
  const figure = (left: number, right: number, top: number, bottom: number): Figure => ({ alpha: Float32Array.from({ length: 1e4 }, (_, i) => i % 100 >= left && i % 100 < right && i >= top * 100 && i < bottom * 100 ? 1 : 0), width: 100, height: 100, box: { x: 0, y: 0, width: W, height: H }, left, right, top, bottom, head: { x: (left + right) / 2, y: top + 5, r: 4, clear: true } }), size = { width: W, height: H };
  assert.ok(stands(figure(39, 52, 50, 81), size) > .4); assert.equal(stands(figure(39, 52, 10, 81), size), 0, 'a tree'); assert.equal(stands(figure(39, 52, 50, 62), size), 0, 'hangs in the air'); assert.equal(stands(figure(5, 20, 50, 81), size), 0, 'at the side'); assert.equal(stands(figure(20, 80, 50, 81), size), 0, 'a wall'); assert.equal(stands(figure(39, 54, 42, 81), size), 0, 'a rock behind him, up to the crosshair');
});
test('the best heroes come first, and without a network there are still scenes', async () => {
  const body: Paint = (u, v) => person(u, v) ? [90 + noise(u * 400, v * 200) * 90, 80, 60] : undefined as never, stills = Array.from({ length: 12 }, (_, i) => still(i * 10, land(i, body), { until: i === 7 ? .28 : 99, since: i === 3 ? 1 : 99 })), looked: Cut['box'][] = [];
  const found = await scenesOf(stills, cutter(person, looked), make, { heroes: 3, most: 5, patience: 1e9 }), heroes = found.filter(s => s.hero);
  assert.equal(heroes.length, 3); assert.ok(found.slice(0, 3).every(s => s.hero && s.hold > .12)); assert.ok(new Set(heroes.map(s => s.time)).size === 3 && !heroes.some(s => s.time === 30), 'the notice of an elimination lies on that back'); assert.ok(looked.length <= 7); assert.ok(Math.abs(looked[0].x - W * BACK.left) < 2);
  assert.ok(found.every(s => s.fixed) && found.some(s => s.aimed && s.time === 70));
  assert.ok((await scenesOf(stills.slice(0, 5), cutter(() => true), make, { most: 4 })).every(s => !s.hero), 'a mask over everything is no hero'); const plain = await scenesOf(stills.slice(0, 5), null, make); assert.ok(plain.length >= 3 && plain.every(s => !s.hero && !s.enemy)); assert.ok((await scenesOf(stills.slice(0, 4), cutter(person), make, { patience: -1 })).every(s => !s.hero), 'no time, no hero'); assert.equal((await scenesOf([still(1, () => [0, 0, 0])], null, make)).length, 1, 'even a black frame is a frame');
  const stop = new AbortController(); stop.abort(); await assert.rejects(scenesOf(stills.slice(0, 2), cutter(person), make, { signal: stop.signal }), { name: 'AbortError' });
});

test('frames are taken right before eliminations and away from their notices', () => {
  const keys = Array.from({ length: 100 }, (_, i) => i * 2), at = momentsToSee(keys, [50, 60, 61, 120, 150], 30); assert.ok(at.length <= 30 && at.length > 20); assert.deepEqual([...at].sort((a, b) => a - b), at); assert.ok(at.some(t => Math.abs(t - 49.72) < 1e-9)); assert.ok(at.filter(t => t % 2 === 0).every(t => ![50, 60, 61, 120, 150].some(k => t >= k - .1 && t < k + 3.6))); assert.ok(at[0] < 10 && at.at(-1)! > 180, 'from the whole recording');
  assert.deepEqual(momentsToSee([], [], 30), []); assert.ok(momentsToSee([1, 2, 3], [.1], 30).every(t => t >= 0));
});
test('covers never stop a film: without a decoder there are none, and only a stop is an error', async () => {
  const input: CoverInput = { film: new Blob([]), seconds: 600, kills: [], width: 1920, height: 1080, facts: {}, seed: 1 }; assert.deepEqual(await coversOf(input, new AbortController().signal), []); await assert.rejects(coversOf(input, AbortSignal.abort()), { name: 'AbortError' });
  // The thread falls over, says that it cannot, or answers.
  type Fake = { onmessage: (e: { data: unknown }) => void; onerror: (e: { message: string }) => void; terminate(): void }; const g = globalThis as Record<string, unknown>, before = [g.Worker, g.OffscreenCanvas, g.VideoDecoder]; let ended = 0, act: (w: Fake, job: { count: number }) => void = () => {};
  g.OffscreenCanvas = g.VideoDecoder = class {}; g.Worker = class { terminate() { ended++; } postMessage(job: { count: number }) { queueMicrotask(() => act(this as unknown as Fake, job)); } };
  try {
    act = w => w.onerror({ message: 'out of memory' }); assert.deepEqual(await coversOf(input, new AbortController().signal), []); act = w => w.onmessage({ data: { type: 'problem', text: 'нет ни одного кадра' } }); assert.deepEqual(await coversOf(input, new AbortController().signal), []);
    const covers = [{ file: new Blob(['x']), words: 'УНИЖАЮ С ЧИТАМИ' }]; act = (w, job) => { assert.equal(job.count, 3); w.onmessage({ data: { type: 'step' } }); w.onmessage({ data: { type: 'done', covers } }); }; assert.deepEqual(await coversOf(input, new AbortController().signal), covers);
    const stop = new AbortController(); act = () => stop.abort(); await assert.rejects(coversOf(input, stop.signal), { name: 'AbortError' }); assert.equal(ended, 4, 'every thread is closed');
  } finally { [g.Worker, g.OffscreenCanvas, g.VideoDecoder] = before; }
});
