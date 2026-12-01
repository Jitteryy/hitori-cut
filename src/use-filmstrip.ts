import {useEffect,useState} from 'react';
import type {VideoSource} from './contracts';

// Thumbnails are small and transient. Removing the File lets its cached strip go, too.
const cache=new WeakMap<File,string[]>();
function sample(source:VideoSource,signal:AbortSignal):Promise<string[]>{
  return new Promise((resolve,reject)=>{
    const video=document.createElement('video'),canvas=document.createElement('canvas');
    video.preload='auto';video.muted=true;video.playsInline=true;
    canvas.width=112;canvas.height=64;
    const ctx=canvas.getContext('2d');if(!ctx){resolve([]);return;}
    const count=8,frames:string[]=[];
    function cleanup(){clearTimeout(timer);signal.removeEventListener('abort',abort);video.onerror=null;video.onloadeddata=null;video.onseeked=null;video.removeAttribute('src');video.load();}
    function stop(){cleanup();resolve([]);}
    function abort(){cleanup();reject(new DOMException('Aborted','AbortError'));}
    function seek(){video.currentTime=(frames.length+.5)/count*Math.min(video.duration,source.duration);}
    const timer=setTimeout(stop,12000);
    if(signal.aborted){abort();return;}signal.addEventListener('abort',abort,{once:true});video.onerror=stop;
    video.onloadeddata=()=>{video.onloadeddata=null;if(Number.isFinite(video.duration)&&video.duration>0)seek();else stop();};
    video.onseeked=()=>{try{const scale=Math.max(canvas.width/video.videoWidth,canvas.height/video.videoHeight);const w=video.videoWidth*scale,h=video.videoHeight*scale;
      ctx.drawImage(video,(canvas.width-w)/2,(canvas.height-h)/2,w,h);frames.push(canvas.toDataURL('image/jpeg',.65));
      if(frames.length===count){cleanup();resolve(frames);}else seek();
    }catch{stop();}};
    video.src=source.url;
  });
}
export function useFilmstrip(sources:VideoSource[]){
  const [strips,setStrips]=useState<Record<string,string[]>>({});
  useEffect(()=>{
    const controller=new AbortController();
    const refresh=()=>setStrips(Object.fromEntries(sources.map(s=>[s.id,cache.get(s.file)??[]])));
    refresh();
    void (async()=>{for(const source of sources){if(controller.signal.aborted)return;if(cache.has(source.file))continue;
      try{const frames=await sample(source,controller.signal);if(controller.signal.aborted)return;cache.set(source.file,frames);refresh();}catch{if(controller.signal.aborted)return;}
    }})();
    return()=>controller.abort();
  },[sources]);
  return strips;
}
