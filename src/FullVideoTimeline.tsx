import {useRef, useState, type PointerEvent, type KeyboardEvent} from 'react';
import type {Segment, VideoSource} from './contracts';
import type {MontageCheck} from './montage-tools';
import {clock} from './project';
import {useFilmstrip} from './use-filmstrip';
import './full-video.css';

type Props = {
  sources:(VideoSource & {thumbnail?:string})[]; segments:Segment[]; total:number;
  checks:MontageCheck[]; busy:boolean; blockedReason?:string; valid?:boolean; onExport?:()=>void;
  canUndo:boolean; canRedo:boolean; onUndo:()=>void; onRedo:()=>void;
  onCut:(start:number,end:number)=>void; musicDuration:number; musicName?:string;
  edited?:boolean; onSeek?:(position:number)=>void; previewPosition?:number;
};
type Drag = {id:number; mode:'seek'|'draw'|'move'|'start'|'end'; at:number; x:number; a:number; b:number; moved:boolean};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const pct=(n:number,total:number)=>`${100*clamp(n/total,0,1)}%`;
const fmt=(n:number)=>clock(n,true);

function CutEditor({sources,segments,total,busy,blockedReason,onCut,onSeek,previewPosition}:Props){
  const strips=useFilmstrip(sources);
  const [a,setA]=useState<number|null>(null), [b,setB]=useState<number|null>(null);
  const [local,setLocal]=useState(0), [guided,guide]=useState(false);
  const rail=useRef<HTMLDivElement>(null), drag=useRef<Drag|null>(null);
  const locked=busy||!!blockedReason;
  const head=clamp(Number.isFinite(previewPosition)?previewPosition!:local,0,total);
  const outside=(a!==null&&(a<0||a>total))||(b!==null&&(b<0||b>total));
  const range=a!==null&&b!==null&&a<b&&!outside;
  function input(value:string,side:'a'|'b'){
    const t=value===''?null:Number(value);
    (side==='a'?setA:setB)(t);
    if(t!==null&&Number.isFinite(t)&&t>=0&&t<=total)seek(t);
  }
  const whole=a===0&&b===total;
  const seek=(t:number)=>{setLocal(t);onSeek?.(t);};
  function point(e:PointerEvent<HTMLDivElement>){
    const {left,width}=e.currentTarget.getBoundingClientRect();
    return clamp((e.clientX-left)/width,0,1)*total;
  }
  function begin(e:PointerEvent<HTMLDivElement>){
    if(locked||e.button!==0||drag.current)return;
    const mode=(e.target as HTMLElement).closest<HTMLElement>('[data-drag]')?.dataset.drag as Drag['mode']|undefined;
    const at=point(e);
    drag.current={id:e.pointerId,mode:mode||'draw',at,x:e.clientX,a:a??at,b:b??at,moved:false};
    e.currentTarget.setPointerCapture(e.pointerId);e.currentTarget.focus({preventScroll:true});
    seek(mode==='start'?a??at:mode==='end'?b??at:at);
  }
  function update(e:PointerEvent<HTMLDivElement>){
    const d=drag.current;
    if(locked||!d||d.id!==e.pointerId)return;
    const t=point(e);
    if(!d.moved&&Math.abs(e.clientX-d.x)<3)return;
    d.moved=true;
    switch(d.mode){
      case 'draw':setA(Math.min(d.at,t));setB(Math.max(d.at,t));break;
      case 'move':{const delta=clamp(t-d.at,-d.a,total-d.b);setA(clamp(d.a+delta,0,total));setB(clamp(d.b+delta,0,total));break;}
      case 'start':setA(Math.min(t,d.b));setB(Math.max(t,d.b));break;
      case 'end':setA(Math.min(t,d.a));setB(Math.max(t,d.a));break;
    }
    seek(t);
  }
  function keyboard(e:KeyboardEvent<HTMLDivElement>){
    if(locked)return;
    const step=e.shiftKey?1:0.1;
    const t={Home:0,End:total,ArrowLeft:head-step,ArrowRight:head+step}[e.key];
    if(t!==undefined){e.preventDefault();seek(clamp(t,0,total));}
  }
  const hint=blockedReason||(busy?'Идёт обработка видео.':outside?`Укажи границы от 0 до ${total.toFixed(2)} с.`:whole?'Оставь хотя бы часть видео: сдвинь одну из границ.':range?`Будет вырезано ${fmt(b-a)}. Звук музыки не изменится.`:a!==null&&b!==null?'Поставь конец позже начала или выдели интервал заново.':a!==null?'Перемести указатель в конец интервала и нажми «Конец здесь».':b!==null?'Перемести указатель в начало интервала и нажми «Начало здесь».':guided?'Нажми на кадр, затем «Начало здесь». Выбери другой кадр и нажми «Конец здесь».':'Протяни по кадрам, чтобы выделить интервал. Нажми, чтобы перейти к кадру.');
  function cut(){
    if(!locked&&range&&!whole){onCut(a,b);return;}
    guide(true);rail.current?.focus({preventScroll:true});
  }
  return <>
    <div className="cut-editor">
      <div className="cut-time"><strong>{fmt(head)}</strong><span> / {fmt(total)}</span></div>
      <div ref={rail} className="cut-track" tabIndex={locked?-1:0} role="slider" aria-label="Позиция на видеодорожке" aria-disabled={locked} aria-valuemin={0} aria-valuemax={total} aria-valuenow={head} aria-valuetext={fmt(head)} aria-describedby="cut-help" onKeyDown={keyboard} onPointerDown={begin} onPointerMove={update} onPointerUp={e=>{if(drag.current?.id===e.pointerId){update(e);drag.current=null;}}} onLostPointerCapture={()=>{drag.current=null;}}>
        <div className="cut-ruler" data-drag="seek"><span>0:00</span><span>{fmt(total/2)}</span><span>{fmt(total)}</span></div>
        <div className="cut-rail">{segments.map(s=>{
          const source=sources.find(v=>v.id===s.sourceId);
          const frames=strips[s.sourceId]||[];
          const tiles=Math.ceil(6*s.duration/total);
          return <div className="cut-piece" key={s.id} style={{width:pct(s.duration,total)}}>
            <div className="cut-tiles" aria-hidden="true">{Array.from({length:clamp(tiles,1,6)},(_,i)=>{
              const t=s.start+(i+0.5)*s.duration/tiles;
              const index=clamp(Math.floor(t/(source?.duration||total)*frames.length),0,Math.max(0,frames.length-1));
              const frame=frames[index]||source?.thumbnail;
              return frame?<img key={i} src={frame} alt="" draggable={false}/>:null;
            })}</div><span>{source?.name||'Видео'}</span></div>;
        })}</div>
        {range&&<div className="cut-selection" data-drag="move" style={{left:pct(a,total),width:pct(b-a,total)}}><i data-drag="start"/><i data-drag="end"/></div>}
        <div className="cut-playhead" style={{left:pct(head,total)}} data-drag="seek"/>
      </div>
    </div>
    <div className="cut-controls">
      <div className="cut-marks"><button disabled={locked} onClick={()=>setA(head)}>Начало здесь <small>{a===null?'—':fmt(a)}</small></button><button disabled={locked} onClick={()=>setB(head)}>Конец здесь <small>{b===null?'—':fmt(b)}</small></button></div>
      <button className="cut-remove" disabled={locked} onClick={cut}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 13 13M8 16 21 3"/></svg>Вырезать выделенное</button>
    </div>
    <p id="cut-help" className="cut-feedback" role="status">{hint}</p>
    <details className="cut-exact"><summary>Точно по времени</summary><div>
      <label>Начало, с<input type="number" min={0} max={total} step="any" disabled={locked} value={a??''} placeholder="—" onChange={e=>input(e.target.value,'a')}/></label>
      <label>Конец, с<input type="number" min={0} max={total} step="any" disabled={locked} value={b??''} placeholder="—" onChange={e=>input(e.target.value,'b')}/></label>
    </div></details>
  </>;
}

