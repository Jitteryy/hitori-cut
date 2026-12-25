import test from 'node:test';
import assert from 'node:assert/strict';
import {audioRanges, audioLength, audioPoint, cutAudioRange} from '../src/audio-timeline';

const kept = [{start: 5, duration: 3}, {start: 12, duration: 4}, {start: 20, duration: 1}];

test('absolute kept spans override musicStart and are detached from caller', () => {
  assert.deepEqual(audioRanges(22, 5), [{start:5, duration:17}]);
  const ranges = audioRanges(22, 2, kept);
  assert.deepEqual(ranges, kept);
  ranges[0].duration = 5;
  assert.equal(audioLength(kept), 8);
});

test('locate half-open output intervals, skipping omitted source time', () => {
  for (const t of [-1, NaN, Infinity, 8, 8.1]) assert.equal(audioPoint(kept, t), null);
  assert.deepEqual(audioPoint(kept, 0), {index:0, sourceTime:5, offset:0});
  assert.deepEqual(audioPoint(kept, 3), {index:1, sourceTime:12, offset:3});
  assert.deepEqual(audioPoint(kept, 7.5), {index:2, sourceTime:20.5, offset:7});
});

test('cuts split spans, cross old seams, or remove exact spans without mutating input', () => {
  assert.deepEqual(cutAudioRange(kept, 1, 6), [{start:5, duration:1}, {start:15, duration:1}, kept[2]]);
  assert.deepEqual(cutAudioRange(kept, 3, 7), [kept[0], kept[2]]);
  const split = cutAudioRange(kept, 4, 5);
  assert.deepEqual(split, [kept[0], {start:12, duration:1}, {start:14, duration:2}, kept[2]]);
  assert.deepEqual(cutAudioRange(split, 3, 6), [kept[0], kept[2]]);
  assert.notEqual(split[0], kept[0]);
});

test('invalid source spans, cuts outside output, and removing everything fail explicitly', () => {
  for (const bad of [[], [...kept].reverse(), [{start:1, duration:4},{start:4, duration:1}],
    [{start:0, duration:0}], [{start:21, duration:2}], [{start:-1,duration:1}], [{start:0,duration:NaN}]]) {
    assert.throws(() => audioRanges(22, 0, bad));
  }
  for (const [start,end] of [[0,8], [1,1], [-1,2], [7,9], [NaN,2]]) assert.throws(() => cutAudioRange(kept,start,end));
});
test('many cuts in a row never push the sound past its end or refuse a cut at an old seam', () => {
  const pauses = [[1.3, 2.2], [2.6, 2.9], [3.8, 4.7], [7, 7.5], [10.3, 11.2], [13.1, 13.9], [14.8, 15.7], [16.1, 16.8], [17.4, 17.6], [18.7, 19.2], [20.7, 21.1], [22.8, 23.3], [25.7, 26], [27.7, 28.1], [29.6, 30.2], [32.3, 33.2], [35.7, 36.1]];
  const left = pauses.reduce((ranges, [from, to]) => cutAudioRange(ranges, from, to), audioRanges(282.3, 0));
  assert.equal(left.length, pauses.length + 1); assert.deepEqual(audioRanges(282.3, 0, left), left);
  assert.ok(Math.abs(audioLength(left) - (282.3 - pauses.reduce((sum, [from, to]) => sum + to - from, 0))) < 1e-6);
  // Every seam can be cut again from both sides, and no crumb stays behind.
  let at = 0; for (const { duration } of left.slice(0, -1)) { at += duration; for (const [from, to] of [[at - .2, at], [at, at + .2]]) assert.ok(cutAudioRange(left, from, to).every(range => range.duration > 1e-3), `${from}`); }
  assert.throws(() => audioRanges(282.3, 0, [{ start: 282, duration: .301 }]), /Звуковые фрагменты/);
});
