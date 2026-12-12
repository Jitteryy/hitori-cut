import {IMPORT_API} from './import-contracts';

export type Candidate = {id:string;url:string;title:string;author?:string;duration?:number;tags?:string[];preview?:string;review?:{at:number;note:string;variant?:number}};
export type Feedback = {approved:Candidate[];rejected:string[]};
export const VARIANT_COUNT = 8;
const VOTES='hitori-cut:discovery:v1', IMPORTS='hitori-cut:discovery-imports:v1';
const videoId=/^[A-Za-z0-9_-]{8,64}$/;
const clean=(s:unknown,max:number)=>typeof s==='string'?s.trim().slice(0,max):'';
function object(value:unknown):Record<string,unknown>{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function canonicalId(raw:unknown){
  if(typeof raw!=='string')return '';
  try{const u=new URL(raw);if(u.protocol!=='https:'||!['www.kuaishou.com','kuaishou.com'].includes(u.hostname)||u.port||u.username||u.password)return '';
    return /^\/short-video\/([A-Za-z0-9_-]{8,64})\/?$/.exec(u.pathname)?.[1]??'';
  }catch{return '';}
}
function previewUrl(raw:unknown,id:string){
  if(typeof raw!=='string'||raw.length>4096)return undefined;
  try{const u=new URL(raw),key=u.searchParams.get('clientCacheKey')??'';
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/\.(?:kwimgs\.com|yximgs\.com|kwaicdn\.com|kwai\.net)$/.test(u.hostname)&&u.pathname.startsWith('/upic/')&&u.pathname.endsWith('.mp4')&&new RegExp('^'+id+'(?:_[a-z0-9]+)*\\.mp4$').test(key)?u.href:undefined;
  }catch{return undefined;}
}
export function parseCandidates(data:unknown,max=200):Candidate[]{
  if(!Array.isArray(data))return [];
  const seen=new Set<string>(),items:Candidate[]=[];
  for(const row of data.slice(0,max)){
    const r=object(row),id=canonicalId(r.url),title=clean(r.title,320);
    if(!id||id!==r.id||seen.has(id)||!title)continue;
    seen.add(id);items.push({id,url:'https://www.kuaishou.com/short-video/'+id,title,author:clean(r.author,100)||undefined,
      duration:typeof r.duration==='number'&&Number.isFinite(r.duration)&&r.duration>0&&r.duration<=86400?r.duration:undefined,
      tags:Array.isArray(r.tags)?r.tags.slice(0,12).map(v=>clean(v,48)).filter(Boolean):undefined,preview:previewUrl(r.preview,id)});
  }
  return items;
}
function read(key:string):unknown{try{return JSON.parse(localStorage.getItem(key)??'null');}catch{return null;}}
export function loadFeedback():Feedback{
  const r=object(read(VOTES)),approved=parseCandidates(r.approved,10000),kept=new Set(approved.map(c=>c.id));
  return {approved,rejected:Array.isArray(r.rejected)?[...new Set(r.rejected.filter((s):s is string=>typeof s==='string'&&videoId.test(s)&&!kept.has(s)))]:[]};
}
// Let the view distinguish durable decisions from session-only decisions (quota/private browsing).
export function saveFeedback(value:Feedback):void{localStorage.setItem(VOTES,JSON.stringify({approved:value.approved.map(({preview:_,...item})=>item),rejected:value.rejected}));}
type Reference={id:string;title:string};
function loadReferences():Reference[]{const r=read(IMPORTS);return Array.isArray(r)?r.slice(-500).flatMap(row=>{const {id,title}=object(row);return typeof id==='string'&&typeof title==='string'?[{id,title}]:[];}):[];}
export function recordImported(url:string,title=''):void{
  const id=canonicalId(url),text=clean(title,320);
  if(!id&&!text)return;
  try{const refs=loadReferences().filter(r=>id?r.id!==id:r.title!==text);refs.push({id,title:text});localStorage.setItem(IMPORTS,JSON.stringify(refs.slice(-500)));}catch{/* Never interrupt a successful import. */}
}
// Signals describe the clip, not a claim that an individual player was cheating.
const metro=/地铁逃生|地鐵逃生|metro\s*royale|метро\s*(?:рояль|роял)/i;
const signals=[metro,/自瞄|锁头|透视|科技|追踪|骨骼|上色|人物染色|esp\b|aimbot|чит[а-я]*/i,/击杀|淘汰|[0-9]+杀|一穿[三四多]|灭队|连杀|反杀|击倒|甩狙|高光|集锦|[1１]v[2346]|腰射|highlights?|squad\s*wipe|килл|нок[аи]?\b/i,/辐射区|烽火荣都|实验基地|冰河禁区|苏尔南|雪地|楼梯|radiation/i,/实战|打图|第一视角|gameplay|геймплей|\bADS\b|montage|подсветка/i,/pubg\s*m(?:obile)?|国际服|pubg地铁/i];
const offTopic=/下载|兑换码|灵敏度设置|开箱|抽金箱|赤手空拳|穿搭|怎么安装|教程|科技讲解|免费领取|鼠标宏|改文件|无畏契约|穿越火线|永劫无间|how to install|download (?:hack|cheat)|настройк[аи] чита/i;
const caption=(c:Candidate)=>[c.title,...(c.tags??[])].join(' ');
export type ArchiveSample={name:string;duration:number};
export function rankCandidates(items:Candidate[],feedback:Feedback,exclude:string[]=[],archive:ArchiveSample[]=[]):Candidate[]{
  const refs=loadReferences(),seen=new Set([...exclude,...feedback.rejected,...feedback.approved.map(c=>c.id),...refs.map(r=>r.id)]);
  const likes=feedback.approved.slice(-40),titles=[...likes.map(caption),...refs.slice(-40).map(r=>r.title),...archive.map(r=>r.name)];
  const lengths=[...likes.map(c=>c.duration),...archive.map(c=>c.duration)].filter((n):n is number=>!!n&&n<=300).sort((a,b)=>a-b);
  const typical=lengths[Math.floor(lengths.length/2)];
  const weights=[7,5,5,2,3,2].map((base,i)=>base+Math.min(3,titles.filter(t=>signals[i].test(t)).length));
  const authors=new Set(likes.map(c=>c.author).filter(Boolean));
  function score(c:Candidate){
    const t=caption(c),d=c.duration;
    const lengthScore=d&&typical?6*Math.min(typical/d,d/typical):d&&d>=14&&d<=35?4:d&&d<=95?1:0;
    return signals.reduce((n,re,i)=>n+(re.test(t)?weights[i]:0),0)+(authors.has(c.author)?4:0)
      +(/雪地|冰河禁区|snow|楼梯|仓库|indoor/i.test(t)?1:0)+lengthScore;
  }
  return items.filter(c=>{const t=caption(c);if(seen.has(c.id)||offTopic.test(t)||!metro.test(t)||!(signals.slice(1,5).some(re=>re.test(t))||/\bm4(?:16)?\b|p90|mk14|对枪|枪法|瞄准/i.test(t)))return false;seen.add(c.id);return true;}).map(c=>({c,n:score(c)})).sort((a,b)=>b.n-a.n).map(r=>r.c);
}
export function matchReason(c:Candidate){
  const t=caption(c);
  if(c.review)return 'Подсветка за укрытием';
  if(/一穿四|1v4|１v４/i.test(t))return 'Один против четверых';
  if(/透视|骨骼|esp\b/i.test(t))return 'Упоминание подсветки';
  if(/追踪/.test(t))return 'Упоминание трекинга';
  if(signals[2].test(t))return 'Боевые моменты';
  if(signals[1].test(t))return 'Упоминание игровых модификаций';
  if(signals[3].test(t))return 'Локации Metro Royale';
  return 'Геймплей Metro Royale';
}

// Only a catalog ID can enter the verified group. The rest stay metadata matches.
export function topPicks(catalog:Candidate[],live:Candidate[],feedback:Feedback,archive:ArchiveSample[]=[],verifiedOnly=false,shortOnly=false){
  const verified=catalog.filter(c=>c.review),ids=new Set(verified.map(c=>c.id));
  const previews=new Map(live.filter(c=>c.preview).map(c=>[c.id,c.preview]));
  const pool=verified.map(c=>({...c,preview:previews.get(c.id)}));
  if(!verifiedOnly)for(const c of live)if(!ids.has(c.id))pool.push({...c,review:undefined,preview:previews.get(c.id)});
  const ranked=rankCandidates(pool.filter(c=>!shortOnly||!!c.duration&&c.duration<=60),feedback,[],archive);
  const authors=new Set<string>(),first:Candidate[]=[],remaining:Candidate[]=[];
  for(const c of ranked){
    if(c.review)continue;
    if(c.author&&authors.has(c.author))remaining.push(c);
    else {first.push(c);if(c.author)authors.add(c.author);}
  }
  return [...ranked.filter(c=>c.review),...first,...remaining].slice(0,10);
}

// The provider admits a single uncached search at once. Keep partial results
// on timeout and stop requesting immediately on cancellation or rate limiting.
export async function searchFeeds(signal:AbortSignal,progress:(items:Candidate[],done:number,failed:number)=>void){
  const items:Candidate[]=[];let done=0,failed=0;
  for(const variant of [7,0,2,1,4,3,5,6]){
    if(signal.aborted)return;
    const controller=new AbortController(),stop=()=>controller.abort();
    signal.addEventListener('abort',stop,{once:true});
    const timer=setTimeout(stop,7500);
    let limited=false;
    try{items.push(...await fetchCandidates(variant,controller.signal));}
    catch(error){failed++;limited=error instanceof RateLimit;}
    finally{clearTimeout(timer);signal.removeEventListener('abort',stop);}
    if(signal.aborted)return;
    progress([...items],++done,failed);
    if(limited||failed===3&&failed===done)return;
  }
}
class RateLimit extends Error{}
async function json(url:string,signal:AbortSignal){
  const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok){if(response.status===429)throw new RateLimit('Слишком много запросов. Повтори подбор позже.');throw new Error('Источник поиска недоступен.');}
  return response.json() as Promise<unknown>;
}
export async function fetchCandidates(variant:number,signal:AbortSignal):Promise<Candidate[]>{
  if(!Number.isInteger(variant)||variant<0||variant>=VARIANT_COUNT)throw new Error('Неизвестное направление поиска.');
  const data=object(await json(`${IMPORT_API}/api/kuaishou/discover?variant=${variant}`,signal));
  if(!Array.isArray(data.items))throw new Error('Поиск вернул некорректный список.');return parseCandidates(data.items);
}
// Only the same-origin, human-reviewed catalog can vouch for a visible overlay.
// Live SSR captions, hashtags, votes and identical-looking titles cannot add a new ID.
export function parseReviewedCatalog(data:unknown):Candidate[]{
  if(!Array.isArray(data))return [];
  return data.slice(0,200).flatMap(row=>{
    const card=parseCandidates([row])[0],r=object(object(row).review),note=clean(r.note,300);
    if(!card||r.kind!=='visible-enemy-overlay'||!card.duration||typeof r.at!=='number'||!Number.isFinite(r.at)||r.at<0||r.at>=card.duration||!note)return [];
    const variant=typeof r.variant==='number'&&Number.isInteger(r.variant)&&r.variant>=0&&r.variant<VARIANT_COUNT?r.variant:undefined;
    return [{...card,review:{at:r.at,note,variant}}];
  });
}
export function reviewedMatches(catalog:Candidate[],live:Candidate[],feedback:Feedback){
  const byId=new Map(live.map(c=>[c.id,c]));
  return rankCandidates(catalog.filter(c=>c.review).map(c=>({...c,preview:byId.get(c.id)?.preview})),feedback);
}
export async function loadCatalog(signal:AbortSignal):Promise<Candidate[]>{
  const data=await json(`${import.meta.env?.BASE_URL??'/hitori-cut/'}discovery/metro.json`,signal);
  if(!Array.isArray(data))throw new Error('Подборка недоступна.');return parseReviewedCatalog(data);
}
