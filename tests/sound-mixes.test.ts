import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSoundMixes} from '../src/edit-history';
import {DEFAULT_SETTINGS} from '../src/project';

const first='sound-'+'1'.repeat(64),second='sound-'+'2'.repeat(64);
test('a narration that is chosen again has its cuts, its volume and its words back',()=>{
  const mixes=createSoundMixes(),words={soundId:first,words:[{start:0,end:1,text:'раз'}]},mix={musicStart:2,musicRanges:[{start:3,duration:4}],musicVolume:.7,bpm:120,voiceSubtitles:words};
  mixes.keep(first,{...DEFAULT_SETTINGS,...mix});
  assert.deepEqual(mixes.of(first),mix);assert.equal(mixes.of(second),undefined,'another one begins from its start');
  mixes.keep(null,DEFAULT_SETTINGS);mixes.clear();assert.equal(mixes.of(first),undefined,'another project knows nothing of it');
});
test('only a few narrations are remembered, the last ones',()=>{
  const mixes=createSoundMixes(2);for(const id of ['a','b','a','c'])mixes.keep(id,DEFAULT_SETTINGS);
  assert.deepEqual(['a','b','c'].map(id=>!!mixes.of(id)),[true,false,true]);
});
test('the editor remembers a narration when it leaves, and forgets all of them with another project',()=>{
  const page=readFileSync('src/main.tsx','utf8'),part=(name:string)=>{const from=page.indexOf(`function ${name}(`);return page.slice(from,page.indexOf('\n  }',from));};
  assert.match(part('attachSound'),/soundMixes\.keep\(selectedSoundId,settingsRef\.current\)/);assert.match(part('attachSound'),/,\.\.\.before\}\)\)/);
  assert.match(part('detachSound'),/soundMixes\.keep\(selectedSoundId,settings\)/);
  for(const name of ['openSnapshot','connectProject'])assert.match(part(name),/soundMixes\.clear\(\)/,name);
  assert.match(page,/if\(editHistory\.move\(snapshot,desk\)\)soundMixes\.clear\(\);/,'a montage begun on a cleared desk does not get the cuts of the one before');
});
