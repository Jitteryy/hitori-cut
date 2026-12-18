import test from 'node:test';
import assert from 'node:assert/strict';
import {feedQueues,overlayPicks,type Candidate} from '../src/discovery';
import {hasSilhouettes,scanCandidate} from '../src/overlay-scan';

function clip(id:string):Candidate{
  return {id,title:'PUBG Metro Royale ESP wallhack 骨骼',duration:30,url:`https://www.kuaishou.com/short-video/${id}`,preview:`https://media.kwimgs.com/upic/a.mp4?clientCacheKey=${id}.mp4`};
}
const votes={approved:[],rejected:[]};
test('the ESP tab never fills with caption claims, forged timestamps or plain gameplay',()=>{
  const gameplay={...clip('3xplain01'),title:'PUBG Metro Royale highlights'};
  const fake={...clip('3xfake001'),review:{at:5,note:'fake'},detectedAt:2};
  const verified={...clip('3xknown01'),title:'Review replay',review:{at:8,note:'Three silhouettes'}};
  const rows=[gameplay,fake,verified];
  const {fresh}=feedQueues([verified],rows,votes);
  assert.equal(fresh.length,3);
  assert.deepEqual(overlayPicks(fresh,new Map()).map(c=>c.id),[verified.id]);
  assert.deepEqual(overlayPicks(feedQueues([verified],rows,{...votes,rejected:[verified.id]}).fresh,new Map()),[]);
  assert.equal(scanCandidate(gameplay),false);
  assert.equal(scanCandidate(fresh[1]),true);
  assert.equal(scanCandidate(verified),false);
  assert.equal(scanCandidate({...gameplay,title:'地铁逃生开透视 #和平精英巡查员'}),false);
  assert.deepEqual(overlayPicks([{...verified,tags:['Replay']}],new Map()),[]);
  const hits=overlayPicks(fresh,new Map([[fake.id,4],[gameplay.id,100]]));
  assert.deepEqual(hits.map(c=>[c.id,c.review?.at,c.detectedAt]),[[verified.id,8,undefined],[fake.id,undefined,4]]);
});
test('a single bright figure, rectangular UI and border elements are insufficient',()=>{
  const pixels=new Uint8ClampedArray(640*360*4);
  function figure(x:number,y:number,solid=false){
    for(let j=0;j<32;j++)for(let i=0;i<14;i++){
      if(solid||j<16||i<4||i>9)pixels.set([250,250,0,255],((y+j)*640+x+i)*4);
    }
  }
  figure(14,140);figure(490,100,true);figure(220,120);
  assert.equal(hasSilhouettes(pixels),false);
  figure(411,141);
  assert.equal(hasSilhouettes(pixels),true);
});
