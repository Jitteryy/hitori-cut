import test from 'node:test';
import assert from 'node:assert/strict';
import { blackBorders, GAME_LINE, insideBorders } from '../src/auto/borders';
import type { Card, Shot } from '../src/youtube/contracts';
import { bitrateOf, buildingNote, runsOf, sizeOf, steady } from '../src/youtube/film';
import { accentSpot, belowName, cameraAt, cardsAt, frameOf, framingOf, lens, placeOf, MAX_SIDES, NAMED_SIDES, SPOTS, wordsUnder } from '../src/youtube/paint';
import { createParts } from '../src/youtube/parts';
import { filmTrouble, renderYouTube } from '../src/youtube/render';
import { place } from '../src/youtube/timeline';

const whole = (width: number, height: number) => ({ x: 0, y: 0, width, height });
const shot = (from: number, to: number, more: Partial<Shot> = {}): Shot => ({ id: `${from}`, sourceId: 'a', from, to, speed: 1, sound: 1, ...more });

test('recordings of phones fill the frame without stretching, others stand on a blurred copy', () => {
  for (const [w, h] of [[1600, 716], [1600, 720], [1556, 720], [1280, 640], [1920, 1080], [2340, 1080], [1280, 720]]) {
    const { view, window, filled } = frameOf(1920, 1080, whole(w, h)); assert.equal(filled, false, `${w}x${h}`); assert.deepEqual(window, whole(1920, 1080));
    assert.ok(1 - view.width / w < MAX_SIDES + .03 && view.height === h); assert.ok(Math.abs(view.x - (w - view.width) / 2) < 1e-9, 'the crosshair stays in the middle'); assert.ok(Math.abs(view.width / view.height - 16 / 9) < 1e-6);
  }
  for (const [w, h] of [[2520, 1000], [1030, 720], [900, 720], [720, 1280], [2560, 1600]]) {
    const { view, window, filled } = frameOf(1280, 720, whole(w, h)); assert.equal(filled, true, `${w}x${h}`); assert.ok(view.width >= w * (1 - MAX_SIDES) - 1e-9 && view.height === h, 'nothing more is lost');
    assert.ok(Math.abs(window.width / window.height / (view.width / view.height) - 1) < .006, 'not stretched'); assert.ok(window.x === 0 || window.y === 0); assert.ok(window.x * 2 + window.width === 1280 && window.y * 2 + window.height === 720);
  }
});
test('a name at the top goes, and the rest fills the frame without bars', () => {
  for (const [w, h, trim] of [[1600, 716, .157], [1560, 720, .174], [1280, 720, .116]]) {
    const { view, filled } = frameOf(1920, 1080, belowName(whole(w, h), h * trim), NAMED_SIDES);
    assert.equal(filled, false, `${w}x${h}`); assert.ok(view.y >= h * trim - 1e-9 && Math.abs(view.y + view.height - h) < h * .03, 'the weapons stay'); assert.ok(Math.abs(view.x * 2 + view.width - w) < 1e-6 && Math.abs(view.width / view.height - 16 / 9) < 1e-6);
  }
  const { view, filled } = frameOf(1280, 720, belowName(whole(1030, 720), 720 * .138), NAMED_SIDES); assert.equal(filled, true); assert.ok(view.width === 1030 && Math.abs(view.y - 99.36) < 1e-6);
  assert.deepEqual(belowName({ x: 0, y: 120, width: 720, height: 400 }, 60), { x: 0, y: 120, width: 720, height: 400 }, 'the name stood on a black border');
});
test('the line with the version goes from every long video, and the frame is neither stretched nor surrounded', () => {
  const none = { left: 0, top: 0, right: 0, bottom: 0 }, frame = { width: 1920, height: 1080 };
  for (const [w, h] of [[1600, 716], [1600, 720], [1560, 720], [1280, 640], [1920, 1080], [1280, 720]]) for (const trim of [0, .15]) {
    const { view, window, filled } = framingOf(frame, { width: w, height: h }, none, trim), before = frameOf(1920, 1080, belowName(whole(w, h), h * trim), trim ? NAMED_SIDES : undefined);
    assert.equal(filled, false, `${w}x${h}`); assert.deepEqual(window, before.window); assert.ok(Math.abs(view.width / view.height - 16 / 9) < 1e-6); assert.ok(Math.abs(view.x * 2 + view.width - w) < 1e-6, 'the crosshair stays in the middle');
    assert.ok(h - view.y - view.height >= h * GAME_LINE - 1e-6 && h - view.y - view.height < h * (GAME_LINE + .02)); assert.ok(view.width < before.view.width && view.width > before.view.width * (1 - GAME_LINE * 1.2), 'only a little closer');
  }
  // A tablet still stands on its blurred copy, with its whole width.
  const tablet = framingOf(frame, { width: 1030, height: 720 }, none); assert.equal(tablet.filled, true); assert.deepEqual([tablet.view.x, tablet.view.y, tablet.view.width], [0, 0, 1030]); assert.ok(Math.abs(tablet.view.height - 720 * (1 - GAME_LINE)) < 1e-9);
  // Counted from the lower edge of the game, not of the black bar under it.
  const { view } = framingOf(frame, { width: 1280, height: 640 }, { ...none, top: .05, bottom: .05 }); assert.ok(Math.abs(view.y - 32) < 1e-9 && Math.abs(view.y + view.height - (608 - 576 * GAME_LINE)) < 1e-6);
});
test('black borders of a recording are found, a dark tunnel is not taken for one', () => {
  const w = 160, h = 90, look = (lit: (x: number, y: number) => number) => Uint8Array.from({ length: w * h }, (_, i) => lit(i % w, Math.floor(i / w)));
  const wide = Array.from({ length: 5 }, (_, n) => look((x, y) => y < 10 || y >= 80 ? 3 : 60 + (x * 7 + y * 3 + n * 11) % 120)), found = blackBorders(wide, w, h);
  assert.deepEqual([found.left, found.right], [0, 0]); assert.ok(found.top >= 10 / 90 && found.top < 13 / 90 && found.bottom >= 10 / 90);
  const inside = insideBorders(1600, 900, found); assert.ok(inside.y >= 100 && inside.height < 700 && inside.width === 1600);
  // A game in the middle of an upright recording: three quarters are black.
  const tall = Array.from({ length: 4 }, (_, n) => look((x, y) => y < 34 || y >= 56 ? 0 : 90 + (x + n) % 90)); assert.ok(blackBorders(tall, w, h).top > .36);
  assert.deepEqual(blackBorders(Array.from({ length: 8 }, () => look((x, y) => x > 60 && x < 75 && y > 40 && y < 45 ? 200 : 6)), w, h), { left: 0, top: 0, right: 0, bottom: 0 }, 'too dark to tell');
  assert.deepEqual(blackBorders([...wide.slice(0, 3), look(() => 120)], w, h), { left: 0, top: 0, right: 0, bottom: 0 }, 'one bright look is enough to say no');
});
test('the camera moves evenly, never leaves the picture and does not jump at a joint', () => {
  const places = place({ fps: 60, shots: [shot(1, 3), shot(3, 5, { zoom: { from: 1, to: 1.1, x: .5, y: .5 } }), shot(5, 6, { speed: .5, zoom: { from: 1.1, to: 1.25, x: .6, y: .4 } }), shot(6, 6, { hold: 1, zoom: { from: 1.25, to: 1.25, x: .6, y: .4 } }), shot(20, 22, { zoom: { from: 1, to: 1.2, x: .5, y: .5 } })] });
  assert.equal(cameraAt(places, 0, 1).scale, 1);
  const scale = (i: number, share: number) => cameraAt(places, i, places[i].start + places[i].seconds * share).scale;
  for (const i of [1, 2, 3, 4]) { const { from, to } = places[i].shot.zoom!; assert.ok(Math.abs(scale(i, 0) - from) < 1e-9 && Math.abs(scale(i, 1) - to) < 1e-9); for (let s = 0; s < 1; s += .05) assert.ok(scale(i, s + .05) >= scale(i, s) - 1e-9); }
  assert.ok(scale(1, .02) - 1 < .0003, 'softly out of the still picture'); assert.ok(scale(4, .02) - 1 > .002, 'after a cut it is already moving'); assert.ok(1.25 - scale(2, .98) < .0006, 'softly into the still one');
  const view = { x: 160, y: 0, width: 1280, height: 720 };
  for (const x of [0, .3, 1]) for (const y of [0, .5, 1]) { const seen = lens({ view }, { scale: 1.4, x, y }); assert.ok(seen.x >= view.x - 1e-9 && seen.y >= -1e-9 && seen.x + seen.width <= view.x + view.width + 1e-9 && seen.y + seen.height <= view.height + 1e-9); assert.ok(Math.abs((view.x + view.width * x - seen.x) / seen.width - x) < 1e-9, 'the point stays where it was'); }
});
test('words come softly, stand still and go before the next ones', () => {
  const cards: Card[] = [{ kind: 'chapter', at: 1, seconds: 2.5, text: 'Заход первый' }, { kind: 'accent', at: 5, seconds: 1, text: 'Минус два' }];
  assert.deepEqual(cardsAt(cards, .99), []); assert.deepEqual(cardsAt(cards, 3.5), []); assert.deepEqual(cardsAt(cards, 6), []);
  const [first] = cardsAt(cards, 1.05), [still] = cardsAt(cards, 2.2), [later] = cardsAt(cards, 2.6), [gone] = cardsAt(cards, 3.45);
  assert.ok(first.away > .5 && first.alpha < .5); assert.deepEqual(still, { index: 0, alpha: 1, away: 0, line: 1, scale: 1 }); assert.deepEqual(still, later, 'nothing is drawn anew while it stands'); assert.ok(gone.alpha < .2 && gone.alpha > 0);
  assert.ok(cardsAt(cards, 5)[0].alpha > .3); assert.equal(cardsAt(cards, 5.4)[0].scale, 1);
  // The compass above, the crosshair in the middle, the kill notice and the weapons below stay free.
  assert.ok(SPOTS.accent.y - .05 > .07 && SPOTS.accent.y + .05 < .3); assert.ok(SPOTS.chapter.x + SPOTS.chapter.width < .36 && SPOTS.chapter.y < .84); assert.ok(SPOTS.counter.x < .2 && SPOTS.counter.y < .2);
});
test('an accent keeps away from words that stay in a recording, or is left out', () => {
  const y = SPOTS.accent.y, note = { left: .68, right: .9, top: .13, bottom: .24 }, clear = (wide: number, tall: number, spot: ReturnType<typeof accentSpot>, a: typeof note) => { assert.ok(spot); const half = wide * spot.size / 2; assert.ok(spot.x + half <= a.left - .03 + 1e-6 || spot.x - half >= a.right + .03 - 1e-6, JSON.stringify(spot)); assert.ok(spot.x - half > .18 && spot.x + half < .82); return spot; };
  assert.deepEqual(accentSpot(.5, .07, []), { x: .5, size: 1 }); assert.deepEqual(accentSpot(.5, .07, [{ ...note, top: y + .1, bottom: .5 }]), { x: .5, size: 1 }, 'far below nothing is in the way');
  const moved = clear(.44, .07, accentSpot(.44, .07, [note]), note); assert.deepEqual([moved.size, moved.x < .5], [1, true]);
  assert.ok(clear(.52, .07, accentSpot(.52, .07, [note]), note).size < 1, 'a long word gets smaller');
  assert.equal(accentSpot(.3, .07, [{ left: .3, right: .7, top: .1, bottom: .2 }]), null); assert.equal(accentSpot(.56, .07, [{ ...note, left: .5 }]), null);
});
test('words of a recording are found where the frame shows them', () => {
  // The caption of a phone recording without its top: the frame begins lower and is narrower than the recording.
  const framing = frameOf(1920, 1080, belowName(whole(1600, 716), 716 * .163), NAMED_SIDES), marks = [{ left: 1000, right: 1240, top: 190, bottom: 240 }], seenAs = new Map([['a', { framing, marks }]]), places = place({ fps: 30, shots: [shot(0, 4), shot(8, 12, { sourceId: 'b' }), shot(6, 8, { zoom: { from: 1, to: 1.06, x: .5, y: .5 } })] });
  const [first] = wordsUnder({ at: 1, seconds: 1 }, places, 1920, 1080, seenAs), { view } = framing;
  assert.ok(Math.abs(first.left - (1000 - view.x) / view.width) < 1e-9 && Math.abs(first.top - (190 - view.y) / view.height) < 1e-9); assert.ok(first.top > .1 && first.top < .15 && first.left > .6, JSON.stringify(first));
  assert.deepEqual(wordsUnder({ at: 5, seconds: 1 }, places, 1920, 1080, seenAs), [], 'the other recording has none');
  const close = wordsUnder({ at: 9, seconds: 1 }, places, 1920, 1080, seenAs); assert.ok(Math.max(...close.map(a => a.right)) > first.right, 'the camera brings them closer');
});
test('one decoder reads what lies close together, and no frame is doubled by a trembling clock', () => {
  assert.deepEqual(runsOf(place({ fps: 30, shots: [shot(1, 3), shot(3, 4, { speed: .5 }), shot(4, 4, { hold: 1 }), shot(4.5, 6), shot(12, 14), shot(2, 3), shot(3, 4, { sourceId: 'b' })] })), [0, 0, 0, 0, 1, 2, 3]);
  for (const [period, step] of [[1 / 60, 1 / 60], [1 / 30, 1 / 60], [1 / 60, 1 / 120], [1 / 60, 1 / 30]]) for (const phase of [0, .001, .5, .999]) {
    const clock = Array.from({ length: 400 }, (_, i) => i * period + (i * 7919 % 5 - 2) * .0004), at = (10 + phase) * period, shown = (time: number) => { let i = 0; while (i + 1 < clock.length && clock[i + 1] <= time + 1e-7) i++; return i; };
    const start = shown(at), shift = steady(clock[start], at, step, period), seen = Array.from({ length: 90 }, (_, n) => shown(at + n * step + shift)), wanted = Array.from({ length: 90 }, (_, n) => start + Math.floor((n + .5) * step / period + 1e-6 * (step < period ? 0 : 1)));
    assert.deepEqual(seen, step > period ? Array.from({ length: 90 }, (_, n) => start + n * 2) : wanted, `${period} ${step} ${phase}`); assert.ok(Math.abs(shift) <= period);
  }
});
test('a file written out of order comes out whole, and a hole is never given away', async () => {
  const bytes = (...v: number[]) => Uint8Array.from(v) as Uint8Array<ArrayBuffer>, parts = createParts();
  parts.write(0, bytes(0, 0, 0, 0)); parts.write(4, bytes(5, 6, 7, 8)); parts.write(8, bytes(9)); parts.write(0, bytes(1, 2)); parts.write(2, bytes(3, 4, 50)); parts.write(4, bytes(5)); parts.write(3, bytes());
  assert.deepEqual([...new Uint8Array(await parts.finish().arrayBuffer())], [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const broken = createParts(); broken.write(0, bytes(1)); broken.write(3, bytes(2)); assert.throws(() => broken.finish(), /не хватает куска/);
});
test('size, speed and words about the progress', () => {
  assert.equal(bitrateOf({ height: 1080, fps: 60 }), 12e6); assert.equal(bitrateOf({ height: 1080, fps: 30 }), 8e6); assert.equal(bitrateOf({ height: 720, fps: 30 }), 5e6);
  // A long film still fits into «Мои видео», a film of eight minutes loses nothing.
  assert.ok(sizeOf({ height: 1080, fps: 60 }, 480) > .8e9); assert.equal(bitrateOf({ height: 1080, fps: 60 }, 480), 12e6); assert.equal(bitrateOf({ height: 1080, fps: 30 }, 720), 8e6);
  for (const seconds of [720, 900, 1200, 1500]) assert.ok(bitrateOf({ height: 1080, fps: 30 }, seconds) * 1.05 * seconds / 8 < 1024 ** 3 - 2e7, `${seconds}`); assert.equal(bitrateOf({ height: 1080, fps: 60 }, 9000), 6e6);
  assert.equal(buildingNote(2, 500, 3), 'Собираю видео: 0:02 из 8:20'); assert.equal(buildingNote(130, 520, 100), 'Собираю видео: 2:10 из 8:40, осталось минут 5'); assert.match(buildingNote(400, 520, 200), /около минуты$/); assert.match(buildingNote(500, 520, 200), /меньше минуты$/);
});
test('a browser that cannot do it is told before the work, and a stopped job never begins', async () => {
  assert.match(await filmTrouble({ width: 1280, height: 720, fps: 30 }) ?? '', /Chrome или Edge/);
  const project = { version: 1 as const, width: 1280 as const, height: 720 as const, fps: 30 as const, shots: [shot(0, 1)], narration: [], cards: [], cues: [], chapters: [], music: null, gameUnder: 1, logoOpacity: 0, counter: false, outro: null, title: '' };
  await assert.rejects(renderYouTube(project, { recordings: new Map(), speech: [] }, { signal: AbortSignal.abort(), onProgress() {} }), { name: 'AbortError' });
  await assert.rejects(renderYouTube(project, { recordings: new Map(), speech: [] }, { signal: new AbortController().signal, onProgress() {} }), /Chrome или Edge/);
});
test('a covered line follows the picture of the recording and its slow camera', () => {
  const framing = framingOf({ width: 1920, height: 1080 }, { width: 1600, height: 720 }, { left: 0, right: 0, top: 0, bottom: 0 }, .128), part = { left: 172.8, right: 416, top: 534.2, bottom: 699.8 }, still = placeOf(part, framing, { scale: 1, x: .5, y: .5 })!, near = placeOf(part, framing, { scale: 1.06, x: .5, y: .5 })!;
  // It begins left of the frame and ends before the weapons.
  assert.ok(still.x < 0 && still.x + still.width > 260 && still.x + still.width < 270 && still.y > 790 && still.y + still.height > 1080);
  assert.ok(Math.abs(near.width / still.width - 1.06) < 1e-9 && near.x < still.x);
  assert.equal(placeOf({ left: 20, right: 200, top: 500, bottom: 560 }, framing, { scale: 1, x: .5, y: .5 }), null);
});
