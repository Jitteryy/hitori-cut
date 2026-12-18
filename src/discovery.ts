import {IMPORT_API} from './import-contracts';
import {scanCandidate} from './overlay-scan';

export type Candidate = {id:string;url:string;title:string;author?:string;duration?:number;tags?:string[];preview?:string;detectedAt?:number;review?:{at:number;note:string;variant?:number;metroCombat?:boolean}};
export type Feedback = {approved:Candidate[];rejected:string[];later?:string[]};
export type ReviewQueue = 'fresh'|'later'|'skipped';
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
// Only store IDs for bookmarks and skips. A stale or tampered entry cannot
// supply a title, preview URL, or evidence that a clip was reviewed.
function normalizeFeedback(r:Record<string,unknown>):Feedback{
  const approved=parseCandidates(r.approved,10000).map(({preview:_,...card})=>card);
  const seen=new Set(approved.map(c=>c.id));
  function ids(rows:unknown):string[]{
    if(!Array.isArray(rows))return [];
    const result:string[]=[];
    for(const id of rows){
      if(typeof id!=='string'||!videoId.test(id)||seen.has(id))continue;
      result.push(id);seen.add(id);
    }
    return result;
  }
  return {approved,rejected:ids(r.rejected),later:ids(r.later)};
}
export function loadFeedback():Feedback{return normalizeFeedback(object(read(VOTES)));}
// Let the view distinguish durable decisions from session-only decisions (quota/private browsing).
export function saveFeedback(value:Feedback):void{localStorage.setItem(VOTES,JSON.stringify(normalizeFeedback(value)));}
export function moveReview(value:Feedback,item:Candidate,to:ReviewQueue|'approved'):Feedback{
  if(value.approved.some(c=>c.id===item.id))return value;
  const later=(value.later??[]).filter(id=>id!==item.id),rejected=value.rejected.filter(id=>id!==item.id);
  if(to==='later')later.push(item.id);
  if(to==='skipped')rejected.push(item.id);
  return {approved:to==='approved'?[...value.approved,item]:value.approved,later,rejected};
}
// Undo is scoped to an explicit skip, never to an approval or an import.
export function undoSkip(value:Feedback,id:string):Feedback{
  return {...value,rejected:value.rejected.filter(skipped=>skipped!==id)};
}
type Reference={id:string;title:string};
function loadReferences():Reference[]{const r=read(IMPORTS);return Array.isArray(r)?r.slice(-500).flatMap(row=>{const {id,title}=object(row);return typeof id==='string'&&typeof title==='string'?[{id,title}]:[];}):[];}
export function recordImported(url:string,title=''):void{
  const id=canonicalId(url),text=clean(title,320);
  if(!id&&!text)return;
  try{const refs=loadReferences().filter(r=>id?r.id!==id:r.title!==text);refs.push({id,title:text});localStorage.setItem(IMPORTS,JSON.stringify(refs.slice(-500)));}catch{/* Never interrupt a successful import. */}
}
// Signals describe the clip, not a claim that an individual player was cheating.
const metro=/地铁逃生|地鐵逃生|metro\s*royale|метро\s*(?:рояль|роял)/i;
const overlayHint=/透视|透視|骨骼|绘制|人物染色|人物上色|追踪|外挂|\besp\b|wallhack|подсветк|скелет/i;
const signals=[metro,/自瞄|锁头|透视|科技|追踪|骨骼|上色|人物染色|esp\b|aimbot|чит[а-я]*/i,/击杀|淘汰|[0-9]+杀|一穿[三四多]|灭队|连杀|反杀|击倒|甩狙|高光|集锦|[1１]v[2346]|腰射|highlights?|squad\s*wipe|килл|нок[аи]?\b/i,/辐射区|烽火荣都|实验基地|冰河禁区|苏尔南|雪地|楼梯|radiation/i,/实战|打图|第一视角|gameplay|геймплей|\bADS\b|montage|подсветка/i,/pubg\s*m(?:obile)?|国际服|pubg地铁/i];
const offTopic=/下载|兑换码|灵敏度设置|开箱|抽金箱|赤手空拳|穿搭|怎么安装|教程|科技讲解|免费领取|鼠标宏|改文件|无畏契约|穿越火线|永劫无间|how to install|download (?:hack|cheat)|настройк[аи] чита/i;
const caption=(c:Candidate)=>[c.title,...(c.tags??[])].join(' ');
export type ArchiveSample={name:string;duration:number};
export function rankCandidates(items:Candidate[],feedback:Feedback,exclude:string[]=[],archive:ArchiveSample[]=[]):Candidate[]{
  const refs=loadReferences(),seen=new Set([...exclude,...feedback.rejected,...(feedback.later??[]),...feedback.approved.map(c=>c.id),...refs.map(r=>r.id)]);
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
  return items.filter(c=>{const t=caption(c);if(seen.has(c.id)||offTopic.test(t)||!metro.test(t)||!(overlayHint.test(t)||signals.slice(1,5).some(re=>re.test(t))||/\bm4(?:16)?\b|p90|mk14|对枪|枪法|瞄准/i.test(t)))return false;seen.add(c.id);return true;}).map(c=>({c,n:score(c)})).sort((a,b)=>b.n-a.n).map(r=>r.c);
}
// Revisit only reviewed catalog entries, newest decision first. Imported IDs
// and approvals stay excluded even when those decisions came from another view.
export function reviewQueues(catalog:Candidate[],live:Candidate[],feedback:Feedback,archive:ArchiveSample[]=[],shortOnly=false){
  const reviewed=reviewedMatches(catalog,live,{approved:feedback.approved,rejected:[]},archive);
  return splitQueues(reviewed,feedback,shortOnly);
}
function splitQueues(items:Candidate[],feedback:Feedback,shortOnly:boolean){
  const byId=new Map(items.map(c=>[c.id,c]));
  function take(ids:string[]){
    const cards:Candidate[]=[];
    for(let i=ids.length-1;i>=0;i--){
      const card=byId.get(ids[i]);
      if(card){cards.push(card);byId.delete(card.id);}
    }
    return cards;
  }
  const skipped=take(feedback.rejected),later=take(feedback.later??[]);
  const fresh=[...byId.values()].filter(c=>!shortOnly||!!c.duration&&c.duration<=60);
  return {fresh,later,skipped};
}
// Never backfill with text matches, even when every reviewed clip is hidden.
export function topPicks(catalog:Candidate[],live:Candidate[],feedback:Feedback,archive:ArchiveSample[]=[],shortOnly=false){
  return reviewQueues(catalog,live,feedback,archive,shortOnly).fresh.slice(0,10);
}

