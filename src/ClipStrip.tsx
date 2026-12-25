import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Clip,Slot} from './metro-feed';
import {clock} from './project';
import {frameNow,wantFrame} from './ui/clip-frames';
import {Glyph} from './ui/Glyph';
import {timecode} from './ui/Monitor';

/** `go`: the clip on the stage plays already, so its download is not held up by the small pictures. */
function StripFrame({clip,go,order}:{clip:Clip;go:boolean;order:number}){
  const box=useRef<HTMLSpanElement>(null),[image,setImage]=useState(()=>frameNow(clip.id)),[seen,setSeen]=useState(false);
  useEffect(()=>{
    if(!box.current)return;
    const watch=new IntersectionObserver(([entry])=>setSeen(entry.isIntersecting));
    watch.observe(box.current);
    return ()=>watch.disconnect();
  },[]);
  useEffect(()=>image||!go||!seen?undefined:wantFrame(clip,order,setImage),[clip,go,seen,order,image]);
  return <span className="strip-frame" ref={box}>{image&&<img src={image} alt="" draggable={false}/>}</span>;
}

const BEFORE=8,AFTER=32;
/** What comes next, as a strip of real frames. */
export function ClipStrip({slots,place,name,note,numbered,go,kills,disabled,onPick}:{
  slots:Slot[];place:number;name:string;note:string;/** Places in the top. */ numbered:boolean;go:boolean;kills:(clip:Clip)=>number|undefined;disabled:boolean;onPick:(to:number)=>void;
}){
  const row=useRef<HTMLUListElement>(null),from=Math.max(0,place-BEFORE),key=slots[place]?.key,first=useRef(true);
  useLayoutEffect(()=>{
    const list=row.current,now=list?.querySelector<HTMLElement>('[aria-current]')?.parentElement;
    if(!list||!now)return;
    // The clip before stays in sight: it can be called back.
    const left=now.offsetLeft-14-(place?now.offsetWidth+6:0);
    list.scrollTo({left,behavior:first.current||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});first.current=false;
  },[key,place,from]);
  return <div className="feed-strip">
    <div className="strip-name"><h2>{name}</h2><span>{note}</span></div>
    <ul ref={row} aria-label="Ролики по порядку">{!slots.length&&Array.from({length:16},(_,i)=><li className="strip-none" key={i}/>)}{slots.slice(from,place+AFTER).map((slot,i)=>{
      const at=from+i,{clip}=slot,count=kills(clip);
      return <li key={slot.key}><button type="button" disabled={disabled} data-past={at<place||undefined} aria-current={at===place||undefined} title={clip.title}
        aria-label={`Ролик ${at+1}, ${clock(clip.duration)}${count?`, киллов: ${count}`:''}`} onClick={()=>onPick(at)}>
        <StripFrame clip={clip} go={go} order={at<place?AFTER+place-at:at-place}/>
        {numbered&&<b className="strip-place">{at+1}</b>}
        <span className="strip-facts">{!!count&&<span><Glyph name="skull-fill" size={11}/>{count}</span>}<span>{timecode(clip.duration,false)}</span></span>
      </button></li>;
    })}</ul>
  </div>;
}
