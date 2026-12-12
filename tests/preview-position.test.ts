import test from 'node:test';
import assert from 'node:assert/strict';
import {previewPosition,stepFrame} from '../src/preview-position';

const clips=[{start:3,duration:2},{start:8,duration:1},{start:0,duration:3}];
test('output frame steps land on either side of a cut and stay within the track',()=>{
  for(const fps of [30,60]){
    assert.equal(stepFrame(0,-1,fps,6),0);
    assert.equal(stepFrame(5.998,1,fps,6),6);
    assert.equal(stepFrame(1.999,1,fps,6),2);
    const previous=stepFrame(2,-1,fps,6);
    assert.equal(previewPosition(clips,previous,fps)?.index,0);
    assert.equal(previewPosition(clips,stepFrame(previous,1,fps,6),fps)?.sourceTime,8);
    assert.equal(stepFrame(1.001,-1,fps,6),1);
    assert.equal(stepFrame(1.1+.2,-1,fps,6),1.3-1/fps);
  }
});

test('resume maps elapsed montage time to the retained source frame',()=>{
  assert.equal(previewPosition(clips,.5,30)?.sourceTime,3.5);
  assert.deepEqual(previewPosition(clips,2,30),{index:1,offset:2,end:3,sourceTime:8,hold:false});
  assert.equal(previewPosition(clips,3,30)?.sourceTime,0);
  assert.equal(previewPosition(clips,3.5,30)?.sourceTime,.5);
});
test('a rounded decimal splice still starts after the removed range',()=>{
  const pieces=[{start:0,duration:.1},{start:1,duration:.2},{start:2,duration:1}];
  assert.equal(previewPosition(pieces,.3,30)?.sourceTime,2);
});
test('EOF and music tail hold a retained frame rather than seeking the removed endpoint',()=>{
  for(const position of [6,8,100])assert.deepEqual(previewPosition(clips,position,30),{index:2,offset:3,end:6,sourceTime:3-1/30,hold:true});
  assert.equal(previewPosition([],1,30),null);
});
