import test from 'node:test';
import assert from 'node:assert/strict';
import {visiblePieces, windowStart} from '../src/timeline-window.ts';

const pieces = [{id:'a',start:20,duration:5},{id:'b',start:9,duration:10}];

test('zoom maps both lanes from montage time to their own source times', () => {
  assert.deepEqual(visiblePieces(pieces,4,7), [{id:'a',start:24,duration:1},{id:'b',start:9,duration:2}]);
  assert.deepEqual(visiblePieces([{start:30,duration:6}],4,7), [{start:34,duration:2}]);
  assert.deepEqual(visiblePieces(pieces,15,16), []);
  assert.deepEqual(visiblePieces(pieces,5,5.125), [{id:'b',start:9,duration:.125}]);
  assert.deepEqual(visiblePieces(pieces,0,5), [pieces[0]]);
  assert.equal(pieces[0].start,20);
});

test('zoom centers the playhead unless it would reveal space beyond the montage', () => {
  assert.equal(windowStart(4,8,8),0);
  assert.equal(windowStart(1,4,8),0);
  assert.equal(windowStart(5,4,8),3);
  assert.equal(windowStart(7,4,8),4);
});
