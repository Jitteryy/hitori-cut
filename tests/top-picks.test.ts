import test from 'node:test';
import assert from 'node:assert/strict';
import {type Candidate,topPicks,searchFeeds} from '../src/discovery';
const empty={approved:[],rejected:[]};
function clip(n:number,duration=30):Candidate{
  const id=`3xsample${n}`;
  return {id,url:`https://www.kuaishou.com/short-video/${id}`,title:'Metro Royale highlights',author:`user${n}`,duration};
}
test('a verified ID comes first, live badges are ignored and the limit follows filtering',()=>{
  const reviewed={...clip(7,80),review:{at:14,note:'Visible overlay'}};
  const live=Array.from({length:20},(_,i)=>clip(i));
  live[0].review=reviewed.review;
  const top=topPicks([reviewed],[live[1],...live],empty);
  assert.equal(top.length,10);assert.equal(new Set(top.map(c=>c.id)).size,10);
  assert.equal(top[0].id,reviewed.id);assert.equal(top.filter(c=>c.review).length,1);
  assert.deepEqual(topPicks([reviewed],live,empty,[],true,true),[]);
  assert.equal(topPicks([reviewed],live,empty,[],true).length,1);
  assert.equal(topPicks([],live,{approved:[live[1]],rejected:[live[0].id]})[0].id,live[2].id);
});
test('local archive length changes order, repeated authors do not crowd out others',()=>{
  const a=clip(1),b=clip(2,84),c={...clip(3),author:a.author};
  assert.deepEqual(topPicks([],[a,c,b],empty).map(c=>c.id),[a.id,b.id,c.id]);
  assert.equal(topPicks([],[a,b],empty,[{name:'test',duration:80}])[0].id,b.id);
});
test('search combines all directions sequentially and stops on rate limits',async t=>{
  const controller=new AbortController();let active=0,requests=0;
  t.mock.method(globalThis,'fetch',async()=>{
    requests++;active++;assert.equal(active,1);await Promise.resolve();active--;
    return requests===10?new Response(null,{status:429}):Response.json({items:[clip(requests)]});
  });
  await searchFeeds(controller.signal,(rows,count)=>assert.equal(rows.length,count));assert.equal(requests,8);
  await searchFeeds(controller.signal,()=>{});assert.equal(requests,10);
  await searchFeeds(controller.signal,()=>controller.abort());assert.equal(requests,11);
});
