import test from 'node:test';
import assert from 'node:assert/strict';
import { keepsCounting, lit, reelSettings } from '../src/auto/assemble';
import type { FightEvent } from '../src/auto/events';
import { chooseLook } from '../src/auto/layout';
import { DEFAULT_TASTE, findScenes, planEdits, pushBefore, type AutoEdit, type Footage } from '../src/auto/plan';
import { createSight, SIGHTS, withSeen, type Seen } from '../src/auto/sight';
import { brandGeometry } from '../src/branding';
import { drawOutro, DEFAULT_OUTRO, outroPlace } from '../src/outro';

const event = (result: number, kind: FightEvent['kind'] = 'elimination', extra: Partial<FightEvent> = {}): FightEvent => ({ id: `${kind}-${result}`, sourceId: 'a', kind, start: result - 1.4, action: result - .3, result, end: result + 1.5, confidence: .9, evidence: ['notice'], own: true, area: { left: .4, top: .62, right: .6, bottom: .67 }, ...extra });
type Box = { x: number; y: number; w: number; h: number; colour: [number, number, number]; thin?: boolean };
/** A grey picture with boxes, in points of the small one; the looks go through the detector. */
function sights(frames: Box[][]): Seen[] {
  const sight = createSight(1600, 720), { crop } = sight;
  frames.forEach((boxes, n) => {
    const data = new Uint8ClampedArray(crop.width * crop.height * 4).fill(110);
    const dot = (x: number, y: number, c: number[]) => { const i = ((y - crop.y) * crop.width + x - crop.x) * 4; if (x >= crop.x && y >= crop.y && x < crop.x + crop.width && y < crop.y + crop.height) data.set([...c, 255], i); };
    for (const b of boxes) for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.thin ? Math.abs(x - y * b.w / b.h) < 1.2 : x < 2 || y < 2 || x >= b.w - 2 || y >= b.h - 2) dot(b.x + x, b.y + y, b.colour);
    sight.add(n / SIGHTS, data);
  });
  return sight.finish();
}
const GREEN: Box['colour'] = [20, 240, 40], RED: Box['colour'] = [240, 20, 30];

test('a box of the cheats is seen where a phone shows it, leaves, the interface and a line that only points are not', () => {
  // The small picture is 800x360, its middle is at 400.
  const none: Box[] = [], few = (boxes: Box[]) => [none, none, none, none, none, none, none, none, boxes, boxes, none, none, none, none];
  const at = (boxes: Box[]) => sights(few(boxes))[8];
  assert.deepEqual(at([]), { time: 1, inside: false });
  assert.equal(at([{ x: 380, y: 100, w: 24, h: 50, colour: GREEN }]).inside, true); assert.equal(at([{ x: 420, y: 90, w: 20, h: 40, colour: RED }]).inside, true);
  const side = at([{ x: 560, y: 100, w: 24, h: 50, colour: GREEN }]); assert.equal(side.inside, false); assert.ok(side.x! > .4);
  assert.equal(at([{ x: 380, y: 100, w: 24, h: 50, colour: [120, 130, 110] }]).inside, false, 'grass is not so pure');
  assert.equal(at([{ x: 400, y: 46, w: 120, h: 140, colour: GREEN, thin: true }]).inside, false, 'the line that runs to somebody outside');
  const fixed = sights(Array.from({ length: 20 }, () => [{ x: 380, y: 100, w: 24, h: 50, colour: GREEN }])); assert.ok(fixed.every(l => !l.inside), 'what never moves is a button');
});
test('every result knows how long its enemy was in sight, and what cannot be known is left alone', () => {
  const looks = (...runs: [number, number][]): Seen[] => Array.from({ length: 40 * SIGHTS }, (_, i) => ({ time: i / SIGHTS, inside: runs.some(([a, b]) => i / SIGHTS >= a && i / SIGHTS <= b) }));
  const found = withSeen([event(5), event(12), event(20), event(26, 'action'), event(30, 'elimination', { own: false })], looks([3.5, 5], [10, 11.9], [13, 14]));
  assert.ok(Math.abs(found[0].seen! - 1.5) < .13 && Math.abs(found[1].seen! - 2) < .13); assert.equal(found[2].seen, 0, 'he came from nowhere'); assert.equal(found[3].seen, undefined); assert.equal(found[4].seen, undefined);
  // He goes behind a wall for a moment: the scene may be long, but it does not begin there.
  const [hidden] = withSeen([event(5), event(12), event(20)], looks([2, 3.5], [3.8, 5], [10, 12], [18, 20])); assert.ok(hidden.seen! > 2.8); assert.equal(hidden.gaps!.length, 1); assert.ok(hidden.gaps![0][0] > 1 && hidden.gaps![0][1] < 1.7);
  // For the last half a second of three he stands where the aim is, for the third one nobody ever does.
  const close = withSeen([event(5), event(12), event(20)], looks([2, 5], [9, 12], [17, 20]).map(l => ({ ...l, ...(l.inside ? { x: l.time > 18 ? .3 : l.time > 11.4 || l.time > 4.4 && l.time < 6 ? .04 : .25 } : {}) })));
  assert.ok(close.every(e => e.seen! > 2.8)); assert.ok(Math.abs(close[0].near! - .55) < .13 && Math.abs(close[1].near! - .55) < .13, `${close.map(e => e.near)}`); assert.equal(close[2].near, 0);
  // Marks before one of four results: this cheat draws in white.
  const same = [event(5), event(12), event(20), event(26)]; assert.deepEqual(withSeen(same, looks([3.5, 5])), same); assert.deepEqual(withSeen(same, []), same);
});