export default function FullVideoTimeline(props:Props){
  const {segments,total,checks,busy,blockedReason,canUndo,canRedo,onUndo,onRedo,musicDuration,musicName,sources}=props;
  const errors=checks.filter(c=>c.kind==='error');
  return <section className="full-video-panel cut-dock" aria-labelledby="full-video-title">
    <header className="cut-header"><h2 id="full-video-title">Видеодорожка</h2><div><button disabled={busy||!!blockedReason||!canUndo} onClick={onUndo} title="Отменить (Ctrl+Z)" aria-label="Отменить">↶</button><button disabled={busy||!!blockedReason||!canRedo} onClick={onRedo} title="Вернуть (Ctrl+Shift+Z)" aria-label="Вернуть">↷</button></div></header>
    {segments.length>0&&total>0?<CutEditor key={JSON.stringify(segments.map(s=>[s.id,s.sourceId,s.start,s.duration]))} {...props}/>:<p className="cut-empty">Добавь видео, чтобы выделить и вырезать лишние кадры.</p>}
    {musicDuration>0&&total>0&&<div className="cut-audio"><span>♫ {musicName||'Музыка'}</span><span>{fmt(musicDuration)}</span>{musicDuration>total&&<small>Последний кадр останется на экране ещё {fmt(musicDuration-total)}, до конца музыки.</small>}</div>}
    {sources.length>0&&errors.length>0&&<details className="cut-errors"><summary>Что исправить перед сохранением ({errors.length})</summary><ul>{errors.map(c=><li key={c.id}>{c.message}</li>)}</ul></details>}
  </section>;
}
