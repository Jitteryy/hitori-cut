import test from 'node:test';
import assert from 'node:assert/strict';
import { HEIGHT, LOOKS, setWords, WIDTH, type Context } from '../src/youtube/cover-art';
import { cleanCut, type Cut, type Figure } from '../src/youtube/cover-hero';
import { markOf } from '../src/youtube/cover-plain';
import { blur, boxBlur, dice, distance, grade, guided, type Pixels } from '../src/youtube/cover-pixels';
import type { Found } from '../src/youtube/cover-scenes';
import { killsText, withinMinutes, WORTH } from '../src/youtube/cover-words';
import { CORNER, coverWords, dirtOf, drawCover, makeCover, makeCovers, MAX_BYTES, placeWords, planCover, scoreFrame, type Make, type Scene } from '../src/youtube/cover';

/* ---------- helpers ---------- */

const picture = (width: number, height: number, colour: (x: number, y: number) => readonly [number, number, number]): Pixels => { const data = new Uint8ClampedArray(width * height * 4); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const [r, g, b] = colour(x, y), p = (y * width + x) * 4; data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255; } return { data, width, height }; };
const noise = (x: number, y: number) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };
/** A field, trees and a sky: what a good frame looks like. Nothing in it is quite level or upright, as in the game. */
const field = (x: number, y: number, h: number): [number, number, number] => { const n = noise(x, y) * 26 + noise(x >> 3, y >> 3) * 60 + (x % 320 + y * .8 > 230 ? 95 : 0); return y < h * .4 + x % 320 * .06 ? [60 + (x % 320 >> 4), 120 + (y >> 1), 205] : [50 + n * .7, 70 + n * .7, 22 + n * .2]; };
const mask = (width: number, height: number, at: (x: number, y: number) => boolean | number): Cut => ({ box: { x: 0, y: 0, width, height }, mask: Uint8Array.from({ length: width * height }, (_, i) => Number(at(i % width, Math.floor(i / width))) * 255) });
/** A back with a head, 80 wide and 130 high. */
const person = (x: number, y: number) => Math.hypot(x - 100, y - 50) < 18 || (x > 60 && x < 140 && y > 66 && y < 180);
const figureOf = (cut: Cut, floor?: number): Figure => { const f = cleanCut(cut, floor); assert.equal(typeof f, 'object', String(f)); return f as Figure; };

type Call = readonly [string, ...unknown[]];
/** How high letters of 100 pixels reach in the font of the covers: the dots of Ё and Й stand a third of a letter above the others. */
const reach = (text: string) => /[ЁЙ]/.test(text) ? 101 : 75;
/** A canvas that draws nothing and remembers everything. Pictures read from it are a field. */
function bench(calls: Call[] = []): Make {
  return ((width: number, height: number) => {
    let depth = 0; const state: Record<string, unknown> = { font: '900 100px x' }, stops = { addColorStop: (at: number, colour: string) => { assert.ok(at >= 0 && at <= 1); calls.push(['stop', at, colour]); } };
    const own: Record<string, unknown> = {
      canvas: { width, height, convertToBlob: async ({ type, quality }: { type: string; quality: number }) => new Blob([new Uint8Array(Math.round(3_000_000 * quality ** 3))], { type }) },
      save: () => { depth++; calls.push(['save']); }, restore: () => { assert.ok(--depth >= 0, 'restored too often'); calls.push(['restore']); },
      measureText: (text: string) => ({ width: text.length * .84 * Number(/(\d+(\.\d+)?)px/.exec(String(state.font))![1]), actualBoundingBoxAscent: reach(text) * Number(/(\d+(\.\d+)?)px/.exec(String(state.font))![1]) / 100 }),
      createLinearGradient: () => stops, createRadialGradient: () => stops, getTransform: () => ({}),
      getImageData: (_x: number, _y: number, w: number, h: number) => { assert.ok(w > 0 && h > 0 && Number.isInteger(w) && Number.isInteger(h)); return picture(w, h, (x, y) => field(x, y, h)); },
      depth: () => depth,
    };
    const ctx: unknown = new Proxy(own, {
      get: (_, key: string) => key in own ? own[key] : key in state ? state[key] : (...args: unknown[]) => { for (const a of args) if (typeof a === 'number') assert.ok(Number.isFinite(a), `${key}(${args.join()})`); calls.push([key, ...args.map(a => typeof a === 'object' && a ? '{}' : a)]); },
      set: (_, key: string, value: unknown) => { assert.notEqual(key, 'filter', 'Safari has no filters'); state[key] = value; calls.push([`=${key}`, typeof value === 'object' ? '{}' : value]); return true; },
    });
    return { width, height, getContext: () => ctx } as unknown as OffscreenCanvas;
  }) as unknown as Make;
}
const image = {} as CanvasImageSource;
const scene = (more: Partial<Scene> = {}): Scene => ({ picture: image, width: 1600, height: 720, ...more });
const hero = (): Scene['hero'] => ({ ...mask(200, 180, person), box: { x: 560, y: 330, width: 288, height: 259 }, width: 200, height: 180 });

