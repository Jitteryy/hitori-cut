import {useEffect,useEffectEvent,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {openingOf,otherServer,type Clip} from './metro-feed';
import {clock} from './project';
import {frameNow,keepFrame} from './ui/clip-frames';
import {Glyph} from './ui/Glyph';
import {timecode} from './ui/Monitor';

/** With CORS a frame of the clip can be drawn into the strip. A server that refuses it is asked once more in the plain way. */
function waysTo(preview:string){
  const other=otherServer(preview);
  return [{src:preview,open:true},...(other?[{src:other,open:true}]:[]),{src:preview,open:false}];
}
/** One clip. Only the current one plays; its neighbours are paused and already buffered. */
export function ClipPlayer({clip,take,kills,load,current,sound,playing,onPlaying,onMuted,onStart,onReady,onBroken,onVideo}:{
  clip:Clip;/** How often it was shown before. */take?:number;kills:readonly number[]|undefined;/** Its turn to be downloaded. */load:boolean;current:boolean;sound:boolean;playing:boolean;
  onPlaying:(value:boolean)=>void;onMuted:()=>void;onStart:()=>void;/** Enough is there to play. */onReady:()=>void;onBroken:(silent:boolean)=>void;
  /** The bar under the reel follows this player. */ onVideo:(video:HTMLVideoElement|null)=>void;
}){
  const video=useRef<HTMLVideoElement>(null),[ratio,setRatio]=useState(clip.ratio),[poster]=useState(()=>frameNow(clip.id));
  const ways=waysTo(clip.preview),[way,setWay]=useState(0),{src,open}=ways[way],left=useRef(0),waited=useRef(0);
  // The loop shows the beginning afterwards.
  const start=openingOf(clip,take,kills);
  function another(silent:boolean){
    waited.current=0;
    // The plain way helps against a refusal, not against silence.
    if(way+1===ways.length||silent&&way){onBroken(silent);return;}
    left.current=video.current?.currentTime??0;setWay(way+1);
  }
  const hung=useEffectEvent(()=>another(true));
  const muted=useEffectEvent(onMuted),paused=useEffectEvent(()=>onPlaying(false)),report=useEffectEvent(onVideo);
  useEffect(()=>{
    if(!current)return;
    report(video.current);
    return ()=>report(null);
  },[current,way]);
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
  },[current,playing,sound,way]);
  // A connection that hangs gives no error, the clip only stands still. A slow one that still brings something gets twice the time.
  useEffect(()=>{
    const player=video.current;if(!player||!load||current&&!playing||!current&&way)return;
    let grew=false;
    const listen=new AbortController(),timer=setInterval(()=>{
      if(player.readyState>=(current?3:2)||document.hidden||!navigator.onLine)waited.current=0;
      else if((waited.current+=grew?.5:1)>=5)hung();
      grew=false;
    },1000);
    player.addEventListener('progress',()=>{grew=true;},{signal:listen.signal});
    return ()=>{clearInterval(timer);listen.abort();};
  },[load,current,playing,way]);
  // Leaving the reel must also stop the download of a large neighbour.
  useEffect(()=>{const player=video.current;return ()=>{if(player){player.pause();player.removeAttribute('src');player.load();}};},[way]);
  return <div className="feed-frame" style={{'--ratio':ratio} as CSSProperties}>
    <video ref={video} key={way} src={load?src:undefined} crossOrigin={open?'anonymous':undefined} poster={poster} preload="auto" loop playsInline muted aria-label={clip.title} onClick={()=>onPlaying(!playing)}
      onLoadedMetadata={event=>{
        const player=event.currentTarget;
        if(player.videoWidth&&player.videoHeight)setRatio(player.videoWidth/player.videoHeight);
        const at=left.current||start;
        if(at&&!player.currentTime)player.currentTime=at;
      }}
      onPlaying={onStart} onSeeked={event=>{if(open)keepFrame(clip,event.currentTarget);}} onLoadedData={event=>{if(open&&!start)keepFrame(clip,event.currentTarget);}}
      onCanPlayThrough={onReady} onError={()=>another(false)}/>
    {current&&!playing&&<button type="button" className="feed-resume" aria-label="Продолжить" onClick={()=>onPlaying(true)}><span><Glyph name="play-fill" size={26}/></span></button>}
  </div>;
}

