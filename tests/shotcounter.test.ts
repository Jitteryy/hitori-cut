import test from 'node:test';
import assert from 'node:assert/strict';
import { flashesIn, flashRows, GLOW, lightOf, withFlashes } from '../src/auto/sound/flash';
import { createPanelFinder, createPanelSearch, createShotCounter, DIGITS, digitsOf, FULL, region, SCALES, soundDelay, templates, type Panel } from '../src/auto/sound/shotcounter';
import { nearest, SHAPE } from '../src/auto/sound/weapon';
import { KNOWN } from '../src/auto/sound/weapon.shapes';

// Small pictures drawn by the test itself; the clips that the rules were made on stay outside.
const noise = (seed: number) => () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
const shapes = templates();
/** The number as the game writes it, on a background that moves. */
function crop(n: number, scale: number, random: () => number, shift = 0): Uint8Array {
  const data = new Uint8Array(DIGITS.width * DIGITS.height * 4), shape = shapes[n * SCALES.length + scale];
  for (let y = 0; y < DIGITS.height; y++) for (let x = 0; x < DIGITS.width; x++) {
    const inside = x >= 4 && x < 40 && y >= 3 && y < 30, v = 90 + 30 * Math.sin((x + shift) / 9) + 12 * random() + (inside ? 1100 * shape[(y - 3) * 36 + x - 4] : 0);
    data.fill(Math.max(0, Math.min(255, v)), (y * DIGITS.width + x) * 4, (y * DIGITS.width + x) * 4 + 3);
  }
  return data;
}
const panel: Panel = { x: 600, y: 600, width: 166, height: 52, score: 9 };
/** Shots at `at`, from `full` rounds, sixty pictures a second. */
function piece(full: number, at: readonly number[], seconds: number, hide = (_: number) => false) {
  const counter = createShotCounter([panel], 1 / 60), random = noise(7); counter.piece(0, seconds);
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60, fired = at.filter(a => a <= t + 1e-6), since = fired.length ? t - fired[fired.length - 1] : 9;
    counter.add(t, [hide(i) ? Uint8Array.from({ length: DIGITS.width * DIGITS.height * 4 }, () => 120 + 90 * random()) : crop(full - fired.length, since < .034 ? 0 : since < .067 ? 1 : FULL, random, i)]);
  }
  return counter.finish()[0];
}
const row = (first: number, count: number, period: number) => Array.from({ length: count }, (_, i) => first + i * period);

test('the yellow frame of the weapon in hand is found, a yellow box of another form is not', () => {
  const box = region(1600, 720), random = noise(3), draw = (panels: { x: number; y: number; w: number; h: number }[]) => {
    const finder = createPanelFinder(box);
    for (let look = 0; look < 12; look++) {
      const data = new Uint8Array(box.width * box.height * 4); for (let p = 0; p < data.length; p += 4) { const v = 60 + 60 * random() + look * 5; data[p] = v; data[p + 1] = v; data[p + 2] = v; }
      const dot = (x: number, y: number) => { const p = (y * box.width + x) * 4; data[p] = 200; data[p + 1] = 180; data[p + 2] = 60; };
      for (const { x, y, w, h } of panels) { for (let i = 0; i <= w; i++) { dot(x + i, y); dot(x + i, y + h); } for (let i = 0; i <= h; i++) { dot(x, y + i); dot(x + w, y + i); } }
      finder.add(data);
    }
    return finder.finish();
  };
  const [found] = draw([{ x: 220, y: 330, w: 166, h: 52 }]);
  assert.ok(found && Math.abs(found.x - 220) <= 1 && Math.abs(found.y - 330) <= 1 && Math.abs(found.width - 166) <= 2, JSON.stringify(found));
  assert.equal(draw([{ x: 220, y: 330, w: 166, h: 90 }]).length, 0);
  assert.deepEqual(createPanelSearch(1600, 720).finish(), []);
  const digits = digitsOf(panel); assert.ok(digits.x === panel.x && digits.y + digits.height === panel.y + panel.height);
});