/* ---------- words ---------- */

test('numbers of a cover stand with the right word', () => {
  assert.deepEqual([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111, 112, 122].map(killsText), ['1 КИЛЛ', '2 КИЛЛА', '4 КИЛЛА', '5 КИЛЛОВ', '11 КИЛЛОВ', '12 КИЛЛОВ', '14 КИЛЛОВ', '21 КИЛЛ', '22 КИЛЛА', '25 КИЛЛОВ', '101 КИЛЛ', '111 КИЛЛОВ', '112 КИЛЛОВ', '122 КИЛЛА']);
  assert.deepEqual([1, 3, 11, 14, 21, 32].map(withinMinutes), ['ЗА 1 МИНУТУ', 'ЗА 3 МИНУТЫ', 'ЗА 11 МИНУТ', 'ЗА 14 МИНУТ', 'ЗА 21 МИНУТУ', 'ЗА 32 МИНУТЫ']);
});
test('a cover says only what the caller knows', () => {
  for (let seed = 0; seed < 60; seed++) {
    for (const { top, bottom } of coverWords({}, seed)) { const text = `${top} ${bottom}`; assert.doesNotMatch(text, /\d|ОДИН|СОЛО|ПОДРЯД|ЦЕЛ|ВСЯ|СТЕН|ВИЖУ|СПРЯТАТЬСЯ/, text); }
    const list = coverWords({ kills: 25, minutes: 14, streak: 6, whole: true, money: 3_388_000 }, seed);
    for (const { top, bottom } of list) for (const number of `${top} ${bottom}`.replace(/(\d) (?=\d)/g, '$1').match(/\d+/g) ?? []) assert.ok(['25', '14', '6', '3388000'].includes(number), number);
    assert.ok(list.slice(0, 3).some(w => /\d/.test(w.top)), 'a number among the first three'); assert.ok(list.slice(0, 3).some(w => !/\d/.test(w.top + w.bottom)), 'and a boast');
  }
  const said = (facts: Parameters<typeof coverWords>[0]) => coverWords(facts, 3).map(w => `${w.top} ${w.bottom}`);
  assert.ok(said({ solo: true }).includes('ОДИН ПРОТИВ ВСЕХ')); assert.ok(said({ kills: 25 }).includes('25 КИЛЛОВ С ЧИТАМИ')); assert.ok(!said({ kills: 25, minutes: 14 }).some(t => t.includes('ЗА КАТКУ'))); assert.ok(said({ kills: 22, whole: true }).includes('22 КИЛЛА ЗА КАТКУ'));
  assert.ok(!said({ kills: WORTH.kills - 1 }).some(t => /\d/.test(t)), 'nobody boasts of four'); assert.ok(!said({ kills: Number.NaN, minutes: -3, streak: Infinity }).some(t => /\d|NaN|Inf/.test(t))); assert.ok(said({ sight: true }).includes('ВИЖУ ВСЕХ СКВОЗЬ СТЕНЫ'));
});
test('texts are short, clean and different from film to film', () => {
  const all = coverWords({ kills: 125, minutes: 21, streak: 12, whole: true, solo: true, sight: true, money: 3_388_000 }, 1); assert.ok(all.length > 50); assert.equal(new Set(all.map(w => `${w.top}|${w.bottom}`)).size, all.length);
  for (const { top, bottom } of all) { const text = `${top} ${bottom}`, count = text.replace(/(\d) (?=\d)/g, '$1').split(' ').length; assert.ok(count >= 2 && count <= 5, text); assert.ok(top.length <= 14 && bottom.length <= 14, text); assert.equal(text, text.toUpperCase()); assert.doesNotMatch(text, /БЕСПЛАТН|БАН|СКАМ|ОБМАН|PUBG|@/, text); }
  assert.deepEqual(coverWords({ kills: 25 }, 8), coverWords({ kills: 25 }, 8)); const first = new Set(Array.from({ length: 40 }, (_, seed) => coverWords({}, seed)[0].top)); assert.ok(first.size > 14, `${first.size} beginnings`);
});

