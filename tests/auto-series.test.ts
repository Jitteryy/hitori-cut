import test from 'node:test';
import assert from 'node:assert/strict';
import type {ExportRequest,ExportResult} from '../src/contracts';
import {keepAwake} from '../src/auto/awake';
import {deliver} from '../src/auto/deliver';
import type {FightEvent} from '../src/auto/events';
import {EMPTY_KIT,openKit,withVoice,type Kit} from '../src/auto/kit';
import {readMemory,writeMemory} from '../src/auto/memory';
import {AWAY,createRunner,type Deps} from '../src/auto/runner';
import type {Scan} from '../src/auto/scan';
import {heard} from './fixtures/made-up-reel';
import type {Clip} from '../src/metro-feed';

const LENGTH=18.6,id=(c:string)=>'sound-'+c.repeat(64);
const event=(result:number):FightEvent=>({id:'e'+result,sourceId:'a',kind:'elimination',start:result-1.4,action:result-.3,result,end:result+1.5,confidence:.9,evidence:['reward','notice'],own:true,area:null});
const scan=(times:number[]):Scan=>({duration:60,width:1556,height:720,fps:30,clutter:.03,words:{times:[],top:0,bottom:0},sound:null,shots:[{start:0,end:60}],cuts:[],jumps:[],light:[],events:times.map(event)});
const clip=(name:string,i:number):Clip=>({id:name,url:'https://www.kuaishou.com/short-video/'+name,title:name,author:name,duration:60,preview:'https://a.kwimgs.com/upic/a.mp4',added:1_700_000_000,clarity:1-i*.02,size:.8,coverage:.8,fight:.9,likeness:.8,ratio:16/9,moments:[2,8,14,20,26,32,38,44],style:[]});
const words=[{start:.1,end:.5,text:'сегодня'}],kitOf=(letters:string):Kit=>[...letters].reduce((kit,c)=>withVoice(kit,{soundId:id(c),name:'озвучка '+c,duration:18.2,level:-18,words}),EMPTY_KIT);
/** Recordings of different fights: no two of them look like the same one. */
const fights=(n:number)=>Object.fromEntries(Array.from({length:n},(_,i)=>['clip'+i,scan(Array.from({length:8},(_,k)=>Math.round((4+k*(5.3+i*.17)+((k*7+i*3)%5)*.37)*100)/100))]));
function world(scans:Record<string,Scan>,change:Partial<Deps>={},kit=kitOf('abc')){
  const data=new Map<string,string>(),disk={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}},urls=new Set<string>(),delivered:[string,string][]=[],waits:number[]=[];
  let clock=1_798_000_000_000,n=0;
  const deps:Deps={
    kit:()=>kit,open:(k,turns)=>openKit(k,async()=>new File(['voice'],'voice.mp3'),turns),library:async()=>Object.keys(scans).map(clip),feedback:()=>({approved:[],rejected:[]}),
    download:async c=>new File([c.id],c.id+'.mp4',{type:'video/mp4',lastModified:c.id.length}),fetch:async c=>new File([c.id],c.id+'.mp4'),scan:async f=>scans[f.name.replace('.mp4','')],
    sound:async request=>heard(request),swap:async v=>v,tune:async()=>{throw new Error('none');},
    render:async(request:ExportRequest)=>({blob:new Blob(['mp4']),fileName:'x.mp4',width:1080,height:1920,duration:request.segments.reduce((n,s)=>n+s.duration,0),fps:request.settings.fps}) as unknown as ExportResult,
    stopRender:()=>{},verify:async()=>({duration:LENGTH,width:1080,height:1920}),archive:async()=>({id:'video-'+(++n)}),deliver:async(_blob,name,text)=>{delivered.push([name,text]);return 'Готовое';},wait:async ms=>{waits.push(ms);},
    readMemory:()=>readMemory(disk),writeMemory:m=>writeMemory(m,disk),url:()=>{const url='blob:'+(++n);urls.add(url);return url;},revoke:u=>{urls.delete(u);},now:()=>clock+=10,...change,
  };
  const runner=createRunner(deps);
  return {runner,urls,delivered,waits,reels:()=>readMemory(disk).reels,memory:()=>readMemory(disk)};
}

