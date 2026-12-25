import test from 'node:test';
import assert from 'node:assert/strict';
import {cutVideoRange, fullVideoSegments, validateEditedVideo} from '../src/full-video.ts';
import {keepVideoRange} from '../src/keep-video-range.ts';

const sources = [{id:'a',duration:10},{id:'b',duration:5},{id:'c',duration:4}];

test('keep spans split clips in output time without changing the undo snapshot', () => {
  const clips = cutVideoRange(fullVideoSegments(sources), 2, 4);
  const before = structuredClone(clips);
  const kept = keepVideoRange(clips, 1, 11);
  assert.deepEqual(kept, [{...clips[0],start:1,duration:1}, clips[1], {...clips[2],duration:3}]);
  assert.equal(validateEditedVideo(sources, kept), null);
  assert.deepEqual(clips, before);
  assert.notEqual(kept[1], clips[1]);
});

test('keep supports either edge, exact seams and the shortest permitted piece', () => {
  const clips = fullVideoSegments(sources);
  assert.deepEqual(keepVideoRange(clips, 10, 15), [clips[1]]);
  assert.deepEqual(keepVideoRange(clips, 10, 19), clips.slice(1));
  assert.deepEqual(keepVideoRange(clips, 0, 10), [clips[0]]);
  assert.deepEqual(keepVideoRange(clips, .8, 1), [{...clips[0],start:.8,duration:.2}]);
});

test('decimal marks do not lose a 0.2 s edge after a long preceding source', () => {
  const footage = [{id:'a',duration:300},{id:'b',duration:1}];
  const clips = fullVideoSegments(footage);
  assert.deepEqual(keepVideoRange(clips,300.8,301), [{...clips[1],start:.8,duration:.2}]);
  assert.deepEqual(keepVideoRange(clips,300,300.2), [{...clips[1],duration:.2}]);
  assert.equal(validateEditedVideo(footage,keepVideoRange(clips,299.8,300.2)),null);
  assert.throws(() => keepVideoRange(clips,300,300.2-1e-12));
  assert.throws(() => keepVideoRange(clips,0,301-Number.EPSILON*301));
});

test('decimal seams do not introduce tiny clips', () => {
  const clips = fullVideoSegments([{id:'a',duration:.4},{id:'b',duration:.8},{id:'c',duration:1}]);
  assert.deepEqual(keepVideoRange(clips,1.2,2.2),[clips[2]]);
  assert.deepEqual(keepVideoRange(clips,0,1.2),clips.slice(0,2));
});

test('keep rejects entire, invalid, empty and unrenderable selections', () => {
  const clips = fullVideoSegments(sources);
  for (const [a,b] of [[0,19],[-1,3],[1,20],[NaN,5],[5,Infinity],[5,5],[3,2],[1,1.19],[9.81,12],[9,10.19]]) {
    assert.throws(() => keepVideoRange(clips,a,b));
  }
  assert.throws(() => keepVideoRange([clips[0],clips[0]],0,1));
  assert.throws(() => keepVideoRange([],0,1));
});