/* ---------- pixels ---------- */

test('blurs keep the mean, a flat plane stays flat, distances are right', () => {
  const flat = new Float32Array(40 * 30).fill(.4); for (const plane of [boxBlur(flat, 40, 30, 5), blur(flat, 40, 30, 3), guided(flat, flat, 40, 30, 4, .01)]) for (const v of plane) assert.ok(Math.abs(v - .4) < 1e-5);
  const d = distance(i => i === 5 * 40 + 7, 40, 30, 100); assert.ok(Math.abs(d[5 * 40 + 10] - 3) < 1e-6 && Math.abs(d[9 * 40 + 10] - 5) < 1e-6); assert.equal(distance(() => false, 10, 10, 6)[3], 6);
  const a = dice(4), b = dice(4); assert.deepEqual([a(), a(), a()], [b(), b(), b()]); assert.notEqual(dice(4)(), dice(5)());
});
test('the grade makes a dull picture richer without crushing it, and an edge gets no halo', () => {
  const w = 240, h = 136, shot = picture(w, h, (x, y) => { const n = noise(x >> 1, y >> 1) * 20; return x < 120 ? [70 + n, 82 + n, 60 + n] : [128 + n, 140 + n, 158 + n]; }), before = shot.data.slice();
  const spread = (d: Uint8ClampedArray) => { let sum = 0, rich = 0, black = 0, white = 0; const l: number[] = []; for (let p = 0; p < d.length; p += 4) { const top = Math.max(d[p], d[p + 1], d[p + 2]), low = Math.min(d[p], d[p + 1], d[p + 2]); rich += top ? (top - low) / top : 0; if (top < 6) black++; if (low > 250) white++; l.push((d[p] + d[p + 1] + d[p + 2]) / 3); sum += l.at(-1)!; } const mean = sum / l.length; return { deviation: Math.sqrt(l.reduce((a, v) => a + (v - mean) ** 2, 0) / l.length), rich: rich / l.length, black: black / l.length, white: white / l.length }; };
  grade(shot, { strength: 1, saturation: 1.8, fine: 1, clarity: .8, dark: [0, 0, 0], light: [0, 0, 0], middle: .46, passes: 2 }); const a = spread(before), b = spread(shot.data);
  assert.ok(b.deviation > a.deviation * 1.25, `${a.deviation} -> ${b.deviation}`); assert.ok(b.rich > a.rich * 1.15); assert.ok(b.black < .01 && b.white < .01);
  // Next to the edge the lighter side is not lighter than far away from it.
  const row = (from: number, to: number) => { let sum = 0, n = 0; for (let y = 20; y < h - 20; y++) for (let x = from; x < to; x++) { sum += shot.data[(y * w + x) * 4 + 1]; n++; } return sum / n; }; assert.ok(row(126, 134) - row(180, 220) < 22, 'light halo'); assert.ok(row(20, 60) - row(106, 114) < 22, 'dark halo');
});

