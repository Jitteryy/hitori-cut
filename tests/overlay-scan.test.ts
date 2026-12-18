import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {feedQueues,metroQueues,parseFrameIndex,withIndexedLinks,parseReviewedCatalog,type Candidate} from '../src/discovery';
import {tracedBox,scanBatch,scanCandidate} from '../src/overlay-scan';

function clip(id:string):Candidate{
  return {id,title:'PUBG Metro Royale ESP gameplay',duration:30,url:`https://www.kuaishou.com/short-video/${id}`,preview:`https://media.kwimgs.com/upic/a.mp4?clientCacheKey=${id}.mp4`};
}
const votes={approved:[],rejected:[]};
test('all queues require Metro combat and visual evidence even for previously saved IDs',()=>{
  const gameplay={...clip('3xplain01'),title:'PUBG Metro Royale highlights'};
  const fake={...clip('3xfake001'),review:{at:5,note:'fake',metroCombat:true},detectedAt:2};
  const verified={...clip('3xknown01'),review:{at:8,note:'Tracer',metroCombat:true}};
  const rows=[gameplay,fake,verified];
  const pool=feedQueues([verified],rows,votes);
  assert.deepEqual(metroQueues(pool,new Map()).fresh.map(c=>c.id),[verified.id]);
  const exhausted=feedQueues([verified],rows,{...votes,rejected:[verified.id,gameplay.id],later:[fake.id]});
  const result=metroQueues(exhausted,new Map());
  assert.deepEqual(result.fresh,[]);assert.deepEqual(result.later,[]);
  assert.deepEqual(result.skipped.map(c=>c.id),[verified.id]);
  assert.deepEqual(metroQueues(pool,new Map([[fake.id,4],[gameplay.id,2]])).fresh.map(c=>[c.id,c.review?.at,c.detectedAt]),[[verified.id,8,undefined],[fake.id,undefined,4]]);
});
test('the background index repopulates an exhausted queue and survives preview expiry',()=>{
  const catalog=parseReviewedCatalog(JSON.parse(readFileSync(new URL('../public/discovery/metro.json',import.meta.url),'utf8')));
  const feedback={approved:[catalog[0]],later:[catalog[1].id],rejected:catalog.slice(2).map(c=>c.id)};
  const card={...clip('3x1111111111111'),title:'#地铁逃生 #地铁逃生ios改文件'};
  const data={version:1,updated:123,checked:[card.id],pending:0,failed:0,matches:{[card.id]:['glow',1.25,30]}};
  const index=parseFrameIndex(data);
  const pool=feedQueues(catalog,[card],feedback);
  assert.deepEqual(metroQueues(pool,new Map()).fresh,[]);
  const found=metroQueues(pool,new Map(),index);
  assert.deepEqual(found.fresh.map(c=>[c.id,c.detectedAt,c.preview]),[[card.id,1.25,card.preview]]);
  assert.equal(found.later.length,1);assert.equal(found.skipped.length,catalog.length-2);
  const after=feedQueues(catalog,withIndexedLinks([],index),{...feedback,later:[...feedback.later,card.id]},[],true);
  assert.equal(metroQueues(after,new Map(),index).later[0].detectedAt,1.25);
  assert.deepEqual(metroQueues(after,new Map(),index).fresh,[]);
  for(const bad of [['training',3,30],['box',-1,30],['box',8,8],['glow','2',30],['__proto__',1,30]]){
    assert.equal(parseFrameIndex({...data,matches:{[card.id]:bad}}).matches.size,0);
  }
  assert.throws(()=>parseFrameIndex({...data,version:2}));
});
test('older mixed catalogs, replay and training entries never qualify',()=>{
  const data=JSON.parse(readFileSync(new URL('../public/discovery/metro.json',import.meta.url),'utf8'));
  const catalog=parseReviewedCatalog(data);
  assert.ok(catalog.length>0&&catalog.every(c=>c.review?.metroCombat));
  const legacy={...data[0],review:{...data[0].review,kind:'visible-enemy-overlay'}};
  for(const row of [legacy,{...data[0],tags:['ESP']},...['Replay','Training','Edited'].map(tag=>({...data[0],tags:[...data[0].tags,tag]}))]){
    assert.deepEqual(metroQueues(feedQueues(parseReviewedCatalog([row]),[],votes),new Map()).fresh,[]);
  }
});
test('automatic candidates need all three signals, not an author or a general PUBG tag',()=>{
  const card=clip('3xtest001');
  assert.equal(scanCandidate(card),true);
  assert.equal(scanCandidate({...card,title:'地铁逃生透视实战'}),true);
  for(const title of ['PUBG ESP gameplay','地铁逃生 #外挂','Metro Royale gameplay','Metro Royale ESP','地铁逃生透视实战 巡查员','地铁逃生透视实战 后期ps','Metro Royale ESP gameplay training','Metro Royale gameplay ESP replay']){
    assert.equal(scanCandidate({...card,title,author:'Metro Royale ESP gameplay'}),false);
  }
});
test('manual search samples fresh Metro clips without treating captions as visual matches',()=>{
  const cards=Array.from({length:10},(_,i)=>({...clip('3xmanual'+i),title:'地铁逃生 改文件'}));
  const strong=clip('3xstrong1');
  const rows=[{...clip('3xnotplay'),title:'Metro Royale ESP gameplay training'},...cards,strong];
  const scanned=new Set([cards[0].id]);
  const batch=scanBatch(rows,scanned,new Map([[cards[1].id,cards[1]]]));
  assert.deepEqual(batch,[strong,...cards.slice(2,6)]);
  const pool=feedQueues([],rows,votes);
  assert.equal(metroQueues(pool,new Map()).fresh.length,0);
  assert.deepEqual(metroQueues(pool,new Map([[cards[2].id,3]])).fresh.map(c=>c.id),[cards[2].id]);
});
test('plain silhouettes and HUD boxes without a tracer do not qualify',()=>{
  const pixels=new Uint8ClampedArray(640*360*4);
  const paint=(x:number,y:number)=>pixels.set([250,10,0,255],(y*640+x)*4);
  for(let y=140;y<180;y++)for(let x=410;x<=430;x++){
    if(x===410||x===430||y===140||y===179)paint(x,y);
    paint(x-180,y);
  }
  assert.equal(tracedBox(pixels),undefined);
  for(let y=0;y<139;y++)paint(Math.round(320+100*y/140),y);
  assert.deepEqual(tracedBox(pixels),{x:420,y:140});
});
