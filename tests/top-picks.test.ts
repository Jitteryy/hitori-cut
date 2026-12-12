import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {type Candidate,topPicks,searchFeeds,parseReviewedCatalog} from '../src/discovery';
const empty={approved:[],rejected:[]};
function clip(n:number,duration=30):Candidate{
  const id=`3xsample${n}`;
  return {id,url:`https://www.kuaishou.com/short-video/${id}`,title:'Metro Royale highlights',author:`user${n}`,duration,review:{at:10,note:'Visible overlay',variant:n%2}};
}
test('no unverified backfill even for matching titles, forged badges or an exhausted catalog',()=>{
  const reviewed=clip(7,80),live=Array.from({length:20},(_,i)=>clip(i));
  const top=topPicks([reviewed],[live[1],...live],empty);
  assert.deepEqual(top.map(c=>c.id),[reviewed.id]);
  assert.equal(top[0].duration,80);
  assert.deepEqual(topPicks([reviewed],live,empty,[],true),[]);
  assert.deepEqual(topPicks([],live,empty),[]);
  assert.deepEqual(topPicks([reviewed],live,{approved:[reviewed],rejected:[]}),[]);
  assert.deepEqual(topPicks([reviewed],live,{approved:[],rejected:[reviewed.id]}),[]);
  assert.deepEqual(topPicks([{...reviewed,review:undefined},clip(0,5)],live,empty),[]);
});
test('archive preferences and limit apply to reviewed videos only',()=>{
  const a=clip(1),b=clip(2,84);
  assert.equal(topPicks([a,b],[],empty,[{name:'test',duration:80}])[0].id,b.id);
  assert.equal(topPicks(Array.from({length:15},(_,i)=>clip(i)),[],empty).length,10);
});
test('every shipped timestamp survives parsing and is eligible without live captions',()=>{
  const data=JSON.parse(readFileSync(new URL('../public/discovery/metro.json',import.meta.url),'utf8'));
  const catalog=parseReviewedCatalog(data);
  assert.equal(catalog.length,data.length);
  assert.equal(topPicks(catalog,[],empty).length,Math.min(10,data.length));
});
test('queries only catalog variants once, discards unrelated results and respects cancellation',async t=>{
  const controller=new AbortController();let requests=0;
  const catalog=[clip(0),clip(1),clip(2)];
  t.mock.method(globalThis,'fetch',async()=>{
    requests++;
    return requests===3?new Response(null,{status:429}):Response.json({items:[clip(8)]});
  });
  await searchFeeds(controller.signal,rows=>assert.deepEqual(rows,[]),catalog);assert.equal(requests,2);
  await searchFeeds(controller.signal,()=>{},catalog);assert.equal(requests,3);
  await searchFeeds(controller.signal,()=>controller.abort(),catalog);assert.equal(requests,4);
});
