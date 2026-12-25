import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {namesake,sameRecording} from '../src/relink';

const page=readFileSync('src/main.tsx','utf8').replace(/\r\n/g,'\n'),part=(from:string,to:string)=>{const at=page.indexOf(from);return page.slice(at,page.indexOf(to,at));};
const saved=(name:string,size:number)=>({id:name+size,name,size,lastModified:1,duration:60,candidates:[]});
test('a project that waits for its recording says when the file with that name is another one',()=>{
  const waits=[saved('game.mp4',100),saved('win.mp4',50)];
  assert.equal(namesake(waits,{name:'game.mp4',size:200})?.size,100);
  assert.equal(namesake(waits,{name:'game.mp4',size:100}),null,'the recording itself');
  assert.equal(namesake(waits,{name:'other.mp4',size:200}),null,'somebody adds one more recording');
  assert.equal(namesake([...waits,saved('game.mp4',200)],{name:'game.mp4',size:200}),null,'two recordings of one name');
  assert.match(part('async function addFiles','\n  }\n  function'),/const other=pending&&!restored&&namesake\(pending\.sources,file\);/);
});
test('a clip of the feed that is on the desk already is shown there instead of being added twice',()=>{
  assert.ok(sameRecording(new File(['abc'],'kuaishou-3x.mp4',{lastModified:1}),new File(['xyz'],'kuaishou-3x.mp4',{lastModified:2})),'only the time of the download differs');
  assert.ok(!sameRecording({name:'a.mp4',size:1},{name:'a.mp4',size:2}));assert.ok(!sameRecording({name:'a.mp4',size:1},{name:'b.mp4',size:1}));
  const way=part('onUseInEditor={async(files,separate,reviewAt)','setTab(');
  assert.match(way,/sources\.find\(s=>sameRecording\(s\.file,files\[0\]\)\)/);assert.match(way,/files\.filter\(file=>!sources\.some\(s=>sameRecording\(s\.file,file\)\)\)/);
});
test('a refused video is told with its reason, and one that is there already is no failure',()=>{
  const add=part('async function addFiles','\n  }\n  function');
  assert.match(add,/setNotice\('Эти записи уже в проекте\.'\);return true;/);
  assert.equal(add.split('setError(refusal.current=refusedText(').length-1,2);
  assert.equal(page.split('throw new Error(refusal.current||').length-1,2,'the feed and the archive tell it where the button was pressed');
});
