import test from 'node:test';
import assert from 'node:assert/strict';
import type { Clarity } from '../src/clarity';
import { brighter, countLight, graded, LIFT, parseGrade } from '../src/grade';
import { castOf, drawClear, lookOf, softLight, type Look, type Seen } from '../src/look';
import { createCamera, frameOf, lens } from '../src/youtube/paint';

const picture = (colour: (x: number, y: number) => readonly number[], width = 96, height = 48): Seen => ({ width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => { const p = i >> 2; return i % 4 === 3 ? 255 : colour(p % width, Math.floor(p / width))[i % 4]; }) });
const mean = (counts: Uint32Array, of: (v: number) => number) => { let sum = 0, all = 0; counts.forEach((n, i) => { sum += n * of(i / 255); all += n; }); return sum / all; };
const lightOf = (p: Seen) => { const counts = new Uint32Array(256); countLight(p.data, counts); return counts; };

test('a usual recording gets the brightness of the best channels, a dark one at most a third more, a bright one nothing', () => {
  const ramp = (from: number, to: number) => picture((x, y) => { const v = from + (to - from) * (x + y * 96) / (96 * 48); return [v, v, v]; });
  for (const [from, to, least, most] of [[10, 200, .5, .57], [20, 235, .53, .58], [2, 110, .26, .31]]) {
    const counts = lightOf(ramp(from, to)), span = { black: .02, white: .9 }, gamma = brighter(counts, span), after = mean(counts, v => graded({ ...span, gamma }, v));
    assert.ok(gamma >= LIFT && gamma <= 1); assert.ok(after >= least && after <= most, `${from}..${to}: ${after}`);
  }
  assert.equal(brighter(lightOf(ramp(120, 250)), { black: .05, white: 1 }), 1);
});
test('half of a colour cast goes, coloured fog does not count and nothing gets darker by it', () => {
  const cold = picture((x) => { const v = 80 + x; return [v * .94, v, v * 1.06]; }), fog = picture((x) => [60 + x / 4, 130 + x / 2, 50]), clean = picture((x) => [60 + x, 60 + x, 60 + x]);
  assert.equal(castOf(fog), null);
  const { tint, ...grade } = lookOf([cold, fog, cold])!; parseGrade(grade);
  assert.ok(tint[0] > 1.02 && tint[0] <= 1.045 && tint[2] < .98 && tint[2] >= .955, `${tint}`);
  assert.ok(Math.abs(tint[0] * .2126 + tint[1] * .7152 + tint[2] * .0722 - 1) < .002);
  assert.deepEqual(lookOf([clean])!.tint, [1, 1, 1]); assert.deepEqual(lookOf([fog])!.tint, [1, 1, 1]); assert.equal(lookOf([]), undefined);
});
test('black bars of a recording are not taken for its shadows', () => {
  const barred = picture((_, y) => { const v = y < 8 || y >= 40 ? 0 : 90 + y; return [v, v, v]; });
  assert.equal(lookOf([barred], { top: 8 / 48, bottom: 40 / 48 })!.black, .055);
});
test('the card draws the same part at the same place, and without it one bright sheet lies over the picture and nothing else', () => {
  const look: Look = { black: .03, white: .9, gamma: .8, tint: [1, 1, 1] }, framing = { ...frameOf(1920, 1080, { x: 0, y: 0, width: 1600, height: 690 }), clear: { width: 1600, height: 720, look } }, eye = { scale: 1.1, x: .4, y: .6 }, seen = lens(framing, eye);
  const drawn: { filter: string; at: number[] }[] = [], sheets: { how: string; filter: string; style: string; at: number[] }[] = [], kept: object[] = [];
  const ctx = { filter: 'contrast(1.1)', globalCompositeOperation: 'source-over', fillStyle: '', save() { kept.push({ filter: ctx.filter, globalCompositeOperation: ctx.globalCompositeOperation }); }, restore() { Object.assign(ctx, kept.pop()); }, fillRect(...at: number[]) { sheets.push({ how: ctx.globalCompositeOperation, filter: ctx.filter, style: ctx.fillStyle, at }); } };
  const sample = { draw: (_: unknown, ...at: number[]) => { drawn.push({ filter: ctx.filter, at }); } }, asked: number[][] = []; let closed = 0;
  const card = (works: boolean): Clarity => ({ draw: (_s, _c, w, h, place, window, given) => { assert.equal(given, look); asked.push([w, h, place.x, place.y, place.width, place.height, window.x, window.y, window.width, window.height]); return works; }, dispose() { closed++; } });
  const camera = createCamera(1920, 1080, card(true)); camera.draw(ctx as never, sample as never, framing, eye); assert.equal(drawn.length + sheets.length, 0);
  const [w, h, x, y, wide, tall] = asked[0]; assert.deepEqual([w, h], [1600, 720]); assert.deepEqual(asked[0].slice(6), [0, 0, 1920, 1080]);
  assert.ok(Math.abs(x + seen.x * wide / w) < 1e-6 && Math.abs(y + seen.y * tall / h) < 1e-6 && Math.abs(seen.width * wide / w - 1920) < 1e-6 && Math.abs(seen.height * tall / h - 1080) < 1e-6);
  camera.dispose(); assert.equal(closed, 1);
  createCamera(1920, 1080, card(false)).draw(ctx as never, sample as never, framing, eye); createCamera(1920, 1080, null).draw(ctx as never, sample as never, framing, eye);
  assert.equal(drawn.length, 2); assert.equal(sheets.length, 2); for (const d of drawn) assert.deepEqual(d, { filter: 'contrast(1.1)', at: [seen.x, seen.y, seen.width, seen.height, 0, 0, 1920, 1080] });
  assert.equal(sheets[0].how, 'soft-light'); assert.equal(sheets[0].filter, 'none'); assert.deepEqual(sheets[0].at, [0, 0, 1920, 1080]); assert.ok(Number(sheets[0].style.match(/\d+/)![0]) > 150);
  assert.equal(ctx.filter, 'contrast(1.1)'); assert.equal(ctx.globalCompositeOperation, 'source-over');
  // Without a correction there is no sheet, and a recording that is made smaller goes the plain way.
  sheets.length = 0; drawClear(ctx as never, sample as never, { width: 1600, height: 720 }, seen, framing.window, null); assert.equal(sheets.length, 0); assert.equal(softLight({ black: 0, white: 1, gamma: 1 }), 0);
  asked.length = 0; drawClear(ctx as never, sample as never, { width: 3200, height: 1440 }, { x: 0, y: 0, width: 3200, height: 1440 }, framing.window, card(true)); assert.equal(asked.length, 0);
});
