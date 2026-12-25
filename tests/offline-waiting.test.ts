import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {copySaved} from '../src/offline-copy';

const world=()=>{
  const messages=new EventTarget(),worker=Object.assign(new EventTarget(),{state:'installing'});
  return {messages,worker,file(){const event=new Event('message') as Event&{data:unknown};event.data={type:'offline-progress',done:1,total:9};messages.dispatchEvent(event);},become(state:string){worker.state=state;worker.dispatchEvent(new Event('statechange'));}};
},pause=(ms:number)=>new Promise(done=>setTimeout(done,ms));
test('a slow line is waited for as long as files keep coming',async()=>{
  const w=world(),saved=copySaved(w.worker as never,w.messages,60);
  for(let i=0;i<5;i++){await pause(30);w.file();}
  w.become('installed');w.become('activated');await saved;
});
test('an installation that the browser has ended is told at once, and a stuck one after a while',async()=>{
  const ended=world(),said=assert.rejects(copySaved(ended.worker as never,ended.messages,5000),/не сохранилась.*с того же места/);ended.file();ended.become('redundant');await said;
  const stuck=world();await assert.rejects(copySaved(stuck.worker as never,stuck.messages,20),/остановилась.*с того же места/);
  const over=world();over.worker.state='activated';await copySaved(over.worker as never,over.messages,20);
});
test('a large file on a slow line is no stop before the browser itself gives up after five minutes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const w=world();let end='';void copySaved(w.worker as never,w.messages).then(()=>{end='saved';},error=>{end=error.message;});
  w.file();t.mock.timers.tick(299_000);await Promise.resolve();await Promise.resolve();assert.equal(end,'','32 MB at 1 Mbit/s take over four minutes');
  t.mock.timers.tick(120_000);await Promise.resolve();await Promise.resolve();assert.match(end,/остановилась/);
});
test('the count of files is only shown while the person waits for it',()=>{
  const page=readFileSync('src/main.tsx','utf8');
  assert.match(page,/event\.data\?\.type==='offline-progress'&&offlineWaiting\.current/);
  assert.match(page,/await copySaved\(worker,navigator\.serviceWorker\)/);
  const install=page.slice(page.indexOf('async function installOffline'));assert.match(install.slice(0,install.indexOf('\n')),/offlineWaiting\.current=true;.*finally\{offlineWaiting\.current=false;/);
});
