import test from 'node:test';
import assert from 'node:assert/strict';
import {readSoundDuration} from '../src/sound-metadata';

function media(duration:number,mode:'metadata'|'error'|'pending'='metadata'){
  const previousDocument=globalThis.document,previousCreate=URL.createObjectURL,previousRevoke=URL.revokeObjectURL;
  let revoked=0,unloaded=0;
  const audio={duration,preload:'',onloadedmetadata:null as null|(()=>void),onerror:null as null|(()=>void),
    set src(_value:string){if(mode!=='pending')queueMicrotask(()=>mode==='error'?audio.onerror?.():audio.onloadedmetadata?.());},
    removeAttribute(_name:string){unloaded++;},load(){},
  };
  globalThis.document={createElement:()=>audio} as unknown as Document;
  URL.createObjectURL=()=> 'blob:sound-metadata-test';URL.revokeObjectURL=()=>{revoked++;};
  return {audio,counts:()=>({revoked,unloaded}),restore:()=>{globalThis.document=previousDocument;URL.createObjectURL=previousCreate;URL.revokeObjectURL=previousRevoke;}};
}
const file=()=>new File(['test audio bytes'],'sound.wav',{type:'audio/wav'});

test('sound metadata rejects invalid/oversized files and pre-abort without touching browser globals',async()=>{
  await assert.rejects(readSoundDuration(new File([],'empty.wav')),/пустой/);
  await assert.rejects(readSoundDuration({name:'big.wav',type:'audio/wav',size:150*1024**2+1} as File),/150/);
  await assert.rejects(readSoundDuration(new File(['not audio'],'picture.png',{type:'image/png'})),/Нужен аудиофайл/);
  const controller=new AbortController();controller.abort();await assert.rejects(readSoundDuration(file(),controller.signal),{name:'AbortError'});
});
test('sound metadata reads finite supported duration and releases the temporary URL/media',async()=>{
  const fixture=media(123.5);
  try{assert.equal(await readSoundDuration(file()),123.5);assert.deepEqual(fixture.counts(),{revoked:1,unloaded:1});assert.equal(fixture.audio.onloadedmetadata,null);assert.equal(fixture.audio.onerror,null);}
  finally{fixture.restore();}
});
test('invalid duration, excessive duration and decoder errors release resources',async()=>{
  for(const duration of [0,NaN,Infinity,3600.1]){
    const fixture=media(duration);try{await assert.rejects(readSoundDuration(file()));assert.deepEqual(fixture.counts(),{revoked:1,unloaded:1});}finally{fixture.restore();}
  }
  const fixture=media(1,'error');try{await assert.rejects(readSoundDuration(file()),/не поддерживается/);assert.equal(fixture.counts().revoked,1);}finally{fixture.restore();}
});
test('abort during metadata loading releases resources and does not wait for decoder',async()=>{
  const fixture=media(1,'pending'),controller=new AbortController();
  try{const promise=readSoundDuration(file(),controller.signal);const rejected=assert.rejects(promise,{name:'AbortError'});controller.abort();await rejected;assert.equal(fixture.counts().revoked,1);assert.equal(fixture.audio.onloadedmetadata,null);}finally{fixture.restore();}
});
test('metadata timeout releases resources even when the decoder never responds',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});const fixture=media(1,'pending');
  try{const promise=readSoundDuration(file());const rejected=assert.rejects(promise,/15 секунд/);context.mock.timers.tick(15001);await rejected;assert.equal(fixture.counts().revoked,1);assert.equal(fixture.audio.onerror,null);}finally{fixture.restore();context.mock.timers.reset();}
});
