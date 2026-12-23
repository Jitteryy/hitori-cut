import {useEffect,useEffectEvent,useLayoutEffect,useRef,useState,type CSSProperties} from 'react';
import type {Clip} from './metro-feed';
import {clock} from './project';

/** One clip. Only the current one plays; its neighbours are paused and already buffered. */
export function ClipPlayer({clip,current,sound,playing,onPlaying,onMuted,onStart,onBroken}:{
  clip:Clip;current:boolean;sound:boolean;playing:boolean;
  onPlaying:(value:boolean)=>void;onMuted:()=>void;onStart:()=>void;onBroken:()=>void;
}){
  const video=useRef<HTMLVideoElement>(null),[time,setTime]=useState(0),[waiting,setWaiting]=useState(true),[ratio,setRatio]=useState(clip.ratio);
  // Playback opens just before the first visible overlay. The loop shows the beginning afterwards.
  const first=clip.moments[0]??0,start=first>3?first-1.5:0;
  const muted=useEffectEvent(onMuted),paused=useEffectEvent(()=>onPlaying(false));
  useEffect(()=>{
    const player=video.current;if(!player)return;
    player.muted=!sound;
    if(!current||!playing){player.pause();return;}
    let stopped=false;
    void player.play().catch(error=>{
      if(stopped||(error as DOMException).name!=='NotAllowedError')return;
      // Browsers allow sound only after the first click on the page.
      if(player.muted){paused();return;}
      player.muted=true;muted();
    });
    return ()=>{stopped=true;};
  },[current,playing,sound]);
  // Leaving the reel must also stop the download of a large neighbour.
  useEffect(()=>{const player=video.current;return ()=>{if(player){player.pause();player.removeAttribute('src');player.load();}};},[]);
  function seek(at:number){if(video.current){video.current.currentTime=at;setTime(at);}}
  return <div className="ks-frame" style={{'--ratio':ratio} as CSSProperties}>
    <video ref={video} src={clip.preview} preload="auto" loop playsInline muted aria-label={clip.title} onClick={()=>onPlaying(!playing)}
      onLoadedMetadata={event=>{
        const player=event.currentTarget;
        if(player.videoWidth&&player.videoHeight)setRatio(player.videoWidth/player.videoHeight);
        if(start&&!player.currentTime)player.currentTime=start;
      }}
      onTimeUpdate={event=>setTime(event.currentTarget.currentTime)} onPlaying={()=>{setWaiting(false);onStart();}}
      onWaiting={()=>setWaiting(true)} onError={onBroken}/>
    {current&&!playing&&<button className="ks-resume" aria-label="Продолжить" onClick={()=>onPlaying(true)}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>
    </button>}
    {current&&playing&&waiting&&<span className="ks-buffering" role="status" aria-label="Загружаю видео"/>}
    {current&&<div className="ks-scrub" style={{'--at':Math.min(1,time/clip.duration)} as CSSProperties}>
      {clip.moments.map(at=><i key={at} style={{left:`${100*at/clip.duration}%`}}/>)}
      <input type="range" min={0} max={clip.duration} step={.1} value={Math.min(time,clip.duration)} aria-label="Перемотка"
        aria-valuetext={`${clock(time)} из ${clock(clip.duration)}`} onChange={event=>seek(Number(event.target.value))}/>
      <output>{clock(time)} / {clock(clip.duration)}</output>
    </div>}
  </div>;
}

/**
 * Keeps the scroll position, the index and every way of paging in agreement.
 * Touch scrolls natively with snap points. A wheel notch is shorter than half a slide and would
 * snap back, so the wheel, the keys and the buttons change the index and the reel follows it.
 */
export function useReel(list:string,slots:{key:string}[],index:number,onIndex:(value:number)=>void,enabled:boolean){
  const count=slots.length,current=slots[index]?.key;
  const reel=useRef<HTMLDivElement>(null),target=useRef<number|null>(null),shown=useRef<{area:HTMLDivElement;index:number}>(null),wanted=useRef(index);
  // Two quick notches may arrive before the page has drawn the first one. Both count.
  useLayoutEffect(()=>{wanted.current=index;});
  const step=useEffectEvent((by:number)=>{
    const next=Math.max(0,Math.min(count-1,wanted.current+by));
    if(next!==wanted.current){wanted.current=next;onIndex(next);}
  });
  const jump=useEffectEvent(()=>{
    const area=reel.current;if(!area)return;
    // Browsers follow the slide they last snapped to, even when another one has taken its place.
    area.style.scrollSnapType='none';target.current=null;
    area.scrollTo({top:index*area.clientHeight,behavior:'instant'});
    requestAnimationFrame(()=>{area.style.scrollSnapType='';});
  });
  const follow=useEffectEvent(()=>{
    const area=reel.current;if(!area?.clientHeight)return;
    const at=area.scrollTop/area.clientHeight;
    if(target.current!==null){if(Math.abs(at-target.current)<.01)target.current=null;return;}
    const nearest=Math.round(at);
    if(nearest!==index&&nearest>=0&&nearest<count)onIndex(nearest);
  });
  useLayoutEffect(()=>{
    const area=reel.current;if(!area)return;
    const distance=Math.abs(area.scrollTop/(area.clientHeight||1)-index),before=shown.current;
    shown.current={area,index};
    // A new list, or another clip in the same place after a vote or an undo.
    if(before?.area!==area||before.index===index||distance>1.5||matchMedia('(prefers-reduced-motion: reduce)').matches){jump();return;}
    if(distance<.5)return;
    target.current=index;area.scrollTo({top:index*area.clientHeight,behavior:'smooth'});
    // A removed slide or a hidden tab can cancel the scroll without a final event.
    const timer=setTimeout(()=>jump(),700);
    return ()=>clearTimeout(timer);
  },[list,index,current]);
  useEffect(()=>{
    const area=reel.current;if(!area)return;
    const controller=new AbortController(),{signal}=controller,resize=new ResizeObserver(()=>jump());
    resize.observe(area);
    area.addEventListener('scroll',()=>follow(),{passive:true,signal});
    let travelled=0,last=-Infinity,moved=-Infinity,done=false;
    // The arrows lie next to the reel. The wheel must page there as well.
    (area.parentElement??area).addEventListener('wheel',event=>{
      if(!enabled||event.ctrlKey||event.metaKey||event.shiftKey||Math.abs(event.deltaY)<=Math.abs(event.deltaX))return;
      if(document.fullscreenElement||document.querySelector('dialog[open]'))return;
      event.preventDefault();
      const delta=event.deltaY*(event.deltaMode===0?1:40),now=event.timeStamp;
      // One slide per gesture, because trackpads send a long tail of events.
      // A mouse wheel that keeps turning in full notches keeps paging.
      if(now-last>160||travelled*delta<0||done&&Math.abs(delta)>=80&&now-moved>=450){travelled=0;done=false;}
      last=now;travelled+=delta;
      if(!done&&Math.abs(travelled)>=32){done=true;moved=now;step(Math.sign(delta));}
    },{passive:false,signal});
    return ()=>{controller.abort();resize.disconnect();};
  },[list,enabled,!!count]);
  return {reel,step};
}