test('a long recording is searched for the panel with the memory of one piece, and finds the same', () => {
  const box = region(1600, 720), random = noise(5), PIECES = 14, looks = Array.from({ length: PIECES * 2 }, (_, look) => {
    const data = new Uint8Array(box.width * box.height * 4); for (let p = 0; p < data.length; p += 4) { const v = 60 + 50 * random(); data[p] = v; data[p + 1] = v; data[p + 2] = v; }
    // In the second match the weapons stand elsewhere.
    const dot = (x: number, y: number) => { const p = (y * box.width + x) * 4; data[p] = 200; data[p + 1] = 180; data[p + 2] = 60; }, [x, y] = look < PIECES ? [220, 330] : [90, 300];
    for (let i = 0; i <= 166; i++) { dot(x + i, y); dot(x + i, y + 52); } for (let i = 0; i <= 52; i++) { dot(x, y + i); dot(x + 166, y + i); }
    return data;
  });
  // Every piece by itself, and all of them together.
  const own = Array.from({ length: PIECES }, (_, i) => { const f = createPanelFinder(box); f.add(looks[i * 2]); f.add(looks[i * 2 + 1]); return f; }), all = createPanelFinder(box); for (const f of own) all.merge(f.seen());
  const best = [...own.flatMap(f => f.finish(2)), ...all.finish(3)].sort((a, b) => b.score - a.score)[0];
  const Real = globalThis.Float32Array; let taken = 0;
  globalThis.Float32Array = class extends Real { constructor(size: number) { super(size); taken += size * 4; } } as unknown as typeof Float32Array;
  try {
    const search = createPanelSearch(1600, 720), after: number[] = [];
    for (let i = 0; i < PIECES; i++) { search.piece(); search.add(looks[i * 2]); search.add(looks[i * 2 + 1]); after.push(taken); }
    const found = search.finish(); assert.equal(after[PIECES - 1], after[2], `${(after[PIECES - 1] - after[2]) / 1e6} MB more for ${PIECES - 3} pieces`);
    assert.deepEqual(found[0], { ...best, x: best.x + box.x, y: best.y + box.y });
    for (const [x, y] of [[220, 330], [90, 300]]) assert.ok(found.some(p => Math.abs(p.x - box.x - x) <= 1 && Math.abs(p.y - box.y - y) <= 1), JSON.stringify(found));
  } finally { globalThis.Float32Array = Real; }
});

test('every round is a shot at the picture where the number falls, in the rhythm of the weapon', () => {
  const at = row(.5, 12, .1), found = piece(25, at, 2.5);
  assert.equal(found.bursts.length, 1); assert.equal(found.bursts[0].shots.length, 12);
  assert.ok(Math.abs(found.bursts[0].period - .1) < .002);
  found.bursts[0].shots.forEach((s, i) => { assert.ok(Math.abs(s.time - at[i]) < .018, `${s.time} ${at[i]}`); assert.equal(s.left, 24 - i); assert.ok(s.confidence > .8); });
});

test('a number that cannot be read for a moment loses no shots, a new magazine is no shot', () => {
  const at = row(.5, 12, .1), found = piece(25, at, 2.5, i => i > 50 && i < 56);
  assert.equal(found.bursts.flatMap(b => b.shots).length, 12);
  // The number only stands, or only grows: nobody shoots.
  assert.equal(piece(25, [], 1.5).bursts.length, 0);
  const counter = createShotCounter([panel], 1 / 60), random = noise(5); counter.piece(0, 2); for (let i = 0; i < 120; i++) counter.add(i / 60, [crop(i < 60 ? 3 : 25, FULL, random, i)]);
  assert.equal(counter.finish()[0].bursts.length, 0);
});

test('shots under a title that hides the number are filled in where their count and the beat agree', () => {
  const at = row(.5, 26, .1), under = (from: number, to: number) => (i: number) => i / 60 > from && i / 60 < to, shotsOf = (p: ReturnType<typeof piece>) => p.bursts.flatMap(b => b.shots);
  const found = piece(30, at, 3.6, under(1.15, 2.45)), shots = shotsOf(found); assert.ok(found.numbers.includes(-1)); assert.equal(found.bursts.length, 1);
  assert.deepEqual(shots.map(s => s.left), Array.from(at, (_, i) => 29 - i)); assert.ok(shots.every((s, i) => Math.abs(s.even - at[i]) < .02 && s.confidence > .5), JSON.stringify(shots));
  // Four shots before the title are too few for the rhythm: the weapon is told by it, so it is taken from the whole row.
  const quick = row(.5, 26, .0865), [whole, ...others] = piece(30, quick, 3.2, under(.8, 1.75)).bursts; assert.equal(others.length, 0); assert.ok(Math.abs(whole.period - .0865) < .0006, `${whole.period}`);
  assert.equal(whole.shots.length, 26); assert.ok(whole.shots.every((s, i) => Math.abs(s.even - quick[i]) < .02), JSON.stringify(whole.shots.map((s, i) => s.even - quick[i])));
  // The finger was lifted somewhere under the title. Nobody knows when, so nothing is made up.
  const paused = [...row(.5, 10, .1), ...row(2.3, 10, .1)], seen = shotsOf(piece(30, paused, 3.6, under(1.15, 2.55))); assert.equal(seen.length, 14); assert.ok(seen.every(s => s.time < 1.15 || s.time > 2.55));
  // The weapon was put away and another one with a smaller number taken out: it shoots, but not in time with the first one.
  const counter = createShotCounter([panel], 1 / 60), random = noise(5), first = row(.5, 7, .1), second = row(2.55, 7, .1), fired = (list: number[], t: number) => list.filter(a => a <= t + 1e-6).length; counter.piece(0, 3.6);
  for (let i = 0; i < 216; i++) { const t = i / 60; counter.add(t, [under(1.15, 2.45)(i) ? Uint8Array.from({ length: DIGITS.width * DIGITS.height * 4 }, () => 120 + 90 * random()) : crop(t < 2 ? 30 - fired(first, t) : 15 - fired(second, t), FULL, random, i)]); }
  assert.equal(shotsOf(counter.finish()[0]).length, 14);
});
test('another weapon in the hand and a place without a counter give no shots', () => {
  const counter = createShotCounter([panel], 1 / 60), random = noise(5); counter.piece(0, 2); for (let i = 0; i < 120; i++) counter.add(i / 60, [crop(i < 60 ? 46 : i < 61 ? 44 : i < 62 ? 42 : 40, FULL, random, i)]);
  assert.equal(counter.finish()[0].bursts.length, 0);
  assert.equal(piece(25, [], 1.5, () => true).panel, null);
});

