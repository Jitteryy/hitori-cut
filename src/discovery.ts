// The owner's decisions about found clips. They stay in this browser.
export type Candidate={id:string;url:string;title:string;author?:string;duration?:number;preview?:string;detectedAt?:number};
export type Feedback={approved:Candidate[];rejected:string[];later?:string[]};
export type ReviewQueue='fresh'|'later'|'skipped';
const VOTES='hitori-cut:discovery:v1',IMPORTS='hitori-cut:discovery-imports:v1';
const videoId=/^[A-Za-z0-9_-]{8,64}$/;
const clean=(s:unknown,max:number)=>typeof s==='string'?s.trim().slice(0,max):'';
function object(value:unknown):Record<string,unknown>{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function read(key:string):unknown{try{return JSON.parse(localStorage.getItem(key)??'null');}catch{return null;}}
function canonicalId(raw:unknown){
  if(typeof raw!=='string')return '';
  try{const u=new URL(raw);if(u.protocol!=='https:'||!['www.kuaishou.com','kuaishou.com'].includes(u.hostname)||u.port||u.username||u.password)return '';
    return /^\/short-video\/([A-Za-z0-9_-]{8,64})\/?$/.exec(u.pathname)?.[1]??'';
  }catch{return '';}
}
// Only IDs are stored for bookmarks and refusals. A stale or tampered entry cannot
// supply a preview address or evidence for a clip.
function normalizeFeedback(value:Record<string,unknown>):Feedback{
  const seen=new Set<string>(),approved:Candidate[]=[];
  for(const row of Array.isArray(value.approved)?value.approved.slice(0,10000):[]){
    const r=object(row),id=canonicalId(r.url),title=clean(r.title,320);
    if(!id||id!==r.id||seen.has(id)||!title)continue;
    seen.add(id);approved.push({id,url:'https://www.kuaishou.com/short-video/'+id,title,author:clean(r.author,100)||undefined,
      duration:typeof r.duration==='number'&&Number.isFinite(r.duration)&&r.duration>0&&r.duration<=86400?r.duration:undefined});
  }
  function ids(rows:unknown):string[]{
    const result:string[]=[];
    for(const id of Array.isArray(rows)?rows:[]){
      if(typeof id!=='string'||!videoId.test(id)||seen.has(id))continue;
      result.push(id);seen.add(id);
    }
    return result;
  }
  return {approved,rejected:ids(value.rejected),later:ids(value.later)};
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
export function loadReferences():Reference[]{const r=read(IMPORTS);return Array.isArray(r)?r.slice(-500).flatMap(row=>{const {id,title}=object(row);return typeof id==='string'&&typeof title==='string'?[{id,title}]:[];}):[];}
export function recordImported(url:string,title=''):void{
  const id=canonicalId(url),text=clean(title,320);
  if(!id&&!text)return;
  try{const refs=loadReferences().filter(r=>id?r.id!==id:r.title!==text);refs.push({id,title:text});localStorage.setItem(IMPORTS,JSON.stringify(refs.slice(-500)));}catch{/* Never interrupt a successful import. */}
}
// Watching changes only what comes first on the next visit, never the votes. The last one watched stands last, and
// a clip watched again stands there again: so the feed knows how often it was shown.
const WATCHED='hitori-cut:feed-seen:v1',VIEWS=3000;
export function watchedIds():string[]{
  const rows=read(WATCHED);
  return Array.isArray(rows)?rows.slice(-VIEWS).filter(id=>typeof id==='string'&&videoId.test(id)):[];
}
export function rememberWatched(id:string){
  const past=watchedIds();
  if(past.at(-1)===id)return;
  try{localStorage.setItem(WATCHED,JSON.stringify([...past,id].slice(-VIEWS)));}catch{/* Session-only browsing. */}
}
