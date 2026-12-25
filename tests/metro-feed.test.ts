import test from 'node:test';
import assert from 'node:assert/strict';
import {moveReview,recordImported,rememberWatched,undoSkip,type Feedback} from '../src/discovery';
import {appeal,bestClips,clipsIn,fetchLibrary,learnTaste,openingOf,otherServer,parseLibrary,planFeed,rankClips,seenClips,since,type Clip,type Slot} from '../src/metro-feed';
import refused from '../src/metro-refused.json';
const empty=():Feedback=>({approved:[],rejected:[]}),nobody=new Map<string,number>();
const id=(n:number)=>`3x${String(n).padStart(13,'0')}`;
const RED=[1,0,0],GREEN=[0,1,0];
function clip(n:number,fields:Partial<Clip>={}):Clip{
  return {id:id(n),url:'https://www.kuaishou.com/short-video/'+id(n),title:'地铁逃生 '+n,author:'author'+n,duration:30,preview:`https://a.kwimgs.com/upic/${n}.mp4`,
    added:1000+n,clarity:.9,size:.7,coverage:.6,fight:.9,likeness:.5,ratio:16/9,moments:[4,9],style:RED,...fields};
}
const ids=(rows:(Clip|Slot)[])=>rows.map(row=>'clip' in row?row.clip.id:row.id);
const item=(n:number,fields:object={})=>({id:id(n),t:' 地铁逃生  实战 ',a:'小陈',d:30.5,p:`https://a.kwimgs.com/upic/2026/${n}_b.mp4`,n:1800000000+n,s:93,z:40,c:58,f:88,r:71,x:1.78,m:[2,8.5],v:'fwAA',...fields});
const library=(items:unknown[],fields:object={})=>({version:2,updated:1800003600,checked:5210,rounds:[[1799900000,150,500,40],[1800000000,150,500,7],[1800003600,150,480,5]],items,...fields});