// Caption hints are useful for ordering a batch, not for certifying or hiding clips.
export function screeningPicks(catalog:Candidate[],live:Candidate[],feedback:Feedback,archive:ArchiveSample[]=[],shortOnly=false){
  const excluded=catalog.map(c=>c.id);
  const pool=live.filter(c=>c.preview&&c.duration&&c.duration<=(shortOnly?60:300)&&overlayHint.test(caption(c))
    && !/巡查|举报|反外挂|封禁|教学|技巧|穿墙教学|anti.?cheat/i.test(caption(c)))
    .map(({review:_,...card})=>card);
  return rankCandidates(pool,feedback,excluded,archive);
}
// Keep the order of already published clips while later batches arrive. Refresh
// signed media URLs in memory without losing earlier results on partial failure.
export function mergeFeed(previous:Candidate[],batch:Candidate[],catalog:Candidate[],feedback:Feedback,archive:ArchiveSample[]){
  const items=new Map(previous.map(c=>[c.id,c]));
  const hints=screeningPicks(catalog,batch,feedback,archive);
  const ranked=rankCandidates(batch,feedback,[],archive);
  for(const c of [...hints,...ranked,...batch]){
    if(c.preview||!items.get(c.id)?.preview)items.set(c.id,c);
  }
  return [...items.values()];
}

