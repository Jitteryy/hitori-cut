import type {Clip} from '../metro-feed';

/*
 * Small pictures of the clips of the feed. The library has no covers, only the clips themselves, and their server is slow.
 * So a frame is taken from the player that shows the clip anyway; the rest is fetched one by one while the clip on
 * the stage has enough to play. The browser keeps the pictures for the next visit.
 */
const STORE='hitori-cut-frames',LIMIT=600,HEIGHT=144;
const ready=new Map<string,string>(),waiting=new Map<string,Set<(url:string)=>void>>(),wishes=new Map<string,{clip:Clip;order:number;tries:number}>();
let stage:HTMLVideoElement|null=null,working=false;
const address=(id:string)=>new URL(`${import.meta.env.BASE_URL}frame/${id}`,location.href).href;
const shelf=()=>'caches' in window?caches.open(STORE).catch(()=>null):Promise.resolve(null);

export const frameNow=(id:string)=>ready.get(id);
/** The clip that is being watched: its download goes first. */
export const stageVideo=(video:HTMLVideoElement|null)=>{stage=video;};

async function publish(id:string,blob:Blob,fresh:boolean){
  if(ready.has(id))return;
  const url=URL.createObjectURL(blob);
  ready.set(id,url);wishes.delete(id);waiting.get(id)?.forEach(show=>show(url));waiting.delete(id);
  const store=fresh?await shelf():null;
  if(!store)return;
  const old=await store.keys();
  await Promise.all(old.slice(0,Math.max(0,old.length-LIMIT+1)).map(request=>store.delete(request)));
  await store.put(address(id),new Response(blob,{headers:{'content-type':'image/jpeg'}})).catch(()=>{/* No room: only this visit has it. */});
}
/** Nothing for a black frame: many clips begin with one. */
async function paint(video:HTMLVideoElement):Promise<Blob|null>{
  const canvas=document.createElement('canvas'),probe=document.createElement('canvas');
  canvas.height=HEIGHT;canvas.width=Math.round(HEIGHT*video.videoWidth/video.videoHeight);probe.width=16;probe.height=9;
  canvas.getContext('2d')?.drawImage(video,0,0,canvas.width,canvas.height);
  const small=probe.getContext('2d',{willReadFrequently:true});
  small?.drawImage(canvas,0,0,16,9);
  const dots=small?.getImageData(0,0,16,9).data??[];
  let light=0;for(let i=0;i<dots.length;i+=4)light+=dots[i]+dots[i+1]+dots[i+2];
  return light/(16*9*3)<12?null:new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.8));
}
/** From a player that is allowed to give its frames. */
export function keepFrame(clip:Clip,video:HTMLVideoElement){
  if(ready.has(clip.id)||video.readyState<2||!video.videoWidth)return;
  // A black one, or a server that did not allow it, leaves the clip to the queue.
  void paint(video).then(blob=>blob?publish(clip.id,blob,true):undefined).catch(()=>{});
}

const starving=()=>!!stage&&!stage.paused&&stage.readyState<3;
function calm(){
  if(!stage||stage.error)return true;
  const {buffered,currentTime:now,duration}=stage;
  for(let i=0;i<buffered.length;i++)if(buffered.start(i)<=now+.1&&buffered.end(i)>=now)return buffered.end(i)-now>=Math.min(8,duration-now-.3);
  return false;
}
/** `null` when the clip gives no frame, nothing at all when the clip on the stage needed the line. */
function fetchFrame(clip:Clip):Promise<Blob|null|undefined>{
  const video=document.createElement('video');
  return new Promise<Blob|null|undefined>(resolve=>{
    const guard=setInterval(()=>{if(starving())resolve(undefined);},400),timer=setTimeout(()=>resolve(null),20000);
    video.addEventListener('emptied',()=>{clearInterval(guard);clearTimeout(timer);},{once:true});
    video.crossOrigin='anonymous';video.muted=true;video.playsInline=true;video.preload='metadata';
    video.onerror=()=>resolve(null);video.onloadedmetadata=()=>{video.currentTime=clip.moments[0]??Math.min(1,clip.duration/2);};
    // Right after the seek the browser may still hold a black picture.
    video.onseeked=()=>void (async()=>{
      let blob:Blob|null=null;
      for(let tries=0;!blob&&tries<8;tries++){blob=await paint(video);if(!blob)await new Promise(go=>setTimeout(go,90));}
      return blob;
    })().then(resolve,()=>resolve(null));
    // The player may be loading the same file, and the browser lets only one reader write its cached copy.
    video.src=clip.preview+'?frame';
  }).finally(()=>{video.onerror=null;video.removeAttribute('src');video.load();});
}
async function work(){
  if(working)return;
  working=true;
  try{
    while(wishes.size){
      const wish=[...wishes.values()].reduce((a,b)=>b.order<a.order?b:a);
      if(!calm()){await new Promise(go=>setTimeout(go,500));continue;}
      const blob=await fetchFrame(wish.clip);
      if(blob)await publish(wish.clip.id,blob,true);
      else if(blob===null&&++wish.tries>1)wishes.delete(wish.clip.id);
    }
  }finally{working=false;}
}
/** Shows the picture as soon as there is one. The nearest clips are asked for first. */
export function wantFrame(clip:Clip,order:number,show:(url:string)=>void){
  const {id}=clip,had=ready.get(id);
  if(had){show(had);return ()=>{};}
  const line=waiting.get(id)??new Set();
  line.add(show);waiting.set(id,line);
  void shelf().then(store=>store?.match(address(id))).then(found=>found?.blob()).catch(()=>undefined).then(blob=>{
    if(blob)return publish(id,blob,false);
    if(!line.has(show))return;
    wishes.set(id,{clip,order,tries:wishes.get(id)?.tries??0});void work();
  });
  return ()=>{line.delete(show);if(!line.size){waiting.delete(id);wishes.delete(id);}};
}
