import test from 'node:test';
import assert from 'node:assert/strict';
import {droppedFiles} from '../src/dropped-files';
import {voiceName} from '../src/auto/kit';

const file=(name:string)=>new File([name],name),leaf=(path:string)=>({isFile:true,isDirectory:false,fullPath:path,file:(done:(f:File)=>void)=>done(file(path.split('/').pop()!))});
const dir=(path:string,...inside:object[])=>({isFile:false,isDirectory:true,fullPath:path,createReader:()=>{const left=[...inside];return {readEntries:(done:(e:object[])=>void)=>done(left.splice(0,2))};}});
const item=(entry:unknown)=>({kind:'file',webkitGetAsEntry:()=>entry});

test('a dropped folder is walked to the end and every file knows its way',async()=>{
  const root=dir('/Энергичные',dir('/Энергичные/Энергичный 1',leaf('/Энергичные/Энергичный 1/Текст 1.mp3'),leaf('/Энергичные/Энергичный 1/Текст 2.mp3'),leaf('/Энергичные/Энергичный 1/Текст 3.mp3')),leaf('/Энергичные/фон.mp3'));
  const files=await droppedFiles({files:[],items:[item(root),item(leaf('/voice.mp3')),{kind:'string'}]});
  assert.deepEqual(files.map(f=>f.webkitRelativePath),['Энергичные/Энергичный 1/Текст 1.mp3','Энергичные/Энергичный 1/Текст 2.mp3','Энергичные/Энергичный 1/Текст 3.mp3','Энергичные/фон.mp3','voice.mp3']);
  assert.equal(voiceName(files[1]),'Энергичный 1 / Текст 2');
});
test('plain files are taken as they are, also in a browser without folders',async()=>{
  const a=file('a.mp3');assert.deepEqual(await droppedFiles({files:[a]}),[a]);assert.deepEqual(await droppedFiles({files:[a],items:[item(leaf('/a.mp3'))]}),[a]);
  assert.deepEqual(await droppedFiles({files:[a],items:[item({...dir('/сломана'),createReader:()=>({readEntries:(_d:unknown,fail:(e:Error)=>void)=>fail(new Error('no'))})})]}),[]);
});