/* ---------- the hero ---------- */

test('a clean hero is taken, his edge is soft and thin, his head is found', () => {
  const f = figureOf(mask(200, 180, person)); assert.ok(Math.abs(f.head.x - 100) < 4 && Math.abs(f.head.y - 50) < 8); assert.ok(f.top > 28 && f.top < 38 && f.left > 56 && f.left < 66 && f.right > 134 && f.right < 145);
  const soft = f.alpha.filter(v => v > .02 && v < .98).length, full = f.alpha.filter(v => v >= .98).length; assert.ok(soft > 100 && soft < full * .2); assert.equal(f.alpha[0], 0); assert.equal(f.alpha[120 * 200 + 100], 1);
  // A crown stands on a head that is alone up there, never on a rucksack.
  assert.ok(figureOf(mask(200, 180, (x, y) => Math.hypot(x - 100, y - 42) < 14 || (x > 50 && x < 150 && y > 54 && y < 180))).head.clear); assert.ok(!figureOf(mask(200, 180, (x, y) => person(x, y) || (x > 96 && x < 138 && y > 38 && y < 100))).head.clear);
});
test('notices, weapons and specks do not go along with him', () => {
  const clean = figureOf(mask(200, 180, person)), f = figureOf(mask(200, 180, (x, y) => person(x, y) || (x >= 130 && x < 192 && y >= 100 && y < 122) || Math.hypot(x - 20, y - 20) < 7 || (y >= 150 && x > 10 && x < 190)), 148);
  assert.ok(f.right < 150, `the bar is gone (${f.right})`); assert.ok(f.left > 55); assert.ok(f.bottom <= 148, 'the weapons below the floor are gone'); assert.equal(f.alpha[20 * 200 + 20], 0); assert.ok(Math.abs(f.head.x - clean.head.x) < 3);
  assert.equal(figureOf(mask(200, 180, (x, y) => person(x, y) && !(Math.abs(x - 100) < 3 && Math.abs(y - 120) < 3))).alpha[120 * 200 + 100], 1, 'a small hole is closed');
});
test('a mess is refused', () => {
  const w = 200, h = 180, refuse = (at: (x: number, y: number) => boolean | number) => { const f = cleanCut(mask(w, h, at)); return typeof f === 'string' ? f : 'taken'; };
  assert.equal(refuse(() => false), 'empty'); assert.equal(refuse(() => true), 'whole'); assert.equal(refuse((x, y) => Math.hypot(x - 90, y - 90) < 8), 'small');
  assert.equal(refuse((x, y) => y > 20 && y < 175 ? Math.abs(x - 100) < (y - 10) * .4 || .4 : 0), 'unsure', 'half of what is around him is grey'); assert.equal(refuse((x, y) => Math.hypot(x - 100, y - 70) < 42 || (y > 105 && y < 175 && Math.abs(x - 100) < 40)), 'circle', 'the aim of the game over the head');
  assert.equal(refuse((x, y) => y > 90 && y < 120 && x > 10 && x < 190), 'flat'); assert.equal(refuse((x, y) => (Math.abs(x - 45) < 25 || Math.abs(x - 155) < 25) && y > 60 && y < 170), 'pieces'); assert.equal(refuse((x, y) => ((Math.abs(x - 45) < 28 || Math.abs(x - 155) < 28) && y > 50 && y < 170) || (y > 120 && y < 140 && x > 45 && x < 155)), 'two');
  assert.equal(cleanCut({ box: { x: 0, y: 0, width: 50, height: 50 }, mask: new Uint8Array(3) }), 'empty');
});

