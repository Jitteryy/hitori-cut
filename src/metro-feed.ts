import {loadReferences,watchedIds,type Candidate,type Feedback} from './discovery';
import refused from './metro-refused.json';

// scripts/metro_index.py searches Kuaishou on a schedule and publishes this library.
// A clip gets here by its frames only, so the feed never has to trust a caption.
const LIBRARY='https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-index/library.json';
export type Clip=Candidate&{duration:number;preview:string;added:number;clarity:number;size:number;coverage:number;fight:number;likeness:number;ratio:number;moments:number[];style:number[]};
export type Library={updated:number;checked:number;foundToday:number;clips:Clip[]};

function object(value:unknown):Record<string,unknown>{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};}
const count=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const share=(value:unknown)=>typeof value==='number'&&value>=0&&value<=100?value/100:0;
// The painted share of the picture in thousandths. Every doubling counts the same, 40 already fills the eye.
const size=(value:unknown)=>typeof value==='number'&&value>=0&&value<=1000?Math.min(1,Math.log1p(value)/Math.log1p(40)):.5;
const words=(value:unknown,max:number)=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,max):'';
function previewLink(value:unknown){
  if(typeof value!=='string'||value.length>400)return '';
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&/\.(?:kwimgs\.com|yximgs\.com|kwaicdn\.com|kwai\.net)$/.test(url.hostname)
      &&/^\/upic\/[A-Za-z0-9_=/-]+\.mp4$/.test(url.pathname)?url.origin+url.pathname:'';
  }catch{return '';}
}
function direction(value:unknown){
  if(typeof value!=='string'||!/^[A-Za-z0-9+/]{4,256}={0,2}$/.test(value))return [];
  const raw=[...atob(value)].map(c=>c.charCodeAt(0)<<24>>24),length=Math.hypot(...raw);
  return length?raw.map(v=>v/length):[];
}
export function parseLibrary(value:unknown,longest=600):Library{
  const {version,updated,checked,rounds,items}=object(value);
  if(version!==2||!count(updated)||!updated||!count(checked)||!Array.isArray(items))throw new Error('Неверный ответ автопоиска.');
  const clips=new Map<string,Clip>();
  for(const row of items.slice(-3000)){
    const {id,t,a,d,p,n,s,z,c,f,r,x,m,v}=object(row),preview=previewLink(p);
    if(typeof id!=='string'||!/^3x[a-z0-9]{13}$/.test(id)||Object.hasOwn(refused,id)||!preview||!count(n)||typeof d!=='number'||!(d>0&&d<=longest))continue;
    const moments=Array.isArray(m)?m.filter((at):at is number=>typeof at==='number'&&at>=0&&at<d).slice(0,12):[];
    clips.set(id,{id,url:'https://www.kuaishou.com/short-video/'+id,title:words(t,280)||'Metro Royale',author:words(a,80)||undefined,duration:d,preview,
      added:n,clarity:share(s),size:size(z),coverage:share(c),fight:share(f),likeness:share(r),ratio:typeof x==='number'&&x>=.3&&x<=3?x:16/9,moments,detectedAt:moments[0],style:direction(v)});
  }
  const recent=Array.isArray(rounds)?rounds.filter((row):row is number[]=>Array.isArray(row)&&count(row[0])&&row[0]>updated-86400&&count(row[3])):[];
  return {updated,checked,foundToday:recent.reduce((sum,row)=>sum+row[3],0),clips:[...clips.values()]};
}
async function loadLibrary(options:RequestInit){
  const response=await fetch(LIBRARY,{credentials:'omit',referrerPolicy:'no-referrer',...options});
  if(!response.ok)throw new Error('Библиотека роликов недоступна.');
  return parseLibrary(await response.json());
}
/** What the browser kept from the last visit, so that the first clip does not wait for GitHub. */
export const lastLibrary=(signal:AbortSignal)=>loadLibrary({signal,cache:'force-cache'});
export async function fetchLibrary(signal:AbortSignal){
  try{return await loadLibrary({signal,cache:'no-cache'});}
  catch(error){
    // The browser's copy from the last visit beats an empty feed when GitHub does not answer.
    return loadLibrary({signal:AbortSignal.timeout(5000),cache:'force-cache'}).catch(()=>{throw error;});
  }
}

