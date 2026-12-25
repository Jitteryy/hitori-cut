import test from 'node:test';
import assert from 'node:assert/strict';
import {changeFeedback,loadFeedback,loadReferences,moveReview,queueOf,recordImported,rememberWatched,saveFeedback,undoSkip,watchedIds,type Feedback} from '../src/discovery';
const make=(id:string,title:string,author?:string)=>({id,url:`https://www.kuaishou.com/short-video/${id}`,title,author});
const a=make('3xsample01','PUBGM 地铁逃生 击杀集锦','A'),b=make('3xsample02','PUBGM 地铁逃生 击杀集锦','B');
const empty=():Feedback=>({approved:[],rejected:[],later:[]});
const VOTES='hitori-cut:discovery:v1';
function withStorage(run:(store:Map<string,string>)=>void){
  const store=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v)},configurable:true});
  try{run(store);}finally{Reflect.deleteProperty(globalThis,'localStorage');}
}
test('browsing works without any storage',()=>{
  assert.deepEqual(loadFeedback(),empty());assert.deepEqual(watchedIds(),[]);assert.deepEqual(loadReferences(),[]);
  rememberWatched(a.id);recordImported(a.url,a.title);
});
test('approved clips keep a canonical link without tracking, duplicates or a borrowed id',()=>withStorage(store=>{
  store.set(VOTES,JSON.stringify({approved:[{...a,url:a.url+'?share=token'},a,{...b,url:'https://evil.example/short-video/'+b.id},{...b,id:a.id},
    {...b,url:'https://www.kuaishou.com/search/video?searchKey=x'},{...b,title:' '},null],rejected:'oops'}));
  assert.deepEqual(loadFeedback(),{...empty(),approved:[{...a,duration:undefined}]});
}));
test('watch later persists only IDs, upgrades legacy votes, and ignores invalid or overlapping entries',()=>withStorage(store=>{
  const card={...a,url:a.url+'?share=secret',preview:'blob:local-media',review:{at:1,note:'x'}},other='3xsample03';
  store.set(VOTES,JSON.stringify({approved:[],rejected:[b.id]}));
  saveFeedback(moveReview(loadFeedback(),card,'later'));
  assert.deepEqual(JSON.parse(store.get(VOTES)!),{approved:[],rejected:[b.id],later:[a.id]});
  assert.deepEqual(loadFeedback().later,[a.id]);
  store.set(VOTES,JSON.stringify({approved:[card],rejected:[a.id,b.id],later:[card,other,other,0,'bad id',a.id,b.id,a.url]}));
  const feedback=loadFeedback();
  assert.deepEqual(feedback.later,[other]);assert.deepEqual(feedback.rejected,[b.id]);
  saveFeedback(feedback);assert.doesNotMatch(store.get(VOTES)!,/secret|local-media|review/);
}));
test('later, refused, fresh and approved are exclusive; undo touches only the refused clip',()=>{
  const refused=moveReview(moveReview(empty(),a,'skipped'),b,'skipped');
  assert.deepEqual(refused.rejected,[a.id,b.id]);
  assert.deepEqual(undoSkip(refused,b.id).rejected,[a.id]);
  const later=moveReview(moveReview(refused,a,'later'),b,'later');
  assert.deepEqual([later.rejected,later.later],[[],[a.id,b.id]]);
  assert.deepEqual(moveReview(later,b,'fresh').later,[a.id]);
  const approved=moveReview(later,a,'approved');
  assert.deepEqual([approved.approved,approved.later],[[a],[b.id]]);
  assert.equal(moveReview(approved,a,'skipped'),approved);
});
test('a vote is added to what another tab has stored meanwhile',()=>withStorage(()=>{
  saveFeedback(moveReview(loadFeedback(),a,'later'));
  const {votes,stored}=changeFeedback(now=>moveReview(now,b,'skipped'));
  assert.deepEqual([votes.later,votes.rejected,stored],[[a.id],[b.id],true]);assert.deepEqual(loadFeedback(),votes);
}));
test('votes that the browser refuses to store add up in this tab',()=>{
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null,setItem:()=>{throw new Error('quota');}},configurable:true});
  try{
    const first=changeFeedback(now=>moveReview(now,a,'later'));assert.equal(first.stored,false);
    assert.deepEqual(changeFeedback(now=>moveReview(now,b,'later'),first.votes).votes.later,[a.id,b.id]);
  }finally{Reflect.deleteProperty(globalThis,'localStorage');}
});
test('a decision can be taken back from every list',()=>{
  for(const from of ['fresh','later','skipped'] as const){
    const before=moveReview(empty(),a,from),after=moveReview(before,a,from==='later'?'skipped':'later');
    assert.equal(queueOf(before,a.id),from);assert.deepEqual(moveReview(after,a,queueOf(before,a.id)),before);
  }
});
test('imports and watched clips are remembered once, newest last, without media',()=>withStorage(store=>{
  rememberWatched(a.id);rememberWatched(b.id);rememberWatched(a.id);
  assert.deepEqual(watchedIds(),[b.id,a.id]);
  assert.deepEqual(loadFeedback().rejected,[]);
  assert.deepEqual([...store.values()],[JSON.stringify([b.id,a.id])]);
  recordImported(a.url+'?from=share',a.title);recordImported(a.url,'Новое название');recordImported('https://v.kuaishou.com/x','');
  assert.deepEqual(loadReferences(),[{id:a.id,title:'Новое название'}]);
}));