export function feedQueues(catalog:Candidate[],live:Candidate[],feedback:Feedback,archive:ArchiveSample[]=[],shortOnly=false){
  const hidden=new Set([...feedback.approved.map(c=>c.id),...loadReferences().map(r=>r.id)]);
  const verified=reviewedMatches(catalog,live,{approved:[],rejected:[]},archive);
  const byId=new Map(verified.map(c=>[c.id,c]));
  // Only a catalog match by ID can supply a timestamp or a review badge.
  const cards=live.map(({review:_,detectedAt:__,...c})=>byId.get(c.id)??c);
  const seen=new Set(live.map(c=>c.id));
  for(const card of verified)if(!seen.has(card.id))cards.push(card);
  // A bookmark outlives the public search result. Rebuild just its canonical
  // link, never persist or resurrect a CDN URL from local storage.
  for(const id of feedback.later??[]){
    if(videoId.test(id)&&!seen.has(id)&&!byId.has(id))cards.push({id,url:`https://www.kuaishou.com/short-video/${id}`,title:'Ролик Kuaishou'});
  }
  const available=cards.filter(c=>!hidden.has(c.id));
  available.sort((a,b)=>Number(!!b.preview)-Number(!!a.preview));
  return splitQueues(available,feedback,shortOnly);
}
// Only the separately published frame index can supply automatic evidence.
// It contains no playable URLs, arbitrary captions or user-provided fields.
const labels={glow:'Подсветка в прицеле',box:'Рамка и дистанция',radar:'Рамка и радар'};
export type FrameIndex={updated:number;checked:number;pending:number;failed:number;matches:Map<string,Candidate>};
export function parseFrameIndex(value:unknown):FrameIndex{
  const {version,updated,checked,pending,failed,matches}=object(value);
  if(version!==1||typeof updated!=='number'||!Number.isSafeInteger(updated)||updated<=0||!Array.isArray(checked)||checked.length>3000||
    typeof pending!=='number'||!Number.isInteger(pending)||pending<0||pending>600||typeof failed!=='number'||!Number.isInteger(failed)||failed<0||failed>36||
    !matches||typeof matches!=='object'||Array.isArray(matches))throw new Error('Неверный ответ автопоиска.');
  const found=new Map<string,Candidate>();
  for(const [id,entry] of Object.entries(matches).slice(-300)){
    if(!/^3x[a-z0-9]{13}$/.test(id)||!Array.isArray(entry))continue;
    const [kind,at,duration]=entry;
    if(typeof kind!=='string'||!Object.hasOwn(labels,kind)||typeof duration!=='number'||!(duration>5&&duration<=300)||
      typeof at!=='number'||!(at>=0&&at<duration&&at<22))continue;
    found.set(id,{id,url:`https://www.kuaishou.com/short-video/${id}`,title:labels[kind as keyof typeof labels],duration,detectedAt:at});
  }
  return {updated,checked:checked.length,pending,failed,matches:found};
}
export async function fetchFrameIndex(signal:AbortSignal){
  return parseFrameIndex(await json('https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-index/index.json',signal));
}
// Keep canonical links usable even after the signed preview leaves the rolling pool.
export function withIndexedLinks(live:Candidate[],index:FrameIndex|undefined){
  if(!index)return live;
  const known=new Set(live.map(c=>c.id));
  return live.concat([...index.matches.values()].filter(c=>!known.has(c.id)));
}
// Apply the same gate to every visible queue, including old local decisions.
// The general feed is a private search pool, never a fallback for an empty tab.
export function metroQueues(pool:ReturnType<typeof feedQueues>,detections:ReadonlyMap<string,number>,index?:FrameIndex){
  function eligible(cards:Candidate[]){
    const result:Candidate[]=[];
    for(const card of cards){
      if(card.review){
        if(card.review.metroCombat)result.push(card);
        continue;
      }
      const match=index?.matches.get(card.id);
      if(match){
        if(!card.duration||Math.abs(card.duration-match.duration!)<1)result.push({...match,author:card.author,preview:card.preview});
        continue;
      }
      const at=detections.get(card.id);
      if(at!==undefined&&at>=0&&card.duration&&at<card.duration&&scanCandidate(card,true))result.push({...card,detectedAt:at});
    }
    return result;
  }
  const fresh=eligible(pool.fresh).sort((a,b)=>Number(!!b.preview)-Number(!!a.preview)||Number(!!b.review)-Number(!!a.review));
  return {fresh,later:eligible(pool.later),skipped:eligible(pool.skipped)};
}
// Scrolling changes only the starting order on the next visit, never the votes.
const WATCHED='hitori-cut:feed-seen:v1';
function watchedIds():string[]{
  const rows=read(WATCHED);
  return Array.isArray(rows)?rows.slice(-1500).filter(id=>typeof id==='string'&&videoId.test(id)):[];
}
export function rememberWatched(id:string){
  try{localStorage.setItem(WATCHED,JSON.stringify([...watchedIds().filter(x=>x!==id),id].slice(-1500)));}catch{/* Session-only browsing. */}
}
export function unseenFirst(items:Candidate[]){
  const seen=new Set(watchedIds());
  return [...items].sort((a,b)=>Number(seen.has(a.id))-Number(seen.has(b.id)));
}

