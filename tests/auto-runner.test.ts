import test from 'node:test';
import assert from 'node:assert/strict';
import type {ExportRequest,ExportResult} from '../src/contracts';
import {STATUS_LINE} from '../src/auto/borders';
import type {FightEvent,FightKind} from '../src/auto/events';
import {EMPTY_KIT,openKit,withVoice} from '../src/auto/kit';
import {readMemory,writeMemory,type Memory} from '../src/auto/memory';
import {createRunner,crisp,MAX_ORIGINALS,observe,reelName,type Deps} from '../src/auto/runner';
import type {AutoEdit} from '../src/auto/plan';
import {ScanProblem,type Scan} from '../src/auto/scan';
import type {Names} from '../src/auto/names';
import type {SoundRequest} from '../src/auto/sound/contracts';
import {heard,track} from './fixtures/made-up-reel';
import type {Clip} from '../src/metro-feed';
import {parseProject} from '../src/project';
import {killTimes} from '../src/kill-counter';

const LENGTH=18.6,soundId='sound-'+'a'.repeat(64);
const event=(result:number,kind:FightKind='elimination',confidence=.9):FightEvent=>({id:`${kind}-${result}`,sourceId:'a',kind,start:result-1.4,action:result-.3,result,end:result+1.5,confidence,evidence:['reward','notice'],own:true,area:null});
const SILENCE={times:[],top:0,bottom:0};
const scan=(times:number[],extra:Partial<Scan>={}):Scan=>({duration:60,width:1556,height:720,fps:30,clutter:.03,words:SILENCE,sound:null,shots:[{start:0,end:60}],cuts:[],jumps:[],light:[],events:times.map(t=>event(t)),...extra});
const RICH=[4,10,16,22,28,34,40,46];
const clip=(name:string,extra:Partial<Clip>={}):Clip=>({id:name,url:'https://www.kuaishou.com/short-video/'+name,title:name,author:name,duration:60,preview:'https://a.kwimgs.com/upic/a.mp4',added:1_700_000_000,clarity:.9,size:.8,coverage:.8,fight:.9,likeness:.8,ratio:16/9,moments:[2,8,14,20,26,32,38,44],style:[],...extra});
const file=(name:string)=>new File([name],name+'.mp4',{type:'video/mp4',lastModified:name.length});

const TUNES=[{soundId:'sound-'+'1'.repeat(64),name:'Урал Монтайшн'},{soundId:'sound-'+'2'.repeat(64),name:'Другая'}];
/** The whole job with every outside part replaced. `scans` says what each recording contains. */
function world(scans:Record<string,Scan|ScanProblem>,change:Partial<Deps>={}){
  const data=new Map<string,string>(),disk={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};
  const log:string[]=[],revoked:string[]=[],used:string[]=[];let clock=1_798_000_000_000,urls=0;
  const sounds:SoundRequest[]=[],archived:[string,string|undefined][]=[];
  const kit=withVoice({...EMPTY_KIT,tunes:[TUNES[0]]},{soundId,name:'voice',duration:18.2,level:-18,words:[{start:.1,end:.5,text:'сегодня'}]});
  const deps:Deps={
    kit:()=>kit,open:k=>openKit(k,async()=>new File(['voice'],'voice.mp3')),
    library:async()=>Object.keys(scans).map((name,i)=>clip(name,{clarity:1-i*.02})),feedback:()=>({approved:[],rejected:[]}),
    download:async c=>{log.push('download '+c.id);return file(c.id);},fetch:async c=>{log.push('fetch '+c.id);return file(c.id);},
    scan:async f=>{const found=scans[f.name.replace('.mp4','')];log.push('scan '+f.name);if(found instanceof Error)throw found;return found;},
    sound:async request=>{log.push('sound');sounds.push(request);request.onProgress?.('Ловлю выстрелы',.5);return heard(request);},
    swap:async(_video,mix)=>{log.push('swap');return new Blob(['mp4 with '+await mix.text()]);},
    tune:async id=>{const found=TUNES.find(t=>t.soundId===id);if(!found)throw new Error('gone');return {file:new File([id],'tune.mp3'),name:found.name};},
    render:async (request:ExportRequest):Promise<ExportResult>=>{log.push('render');const fps=request.settings.fps;return {blob:new Blob(['mp4']),fileName:'x.mp4',width:1080,height:1920,duration:request.segments.reduce((n,s)=>n+s.duration,0),fps} as unknown as ExportResult;},
    stopRender:()=>{log.push('stop render');},
    verify:async()=>({duration:LENGTH,width:1080,height:1920}),archive:async(blob,_name,_duration,instead)=>{archived.push([await blob.text(),instead]);return {id:instead??'video-'+(++urls)};},
    readMemory:()=>readMemory(disk),writeMemory:m=>writeMemory(m,disk),used:clips=>used.push(...clips.map(c=>c.id)),
    url:()=>'blob:'+(++urls),revoke:u=>{revoked.push(u);},now:()=>clock+=10,...change,
  };
  const runner=createRunner(deps),memory=():Memory=>readMemory(disk);
  return {runner,log,revoked,used,memory,sounds,archived,disk};
}
const never=(signal?:AbortSignal)=>new Promise<never>((_,reject)=>signal?.addEventListener('abort',()=>reject(new DOMException('stop','AbortError')),{once:true}));