/* ---------- frames ---------- */

test('a sharp colourful frame wins over smoke, darkness, gas and menus', () => {
  const w = 320, h = 144, of = (colour: (x: number, y: number) => readonly [number, number, number]) => scoreFrame(picture(w, h, colour)).score, good = of((x, y) => field(x, y, h));
  assert.ok(good > .35, `${good}`); assert.ok(of(() => [128, 130, 128]) < good * .3, 'fog'); assert.ok(of((x, y) => field(x, y, h).map(v => v * .06) as [number, number, number]) < good * .2, 'night'); assert.ok(of((x, y) => field(x, y, h).map(v => 215 + v * .15) as [number, number, number]) < good * .4, 'snow');
  assert.ok(of((x, y) => { const v = field(x, y, h)[1]; return [v * .9, v, 4]; }) < good * .75, 'gas');
  assert.ok(of((x, y) => { const inside = x > 90 && x < 240 && y > 30 && y < 112, line = inside && ((x - 90) % 24 < 2 || (y - 30) % 20 < 2); return line ? [240, 240, 240] : inside ? [40, 42, 48] : field(x, y, h); }) < good * .3, 'an open bag');
  // The cross of a scope is no menu.
  assert.ok(of((x, y) => Math.abs(x - 160) < 1 || Math.abs(y - 72) < 1 ? [5, 5, 5] : field(x, y, h)) > good * .5, 'a scope'); assert.equal(scoreFrame(picture(8, 8, () => [1, 2, 3])).score, 0);
});
test('buttons and letters are found, and somebody else\'s words count most', () => {
  const w = 400, h = 180, letter = (x: number, y: number) => x > 180 && x < 230 && y > 80 && y < 100 && x % 6 < 2, d = dirtOf(picture(w, h, (x, y) => letter(x, y) ? [250, 250, 250] : [60, 80, 50]), [{ left: .62, right: .78, top: .25, bottom: .42 }]), at = (u: number, v: number) => d.at[Math.floor(v * d.height) * d.width + Math.floor(u * d.width)];
  assert.ok(at(.5, .5) > .7); assert.ok(at(.45, .7) < .1); assert.equal(at(.7, .33), 3); assert.ok(at(.95, .1) >= .9 && at(.5, .05) >= 1 && at(.5, .95) > 1);
});

/* ---------- where things stand ---------- */