test('one press makes several reels, each from another clip and with another narration',async()=>{
  const w=world(fights(4)),jobs:boolean[]=[];w.runner.subscribe(()=>jobs.push(!!w.runner.get().job));
  assert.equal(await w.runner.series(3),3);
  const {series,job,problem,reel}=w.runner.get(),reels=w.reels();
  assert.deepEqual([job,problem,series?.running,series?.made],[null,null,false,reels.map(r=>r.id)]);
  assert.equal(new Set(reels.map(r=>r.clips[0])).size,3);assert.equal(new Set(reels.map(r=>r.voice)).size,3);assert.ok(reels.every(r=>r.told?.startsWith('озвучка ')&&r.folder==='Готовое'));
  assert.equal(w.urls.size,1,'only the reel on the page is held');assert.ok(w.urls.has(reel!.url));
  assert.deepEqual(jobs.slice(1,-1).filter(on=>!on),[],'nobody else gets the coder between two reels');
  assert.equal(w.delivered.length,3);assert.match(w.delivered[0][0],/\.mp4$/);assert.match(w.delivered[0][1],/^Название:\n.+\n\nОписание, копируй целиком:\n[^]+#/);
});
test('when the fresh clips are over the series goes on with the ones that rested longest, always under another narration',async()=>{
  const w=world(fights(3));
  assert.equal(await w.runner.series(9),9);
  const reels=w.reels(),{series,problem}=w.runner.get();
  assert.equal(problem,null);assert.equal(series?.reused,true);
  assert.equal(new Set(reels.slice(0,3).map(r=>r.clips[0])).size,3);
  assert.ok(reels.every((r,i)=>!i||r.voice!==reels[i-1].voice&&r.clips[0]!==reels[i-1].clips[0]),reels.map(r=>r.clips[0]+' '+r.voice!.slice(6,7)).join(', '));
  // The same voice over the same scenes comes at the very end or never.
  assert.ok(new Set(reels.map(r=>r.signature)).size>=6);
});
test('one reel is never made from a used clip without a question',async()=>{
  const w=world(fights(2));assert.equal(await w.runner.series(1),1);assert.equal(await w.runner.series(1),1);
  assert.equal(await w.runner.series(1),0);const {problem,reel,series}=w.runner.get();
  assert.deepEqual([problem?.kind,problem?.offer,series?.running,w.reels().length],['empty','again',false,2]);assert.ok(reel);assert.match(problem!.text,/^Новых подходящих роликов пока нет/);
  assert.equal(await w.runner.again(),true,'the button under these words does it');assert.equal(w.reels().length,3);
});
test('one reel per press goes on with a shorter narration when the long one fits no fresh clip',async()=>{
  const w=world(fights(4),{},{...EMPTY_KIT,voices:[{soundId:id('0'),name:'долгая',duration:58,level:-18,words:[{start:.1,end:57,text:'долго'}]},...kitOf('f').voices]});
  for(let i=0;i<4;i++)assert.equal(await w.runner.series(1),1,`press ${i+1}: ${w.runner.get().problem?.text}`);
  assert.equal(new Set(w.reels().map(r=>r.clips[0])).size,4);
  assert.equal(await w.runner.series(1),0);assert.equal(w.runner.get().problem?.offer,'again','now all of them are used');
});
test('a series takes an earlier clean clip before a new one with a foreign name, and where only such are left it says so',async()=>{
  const w=world(fights(3),{inspect:async f=>({cut:0,left:f.name!=='clip0.mp4'})});
  assert.equal(await w.runner.series(3),3);assert.deepEqual(w.reels().map(r=>r.clips),[['clip0'],['clip0'],['clip0']]);assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why]),[['clip1','name'],['clip2','name']]);
  for(const total of [0,1]){
    const none=world(fights(3),{inspect:async()=>({cut:0,left:true})},kitOf('a'));
    assert.equal(await none.runner.series(total),0);const {problem,series}=none.runner.get();
    assert.deepEqual([problem?.kind,problem?.rest,problem?.offer,series?.running],['empty',true,undefined,false]);assert.match(problem!.text,/подряд не вышло.*чужая реклама/);
    assert.equal(await none.runner.auto(true),true,'the button is still there');assert.equal(none.reels().length,1);
  }
  // Now the earlier one gives nothing clean either: the end does not promise another edit of it.
  let dirty=false;const over=world(fights(3),{inspect:async f=>({cut:0,left:dirty||f.name!=='clip0.mp4'}),archive:async()=>{dirty=true;return {id:'video-1'};}},kitOf('a'));
  assert.equal(await over.runner.series(0),1);const {problem}=over.runner.get();
  assert.deepEqual([problem?.kind,problem?.rest,problem?.offer],['empty',true,undefined]);assert.match(problem!.text,/^Собрано: 1\. Три раза.*чужая реклама.*Из прошлых роликов другого монтажа уже не собрать, но можно смонтировать свой файл\.$/);assert.doesNotMatch(problem!.text,/А пока/);
});
test('a series ends by itself when the sound of a narration is gone and the feed is empty',async()=>{
  for(const letters of ['ab','abcde']){
    let calls=0;const w=world({},{library:async()=>{if(++calls>40){w.runner.cancel();throw new Error('it goes round and round');}return [];},open:(k,turns)=>openKit(k,async sound=>{if(sound!==id('b'))throw new Error('gone');return new File(['voice'],'voice.mp3');},turns)},kitOf(letters));
    assert.equal(await w.runner.series(5),0);assert.ok(calls<=12,`${calls} looks into the feed`);assert.match(w.runner.get().problem!.text,/подряд не вышло/);
  }
});
test('a series without an end stops when it is told to, and everything finished stays',async()=>{
  const w=world(fights(5));let seen=0;
  w.runner.subscribe(()=>{const made=w.runner.get().series?.made.length??0;if(made>seen){seen=made;if(made===4)w.runner.cancel();}});
  assert.equal(await w.runner.series(0),4);
  const {job,series,notice,reel}=w.runner.get();
  assert.deepEqual([job,series?.running,w.reels().length],[null,false,4]);assert.match(notice,/Остановлено.*4/);assert.ok(reel);
  assert.equal(await w.runner.series(1),1,'and the next press works');
});
test('stopping in the middle of a reel ends the whole series at once',async()=>{
  const never=(signal?:AbortSignal)=>new Promise<never>((_,no)=>signal?.addEventListener('abort',()=>no(new DOMException('stop','AbortError')),{once:true}));let renders=0;
  const w=world(fights(3),{render:async request=>{if(renders++)return never(request.signal);return {blob:new Blob(['mp4']),fileName:'x',width:1080,height:1920,duration:LENGTH} as unknown as ExportResult;}}),work=w.runner.series(5);
  while(renders<2)await new Promise(r=>setTimeout(r));
  w.runner.cancel();assert.equal(await work,1);assert.equal(w.runner.get().job,null);assert.equal(w.reels().length,1);
});
const turn=()=>new Promise(r=>setImmediate(r));
test('a reel that is being saved when the series is stopped counts, however long the saving takes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const slow of [false,true]){
    let release=()=>{},saving=false;const gate=new Promise<void>(done=>{release=done;}),w=world(fights(3),{deliver:async()=>{saving=true;await gate;return 'Готовое';}}),work=w.runner.series(5);
    while(!saving)await turn();
    w.runner.cancel();
    // A folder that takes longer does not hold the button: the reel is on the page, and what the folder says later is written down.
    if(slow){t.mock.timers.tick(10_000);assert.equal(await work,1);const {job,reel}=w.runner.get();assert.deepEqual([job,reel?.saved,reel?.folder,reel?.folderProblem],[null,true,undefined,'Папка не отвечает.']);}
    release();assert.equal(await work,1);await turn();
    const {job,reel,series,notice}=w.runner.get();
    assert.deepEqual([job,reel?.folder,reel?.folderProblem,series?.running,series?.made],[null,'Готовое',undefined,false,w.reels().map(r=>r.id)]);assert.deepEqual(w.reels().map(r=>r.folder),['Готовое']);assert.match(notice,/Остановлено\. Готово: 1/);
  }
});
test('a finished reel is not lost after a stop, also when nothing takes it for a long time',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let release=()=>{},saving=false;const placed:string[]=[],gate=new Promise<void>(done=>{release=done;}),until=async(work:Promise<unknown>)=>{let over=false;void work.then(()=>{over=true;});for(let i=0;i<60&&!over;i++){for(let n=0;n<20;n++)await turn();t.mock.timers.tick(10_000);}assert.ok(over,'the work never ends');};
  const w=world(fights(3),{deliver:async(_b,name)=>{placed.push(name);saving=true;await gate;return 'Готовое';},archive:async()=>{throw new Error('Архив заполнен.');}}),work=w.runner.series(5);
  while(!saving)await turn();
  w.runner.cancel();await until(work);assert.equal(await work,1);
  const {reel,problem,job}=w.runner.get();assert.ok(reel);assert.deepEqual([job,problem?.kind,w.reels().length],[null,'unsaved',1]);
  // The next press does not put another one in its place, and the folder is not asked twice for the same file.
  const next=w.runner.series(1);await until(next);assert.equal(await next,0);assert.deepEqual([w.runner.get().reel!.url,w.runner.get().problem?.kind],[reel.url,'unsaved']);
  release();await turn();assert.deepEqual([w.runner.get().reel!.folder,w.runner.get().problem,w.reels()[0].folder,placed.length],['Готовое',null,'Готовое',1]);
  assert.equal(await w.runner.series(1),1);assert.equal(placed.length,2);
});
test('neither a folder that never answers nor a check that hangs keeps the button for ever',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const over=async(work:Promise<unknown>)=>{let done=false;void work.then(()=>{done=true;});for(let i=0;i<20;i++)await turn();assert.ok(done,'whoever pressed the button is still waiting');};
  const dead=world(fights(3),{deliver:()=>new Promise(()=>{})}),work=dead.runner.series(1);
  while(!/папку/.test(dead.runner.get().job?.note??''))await turn();
  t.mock.timers.tick(120_000);await over(work);
  const {job,reel}=dead.runner.get();assert.deepEqual([await work,job,reel?.saved,reel?.folderProblem],[1,null,true,'Папка не отвечает.']);
  // After a stop the place is free for the next press and for other tabs.
  let hangs=true,held=false;const stuck=world(fights(3),{verify:()=>hangs?new Promise(()=>{}):Promise.resolve({duration:LENGTH,width:1080,height:1920}),claim:async()=>{if(held)return null;held=true;return ()=>{held=false;};}}),first=stuck.runner.series(1);
  while(!/Проверяю готовый/.test(stuck.runner.get().job?.note??''))await turn();
  stuck.runner.cancel();t.mock.timers.tick(8000);await over(first);assert.deepEqual([await first,held,stuck.runner.get().job],[0,false,null]);
  hangs=false;assert.equal(await stuck.runner.series(1),1);
});
test('a reel that is saved again lies in the folder once, whatever is pressed meanwhile',async()=>{
  const start=async()=>{
    let ready=false;const disk=new Map<string,string>(),copies:string[]=[],slow=()=>new Promise(r=>setTimeout(r,5));
    const w=world(fights(4),{deliver:async(b,name)=>{if(!ready)return null;await slow();const free=disk.has(name)?name.replace('.mp4',' (2).mp4'):name;disk.set(free,await b.text());return {path:'Готовое',video:onDisk(disk,free)};},archive:async(b,_n,_d,instead)=>{await slow();if(!ready)throw new Error('Архив заполнен.');if(!instead)copies.push(await b.text());return {id:instead??'copy-'+copies.length};},swap:async(_v,mix)=>new Blob([await mix.text()])});
    await w.runner.series(1);assert.equal(w.runner.get().reel!.saved,false);ready=true;return {w,disk,copies};
  };
  // «Попробовать ещё раз», once more, and the big button.
  const a=await start(),made=(await Promise.all([a.w.runner.series(1),a.w.runner.keep(),a.w.runner.keep()]))[0];
  assert.deepEqual([made,a.disk.size,a.copies.length,a.w.reels().map(r=>r.folder)],[1,2,2,['Готовое','Готовое']]);
  const b=await start();await Promise.all([b.w.runner.keep(),b.w.runner.keep(),b.w.runner.series(1)]);assert.deepEqual([b.disk.size,b.copies.length],[2,2]);
  // The slider while the old sound is still on its way: one file, with the new sound.
  const c=await start(),[,changed]=await Promise.all([c.w.runner.keep(),c.w.runner.resound({volumes:{shots:.5}})]);
  assert.deepEqual([changed,[...c.disk.values()],c.w.runner.get().reel!.folder,c.w.runner.get().reel!.saved],[true,['- 0.5 1'],'Готовое',true]);
  // And pressed in the last moment of the change.
  const d=await start(),change=d.w.runner.resound({volumes:{shots:.5}});while(d.w.runner.get().job?.note!=='Обновляю копию в «Моих видео»')await turn();
  await Promise.all([change,d.w.runner.keep()]);assert.deepEqual([[...d.disk.values()],d.copies],[['- 0.5 1'],['- 0.5 1']]);
});
test('a file in the folder that takes the new sound too slowly holds nothing, and no second one is put beside it',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const disk=new Map<string,string>();let release=()=>{},writes=0;const gate=new Promise<void>(done=>{release=done;});
  const slow=(name:string)=>({name,createWritable:async()=>{writes++;let next='';return {write:async(blob:Blob)=>{next=await blob.text();},close:async()=>{await gate;disk.set(name,next);},abort:async()=>{}};}}) as unknown as FileSystemFileHandle;
  const w=world(fights(3),{deliver:async(b,name)=>{disk.set(name,await b.text());return {path:'Готовое',video:slow(name)};},link:async()=>({id:'link'}),archive:async(_b,_n,_d,instead)=>({id:instead??'copy'}),swap:async(_v,mix)=>new Blob([await mix.text()])});
  assert.equal(await w.runner.series(1),1);const change=w.runner.resound({volumes:{shots:.5}});while(!writes)await turn();
  for(let i=0;i<5;i++)await turn();t.mock.timers.tick(120_000);for(let i=0;i<20;i++)await turn();
  const {job,reel}=w.runner.get();assert.deepEqual([job,reel?.sound.volumes.shots,reel?.saved,reel?.folder,reel?.folderProblem,disk.size],[null,.5,true,'Готовое','Папка не отвечает.',1]);assert.equal(await change,true);
  release();for(let i=0;i<5;i++)await turn();assert.deepEqual([w.runner.get().reel!.folderProblem,[...disk.values()]],[undefined,['- 0.5 1']]);
});
test('a folder that takes the reel only after its sound was changed gets the new sound',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const [when,opens] of [['later',true],['later',false],['meanwhile',true]] as const){
    const disk=new Map<string,string>();let release=()=>{},open=()=>{},asked=0,storing=false;const gate=new Promise<void>(done=>{release=done;}),store=new Promise<void>(done=>{open=done;});
    const w=world(fights(3),{deliver:async(b,name)=>{if(!asked++)await gate;const free=disk.has(name)?'2 '+name:name;disk.set(free,await b.text());return opens?{path:'Готовое',video:onDisk(disk,free)}:'Готовое';},swap:async(_v,mix)=>new Blob([await mix.text()]),
      archive:async(b,_n,_d,instead)=>{if(when==='meanwhile'&&/^- /.test(await b.text())){storing=true;await store;}return {id:instead??'copy'};}});
    const work=w.runner.series(1);while(!asked)await turn();t.mock.timers.tick(120_000);assert.equal(await work,1);assert.equal(w.runner.get().reel!.folderProblem,'Папка не отвечает.');
    const change=w.runner.resound({volumes:{shots:.5}});
    if(when==='meanwhile'){while(!storing)await turn();release();for(let i=0;i<9;i++)await turn();open();}
    assert.equal(await change,true);release();for(let i=0;i<9;i++)await turn();
    const {folder,folderProblem,blob}=w.runner.get().reel!;assert.deepEqual([folder,folderProblem,await blob.text(),w.reels()[0].folder],['Готовое',undefined,'- 0.5 1','Готовое'],when);
    // Where the browser cannot open the file again the new one lies beside it.
    assert.deepEqual([...disk.values()],opens?['- 0.5 1']:['mp4','- 0.5 1'],when);
  }
});
test('an unsaved reel of a stopped series is not called safe',async()=>{
  let release=()=>{},saving=false;const gate=new Promise<void>(done=>{release=done;}),w=world(fights(3),{deliver:async()=>null,archive:async()=>{saving=true;await gate;throw new Error('Архив заполнен.');}}),work=w.runner.series(5);
  while(!saving)await new Promise(r=>setImmediate(r));
  w.runner.cancel();release();assert.equal(await work,1);
  const {problem,reel,notice}=w.runner.get();assert.ok(reel);assert.equal(problem?.kind,'unsaved');assert.match(problem!.text,/не сохранился.*Архив заполнен/);assert.doesNotMatch(notice,/на месте/);
});
test('a short refusal of the feed does not end a series that works with used clips',async()=>{
  let clock=1_798_000_000_000,until=0;const waits:number[]=[];
  const w=world(fights(6),{now:()=>clock+=10,wait:async ms=>{waits.push(ms);clock+=ms;},download:async c=>{if(clock<until)throw new Error('Kuaishou больше не отдаёт этот ролик.');return new File([c.id],c.id+'.mp4',{type:'video/mp4',lastModified:c.id.length});}});
  assert.equal(await w.runner.series(6),6);until=clock+180_000;
  assert.equal(await w.runner.series(3),3,w.runner.get().problem?.text);assert.ok(waits.length>0&&waits.length<12,waits.join());
});
test('a clip that breaks the rendering is left aside and the series goes on',async()=>{
  const w=world(fights(3),{render:async request=>{if(request.sources[0].name==='clip0.mp4')throw new Error('Кодек упал');return {blob:new Blob(['mp4']),fileName:'x',width:1080,height:1920,duration:LENGTH} as unknown as ExportResult;}});
  assert.equal(await w.runner.series(2),2);assert.deepEqual(w.reels().map(r=>r.clips[0]).sort(),['clip1','clip2']);assert.equal(w.runner.get().problem,null);
  assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why]),[['clip0','busy']]);
});
test('three failures in a row end the series with the reason, a dead connection is given time',async()=>{
  const broken=world(fights(6),{render:async()=>{throw new Error('Не хватило памяти.');}});
  assert.equal(await broken.runner.series(0),0);
  assert.match(broken.runner.get().problem!.text,/Три раза подряд не вышло.*Не хватило памяти/);assert.equal(broken.memory().unsuitable.length,3,'three different clips were tried');
  let calls=0;const offline=world(fights(3),{library:async()=>{if(++calls<3)throw new TypeError('offline');return Object.keys(fights(3)).map(clip);}});
  assert.equal(await offline.runner.series(2),2);assert.deepEqual(offline.waits,[15000,30000]);
  const lost=world(fights(3),{open:async()=>{throw new (await import('../src/auto/kit')).KitProblem('Озвучек больше нет');}});
  assert.equal(await lost.runner.series(5),0);assert.deepEqual([lost.runner.get().problem?.kind,lost.runner.get().problem?.text],['setup','Озвучек больше нет'],'without narrations no second attempt is made');
  const taken=world(fights(3),{occupied:()=>'Сейчас собирается видео для YouTube.'});assert.equal(await taken.runner.series(3),0);assert.match(taken.runner.get().problem!.text,/YouTube/);
});
const LONG={...kitOf('a').voices[0],duration:58,words:[{start:.1,end:57,text:'долго'}]};
test('a clip that is too short for a long narration still serves a shorter one',async()=>{
  const kit=kitOf('a'),[short]=kit.voices,w=world(fights(3),{},kit);kit.voices=[{...LONG,soundId:id('0')}];
  assert.equal(await w.runner.auto(),false);assert.equal(w.runner.get().problem?.kind,'fights');assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why,Math.round(u.length!)]).sort(),[['clip0','fights',58],['clip1','fights',58],['clip2','fights',58]]);
  assert.equal(await w.runner.auto(),false);assert.equal(w.runner.get().problem?.kind,'empty','the long one does not try them again');
  kit.voices=[short];assert.equal(await w.runner.auto(),true);assert.match(w.reels()[0].clips[0],/^clip/);
});
test('narrations that are too long for the feed do not end a series before the ones that fit',async()=>{
  const w=world(fights(3),{},{...EMPTY_KIT,voices:[...'01234'].map(c=>({...LONG,soundId:id(c),name:'долгая '+c})).concat(kitOf('f').voices)});
  assert.equal(await w.runner.series(2),2);assert.deepEqual(w.reels().map(r=>r.voice),[id('f'),id('f')]);assert.equal(w.runner.get().problem,null);
  // When every narration is too long it still ends, and says how often it was tried.
  const none=world(fights(3),{},{...EMPTY_KIT,voices:[...'01234'].map(c=>({...LONG,soundId:id(c),name:'долгая '+c}))});
  assert.equal(await none.runner.series(0),0);assert.match(none.runner.get().problem!.text,/^5 раз подряд не вышло/);
});
test('a narration that a failed series set aside speaks again when its turn comes',async()=>{
  let broken=true;const w=world(fights(8),{render:async()=>{if(broken)throw new Error('Не хватило памяти.');return {blob:new Blob(['mp4']),fileName:'x',width:1080,height:1920,duration:LENGTH} as unknown as ExportResult;}},kitOf('abcd'));
  assert.equal(await w.runner.series(2),0);broken=false;assert.equal(await w.runner.auto(),true);assert.equal(w.reels()[0].voice,id('a'));
});
test('a reel is never lost: without any copy the series waits for the person',async()=>{
  const full={archive:async()=>{throw new Error('Архив заполнен.');}};
  const nowhere=world(fights(4),{...full,deliver:async()=>null});
  assert.equal(await nowhere.runner.series(3),1);assert.ok(nowhere.runner.get().reel);assert.match(nowhere.runner.get().problem!.text,/не сохранился.*Архив заполнен.*папку/);
  const folder=world(fights(4),full);assert.equal(await folder.runner.series(3),3,'in the folder it is safe');assert.equal(folder.runner.get().reel!.folder,'Готовое');
  const angry=world(fights(4),{deliver:async()=>{throw new Error('Папки больше нет.');}});assert.equal(await angry.runner.series(2),2);assert.equal(angry.runner.get().reel!.folderProblem,'Папки больше нет.');
});
test('another version is spoken by another narration, and the same one stays where nothing else fits',async()=>{
  const w=world(fights(1));await w.runner.edit([{file:new File(['x'],'clip0.mp4')}]);const first=w.runner.get().reel!.voice.soundId;
  assert.equal(await w.runner.remake(),true);assert.notEqual(w.runner.get().reel!.voice.soundId,first);
  const [a]=kitOf('a').voices,odd=world(fights(1),{},{...EMPTY_KIT,voices:[a,{...a,soundId:id('f'),duration:58,words:[{start:.1,end:57,text:'долго'}]}]});
  await odd.runner.edit([{file:new File(['x'],'clip0.mp4')}]);assert.equal(odd.runner.get().reel!.voice.soundId,id('a'));
  assert.equal(await odd.runner.remake(),true);assert.equal(odd.runner.get().reel!.voice.soundId,id('a'));
});
test('the reel and its text go into the folder under one name, and nowhere without a folder',async()=>{
  const saved:{name:string;blob:Blob}[][]=[],place=async(files:readonly {name:string;blob:Blob}[])=>{saved.push([...files]);return {path:'Ролики'};};
  assert.equal(await deliver(new Blob(['v']),'Автомонтаж 1.mp4','текст',{state:async()=>null,place}),null);assert.equal(saved.length,0);
  assert.deepEqual(await deliver(new Blob(['v']),'Автомонтаж 1.mp4','текст',{state:async()=>({name:'Ролики',ready:true}),place}),{path:'Ролики'});
  assert.deepEqual(saved[0].map(f=>f.name),['Автомонтаж 1.mp4','Автомонтаж 1.txt']);assert.equal(await saved[0][1].blob.text(),'текст');
});
test('the screen stays on while something is made, also after the page was hidden',async()=>{
  let busy=false,visible=true,taken=0,free=0;const listeners:(()=>void)[]=[],seen:(()=>void)[]=[],drops:(()=>void)[]=[],tick=()=>new Promise(r=>setTimeout(r));
  keepAwake(l=>listeners.push(l),()=>busy,{visible:()=>visible,onVisible:l=>seen.push(l),request:async()=>{taken++;return {release:async()=>{free++;},addEventListener:(_t,l)=>{drops.push(l);}};}});
  assert.equal(taken,0);busy=true;listeners[0]();listeners[0]();await tick();listeners[0]();assert.equal(taken,1);
  visible=false;drops[0]();seen[0]();assert.equal(taken,1);visible=true;seen[0]();await tick();assert.equal(taken,2);
  busy=false;listeners[0]();assert.equal(free,1);
});
/** A file in the person's folder. `broken` is one that the browser cannot write any more. */
function onDisk(disk:Map<string,string>,name:string,broken=()=>false){
  return {name,createWritable:async()=>{if(broken())throw new DOMException('gone','NotFoundError');let next='';return {write:async(blob:Blob)=>{next=await blob.text();},close:async()=>{disk.set(name,next);},abort:async()=>{}};}} as unknown as FileSystemFileHandle;
}
test('a reel lies on the disk once: in the folder, with only a way to it in «Мои видео»',async()=>{
  const file={name:'reel.mp4'} as FileSystemFileHandle,links:string[]=[],disk=new Map<string,string>();let copies=0;
  const w=world(fights(4),{deliver:async(b,name)=>{disk.set(name,await b.text());return {path:'Готовое',video:onDisk(disk,name)};},link:async(_f,name)=>{links.push(name);return {id:'link-'+links.length};},archive:async()=>({id:'copy-'+(++copies)}),swap:async(_v,mix)=>new Blob(['mp4 with '+await mix.text()])});
  assert.equal(await w.runner.series(3),3);assert.deepEqual([copies,links.length,w.reels().map(r=>r.video)],[0,3,['link-1','link-2','link-3']]);assert.equal(w.runner.get().reel!.saved,true);
  // Another sound goes into the very same file, and the way to it stays.
  for(const shots of [.5,.7])assert.equal(await w.runner.resound({volumes:{shots}}),true);
  const {name,folder,saved}=w.runner.get().reel!;assert.deepEqual([copies,links.length,disk.size,disk.get(name),folder,saved],[0,3,3,'mp4 with - 0.7 1','Готовое',true]);assert.equal(w.reels()[2].video,'link-3');
  const torn=world(fights(4),{deliver:async()=>({path:'Готовое',video:file}),link:async()=>{throw new Error('no');}});assert.equal(await torn.runner.series(1),1);assert.match(torn.reels()[0].video!,/^video-/);
});
test('another sound reaches the folder also when the old file cannot be written, and the page never says it lies there when it does not',async()=>{
  const disk=new Map<string,string>(),copies:[string,string|undefined][]=[];let broken=false,refused=false;
  const w=world(fights(4),{deliver:async(b,name)=>{if(refused)throw new Error('Папки больше нет.');const free=disk.has(name)?name.replace('.mp4',' (2).mp4'):name;disk.set(free,await b.text());return {path:'Готовое',video:onDisk(disk,free,()=>broken&&free===name)};},link:async()=>({id:'link'}),archive:async(b,_n,_d,instead)=>{copies.push([await b.text(),instead]);return {id:instead??'copy'};},swap:async(_v,mix)=>new Blob([await mix.text()])});
  await w.runner.series(1);const {name}=w.runner.get().reel!;
  // The person moved the file: it is put there once more, and not again with every touch of the slider.
  broken=true;for(const shots of [.5,.6,.7])assert.equal(await w.runner.resound({volumes:{shots}}),true);
  assert.deepEqual([...disk],[[name,'mp4'],[name.replace('.mp4',' (2).mp4'),'- 0.7 1']]);assert.equal(w.runner.get().reel!.folder,'Готовое');
  // The old way leads to the old file, so «Мои видео» gets the new sound itself.
  assert.deepEqual(copies.at(-1),['- 0.7 1','link']);assert.equal(w.reels()[0].video,'link');
  const gone=world(fights(4),{deliver:async(b,n)=>{if(refused)throw new Error('Папки больше нет.');disk.set(n,await b.text());return {path:'Готовое',video:onDisk(disk,n,()=>refused)};},link:async()=>({id:'link'})});
  await gone.runner.series(1);refused=true;assert.equal(await gone.runner.resound({volumes:{shots:.5}}),true);
  const {folder,folderProblem,saved}=gone.runner.get().reel!;assert.deepEqual([folder,folderProblem,saved],[undefined,'Папки больше нет.',true]);
});
test('after a crash the series counts on from what was finished',async()=>{
  const w=world(fights(6)),places:number[]=[];w.runner.subscribe(()=>{const s=w.runner.get().series;if(s?.running)places.push(s.made.length);});
  assert.equal(await w.runner.series(5,['r1','r2','r3']),5);assert.equal(w.reels().length,2);assert.equal(places[0],3);assert.deepEqual(w.runner.get().series!.made.slice(0,3),['r1','r2','r3']);
});
test('a night without a connection does not end a series, a full disk and another tab do it at once and say why',async()=>{
  let calls=0;const night=world(fights(3),{library:async()=>{if(++calls<30)throw new TypeError('offline');return Object.keys(fights(3)).map(clip);}}),notes=new Set<string>();night.runner.subscribe(()=>{const n=night.runner.get().job?.note;if(n?.startsWith('Нет связи'))notes.add(n);});
  assert.equal(await night.runner.series(1),1);assert.equal(night.waits.length,29);assert.equal(night.waits.at(-1),600_000);assert.match([...notes][0],/^Нет связи, попробую ещё раз в \d\d:\d\d$/);
  const dead=world(fights(3),{library:async()=>{throw new TypeError('offline');}});assert.equal(await dead.runner.series(0),0);assert.equal(dead.waits.length,AWAY.length);assert.ok(dead.waits.reduce((a,b)=>a+b)>=7.5*3_600_000);assert.match(dead.runner.get().problem!.text,/восемь часов/);
  const fits=[2,1,0],full=world(fights(5),{room:async()=>fits.shift()??0}),said=new Set<string|undefined>();full.runner.subscribe(()=>said.add(full.runner.get().series?.room));
  assert.equal(await full.runner.series(0),2);assert.equal(full.runner.get().problem!.kind,'room');assert.match(full.runner.get().problem!.text,/На диске мало места/);assert.ok(said.has('Места на диске осталось на 1 видео.'));
  let held=0,rendered=0;const mine=world(fights(3),{claim:async()=>{held++;return()=>{held--;};},render:async()=>{assert.equal(held,1);rendered++;return {blob:new Blob(['mp4']),fileName:'x',width:1080,height:1920,duration:LENGTH} as unknown as ExportResult;}});assert.equal(await mine.runner.series(2),2);assert.deepEqual([held,rendered],[0,2]);
  const other=world(fights(3),{claim:async()=>null});assert.equal(await other.runner.series(3),0);assert.match(other.runner.get().problem!.text,/в другой вкладке/);
});
test('sixty reels in a row leave nothing behind but the last one',async()=>{
  const w=world(fights(12));let most=0;w.runner.subscribe(()=>{most=Math.max(most,w.urls.size);});
  assert.equal(await w.runner.series(60),60);assert.equal(w.urls.size,1);assert.ok(most<=2,`${most} files were held`);assert.equal(w.reels().length,60);assert.equal(w.runner.get().problem,null);
});
