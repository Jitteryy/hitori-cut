import {useLayoutEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent, type KeyboardEvent} from 'react';
import {keepVideoRange} from './keep-video-range';
import {clipAt,snapPosition} from './clip-edit';
import {useClipTools,type ClipOptions} from './ClipTools';
import {visiblePieces, windowStart} from './timeline-window';
import type {Segment, VideoSource} from './contracts';
import type {MontageCheck} from './montage-tools';
import {clock} from './project';
import {useFilmstrip} from './use-filmstrip';
import MusicWaveform from './MusicWaveform';
import './full-video.css';

type Track='video'|'music';
type Props = ClipOptions & {
  sources:(VideoSource & {thumbnail?:string})[]; segments:Segment[]; total:number;
  checks:MontageCheck[]; busy:boolean; blockedReason?:string; valid?:boolean; onExport?:()=>void;
  canUndo:boolean; canRedo:boolean; onUndo:()=>void; onRedo:()=>void;
  onKeep?:(start:number,end:number)=>void;
  onPreviewRange?:(start:number,end:number)=>void; playingRange?:boolean;
  onCut:(start:number,end:number)=>void; musicDuration:number; musicName?:string; onDetachMusic?:()=>void; onRestoreMusic?:()=>void;
  musicFile?:File; musicRanges?:{start:number;duration:number}[]; onCutMusic?:(start:number,end:number)=>void; onTrimMusicTail?:()=>void;
  edited?:boolean; onSeek?:(position:number)=>void; previewPosition?:number;
};
type Drag = {id:number; track:Track; mode:'draw'|'move'|'start'|'end'|'scrub'; at:number; x:number; a:number; b:number; moved:boolean};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const pct=(n:number,total:number)=>`${100*clamp(n/total,0,1)}%`;
const fmt=(n:number)=>clock(n,true);
const names={video:'Видео',music:'Музыка / озвучка'};
const emptyPicture:Segment[]=[];

function fraction(e:PointerEvent<HTMLDivElement>){
  const {left,width}=e.currentTarget.getBoundingClientRect();
  return clamp((e.clientX-left)/width,0,1);
}

