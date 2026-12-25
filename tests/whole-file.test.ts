import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cutShort} from '../src/whole-file';

/** A box of an MP4: its size, its name and so many bytes of content. `says` is a size that is not true. */
const box=(name:string,content:number,says=content+8,long=false)=>{
  const bytes=new Uint8Array(content+(long?16:8)),view=new DataView(bytes.buffer);
  view.setUint32(0,long?1:says);for(let i=0;i<4;i++)bytes[4+i]=name.charCodeAt(i);if(long)view.setBigUint64(8,BigInt(says));
  return bytes;
};
const file=(...parts:Uint8Array[])=>new Blob(parts.map(p=>p.slice().buffer));
test('a recording that was copied only in part is told from a whole one by its own table of contents',async()=>{
  assert.equal(await cutShort(file(box('ftyp',16),box('moov',300),box('mdat',5000))),false);
  assert.equal(await cutShort(file(box('ftyp',16),box('mdat',5000),box('moov',300))),false);
  assert.equal(await cutShort(file(box('ftyp',16),box('moov',300),box('mdat',2000,9000))),true,'the end is missing');
  assert.equal(await cutShort(file(box('ftyp',16),box('moov',300),box('mdat',2000,9e9,true))),true,'a long recording has a wide size');
  assert.equal(await cutShort(file(box('ftyp',16),box('moov',300),box('mdat',2016,2016,true))),false);
  assert.equal(await cutShort(file(box('ftyp',16),box('moov',300),box('moof',80),box('mdat',900),box('moof',30,88))),true,'pieces of a stream');
});
test('what is unusual but whole raises no alarm',async()=>{
  assert.equal(await cutShort(file(box('ftyp',16),box('moov',300),box('mdat',700,0))),false,'the last box may go on to the end of the file');
  assert.equal(await cutShort(file(box('ftyp',16),box('moov',300),box('mdat',700),box('free',4,400))),false,'only padding is missing');
  assert.equal(await cutShort(file(box('ftyp',16),box('moov',300),box('mdat',700),new Uint8Array([1,2,3]))),false);
  assert.equal(await cutShort(new Blob([new Uint8Array([0x1a,0x45,0xdf,0xa3,1,0,0,0,0,0,0,31])])),false,'WebM has no such table');
  for(const bytes of [[],[1,2,3]])assert.equal(await cutShort(new Blob([new Uint8Array(bytes)])),false);
});
test('the editor and «Мои видео» say it when such a file is added',()=>{
  const page=readFileSync('src/main.tsx','utf8'),archive=readFileSync('src/VideoArchive.tsx','utf8');
  for(const text of [page,archive])assert.match(text,/await cutShort\(file\)/);
});
