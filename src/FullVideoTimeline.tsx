import {useRef, useState, type ReactNode, type PointerEvent, type KeyboardEvent} from 'react';
import type {Segment, VideoSource} from './contracts';
import type {MontageCheck} from './montage-tools';
import {clock} from './project';
import {useFilmstrip} from './use-filmstrip';
import './full-video.css';

type Track='video'|'music';
type Props = {
  sources:(VideoSource & {thumbnail?:string})[]; segments:Segment[]; total:number;
  checks:MontageCheck[]; busy:boolean; blockedReason?:string; valid?:boolean; onExport?:()=>void;
  canUndo:boolean; canRedo:boolean; onUndo:()=>void; onRedo:()=>void;
  onCut:(start:number,end:number)=>void; musicDuration:number; musicName?:string; onDetachMusic?:()=>void; onRestoreMusic?:()=>void;
  musicRanges?:{start:number;duration:number}[]; onCutMusic?:(start:number,end:number)=>void; onTrimMusicTail?:()=>void;
  edited?:boolean; onSeek?:(position:number)=>void; previewPosition?:number;
};
type Drag = {id:number; track:Track; mode:'draw'|'move'|'start'|'end'; at:number; x:number; a:number; b:number; moved:boolean};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const pct=(n:number,total:number)=>`${100*clamp(n/total,0,1)}%`;
const fmt=(n:number)=>clock(n,true);
const names={video:'Видео',music:'Музыка / озвучка'};

