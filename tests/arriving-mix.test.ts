import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {arrivingMix} from '../src/arriving-mix';

const own={gameVolume:.6,musicVolume:.9,musicStart:3};
test('the first recording sounds as it did where it came from',()=>{
  assert.deepEqual(arrivingMix({recordings:0,sound:false}),{takesSound:false,settings:{gameVolume:1}});
  assert.deepEqual(arrivingMix({recordings:0,sound:false},own),{takesSound:true,settings:{musicVolume:.9,musicStart:3,musicRanges:undefined,bpm:null,gameVolume:.6}});
});
test('the narration that an opened project waits for goes with the last recording of that project',()=>{
  const waiting=(recordings:number)=>({recordings,sound:false,awaited:true});
  assert.deepEqual(arrivingMix(waiting(2),own),{takesSound:false,settings:{}},'its cuts are kept until its file is added');
  assert.deepEqual(arrivingMix(waiting(0),own),arrivingMix({recordings:0,sound:false},own),'nothing is left of that project: a clip sounds as it did');
  assert.deepEqual(arrivingMix(waiting(0)).settings,{gameVolume:1});
});
test('a montage keeps its narration and its volumes when another clip comes',()=>{
  for(const desk of [{recordings:2,sound:true},{recordings:0,sound:true}])for(const sound of [undefined,own])assert.deepEqual(arrivingMix(desk,sound),{takesSound:false,settings:{}},JSON.stringify(desk));
  assert.deepEqual(arrivingMix({recordings:1,sound:false}),{takesSound:false,settings:{}});
  const {takesSound,settings}=arrivingMix({recordings:1,sound:false},own);
  assert.equal(takesSound,true,'there is no narration to lose');assert.equal('gameVolume' in settings,false);
});
test('the game gets quieter under a narration that comes with a clip, as under one chosen from the list',()=>{
  const game=(gameVolume:number,layered=false)=>arrivingMix({recordings:1,sound:false,gameVolume,layered},own).settings.gameVolume;
  assert.equal(game(1),.2);assert.equal(game(.7),.7,'set by hand: it stays');assert.equal(game(.2,true),.2,'quiet already under another sound');assert.equal(game(1,true),1,'made loud beside it on purpose');
  assert.match(readFileSync('src/main.tsx','utf8'),/arrivingMix\(\{recordings:pending\?1:sources\.length,sound:!!music,awaited:!!restoredMusicName\.current,gameVolume:settings\.gameVolume,layered:hasOwnSound\(\)\},separate\)/);
});
test('a sound that lay on the track as a layer is not heard twice when it comes as the main one',()=>{
  const page=readFileSync('src/main.tsx','utf8'),taken=page.slice(page.indexOf('mix.takesSound){'));
  assert.match(taken.slice(0,taken.indexOf('else{')),/soundLayers:settingsRef\.current\.soundLayers\?\.filter\(layer=>layer\.soundId!==separate\.id\)/);
});
test('both ways into the editor ask it: a clip by its link and a finished video',()=>{
  const page=readFileSync('src/main.tsx','utf8');
  assert.equal(page.split('arrivingMix({').length-1,2);
  assert.equal(page.split('sound:!!music,awaited:!!restoredMusicName.current').length-1,2,'the narration of an opened project counts before its file is added');
  assert.doesNotMatch(page,/updateSettings\(\{gameVolume:1\}\)/);
});
