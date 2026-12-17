import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCandidates,parseReviewedCatalog,reviewedMatches,rankCandidates,saveFeedback,loadFeedback,moveReview,recordImported,reviewQueues,feedQueues,mergeFeed,fetchFeed,rememberWatched,unseenFirst,screeningPicks,topPicks,fetchCandidates} from '../src/discovery';
const make=(id:string,title:string,author?:string)=>({id,url:`https://www.kuaishou.com/short-video/${id}`,title,author});
const a=make('3xsample01','PUBGM 地铁逃生 击杀集锦','A'),b=make('3xsample02','PUBGM 地铁逃生 击杀集锦','B');
const empty=()=>({approved:[],rejected:[]});
test('accept only a direct Kuaishou video matching its own id; discard tracking and duplicates',()=>{
  const result=parseCandidates([{...a,url:a.url+'?share=token'},a,{...b,url:'https://evil.example/short-video/'+b.id},{...b,id:a.id},{...b,url:'https://www.kuaishou.com/search/video?searchKey=x'},null]);
  assert.deepEqual(result.map(x=>x.url),[a.url]);
});
test('a new review excludes rejected, approved, explicit skips, imported videos and duplicates',()=>{
  const store=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{value:{getItem:(s:string)=>store.get(s)??null,setItem:(s:string,v:string)=>store.set(s,v)},configurable:true});
  try{
    const c=make('3xsample03','地铁逃生 实战'),d=make('3xsample04','地铁逃生 科技讲解'),e=make('3xsample05','地铁逃生 锁头 集锦'),f=make('3xsample06','地铁逃生 高光'),g=make('3xsample07','地铁逃生 其他');
    const feedback={approved:[a],rejected:[b.id]};saveFeedback(feedback);assert.equal(loadFeedback().approved[0].id,a.id);assert.deepEqual(loadFeedback().rejected,[b.id]);
    recordImported(c.url+'?from=share',c.title);assert.deepEqual(rankCandidates([a,b,c,d,f,g,e,e],feedback,[g.id]).map(x=>x.id),[e.id,f.id]);
  }finally{Reflect.deleteProperty(globalThis,'localStorage');}
});
test('approval changes author ordering on subsequent candidates; no storage is needed to browse',()=>{
  assert.deepEqual(rankCandidates([b,a],empty()).map(c=>c.id),[b.id,a.id]);
  assert.deepEqual(rankCandidates([b,a],{approved:[make('3xsample09',a.title,'A')],rejected:[]}).map(c=>c.id),[a.id,b.id]);
});
test('tutorials, other shooters and generic PUBG kills are not Metro matches',()=>{
  const rows=['PUBGM击杀集锦','穿越火线 #地铁逃生 集锦','地铁逃生 下载教程 自瞄','地铁逃生 兑换码','PUBG国际服地铁逃生 一穿四'].map((t,i)=>make('3xsample1'+i,t));
  assert.deepEqual(rankCandidates(rows,empty()).map(c=>c.id),[rows[4].id]);
});
test('preview must belong to this card on a public Kuaishou media CDN',()=>{
  const url=`https://media.a.kwimgs.com/upic/clip.mp4?clientCacheKey=${a.id}_b.mp4`;
  assert.equal(parseCandidates([{...a,preview:url}])[0].preview,url);
  for(const bad of [url.replace(a.id,b.id),url.replace('.kwimgs.com','.kwimgs.com.evil.example'),url.replace('https:','http:')])assert.equal(parseCandidates([{...a,preview:bad}])[0].preview,undefined);
});
test('a live kill montage or a claimed cheat cannot promote itself into the reviewed queue',()=>{
  const review={kind:'visible-enemy-overlay',at:14,note:'Marked figure behind cover'};
  const falsePositive=make('3xu9rewqhjtbkxi','PUBG国际服地铁逃生击杀 击杀秀');
  const raw={...a,duration:32,review};
  assert.deepEqual(parseReviewedCatalog([falsePositive,{...raw,review:{...review,at:32}},{...raw,review:{...review,note:''}}]),[]);
  const live=parseCandidates([{...falsePositive,review},{...b,title:'Metro Royale ESP gameplay',review},raw]);
  assert.deepEqual(reviewedMatches([],live,empty()),[]);
  const catalog=parseReviewedCatalog([raw]);
  assert.deepEqual(reviewedMatches(catalog,live,empty()).map(c=>[c.id,c.review?.at]),[[a.id,14]]);
  assert.deepEqual(reviewedMatches(catalog,live,{approved:[],rejected:[a.id]}),[]);
});
const reviewed=(card:typeof a,duration=32)=>({...card,duration,review:{at:14,note:'Visible overlay'}});
test('watch later persists only IDs, upgrades legacy votes, and ignores invalid or overlapping entries',()=>{
  const store=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:(s:string)=>store.get(s)??null,setItem:(s:string,v:string)=>store.set(s,v)},configurable:true});
  try{
    const key='hitori-cut:discovery:v1',card={...reviewed(a),url:a.url+'?share=secret',preview:'blob:local-media'};
    store.set(key,JSON.stringify({approved:[],rejected:[b.id]}));
    saveFeedback(moveReview(loadFeedback(),card,'later'));
    assert.deepEqual(JSON.parse(store.get(key)!),{approved:[],rejected:[b.id],later:[a.id]});
    assert.deepEqual(loadFeedback().later,[a.id]);
    const other='3xsample03';
    store.set(key,JSON.stringify({approved:[card],rejected:[a.id,b.id],later:[card,other,other,0,'bad id',a.id,b.id,a.url]}));
    const feedback=loadFeedback();
    assert.deepEqual(feedback.later,[other]);assert.deepEqual(feedback.rejected,[b.id]);
    saveFeedback(feedback);assert.doesNotMatch(store.get(key)!,/secret|local-media|review/);
    const imported=reviewed(make(other,a.title));
    assert.equal(reviewQueues([imported],[],feedback).later.length,1);
    recordImported(imported.url);
    assert.deepEqual(reviewQueues([imported],[],feedback).later,[]);
  }finally{Reflect.deleteProperty(globalThis,'localStorage');}
});
test('revisiting a skip never restores it implicitly; moving to later, restoring, and approving are exclusive',()=>{
  const one=reviewed(a,90),two=reviewed(b),catalog=[one,two];
  const skipped=moveReview(empty(),one,'skipped');
  assert.deepEqual(reviewQueues(catalog,[],skipped).skipped.map(x=>x.id),[one.id]);
  assert.deepEqual(topPicks(catalog,[],skipped).map(x=>x.id),[two.id]);
  const later=moveReview(moveReview(skipped,one,'later'),two,'later');
  assert.deepEqual(later.rejected,[]);assert.deepEqual(topPicks(catalog,[],later),[]);
  assert.deepEqual(reviewQueues(catalog,[],later,[],true).later.map(x=>x.id),[two.id,one.id]);
  const restored=moveReview(later,two,'fresh');
  assert.deepEqual(topPicks(catalog,[],restored).map(x=>x.id),[two.id]);
  const approved=moveReview(restored,one,'approved');
  assert.deepEqual(approved.later,[]);assert.deepEqual(approved.approved,[one]);
  assert.deepEqual(topPicks(catalog,[],approved).map(x=>x.id),[two.id]);
});
test('a bookmarked or skipped ID cannot certify a live result or return through screening',()=>{
  const live=[a,b].map(c=>({...reviewed(c),title:'Metro Royale ESP',preview:`https://media.kwimgs.com/upic/a.mp4?clientCacheKey=${c.id}.mp4`}));
  assert.deepEqual(moveReview(empty(),a,'later').later,[a.id]);
  const feedback={approved:[],rejected:[a.id],later:[b.id]};
  assert.deepEqual(reviewQueues([],live,feedback),{fresh:[],later:[],skipped:[]});
  assert.deepEqual(screeningPicks([],live,feedback),[]);
  const {later}=reviewQueues([reviewed(b)],live,feedback);
  assert.equal(later[0].title,b.title);assert.equal(later[0].preview,live[1].preview);
});
test('an exhausted reviewed catalog and zero caption matches still yield a playable feed',()=>{
  const catalog=[reviewed(a),reviewed(b)];
  const live=Array.from({length:39},(_,i)=>{
    const c=make(`3xother${100+i}`,'Untitled');
    return {...reviewed(c,i===1?800:35),preview:`https://media.kwimgs.com/upic/a.mp4?clientCacheKey=${c.id}.mp4`};
  });
  const votes={approved:[a],rejected:[b.id]};
  assert.deepEqual(screeningPicks(catalog,live,votes),[]);
  const lists=feedQueues(catalog,live,votes);
  assert.equal(lists.fresh.length,39);
  assert.ok(lists.fresh.every(c=>c.preview&&!c.review));
  assert.deepEqual(lists.skipped.map(c=>c.id),[b.id]);
  assert.equal(feedQueues(catalog,live,votes,[],true).fresh.length,38);
});
test('refresh appends new IDs without losing earlier previews or promoting forged reviews',()=>{
  const preview='https://media.kwimgs.com/upic/a.mp4?clientCacheKey='+a.id+'.mp4';
  const first=mergeFeed([],[{...a,preview}],[],empty(),[]);
  const refreshed=mergeFeed(first,[b,a,b],[],empty(),[]);
  assert.deepEqual(refreshed.map(x=>x.id),[a.id,b.id]);
  assert.equal(refreshed[0].preview,preview);
  const catalog=[reviewed(b,50)];
  const {fresh}=feedQueues(catalog,refreshed,empty());
  assert.deepEqual(fresh.map(c=>[c.id,c.review?.at]),[[a.id,undefined],[b.id,14]]);
  assert.deepEqual(feedQueues(catalog,refreshed,empty(),[],true).fresh.map(c=>c.id),[b.id]);
});
test('live bookmarks survive rotation by canonical ID; skipping and approving are exclusive',()=>{
  const saved=moveReview(empty(),a,'later');
  assert.equal(feedQueues([],[],saved).later[0].url,a.url);
  assert.deepEqual(feedQueues([],[a,b],saved).fresh.map(c=>c.id),[b.id]);
  const skipped=moveReview(saved,a,'skipped');
  assert.deepEqual(feedQueues([],[a],skipped).skipped.map(c=>c.id),[a.id]);
  assert.deepEqual(feedQueues([],[a],moveReview(skipped,a,'approved')),{fresh:[],skipped:[],later:[]});
});
test('background feed accepts a full snapshot and requests only updates afterwards',async t=>{
  const requests:string[]=[];
  const items=Array.from({length:300},(_,i)=>({...make(`3xpublic${i}`,'clip'),review:{at:1,note:'not trusted'}}));
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    requests.push(new URL(url).search);
    return Response.json({items:requests.length===1?items:[items[0]],revision:1797551351755090,age:20});
  });
  const signal=new AbortController().signal;
  const first=await fetchFeed(signal);
  assert.equal(first.items.length,300);assert.equal(first.items[0].review,undefined);
  assert.equal((await fetchFeed(signal,first.revision)).items.length,1);
  await assert.rejects(()=>fetchFeed(signal,-1));
  assert.deepEqual(requests,['?feed=1&since=0','?feed=1&since=1797551351755090']);
});
test('returning visitors get unseen IDs first without an implicit skip or stored media',()=>{
  const store=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v)},configurable:true});
  try{
    rememberWatched(a.id);rememberWatched(a.id);
    assert.deepEqual(unseenFirst([a,b]),[b,a]);
    assert.deepEqual(loadFeedback().rejected,[]);
    assert.deepEqual([...store.values()],[JSON.stringify([a.id])]);
  }finally{Reflect.deleteProperty(globalThis,'localStorage');}
});
test('invalid variant never makes a request',async()=>{await assert.rejects(()=>fetchCandidates(-1,new AbortController().signal));});
