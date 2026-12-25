import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {arrivingMix} from '../src/arriving-mix';

const own={gameVolume:.6,musicVolume:.9,musicStart:3};
test('the first recording sounds as it did where it came from',()=>{
  assert.deepEqual(arrivingMix({recordings:0,sound:false}),{takesSound:false,settings:{gameVolume:1}});
  assert.deepEqual(arrivingMix({recordings:0,sound:false},own),{takesSound:true,settings:{musicVolume:.9,musicStart:3,musicRanges:undefined,gameVolume:.6}});
});
test('a montage keeps its narration and its volumes when another clip comes',()=>{
  for(const desk of [{recordings:2,sound:true},{recordings:0,sound:true}])for(const sound of [undefined,own])assert.deepEqual(arrivingMix(desk,sound),{takesSound:false,settings:{}},JSON.stringify(desk));
  assert.deepEqual(arrivingMix({recordings:1,sound:false}),{takesSound:false,settings:{}});
  const {takesSound,settings}=arrivingMix({recordings:1,sound:false},own);
  assert.equal(takesSound,true,'there is no narration to lose');assert.equal('gameVolume' in settings,false);
});
test('both ways into the editor ask it: a clip by its link and a finished video',()=>{
  const page=readFileSync('src/main.tsx','utf8');
  assert.equal(page.split('arrivingMix({').length-1,2);assert.doesNotMatch(page,/updateSettings\(\{gameVolume:1\}\)/);
});