const clear = dirtOf(picture(400, 180, () => [60, 80, 50])), inBox = (x: number, y: number, b: { x: number; y: number; width: number; height: number }) => x > b.x && x < b.x + b.width && y > b.y && y < b.y + b.height;
test('buttons and the map are cut off, the words cover neither the head nor the enemy', () => {
  const cut = hero()!, figure = figureOf(cut), seen = new Set<string>(), tilts = new Set<number>();
  for (let seed = 1; seed <= 24; seed++) {
    const plan = planCover(scene(), figure, clear, seed), { view } = plan; seen.add(plan.layout); tilts.add(plan.tilt);
    assert.ok(view.x >= 0 && view.y >= 0 && view.x + view.width <= 1600 && view.y + view.height <= 720); assert.ok(Math.abs(view.width / view.height - 16 / 9) < 1e-6, 'not stretched'); assert.ok(view.y > 720 * .1, 'the compass is gone'); assert.ok(view.x + view.width < 1600 * .86, 'the map is gone'); assert.ok(view.y + view.height < 720 * .86, 'the weapons are gone'); assert.ok(plan.hero!.scale <= 2.8, 'he is not a blur');
    const { head } = plan.hero!; assert.ok(!inBox(head.x, head.y, plan.words)); assert.ok(head.x > 30 && head.x < WIDTH - 30 && head.y > 20 && head.y < HEIGHT * .75); assert.ok(plan.hero!.scale > 1.6, 'he is large');
  }
  assert.ok(seen.size >= 2, [...seen].join()); assert.equal(tilts.size, 24); assert.ok([...tilts].every(t => t < -2 && t > -5));
  for (let seed = 1; seed <= 16; seed++) {
    const enemy = { x: 780, y: 300, width: 50, height: 90 }, alone = planCover(scene({ enemy, scope: true }), null, clear, seed), e = alone.enemy!; assert.ok(e, `${seed}`); assert.ok(!inBox(e.x + e.width / 2, e.y + e.height / 2, alone.words)); assert.ok(e.x > 0 && e.y > 0 && e.x + e.width < WIDTH && e.y + e.height < HEIGHT); assert.notEqual(alone.sign, 'none');
    // A hero from another second of the video does not stand in front of him.
    const both = planCover(scene({ enemy }), figure, clear, seed, { other: { ...clear, of: { width: 1600, height: 720 } } }); assert.ok(both.enemy, `${seed} ${both.layout}`); assert.ok(Math.hypot(both.enemy!.x - both.hero!.head.x, both.enemy!.y - both.hero!.head.y) > both.hero!.head.r);
  }
  assert.deepEqual(planCover(scene(), figure, clear, 5), planCover(scene(), figure, clear, 5)); assert.equal(planCover(scene(), figure, clear, 5, { only: 'above' }).layout, 'above'); assert.notEqual(planCover(scene(), figure, clear, 5, { not: ['above', 'below'] }).layout, 'above');
  const odd = planCover(scene({ width: 700, height: 720 }), null, clear, 5); assert.ok(odd.view.width <= 700 && odd.view.x >= 0 && odd.view.y >= 0 && Math.abs(odd.view.width / odd.view.height - 16 / 9) < 1e-6);
});
test('words are whole, large and out of the corner with the length', () => {
  const ctx = bench()(10, 10).getContext('2d') as Context, figure = figureOf(hero()!);
  for (const words of [['УНИЖАЮ', 'С ЧИТАМИ'], ['25 КИЛЛОВ', 'ЗА 14 МИНУТ'], ['ЧИТЫ', 'НА МАКСИМУМ'], ['ЖЁСТКИЙ РАЗНОС', 'С ЧИТАМИ']]) for (const only of ['low-right', 'high-right', 'low-left', 'high-left', 'below', 'above'] as const) for (const seed of [1, 2, 3]) {
    const plan = planCover(scene(), figure, clear, seed, { only }), block = setWords(ctx, words, plan.words.width, plan.words.height), { x, y } = placeWords(plan.words, block, plan.tilt), t = plan.tilt * Math.PI / 180;
    for (let k = 0; k <= 10; k++) for (const side of [-1, 1]) { const along = block.width * (k / 10 - .5), px = x + along * Math.cos(t) - side * block.height / 2 * Math.sin(t), py = y + along * Math.sin(t) + side * block.height / 2 * Math.cos(t); assert.ok(px > 8 && px < WIDTH - 8 && py > 8 && py < HEIGHT - 8, `${words} ${only}`); assert.ok(!(px > WIDTH * .85 && py > HEIGHT * .88), `${words} ${only} in the corner`); }
    // On a phone the cover is 94 pixels high: letters of 8 pixels and more can be read.
    for (const row of block.rows) assert.ok(row.tall * 94 / 720 >= 8, `${row.text} ${only} ${row.tall}`); assert.ok(block.rows[0].tall <= block.rows.at(-1)!.tall * 1.05 || words[1].length > words[0].length + 2);
  }
});