/** The track and the keys under the reel. It stays in place while the clips move above it. */
export function ClipBar({clip,video,kills,playing,sound,full,onPlaying,onSound,onFull,children}:{
  clip:Clip;video:HTMLVideoElement|null;/** When the game itself showed a kill. */ kills:readonly number[];
  playing:boolean;sound:boolean;full:boolean;onPlaying:(value:boolean)=>void;onSound:()=>void;onFull:()=>void;children:ReactNode;
}){
  const track=useRef<HTMLInputElement>(null),now=useRef<HTMLElement>(null),[waiting,setWaiting]=useState(true);
  const fine=clip.duration<90,marks=kills.length?kills:clip.moments,name=kills.length?'килл':'момент с читами';
  useEffect(()=>{
    let frame=0;
    const draw=()=>{
      const at=Math.min(video?.currentTime??0,clip.duration);
      if(track.current){track.current.value=String(at);track.current.style.setProperty('--v',`${100*at/clip.duration}%`);}
      if(now.current)now.current.textContent=timecode(at,fine);
    };
    draw();setWaiting(!video||video.readyState<3);
    if(!video)return;
    const listen=new AbortController(),{signal}=listen;
    const run=()=>{draw();frame=requestAnimationFrame(run);},rest=()=>{cancelAnimationFrame(frame);draw();};
    const go=()=>{setWaiting(false);cancelAnimationFrame(frame);run();};
    video.addEventListener('playing',go,{signal});video.addEventListener('pause',rest,{signal});video.addEventListener('seeked',draw,{signal});
    video.addEventListener('waiting',()=>setWaiting(true),{signal});video.addEventListener('canplay',()=>setWaiting(false),{signal});
    video.addEventListener('timeupdate',()=>track.current?.setAttribute('aria-valuetext',`${clock(video.currentTime)} из ${clock(clip.duration)}`),{signal});
    if(!video.paused)run();
    return ()=>{listen.abort();cancelAnimationFrame(frame);};
  },[video,clip,fine]);
  function jump(way:1|-1){
    if(!video)return;
    // Earlier than the kill, so that the enemy and the shot are seen.
    const spots=marks.map(at=>Math.max(0,at-1.5)),at=way>0?spots.find(m=>m>video.currentTime+.1):[...spots].reverse().find(m=>m<video.currentTime-1.2);
    video.currentTime=at??(way>0?spots[0]??0:0);
  }
  return <div className="feed-bar" data-waiting={playing&&waiting||undefined}>
    {playing&&waiting&&<span className="sr-only" role="status">Загружаю видео</span>}
    <div className="feed-track">
      <div aria-hidden="true">{marks.map(at=><i key={at} className={kills.length?'kill':'feed-mark'} style={{left:`${100*at/clip.duration}%`}}>{kills.length>0&&<Glyph name="skull-fill" size={11}/>}</i>)}</div>
      <input ref={track} type="range" min={0} max={clip.duration} step={.1} defaultValue={0} aria-label="Перемотка" onChange={event=>{if(video)video.currentTime=Number(event.target.value);}}/>
    </div>
    <div className="transport">
      <div className="timecode" aria-label="Время"><b ref={now}>{timecode(0,fine)}</b><span>/ {timecode(clip.duration,fine)}</span></div>
      <div className="transport-keys">
        <button type="button" className="icon-button" title={`Предыдущий ${name}`} aria-label={`Предыдущий ${name}`} disabled={!marks.length} onClick={()=>jump(-1)}><Glyph name="skip-back"/></button>
        <button type="button" className="icon-button play" title={playing?'Пауза (пробел)':'Смотреть (пробел)'} aria-label={playing?'Пауза':'Смотреть'} onClick={()=>onPlaying(!playing)}><Glyph name={playing?'pause-fill':'play-fill'} size={22}/></button>
        <button type="button" className="icon-button" title={`Следующий ${name}`} aria-label={`Следующий ${name}`} disabled={!marks.length} onClick={()=>jump(1)}><Glyph name="skip-forward"/></button>
      </div>
      <div className="transport-end">
        <button type="button" className="icon-button" aria-label="Звук" aria-pressed={sound} title={sound?'Выключить звук (M)':'Включить звук (M)'} onClick={onSound}><Glyph name={sound?'speaker-high':'speaker-slash'}/></button>
        <button type="button" className="icon-button" aria-label={full?'Свернуть':'На весь экран'} title={full?'Свернуть':'На весь экран'} onClick={onFull}><Glyph name={full?'corners-in':'corners-out'}/></button>
        {children}
      </div>
    </div>
  </div>;
}

