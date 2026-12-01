import {useEffect,useMemo,useState} from 'react';
import type {Segment, VideoSource} from './contracts';

type Tile={segmentId:string;index:number;time:number;start:number;end:number};
export function planFilmstrip(sources:VideoSource[],segments:Segment[],total:number){
  const byId=new Map(sources.map(source=>[source.id,source]));
  const plan=new Map<VideoSource,Tile[]>();
  for(const segment of segments){
    const source=byId.get(segment.sourceId);
    if(!source||!(total>0))continue;
    const start=Math.max(0,segment.start),end=Math.min(source.duration,segment.start+segment.duration);
    const count=Math.min(6,Math.max(1,Math.ceil(6*segment.duration/total)));
    for(let index=0;index<count;index++){
      const time=start+(index+.5)/count*(end-start);
      if(!(start<time&&time<end))continue;
      if(!plan.has(source))plan.set(source,[]);
      plan.get(source)!.push({segmentId:segment.id,index,time,start,end});
    }
  }
  return plan;
}

// Exact timestamps only. Undo can reuse frames, but a nearby removed frame is never a hit.
type Frame={at:number;image:string};
const cache=new WeakMap<File,Map<number,Frame>>();
const maxCachedPerFile=64;
function decode(source:VideoSource,times:number[],signal:AbortSignal,onFrame:(time:number,frame:Frame)=>void):Promise<void>{
  return new Promise(resolve=>{
    if(signal.aborted||!times.length){resolve();return;}
    const video=document.createElement('video'),canvas=document.createElement('canvas');
    video.preload='auto';video.muted=true;video.playsInline=true;
    canvas.width=112;canvas.height=64;
    const ctx=canvas.getContext('2d');if(!ctx){resolve();return;}
    let index=0,timer:ReturnType<typeof setTimeout>,done=false;
    function finish(){
      if(done)return;
      done=true;clearTimeout(timer);signal.removeEventListener('abort',finish);
      video.onerror=null;video.onloadeddata=null;video.onseeked=null;
      video.removeAttribute('src');video.load();resolve();
    }
    function seek(){
      if(done)return;
      // Sorted timestamps: nothing later can be valid if the real media ends here.
      if(index>=times.length||!(times[index]<video.duration)){finish();return;}
      clearTimeout(timer);timer=setTimeout(finish,12000);
      try{video.currentTime=times[index];}catch{finish();}
    }
    timer=setTimeout(finish,12000);signal.addEventListener('abort',finish,{once:true});
    video.onerror=finish;video.onloadeddata=()=>{video.onloadeddata=null;seek();};
    video.onseeked=()=>{
      if(done)return;
      try{
        const time=times[index++];
        // Retain reported time as browsers may quantize/clamp a seek. Recheck on reuse.
        const at=video.currentTime;
        if(Number.isFinite(at)){
          const scale=Math.max(canvas.width/video.videoWidth,canvas.height/video.videoHeight);
          const w=video.videoWidth*scale,h=video.videoHeight*scale;
          ctx.drawImage(video,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
          onFrame(time,{at,image:canvas.toDataURL('image/jpeg',.65)});
        }
        seek();
      }catch{finish();}
    };
    try{video.src=source.url;}catch{finish();}
  });
}

type Strips=Record<string,string[]>;
export async function loadFilmstrip(plan:ReturnType<typeof planFilmstrip>,signal:AbortSignal,publish:(result:Strips)=>void){
  const result:Strips=Object.create(null);
  for(const [source,tiles] of plan){
    if(signal.aborted)return;
    let cached=cache.get(source.file);
    if(!cached){cached=new Map();cache.set(source.file,cached);}
    const frames=new Map<number,Frame>(),missing=new Set<number>();
    for(const {time} of tiles){
      const image=cached.get(time);
      if(image){frames.set(time,image);cached.delete(time);cached.set(time,image);}else missing.add(time);
    }
    await decode(source,[...missing].sort((a,b)=>a-b),signal,(time,image)=>{
      frames.set(time,image);cached.set(time,image);
      if(cached.size>maxCachedPerFile)cached.delete(cached.keys().next().value!);
    });
    if(signal.aborted)return;
    for(const {segmentId,index,time,start,end} of tiles){
      const frame=frames.get(time);
      if(frame&&start<frame.at&&frame.at<end)(result[segmentId]??=[])[index]=frame.image;
    }
    publish({...result});
  }
}
export function useFilmstrip(sources:VideoSource[],segments:Segment[],total:number){
  const plan=useMemo(()=>planFilmstrip(sources,segments,total),[sources,segments,total]);
  const [state,setState]=useState<{plan:typeof plan;strips:Strips}>();
  useEffect(()=>{
    const controller=new AbortController();
    void loadFilmstrip(plan,controller.signal,strips=>setState({plan,strips}));
    return()=>controller.abort();
  },[plan]);
  return state?.plan===plan?state.strips:{};
}
