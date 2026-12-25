import test from 'node:test';
import assert from 'node:assert/strict';
import { followed } from '../src/auto/assemble';
import { follow, traceBack } from '../src/auto/follow';
import type { AutoEdit } from '../src/auto/plan';
import { SIGHTS, type Seen } from '../src/auto/sight';
import { drawNativeFrame } from '../src/native-video-quality';
import { MAX_PAN, panCrop, panShift, parsePan } from '../src/picture';

/** Looks from `from` on, one list of places each. */
const looks = (from: number, places: (number | number[] | null)[]): Seen[] => places.map((p, i) => {
  const all = p === null ? [] : [p].flat().sort((a, b) => Math.abs(a) - Math.abs(b));
  return { time: from + i / SIGHTS, inside: all.some(x => Math.abs(x) < .19), ...(all.length ? { x: all[0], all } : {}) };
});
const steps = (n: number, x: number | number[] | null) => Array.from({ length: n }, () => x);

test('the one who falls is traced back from the aim, others and signs of the game are left alone', () => {
  // He comes from the right; somebody else stands at the left the whole time and is nearer to the middle at first.
  const marks = looks(10, [[.35, -.2], [.33, -.2], [.3, -.2], [.22, -.2], [.12, -.2], [.03, -.2], [0, -.2], [.01, -.2], [0, -.2]]);
  assert.deepEqual(traceBack(marks, 11, 9).map(t => t.x), [0, .01, 0, .03, .12, .22, .3, .33, .35]);
  // Nobody under the aim shortly before the result: nothing is known.
  assert.deepEqual(traceBack(looks(10, steps(9, .3)), 11, 9), []);
  assert.deepEqual(traceBack(looks(10, [0, ...steps(8, null)]), 11, 9), []);
  // A jump across the picture is another one.
  assert.equal(traceBack(looks(10, [.4, .4, .4, .4, -.02, 0, 0, 0, 0]), 11, 9).length, 5);
});

test('the window waits at his side, comes back softly and stands in the middle at the result', () => {
  const marks = looks(10, [...steps(10, .34), .28, .2, .12, .05, 0, 0, 0, 0, 0, 0, 0, 0, 0]), result = 12.6, pan = follow({ start: 10, duration: 3.5 }, marks, [{ result }])!;
  assert.ok(pan && panShift(pan, 10) > .14, 'from the first frame');
  assert.ok(Math.abs(panShift(pan, result)) < .01 && Math.abs(panShift(pan, 13.4)) < .01);
  // No jerk: from look to look it goes a few hundredths at most, and only one way.
  for (let i = 1; i < pan.length; i++) { const step = pan[i][1] - pan[i - 1][1]; assert.ok(step <= 1e-9 && step > -.035, `${i}: ${step}`); }
  assert.deepEqual(parsePan(JSON.parse(JSON.stringify(pan))), pan);
  // Seen on the left before a quick turn, then on the right: nobody waits on the wrong side.
  const turned = follow({ start: 10, duration: 3.5 }, looks(10, [...steps(8, -.3), .3, .25, .2, .1, ...steps(16, 0)]), [{ result }]);
  assert.ok(!turned || panShift(turned, 10) < .01);
  // In the middle anyway, or never seen.
  assert.equal(follow({ start: 10, duration: 3 }, looks(10, steps(21, .04)), [{ result }]), undefined);
  assert.equal(follow({ start: 10, duration: 3 }, [], [{ result }]), undefined);
  // What comes into sight after the last result moves nothing.
  assert.equal(follow({ start: 10, duration: 4 }, looks(10, [...steps(12, 0), ...steps(20, .33)]), [{ result: 11.4 }]), undefined);
});

test('a window that goes aside stays inside the recording, and a damaged way is refused', () => {
  assert.equal(panShift(undefined, 3), 0);
  assert.equal(panShift([[1, .1], [2, 0]], 0), .1);
  assert.ok(Math.abs(panShift([[1, .1], [2, 0]], 1.5) - .05) < 1e-9);
  assert.equal(panShift([[1, .1], [2, 0]], 9), 0);
  assert.equal(panCrop(.5, 0, 2, .5), .5);
  assert.equal(panCrop(.5, .15, 2, .5), .6);
  assert.equal(panCrop(.5, .15, .6, .5), 1);
  assert.equal(panCrop(.5, .15, .5, .5), .5);
  for (const bad of [null, [], [[1, 0]], [[1, 0], [1, 0]], [[1, 0], [2, MAX_PAN + .01]], [[1, 0], [2, NaN]], [[1], [2]], [[-1, 0], [2, 0]]]) assert.throws(() => parsePan(bad), /сдвиг/);
});

test('with a name and black bars cut away the way still passes the export', () => {
  const marks = looks(10, [...steps(16, .4), .3, .2, .1, ...steps(12, 0)]), piece = { start: 10, duration: 3.5 };
  for (const stays of [1, .941, .766, .756, .7]) for (const side of [1, -1]) {
    const pan = follow(piece, marks.map(m => ({ ...m, x: (m.x ?? 0) * side, all: m.all?.map(x => x * side) })), [{ result: 12.6 }], stays)!;
    assert.deepEqual(parsePan(pan), pan); assert.ok(pan[0][1] * side > .15);
  }
});

test('the export draws the recording that far to the other side', () => {
  const drawn = (shift: number) => {
    let x = 0;
    const context = { filter: 'none', fillStyle: '', save() {}, restore() {}, fillRect() {} }, sample = { draw(_: unknown, left: number) { x = left; } };
    drawNativeFrame(sample as never, context as never, 1080, 1920, 1600, 720, { fit: 'crop', cropX: .5 }, 1, {}, shift);
    return x;
  };
  assert.ok(Math.abs(drawn(0) - drawn(.1) - 192) < 1e-6);
});

test('only a picture that loses its sides follows anybody', () => {
  const edit = { segments: [{ id: 'a', sourceId: 'x', start: 10, duration: 3.5, score: 1, reason: 'motion' }], scenes: [{ events: [{ kind: 'elimination', result: 12.6 }] }] } as unknown as AutoEdit;
  const scans = new Map([['x', { marks: looks(10, [...steps(10, .34), .28, .2, .12, .05, ...steps(9, 0)]) }]]);
  assert.ok(followed(edit, scans, { fit: 'crop' }).segments[0].pan);
  assert.ok(followed(edit, scans, { fit: 'blur', pictureShape: .7 }).segments[0].pan);
  assert.equal(followed(edit, scans, { fit: 'blur' }), edit);
  assert.equal(followed(edit, new Map([['x', {}]]), { fit: 'crop' }).segments[0].pan, undefined);
});
