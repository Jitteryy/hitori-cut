import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canAutoSelectSound,soundCountLabel,soundSizeLabel,visibleSounds} from '../src/sound-library-ui';
import type {SavedSound} from '../src/sound-library';

const sound=(id:string,name:string,duration:number,createdAt:number,fileName=name+'.wav'):SavedSound=>({id,name,duration,createdAt,fileName,type:'audio/wav',size:1024});
const sounds=[sound('a','Трек 10',30,3),sound('b','Трек 2',10,2),sound('c','Тёплый фон',20,1,'voice original.wav')];

test('library searches words, original filename, case and ё without mutating metadata',()=>{
  assert.deepEqual(visibleSounds(sounds,' ФОН теплый ','recent').map(item=>item.id),['c']);
  assert.deepEqual(visibleSounds(sounds,'ORIGINAL voice','recent').map(item=>item.id),['c']);
  assert.equal(visibleSounds(sounds,'missing','recent').length,0);
  assert.deepEqual(sounds.map(item=>item.id),['a','b','c']);
});
test('library sort is numeric by name, recent first or shortest first',()=>{
  assert.deepEqual(visibleSounds(sounds,'','name').map(item=>item.id),['c','b','a']);
  assert.deepEqual(visibleSounds(sounds,'','recent').map(item=>item.id),['a','b','c']);
  assert.deepEqual(visibleSounds(sounds,'','duration').map(item=>item.id),['b','c','a']);
});
test('automatic upload/recording selection never replaces a library or external current sound',()=>{
  assert.equal(canAutoSelectSound({selectedId:null,currentName:null}),true);
  assert.equal(canAutoSelectSound({selectedId:'chosen',currentName:null}),false);
  assert.equal(canAutoSelectSound({selectedId:null,currentName:'External.mp3'}),false);
  assert.equal(canAutoSelectSound({selectedId:'chosen',currentName:'Chosen'}),false);
});
test('small audio metadata never rounds a nonempty file to zero megabytes',()=>{
  assert.equal(soundSizeLabel(44),'1 КБ');assert.equal(soundSizeLabel(0),'0 КБ','an empty library takes nothing');
  assert.equal(soundSizeLabel(192044),'188 КБ');
  assert.equal(soundSizeLabel(1024*1024),'1 МБ');
  assert.equal(soundSizeLabel(1.5*1024*1024),'1,5 МБ');
});
test('sound counts have readable Russian forms up to the shelf limit',()=>{
  for(const [count,label] of [[0,'0 звуков'],[1,'1 звук'],[2,'2 звука'],[5,'5 звуков'],[11,'11 звуков'],[12,'12 звуков'],[14,'14 звуков'],[21,'21 звук'],[24,'24 звука'],[100,'100 звуков']] as const)
    assert.equal(soundCountLabel(count),label);
});