test('the sound of a recording that comes late is measured', () => {
  const random = noise(11), level = Float32Array.from({ length: 1200 }, () => -60 + 6 * random()), rows = [row(1, 14, .1), row(5, 10, .1), row(8, 12, .1)];
  for (const r of rows) for (const t of r) for (let i = 0; i < 9; i++) { const k = Math.round((t + .14) * 100) + i; level[k] = Math.max(level[k], -25 - 3 * i); }
  const found = soundDelay(rows.map(r => ({ period: .1, shots: r.map(t => ({ time: t, even: t, left: 1, confidence: 1 })) })), level, 100);
  assert.ok(found && Math.abs(found.delay - .14) < .02 && found.sure > 1.3, JSON.stringify(found));
  assert.equal(soundDelay([], level, 100), null);
});

test('flashes in a steady rhythm are shots, one that was not seen is filled in; a slow light is not', () => {
  const at = row(1, 10, .1).filter((_, i) => i !== 4), times = Array.from({ length: 180 }, (_, i) => i / 60), warm = times.map(t => at.some(a => t >= a - .001 && t < a + .034) ? 3 : 0);
  const [found, ...more] = flashRows(warm, times, 1 / 60);
  assert.equal(more.length, 0); assert.equal(found.shots.length, 10); assert.ok(Math.abs(found.period - .1) < .002); assert.ok(found.shots[4].confidence < found.shots[3].confidence);
  assert.deepEqual(flashRows(times.map(t => 3 + 3 * Math.sin(t * 6)), times, 1 / 60), []);
  // Somebody else's light beside a counter that stands still is no own shot; where the counter was hidden it is.
  const numbers = Int16Array.from(times, () => 25); assert.equal(withFlashes({ bursts: [], numbers, times, panel }, [found]).length, 0);
  assert.equal(withFlashes({ bursts: [], numbers: numbers.map((n, i) => i > 50 ? -1 : n), times, panel }, [found])[0].shots.length, 10); assert.equal(withFlashes({ bursts: [], numbers, times, panel: null }, [found]).length, 1);
});

test('a small flash in a sight is found over a bright meadow that moves, and a flicker in one spot is not a shot', () => {
  const times = Array.from({ length: 90 }, (_, i) => i / 30), fired = row(1, 10, .1);
  const picture = (t: number, flash: boolean, spot: boolean) => {
    const data = new Uint8Array(GLOW.width * GLOW.height * 4);
    for (let y = 0; y < GLOW.height; y++) for (let x = 0; x < GLOW.width; x++) { const lit = flash && Math.abs(x - 48) < 9 && Math.abs(y - 38) < 6 || spot && x < 3 && y < 3, grass = 150 + 20 * Math.sin(x / 9 + t * 5) + 25 * Math.sin(t * 3); data.set(lit ? [255, 215, 120, 255] : [grass + 20, grass + 10, grass * .4, 255], (y * GLOW.width + x) * 4); }
    return lightOf(data);
  };
  const lit = (t: number) => fired.some(a => t >= a - .001 && t < a + .034), [found, ...more] = flashesIn(times.map(t => picture(t, lit(t), false)), times, 1 / 30);
  assert.equal(more.length, 0); assert.equal(found.shots.length, 10); assert.ok(found.shots.every((s, i) => Math.abs(s.even - fired[i]) < .03), JSON.stringify(found.shots.map(s => s.even)));
  assert.deepEqual(flashesIn(times.map(t => picture(t, false, lit(t))), times, 1 / 30), []);
  // What the sum of the whole picture says about it: nothing.
  assert.deepEqual(flashRows(times.map(t => picture(t, lit(t), false).reduce((a, b) => a + b, 0) / 108), times, 1 / 30), []);
});

test('the shape of a weapon is known again, also one point aside', () => {
  for (const known of KNOWN) {
    const data = new Uint8Array(SHAPE.width * SHAPE.height * 4); for (let y = 0; y < SHAPE.height; y++) for (let x = 1; x < SHAPE.width; x++) data.fill(Math.max(0, Math.min(255, 100 + 1500 * known.shape[y * SHAPE.width + x - 1])), (y * SHAPE.width + x) * 4, (y * SHAPE.width + x) * 4 + 3);
    const found = nearest([data], KNOWN); assert.ok(found?.known === known && found.likeness > .8, `${known.name} ${found?.known.name} ${found?.likeness}`);
  }
});