test('a library entry keeps its evidence, its permanent preview and a canonical link',()=>{
  const {clips,checked,foundToday}=parseLibrary(library([item(1)]));
  assert.equal(checked,5210);assert.equal(foundToday,12);
  assert.deepEqual(clips,[{id:id(1),url:'https://www.kuaishou.com/short-video/'+id(1),title:'地铁逃生 实战',author:'小陈',duration:30.5,preview:'https://a.kwimgs.com/upic/2026/1_b.mp4',
    added:1800000001,clarity:.93,size:1,coverage:.58,fight:.88,likeness:.71,ratio:1.78,moments:[2,8.5],detectedAt:2,style:[1,0,0]}]);
});
test('foreign links, broken entries and an old format never reach the feed',()=>{
  const bad=[item(1,{p:'https://evil.example/upic/a.mp4'}),item(2,{p:'http://a.kwimgs.com/upic/a.mp4'}),item(3,{p:'https://a.kwimgs.com/other/a.mp4'}),item(4,{p:'https://a.kwimgs.com.evil.example/upic/a.mp4'}),
    item(5,{p:'javascript:alert(1)'}),item(6,{id:'<img>'}),item(7,{d:0}),item(8,{n:-1}),null,7,'x'];
  assert.deepEqual(parseLibrary(library(bad)).clips,[]);
  const [odd]=parseLibrary(library([item(1,{m:[-1,99,'x',3],v:'<bad>',x:900,s:400,z:'big',t:5,a:{}})])).clips;
  assert.deepEqual([odd.moments,odd.style,odd.ratio,odd.clarity,odd.size,odd.title,odd.author],[[3],[],16/9,0,.5,'Metro Royale',undefined]);
  for(const value of [null,[],{},{...library([]),version:1},{...library([]),updated:0},{...library([]),items:{}}])assert.throws(()=>parseLibrary(value),/автопоиска/);
});
test('a clip taken out by hand stays out, even when an old list still has it',()=>{
  const [first]=Object.keys(refused);
  assert.match(first,/^3x[a-z0-9]{13}$/);
  assert.deepEqual(ids(parseLibrary(library([item(1,{id:first}),item(2)])).clips),[id(2)]);
});
test('the library is requested without cookies or a referrer and an error is not an empty feed',async t=>{
  const seen:RequestInit[]=[];let status=200;
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    assert.match(url,/^https:\/\/raw\.githubusercontent\.com\/Jitteryy\/hitori-cut\/metro-index\/library\.json$/);
    seen.push(init);return Response.json(library([item(1)]),{status});
  });
  assert.equal((await fetchLibrary(new AbortController().signal)).clips.length,1);
  assert.deepEqual([seen[0].credentials,seen[0].referrerPolicy],['omit','no-referrer']);
  status=503;await assert.rejects(fetchLibrary(new AbortController().signal),/недоступна/);
});
test('the copy from the last visit replaces a library that cannot be reached',async t=>{
  const asked:unknown[]=[];
  t.mock.method(globalThis,'fetch',async(_url:string,{cache}:RequestInit)=>{
    asked.push(cache);if(cache==='no-cache')throw new TypeError('Failed to fetch');return Response.json(library([item(1)]));
  });
  assert.equal((await fetchLibrary(new AbortController().signal)).clips.length,1);
  assert.deepEqual(asked,['no-cache','force-cache']);
});
test('the best looking clip leads and one author does not fill the screen',()=>{
  const taste=learnTaste([],empty());
  assert.deepEqual(ids(rankClips([clip(1,{likeness:.2}),clip(2,{likeness:.9}),clip(3,{likeness:.9,duration:280})],taste)),[id(2),id(3),id(1)]);
  assert.deepEqual(ids(rankClips([clip(1,{size:.4}),clip(2,{size:1})],taste)),[id(2),id(1)],'a large overlay beats a tiny one');
  const flood=[...Array.from({length:4},(_,i)=>clip(i,{author:'same',likeness:.9})),clip(8,{likeness:.1}),clip(9,{likeness:.1})];
  const order=rankClips(flood,taste).map(c=>c.author);
  assert.notEqual(order[0],order[1]);assert.equal(order.length,6);
});
test('approvals and refusals change what comes next, stronger with every vote',()=>{
  const clips=[...Array.from({length:6},(_,i)=>clip(i,{style:RED})),...Array.from({length:6},(_,i)=>clip(10+i,{style:GREEN}))];
  let votes=empty();
  const lead=()=>planFeed([],clips,votes,nobody).slice(0,3).map(slot=>slot.clip.style===GREEN);
  const gap=()=>appeal(clip(15,{style:GREEN,author:undefined}),learnTaste(clips,votes))-appeal(clip(5,{author:undefined}),learnTaste(clips,votes));
  votes=moveReview(votes,clips[0],'skipped');const once=gap();
  assert.ok(once>0);
  votes=moveReview(moveReview(votes,clips[1],'skipped'),clips[2],'skipped');
  assert.ok(gap()>once);assert.deepEqual(lead(),[true,true,true]);
  votes=empty();for(const c of clips.slice(0,3))votes=moveReview(votes,c,'approved');
  assert.deepEqual(lead(),[false,false,false]);
});
test('refusing a clip puts another one in its place and leaves watched clips where they were',()=>{
  const clips=Array.from({length:20},(_,i)=>clip(i)),feed=planFeed([],clips,empty(),nobody),refused=feed[4].clip;
  const next=planFeed(feed.slice(0,5),clips,moveReview(empty(),refused,'skipped'),nobody);
  assert.deepEqual(ids(next.slice(0,4)),ids(feed.slice(0,4)));
  assert.ok(next[4]);assert.notEqual(next[4].clip.id,refused.id);
  assert.ok(!ids(next).includes(refused.id));
  const undone=undoSkip(moveReview(empty(),refused,'skipped'),refused.id);
  assert.ok(ids(planFeed(feed.slice(0,4),clips,undone,nobody)).includes(refused.id));
});
test('unseen clips come first, then the best ones repeat openly and the feed never ends',()=>{
  const clips=Array.from({length:9},(_,i)=>clip(i)),seen=new Map(clips.slice(0,7).map(c=>[c.id,1]));
  let feed=planFeed([],clips,empty(),seen);
  assert.deepEqual(new Set(ids(feed.slice(0,2))),new Set([id(7),id(8)]));
  assert.ok(feed.slice(0,2).every(slot=>!slot.again));assert.ok(feed.slice(2).every(slot=>slot.again));
  for(let shown=0;shown<200;shown++){
    if(feed.length-shown<6)feed=planFeed(feed,clips,empty(),seen);
    assert.ok(feed[shown]);
    if(shown)assert.notEqual(feed[shown].clip.id,feed[shown-1].clip.id);
  }
  assert.equal(new Set(feed.map(slot=>slot.key)).size,feed.length);
  assert.ok(planFeed([],[clip(1)],empty(),new Map([[id(1),1]])).length>5);
  assert.deepEqual(planFeed([],[],empty(),nobody),[]);
});
test('a repeat is always the clip shown longest ago and tells how often it was shown',()=>{
  const clips=Array.from({length:25},(_,i)=>clip(i));let feed=planFeed([],clips,empty(),nobody);
  for(let shown=0;shown<120;shown++)if(feed.length-shown<6)feed=planFeed(feed,clips,empty(),nobody);
  const order=ids(feed);
  for(let i=25;i<order.length;i++){assert.equal(order.lastIndexOf(order[i],i-1),i-25);assert.deepEqual([feed[i].again,feed[i].take],[true,Math.floor(i/25)]);}
  // The next visit goes on where this one ended and does not begin with the same favourites.
  const store=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v)},configurable:true});
  try{
    // Every clip is reported twice: after a second and when it is left.
    for(const watched of order.slice(0,40)){rememberWatched(watched);rememberWatched(watched);}
    const next=planFeed([],clips,empty(),seenClips());
    assert.deepEqual(ids(next.slice(0,12)),order.slice(40,52));assert.deepEqual(next.slice(0,12).map(slot=>slot.take),feed.slice(40,52).map(slot=>slot.take));
  }finally{Reflect.deleteProperty(globalThis,'localStorage');}
});
test('a repeat opens at another fight, a new clip where the cheat is first seen',()=>{
  const long=clip(1,{duration:120,moments:[8,20,24,60,118]});
  assert.deepEqual([0,1,2,3].map(take=>openingOf(long,take)),[6.5,18.5,58.5,6.5]);
  assert.deepEqual([0,1,2,3,4].map(take=>openingOf(long,take,[9,33,50,117])),[6.5,30,47,114,6.5]);
  assert.deepEqual([0,1,7].map(take=>openingOf(clip(2,{duration:12,moments:[1,5]}),take)),[0,0,0]);
  assert.equal(openingOf(clip(3,{moments:[]}),4),0);
});
test('the second server has the same path and other addresses have none',()=>{
  assert.equal(otherServer('https://txmov2.a.kwimgs.com/upic/1.mp4'),'https://tymov2.a.kwimgs.com/upic/1.mp4');
  assert.equal(otherServer('https://tymov2.a.kwimgs.com/upic/1.mp4'),'https://txmov2.a.kwimgs.com/upic/1.mp4');
  assert.equal(otherServer('https://v1.kwaicdn.com/upic/1.mp4'),'');
});
test('new finds appear right after the current clip without moving it',()=>{
  const old=[clip(1),clip(2)],feed=planFeed([],old,empty(),nobody);
  const fresh=clip(3,{likeness:1,clarity:1,coverage:1}),next=planFeed(feed.slice(0,1),[...old,fresh],empty(),nobody);
  assert.equal(next[0],feed[0]);assert.equal(next[1].clip.id,fresh.id);
});
test('clips that were edited, saved for later, refused or imported by a link stay out of the feed and the top',()=>{
  const store=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v)},configurable:true});
  try{
    const clips=Array.from({length:6},(_,i)=>clip(i));
    let votes=moveReview(empty(),clips[0],'approved');votes=moveReview(votes,clips[1],'later');votes=moveReview(votes,clips[2],'skipped');
    recordImported(clips[3].url,'');
    const open=new Set([id(4),id(5)]);
    assert.deepEqual(new Set(ids(planFeed([],clips,votes,nobody))),open);assert.deepEqual(new Set(ids(bestClips(clips,votes))),open);
    assert.deepEqual(ids(clipsIn(votes.later,clips)),[id(1)]);assert.deepEqual(ids(clipsIn(votes.rejected,clips)),[id(2)]);
  }finally{Reflect.deleteProperty(globalThis,'localStorage');}
});
test('the personal top has ten clips, two per author at most, and refills after a refusal',()=>{
  const clips=Array.from({length:40},(_,i)=>clip(i,{author:'a'+(i%8),likeness:i/40}));
  const top=bestClips(clips,empty());
  assert.equal(top.length,10);
  assert.ok([...new Set(top.map(c=>c.author))].every(author=>top.filter(c=>c.author===author).length<=2));
  const again=bestClips(clips,moveReview(empty(),top[0],'skipped'));
  assert.equal(again.length,10);assert.ok(!ids(again).includes(top[0].id));
});
test('the last search is described in plain words',()=>{
  const now=1800000000;
  assert.deepEqual([since(now,now),since(now-300,now),since(now-7200,now),since(now-259200,now)],['только что','5 минут назад','2 часа назад','3 дня назад']);
});