test('the dots of Ё and Й are whole: inside the block and clear of the line above', () => {
  const ctx = bench()(10, 10).getContext('2d') as Context;
  for (const words of [['ЕЩЁ', 'РАЗНОС'], ['ЧУЖОЙ', 'ЛУТ МОЙ'], ['КУДА', 'УЙДЁШЬ?'], ['ЖЁСТКИЙ', 'ЧИТ', 'ВКЛЮЧЁН']]) for (const [width, height] of [[715, 284], [970, 262], [1100, 240]]) {
    const { rows, height: all } = setWords(ctx, words, width, height); assert.ok(all <= height + 1e-6);
    rows.forEach((row, i) => { const top = row.y - reach(row.text) * row.size / 100; assert.ok(top >= -all / 2 - 1e-6, `${row.text} sticks out by ${-all / 2 - top}`); if (i) assert.ok(top > rows[i - 1].y + row.tall * .05, `${row.text} lies on ${rows[i - 1].text}`); });
  }
  // Lines without them stand as they always did.
  const [first, last] = setWords(ctx, ['УНИЖАЮ', 'С ЧИТАМИ'], 1400, 246).rows; assert.ok(Math.abs(first.tall - 100) < 1e-6 && Math.abs(last.tall - 122) < 1e-6 && Math.abs(last.y - last.tall - first.y - 24) < 1e-6);
});

/* ---------- drawing ---------- */