/**
 * Keeps the scroll position, the index and every way of paging in agreement.
 * Touch scrolls natively with snap points. A wheel notch or a flick of the finger is shorter than half a slide and
 * would snap back, so they, the keys and the buttons change the index and the reel follows it.
 */
export function useReel(list:string,slots:{key:string}[],index:number,onIndex:(value:number)=>void,enabled:boolean){
  const count=slots.length,current=slots[index]?.key;
  const reel=useRef<HTMLDivElement>(null),target=useRef<number|null>(null),shown=useRef<{area:HTMLDivElement;index:number}>(null),wanted=useRef(index);
  // Two quick notches may arrive before the page has drawn the first one. Both count.
  useLayoutEffect(()=>{wanted.current=index;});
  const turn=useEffectEvent((to:number)=>{
    const next=Math.max(0,Math.min(count-1,to));
    if(next!==wanted.current){wanted.current=next;onIndex(next);}
  });
  const step=(by:number)=>turn(wanted.current+by);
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
    // The bar lies under the reel. The wheel must page there as well.
    (area.parentElement??area).addEventListener('wheel',event=>{
      if(!enabled||event.ctrlKey||event.metaKey||event.shiftKey||Math.abs(event.deltaY)<=Math.abs(event.deltaX))return;
      if(document.fullscreenElement&&!document.fullscreenElement.contains(area)||document.querySelector('dialog[open]'))return;
      event.preventDefault();
      const delta=event.deltaY*(event.deltaMode===0?1:40),now=event.timeStamp;
      // One slide per gesture, because trackpads send a long tail of events.
      // A mouse wheel that keeps turning in full notches keeps paging.
      if(now-last>160||travelled*delta<0||done&&Math.abs(delta)>=80&&now-moved>=450){travelled=0;done=false;}
      last=now;travelled+=delta;
      if(!done&&Math.abs(travelled)>=32){done=true;moved=now;turn(wanted.current+Math.sign(delta));}
    },{passive:false,signal});
    let finger:{x:number;y:number;at:number;index:number}|null=null;
    area.addEventListener('touchstart',event=>{
      const {clientX:x,clientY:y}=event.touches[0];
      finger=event.touches.length===1?{x,y,at:event.timeStamp,index:wanted.current}:null;
    },{passive:true,signal});
    area.addEventListener('touchend',event=>{
      const from=finger,{clientX,clientY}=event.changedTouches[0];finger=null;
      if(!from||!enabled)return;
      const way=from.y-clientY,far=Math.abs(way),quick=far/(event.timeStamp-from.at)>.3;
      if(far>=40&&far>Math.abs(from.x-clientX)&&(quick||far>area.clientHeight*.2))turn(from.index+Math.sign(way));
    },{passive:true,signal});
    return ()=>{controller.abort();resize.disconnect();};
  },[list,enabled,!!count]);
  return {reel,step};
}
