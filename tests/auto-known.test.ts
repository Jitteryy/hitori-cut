import test from 'node:test';
import assert from 'node:assert/strict';
import type {FightEvent,FightKind} from '../src/auto/events';
import {asCounted,fetchFacts,packFacts,parseFacts,withSight,type Facts} from '../src/auto/known';
import {EMPTY_KIT,openKit,withVoice} from '../src/auto/kit';
import {readMemory,writeMemory,type Memory} from '../src/auto/memory';
import {createRunner,type Deps} from '../src/auto/runner';
import {heard} from './fixtures/made-up-reel';
import type {Scan} from '../src/auto/scan';
import type {ExportRequest,ExportResult} from '../src/contracts';
import type {Clip} from '../src/metro-feed';

const id=(letter:string)=>'3x'+letter.repeat(13),SILENCE={times:[],top:0,bottom:0};
const event=(result:number,kind:FightKind='elimination',extra:Partial<FightEvent>={}):FightEvent=>({id:'e'+result,sourceId:'a',kind,start:result-1.4,action:result-.3,result,end:result+1.5,confidence:.9,evidence:['reward','notice'],own:true,area:{left:.4,top:.7,right:.6,bottom:.76},...extra});
const facts=(times:number[],extra:Partial<Facts>={}):Facts=>({duration:60,width:1556,height:720,fps:30,clutter:.03,words:SILENCE,shots:[{start:0,end:60}],jumps:[],light:[],events:times.map(t=>event(t)),score:times.length,...extra});
const RICH=[4,10,16,22,28,34,40,46],FEW=[5,14,23,32,41];

