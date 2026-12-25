import test from 'node:test';
import assert from 'node:assert/strict';
import {loadReferences,moveReview,recordImported,undoSkip,type Feedback} from '../src/discovery';
import {appeal,bestClips,bringBack,clipsIn,feedClip,fetchLibrary,learnTaste,parseLibrary,planFeed,rankClips,replan,since,turn,type Clip,type Feed,type Slot} from '../src/metro-feed';
import refused from '../src/metro-refused.json';
const empty=():Feedback=>({approved:[],rejected:[]}),nobody=new Set<string>();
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
test('one damaged style costs only itself, not the whole feed',()=>{
  const {clips}=parseLibrary(library([item(1,{v:'fwAAA'}),item(2,{v:'fwAA='}),item(3)]));
  assert.deepEqual(clips.map(c=>[c.id,c.style]),[[id(1),[]],[id(2),[]],[id(3),[1,0,0]]]);
});
test('the library is requested without cookies or a referrer and an error is not an empty feed',async t=>{
  const seen:RequestInit[]=[];let status=200;
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    assert.match(url,/^https:\/\/raw\.githubusercontent\.com\/Jitteryy\/hitori-cut\/metro-index\/library\.json$/);
    seen.push(init);return Response.json(library([item(1)]),{status});
  });
  assert.equal((await fetchLibrary(new AbortController().signal)).clips.length,1);
  assert.deepEqual([seen[0].credentials,seen[0].referrerPolicy],['omit','no-referrer']);
  status=503;await assert.rejects(fetchLibrary(new AbortController().signal,[]),/недоступна/);
});
test('the copy from the last visit replaces a library that cannot be reached',async t=>{
  const asked:unknown[]=[];
  t.mock.method(globalThis,'fetch',async(_url:string,{cache}:RequestInit)=>{
    asked.push(cache);if(cache==='no-cache')throw new TypeError('Failed to fetch');return Response.json(library([item(1)]));
  });
  assert.equal((await fetchLibrary(new AbortController().signal)).clips.length,1);
  assert.deepEqual(asked,['no-cache','force-cache']);
});
test('a pasted link of a clip in the feed finds that clip, any other link and a silent library find nothing',async t=>{
  let asked=0,answer=()=>Response.json(library([item(1),item(2)]));
  t.mock.method(globalThis,'fetch',async()=>{asked++;return answer();});
  const signal=new AbortController().signal,at='https://www.kuaishou.com/short-video/';
  assert.equal((await feedClip(at+id(2),signal))?.id,id(2));
  assert.equal((await feedClip(at+id(1)+'?authorId=5&streamSource=find',signal))?.preview,'https://a.kwimgs.com/upic/2026/1_b.mp4');
  assert.equal(await feedClip(at+id(3),signal),undefined);
  const before=asked;assert.equal(await feedClip('https://v.kuaishou.com/Ab12cd',signal),undefined);assert.equal(asked,before);
  answer=()=>new Response('',{status:503});assert.equal(await feedClip(at+id(1),signal,[]),undefined);
  const stop=new AbortController();stop.abort();await assert.rejects(feedClip(at+id(1),stop.signal),{name:'AbortError'});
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
  const clips=Array.from({length:9},(_,i)=>clip(i)),seen=new Set(clips.slice(0,7).map(c=>c.id));
  let feed=planFeed([],clips,empty(),seen);
  assert.deepEqual(new Set(ids(feed.slice(0,2))),new Set([id(7),id(8)]));
  assert.ok(feed.slice(0,2).every(slot=>!slot.again));assert.ok(feed.slice(2).every(slot=>slot.again));
  for(let shown=0;shown<200;shown++){
    if(feed.length-shown<6)feed=planFeed(feed,clips,empty(),seen);
    assert.ok(feed[shown]);
    if(shown)assert.notEqual(feed[shown].clip.id,feed[shown-1].clip.id);
  }
  assert.equal(new Set(feed.map(slot=>slot.key)).size,feed.length);
  assert.ok(planFeed([],[clip(1)],empty(),new Set([id(1)])).length>5);
  assert.deepEqual(planFeed([],[],empty(),nobody),[]);
});
test('the clip that was just watched is not the next one, even when only a few are left',()=>{
  for(let count=2;count<=8;count++){
    const clips=Array.from({length:count},(_,i)=>clip(i)),seen=new Set(ids(clips)),feed=planFeed([],clips,empty(),seen);
    for(let kept=1;kept<=feed.length;kept++){
      const next=planFeed(feed.slice(0,kept),clips,empty(),seen);
      for(let i=kept;i<next.length;i++)assert.notEqual(next[i].clip.id,next[i-1].clip.id,`${count} clips, ${kept} kept, place ${i}`);
    }
  }
});
test('new finds appear right after the current clip without moving it',()=>{
  const old=[clip(1),clip(2)],feed=planFeed([],old,empty(),nobody);
  const fresh=clip(3,{likeness:1,clarity:1,coverage:1}),next=planFeed(feed.slice(0,1),[...old,fresh],empty(),nobody);
  assert.equal(next[0],feed[0]);assert.equal(next[1].clip.id,fresh.id);
});
test('a clip that leaves the shown part of the feed does not carry a new one past the screen',()=>{
  const clips=Array.from({length:20},(_,i)=>clip(i)),start:Feed={slots:planFeed([],clips,empty(),nobody),place:5};
  const now=({slots,place}:Feed)=>slots[place].clip.id,on=now(start),first=start.slots[2].clip;
  // Refused in «Топ-10», or its link is dead.
  const votes=moveReview(empty(),first,'skipped');
  assert.equal(now(replan(start,clips,votes,nobody)),on);
  assert.equal(now(replan(start,clips,empty(),nobody,{broken:new Set([start.slots[4].clip.id])})),on);
  assert.equal(now(replan(start,clips,votes,nobody,{more:true})),on);
  // The clip on the screen goes away itself, and an earlier showing of it as well.
  const again:Feed={slots:[{...start.slots[5],key:'again'},...start.slots],place:6},without=moveReview(empty(),start.slots[5].clip,'skipped');
  const after=replan(again,clips,without,nobody);
  assert.equal(after.place,5);assert.ok(!ids(again.slots.slice(0,7)).includes(now(after)),'the next one was not shown yet');
  assert.equal(now(bringBack(after,start.slots[5].clip,clips,empty(),nobody)),on);
});
test('a step counts from the feed that was drawn, even when it has lost a clip since',()=>{
  const clips=Array.from({length:20},(_,i)=>clip(i)),drawn:Feed={slots:planFeed([],clips,empty(),nobody),place:5};
  const broken=new Set([drawn.slots[4].clip.id]),now=replan(drawn,clips.filter(c=>!broken.has(c.id)),empty(),nobody,{broken}),next=turn(now,drawn,6);
  assert.deepEqual([now.place,next.place],[4,5],'one step, not two');
  assert.equal(turn(drawn,drawn,9).place,9);assert.equal(turn(now,drawn,4).place,3);assert.equal(turn({slots:[],place:0},drawn,6).place,0);
});
test('every new clip comes to the screen once, whatever is refused or dead on the way',()=>{
  let dice=7;const roll=(n:number)=>(dice=dice*48271%2147483647)%n;
  for(let round=0;round<20;round++){
    const count=3+roll(30),clips=Array.from({length:count},(_,i)=>clip(i)),broken=new Set<string>(),shown=new Set<string>();
    let votes=empty(),feed:Feed={slots:planFeed([],clips,votes,nobody),place:0};
    for(let steps=0;steps<count*3;steps++){
      const {slots,place}=feed,open=clips.filter(c=>!broken.has(c.id));
      if(!slots[place])break;
      shown.add(slots[place].clip.id);
      assert.equal(new Set(slots.map(slot=>slot.key)).size,slots.length,'every slot has its own key');
      const other=slots[roll(place+2)]?.clip;
      if(!roll(4)&&other){votes=moveReview(votes,other,'skipped');feed=replan(feed,open,votes,nobody,{broken});}
      else if(!roll(6)&&other){broken.add(other.id);feed=replan(feed,clips.filter(c=>!broken.has(c.id)),votes,nobody,{broken});}
      else{feed={slots,place:place+1};if(slots.length-feed.place<6)feed=replan(feed,open,votes,nobody,{broken,more:true});}
    }
    assert.deepEqual(clips.filter(c=>!shown.has(c.id)&&!broken.has(c.id)&&!votes.rejected.includes(c.id)).map(c=>c.id),[],`round ${round}`);
  }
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
test('a clip that came by a short link does not free another one with the same title',t=>{
  const own=globalThis as {localStorage?:unknown},before=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map<string,string>();
  t.after(()=>{if(before)Object.defineProperty(globalThis,'localStorage',before);else delete own.localStorage;});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}}});
  recordImported('https://www.kuaishou.com/short-video/'+id(1),'地铁逃生');recordImported('https://v.kuaishou.com/short','地铁逃生');recordImported('https://v.kuaishou.com/short','地铁逃生');
  assert.deepEqual(loadReferences().map(r=>r.id),[id(1),'']);
});