// Taste starts from the owner's own edits: the scanner measures how close the overlay
// of a clip is to theirs (`likeness`). Every vote then pulls similar clips up or down.
type Vote={style:number[];author?:string};
export type Taste={liked:Vote[];disliked:Vote[]};
export function learnTaste(clips:Clip[],feedback:Feedback):Taste{
  const byId=new Map(clips.map(c=>[c.id,c]));
  const votes=(ids:string[])=>ids.slice(-120).flatMap(id=>{const c=byId.get(id);return c?[{style:c.style,author:c.author}]:[];});
  return {liked:votes([...feedback.approved.map(c=>c.id),...loadReferences().map(r=>r.id),...(feedback.later??[])]),disliked:votes(feedback.rejected)};
}
const similar=(a:number[],b:number[])=>a.length&&a.length===b.length?a.reduce((sum,v,i)=>sum+v*b[i],0):0;
function pull(clip:Clip,votes:Vote[]){
  if(!votes.length)return 0;
  const nearest=votes.map(v=>similar(v.style,clip.style)).sort((a,b)=>b-a).slice(0,3);
  // One vote is a hint, five are a preference.
  return Math.max(0,nearest.reduce((sum,v)=>sum+v,0)/nearest.length)*votes.length/(votes.length+3);
}
export function appeal(clip:Clip,taste:Taste){
  const length=clip.duration<=8?.4:clip.duration<=60?1:Math.max(.25,60/clip.duration);
  const by=(votes:Vote[])=>clip.author?votes.filter(v=>v.author===clip.author).length:0;
  return .3*clip.likeness+.3*clip.size+.08*clip.clarity+.12*clip.coverage+.06*clip.fight+.14*length
    +.4*(pull(clip,taste.liked)-pull(clip,taste.disliked))+.05*Math.min(3,by(taste.liked))-.12*Math.min(3,by(taste.disliked));
}
// Best first, without a run of clips from the same author.
export function rankClips(clips:Clip[],taste:Taste){
  const waiting=clips.map(clip=>({clip,value:appeal(clip,taste)})).sort((a,b)=>b.value-a.value||b.clip.added-a.clip.added);
  const result:Clip[]=[];
  while(waiting.length){
    const near=new Set(result.slice(-3).map(c=>c.author).filter(Boolean));
    const next=waiting.slice(0,40).findIndex(({clip})=>!near.has(clip.author));
    result.push(waiting.splice(Math.max(0,next),1)[0].clip);
  }
  return result;
}
// Clips the owner has already used or refused never come back by themselves.
export function hiddenClips(feedback:Feedback){
  return new Set([...feedback.approved.map(c=>c.id),...feedback.rejected,...(feedback.later??[]),...loadReferences().map(r=>r.id)]);
}
export function bestClips(clips:Clip[],feedback:Feedback,limit=10){
  const hidden=hiddenClips(feedback),authors=new Map<string,number>();
  return rankClips(clips.filter(c=>!hidden.has(c.id)),learnTaste(clips,feedback)).filter(({author})=>{
    if(!author)return true;
    authors.set(author,(authors.get(author)??0)+1);
    return authors.get(author)!<=2;
  }).slice(0,limit);
}

export type Slot={key:string;clip:Clip;again:boolean;/** How often the clip was shown before. */take?:number};
/** How often each clip was shown, the one shown longest ago first. */
export type Seen=ReadonlyMap<string,number>;
/**
 * The endless queue. Slots up to `position` were shown and stay in place; everything after
 * it is planned again, so new finds and every vote take effect from the very next clip.
 * When unseen clips run out, the one shown longest ago repeats, openly marked with `again`.
 */
export function planFeed(shown:Slot[],clips:Clip[],feedback:Feedback,seen:Seen,ahead=12):Slot[]{
  const hidden=hiddenClips(feedback),taste=learnTaste(clips,feedback);
  const queue=shown.filter(slot=>!hidden.has(slot.clip.id));
  const used=new Set(queue.map(slot=>slot.clip.id));
  const open=clips.filter(c=>!hidden.has(c.id));
  for(const clip of rankClips(open.filter(c=>!seen.has(c.id)&&!used.has(c.id)),taste))queue.push({key:clip.id,clip,again:false});
  const views=new Map(seen),byId=new Map(open.map(c=>[c.id,c]));
  const view=(id:string)=>{const before=views.get(id)??0;views.delete(id);views.set(id,before+1);return before;};
  for(const slot of queue)view(slot.clip.id);
  for(const target=shown.length+ahead;queue.length<target&&byId.size;){
    // By now every clip that is left was shown at least once.
    const clip=byId.get([...views.keys()].find(id=>byId.has(id))!)!;
    queue.push({key:`${clip.id}:${queue.length}`,clip,again:true,take:view(clip.id)});
  }
  return queue;
}
export function seenClips():Seen{
  const views=new Map<string,number>();
  for(const id of watchedIds()){const before=views.get(id)??0;views.delete(id);views.set(id,before+1);}
  return views;
}
/**
 * Where a clip opens. For the first time just before the first visible overlay; every repeat opens at another fight,
 * so a clip of three minutes is not the same ten seconds again and again.
 */
export function openingOf(clip:Clip,take=0,kills:readonly number[]=[]){
  const first=clip.moments[0]??0,opening=first>3?first-1.5:0;
  if(!take)return opening;
  const spots=[opening];
  // The enemy is seen for a while before the kill.
  for(const at of kills.length?kills.map(at=>at-3):clip.moments.map(at=>at-1.5))if(at-spots.at(-1)!>=10&&clip.duration-at>=4)spots.push(at);
  return spots[take%spots.length];
}
/** The same file lies on two servers. Each of them hangs now and then, hardly ever both. */
export function otherServer(preview:string){
  return /^https:\/\/t[xy]mov2\./.test(preview)?preview.replace(/^(https:\/\/t)([xy])/,(_,start,letter)=>start+(letter==='x'?'y':'x')):'';
}
export function clipsIn(ids:string[]|undefined,clips:Clip[]){
  const byId=new Map(clips.map(c=>[c.id,c]));
  return [...(ids??[])].reverse().flatMap(id=>byId.get(id)??[]);
}
// "3 минуты назад": the owner should see at a glance that the search is alive.
export function since(updated:number,now=Date.now()/1000){
  const minutes=Math.max(0,Math.round((now-updated)/60)),rule=new Intl.RelativeTimeFormat('ru',{numeric:'auto'});
  return minutes<1?'только что':minutes<60?rule.format(-minutes,'minute'):minutes<2880?rule.format(-Math.round(minutes/60),'hour'):rule.format(-Math.round(minutes/1440),'day');
}
