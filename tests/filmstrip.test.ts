import assert from 'node:assert/strict';
import test from 'node:test';
import type {Segment,VideoSource} from '../src/contracts';
import {loadFilmstrip,planFilmstrip} from '../src/use-filmstrip';

const source=(id:string)=>({id,url:id,file:{} as File,duration:120} as VideoSource);
const piece=(id:string,start:number,duration:number,sourceId='A')=>({id,sourceId,start,duration} as Segment);

function mockMedia(t:import('node:test').TestContext,adjust=(n:number)=>n){
  const seeks:number[]=[];
  let active=0,peak=0,releases=0;
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(tag:string){
    if(tag==='canvas')return {getContext:()=>({drawImage(){}}),toDataURL:()=>`frame:${seeks.at(-1)}`};
    let at=0;
    return {duration:120,videoWidth:100,videoHeight:100,onloadeddata:null as null|(()=>void),onseeked:null as null|(()=>void),
      set src(_:string){peak=Math.max(peak,++active);queueMicrotask(()=>this.onloadeddata?.());},
      set currentTime(n:number){at=adjust(n);seeks.push(n);queueMicrotask(()=>this.onseeked?.());},get currentTime(){return at;},
      removeAttribute(){},load(){active--;releases++;}};
  }}});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'document',previous);else Reflect.deleteProperty(globalThis,'document');});
  return {seeks,stats:()=>({active,peak,releases})};
}

test('short, disjoint kept ranges get their own frames; repeated files decode sequentially and undo reuses exact timestamps',async t=>{
  const media=mockMedia(t),sources=[source('A'),source('B')];
  const segments=[piece('tail',110,.01),piece('short',10,.01),piece('other',30,.01,'B')];
  const plan=planFilmstrip(sources,segments,.03);
  let strips:Record<string,string[]>={};
  const run=()=>loadFilmstrip(plan,new AbortController().signal,result=>{strips=result;});
  await run();
  for(const s of segments){
    assert.ok(strips[s.id].length>=2);
    for(const url of strips[s.id]){const at=Number(url.slice(6));assert.ok(at>s.start&&at<s.start+s.duration);}
  }
  assert.ok(media.seeks[0]<11); // Sorted seeks, not segment order.
  await run();assert.deepEqual(media.stats(),{active:0,peak:1,releases:2});
});

test('quantized or clamped seek outside a kept range is not published, even on a cache hit',async t=>{
  const media=mockMedia(t,()=>.75),sources=[source('A')],signal=new AbortController().signal;
  // Both ask for time 1. The reported .75 is kept by the original range only.
  await loadFilmstrip(planFilmstrip(sources,[piece('broad',0,2)],12),signal,r=>assert.equal(r.broad.length,1));
  await loadFilmstrip(planFilmstrip(sources,[piece('narrow',.875,.25)],12),signal,r=>assert.deepEqual(r,{}));
  assert.deepEqual(media.seeks,[1]);
});

test('aborting a pending decoder releases media and prevents publication or subsequent decoders',async t=>{
  const media=mockMedia(t),controller=new AbortController();
  const job=loadFilmstrip(planFilmstrip([source('A'),source('B')],[piece('a',0,3),piece('b',2,3,'B')],6),controller.signal,()=>assert.fail());
  controller.abort();await job;assert.deepEqual(media.stats(),{active:0,peak:1,releases:1});
});

test('cache stays bounded across many edits to the same file',async t=>{
  const media=mockMedia(t),sources=[source('A')];
  const run=(i:number)=>loadFilmstrip(planFilmstrip(sources,[piece('s',i,1)],6),new AbortController().signal,()=>{});
  for(let i=0;i<65;i++)await run(i);
  await run(64);assert.equal(media.seeks.length,65);
  await run(0);assert.equal(media.seeks.length,66);
});