function CutEditor({sources,segments,total,busy,blockedReason,onCut,onSeek,previewPosition,musicDuration,musicRanges,musicName,onCutMusic,onDetachMusic,onRestoreMusic,target,setTarget}:Props & {target:Track;setTarget:(t:Track)=>void}){
  const strips=useFilmstrip(sources,segments,total);
  const audio=musicRanges??(musicDuration>0?[{start:0,duration:musicDuration}]:[]);
  const lengths={video:total,music:audio.reduce((n,r)=>n+r.duration,0)};
  const output=Math.max(total,lengths.music), limit=lengths[target];
  const [a,setA]=useState<number|null>(null), [b,setB]=useState<number|null>(null);
  const [local,setLocal]=useState(0), [guided,guide]=useState(false);
  const drag=useRef<Drag|null>(null), rails=useRef<Partial<Record<Track,HTMLDivElement|null>>>({});
  const locked=busy||!!blockedReason;
  const unavailable=target==='music'&&(!onCutMusic||!lengths.music);
  const head=clamp(Number.isFinite(previewPosition)?previewPosition!:local,0,output);
  const outside=(a!==null&&(a<0||a>limit))||(b!==null&&(b<0||b>limit));
  const range=a!==null&&b!==null&&a<b&&!outside;
  const whole=a===0&&b===limit;
  const seek=(t:number)=>{setLocal(t);onSeek?.(t);};
  function activate(t:Track){
    if(t!==target){setA(null);setB(null);guide(false);setTarget(t);}
  }
  function input(value:string,side:'a'|'b'){
    const t=value===''?null:Number(value);
    (side==='a'?setA:setB)(t);
    if(t!==null&&Number.isFinite(t)&&t>=0&&t<=limit)seek(t);
  }
  function point(e:PointerEvent<HTMLDivElement>){
    const {left,width}=e.currentTarget.getBoundingClientRect();
    return clamp((e.clientX-left)/width,0,1)*output;
  }
  function begin(e:PointerEvent<HTMLDivElement>,track:Track){
    if(locked||e.button!==0||drag.current)return;
    activate(track);
    const mode=(e.target as HTMLElement).closest<HTMLElement>('[data-drag]')?.dataset.drag as Drag['mode']|undefined;
    const time=point(e), at=Math.min(time,lengths[track]);
    if(lengths[track]>0&&(track==='video'||onCutMusic)){
      drag.current={id:e.pointerId,track,mode:mode||'draw',at,x:e.clientX,a:a??at,b:b??at,moved:false};
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    e.currentTarget.focus({preventScroll:true});seek(mode==='start'?a??at:mode==='end'?b??at:time);
  }
  function update(e:PointerEvent<HTMLDivElement>){
    const d=drag.current;
    if(locked||!d||d.id!==e.pointerId)return;
    if(!d.moved&&Math.abs(e.clientX-d.x)<3)return;
    d.moved=true;
    const end=lengths[d.track],t=Math.min(point(e),end);
    switch(d.mode){
      case 'draw':setA(Math.min(d.at,t));setB(Math.max(d.at,t));break;
      case 'move':{const delta=clamp(t-d.at,-d.a,end-d.b);setA(clamp(d.a+delta,0,end));setB(clamp(d.b+delta,0,end));break;}
      case 'start':setA(Math.min(t,d.b));setB(Math.max(t,d.b));break;
      case 'end':setA(Math.min(t,d.a));setB(Math.max(t,d.a));break;
    }
    seek(t);
  }
  function keyboard(e:KeyboardEvent<HTMLDivElement>,track:Track){
    if(locked)return;
    const step=e.shiftKey?1:0.1;
    const t={Home:0,End:output,ArrowLeft:head-step,ArrowRight:head+step}[e.key];
    if(t!==undefined){e.preventDefault();activate(track);seek(clamp(t,0,output));}
  }
  const hint=blockedReason||(busy?'Идёт обработка видео.':unavailable?(lengths.music?'Эта звуковая дорожка доступна только для просмотра.':'Подключи музыку или озвучку, чтобы вырезать интервал.'):outside?`Укажи границы от 0 до ${limit.toFixed(2)} с.`:whole?'Оставь хотя бы часть дорожки: сдвинь одну из границ.':range?`Будет вырезано ${fmt(b-a)}. ${target==='video'?'Музыка и озвучка не изменятся.':'Видео не изменится.'}`:a!==null&&b!==null?'Поставь конец позже начала.':a!==null?'Перемести указатель и нажми «Конец здесь».':b!==null?'Перемести указатель и нажми «Начало здесь».':guided?'Выбери начало и конец на дорожке или введи время ниже.':'Протяни по нужной дорожке, чтобы выделить интервал.');
  function cut(){
    if(!locked&&!unavailable&&range&&!whole){(target==='video'?onCut:onCutMusic)?.(a,b);setA(null);setB(null);guide(false);return;}
    guide(true);rails.current[target]?.focus({preventScroll:true});
  }
  function lane(track:Track,content:ReactNode){
    const active=target===track;
    return <div className={`cut-lane cut-${track}-lane`} data-active={active}>
      <div className="cut-lane-heading"><button className="cut-lane-name" disabled={locked} aria-pressed={active} onClick={()=>activate(track)}>{names[track]} <small>{fmt(lengths[track])}</small></button>
        {track==='music'&&onDetachMusic&&<button type="button" className="cut-detach" disabled={locked} onClick={onDetachMusic} title="Убрать весь добавленный звук из ролика, не удаляя файл из библиотеки"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>Удалить звук</button>}
        {track==='music'&&onRestoreMusic&&<button type="button" className="cut-detach" disabled={locked} onClick={onRestoreMusic}>↶ Вернуть звук</button>}</div>
      <div ref={el=>{rails.current[track]=el;}} className="cut-track" tabIndex={locked?-1:0} role="slider" aria-label={`Позиция: ${names[track]}`} aria-disabled={locked} aria-valuemin={0} aria-valuemax={output} aria-valuenow={head} aria-valuetext={fmt(head)} aria-describedby="cut-help" onKeyDown={e=>keyboard(e,track)} onFocus={()=>{if(!locked)activate(track);}} onPointerDown={e=>begin(e,track)} onPointerMove={update} onPointerUp={e=>{if(drag.current?.id===e.pointerId){update(e);drag.current=null;}}} onLostPointerCapture={()=>{drag.current=null;}}>
        <div className="cut-rail">{content}</div>
        {active&&range&&<div className="cut-selection" data-drag="move" style={{left:pct(a,output),width:pct(b-a,output)}}><i data-drag="start"/><i data-drag="end"/></div>}
        <div className="cut-playhead" style={{left:pct(head,output)}}/>
      </div>
    </div>;
  }
  return <>
    <div className="cut-editor">
      <div className="cut-time"><strong>{fmt(head)}</strong><span> / {fmt(output)}</span></div>
      <div className="cut-ruler" onPointerDown={e=>{if(!locked&&e.button===0){e.currentTarget.setPointerCapture(e.pointerId);seek(point(e));}}} onPointerMove={e=>{if(!locked&&e.currentTarget.hasPointerCapture(e.pointerId))seek(point(e));}}><span>0:00</span><span>{fmt(output/2)}</span><span>{fmt(output)}</span></div>
      {lane('video',segments.map(s=>{
        const source=sources.find(v=>v.id===s.sourceId), frames=strips[s.id]||[];
        return <div className="cut-piece" key={s.id} style={{width:pct(s.duration,output)}}><div className="cut-tiles" aria-hidden="true">{frames.map((frame,i)=><img key={i} src={frame} alt="" draggable={false}/>)}</div><span>{source?.name||'Видео'}</span></div>;
      }))}
      {lane('music',audio.length?audio.map((r,i)=><div className="cut-sound-piece" key={`${r.start}-${i}`} style={{width:pct(r.duration,output)}}><span>{musicName||'Звук'}</span></div>):<span className="cut-no-sound">Нет звука</span>)}
    </div>
    <div className="cut-controls">
      <div className="cut-marks"><button disabled={locked||unavailable||head>limit} onClick={()=>setA(head)}>Начало здесь <small>{a===null?'—':fmt(a)}</small></button><button disabled={locked||unavailable||head>limit} onClick={()=>setB(head)}>Конец здесь <small>{b===null?'—':fmt(b)}</small></button></div>
      <button className="cut-remove" disabled={locked||unavailable} onClick={cut}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 13 13M8 16 21 3"/></svg>{target==='video'?'Вырезать из видео':'Вырезать из звука'}</button>
    </div>
    <p id="cut-help" className="cut-feedback" role="status">{hint}</p>
    <details className="cut-exact"><summary>Точно по времени</summary><div>
      <label>Начало, с<input type="number" min={0} max={limit} step="any" disabled={locked||unavailable} value={a??''} placeholder="—" onChange={e=>input(e.target.value,'a')}/></label>
      <label>Конец, с<input type="number" min={0} max={limit} step="any" disabled={locked||unavailable} value={b??''} placeholder="—" onChange={e=>input(e.target.value,'b')}/></label>
    </div></details>
  </>;
}

export default function FullVideoTimeline(props:Props){
  const {segments,total,checks,busy,blockedReason,canUndo,canRedo,onUndo,onRedo,sources}=props;
  const [target,setTarget]=useState<Track>('video');
  const errors=checks.filter(c=>c.kind==='error');
  const smallPicture=checks.find(c=>c.id==='small-vertical-picture');
  const tail=props.musicDuration-total;
  const hasTail=total>0&&tail>1e-9;
  const tailLabel=tail<.1?'меньше 0,1 с':`${new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(tail)} с`;
  const revision=JSON.stringify([segments.map(s=>[s.id,s.sourceId,s.start,s.duration]),props.musicRanges,props.musicDuration,props.musicName]);
  return <section className="full-video-panel cut-dock" aria-labelledby="full-video-title">
    <header className="cut-header"><h2 id="full-video-title">Дорожки монтажа</h2><div><button disabled={busy||!!blockedReason||!canUndo} onClick={onUndo} title="Отменить (Ctrl+Z)" aria-label="Отменить">↶</button><button disabled={busy||!!blockedReason||!canRedo} onClick={onRedo} title="Вернуть (Ctrl+Shift+Z)" aria-label="Вернуть">↷</button></div></header>
    {segments.length>0&&total>0?<CutEditor key={revision} {...props} target={target} setTarget={setTarget}/>:<p className="cut-empty">Добавь видео, чтобы выделить и вырезать лишние кадры.</p>}
    {!blockedReason&&segments.length>0&&(hasTail||smallPicture)&&<aside className="cut-publish-check" aria-label="Проверка ролика перед экспортом">
      {smallPicture&&<p>{smallPicture.message}</p>}
      {hasTail&&<div><p>После конца видео последний кадр останется на экране, пока доигрывает звук ({tailLabel}).</p>
        {props.onTrimMusicTail&&<button type="button" disabled={busy} onClick={props.onTrimMusicTail}>Обрезать звук по концу видео</button>}</div>}
    </aside>}
    {sources.length>0&&errors.length>0&&<details className="cut-errors"><summary>Что исправить перед сохранением ({errors.length})</summary><ul>{errors.map(c=><li key={c.id}>{c.message}</li>)}</ul></details>}
  </section>;
}