test('one press finds a clip, builds the reel, checks it and only then records its use',async()=>{
  const w=world({good:scan(RICH)});
  assert.equal(await w.runner.auto(),true);
  const {reel,job,problem}=w.runner.get();
  assert.equal(job,null);assert.equal(problem,null);assert.ok(reel);
  assert.deepEqual(w.log,['download good','scan good.mp4','sound','render']);
  assert.ok(Math.abs(reel.duration-LENGTH)<.02);assert.equal(reel.draft,false);assert.equal(reel.saved,true);
  assert.match(reel.name,/^Автомонтаж \d\d\.\d\d\.\d{4} \d\d-\d\d-\d\d .+\.mp4$/);
  assert.deepEqual(w.memory().reels.map(r=>[r.clips,r.video]),[[['good'],'video-1']]);
  assert.deepEqual(w.used,[],'the automatic choice does not change the marks of the feed');
});
test('the next press takes another clip, and a repost of the same fights is passed over',async()=>{
  const w=world({one:scan(RICH),repost:scan(RICH.map(t=>t-1.5)),two:scan([5,9,15,21,30,37,44,50])});
  await w.runner.auto();await w.runner.auto();
  assert.deepEqual(w.memory().reels.map(r=>r.clips[0]),['one','two']);
  assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why]),[['repost','fights']]);
  assert.notEqual(w.memory().reels[0].phrase,w.memory().reels[1].phrase);
  assert.equal(await w.runner.auto(),false);assert.equal(w.runner.get().problem?.kind,'empty');assert.ok(w.runner.get().reel,'the last good reel stays');
});
test('clips without fights, in an unknown format or damaged are skipped one by one',async()=>{
  const w=world({calm:scan([]),old:new ScanProblem('codec','hevc'),broken:new ScanProblem('damaged'),good:scan(RICH)});
  assert.equal(await w.runner.auto(),true);
  assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why]),[['calm','fights'],['old','codec'],['broken','file']]);
  assert.deepEqual(w.memory().reels[0].clips,['good']);
});
test('a soft or jerky recording is used only when nothing clear was found',async()=>{
  const whole=scan([],{width:720,height:1280,clutter:.07}),said={times:[{start:5,end:40}],top:.78,bottom:.86};
  assert.equal(crisp(whole),true);assert.equal(crisp({...whole,width:960,height:430,fps:25}),false);assert.equal(crisp({...whole,fps:25}),false);
  assert.equal(crisp({...whole,words:said}),false,'subtitles under most of the video');assert.equal(crisp({...whole,words:{...said,times:[{start:5,end:15}]}}),true);
  const w=world({soft:scan(RICH,{width:960,height:430,fps:25}),clear:scan([5,9,15,21,30,37,44,50])});
  await w.runner.auto();assert.deepEqual(w.memory().reels[0].clips,['clear']);
  await w.runner.auto();assert.deepEqual(w.memory().reels[1].clips,['soft']);
});
test('a name that cannot be cut away sends the search to the next clip, one that can is cut away',async()=>{
  const answers:Record<string,Names>={sticker:{cut:0,left:true},channel:{cut:.124,left:false}},asked:[string,number,number][]=[];
  const inspect:Deps['inspect']=async(f,pieces)=>{const name=f.name.replace('.mp4','');asked.push([name,pieces.length,pieces.reduce((n,p)=>n+p.end-p.start,0)]);return answers[name]??{cut:0,left:false};};
  const w=world({sticker:scan(RICH),channel:scan([5,9,15,21,30,37,44,50])},{inspect});
  await w.runner.auto();const reel=w.runner.get().reel!;
  assert.deepEqual(w.memory().reels[0].clips,['channel']);assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why]),[['sticker','name']]);
  assert.equal(reel.settings.cutTop,.124);assert.deepEqual(reel.names,answers.channel);
  // Exactly the pieces that are shown, and nothing twice.
  assert.deepEqual(asked.map(a=>a[0]),['sticker','channel']);assert.ok(asked.every(a=>Math.abs(a[2]-LENGTH)<.1)&&asked[1][1]===reel.edit.segments.length);
  // With nothing else left there is no reel that leads to somebody else, and the clip is not downloaded once more. Only the person takes it all the same, and the page says what stayed in it.
  asked.length=0;w.log.length=0;assert.equal(await w.runner.auto(),false);const {problem}=w.runner.get();
  assert.deepEqual([problem?.kind,problem?.rest,problem?.offer,asked,w.log],['empty',true,'again',[],[]]);assert.match(problem!.text,/чужая реклама.*из прошлых роликов/);
  assert.equal(await w.runner.auto(true),true);assert.deepEqual(w.memory().reels[1].clips,['sticker']);assert.equal(w.runner.get().reel!.names.left,true);
});
const NAMED:Deps['inspect']=async()=>({cut:0,left:true});
test('a soft recording with a foreign name is passed over as well, one without it is still better than nothing',async()=>{
  const soft={width:960,height:430,fps:25},w=world({named:scan(RICH,soft),plain:scan([5,9,15,21,30,37,44,50],soft)},{inspect:async f=>({cut:0,left:f.name.startsWith('named')})});
  assert.equal(await w.runner.auto(),true);assert.deepEqual(w.memory().reels.map(r=>r.clips),[['plain']]);assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why]),[['named','name'],['plain','poor']]);
});
test('neither two short recordings together nor another edit of an old one bring a foreign name in by themselves',async()=>{
  const short=world({a:scan([4,9,14],{duration:18,shots:[{start:0,end:18}]}),b:scan([3,8,12.5],{duration:16,shots:[{start:0,end:16}]})},{inspect:NAMED});
  for(const downloads of [2,0]){
    short.log.length=0;assert.equal(await short.runner.auto(),false);const {problem}=short.runner.get();
    assert.deepEqual([problem?.kind,problem?.rest,problem?.offer,short.log.filter(l=>l.startsWith('download')).length,short.log.includes('render')],['empty',true,undefined,downloads,false]);assert.match(problem!.text,/чужая реклама.*свой файл/);
  }
  assert.equal(await short.runner.auto(true),true,'the button under these words brings them together');assert.deepEqual(short.memory().reels[0].clips.sort(),['a','b']);
  let dirty=false;const w=world({one:scan(RICH)},{inspect:async()=>({cut:0,left:dirty})});
  assert.equal(await w.runner.auto(),true);dirty=true;
  assert.equal(await w.runner.again(),false);assert.equal(w.runner.get().problem?.kind,'same');assert.match(w.runner.get().problem!.text,/чужая реклама/);assert.deepEqual([w.memory().reels.length,w.memory().unsuitable],[1,[]],'other pieces of it may be clean');
  dirty=false;assert.equal(await w.runner.again(),true);
});
test('after a try with earlier clips that gave nothing the new ones with a foreign name may still be taken',async()=>{
  let dirty=false;const w=world({one:scan(RICH),sticker:scan([5,9,15,21,30,37,44,50])},{inspect:async f=>({cut:0,left:dirty||f.name.startsWith('sticker')})});
  assert.equal(await w.runner.auto(),true);assert.equal(await w.runner.auto(),false);assert.equal(w.runner.get().problem?.offer,'again');dirty=true;
  assert.equal(await w.runner.again(),false);assert.deepEqual([w.runner.get().problem?.kind,w.runner.get().problem?.rest],['same',true]);
  assert.equal(await w.runner.auto(true),true);assert.deepEqual(w.memory().reels[1].clips,['sticker']);
});
test('what the person chose is made with a foreign name in it too, and so is another edit of it',async()=>{
  const w=world({mine:scan(RICH.concat(52,57))},{inspect:NAMED});
  assert.equal(await w.runner.edit([{file:file('mine')}]),true);assert.equal(await w.runner.edit([{clip:clip('mine')}]),true);assert.equal(await w.runner.remake(),true,w.runner.get().problem?.text);
  assert.equal(w.runner.get().reel!.names.left,true);assert.deepEqual(w.memory().unsuitable,[]);
});
test('with more new clips than one press looks at the next ones come before earlier reels are offered',async()=>{
  const many=Object.fromEntries(Array.from({length:MAX_ORIGINALS+3},(_,i)=>['clip'+i,scan(Array.from({length:8},(_,k)=>4+k*(5.2+i*.13)))])),w=world({old:scan(RICH.map(t=>t+.7)),...many},{inspect:async f=>({cut:0,left:f.name!=='old.mp4'&&f.name!==`clip${MAX_ORIGINALS+2}.mp4`})});
  assert.equal(await w.runner.auto(),true);assert.deepEqual(w.memory().reels[0].clips,['old']);
  assert.equal(await w.runner.auto(),false);assert.deepEqual([w.runner.get().problem?.offer,w.runner.get().problem?.rest],[undefined,true]);assert.match(w.runner.get().problem!.text,/Нажми ещё раз, и я проверю следующие/);
  assert.equal(await w.runner.auto(),true);assert.deepEqual(w.memory().reels[1].clips,['clip'+(MAX_ORIGINALS+2)]);
});
test('of several edits the one without a deep name is taken, and other footage without the check still works',async()=>{
  const deep=(pieces:readonly {start:number;end:number}[])=>pieces.some(p=>p.start<10.1&&p.end>10.1);let looks=0;
  const w=world({one:scan(RICH.concat(52))},{inspect:async(_f,pieces)=>{looks++;return {cut:deep(pieces)?.19:.1,left:false};}});
  await w.runner.edit([{file:file('one')}]);const reel=w.runner.get().reel!;
  assert.ok(looks>1&&looks<=3);
  if(reel.names.cut===.1)assert.ok(!deep(reel.edit.segments.map(s=>({start:s.start,end:s.start+s.duration}))));else assert.equal(looks,3);
  const plain=world({one:scan(RICH)});await plain.runner.edit([{file:file('one')}]);assert.deepEqual(plain.runner.get().reel!.names,{cut:0,left:false});assert.equal(plain.runner.get().reel!.settings.cutTop,undefined);assert.equal(plain.runner.get().reel!.settings.cutBottom,STATUS_LINE);
});
test('black bars of a recording go together with the line of the game, and the editor gets the same picture',async()=>{
  const asked:ExportRequest[]=[],bars={top:.098,bottom:.098},w=world({one:scan(RICH)},{inspect:async()=>({cut:0,left:false,bars}),render:async(request:ExportRequest)=>{asked.push(request);return {blob:new Blob(['mp4']),fileName:'x.mp4',width:1080,height:1920,duration:request.segments.reduce((n,s)=>n+s.duration,0)} as ExportResult;}});
  await w.runner.auto();const {settings,names}=w.runner.get().reel!;
  assert.deepEqual(names,{cut:0,left:false,bars});assert.deepEqual([settings.cutTop,settings.cutBottom],[.098,.146]);
  const {settings:exported}=asked[0];assert.deepEqual([exported.cutTop,exported.cutBottom],[.098,.146]);
  const opened=parseProject(w.runner.project()!.json).settings;assert.deepEqual([opened.cutTop,opened.cutBottom],[.098,.146]);
});
test('stopping during the close look leaves nothing behind',async()=>{
  const w=world({good:scan(RICH)},{inspect:(_f,_p,signal)=>never(signal)}),work=w.runner.auto();
  while(!w.log.includes('scan good.mp4'))await new Promise(r=>setTimeout(r));
  await new Promise(r=>setTimeout(r,5));w.runner.cancel();
  assert.equal(await work,false);assert.equal(w.runner.get().job,null);assert.match(w.runner.get().notice,/Остановлено/);assert.ok(!w.log.includes('render'));assert.equal(w.memory().reels.length,0);
});
test('a recording full of somebody else\'s words comes last and is not downloaded again before the others',async()=>{
  const w=world({covered:scan(RICH,{clutter:.38}),clear:scan([5,9,15,21,30,37,44,50]),next:scan([3,8,17,24,31,39,45,52])});
  await w.runner.auto();assert.deepEqual(w.memory().reels[0].clips,['clear']);
  assert.deepEqual(w.memory().unsuitable.map(u=>[u.id,u.why]),[['covered','poor']]);
  w.log.length=0;await w.runner.auto();
  assert.deepEqual(w.memory().reels[1].clips,['next']);assert.equal(w.log[0],'download next');
  await w.runner.auto();assert.deepEqual(w.memory().reels[2].clips,['covered'],'better than nothing');
  const chosen=world({covered:scan(RICH,{clutter:.38})});
  assert.equal(await chosen.runner.edit([{clip:clip('covered')}]),true,'a choice of the person is never judged');
});
test('poor recordings do not end the search before a strong clear one',async()=>{
  const mixed=(['elimination','knock','elimination','knock','elimination','knock','knock'] as const).map((kind,i)=>event(4+i*6,kind));
  const soft={width:960,height:430,fps:25},w=world({covered:scan(RICH,{clutter:.38}),soft:scan(RICH.map(t=>t+3),soft),fair:scan([],{events:mixed}),best:scan([5,9,15,21,30,37,44,50])});
  await w.runner.auto();assert.deepEqual(w.memory().reels[0].clips,['best']);
  const poor=world(Object.fromEntries(Array.from({length:8},(_,i)=>['soft'+i,scan(RICH.map(t=>t+i*.9),soft)])));
  await poor.runner.auto();assert.equal(poor.log.filter(l=>l.startsWith('scan')).length,5,'five of them are enough to choose from');
});
test('the next clip is on its way while one is examined, and stops as soon as the first is enough',async()=>{
  const starts:string[]=[],stopped:string[]=[];let examined=0;
  const w=world({first:scan(RICH),second:scan(RICH.map(t=>t+3)),third:scan(RICH.map(t=>t+5))},{
    download:async(c,signal)=>{starts.push(c.id);if(c.id==='first')return file('first');try{return await never(signal);}finally{stopped.push(c.id);}},
    scan:async()=>{examined++;assert.deepEqual(starts,['first','second']);return scan(RICH);},
  });
  assert.equal(await w.runner.auto(),true);
  assert.deepEqual([w.memory().reels[0].clips,starts,stopped,examined],[['first'],['first','second'],['second'],1]);
  assert.deepEqual(w.memory().unsuitable,[],'a download stopped by the search says nothing about the clip');
});
test('with a clear clip in hand the search does not wait forever for a better one',async()=>{
  const kinds=(['elimination','knock','elimination','knock','elimination','knock','knock'] as const).map((kind,i)=>event(4+i*6,kind));
  let late=0;const start=1_798_000_000_000,w=world({fair:scan([],{events:kinds}),slow:scan(RICH)},{
    now:()=>start+late,download:async(c,signal)=>c.id==='fair'?file('fair'):never(signal),scan:async()=>{late=59_990;return scan([],{events:kinds});},
  });
  assert.equal(await w.runner.auto(),true);assert.deepEqual(w.memory().reels[0].clips,['fair']);
});
test('no feed, no downloads and no fights are three different answers',async()=>{
  const offline=world({},{library:async()=>{throw new TypeError('network');}});
  assert.equal(await offline.runner.auto(),false);assert.equal(offline.runner.get().problem?.kind,'offline');
  const names=Object.fromEntries(Array.from({length:7},(_,i)=>['clip'+i,scan(RICH)]));
  const refused=world(names,{download:async()=>{throw new Error('403');}});
  assert.equal(await refused.runner.auto(),false);assert.equal(refused.runner.get().problem?.kind,'download');
  assert.deepEqual(refused.memory().unsuitable.map(u=>u.why),['busy','busy','busy','busy'],'four failures in a row are enough');
  const calm=world(Object.fromEntries(Array.from({length:20},(_,i)=>['calm'+i,scan([])])));
  assert.equal(await calm.runner.auto(),false);assert.equal(calm.runner.get().problem?.kind,'fights');
  assert.equal(calm.log.filter(l=>l.startsWith('download')).length,MAX_ORIGINALS);
  const none=world({});await none.runner.auto();assert.equal(none.runner.get().problem?.kind,'empty');
});
test('two short recordings together may carry the voice',async()=>{
  const w=world({a:scan([4,9,14],{duration:18,shots:[{start:0,end:18}]}),b:scan([3,8,12.5],{duration:16,shots:[{start:0,end:16}]})});
  assert.equal(await w.runner.auto(),true);
  assert.deepEqual(w.memory().reels[0].clips.sort(),['a','b']);
});
test('two short recordings become one reel only when both are clear and nobody else is advertised in it',async()=>{
  const short=(times:number[],extra:Partial<Scan>={})=>scan(times,{duration:18,shots:[{start:0,end:18}],...extra}),soft={width:1028,height:576};
  const poor=world({a:short([4,9,14]),b:short([3,8,12.5],soft)});
  assert.equal(await poor.runner.auto(),false);assert.equal(poor.runner.get().problem!.kind,'fights');assert.ok(!poor.log.includes('render'));
  const third=world({a:short([4,9,14]),b:short([3,8,12.5],soft),c:short([3.5,8.5,13.5])});
  assert.equal(await third.runner.auto(),true);assert.deepEqual(third.memory().reels[0].clips.sort(),['a','c']);
  const named=world({a:short([4,9,14]),b:short([3,8,12.5]),c:short([3.5,8.5,13.5])},{inspect:async f=>({cut:0,left:f.name==='b.mp4'})});
  assert.equal(await named.runner.auto(),true);assert.deepEqual(named.memory().reels[0].clips.sort(),['a','c']);
  const alone=world({a:short([4,9,14]),b:short([3,8,12.5])},{inspect:async f=>({cut:0,left:f.name==='b.mp4'})});
  assert.equal(await alone.runner.auto(),false);
});

