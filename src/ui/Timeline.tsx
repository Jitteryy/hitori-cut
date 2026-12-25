import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent,type ReactNode} from 'react';
import {Glyph,type GlyphName} from './Glyph';
import {timecode} from './Monitor';
import {peaksOf} from './peaks';
import {thumbsOf} from './thumbs';

const share=(part:number,whole:number)=>`${whole>0?Math.min(100,Math.max(0,part/whole*100)):0}%`;
export const place=(start:number,length:number,whole:number):CSSProperties=>({left:share(start,whole),width:share(length,whole)});
/** Round steps, at most a dozen of them. */
const stepOf=(seconds:number)=>[1,2,5,10,15,30,60,120,300].find(s=>seconds/s<=11)??600;

export type Row={name:string;glyph:GlyphName;kind:'video'|'words'|'voice'|'shots'|'music'|'parts';/** Said in the lane while there is nothing to show. */empty?:string;children?:ReactNode};
type Props={seconds:number;rows:Row[];/** Without a player the lanes only show what will be. */video?:HTMLVideoElement|null;label:string;/** Something is being made: the empty lanes say so. */busy?:boolean};
/** The tracks of a finished video under its player. A press anywhere goes to that place. */
export function Timeline({seconds,rows,video,label,busy}:Props){
  const lanes=useRef<HTMLDivElement>(null),head=useRef<HTMLDivElement>(null),[now,setNow]=useState(0),live=!!video&&seconds>0;
  useEffect(()=>{
    if(!video){setNow(0);return;}
    let frame=0;
    const show=()=>{if(head.current)head.current.style.left=share(video.currentTime,seconds);};
    const run=()=>{show();frame=video.paused?0:requestAnimationFrame(run);};
    const start=()=>{if(!frame)frame=requestAnimationFrame(run);},moved=()=>{show();setNow(video.currentTime);};
    const events=['timeupdate','seeking','seeked','loadedmetadata','pause'] as const;
    video.addEventListener('play',start);for(const e of events)video.addEventListener(e,moved);
    moved();if(!video.paused)start();
    return()=>{cancelAnimationFrame(frame);video.removeEventListener('play',start);for(const e of events)video.removeEventListener(e,moved);};
  },[video,seconds]);
  const go=(to:number)=>{if(video&&Number.isFinite(video.duration))video.currentTime=Math.min(Math.max(0,to),Math.min(seconds,video.duration)-.01);};
  function press(e:PointerEvent<HTMLDivElement>){
    if(!live||e.button)return;
    const box=lanes.current!.getBoundingClientRect(),at=(x:number)=>go((x-box.left)/box.width*seconds);
    e.currentTarget.setPointerCapture(e.pointerId);at(e.clientX);
    const target=e.currentTarget,move=(m:globalThis.PointerEvent)=>at(m.clientX),up=()=>{target.removeEventListener('pointermove',move);target.removeEventListener('pointerup',up);target.removeEventListener('pointercancel',up);};
    target.addEventListener('pointermove',move);target.addEventListener('pointerup',up);target.addEventListener('pointercancel',up);
  }
  const step=stepOf(seconds),ticks=Array.from({length:Math.max(0,Math.ceil(seconds/step-.15))},(_,i)=>i*step);
  return <section className="timeline" aria-label={label} data-live={live||undefined} data-busy={busy||undefined}>
    <div className="timeline-names" aria-hidden="true"><span/>{rows.map(r=><span key={r.name} data-kind={r.kind}><Glyph name={r.glyph} size={16}/>{r.name}</span>)}</div>
    <div className="timeline-scroll"><div className="timeline-lanes" ref={lanes} onPointerDown={press}>
      <div className="ruler" aria-hidden="true">{ticks.map(t=><span key={t} style={{left:share(t,seconds)}}>{timecode(t,false)}</span>)}</div>
      {rows.map(r=><div className="lane" key={r.name} data-kind={r.kind} data-empty={!r.children||undefined} role="group" aria-label={r.name}>{r.children??<span className="lane-empty">{r.empty}</span>}</div>)}
      {live&&<div className="playhead" ref={head} role="slider" tabIndex={0} aria-label="Место в видео" aria-valuemin={0} aria-valuemax={Math.round(seconds)} aria-valuenow={Math.round(now)} aria-valuetext={timecode(now)} onKeyDown={e=>{
        const by=e.shiftKey?1/30:seconds<90?1:5,to=e.key==='ArrowRight'||e.key==='ArrowUp'?now+by:e.key==='ArrowLeft'||e.key==='ArrowDown'?now-by:e.key==='Home'?0:e.key==='End'?seconds:null;
        if(to!==null){e.preventDefault();e.stopPropagation();go(to);}
      }}/>}
    </div></div>
  </section>;
}