function CutEditor({activeEditor,onClipEdit,fps,onTogglePlay,playing,revision,sources,segments,total,busy,blockedReason,onCut,onKeep,onPreviewRange,playingRange,onSeek,previewPosition,musicDuration,musicRanges,musicFile,musicName,onCutMusic,onDetachMusic,onRestoreMusic,target,setTarget}:Props & {revision:string;target:Track;setTarget:(t:Track)=>void}){
  const audio=useMemo(()=>musicRanges??(musicDuration>0?[{start:0,duration:musicDuration}]:[]),[musicRanges,musicDuration]);
  const lengths={video:total,music:audio.reduce((n,r)=>n+r.duration,0)};
  const output=Math.max(total,lengths.music), limit=lengths[target];
  const [a,setA]=useState<number|null>(null), [b,setB]=useState<number|null>(null);
  const [local,setLocal]=useState(0), [guided,guide]=useState(false);
  const drag=useRef<Drag|null>(null), rails=useRef<Partial<Record<Track,HTMLDivElement|null>>>({});
  const locked=busy||!!blockedReason;
  const unavailable=target==='music'&&(!onCutMusic||!lengths.music);
  const head=clamp(Number.isFinite(previewPosition)?previewPosition!:local,0,output);
  const [zoom,setZoom]=useState(1), [from,setFrom]=useState(0);
  const panOffset=useRef(0), previousHead=useRef(head);
  const [panning,setPanning]=useState(false);
  const maxZoom=2**Math.max(0,Math.floor(Math.log2(output)));
  const span=output/Math.min(zoom,maxZoom), to=from>=output-span?output:from+span;
  useLayoutEffect(()=>{
    clearMarks();drag.current=null;setZoom(z=>Math.min(z,maxZoom));
    setFrom(f=>Math.min(f,Math.max(0,output-span)));
  },[revision]);
  const inside=(t:number)=>t>=from&&t<=to;
  const position=(t:number)=>pct(t-from,span);
  const picture=useMemo(()=>zoom===1?segments:visiblePieces(segments,from,to),[segments,zoom,from,to]);
  const sound=useMemo(()=>zoom===1?audio:visiblePieces(audio,from,to),[audio,zoom,from,to]);
  // Do not restart video decoding on every pointer move across a long recording.
  const strips=useFilmstrip(sources,panning?emptyPicture:picture,span);
  function magnify(next:number){
    if(locked||drag.current||next<1||next>maxZoom)return;
    setFrom(windowStart(inside(head)?head:from+span/2,output/next,output));
    setZoom(next);
  }
  // A stationary playhead must not snap the view back while browsing. During
  // playback, page only at the edge so the ruler stays steady between seeks.
  useLayoutEffect(()=>{
    if(previousHead.current!==head&&!inside(head))setFrom(windowStart(head,span,output));
    previousHead.current=head;
  },[head,from,to,span,output]);
  function pan(e:PointerEvent<HTMLDivElement>){
    if(locked||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    if(e.type==='pointermove')setPanning(true);
    setFrom(clamp(fraction(e)*output-panOffset.current,0,output-span));
  }
  function panKeys(e:KeyboardEvent<HTMLDivElement>){
    if(locked||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();
    const step=e.shiftKey?span:span/4;
    setFrom(e.key==='Home'?0:e.key==='End'?output-span:clamp(from+(e.key==='ArrowLeft'?-step:step),0,output-span));
  }
  const outside=(a!==null&&(a<0||a>limit))||(b!==null&&(b<0||b>limit));
  const range=a!==null&&b!==null&&a<b&&!outside;
  const whole=a===0&&b===limit;
  const hasKeep=!!onKeep&&target==='video';
  const canKeep=useMemo(()=>{
    if(!hasKeep||!range||whole)return false;
    try{keepVideoRange(segments,a,b);return true;}catch{return false;}
  },[hasKeep,range,whole,segments,a,b]);
  function seek(t:number){
    if(!inside(t))setFrom(windowStart(t,span,output));
    setLocal(t);onSeek?.(t);
  }
  function clearMarks(){setA(null);setB(null);guide(false);}
  function activate(t:Track){
    if(t!==target){clearMarks();setTarget(t);}
  }
  const tools=useClipTools({activeEditor,onClipEdit,fps,sources,segments,head,locked,video:target==='video',hasMarks:a!==null||b!==null,clear:clearMarks,seek,position,from,to,
    focus:()=>rails.current.video?.focus({preventScroll:true})});
  function nudge(delta:number){
    seek(clamp(Math.round((head+delta)*1e9)/1e9,0,output));
  }
  function shortcuts(e:KeyboardEvent<HTMLDivElement>){
    if(locked||drag.current||tools.dragging||e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.nativeEvent.isComposing)return;
    if(e.key==='Escape'&&(a!==null||b!==null)){
      e.preventDefault();clearMarks();return;
    }
    if(e.target instanceof HTMLInputElement)return;
    if((e.key==='Delete'||e.key==='Backspace')&&range&&!whole){e.preventDefault();if(!e.repeat)cut();return;}
    if(['+','=','-','0'].includes(e.key)){
      e.preventDefault();magnify(e.key==='0'?1:e.key==='-'?zoom/2:zoom*2);return;
    }
    if(e.code==='KeyP'&&range&&onPreviewRange&&!e.repeat){
      e.preventDefault();onPreviewRange(a,b);return;
    }
    if(!['KeyI','KeyO'].includes(e.code))return;
    const track=e.target===rails.current.music?'music':e.target===rails.current.video?'video':target;
    if(head>lengths[track]||(track==='music'&&(!onCutMusic||!lengths.music)))return;
    e.preventDefault();activate(track);
    if(e.code==='KeyI')setA(head);else setB(head);
  }
  function input(value:string,side:'a'|'b'){
    const t=value===''?null:Number(value);
    (side==='a'?setA:setB)(t);
    if(t!==null&&Number.isFinite(t)&&t>=0&&t<=limit)seek(t);
  }
  function point(e:PointerEvent<HTMLDivElement>){
    const at=fraction(e),raw=at===1?to:from+at*span;
    if(!fps||e.altKey||!onClipEdit||e.currentTarget.closest('.cut-music-lane')||at===0||at===1)return raw;
    return clamp(snapPosition(segments,raw,fps,span/e.currentTarget.getBoundingClientRect().width,output),from,to);
  }
  function begin(e:PointerEvent<HTMLDivElement>,track:Track){
    if(locked||e.button!==0||drag.current||tools.dragging||!e.isPrimary)return;
    activate(track);
    const mode=(e.target as HTMLElement).closest<HTMLElement>('[data-drag]')?.dataset.drag as Drag['mode']|undefined;
    const time=point(e), at=Math.min(time,lengths[track]);
    const scrub=track==='video'&&onClipEdit&&!tools.marking&&!e.shiftKey&&!mode;
    if(scrub){
      if(a!==null&&b!==null)clearMarks();
      tools.select(clipAt(segments,time)?.clip.id??null);
    }else if(!mode)tools.select(null);
    if(lengths[track]>0&&(track==='video'||onCutMusic)){
      drag.current={id:e.pointerId,track,mode:mode||(scrub?'scrub':'draw'),at,x:e.clientX,a:a??at,b:b??at,moved:false};
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    e.currentTarget.focus({preventScroll:true});seek(mode==='start'?a??at:mode==='end'?b??at:time);
  }
  function update(e:PointerEvent<HTMLDivElement>){
    const d=drag.current;
    if(locked||!d||d.id!==e.pointerId)return;
    if(!d.moved&&Math.abs(e.clientX-d.x)<3)return;
    d.moved=true;
    const end=lengths[d.track],time=point(e),t=Math.min(time,end);
    switch(d.mode){
      case 'scrub':tools.select(clipAt(segments,time)?.clip.id??null);seek(time);return;
      case 'draw':setA(Math.min(d.at,t));setB(Math.max(d.at,t));break;
      case 'move':{const delta=clamp(t-d.at,-d.a,end-d.b);setA(clamp(d.a+delta,0,end));setB(clamp(d.b+delta,0,end));break;}
      case 'start':if(b===null)setA(t);else{setA(Math.min(t,d.b));setB(Math.max(t,d.b));}break;
      case 'end':if(a===null)setB(t);else{setA(Math.min(t,d.a));setB(Math.max(t,d.a));}break;
    }
    seek(t);
  }
  function keyboard(e:KeyboardEvent<HTMLDivElement>,track:Track){
    if(locked)return;
    const step=e.shiftKey?1:0.1;
    if(!['Home','End','ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();activate(track);
    if(e.key==='Home'||e.key==='End')seek(e.key==='Home'?0:output);
    else nudge(e.key==='ArrowLeft'?-step:step);
  }
  const hint=blockedReason||(busy?'Идёт обработка видео.':unavailable?(lengths.music?'Эта звуковая дорожка доступна только для просмотра.':'Подключи музыку или озвучку, чтобы вырезать интервал.'):outside?`Укажи границы от 0 до ${limit.toFixed(2)} с.`:whole?'Оставь хотя бы часть дорожки: сдвинь одну из границ.':range?`Выделено ${fmt(b-a)}. ${target==='music'?'Видео не изменится.':hasKeep&&!canKeep?'Чтобы оставить выделенное, выбери не менее 0,2 с в каждом фрагменте.':'Музыка и озвучка не изменятся.'}`:a!==null&&b!==null?'Поставь конец позже начала.':a!==null?'Перемести указатель и нажми «Конец здесь».':b!==null?'Перемести указатель и нажми «Начало здесь».':guided?'Выбери начало и конец на дорожке или введи время ниже.':'Протяни по нужной дорожке, чтобы выделить интервал.');
  function cut(){
    if(!locked&&!unavailable&&range&&!whole){(target==='video'?onCut:onCutMusic)?.(a,b);clearMarks();return;}
    guide(true);rails.current[target]?.focus({preventScroll:true});
  }
  function lane(track:Track,content:ReactNode){
    const active=target===track;
    return <div className={`cut-lane cut-${track}-lane`} data-active={active}>
      <div className="cut-lane-heading"><button className="cut-lane-name" disabled={locked} aria-pressed={active} onClick={()=>activate(track)}>
        <svg display="none" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {track==='video'?<><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M10 9l5 3-5 3Z" fill="currentColor" stroke="none"/></>:<path d="M3 10v4M7.5 6v12M12 3v18M16.5 8v8M21 10v4"/>}
        </svg>
        {names[track]} <small>{fmt(lengths[track])}</small>
      </button>
        {track==='music'&&onDetachMusic&&<button type="button" className="cut-detach" disabled={locked} onClick={onDetachMusic} title="Убрать весь добавленный звук из ролика, не удаляя файл из библиотеки"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>Удалить звук</button>}
        {track==='music'&&onRestoreMusic&&<button type="button" className="cut-detach" disabled={locked} onClick={onRestoreMusic}>↶ Вернуть звук</button>}</div>
      <div ref={el=>{rails.current[track]=el;}} className="cut-track" tabIndex={locked?-1:0} role="slider" aria-label={`Позиция: ${names[track]}`} aria-disabled={locked} aria-valuemin={0} aria-valuemax={output} aria-valuenow={head} aria-valuetext={fmt(head)} aria-describedby="cut-help" onKeyDown={e=>keyboard(e,track)} aria-keyshortcuts={track==='video'?'I O Escape Control+B Meta+B S Delete Backspace Q W':'I O Escape'} onPointerDown={e=>begin(e,track)} onPointerMove={update} onPointerUp={e=>{if(drag.current?.id===e.pointerId){update(e);drag.current=null;}}} onLostPointerCapture={()=>{drag.current=null;}}>
        <div className="cut-rail">{content}</div>
        {track==='video'&&tools.selection}
        {active&&range&&b>from&&a<to&&<div className="cut-selection" data-drag="move" style={{left:position(a),right:pct(to-b,span)}}><i hidden={!inside(a)} data-drag="start"/><i hidden={!inside(b)} data-drag="end"/></div>}
        {active&&!outside&&a!==null&&b===null&&inside(a)&&<div className="cut-pin" data-drag="start" style={{left:position(a)}}/>}
        {active&&!outside&&b!==null&&a===null&&inside(b)&&<div className="cut-pin" data-drag="end" style={{left:position(b)}}/>}
        {inside(head)&&<div className="cut-playhead" style={{left:position(head)}}/>}
      </div>
    </div>;
  }
  const cannotMark=locked||unavailable||head>limit;
  return <div className="cut-tools" onKeyDown={shortcuts}>
    <div className="cut-editor">
      {tools.toolbar}
      <div className="cut-time">
        {onTogglePlay&&<button type="button" className="splice-play" aria-label={playing?'Пауза монтажа':'Воспроизвести монтаж'} title="Пробел" disabled={locked} onClick={onTogglePlay}><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d={playing?'M3 2h4v12H3zM9 2h4v12H9z':'M3 1l11 7-11 7z'}/></svg></button>}
        <button type="button" disabled={locked||head<=0} onClick={()=>nudge(-.1)} aria-label="Назад на 0,1 секунды">−0,1 с</button>
        <strong>{fmt(head)}</strong>
        <button type="button" disabled={locked||head>=output} onClick={()=>nudge(.1)} aria-label="Вперёд на 0,1 секунды">+0,1 с</button>
        {target==='video'&&segments.length>1?<div className="clip-jumps"><button aria-label="Предыдущий стык" title="Предыдущий стык (↑)" disabled={locked||head<=0} onClick={()=>tools.jump(-1)}>‹</button><button aria-label="Следующий стык" title="Следующий стык (↓)" disabled={locked||head>=total-segments[segments.length-1].duration-1e-8} onClick={()=>tools.jump(1)}>›</button></div>:<span className="cut-key-guide">← → 0,1 с · Shift + ← → 1 с</span>}
        {maxZoom>1&&<div className="cut-zoom" role="group" aria-label="Масштаб дорожек">
          <button type="button" disabled={locked||zoom===1} aria-label="Уменьшить масштаб" title="Уменьшить масштаб (−)" onClick={()=>magnify(zoom/2)}>−</button>
          <button type="button" disabled={locked||zoom===1} aria-label={`Масштаб ${zoom}×. Показать всё`} title="Показать всё (0)" onClick={()=>magnify(1)}>{zoom}×</button>
          <button type="button" disabled={locked||zoom===maxZoom} aria-label="Увеличить масштаб" title="Увеличить масштаб (+)" onClick={()=>magnify(zoom*2)}>+</button>
        </div>}
      </div>
      {zoom>1&&<div className="cut-overview">
        <button type="button" disabled={locked||from<=0} aria-label="Сдвинуть шкалу влево" onClick={()=>setFrom(Math.max(0,from-span/2))}>‹</button>
        <div className="cut-pan" role="slider" tabIndex={locked?-1:0} aria-disabled={locked} aria-label="Видимый интервал дорожек" aria-valuemin={0} aria-valuemax={output-span} aria-valuenow={from} aria-valuetext={`${fmt(from)} – ${fmt(to)}`} title="Перетащи окно по всей записи" onKeyDown={panKeys}
        onPointerDown={e=>{
          if(locked||e.button!==0)return;
          const at=fraction(e)*output;
          panOffset.current=inside(at)?at-from:span/2;
          e.currentTarget.setPointerCapture(e.pointerId);pan(e);
        }} onPointerMove={pan} onLostPointerCapture={()=>setPanning(false)}>
          <div>
            {range&&<b style={{left:pct(a,output),width:pct(b-a,output)}}/>}
            <span style={{left:pct(from,output),width:pct(span,output)}}/>
            <i style={{left:pct(head,output)}}/>
          </div>
        </div>
        <button type="button" disabled={locked||to>=output} aria-label="Сдвинуть шкалу вправо" onClick={()=>setFrom(Math.min(output-span,from+span/2))}>›</button>
      </div>}
      <div className="cut-ruler" title="Нажми или проведи по шкале для перемотки" onPointerDown={e=>{if(!locked&&e.button===0){e.currentTarget.setPointerCapture(e.pointerId);rails.current[target]?.focus({preventScroll:true});seek(point(e));}}} onPointerMove={e=>{if(!locked&&e.currentTarget.hasPointerCapture(e.pointerId))seek(point(e));}}>
        <span>{fmt(from)}</span><span>{fmt(from+span/2)}</span><span>{fmt(to)}</span>
        <span className="cut-quarter">{fmt(from+span/4)}</span><span className="cut-quarter">{fmt(from+3*span/4)}</span>
        {inside(head)&&<i style={{left:position(head)}}/>}
      </div>
      {lane('video',picture.map(s=>{
        const source=sources.find(v=>v.id===s.sourceId), frames=strips[s.id]||[];
        return <div className="cut-piece" data-selected={tools.selected?.clip.id===s.id} key={s.id} style={{width:pct(s.duration,span)}}><div className="cut-tiles" aria-hidden="true">{frames.map((frame,i)=><img key={i} src={frame} alt="" draggable={false}/>)}</div><span>{source?.name||'Видео'}</span></div>;
      }))}
      {lane('music',<>
        {sound.length?sound.map((r,i)=><div className="cut-sound-piece" key={i} style={{width:pct(r.duration,span)}}>
          <span>{musicName||'Звук'}</span>
        </div>):<span className="cut-no-sound">Нет звука</span>}
        {musicFile&&<MusicWaveform file={musicFile} ranges={sound} duration={span}/>}
      </>)}
    </div>
    <div className="cut-controls" hidden={!!onClipEdit&&target==='video'&&!tools.marking&&a===null&&b===null}>
      <div className="cut-marks">
        <button type="button" disabled={cannotMark} data-marked={a!==null} aria-keyshortcuts="I" title="Начало здесь (I)" onClick={()=>setA(head)}>Начало здесь <kbd aria-hidden="true">I</kbd><small>{a===null?'—':fmt(a)}</small></button>
        <button type="button" disabled={cannotMark} data-marked={b!==null} aria-keyshortcuts="O" title="Конец здесь (O)" onClick={()=>setB(head)}>Конец здесь <kbd aria-hidden="true">O</kbd><small>{b===null?'—':fmt(b)}</small></button>
        <button type="button" className="cut-clear" disabled={locked||(a===null&&b===null)} onClick={clearMarks} aria-label="Снять выделение" aria-keyshortcuts="Escape" title="Снять выделение (Esc)">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 5l14 14M5 19L19 5"/></svg>
        </button>
      </div>
      <div className="cut-actions">
      {onKeep&&target==='video'&&<button type="button" className="cut-keep" disabled={locked||!canKeep} title="Убрать видео до и после выделения" onClick={()=>{if(canKeep&&range&&!locked){onKeep(a,b);clearMarks();}}}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 12h18M9 4H6v16h3M15 4h3v16h-3"/></svg>Оставить выделенное
      </button>}
      <button className="cut-remove" disabled={locked||unavailable} onClick={cut}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 13 13M8 16 21 3"/></svg>{target==='video'?'Вырезать из видео':'Вырезать из звука'}</button>
      </div>
    </div>
    <div className="cut-selection-info">
      {range&&onPreviewRange&&<button type="button" disabled={locked} aria-keyshortcuts="P" title="Просмотр выделенного интервала со звуком (P)" onClick={()=>onPreviewRange(a,b)}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d={playingRange?'M3 2h4v12H3zM9 2h4v12H9z':'M3 1l11 7-11 7z'}/></svg>
        {playingRange?'Пауза':'Посмотреть выделение'}
      </button>}
      <p id="cut-help" className="cut-feedback" role="status">{(!locked&&!guided&&tools.info)||hint}</p>
    </div>
    <details className="cut-exact"><summary>Точно по времени</summary><div>
      <label>Начало, с<input type="number" min={0} max={limit} step="any" disabled={locked||unavailable} value={a??''} placeholder="—" onChange={e=>input(e.target.value,'a')}/></label>
      <label>Конец, с<input type="number" min={0} max={limit} step="any" disabled={locked||unavailable} value={b??''} placeholder="—" onChange={e=>input(e.target.value,'b')}/></label>
    </div></details>
  </div>;
}

export default function FullVideoTimeline(props:Props){
  const {segments,total,checks,busy,blockedReason,canUndo,canRedo,onUndo,onRedo,sources}=props;
  const [target,setTarget]=useState<Track>('video');
  useLayoutEffect(()=>{if(!props.musicDuration)setTarget('video');},[props.musicDuration]);
  const errors=checks.filter(c=>c.kind==='error');
  const smallPicture=checks.find(c=>c.id==='small-vertical-picture');
  const tail=props.musicDuration-total;
  const hasTail=total>0&&tail>1e-9;
  const tailLabel=tail<.1?'меньше 0,1 с':`${new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(tail)} с`;
  const revision=JSON.stringify([segments.map(s=>[s.id,s.sourceId,s.start,s.duration]),props.musicRanges,props.musicDuration,props.musicName]);
  return <section className="full-video-panel cut-dock" aria-labelledby="full-video-title">
    <header className="cut-header"><h2 id="full-video-title">Дорожки монтажа</h2>
      <div>
        <button disabled={busy||!!blockedReason||!canUndo} onClick={onUndo} title="Отменить (Ctrl+Z)" aria-label="Отменить">
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4 4 9l5 5M4 9h11a5 5 0 0 1 0 10h-3"/></svg>
        </button>
        <button disabled={busy||!!blockedReason||!canRedo} onClick={onRedo} title="Вернуть (Ctrl+Shift+Z)" aria-label="Вернуть">
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m15 4 5 5-5 5M20 9H9a5 5 0 0 0 0 10h3"/></svg>
        </button>
      </div>
    </header>
    {segments.length>0&&total>0?<CutEditor revision={revision} {...props} target={target} setTarget={setTarget}/>:<p className="cut-empty">Добавь видео, чтобы выделить и вырезать лишние кадры.</p>}
    {!blockedReason&&segments.length>0&&(hasTail||smallPicture)&&<aside className="cut-publish-check" aria-label="Проверка ролика перед экспортом">
      {smallPicture&&<p>{smallPicture.message}</p>}
      {hasTail&&<div><p>После конца видео последний кадр останется на экране, пока доигрывает звук ({tailLabel}).</p>
        {props.onTrimMusicTail&&<button type="button" disabled={busy} onClick={props.onTrimMusicTail}>Обрезать звук по концу видео</button>}</div>}
    </aside>}
    {sources.length>0&&errors.length>0&&<details className="cut-errors"><summary>Что исправить перед сохранением ({errors.length})</summary><ul>{errors.map(c=><li key={c.id}>{c.message}</li>)}</ul></details>}
  </section>;
}
