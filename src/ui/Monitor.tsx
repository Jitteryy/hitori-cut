import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Glyph} from './Glyph';

/** 0:07.4, or 2:05 in a long video. */
export function timecode(seconds:number,fine=true){
  const s=Math.max(0,Number.isFinite(seconds)?seconds:0),tenths=Math.floor(s*10+1e-6),whole=Math.floor(tenths/10);
  return `${Math.floor(whole/60)}:${String(whole%60).padStart(2,'0')}${fine?`.${tenths%10}`:''}`;
}
const LEVEL='hitori-cut:monitor-volume';
const readLevel=()=>{try{const v=Number(localStorage.getItem(LEVEL)??1);return v>=0&&v<=1?v:1;}catch{return 1;}};
const typing=(target:EventTarget|null)=>target instanceof HTMLElement&&!!target.closest('input,select,textarea,button,a,summary,dialog,[contenteditable],[role=slider],[role=tab]');

type Props={
  /** The same video with another sound keeps its place and goes on. */ id:string;url:string;label:string;
  /** Kills, or the beginnings of the parts: the two outer buttons jump between them. */ marks?:readonly number[];marksName?:string;/** Stands there until the first press of play. */ poster?:string;
  /** The timeline follows this player. */ onVideo?:(video:HTMLVideoElement|null)=>void;children?:ReactNode;
};
/** The player with its own controls. */
export function Monitor({id,url,label,marks=[],marksName='килл',poster,onVideo,children}:Props){
  const video=useRef<HTMLVideoElement>(null),box=useRef<HTMLDivElement>(null),last=useRef({id,url,time:0});
  const [playing,setPlaying]=useState(false),[time,setTime]=useState(0),[length,setLength]=useState(0),[level,setLevel]=useState(readLevel),[muted,setMuted]=useState(false),[full,setFull]=useState(false),[failed,setFailed]=useState(false);
  const fine=length<90;
  useEffect(()=>{onVideo?.(video.current);return()=>onVideo?.(null);},[url]);
  useEffect(()=>{if(video.current)video.current.volume=level;},[level,url]);
  useEffect(()=>{const change=()=>setFull(document.fullscreenElement===box.current);document.addEventListener('fullscreenchange',change);return()=>document.removeEventListener('fullscreenchange',change);},[]);
  const toggle=()=>{const v=video.current;if(!v)return;if(v.paused)void v.play().catch(()=>{});else v.pause();};
  const seek=(to:number)=>{const v=video.current;if(v&&Number.isFinite(v.duration))v.currentTime=Math.min(Math.max(0,to),v.duration);};
  function jump(way:1|-1){
    const now=video.current?.currentTime??0,at=way>0?marks.find(m=>m>now+.05):[...marks].reverse().find(m=>m<now-.4);
    seek(at??(way>0?length:0));
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||typing(e.target)||document.querySelector('dialog[open]'))return;
      const now=video.current?.currentTime??0,step=length<90?1:5;
      if(e.key===' ')toggle();else if(e.key==='ArrowLeft')seek(now-step);else if(e.key==='ArrowRight')seek(now+step);else return;
      e.preventDefault();
    };
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  },[length,url]);
  return <div className="monitor" ref={box}>
    <div className="monitor-view"><video ref={video} key={url} src={url} poster={poster} playsInline preload="auto" aria-label={label} onClick={toggle}
      onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onError={()=>setFailed(true)}
      onTimeUpdate={e=>{setTime(e.currentTarget.currentTime);last.current={id,url,time:e.currentTarget.currentTime};}}
      onLoadedMetadata={e=>{
        const v=e.currentTarget,was=last.current,same=was.id===id&&was.url!==url,at=same&&was.time<v.duration-1?was.time:0;
        last.current={id,url,time:at};v.volume=level;v.muted=muted;setFailed(false);setLength(v.duration);setTime(at);setPlaying(!v.paused);
        // After a change of the sound the same video goes on from where it was, so the difference is heard at once.
        if(same){v.currentTime=at;void v.play().catch(()=>{});}
      }}/>{failed&&<p className="monitor-failed" role="alert">Браузер не смог открыть это видео. Скачай файл и посмотри его в плеере.</p>}{children}</div>
    <div className="transport">
      <div className="timecode" aria-label="Время"><b>{timecode(time,fine)}</b><span>/ {timecode(length,fine)}</span></div>
      <div className="transport-keys">
        <button type="button" className="icon-button" title={`Предыдущий ${marksName}`} aria-label={`Предыдущий ${marksName}`} onClick={()=>jump(-1)}><Glyph name="skip-back"/></button>
        <button type="button" className="icon-button play" title={playing?'Пауза (пробел)':'Смотреть (пробел)'} aria-label={playing?'Пауза':'Смотреть'} onClick={toggle}><Glyph name={playing?'pause-fill':'play-fill'} size={22}/></button>
        <button type="button" className="icon-button" title={`Следующий ${marksName}`} aria-label={`Следующий ${marksName}`} onClick={()=>jump(1)}><Glyph name="skip-forward"/></button>
      </div>
      <div className="transport-end">
        <button type="button" className="icon-button" aria-label={muted?'Включить звук':'Выключить звук'} title={muted?'Включить звук':'Выключить звук'} aria-pressed={muted} onClick={()=>{if(video.current)video.current.muted=!muted;setMuted(!muted);}}><Glyph name={muted||!level?'speaker-slash':level<.5?'speaker-low':'speaker-high'}/></button>
        <input type="range" className="level" min="0" max="1" step=".05" value={muted?0:level} style={{'--v':`${(muted?0:level)*100}%`} as React.CSSProperties} aria-label="Громкость плеера" onChange={e=>{const v=Number(e.target.value);setLevel(v);setMuted(false);if(video.current)video.current.muted=false;try{localStorage.setItem(LEVEL,String(v));}catch{/* Only not remembered. */}}}/>
        <button type="button" className="icon-button" aria-label={full?'Свернуть':'На весь экран'} title={full?'Свернуть':'На весь экран'} onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen();else if(box.current?.requestFullscreen)void box.current.requestFullscreen().catch(()=>{});else(video.current as HTMLVideoElement&{webkitEnterFullscreen?:()=>void}|null)?.webkitEnterFullscreen?.();}}><Glyph name={full?'corners-in':'corners-out'}/></button>
      </div>
    </div>
  </div>;
}
