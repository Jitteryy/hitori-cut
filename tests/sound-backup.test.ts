import test from 'node:test';import assert from 'node:assert/strict';
import {createSoundBackup,readSoundBackup,SOUND_BACKUP_LIMIT} from '../src/sound-backup';
import type {SavedSound} from '../src/sound-library';
const bytes=new TextEncoder().encode('local audio bytes for backup');
const file=new File([bytes],'recording.wav',{type:'audio/wav'});
function sound(patch:Partial<SavedSound>={}):SavedSound{return{id:'test-sound',name:'My custom title',fileName:file.name,type:file.type,size:file.size,duration:8,createdAt:100,...patch};}
async function make(){return createSoundBackup([sound()],async()=>file);}
function mutateManifest(backup:Blob,mutate:(manifest:any)=>void):Promise<Blob>{return(async()=>{const raw=new Uint8Array(await backup.arrayBuffer());const magic=new TextEncoder().encode('HITORI-SOUNDS\n').length,oldLength=new DataView(raw.buffer).getUint32(magic,true);const object=JSON.parse(new TextDecoder().decode(raw.slice(magic+4,magic+4+oldLength)));mutate(object);const json=new TextEncoder().encode(JSON.stringify(object)),header=raw.slice(0,magic+4);new DataView(header.buffer).setUint32(magic,json.length,true);return new Blob([header,json,raw.slice(magic+4+oldLength)]);})();}

test('backup preserves actual file bytes and custom/original names without changing the library',async()=>{
  let loads=0;const backup=await createSoundBackup([sound()],async()=>{loads++;return file;});const tracks=await readSoundBackup(backup);
  assert.equal(loads,1);assert.equal(tracks.length,1);assert.equal(tracks[0].entry.name,'My custom title');assert.equal(tracks[0].file.name,'recording.wav');assert.equal(tracks[0].file.type,'audio/wav');assert.deepEqual(new Uint8Array(await tracks[0].file.arrayBuffer()),bytes);
});
test('duplicate input payloads remain valid and large metadata is bounded before allocating',async()=>{
  const backup=await createSoundBackup([sound(),sound({id:'another',name:'Other name'})],async()=>file);const tracks=await readSoundBackup(backup);assert.equal(tracks.length,2);assert.equal(tracks[0].entry.sha256,tracks[1].entry.sha256);
  await assert.rejects(createSoundBackup([],async()=>file),/нет звуков/);
  await assert.rejects(createSoundBackup(Array(101).fill(sound()),async()=>file),/100/);
  await assert.rejects(readSoundBackup({size:SOUND_BACKUP_LIMIT+1} as Blob),/Размер/);
});
test('truncation, appended garbage and a wrong file signature are rejected',async()=>{
  const backup=await make();for(const wrong of [backup.slice(0,8),backup.slice(0,backup.size-1),new Blob([backup,'junk']),new Blob(['not a backup'])])await assert.rejects(readSoundBackup(wrong));
});
test('bit flips in audio are detected before any result is returned for restore',async()=>{
  const bytes=new Uint8Array(await(await make()).arrayBuffer());bytes[bytes.length-3]^=1;await assert.rejects(readSoundBackup(new Blob([bytes])),/контрольная сумма/);
});
test('malformed manifests reject ranges, control names, checksums and unsupported versions',async()=>{
  const backup=await make();
  for(const change of [(m:any)=>m.version=2,(m:any)=>m.entries[0].size=-1,(m:any)=>m.entries[0].duration=Infinity,(m:any)=>m.entries[0].name='bad\nname',(m:any)=>m.entries[0].sha256='invalid',(m:any)=>m.entries[0].type='a\nb',(m:any)=>m.entries=Array(101).fill(m.entries[0])])await assert.rejects(readSoundBackup(await mutateManifest(backup,change)));
});
test('cancellation never yields a partial backup or unverified restore entries',async()=>{
  const controller=new AbortController();controller.abort();await assert.rejects(createSoundBackup([sound()],async()=>file,{signal:controller.signal}),{name:'AbortError'});await assert.rejects(readSoundBackup(await make(),{signal:controller.signal}),{name:'AbortError'});
  const second=new AbortController();await assert.rejects(createSoundBackup([sound(),sound()],async()=>file,{signal:second.signal,onProgress:()=>second.abort()}),{name:'AbortError'});
});
test('an existing content-addressed ID must match the actual stored audio during backup',async()=>{
  await assert.rejects(createSoundBackup([sound({id:'sound-'+'0'.repeat(64)})],async()=>file),/повреждён/);
});
