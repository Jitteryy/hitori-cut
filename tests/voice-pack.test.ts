import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createVoicePack,isPack,openVoicePack,sameWords} from '../src/auto/voice-pack';
import {createSoundBackup,readSoundBackup} from '../src/sound-backup';
import type {SavedSound} from '../src/sound-library';

const data=new Map<string,File>(),add=(name:string,duration:number):SavedSound=>{const file=new File([`звук ${name}`],name+'.mp3',{type:'audio/mpeg'}),id='sound-'+createHash('sha256').update(`звук ${name}`).digest('hex');data.set(id,file);return {id,name,fileName:file.name,type:file.type,size:file.size,duration,createdAt:1};};
const load=async(id:string)=>data.get(id)!,one=add('Текст 1',17.9),two=add('Текст 2',18.4),tune=add('ural',114),sounds=[one,two,tune];
const words=[{start:.0812345,end:.44,text:'почему'},{start:1.04,end:1.36,text:'с-читами',accent:true as const}];

test('one file carries the narrations, their words and names, and the tune, byte for byte',async()=>{
  const kit={voices:[{soundId:one.id,name:'Энергичный 1 / Текст 1',words},{soundId:two.id,name:'Энергичный 2 / Текст 1',words:[words[0]],off:true as const},{soundId:'sound-'+'0'.repeat(64),name:'пропала',words}],tunes:[{soundId:tune.id,name:'Урал'}]};
  const pack=await createVoicePack(kit,{sounds,load}),open=await openVoicePack(pack);
  assert.deepEqual(open.map(p=>[p.name,p.use,p.off]),[['Энергичный 1 / Текст 1','voice',undefined],['Энергичный 2 / Текст 1','voice',true],['Урал','tune',undefined]]);
  assert.deepEqual(open[0].words,[{start:.081,end:.44,text:'почему'},{start:1.04,end:1.36,text:'с-читами',accent:true}]);
  assert.ok(sameWords(words,open[0].words!),'rounded times do not make them other words');assert.ok(!sameWords(words,words.map(({start,end,text})=>({start,end,text}))),'a colour does');
  for(const [i,s] of sounds.entries()){assert.equal(await open[i].file.text(),await data.get(s.id)!.text());assert.equal(open[i].file.name,s.fileName);}
  assert.equal((await readSoundBackup(pack)).length,3,'the library of sounds can restore it too');
  assert.ok(isPack({name:'Озвучки.HITORI-SOUNDS'})&&!isPack({name:'voice.mp3'}));
  await assert.rejects(createVoicePack({voices:[],tunes:[]},{sounds,load}),/ни одной озвучки/);
});
test('corrected words that overlap a little are moved apart and stay',async()=>{
  const open=await openVoicePack(await createSoundBackup([one],load,{about:()=>({use:'voice',words:[[1,1.5,'раз'],[1.48,1.52,'и'],[1.52,2,'два',1]]})}));
  assert.deepEqual(open[0].words,[{start:1,end:1.5,text:'раз'},{start:1.5,end:1.52,text:'и'},{start:1.52,end:2,text:'два',accent:true}]);
});
test('a plain copy of the library and damaged words are still useful',async()=>{
  const plain=await openVoicePack(await createSoundBackup([one,tune],load));assert.deepEqual(plain.map(p=>[p.name,p.use,p.words]),[['Текст 1',undefined,undefined],['ural',undefined,undefined]]);
  const odd=await openVoicePack(await createSoundBackup([one],load,{about:()=>({use:'voice',words:[[5,2,'назад']],name:'чужое имя'})}));
  assert.deepEqual(odd.map(p=>[p.name,p.use,p.words]),[['Текст 1','voice',undefined]]);
  await assert.rejects(openVoicePack(new Blob(['что-то другое, не копия'])),/не резервная копия|Размер/);
});