export async function fetchFeed(signal:AbortSignal,since=0){
  if(!Number.isSafeInteger(since)||since<0)throw new Error('Неверная версия ленты.');
  const data=object(await json(`${IMPORT_API}/api/kuaishou/discover?feed=1&since=${since}`,signal));
  const {revision,age}=data;
  if(!Array.isArray(data.items)||typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<=0||
    !(age===null||typeof age==='number'&&Number.isFinite(age)&&age>=0))throw new Error('Источник вернул неверную ленту.');
  return {items:parseCandidates(data.items,600),revision,age};
}
export type FeedReport={done:number;failed:number;total:number;limited:boolean};
// The server accepts a single uncached query at a time. Keep useful partial
// results and respect rate limits, timeouts and tab cancellation.
export async function searchFeeds(signal:AbortSignal,progress:(items:Candidate[],report:FeedReport)=>void,catalog:Candidate[],expand=false){
  const wanted=new Set(catalog.filter(c=>c.review).map(c=>c.id));
  const variants=new Set(catalog.flatMap(c=>c.review?.variant===undefined?[]:[c.review.variant]));
  if(expand)for(let v=0;v<VARIANT_COUNT;v++)variants.add(v);
  const items=new Map<string,Candidate>();
  const report={done:0,failed:0,total:variants.size,limited:false};
  for(const variant of variants){
    if(signal.aborted)return;
    const controller=new AbortController(),stop=()=>controller.abort();
    signal.addEventListener('abort',stop,{once:true});
    const timer=setTimeout(stop,16000); // Allow the service's 15s upstream deadline to elapse.
    try{
      const batch=await fetchCandidates(variant,controller.signal);
      if(signal.aborted)return;
      for(const c of batch){
        const matched=c.preview&&wanted.delete(c.id);
        if((expand||matched)&&!items.get(c.id)?.preview)items.set(c.id,c);
      }
    }catch(error){report.failed++;report.limited=error instanceof RateLimit;}
    finally{clearTimeout(timer);signal.removeEventListener('abort',stop);}
    if(signal.aborted)return;
    report.done++;
    progress([...items.values()],{...report});
    if(report.limited||(!expand&&!wanted.size))return;
  }
}
class RateLimit extends Error{}
async function json(url:string,signal:AbortSignal){
  const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-cache'});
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
    if(!card||!card.duration||typeof r.at!=='number'||!Number.isFinite(r.at)||r.at<0||r.at>=card.duration||!note)return [];
    const metroCombat=r.kind==='metro-combat-esp'&&card.tags?.includes('Metro Royale')&&card.tags.includes('ESP')&&
      !card.tags.some(tag=>/^(replay|training|edited)$/i.test(tag));
    if(!metroCombat&&r.kind!=='visible-enemy-overlay')return [];
    const variant=typeof r.variant==='number'&&Number.isInteger(r.variant)&&r.variant>=0&&r.variant<VARIANT_COUNT?r.variant:undefined;
    return [{...card,review:{at:r.at,note,variant,metroCombat}}];
  });
}
export function reviewedMatches(catalog:Candidate[],live:Candidate[],feedback:Feedback,archive:ArchiveSample[]=[]){
  const byId=new Map(live.map(c=>[c.id,c]));
  const reviewed=catalog.filter(c=>c.review&&c.duration&&c.review.at>=0&&c.review.at<c.duration&&c.review.note.trim());
  // A visual review overrides caption exclusions (e.g. a replay with no Metro tag).
  const hidden=new Set([...feedback.approved.map(c=>c.id),...feedback.rejected,...(feedback.later??[]),...loadReferences().map(c=>c.id)]);
  const available=reviewed.filter(c=>!hidden.has(c.id)).map(c=>({...c,preview:byId.get(c.id)?.preview}));
  const ranked=rankCandidates(available,feedback,[],archive);
  return [...new Map([...ranked,...available].map(c=>[c.id,c])).values()];
}
export async function loadCatalog(signal:AbortSignal):Promise<Candidate[]>{
  const data=await json(`${import.meta.env?.BASE_URL??'/hitori-cut/'}discovery/metro.json`,signal);
  if(!Array.isArray(data))throw new Error('Подборка недоступна.');return parseReviewedCatalog(data);
}