/** Pieces of the picture with their first frames, and where the kills are. */
export function VideoLane({url,seconds,pieces,kills=[],height=60}:{url:string;seconds:number;pieces:{start:number;length:number;name?:string}[];kills?:readonly number[];height?:number}){
  const box=useRef<HTMLDivElement>(null),[images,setImages]=useState<Record<number,string>>({}),[wide,setWide]=useState(0);
  useLayoutEffect(()=>{const measure=()=>setWide(w=>w||(box.current?.clientWidth??0));measure();const o=new ResizeObserver(measure);o.observe(box.current!);return()=>o.disconnect();},[]);
  const count=wide?Math.min(36,Math.max(8,Math.round(wide/52))):0;
  useEffect(()=>{
    setImages({});if(!count)return;
    const stop=new AbortController();
    // The video itself opens first: its pictures here can wait.
    const timer=setTimeout(()=>void thumbsOf(url,Array.from({length:count},(_,i)=>(i+.5)/count*seconds),height,stop.signal,(i,image)=>setImages(all=>({...all,[i]:image}))).catch(()=>{}),500);
    return()=>{clearTimeout(timer);stop.abort();};
  },[url,count,seconds,height]);
  return <div className="strip" ref={box}>
    <div className="strip-frames" aria-hidden="true">{Array.from({length:count},(_,i)=><i key={i} style={images[i]?{backgroundImage:`url(${images[i]})`}:undefined}/>)}</div>
    {pieces.map((p,i)=><span className="piece" key={i} style={place(p.start,p.length,seconds)}>{p.name&&<b>{p.name}</b>}</span>)}
    {kills.map((k,i)=><span className="kill" key={i} style={{left:share(k,seconds)}} title={`Килл ${i+1}`}><Glyph name="skull-fill" size={11}/></span>)}
  </div>;
}
export function WordLane({words,seconds}:{words:readonly {text:string;start:number;end:number;accent?:boolean}[];seconds:number}){
  return <>{words.map((w,i)=><span className="word" key={i} data-accent={w.accent||undefined} style={place(w.start,(words[i+1]?.start??w.end)-w.start,seconds)}><b>{w.text}</b></span>)}</>;
}
/** The real outline of a sound. `length` is how long the file is, when the lane is longer. */
export function WaveLane({file,seconds,length}:{file:File;seconds:number;length?:number}){
  const canvas=useRef<HTMLCanvasElement>(null),[peaks,setPeaks]=useState<Float32Array|null>(null);
  useEffect(()=>{let live=true;setPeaks(null);void peaksOf(file).then(p=>{if(live)setPeaks(p);},()=>{});return()=>{live=false;};},[file]);
  useLayoutEffect(()=>{
    const c=canvas.current;if(!c||!peaks)return;
    const paint=()=>{
      const density=Math.min(2,devicePixelRatio||1),w=c.width=Math.round(c.clientWidth*density),h=c.height=Math.round(c.clientHeight*density),ctx=c.getContext('2d');
      if(!ctx||!w)return;
      let most=0;for(const p of peaks)most=Math.max(most,p);
      ctx.fillStyle=getComputedStyle(c).color;
      const bar=Math.max(1,Math.round(density*1.5)),gap=Math.max(1,Math.round(density*1)),columns=Math.floor(w/(bar+gap));
      for(let i=0;i<columns;i++){
        let peak=0;for(let k=Math.floor(i/columns*peaks.length),end=Math.max(k+1,Math.floor((i+1)/columns*peaks.length));k<end;k++)peak=Math.max(peak,peaks[k]);
        const tall=Math.max(density,most?peak/most*h*.86:0);
        ctx.fillRect(i*(bar+gap),(h-tall)/2,bar,tall);
      }
    };
    paint();
    // The colour comes with the theme.
    const size=new ResizeObserver(paint),theme=new MutationObserver(paint);size.observe(c);theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    return()=>{size.disconnect();theme.disconnect();};
  },[peaks]);
  return <canvas ref={canvas} className="wave" aria-hidden="true" style={{width:share(length??seconds,seconds)}}/>;
}
export function BlockLane({blocks,seconds}:{blocks:readonly {start:number;length:number;text:string}[];seconds:number}){
  return <>{blocks.map((b,i)=><span className="block" key={i} title={b.text} style={place(b.start,b.length,seconds)}><b>{b.text}</b></span>)}</>;
}