test('a chosen clip is never replaced by another one',async()=>{
  const w=world({mine:scan([]),other:scan(RICH)});
  assert.equal(await w.runner.edit([{clip:clip('mine')}]),false);
  assert.equal(w.runner.get().problem?.kind,'fights');assert.deepEqual(w.log,['fetch mine','scan mine.mp4']);assert.deepEqual(w.used,[]);
  assert.equal(await w.runner.edit([{clip:clip('other')}]),true);assert.deepEqual(w.used,['other']);
});
test('a chosen file works without the network and may be edited again',async()=>{
  const w=world({mine:scan(RICH)},{library:async()=>{throw new TypeError('network');},fetch:async()=>{throw new TypeError('network');}});
  for(let i=0;i<2;i++)assert.equal(await w.runner.edit([{file:file('mine')}]),true);
  assert.equal(w.memory().reels.length,2);assert.equal(w.log.filter(l=>l.startsWith('scan')).length,1,'the analysis is not repeated');
});
test('few kills in a chosen recording give a labelled draft',async()=>{
  const slow=world({mine:scan([8,24,40])});
  assert.equal(await slow.runner.edit([{file:file('mine')}]),true);
  assert.equal(slow.runner.get().reel?.draft,true);assert.equal(slow.runner.get().reel?.edit.guesses,0);assert.equal(slow.memory().reels[0].draft,true);
});
test('noise alone is refused, and a guess is made only when the person asks for it',async()=>{
  const noise=world({mine:scan([],{events:[6,14,22,30,38,46].map(t=>event(t,'action',.4))}),quiet:scan([])});
  assert.equal(await noise.runner.edit([{file:file('mine')}]),false);
  assert.deepEqual([noise.runner.get().problem?.kind,noise.runner.get().problem?.offer],['fights','sound']);assert.match(noise.runner.get().problem!.text,/не нашлось киллов.*черновик по звуку/s);assert.deepEqual(noise.memory().reels,[]);
  assert.equal(await noise.runner.draft(),true);
  const reel=noise.runner.get().reel!;assert.equal(reel.draft,true);assert.ok(reel.edit.guesses>0);assert.doesNotMatch(reel.title,/\d/,'no kills are claimed');assert.equal(noise.memory().reels[0].draft,true);
  assert.equal(noise.log.filter(l=>l.startsWith('scan')).length,1,'the recording is not looked through again');
  // Two kills in half a minute of noise: most of the video would be a guess.
  const mixed=world({mine:scan([],{events:[event(6),...[14,22,30,38,46].map(t=>event(t,'action',.4))]})});
  assert.equal(await mixed.runner.edit([{file:file('mine')}]),false);assert.equal(mixed.runner.get().problem?.offer,'sound');assert.match(mixed.runner.get().problem!.text,/Киллов здесь мало: 1 момент/);
  assert.equal(await noise.runner.edit([{file:file('quiet')}]),false);assert.equal(noise.runner.get().problem?.offer,undefined);assert.equal(await noise.runner.draft(),false,'nothing to build from');
});
const LOST='Не загрузилась часть сайта. Обнови страницу.',lost=async()=>{throw new ScanProblem('browser',undefined,LOST);};
test('without the look for foreign names no reel is built, and nothing is held against the clip',async()=>{
  const w=world({good:scan(RICH)},{inspect:lost}),told=()=>{const {problem,reel}=w.runner.get();assert.equal(reel,null);return [problem?.kind,problem?.text];};
  assert.equal(await w.runner.auto(),false);assert.deepEqual(told(),['codec',LOST]);assert.deepEqual(w.memory().unsuitable,[]);
  assert.equal(await w.runner.edit([{file:file('good')}]),false);assert.deepEqual(told(),['codec',LOST]);
  assert.ok(!w.log.includes('render'),w.log.join());
});
test('a clear clip in hand becomes a reel, though a part of the site did not load for the next one',async()=>{
  // Three kills and knocks are enough for an edit, but not strong enough to stop the search.
  const weak=scan([],{events:[event(5,'knock'),event(9),event(15,'knock'),event(21),event(30,'knock'),event(37),event(44,'knock')]}),fail=(name:string)=>name.startsWith('second')?lost():undefined;
  for(const change of [{inspect:async f=>await fail(f.name)??{cut:0,left:false}},{scan:async f=>await fail(f.name)??weak}] as Partial<Deps>[]){
    const w=world({first:weak,second:scan(RICH)},change);
    assert.equal(await w.runner.auto(),true,JSON.stringify(w.runner.get().problem));assert.deepEqual(w.memory().reels.map(r=>r.clips),[['first']]);assert.ok(w.log.includes('download second'),w.log.join());assert.deepEqual(w.memory().unsuitable,[]);
  }
});
test('with nothing new in the feed the used clips give another edit, but only on request',async()=>{
  const w=world({one:scan(RICH),two:scan([5,9,15,21,30,37,44,50])});
  await w.runner.auto();await w.runner.auto();const before=w.memory().reels.map(r=>r.signature);
  assert.equal(await w.runner.auto(),false);assert.deepEqual([w.runner.get().problem?.kind,w.runner.get().problem?.offer],['empty','again']);
  assert.equal(await w.runner.again(),true);assert.equal(await w.runner.again(),true);
  const reels=w.memory().reels;
  assert.deepEqual(reels.map(r=>r.clips[0]).slice(2).sort(),['one','two'],'the least used one goes first');
  assert.equal(new Set(reels.map(r=>r.signature)).size,4);assert.ok(!before.includes(reels[2].signature));
  for(const id of ['one','two']){const [first,next]=reels.filter(r=>r.clips[0]===id);assert.notEqual(first.opening,next.opening);}
  for(let i=0;i<30&&await w.runner.again();i++);
  assert.equal(w.runner.get().problem?.kind,'same');
  // Without earlier reels there is nothing to offer.
  const none=world({});await none.runner.auto();assert.equal(none.runner.get().problem?.offer,undefined);
});
test('used clips that are too short for the narration in turn are told with a shorter one',async()=>{
  const voice=(id:string,duration:number)=>({soundId:'sound-'+id.repeat(64),name:id,duration,level:-18,words:[{start:.1,end:.5,text:'сегодня'}]}),brief=voice('b',8),long=voice('c',30.2);
  let kit=withVoice(EMPTY_KIT,brief),length=0;
  const w=world({one:scan([4,12,20,28,36,44])},{kit:()=>kit,open:(k,turns)=>openKit(k,async()=>new File(['voice'],'voice.mp3'),turns),verify:async()=>({duration:length,width:1080,height:1920}),render:async(request:ExportRequest)=>{length=request.segments.reduce((n,s)=>n+s.duration,0);return {blob:new Blob(['mp4']),fileName:'x.mp4',width:1080,height:1920,duration:length} as ExportResult;}});
  assert.equal(await w.runner.auto(),true,JSON.stringify(w.runner.get().problem));
  // The new one has never spoken, so it is its turn. Six kills do not last for it.
  kit=withVoice(kit,long);w.log.length=0;
  assert.equal(await w.runner.again(),true,JSON.stringify(w.runner.get().problem));
  assert.deepEqual(w.memory().reels.map(r=>r.voice),[brief.soundId,brief.soundId]);assert.notEqual(w.memory().reels[1].opening,w.memory().reels[0].opening);
  assert.deepEqual(w.log.filter(l=>/^(download|scan)/.test(l)),['download one'],'the recording comes down once');
});
const spread=(n:number)=>Object.fromEntries(Array.from({length:n},(_,i)=>['3x'+String.fromCharCode(97+i).repeat(13),scan(Array.from({length:8},(_,k)=>Math.round((4+k*(5.3+i*.17)+((k*7+i*3)%5)*.37)*100)/100))]));
test('used clips whose files are gone do not stand in the way of the others',async()=>{
  const scans=spread(7),ids=Object.keys(scans),gone=new Set(ids.slice(0,4)),asked:string[]=[],w=world(scans,{download:async c=>{asked.push(c.id);if(gone.has(c.id))throw new Error('Файла больше нет.');return file(c.id);}});
  w.runner.markUsed(ids.map(i=>'https://www.kuaishou.com/short-video/'+i).join(' '));
  assert.equal(await w.runner.again(),false);assert.equal(w.runner.get().problem?.kind,'download');assert.deepEqual(asked,ids.slice(0,4));
  assert.equal(await w.runner.again(),true,'the next press goes on behind them');assert.deepEqual(asked.slice(4),[ids[4]]);
  // Without a connection nothing is held against the clips.
  const offline=world(scans,{download:async()=>{throw new TypeError('network');}});offline.runner.markUsed(ids.map(i=>'https://www.kuaishou.com/short-video/'+i).join(' '));
  assert.equal(await offline.runner.again(),false);assert.deepEqual(offline.memory().unsuitable,[]);
});
test('a part of the site that did not load ends the search among used clips at the first of them',async()=>{
  const scans=spread(7),marks=Object.keys(scans).map(i=>'https://www.kuaishou.com/short-video/'+i).join(' ');
  for(const change of [{scan:lost},{inspect:lost}] as Partial<Deps>[]){
    const w=world(scans,change);w.runner.markUsed(marks);
    assert.equal(await w.runner.again(),false);assert.deepEqual([w.runner.get().problem?.kind,w.runner.get().problem?.text],['codec',LOST]);
    assert.equal(w.log.filter(l=>l.startsWith('download')).length,1,w.log.join());assert.deepEqual(w.memory().unsuitable,[]);
  }
});
test('of the used clips of one author every one gets its turn, not only the best three',async()=>{
  const scans=spread(6),ids=Object.keys(scans),w=world(scans,{library:async()=>ids.map((id,i)=>clip(id,{author:'один',clarity:1-i*.02}))});
  w.runner.markUsed(ids.map(i=>'https://www.kuaishou.com/short-video/'+i).join(' '));
  for(const _ of ids)assert.equal(await w.runner.again(),true);
  assert.deepEqual(w.memory().reels.map(r=>r.clips[0]).sort(),ids);
});
test('a remake uses other moments of the same recording and ends with an honest answer',async()=>{
  const w=world({mine:scan(RICH)});await w.runner.edit([{file:file('mine')}]);
  const signatures=[w.runner.get().reel!.edit.signature];
  for(let i=0;i<30&&await w.runner.remake();i++)signatures.push(w.runner.get().reel!.edit.signature);
  assert.ok(signatures.length>=2);assert.equal(new Set(signatures).size,signatures.length);
  assert.equal(w.runner.get().problem?.kind,'same');assert.ok(w.runner.get().reel);
});

