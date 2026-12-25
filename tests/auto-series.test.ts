import test from 'node:test';
import assert from 'node:assert/strict';
import type {ExportRequest,ExportResult} from '../src/contracts';
import {keepAwake} from '../src/auto/awake';
import {deliver} from '../src/auto/deliver';
import type {FightEvent} from '../src/auto/events';
import {EMPTY_KIT,openKit,withVoice,type Kit} from '../src/auto/kit';
import {readMemory,writeMemory} from '../src/auto/memory';
import {createRunner,type Deps} from '../src/auto/runner';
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
  const saved:{name:string;blob:Blob}[][]=[],save=async(files:readonly {name:string;blob:Blob}[])=>{saved.push([...files]);return 'Ролики';};
  assert.equal(await deliver(new Blob(['v']),'Автомонтаж 1.mp4','текст',{state:async()=>null,save}),null);assert.equal(saved.length,0);
  assert.equal(await deliver(new Blob(['v']),'Автомонтаж 1.mp4','текст',{state:async()=>({name:'Ролики',ready:true}),save}),'Ролики');
  assert.deepEqual(saved[0].map(f=>f.name),['Автомонтаж 1.mp4','Автомонтаж 1.txt']);assert.equal(await saved[0][1].blob.text(),'текст');
});
test('the screen stays on while something is made, also after the page was hidden',async()=>{
  let busy=false,visible=true,taken=0,free=0;const listeners:(()=>void)[]=[],seen:(()=>void)[]=[],drops:(()=>void)[]=[],tick=()=>new Promise(r=>setTimeout(r));
  keepAwake(l=>listeners.push(l),()=>busy,{visible:()=>visible,onVisible:l=>seen.push(l),request:async()=>{taken++;return {release:async()=>{free++;},addEventListener:(_t,l)=>{drops.push(l);}};}});
  assert.equal(taken,0);busy=true;listeners[0]();listeners[0]();await tick();listeners[0]();assert.equal(taken,1);
  visible=false;drops[0]();seen[0]();assert.equal(taken,1);visible=true;seen[0]();await tick();assert.equal(taken,2);
  busy=false;listeners[0]();assert.equal(free,1);
});