test('a scene does not wait in front of an empty wall for a result whose enemy nobody sees', () => {
  const scenes = (gap: number, seen?: number, whole = false) => findScenes({ sourceId: 'a', duration: 60, events: [event(10, 'knock', { seen: 2 }), event(10 + gap, 'elimination', seen === undefined ? {} : { seen })], shots: [{ start: 0, end: 60 }] }, { ...DEFAULT_TASTE, whole }).map(s => s.events.length);
  assert.deepEqual(scenes(2.2, .3), [1, 1]); assert.deepEqual(scenes(2.2, 1.5), [2], 'the next one is in sight'); assert.deepEqual(scenes(2.2), [2], 'nothing is known about him'); assert.deepEqual(scenes(.4, 0), [2], 'it follows at once'); assert.deepEqual(scenes(1.4, 0), [1, 1], 'he is never seen'); assert.deepEqual(scenes(2.2, .3, true), [2], 'a film tells the whole fight');
});

const LENGTH = 18.4667, results = [4, 10, 16, 22, 28, 34, 40, 46];
const footage = (events: FightEvent[]): Footage => ({ sourceId: 'a', duration: 60, events, shots: [{ start: 0, end: 60 }] });
test('scenes begin with the enemy in sight, the first of them above all', () => {
  const known = planEdits([footage(results.map((t, i) => event(t, 'elimination', { seen: i % 2 ? 1 : 2.2 })))], LENGTH, 30)[0], blind = planEdits([footage(results.map(t => event(t)))], LENGTH, 30)[0];
  const before = (edit: AutoEdit) => edit.segments.map((s, i) => edit.scenes[i].first - s.start);
  known.scenes.forEach((s, i) => assert.ok(before(known)[i] <= s.events[0].seen! + (i ? .5 : .15), `${before(known)[i]} of ${s.events[0].seen}`));
  assert.ok(before(blind).slice(1).every(lead => lead > 1.5), 'nothing is known: the first shot comes 1.4 s before the kill');
  // Of equal kills the ones that come from nowhere are left out.
  const mixed = planEdits([footage([...results, 52, 57].map((t, i) => event(t, 'elimination', { seen: i < 3 ? 0 : 2 })))], LENGTH, 30)[0]; assert.ok(mixed.scenes[0].events[0].seen! > 0); assert.ok(mixed.scenes.filter(s => !s.events[0].seen).length < 2);
  // Enemies that come into sight too late for a whole reel: it is cut as before.
  assert.ok(planEdits([footage([5, 14, 23, 32].map(t => event(t, 'elimination', { seen: .3 })))], LENGTH, 30).length === planEdits([footage([5, 14, 23, 32].map(t => event(t)))], LENGTH, 30).length);
});
const cut = (...parts: [duration: number, ...events: [number, FightEvent['kind']][]][]): AutoEdit => {
  let start = 0; const segments = [], scenes = [];
  for (const [i, [duration, ...events]] of parts.entries()) { const list = events.map(([at, kind]) => event(start + at, kind)); segments.push({ id: `auto-${i}`, sourceId: 'a', start, duration, score: 1, reason: 'motion' as const }); scenes.push({ sourceId: 'a', key: `${i}`, first: list[0].result, last: list[list.length - 1].result, lead: 1, tail: 1, strength: 1 + i * .1, jumps: [], events: list }); start += duration + 1; }
  return { segments, scenes, eliminations: 0, knocks: 0, guesses: 0, payoff: 1, signature: '', score: 1 } as never;
};
test('a counter that would stand still while enemies go down is not shown', () => {
  assert.equal(keepsCounting(cut([3, [1, 'elimination']], [4, [2, 'elimination'], [3, 'elimination']], [5, [3, 'elimination']], [6, [4, 'elimination']]), 18), true);
  // Two knocks in more than six seconds without a kill: the number of the only two kills would look broken.
  assert.equal(keepsCounting(cut([3, [1, 'elimination']], [4, [3, 'knock']], [8, [7, 'elimination']]), 15), false);
  // Three kills and more than there are knocks are counted, whatever comes between them: five and four, five and three, six and four.
  assert.equal(keepsCounting(cut([3, [1, 'elimination']], [4, [2, 'knock']], [4, [2, 'knock']], [7, [3, 'elimination'], [5, 'elimination']]), 18), true);
  for (const [kills, knocks] of [[5, 4], [5, 3], [6, 4]]) assert.equal(keepsCounting(cut([3, [1, 'elimination']], ...Array.from({ length: knocks }, (): [number, [number, 'knock']] => [2, [1, 'knock']]), ...Array.from({ length: kills - 1 }, (): [number, [number, 'elimination']] => [2, [1, 'elimination']])), 21), true, `${kills} kills, ${knocks} knocks`);
  // As many knocks as kills, or more: the number stops too often.
  assert.equal(keepsCounting(cut([3, [1, 'elimination']], ...Array.from({ length: 4 }, (): [number, [number, 'knock']] => [2, [1, 'knock']]), [3, [1, 'elimination']], [3, [1, 'elimination']], [3, [1, 'elimination']]), 21), false);
  // One quick knock between two kills disturbs nobody, but mostly knocks do.
  assert.equal(keepsCounting(cut([3, [1, 'elimination']], [3, [1, 'knock'], [2, 'elimination']], [4, [1.5, 'elimination']], [5, [2, 'elimination']]), 15), true);
  assert.equal(keepsCounting(cut([3, [1, 'knock']], [3, [1, 'elimination']], [3, [1, 'knock']]), 9), false); assert.equal(keepsCounting(cut([3, [1, 'knock']]), 3), false);
});
test('no push comes under the invitation, the light goes to its own piece', () => {
  const edit = cut([5, [2, 'elimination']], [5, [2, 'elimination']], [5, [2, 'elimination']], [4, [2.5, 'elimination']]); for (const s of edit.segments) s.punch = { at: s.start + 1.5, scale: 1.35 };
  // The last piece runs from 15 to 19, its push would come at 16.5.
  const moved = pushBefore(edit, 19 - 2.6); assert.deepEqual(moved.segments.map(s => !!s.punch), [true, true, true, false]); assert.deepEqual(moved.segments[2], edit.segments[2]);
  assert.deepEqual(pushBefore(edit, 19).segments.map(s => !!s.punch), [true, true, true, true]);
  const quiet = cut([5, [2, 'elimination']], [5, [2, 'elimination']]); assert.equal(pushBefore(quiet, 8), quiet, 'without a push none is added');
  const grade = { black: .03, white: .9, gamma: 1 }, bright = lit(edit, [{ sourceId: 'a', start: edit.segments[1].start, grade }]); assert.deepEqual(bright.segments.map(s => s.grade), [undefined, grade, undefined, undefined]); assert.equal(lit(edit, undefined), edit);
});
test('the words come first, the mark gives way to them and to the name of the victim', () => {
  const recorded = [{ width: 1600, height: 720 }], lines = [{ left: .4, top: .6, right: .6, bottom: .64 }, { left: .4, top: .62, right: .6, bottom: .66 }];
  for (const cut of [0, .125, .16]) for (const down of [0, .04, .08, .12]) {
    const areas = lines.map(a => ({ ...a, top: a.top + down, bottom: a.bottom + down })), look = chooseLook(recorded, areas, 'auto', [], true, cut), stays = 1 - cut - look.cutBottom!, y = look.captions!.y, box = brandGeometry(1080, 1920, look.logoY); assert.equal(look.fit, 'crop');
    assert.ok(y >= .6 && y <= .845, `${y}`); assert.ok((box.y + box.height) / 1920 < y - .04 || box.y / 1920 > y + .015, 'the mark is no part of the words');
    for (const a of areas) { const top = (a.top - cut) / stays, bottom = (a.bottom - cut) / stays; assert.ok(y + .015 < top || y - .04 > bottom, `${y}`); assert.ok((box.y + box.height) / 1920 < top || box.y / 1920 > bottom, `${look.logoY} ${top} ${bottom}`); }
  }
});
test('a push moves the line about a kill down, and the words and the mark go out of its way', () => {
  // The usual place of the line in a phone recording, with the picture cut at the top or not.
  for (const cut of [0, .11, .126, .15]) for (const [top, bottom] of [[.642, .67], [.642, .75], [.617, .702], [.70, .74]]) {
    const zoom = 1.35, look = chooseLook([{ width: 1600, height: 720 }], [{ left: .4, top, right: .6, bottom, zoom }], 'auto', [], true, cut), stays = 1 - cut - look.cutBottom!, y = look.captions!.y, box = brandGeometry(1080, 1920, look.logoY), at = (v: number) => Math.min(1, .5 + ((v - cut) / stays - .5) * zoom);
    assert.ok(y + .015 < at(top) || y - .04 > at(bottom), `${cut} ${top}: ${y} on ${at(top)}-${at(bottom)}`); assert.ok((box.y + box.height) / 1920 < at(top) || box.y / 1920 > at(bottom), `mark ${look.logoY}`);
    assert.ok(y <= .8, `under the description of the phone app: ${y}`);
  }
});
test('the reel tells the layout how close the picture is when the line comes', () => {
  const edit = planEdits([footage(results.map(t => event(t)))], LENGTH, 30)[0], voice = { soundId: 'sound-' + 'a'.repeat(64), name: 'v', duration: 18, words: [], level: -20 }, scan = { width: 1600, height: 720, events: results.map(t => event(t)), words: { times: [], top: 0, bottom: 0 } } as never;
  const place = (e: AutoEdit, rounds: { left: number; top: number; right: number; bottom: number }[] = []) => reelSettings(e, new Map([['a', scan]]), voice, { logoOpacity: .45, frame: 'auto', rounds }, 'Ну', 30), closer = place(edit), y = closer.captions!.y, plain = place({ ...edit, segments: edit.segments.map(({ punch: _, ...s }) => s) });
  const at = (v: number, zoom: number) => .5 + (v / (1 - closer.cutBottom!) - .5) * zoom; assert.ok(edit.segments.every(s => s.punch));
  assert.ok(y + .015 < at(.62, 1.35) || y - .04 > at(.67, 1.35), `${y}`); assert.ok(plain.captions!.y + .015 < at(.62, 1) || plain.captions!.y - .04 > at(.67, 1), `${plain.captions!.y}`);
  // The rounds of the weapon are seen before the push and after it.
  const low = place(edit, [{ left: .53, top: .66, right: .6, bottom: .682 }]).captions!.y; for (const zoom of [1, 1.35]) assert.ok(low + .009 < at(.66, zoom) || low - .025 > at(.682, zoom), `${low} at ${zoom}`);
});
test('the invitation of a phone picture is one strip above the names, a wide one keeps its card', () => {
  const { top, bottom } = outroPlace(1080, 1920); assert.ok(top / 1920 > .13 && bottom / 1920 < .34); assert.ok(outroPlace(1920, 1080).bottom / 1080 > .5);
  const words: { text: string; y: number }[] = [], shifts: number[] = [0], gradient = { addColorStop() {} };
  const context = new Proxy({ measureText: (t: string) => ({ width: t.length * 20 }), createLinearGradient: () => gradient, createRadialGradient: () => gradient, save() { shifts.push(shifts[shifts.length - 1]); }, restore() { shifts.pop(); }, translate(_x: number, y: number) { shifts[shifts.length - 1] += y; }, fillText(text: string, _x: number, y: number) { words.push({ text, y: y + shifts[shifts.length - 1] }); } } as Record<string, unknown>, { get: (o, k: string) => k in o ? o[k] : () => {}, set: () => true });
  const paths = { Path2D: class { moveTo() {} lineTo() {} closePath() {} roundRect() {} arc() {} addPath() {} quadraticCurveTo() {} bezierCurveTo() {} }, DOMMatrix: class { translate() { return this; } rotate() { return this; } scale() { return this; } } }, old = { ...globalThis } as never; Object.assign(globalThis, paths);
  try { drawOutro(context as never, 1080, 1920, DEFAULT_OUTRO, 1.8); } finally { for (const key of Object.keys(paths)) if (!(key in (old as object))) delete (globalThis as never as Record<string, unknown>)[key]; }
  const said = words.map(w => w.text).join(' '); for (const part of ['@hsoftt', 'Ссылка в профиле', 'Telegram', 'Читы для метро · нас 7 000+']) assert.ok(said.includes(part), part);
  assert.ok(words.every(w => w.y > .1 * 1920 && w.y < .3 * 1920), 'nothing is written over the fight');
});
test('what the game writes about a kill is not taken for somebody\'s subtitles', () => {
  const edit = planEdits([footage(results.map(t => event(t)))], LENGTH, 30)[0], voice = { soundId: 'sound-' + 'a'.repeat(64), name: 'v', duration: 18, words: [], level: -20 };
  const place = (times: { start: number; end: number }[]) => reelSettings(edit, new Map([['a', { width: 1600, height: 720, events: results.map(t => event(t)), words: { times, top: .66, bottom: .82 } } as never]]), voice, { logoOpacity: .45, frame: 'auto' }, 'Ну', 30).captions!.y;
  assert.equal(place(results.map(t => ({ start: t + .05, end: t + 3 }))), place([])); assert.notEqual(place(results.map(t => ({ start: t - 2, end: t + 2 }))), place([]));
});
test('the words and the mark leave the rounds of the weapon readable', () => {
  const recorded = [{ width: 1600, height: 720 }], lines = [{ left: .4, top: .642, right: .6, bottom: .75 }], none = { top: 0, bottom: 0 };
  for (const cut of [0, .1, .125, .15, .17]) for (const at of [.74, .76, .78, .8]) {
    const rounds = [{ left: .53, top: at, right: .6, bottom: at + .022 }], look = chooseLook(recorded, lines, 'auto', [], true, cut, none, rounds), stays = 1 - cut - look.cutBottom!, y = look.captions!.y, top = (at - cut) / stays, bottom = (at + .022 - cut) / stays, box = brandGeometry(1080, 1920, look.logoY);
    // Letters reach from .025 above their place to .009 below it.
    assert.ok(y + .009 < top || y - .025 > bottom, `${cut} ${at}: ${y}`); assert.ok(y >= .6, `${y}`); assert.ok(y + .015 < (.642 - cut) / stays || y - .04 > (.75 - cut) / stays);
    assert.ok((box.y + box.height) / 1920 < top || box.y / 1920 > bottom, `mark ${look.logoY}`);
  }
  // A weapon that is kept right under the line leaves the words where they were.
  assert.equal(chooseLook(recorded, lines, 'auto', [], true, .125, none, []).captions!.y, chooseLook(recorded, lines, 'auto', [], true, .125).captions!.y);
});
test('the big title always stands at a height that the project accepts', () => {
  for (let x = 1200; x <= 1920; x++) { const { titleY } = chooseLook([{ width: 1920, height: 1080 }], [{ left: .4, top: .6, right: x / 1920, bottom: .64 }], 'auto', [], false, 0); assert.ok(titleY !== undefined && titleY >= .1 && titleY <= .9, `a line that ends at ${x}: ${titleY}`); }
});