test('a second press during the work does nothing, and stopping frees the button',async()=>{
  const w=world({good:scan(RICH)},{scan:(_f,_id,signal)=>never(signal)});
  const first=w.runner.auto();await new Promise(r=>setTimeout(r,5));
  assert.equal(w.runner.get().job?.stage,'scan');assert.equal(await w.runner.auto(),false);assert.equal(await w.runner.edit([{file:file('good')}]),false);
  w.runner.cancel();assert.equal(await first,false);
  assert.equal(w.runner.get().job,null);assert.match(w.runner.get().notice,/Остановлено/);assert.equal(w.runner.get().problem,null);assert.deepEqual(w.memory().reels,[]);
});
test('stopping the rendering keeps the earlier reel and adds nothing to the history',async()=>{
  let hang=false;
  const slow=world({good:scan(RICH),next:scan([5,9,15,21,30,37,44,50])},{render:async request=>{
    if(hang)return never(request.signal);
    return {blob:new Blob(['mp4']),width:1080,height:1920,duration:LENGTH} as unknown as ExportResult;
  }});
  await slow.runner.auto();const kept=slow.runner.get().reel!;hang=true;
  const second=slow.runner.auto();await new Promise(r=>setTimeout(r,10));assert.equal(slow.runner.get().job?.stage,'render');
  slow.runner.cancel();assert.equal(await second,false);
  assert.ok(slow.log.includes('stop render'));assert.equal(slow.runner.get().reel?.id,kept.id);assert.ok(!slow.revoked.includes(kept.url));
  assert.equal(slow.memory().reels.length,1);assert.deepEqual(slow.memory().unsuitable,[],'an unused clip may come again');
});
test('a failed or wrong export is not a success',async()=>{
  for(const change of [{render:async()=>{throw new Error('out of memory');}},{verify:async()=>({duration:12,width:1080,height:1920})},{verify:async()=>{throw new Error('Файл не читается.');}}] as Partial<Deps>[]){
    const w=world({good:scan(RICH)},change);
    assert.equal(await w.runner.auto(),false);
    assert.equal(w.runner.get().problem?.kind,'render');assert.match(w.runner.get().problem!.text,/[а-яё]/i);assert.equal(w.runner.get().reel,null);assert.deepEqual(w.memory().reels,[]);assert.deepEqual(w.used,[]);
  }
});
test('a finished reel that does not open is no fault of the recording, so nobody is sent to save it in another format',async()=>{
  let closed=true;const w=world({good:scan(RICH)},{verify:async()=>{if(closed)throw new Error('Браузер не смог открыть этот файл. Пересохрани его в MP4 с H.264.');return {duration:LENGTH,width:1080,height:1920};}});
  const said=()=>{const text=w.runner.get().problem!.text;assert.match(text,/Готовое видео/);assert.doesNotMatch(text,/H\.264/);};
  assert.equal(await w.runner.auto(),false);said();
  closed=false;await w.runner.edit([{file:file('good')}]);closed=true;
  assert.equal(await w.runner.resound({volumes:{music:.5}}),false);said();
});
test('a full archive does not lose the finished video, and it can be saved later',async()=>{
  let full=true;const w=world({good:scan(RICH)},{archive:async()=>{if(full)throw new Error('Нет места.');return {id:'video-late'};}});
  assert.equal(await w.runner.auto(),true);
  assert.equal(w.runner.get().reel?.saved,false);assert.equal(w.runner.get().reel?.saveProblem,'Нет места.');
  full=false;await w.runner.keep();assert.equal(w.runner.get().reel?.saved,true);assert.equal(w.memory().reels[0].video,'video-late');
  await w.runner.keep();assert.equal(w.memory().reels.length,1);
});
test('the only copy of a reel does not give way to the next one until the person has it or lets it go',async()=>{
  let full=true;const saves:string[]=[],w=world({good:scan(RICH),next:scan([5,9,15,21,30,37,44,50]),last:scan([3,8,17,24,31,39,45,52])},{archive:async(_b,name)=>{if(full)throw new Error('Архив заполнен.');saves.push(name);return {id:'video-'+saves.length};}});
  assert.equal(await w.runner.auto(),true);const kept=w.runner.get().reel!;w.log.length=0;
  const presses:Record<string,()=>Promise<unknown>>={auto:()=>w.runner.auto(),series:()=>w.runner.series(3),again:()=>w.runner.again(),remake:()=>w.runner.remake(),edit:()=>w.runner.edit([{file:file('next')}])};
  for(const [name,press] of Object.entries(presses)){
    assert.ok(!await press(),name);const {problem,reel,job}=w.runner.get();
    assert.deepEqual([problem?.kind,problem?.offer,reel?.url,job],['unsaved','drop',kept.url,null],name);assert.match(problem!.text,/не сохранился.*Архив заполнен.*Скачай/);assert.doesNotMatch(problem!.text,/Три раза/);
  }
  assert.deepEqual([w.revoked,w.log,w.memory().reels.length],[[],[],1],'nothing was begun and nothing thrown away');
  // Another sound is still the same reel.
  assert.equal(await w.runner.resound({volumes:{music:.5}}),true);assert.equal(w.runner.get().reel!.saved,false);
  // As soon as there is room, the press saves it by itself and goes on.
  full=false;assert.equal(await w.runner.auto(),true);
  assert.deepEqual(saves,[kept.name,w.runner.get().reel!.name]);assert.deepEqual(w.memory().reels.map(r=>r.video),['video-1','video-2']);
  // Downloaded or not needed: no question any more. Another sound of it was not downloaded yet.
  full=true;assert.equal(await w.runner.auto(),true);assert.equal(w.runner.get().reel!.saved,false);assert.equal(await w.runner.remake(),false);
  w.runner.release();assert.equal(w.runner.get().problem,null);
  assert.equal(await w.runner.resound({volumes:{music:.4}}),true);assert.equal(await w.runner.remake(),false);assert.equal(w.runner.get().problem?.kind,'unsaved');
  w.runner.release();assert.equal(await w.runner.remake(),true);
});
test('an unsaved reel goes into the folder that was chosen since',async()=>{
  let chosen=false;const placed:[string,string][]=[],w=world({good:scan(RICH),next:scan([5,9,15,21,30,37,44,50])},{archive:async()=>{throw new Error('Архив заполнен.');},deliver:async(_b,name,text)=>{if(!chosen)return null;placed.push([name,text]);return {path:'Готовое'};}});
  await w.runner.auto();const kept=w.runner.get().reel!;assert.equal(kept.folder,undefined);
  chosen=true;await w.runner.keep();
  assert.equal(w.runner.get().reel!.folder,'Готовое');assert.equal(w.memory().reels[0].folder,'Готовое');assert.equal(placed[0][0],kept.name);assert.match(placed[0][1],new RegExp('^Название:\\n'+kept.title.replace(/[^а-яё ]/gi,'.')));
  await w.runner.keep();assert.equal(placed.length,1,'it lies there already');
  assert.equal(await w.runner.auto(),true,'in the folder it is safe');assert.equal(placed.length,2);
});
test('two open tabs keep one history: no reel is lost and no clip comes twice',async()=>{
  let clock=1_798_000_000_000;const now=()=>clock+=10,scans={one:scan(RICH),two:scan([5,9,15,21,30,37,44,50]),three:scan([3,8,17,24,31,39,45,52])};
  const a=world(scans,{now}),b=world(scans,{now,readMemory:()=>readMemory(a.disk),writeMemory:(m:Memory)=>writeMemory(m,a.disk)});
  await a.runner.auto();const {id}=a.runner.get().reel!;
  await b.runner.auto();assert.deepEqual(a.memory().reels.map(r=>r.clips[0]),['one','two'],'the second tab knows what the first one took');
  a.runner.rate(id,'effects');assert.equal(a.memory().reels.length,2);assert.equal(a.runner.get().memory.reels.length,2);
  b.runner.markUsed('https://www.kuaishou.com/short-video/3x'+'a'.repeat(13));assert.deepEqual(a.memory().reels[0].complaints,['effects'],'a stale copy does not take the complaint back');
  await a.runner.auto();assert.deepEqual([a.memory().reels.map(r=>r.clips[0]),a.memory().used.length],[['one','two','three'],1]);
});
test('a history that the browser does not write is still good for this visit, and the page says so',async()=>{
  let refuse=true;const w=world({one:scan(RICH),two:scan([5,9,15,21,30,37,44,50]),three:scan([3,8,17,24,31,39,45,52])},{writeMemory:m=>!refuse&&writeMemory(m,w.disk)});
  assert.equal(await w.runner.auto(),true);assert.match(w.runner.get().notice,/не записал историю роликов/);assert.equal(w.memory().reels.length,0);
  assert.equal(await w.runner.auto(),true);assert.deepEqual(w.runner.get().memory.reels.map(r=>r.clips[0]),['one','two'],'the clip is not taken again');
  w.runner.dismiss();w.runner.rate(w.runner.get().reel!.id,'gaps');assert.match(w.runner.get().notice,/не записал/);assert.deepEqual(w.runner.get().memory.reels.map(r=>r.complaints),[[],['gaps']]);
  // With storage again everything of this visit is written.
  refuse=false;assert.equal(await w.runner.auto(),true);assert.equal(w.runner.get().notice,'');assert.deepEqual(w.memory().reels.map(r=>[r.clips[0],r.complaints.length]),[['one',0],['two',1],['three',0]]);
  refuse=true;const more=world({one:scan(RICH),two:scan([5,9,15,21,30,37,44,50])},{writeMemory:()=>false});await more.runner.series(2);assert.match(more.runner.get().notice,/не записал историю/,'after a series too');
});
test('two quick clicks save the finished video once',async()=>{
  let full=true,copies=0;const w=world({good:scan(RICH)},{archive:async()=>{if(full)throw new Error('Нет места.');await new Promise(resolve=>setImmediate(resolve));return {id:'video-'+ ++copies};}});
  await w.runner.auto();full=false;await Promise.all([w.runner.keep(),w.runner.keep()]);
  assert.equal(copies,1);assert.equal(w.runner.get().reel?.saved,true);assert.equal(w.memory().reels[0].video,'video-1');
});
test('ratings change the next edit at once and can be forgotten',async()=>{
  const w=world({good:scan(RICH)});await w.runner.auto();const {id}=w.runner.get().reel!;
  w.runner.rate(id,'effects');assert.deepEqual(w.memory().reels[0].complaints,['effects']);
  await w.runner.edit([{file:file('good')}]);assert.ok(w.runner.get().reel!.edit.segments.every(s=>!s.punch));
  w.runner.resetRatings();await w.runner.edit([{file:file('good')}]);assert.ok(w.runner.get().reel!.edit.segments.some(s=>s.punch));
});
test('the counter ends with the number of the title, and every video asks another question',async()=>{
  const sent:ExportRequest[]=[],render=async(request:ExportRequest)=>{sent.push(request);return {blob:new Blob(['mp4']),width:1080,height:1920,duration:LENGTH} as unknown as ExportResult;};
  const w=world({one:scan(RICH),two:scan([5,9,15,21,30,37,44,50])},{render});
  await w.runner.auto();const first=w.runner.get().reel!;await w.runner.auto();const second=w.runner.get().reel!;
  for(const [i,reel] of [first,second].entries()){
    const {settings,segments}=sent[i],times=killTimes(segments);
    assert.ok(settings.killCounter);assert.equal(times.length,reel.edit.eliminations);assert.equal(settings.introTitle?.look,'heavy');assert.equal(settings.captions?.pairs,true);
    const said=/\d+/.exec(reel.title.replace(/за \d+ секунд[уы]?/i,''));if(said)assert.equal(Number(said[0]),times.length);
    // Every mark is the moment the game shows the kill.
    assert.deepEqual(segments.flatMap(s=>s.kills??[]),reel.edit.scenes.flatMap(s=>s.events).map(e=>e.result));
    assert.equal(settings.outro?.heading,reel.invite);assert.ok(settings.outro!.seconds>=2&&settings.outro!.seconds<=3.1);
  }
  assert.notEqual(first.invite,second.invite);assert.deepEqual(w.memory().reels.map(r=>r.invite),[first.invite,second.invite]);
  const saved=parseProject(w.runner.project()!.json);assert.deepEqual(saved.segments,sent[1].segments);assert.deepEqual(saved.settings.outro,sent[1].settings.outro);
});
test('browsers that know nothing of each other give their reels other titles and other questions',async()=>{
  const nothing=readMemory({getItem:()=>null,setItem:()=>{}}),made=async(times:number[],turn?:number)=>{const w=world({one:scan(times)},turn===undefined?{}:{readMemory:()=>({...nothing,turn})});await w.runner.auto();const {title,invite}=w.runner.get().reel!;return {title,invite};};
  const told=[];for(const turn of [20,23,26,29,32,35])told.push(await made(RICH,turn));
  assert.equal(new Set(told.map(r=>r.title)).size,6);assert.equal(new Set(told.map(r=>r.invite)).size,6);
  // Nobody has told them their number: then the edit itself decides.
  const alone=[];for(const times of [RICH,[5,9,15,21,30,37,44,50],[3,8,13,19,26,33,41,48],[6,12,17,24,31,36,43,52]])alone.push((await made(times)).title.replace(/\d+/g,'N'));
  assert.ok(new Set(alone).size>=3,alone.join(' | '));
});
test('a second browser makes another reel of the same recording, only of kills the first has left, or none',async()=>{
  const nothing=readMemory({getItem:()=>null,setItem:()=>{}}),many=Array.from({length:44},(_,i)=>4+i*5.3+(i*7%5)*.31),at=(w:ReturnType<typeof world>)=>w.runner.get().reel!.edit.scenes.flatMap(s=>s.events.map(e=>e.result));
  const browser=(times:number[],elsewhere:Record<string,number>,length=18.2)=>world({one:scan(times,{duration:245,shots:[{start:0,end:245}]})},{readMemory:()=>({...nothing,elsewhere}),
    kit:()=>withVoice({...EMPTY_KIT},{soundId,name:'voice',duration:length,level:-18,words:[{start:.1,end:.5,text:'сегодня'}]}),verify:async()=>({duration:length+.4,width:1080,height:1920}),render:async(request:ExportRequest)=>({blob:new Blob(['mp4']),width:1080,height:1920,duration:request.segments.reduce((n,s)=>n+s.duration,0)}) as unknown as ExportResult});
  // The narrations of the three have different lengths, and none knows how long the others were.
  const reels:number[][]=[];for(const [i,length] of [18.2,15.6,20.4].entries()){const w=browser(many,i?{one:i}:{},length);assert.equal(await w.runner.auto(),true,w.runner.get().problem?.text);reels.push(at(w));}
  for(const [i,mine] of reels.entries()){assert.ok(mine.length>=3);for(const before of reels.slice(0,i)){assert.ok(!mine.some(t=>before.includes(t)),`reel ${i+1} repeats ${mine.filter(t=>before.includes(t))}`);assert.notEqual(mine[0],before[0]);}}
  // Nine kills are one reel: what is left of them makes no second one.
  const few=browser([4,10,16,22,28,34,40,46,52],{one:1});assert.equal(await few.runner.auto(),false);assert.equal(few.runner.get().problem?.kind,'fights');assert.ok(!few.log.includes('render'));
  assert.equal(await browser([4,10,16,22,28,34,40,46,52],{other:1}).runner.auto(),true,'another recording is not touched');
});
test('a second reel repeats no kill, whatever length the first had, whichever edit it was and whatever the feed counted beforehand',async()=>{
  let seed=7;const random=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648,nothing=readMemory({getItem:()=>null,setItem:()=>{}});let made=0,none=0;
  for(let n=0;n<10;n++){
    let at=3;const many=12+n%5*4,times=Array.from({length:many},()=>Math.round((at+=3.2+random()*4.4)*100)/100),end=at+6,extra={duration:end,shots:[{start:0,end}]};
    const own=scan([],{...extra,events:times.map(t=>({...event(t,random()<.75?'elimination':'knock'),visible:random()}))});
    // The feed dates the same kills a little differently and knows some that the page does not see.
    const counted={...own,score:9,events:[...own.events.map(e=>({...e,result:Math.round((e.result+random()*.16-.08)*100)/100,visible:random()})),event(times[2]+1.7)].sort((a,b)=>a.result-b.result)};
    // Somebody's name stands in the picture at some moments, so the site takes another edit than the best one.
    const names=n%2?Array.from({length:3},()=>random()*end):[],inspect:Deps['inspect']=async(_f,pieces)=>({cut:pieces.some(p=>names.some(t=>t>p.start&&t<p.end))?.19:0,left:false});
    const reel=async(before:number)=>{const length=Math.round((15.3+random()*6.8)*10)/10,w=world({one:own},{readMemory:()=>({...nothing,...(before?{elsewhere:{one:before}}:{})}),inspect,known:async()=>new Map([['one',counted]]) as never,
      kit:()=>withVoice({...EMPTY_KIT},{soundId,name:'voice',duration:length,level:-18,words:[{start:.1,end:.5,text:'сегодня'}]}),verify:async()=>({duration:length+.4,width:1080,height:1920}),render:async(request:ExportRequest)=>({blob:new Blob(['mp4']),width:1080,height:1920,duration:request.segments.reduce((n,s)=>n+s.duration,0)}) as unknown as ExportResult});
      return await w.runner.auto()?w.runner.get().reel!.edit.scenes.flatMap(s=>s.events.map(e=>e.result)):undefined;};
    const first=await reel(0),second=await reel(1);assert.ok(first,`recording ${n}`);
    if(second){made++;assert.deepEqual(second.filter(t=>first.some(f=>Math.abs(f-t)<.45)),[],`recording ${n}`);}else none++;
  }
  assert.ok(made>=2&&none>=3,`${made} second reels, ${none} recordings without one`);
});
test('what an earlier version kept in one scene with a shown kill counts as shown too',async()=>{
  // Every eight seconds a kill, and 2.7 seconds later a weaker one: until now the two were one scene, now each is one of its own.
  const events=Array.from({length:10},(_,i)=>[{...event(5+i*8),visible:.95},{...event(7.7+i*8),visible:.8}]).flat(),recording=()=>({one:scan([],{duration:90,shots:[{start:0,end:90}],events})});
  const w=world(recording(),{readMemory:()=>({...readMemory({getItem:()=>null,setItem:()=>{}}),elsewhere:{one:1}})});
  assert.equal(await w.runner.auto(),false,JSON.stringify(w.runner.get().reel?.edit.scenes.map(s=>s.first)));assert.equal(w.runner.get().problem?.kind,'fights');
  assert.equal(await world(recording()).runner.auto(),true,'nobody has seen anything of it');
});
test('another reel of a used recording is made of the kills nobody has seen, also where the seen ones are better',async()=>{
  const events=Array.from({length:18},(_,i)=>({...event(4+i*6.1),visible:i%2?.15:.95})),w=world({one:scan([],{duration:120,shots:[{start:0,end:120}],events})}),at=()=>w.runner.get().reel!.edit.scenes.flatMap(s=>s.events.map(e=>e.result));
  assert.equal(await w.runner.auto(),true);const first=at();assert.equal(await w.runner.again(),true);const second=at();
  assert.ok(second.length>=3);assert.deepEqual(second.filter(t=>first.includes(t)),[]);
});
test('a title with the number of kills always comes with the counter, however many knocks lie between them',async()=>{
  const fights=(kinds:string)=>scan([],{events:[...kinds].map((k,i)=>event([4,10,16,22,28,34,40,46][i],k==='k'?'elimination':'knock'))}),named:string[]=[];
  for(const [i,kinds] of ['kookkook','koookkok','kookokkk','kkoookko','okkookoo','kokokoko'].entries()){
    const w=world({one:fights(kinds)},{kit:()=>withVoice({...EMPTY_KIT,phrases:['Считай вместе со мной: {киллы}','Просто бой в метро']},{soundId,name:'voice',duration:18.2,level:-18,words:[{start:.1,end:.5,text:'сегодня'}]})});
    if(!await w.runner.auto())continue;const {title,settings,edit}=w.runner.get().reel!,sure=edit.scenes.flatMap(s=>s.events).filter(e=>e.kind==='elimination').length;
    if(!/\d/.test(title))continue;named.push(kinds);
    assert.ok(settings.killCounter,`${i}: ${title}`);assert.equal(killTimes(edit.segments).length,sure);assert.equal(Number(/\d+/.exec(title)![0]),sure);
  }
  assert.ok(named.length>=3,'the test proves something');
});
test('a title about two or three in a row needs them in the first scene, one about the last kill needs it before the card',()=>{
  const told=(scenes:FightEvent[][],card=0)=>{
    const segments=scenes.map(s=>({sourceId:'a',start:s[0].result-1,duration:s.at(-1)!.result-s[0].result+2})),length=segments.reduce((n,s)=>n+s.duration,0);
    const {double,triple,ending}=observe({segments,scenes:scenes.map(events=>({events})),payoff:1} as unknown as AutoEdit,[],length,card);return {double,triple,ending};
  };
  const k=event,n=(t:number)=>event(t,'knock');
  assert.deepEqual(told([[k(10)],[k(20),k(21.5),k(23)],[k(30)]]),{double:false,triple:false,ending:true},'whoever reads «Двое» sees one fall and waits ten seconds for the other');
  assert.deepEqual(told([[k(20),k(21.5)],[k(10)]]),{double:true,triple:false,ending:true});assert.equal(told([[k(20),k(21.5),k(23)],[k(10)]]).triple,true);
  assert.equal(told([[k(20),n(21),k(22)],[k(10)]]).double,true,'a knock between them takes nothing away');assert.equal(told([[k(20),k(21.5,'elimination',.7)],[k(10)]]).double,false);
  // The card comes two and a half seconds before the end, the last piece lasts two.
  assert.deepEqual([told([[k(10)],[k(20)],[n(30)]]).ending,told([[k(10)],[k(20)],[n(30)]],2.5).ending,told([[k(10)],[n(20)],[k(30)]],2.5).ending],[false,true,false]);
});
test('a kill in doubt is never counted aloud, and both parts can be switched off',async()=>{
  const events=RICH.map((t,i)=>event(t,'elimination',i%2?.74:.9)),doubt=world({mine:scan([],{events})});
  assert.equal(await doubt.runner.edit([{file:file('mine')}]),true);
  const {edit,settings,title}=doubt.runner.get().reel!,sure=edit.scenes.flatMap(s=>s.events).filter(e=>e.confidence>=.8).length;
  if(sure<edit.eliminations){assert.equal(settings.killCounter,undefined);assert.ok(edit.segments.every(s=>!s.kills));assert.doesNotMatch(title,/\d/);}
  else assert.fail('the doubtful kills did not reach the edit, the test proves nothing');
  const base=withVoice(EMPTY_KIT,{soundId,name:'voice',duration:18.2,level:-18,words:[{start:.1,end:.5,text:'сегодня'}]});
  const off=world({mine:scan(RICH)},{kit:()=>({...base,counter:false,invite:{...base.invite,on:false}})});
  await off.runner.edit([{file:file('mine')}]);const plain=off.runner.get().reel!;
  assert.deepEqual([plain.settings.killCounter,plain.settings.outro,plain.invite],[undefined,undefined,undefined]);assert.ok(!('invite' in off.memory().reels[0]));
  const rated=world({mine:scan(RICH)});
  for(let i=0;i<2;i++){await rated.runner.edit([{file:file('mine')}]);assert.ok(rated.runner.get().reel!.settings.killCounter);rated.runner.rate(rated.runner.get().reel!.id,'effects');}
  await rated.runner.edit([{file:file('mine')}]);assert.equal(rated.runner.get().reel!.settings.killCounter,undefined);assert.ok(rated.runner.get().reel!.settings.outro,'the invitation is not an effect');
});
test('the reel opens as an ordinary project with the same pieces and the whole voice',async()=>{
  const w=world({good:scan(RICH)});assert.equal(w.runner.project(),null);await w.runner.auto();
  const project=w.runner.project()!,saved=parseProject(project.json),reel=w.runner.get().reel!;
  assert.deepEqual(saved.segments,reel.edit.segments);assert.equal(saved.settings.voiceSubtitles?.soundId,soundId);assert.equal(saved.settings.musicStart,0);
  assert.equal(project.music.id,soundId);assert.equal(project.videos.length,1);
  // The three tracks of the reel, each on its own, and nothing of the recording's own sound.
  assert.equal(await project.music.file.text(),'voice');assert.deepEqual([saved.settings.gameVolume,saved.settings.musicVolume],[0,.9]);
  assert.deepEqual(saved.settings.soundLayers?.map(l=>[l.name,l.start,l.volume]),[['Выстрелы',0,1],['Урал Монтайшн',0,1]]);
  assert.deepEqual(Object.keys(project.layers),saved.settings.soundLayers?.map(l=>l.soundId));
  // The words follow the narration when it needs a louder copy.
  const quiet=world({good:scan(RICH)},{sound:async request=>({...heard(request),voiceVolume:null})});await quiet.runner.auto();
  const other=quiet.runner.project()!;assert.equal(other.music.id,track('','b').soundId);assert.equal(parseProject(other.json).settings.voiceSubtitles?.soundId,other.music.id);
});
test('the sound is made before the picture, from exactly the pieces of the reel, and the video gets only the mix',async()=>{
  let request!:ExportRequest;const w=world({good:scan(RICH,{cuts:[20.5]})},{render:async r=>{request=r;return {blob:new Blob(['mp4']),width:1080,height:1920,duration:LENGTH} as unknown as ExportResult;}});
  await w.runner.auto();const [asked]=w.sounds,reel=w.runner.get().reel!,{segments}=reel.edit;
  assert.deepEqual(asked.pieces.map(p=>[p.start,p.duration]),segments.map(s=>[s.start,s.duration]));assert.deepEqual(asked.pieces[0].joints,[20.5]);
  assert.equal(await asked.voice.text(),'voice');assert.equal(asked.tune?.name,'Урал Монтайшн');assert.deepEqual(asked.volumes,{shots:1,music:1});assert.ok(Math.abs(asked.seconds-LENGTH)<.02);
  assert.equal(asked.kills.length,reel.edit.eliminations);assert.deepEqual(asked.words.map(w=>w.start),[.1]);
  assert.equal(await request.music!.file.text(),'Урал Монтайшн 1 1');assert.deepEqual([request.settings.gameVolume,request.settings.musicVolume,request.soundLayers,request.settings.soundLayers],[0,1,[],undefined]);
  assert.deepEqual(reel.sound,{tune:TUNES[0],volumes:{shots:1,music:1},by:'counter',shots:2});
});
test('another tune or other volumes change the finished reel without a new picture',async()=>{
  const w=world({good:scan(RICH)});assert.equal(await w.runner.resound({volumes:{music:2}}),false,'nothing to change yet');
  await w.runner.auto();const first=w.runner.get().reel!;w.log.length=0;
  assert.equal(await w.runner.resound({tuneId:TUNES[1].soundId}),true);const second=w.runner.get().reel!;
  assert.deepEqual(w.log,['sound','swap']);assert.deepEqual(w.sounds[1].known,w.sounds[0].known??first.parts.made.found,'the shots are not looked for again');
  assert.deepEqual([second.id,second.name,second.edit,second.sound.tune],[first.id,first.name,first.edit,TUNES[1]]);assert.notEqual(second.url,first.url);assert.deepEqual(w.revoked,[first.url]);
  // The copy in the archive is replaced, not doubled, and the editor gets the new tune.
  assert.deepEqual(w.archived,[['mp4',undefined],['mp4 with Другая 1 1','video-1']]);assert.deepEqual(w.memory().reels.map(r=>r.video),['video-1']);assert.equal(second.saved,true);
  assert.deepEqual(parseProject(w.runner.project()!.json).settings.soundLayers?.map(l=>l.name),['Выстрелы','Другая']);
  assert.equal(await w.runner.resound({volumes:{shots:0}}),true);assert.deepEqual(w.runner.get().reel!.sound,{tune:TUNES[1],volumes:{shots:0,music:1},by:'counter',shots:0});
  assert.equal(await w.runner.resound({tuneId:null,volumes:{shots:1.5}}),true);
  assert.deepEqual(w.runner.get().reel!.sound,{tune:null,volumes:{shots:1.5,music:1},by:'counter',shots:2});assert.deepEqual(parseProject(w.runner.project()!.json).settings.soundLayers?.map(l=>l.name),['Выстрелы']);
  assert.equal(w.memory().reels.length,1);
});
test('a tune that is gone, a stop and a broken copy leave the finished reel as it was',async()=>{
  let hang=false,broken=false;
  const w=world({good:scan(RICH)},{swap:async(_v,_m,_d,signal)=>hang?never(signal):new Blob(['new']),verify:async()=>({duration:broken?3:LENGTH,width:1080,height:1920})});
  await w.runner.auto();const reel=w.runner.get().reel!;
  assert.equal(await w.runner.resound({tuneId:'sound-'+'9'.repeat(64)}),false);assert.equal(w.runner.get().problem?.kind,'setup');assert.match(w.runner.get().problem!.text,/мелодии больше нет/);
  hang=true;const work=w.runner.resound({volumes:{music:.5}});await new Promise(r=>setTimeout(r,5));assert.deepEqual([w.runner.get().job?.mode,w.runner.get().job?.stage],['sound','render']);
  assert.equal(await w.runner.resound({volumes:{music:.7}}),false,'one job at a time');w.runner.cancel();assert.equal(await work,false);
  hang=false;broken=true;assert.equal(await w.runner.resound({volumes:{music:.5}}),false);assert.equal(w.runner.get().problem?.kind,'render');
  assert.equal(w.runner.get().reel,reel);assert.equal(w.archived.length,1);assert.deepEqual(w.revoked,[]);
});
test('a new sound that could not be saved is kept on the page and takes the place of the old copy later',async()=>{
  let full=false;const kept:(string|undefined)[]=[],w=world({good:scan(RICH)},{archive:async(_b,_n,_d,instead)=>{if(full)throw new Error('Нет места.');kept.push(instead);return {id:instead??'video-1'};}});
  await w.runner.auto();full=true;assert.equal(await w.runner.resound({volumes:{music:0}}),true);
  assert.deepEqual([w.runner.get().reel!.saved,w.runner.get().reel!.saveProblem],[false,'Нет места.']);
  full=false;await w.runner.keep();assert.equal(w.runner.get().reel!.saved,true);assert.deepEqual(kept,[undefined,'video-1']);
});
test('stopping while the sound is made, and a sound that fails, end before the picture',async()=>{
  const w=world({good:scan(RICH)},{sound:r=>never(r.signal)}),work=w.runner.auto();
  while(w.runner.get().job?.stage!=='sound')await new Promise(r=>setTimeout(r));
  w.runner.cancel();assert.equal(await work,false);assert.ok(!w.log.includes('render'));assert.equal(w.memory().reels.length,0);
  const broken=world({good:scan(RICH)},{sound:async()=>{throw new Error('Мелодия «Урал» не открывается.');}});
  assert.equal(await broken.runner.auto(),false);assert.match(broken.runner.get().problem!.text,/«Урал» не открывается/);assert.ok(!broken.log.includes('render'));
});
test('file names are safe on Windows and never repeat within a second',()=>{
  assert.equal(reelName('Кто: последний? <в> метро...',new Date(2026,11,24,3,4,5).getTime()),'Автомонтаж 24.12.2026 03-04-05 Кто последний в метро.mp4');
});