test('a cover is drawn whole, the same for the same seed and another one for another seed', () => {
  const draw = (seed: number, more: Partial<Scene> = {}) => { const calls: Call[] = [], ctx = bench(calls)(WIDTH, HEIGHT).getContext('2d') as Context, drawn = drawCover(ctx, scene(more), { top: 'УНИЖАЮ ВСЕХ', bottom: 'С ЧИТАМИ' }, 'fire', seed, { make: bench() }); assert.equal((ctx as unknown as { depth(): number }).depth(), 0); return { calls, drawn }; };
  const a = draw(3, { hero: hero() }), b = draw(3, { hero: hero() }), c = draw(4, { hero: hero() }); assert.equal(a.drawn.hero, 'shown'); assert.deepEqual(a.calls, b.calls); assert.notDeepEqual(a.calls, c.calls);
  const said = new Set(a.calls.filter(([name]) => name === 'strokeText').map(call => call[1])); assert.deepEqual([...said].join(' '), 'УНИЖАЮ ВСЕХ С ЧИТАМИ');
  assert.equal(draw(3, { hero: { ...mask(200, 180, () => true) } }).drawn.hero, 'whole', 'a torn hero is left out, the cover is still made'); assert.equal(draw(3, { hero: hero(), scope: true }).drawn.hero, 'none');
  const aimed = draw(5, { scope: true, enemy: { x: 780, y: 300, width: 50, height: 90, cut: { ...mask(100, 100, (x, y) => Math.abs(x - 50) < 14 && y > 10 && y < 90), box: { x: 755, y: 300, width: 90, height: 90 }, width: 100, height: 100 } } }); assert.ok(aimed.drawn.plan.enemy);
});
test('one hero is enough for three covers: he moves to other bright places, and nobody stands there twice', async () => {
  const at = (more: Partial<Found>): Found => ({ ...scene(), reel: 0, time: 0, hold: 0, look: .5, aimed: false, ...more }), make = bench(), covers = await makeCovers([at({ hero: hero(), hold: .4 }), at({ time: 20, look: .9 }), at({ time: 40, look: .7 }), at({ time: 60, look: .02 })], { kills: 25 }, 9, { make });
  assert.deepEqual(covers.map(c => c.hero), [true, true, true]); assert.deepEqual(covers.map(c => c.heroScene === undefined ? [c.scene] : [c.scene, c.heroScene]), [[0], [1, 0], [2, 0]]); assert.equal(new Set(covers.map(c => c.layout)).size, 3);
});
test('the player of the other place is taken out also where nobody has cut him out', async () => {
  // How much of a background is painted over before anything else is done to it.
  const holes: number[] = [], make = bench(), was = new WeakMap<object, Uint8ClampedArray>(), spy = ((w: number, h: number) => { const canvas = make(w, h), ctx = canvas.getContext('2d') as Context; return { ...canvas, getContext: () => new Proxy(ctx, { get: (on, key) => key === 'getImageData' ? (...a: [number, number, number, number]) => { const p = on.getImageData(...a); if (a[2] === WIDTH && a[3] === HEIGHT) was.set(p, p.data.slice()); return p; }
    : key === 'putImageData' ? (p: Pixels) => { const old = was.get(p); if (!old) return; was.delete(p); let n = 0; for (let i = 0; i < old.length; i += 4) if (old[i] !== p.data[i] || old[i + 1] !== p.data[i + 1]) n++; holes.push(n / (WIDTH * HEIGHT)); } : Reflect.get(on, key), set: (on, key, value) => Reflect.set(on, key, value) }) }; }) as unknown as Make;
  for (const [width, height] of [[1600, 720], [1280, 720], [2400, 1080]]) {
    const at = (more: Partial<Found>): Found => ({ ...scene({ width, height }), reel: 0, time: 0, hold: 0, look: .5, aimed: false, ...more }); holes.length = 0;
    const covers = await makeCovers([at({ hero: hero(), hold: .4, look: .1 }), at({ time: 20, look: .9 }), at({ time: 40, look: .7 })], { kills: 25 }, 9, { make: spy, count: 2 });
    assert.deepEqual(covers.map(c => c.heroScene), [0, 0]); assert.equal(holes.length, 2); for (const hole of holes) assert.ok(hole > .02 && hole < .5, `${width}x${height}: ${holes}`);
  }
});
test('three covers differ in words, look and layout, and are small enough', async () => {
  const at = (s: Scene): Found => ({ ...s, reel: 0, time: 0, hold: s.hero ? .4 : 0, look: .5, aimed: false }), other: Scene = scene({ scope: true, enemy: { x: 780, y: 300, width: 50, height: 90 } }), make = bench(), covers = await makeCovers([at(scene({ hero: hero() })), at(other)], { kills: 25, whole: true }, 9, { make });
  assert.equal(covers.length, 3); for (const key of ['look', 'layout'] as const) assert.equal(new Set(covers.map(c => c[key])).size, 3, key); assert.equal(new Set(covers.map(c => c.words.top + c.words.bottom)).size, 3);
  for (const { file } of covers) { assert.equal(file.type, 'image/jpeg'); assert.ok(file.size <= MAX_BYTES && file.size > 1e6, `${file.size}`); } assert.deepEqual([covers[0].scene, covers[0].heroScene], [1, 0], 'the hero of one frame before the enemy of another');
  assert.deepEqual(Object.keys(LOOKS), ['fire', 'ice', 'gold']); const one = await makeCover(other, { top: 'ЧИТЫ', bottom: 'НА МАКСИМУМ' }, 'ice', 2, { make }); assert.equal(one.look, 'ice'); assert.equal(one.hero, false);
  await assert.rejects(makeCovers([], {}, 1, { make }), /ни одного кадра/); await assert.rejects(makeCovers([at(other)], {}, 1, { make, signal: AbortSignal.abort() })); await assert.rejects(makeCover(other, { top: 'А', bottom: 'Б' }, 'ice', 2, { make, encode: async () => new Blob([new Uint8Array(3e6)]) }), /2 МБ/);
});
test('a simple cover is made without the mark when that does not load, but a stop is a stop', async () => {
  const open = async () => 'mark' as unknown as ImageBitmap, on = new AbortController().signal, bytes = async () => new Uint8Array(8);
  assert.equal(await markOf(on, bytes, open), 'mark'); assert.equal(await markOf(on, async () => { throw new TypeError('Failed to fetch'); }, open), null); assert.equal(await markOf(on, bytes, async () => { throw new Error('no picture'); }), null);
  await assert.rejects(markOf(AbortSignal.abort(), async signal => { signal!.throwIfAborted(); return new Uint8Array(8); }, open), { name: 'AbortError' });
});
test('the corner of the length is at least as large as YouTube needs', () => { assert.ok(CORNER.left <= WIDTH * .85 && CORNER.top <= HEIGHT * .88); });