test('counted kills travel as short numbers and come back the same',()=>{
  const full=facts(RICH,{clutter:.0312,words:{times:[{start:1.234,end:5}],top:.78,bottom:.861},shots:[{start:0,end:20.126},{start:20.2,end:60}],jumps:[3.337,20.15],light:[12,80,255],score:9.128,
    events:[event(4,'elimination',{calm:1.25}),event(7,'knock',{own:false,confidence:.66,evidence:['notice']}),event(11,'action',{evidence:['shots'],area:null,confidence:.4}),event(20,'unclear',{confidence:.3})]});
  const text=JSON.stringify({version:1,clips:{[id('a')]:{r:1,...packFacts(full) as object}}}),back=parseFacts(JSON.parse(text)).get(id('a'))!;
  assert.deepEqual([back.duration,back.width,back.height,back.fps,back.clutter,back.score],[60,1556,720,30,.031,9.13]);
  assert.deepEqual(back.words,{times:[{start:1.23,end:5}],top:.78,bottom:.861});assert.deepEqual(back.shots,[{start:0,end:20.13},{start:20.2,end:60}]);assert.deepEqual(back.jumps,[3.34,20.15]);assert.deepEqual(back.light,[12,80,255]);
  assert.deepEqual(back.events.map(e=>e.calm),[1.25,undefined,undefined,undefined]);
  assert.deepEqual(back.events.map(e=>[e.kind,e.result,e.own,e.confidence,e.evidence.includes('reward'),!!e.area]),[['elimination',4,true,.9,true,true],['knock',7,false,.66,false,true],['action',11,true,.4,false,false],['unclear',20,true,.3,true,true]]);
  assert.ok(back.events.every(e=>e.sourceId===id('a')));assert.ok(text.length<700,`${text.length}`);
});
test('a clip with a foreign name that cannot be cut away is not even downloaded while there are others',async()=>{
  const back=(names:Facts['names'])=>parseFacts({version:1,clips:{[id('a')]:JSON.parse(JSON.stringify(packFacts(facts(FEW,{names}))))}}).get(id('a'))!;
  assert.deepEqual(back({cut:.1234,left:true}).names,{cut:.123,left:true});assert.deepEqual(back({cut:0,left:false}).names,{cut:0,left:false});assert.equal('names' in back(undefined),false);
  assert.equal(parseFacts({version:1,clips:{[id('a')]:{...packFacts(facts(FEW)) as object,n:[3,0]}}}).size,0);
  const plain=[5,9,15,21,30,37,44,50],real={rich:facts(best),plain:facts(plain),deep:facts(plain.map(t=>t+1.4))},w=world(real,{rich:{...real.rich,names:{cut:.1,left:true}},plain:{...real.plain,names:{cut:.12,left:false}},deep:{...real.deep,names:{cut:.19,left:false}}});
  await w.runner.auto();assert.deepEqual(w.log.slice(0,1),['plain']);assert.deepEqual(w.used(),['plain']);
});
test('how clearly the cheat is drawn travels with the kills and is found again by the time',()=>{
  const seen=facts([],{events:[event(5,'elimination',{visible:.934}),event(12,'knock',{visible:0}),event(20)]}),row=JSON.parse(JSON.stringify(packFacts(seen)));
  const back=parseFacts({version:1,clips:{[id('a')]:row}}).get(id('a'))!;
  assert.deepEqual(back.events.map(e=>e.visible),[.93,0,undefined]);assert.equal('v' in (packFacts(facts(FEW)) as object),false);
  assert.equal(parseFacts({version:1,clips:{[id('a')]:{...row,v:[5,'x',1]}}}).size,0);
  // The page dates its own fights: the same kill may be a little earlier or later there, and a kill only the page found stays unjudged.
  const {score,...rest}=facts([5.3,11.8,20,31]),own=withSight({...rest,sound:null,cuts:[]},back);
  assert.deepEqual(own.events.map(e=>e.visible),[.93,0,undefined,undefined]);
  const bare={...rest,sound:null,cuts:[]};assert.equal(withSight(bare,undefined),bare);assert.equal(withSight(bare,facts([5])),bare);
});
test('of two equal clips the one where the cheat is seen is taken, and the page keeps that in mind when it cuts',async()=>{
  const judged=(visible:(i:number)=>number,shift=0)=>facts([],{events:Array.from({length:14},(_,i)=>event(4+shift+i*4,'elimination',{visible:visible(i)}))}),bare=(f:Facts):Facts=>({...f,events:f.events.map(({visible,...e})=>e)});
  const known={hidden:judged(()=>.1),half:judged(i=>i%2,.9)},w=world({hidden:bare(known.hidden),half:bare(known.half)},known);
  assert.equal(await w.runner.auto(),true);assert.deepEqual(w.used(),['half']);
  const shown=w.memory().reels[0].shown!,seen=shown.filter(t=>known.half.events.some(e=>e.visible===1&&Math.abs(e.result-t)<.1)).length;assert.ok(seen>=shown.length*.8,`${seen} of ${shown.length}`);
  // The same knowledge helps when the person picks the clip.
  const chosen=world({half:bare(known.half)},known);assert.equal(await chosen.runner.edit([{clip:clip('half')}]),true);assert.deepEqual(chosen.memory().reels[0].shown,shown);
});
test('a tenth of a second does not cost a promised clip: the counted dates are used where the page falls short',async()=>{
  // Eight kills in half a minute. The page dates the last one a little later, too close to the end of the recording to be shown.
  const times=[3.9,5.2,8.5,11.9,16.9,20.4,24.1],known={short:facts([...times,28.4],{duration:28.8,shots:[{start:0,end:28.8}]})},own={short:facts([...times,28.52],{duration:28.8,shots:[{start:2.6,end:12.4},{start:15.6,end:17.7},{start:19.2,end:21.3},{start:22.9,end:28.8}]})};
  const bare=world(own,undefined);assert.equal(await bare.runner.auto(),false,'by its own look the page has too little');
  const w=world(own,known);assert.equal(await w.runner.auto(),true);assert.deepEqual(w.used(),['short']);assert.ok(w.memory().reels[0].shown!.includes(28.4));assert.deepEqual(w.memory().unsuitable,[]);
  // The same when the person picks this clip: no draft.
  const chosen=world(own,known);assert.equal(await chosen.runner.edit([{clip:clip('short',{duration:28.8})}]),true);assert.equal(chosen.memory().reels[0].draft,undefined);
  // Numbers of another file are not trusted.
  const {score,...rest}=own.short,scan:Scan={...rest,sound:null,cuts:[]};
  assert.equal(asCounted(scan,known.short)!.events[7].result,28.4);
  // One look was less sure of a kill: the better one counts, and the number of kills can be shown.
  const unsure={...known.short,events:known.short.events.map((e,i)=>i===2?{...e,confidence:.74}:e)};assert.equal(asCounted(scan,unsure)!.events[2].confidence,.9);assert.equal(asCounted({...scan,events:scan.events.filter((_,i)=>i!==2)},unsure)!.events[2].confidence,.74);
  assert.equal(asCounted(scan,undefined),undefined);
  assert.equal(asCounted(scan,{...known.short,duration:31}),undefined);assert.equal(asCounted(scan,facts(times.map(t=>t+.7),{duration:28.8})),undefined);assert.equal(asCounted({...scan,events:[]},known.short),undefined);
});
test('a damaged or strange clip stays unknown, and no answer is not an error',async()=>{
  const good=packFacts(facts(FEW)) as Record<string,unknown>,clips={[id('a')]:good,[id('b')]:{...good,d:'60'},[id('c')]:{...good,e:[[9,1,1,1,1,1,1,1]]},[id('d')]:{...good,s:[[1,2,3]]},[id('e')]:{r:0,x:2,y:1},[id('f')]:null,'../x':good,[id('g')]:{...good,j:[1e9]}};
  assert.deepEqual([...parseFacts({version:1,clips}).keys()],[id('a')]);
  for(const value of [null,5,'x',{},{version:2,clips},{version:1,clips:7}])assert.equal(parseFacts(value).size,0);
  const before=globalThis.fetch,signal=new AbortController().signal;
  try{
    globalThis.fetch=async()=>{throw new TypeError('offline');};assert.equal((await fetchFacts(signal,[])).size,0);
    globalThis.fetch=async()=>new Response('no',{status:404});assert.equal((await fetchFacts(signal,[])).size,0);
    globalThis.fetch=async()=>new Response('{"version":1');assert.equal((await fetchFacts(signal,[])).size,0);
    globalThis.fetch=async()=>Response.json({version:1,clips});assert.equal((await fetchFacts(signal)).size,1);
  }finally{globalThis.fetch=before;}
});

