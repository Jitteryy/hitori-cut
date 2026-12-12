import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {type Candidate,topPicks,screeningPicks,searchFeeds,parseReviewedCatalog,undoSkip,VARIANT_COUNT} from '../src/discovery';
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
test('undoing the final skip restores just that card in its original queue',()=>{
  const catalog=[clip(1),clip(2),clip(3)],live=[hint(4)];
  const feedback={approved:[catalog[0]],rejected:[catalog[1].id,catalog[2].id,live[0].id]};
  assert.deepEqual(topPicks(catalog,live,feedback),[]);
  const reviewed=undoSkip(feedback,catalog[2].id);
  assert.deepEqual(topPicks(catalog,live,reviewed).map(c=>c.id),[catalog[2].id]);
  assert.deepEqual(screeningPicks(catalog,live,reviewed),[]);
  const screening=undoSkip(feedback,live[0].id);
  assert.deepEqual(topPicks(catalog,live,screening),[]);
  assert.deepEqual(screeningPicks(catalog,live,screening).map(c=>[c.id,c.review]),[[live[0].id,undefined]]);
});
test('leaving the tab during an active request cancels it without publishing stale results',async t=>{
  const controller=new AbortController();let cancelled=false;
  t.mock.method(globalThis,'fetch',async(_url:string,init:RequestInit)=>{
    controller.abort();cancelled=!!init.signal?.aborted;
    return Response.json({items:[hint(1)]});
  });
  await searchFeeds(controller.signal,()=>assert.fail('unexpected progress'),[],true);
  assert.equal(cancelled,true);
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
function hint(n:number,duration=30){
  const c=clip(n,duration);
  return {...c,title:'地铁逃生 透视',preview:`https://media.kwimgs.com/upic/a.mp4?clientCacheKey=${c.id}.mp4`};
}
test('optional screening requires a relevant hint, preview and eligible duration, never a review',()=>{
  const a=hint(1),b=hint(2,88);
  const pool=[a,a,b,hint(3),hint(4),hint(5),hint(6,301),{...hint(7),title:'Metro Royale highlights'},
    {...hint(8),title:'PUBG ESP'}, {...hint(9),preview:undefined},{...hint(10),title:'地铁逃生 透视 教学'}];
  const feedback={approved:[hint(4)],rejected:[hint(5).id]};
  const matches=screeningPicks([hint(3)],pool,feedback);
  assert.deepEqual(matches.map(c=>c.id),[a.id,b.id]);
  assert.ok(matches.every(c=>!c.review));
  assert.deepEqual(screeningPicks([hint(3)],pool,feedback,[],true).map(c=>c.id),[a.id]);
  assert.deepEqual(topPicks([],pool,feedback),[]);
});
test('expanded search keeps scanning after catalog hits and errors and merges duplicate IDs',async t=>{
  const requests:number[]=[];
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    const v=Number(new URL(url).searchParams.get('variant'));requests.push(v);
    if(v===2)return new Response(null,{status:502});
    return Response.json({items:[hint(1),v===7?hint(9):clip(9)]});
  });
  let callbacks=0;
  await searchFeeds(new AbortController().signal,(rows,report)=>{
    assert.equal(report.done,++callbacks);
    if(report.done===VARIANT_COUNT){
      assert.equal(report.failed,1);assert.equal(rows.length,2);
      assert.deepEqual(screeningPicks([clip(1)],rows,empty).map(c=>c.id),[hint(9).id]);
    }
  },[clip(1)],true);
  assert.equal(callbacks,VARIANT_COUNT);assert.equal(new Set(requests).size,VARIANT_COUNT);
});
test('live scan works without a catalog, preserves partial results on 429 and cancels between feeds',async t=>{
  let requests=0;const controller=new AbortController();
  t.mock.method(globalThis,'fetch',async()=>++requests===2?new Response(null,{status:429}):Response.json({items:[hint(7)]}));
  await searchFeeds(controller.signal,(rows,report)=>{
    assert.equal(rows[0].id,hint(7).id);assert.equal(report.limited,requests===2);
  },[],true);
  assert.equal(requests,2);
  await searchFeeds(controller.signal,()=>controller.abort(),[],true);assert.equal(requests,3);
});
