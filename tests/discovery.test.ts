import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCandidates,parseReviewedCatalog,reviewedMatches,rankCandidates,saveFeedback,loadFeedback,recordImported,fetchCandidates} from '../src/discovery';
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
test('invalid variant never makes a request',async()=>{await assert.rejects(()=>fetchCandidates(-1,new AbortController().signal));});