const LENGTH=18.6,soundId='sound-'+'a'.repeat(64);
const clip=(name:string,extra:Partial<Clip>={}):Clip=>({id:name,url:'https://www.kuaishou.com/short-video/'+name,title:name,author:name,duration:60,preview:'https://a.kwimgs.com/upic/a.mp4',added:1_700_000_000,clarity:.9,size:.8,coverage:.8,fight:.9,likeness:.8,ratio:16/9,moments:[2,8,14,20,26,32,38,44],style:[],...extra});
const file=(name:string)=>new File([name],name+'.mp4',{type:'video/mp4',lastModified:name.length});
/** `real` is what a clip contains, `known` what was counted beforehand. The feed lists the clips from the most to the least promising preview. */
function world(real:Record<string,Facts>,known:Record<string,Facts>|undefined,change:Partial<Deps>={}){
  const data=new Map<string,string>(),disk={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}},log:string[]=[];let clock=1_798_000_000_000,urls=0;
  const kit=withVoice(EMPTY_KIT,{soundId,name:'voice',duration:18.2,level:-18,words:[{start:.1,end:.5,text:'сегодня'}]});
  const runner=createRunner({
    kit:()=>kit,open:k=>openKit(k,async()=>new File(['voice'],'voice.mp3')),feedback:()=>({approved:[],rejected:[]}),
    library:async()=>Object.keys(real).map((name,i)=>clip(name,{clarity:1-i*.02})),...(known?{known:async()=>new Map(Object.entries(known))}:{}),
    download:async c=>{log.push(c.id);return file(c.id);},fetch:async c=>file(c.id),
    scan:async(f,scanId):Promise<Scan>=>{const {score,...rest}=real[f.name.replace('.mp4','')];return {...rest,sound:null,cuts:[],events:rest.events.map(e=>({...e,sourceId:scanId}))};},
    sound:async request=>heard(request),swap:async()=>new Blob(['mp4']),tune:async()=>({file:new File(['tune'],'tune.mp3'),name:'tune'}),
    render:async(request:ExportRequest)=>({blob:new Blob(['mp4']),width:1080,height:1920,duration:request.segments.reduce((n,s)=>n+s.duration,0)}) as unknown as ExportResult,
    stopRender(){},verify:async()=>({duration:LENGTH,width:1080,height:1920}),archive:async()=>({id:'video-'+(++urls)}),
    readMemory:()=>readMemory(disk),writeMemory:m=>writeMemory(m,disk),url:()=>'blob:'+(++urls),revoke(){},now:()=>clock+=10,...change,
  });
  return {runner,log,memory:():Memory=>readMemory(disk),used:()=>readMemory(disk).reels.map(r=>r.clips[0])};
}
const best=[3,5.2,9,11,16,22,24,30,32,38,40.5,46,48];
test('with the kills counted the best clip is taken at once, whatever its preview promises',async()=>{
  const real={first:facts(FEW.concat(50)),second:facts(RICH),best:facts(best),last:facts(RICH.map(t=>t+2))},w=world(real,real);
  assert.equal(await w.runner.auto(),true);
  assert.deepEqual(w.used(),['best']);assert.equal(w.log[0],'best');assert.ok(w.log.length<=2,'only the next one may be on its way');
  // Without the numbers the first good preview wins, as before.
  const plain=world(real,undefined);await plain.runner.auto();assert.equal(plain.log[0],'first');
});
test('clips without enough kills and reposts of used fights are not even downloaded',async()=>{
  const real={calm:facts([]),poor:facts([9]),good:facts(best),repost:facts(best.map(t=>t+.8)),next:facts(RICH)},w=world(real,real);
  await w.runner.auto();await w.runner.auto();
  assert.deepEqual(w.used(),['good','next']);assert.ok(!w.log.includes('calm')&&!w.log.includes('poor')&&!w.log.slice(2).includes('repost'),w.log.join());
  assert.equal(await w.runner.auto(),false);const {problem}=w.runner.get();
  assert.equal(problem?.kind,'empty');assert.match(problem!.text,/мало киллов/);assert.equal(problem?.offer,'again');
});
test('a clip nobody counted yet goes after the strong ones and before the weak ones, and the page checks everything itself',async()=>{
  const real={weak:facts([6,20,34],{shots:[{start:0,end:60}]}),fresh:facts([4,11,17,23,29,37,44,51]),strong:facts([])},known={weak:facts([4,10,16,22,28,34],{width:960,height:430,fps:25}),strong:facts(best)};
  const w=world(real,known);
  assert.equal(await w.runner.auto(),true);
  assert.deepEqual(w.log.slice(0,2),['strong','fresh']);assert.deepEqual(w.used(),['fresh'],'the promised kills were not there');
  assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why]),[['strong','fights']]);
});
test('two short clips are found by their numbers and carry the voice together',async()=>{
  const real={calm:facts([]),a:facts([4,9,14],{duration:18,shots:[{start:0,end:18}]}),b:facts([3,8,12.5],{duration:16,shots:[{start:0,end:16}]})},w=world(real,real);
  assert.equal(await w.runner.auto(),true);
  assert.deepEqual(w.memory().reels[0].clips.sort(),['a','b']);assert.ok(!w.log.includes('calm'));
  // A soft one would spoil the other, so it is not even downloaded.
  const three={a:real.a,soft:facts([3.5,8.5,13.5],{duration:18,shots:[{start:0,end:18}],width:1028,height:576}),b:real.b},clear=world(three,three);
  assert.equal(await clear.runner.auto(),true);assert.deepEqual(clear.memory().reels[0].clips.sort(),['a','b']);assert.ok(!clear.log.includes('soft'),clear.log.join());
});
test('another edit of a used clip is looked for in the numbers first',async()=>{
  const six=facts([4,8,12,16,20,24],{duration:26,shots:[{start:0,end:26}]}),real={one:six,two:facts(RICH)},w=world(real,real);
  await w.runner.auto();await w.runner.auto();w.log.length=0;
  assert.equal(await w.runner.again(),true);assert.deepEqual(w.log,['two'],'six kills give only one edit');
});
test('of all used clips the strongest other edit is made first, and the least used one of equals',async()=>{
  const real={plain:facts([3.7,10.2,18.9,25.3,33.1,41.8,49.4]),rich:facts(best),soft:facts([2.4,7.7,14.9,19.2,27.3,33.8,41.1,50.3,53.6],{height:480,width:854})},w=world(real,real);
  for(let i=0;i<3;i++)assert.equal(await w.runner.auto(true),true);
  assert.equal(await w.runner.auto(),false);assert.equal(w.runner.get().problem?.offer,'again');assert.equal(w.runner.get().problem?.rest,undefined,'nothing is left aside');w.log.length=0;
  assert.equal(await w.runner.again(),true);assert.deepEqual(w.log,['rich'],'no weaker clip is downloaded before it');
  const reels=w.memory().reels.filter(r=>r.clips[0]==='rich');assert.equal(new Set(reels.map(r=>r.signature)).size,2);
});
const plain=(kills:number,knocks:number,shift=0)=>facts([],{events:Array.from({length:kills+knocks},(_,i)=>event(4+shift+i*6,i%3===0&&i/3<kills?'elimination':'knock'))});
test('counted kills keep their word: nothing weaker is downloaded only to compare it',async()=>{
  const real={second:plain(2,5,1.3),first:plain(3,6),soft:facts(best,{height:480,width:854})},w=world(real,real);
  assert.equal(await w.runner.auto(),true);assert.deepEqual(w.used(),['first']);assert.equal(w.log[0],'first');assert.ok(w.log.length<=2,w.log.join());
  // A clip nobody has counted may still be stronger, so that one is looked at.
  const some=world({...real,fresh:facts(RICH.map(t=>t+.7))},real);assert.equal(await some.runner.auto(),true);assert.deepEqual(some.used(),['fresh']);
});
test('with only soft or covered clips left the page asks before it takes one, and offers another edit of the best earlier one',async()=>{
  const a=id('a'),b=id('b'),real={[a]:facts([...best,51,54,57]),[b]:facts(RICH.map(t=>t+.7),{names:{cut:.1,left:true}})},w=world(real,real);
  assert.equal(w.runner.markUsed(`24.12.2026 | https://www.kuaishou.com/short-video/${a} | Готовые видео/x.mp4`),1);
  assert.equal(await w.runner.auto(),false);let {problem}=w.runner.get();
  assert.deepEqual([problem?.kind,problem?.offer,problem?.rest],['empty','again',true]);assert.match(problem!.text,/Чистые новые ролики кончились/);assert.deepEqual(w.log,[],'the question costs no download');
  assert.equal(await w.runner.again(),true);assert.deepEqual(w.used(),[a]);assert.equal(w.runner.get().problem,null);
  assert.equal(await w.runner.auto(true),true);assert.deepEqual(w.used(),[a,b]);
  // Nothing to edit again: the clip that is left is taken without a question, and the page says what is wrong with it.
  const alone=world({[b]:real[b]},{[b]:real[b]});assert.equal(await alone.runner.auto(),true);assert.deepEqual(alone.used(),[b]);
});
test('a repost of a clip from the list of links is passed over too',async()=>{
  const a=id('a'),real={[a]:facts(best),repost:facts(best.map(t=>t+.8)),next:facts(RICH)},w=world(real,real);
  w.runner.markUsed(`https://www.kuaishou.com/short-video/${a}`);
  assert.equal(await w.runner.auto(),true);assert.deepEqual(w.used(),['next']);assert.ok(!w.log.includes('repost'));
});
test('another edit and a remake show first of all the kills nobody has seen',async()=>{
  const real={one:facts(Array.from({length:16},(_,i)=>3+i*3.5))},w=world(real,real),fresh=(before:number[],now:number[])=>now.filter(t=>!before.some(b=>Math.abs(b-t)<.45)).length/now.length;
  await w.runner.auto();await w.runner.again();
  const [first,second]=w.memory().reels.map(r=>r.shown!);assert.ok(first.length>=5);assert.ok(fresh(first,second)>=.7,`${first} | ${second}`);
  const other=world(real,real);await other.runner.auto();assert.equal(await other.runner.remake(),true);
  const [start,again]=other.memory().reels.map(r=>r.shown!);assert.ok(fresh(start,again)>=.7,`${start} | ${again}`);
});
test('stopping while the clips are compared ends the work',async()=>{
  const real=Object.fromEntries(Array.from({length:30},(_,i)=>['c'+i,facts(best.map(t=>t+i*.3))])),w=world(real,real);
  const work=w.runner.auto();await new Promise(done=>setTimeout(done));w.runner.cancel();
  assert.equal(await work,false);assert.equal(w.runner.get().job,null);assert.deepEqual(w.log,[]);
});
