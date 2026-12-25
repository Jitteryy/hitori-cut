import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent, type KeyboardEvent} from 'react';
import {keepVideoRange} from './keep-video-range';
import {clipAt,snapPosition} from './clip-edit';
import {useClipTools,type ClipOptions} from './ClipTools';
import {visiblePieces, windowStart} from './timeline-window';
import type {Segment, VideoSource} from './contracts';
import type {MontageCheck} from './montage-tools';
import {killTimes} from './kill-counter';
import {clock} from './project';
import {Shortcuts} from './StudioControls';
import {Glyph, type GlyphName} from './ui/Glyph';
import {timecode} from './ui/Monitor';
import {useFilmstrip} from './use-filmstrip';
import MusicWaveform from './MusicWaveform';

type Track='video'|'music';
type Props = ClipOptions & {
  sources:(VideoSource & {thumbnail?:string})[]; segments:Segment[]; total:number;
  checks:MontageCheck[]; busy:boolean; blockedReason?:string;
  canUndo:boolean; canRedo:boolean; onUndo:()=>void; onRedo:()=>void;
  onKeep?:(start:number,end:number)=>void;
  onPreviewRange?:(start:number,end:number)=>void; playingRange?:boolean;
  onCut:(start:number,end:number)=>void; musicDuration:number; musicName?:string; onDetachMusic?:()=>void; onRestoreMusic?:()=>void;
  musicFile?:File; musicRanges?:{start:number;duration:number}[]; onCutMusic?:(start:number,end:number)=>void; onTrimMusicTail?:()=>void;
  onSeek?:(position:number)=>void; previewPosition?:number;
  /** Captions in output seconds. */ words?:readonly {text:string;start:number;end:number;accent?:boolean}[];
  /** Sounds laid over the main one. The length is not known until the file is open. */ layers?:readonly {soundId:string;name:string;start:number;length?:number}[];
};
type Drag = {id:number; track:Track; mode:'draw'|'move'|'start'|'end'|'scrub'; at:number; x:number; a:number; b:number; moved:boolean};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const pct=(n:number,total:number)=>`${100*clamp(n/total,0,1)}%`;
const fmt=(n:number)=>clock(n,true);
const names={video:'Видео',music:'Музыка / озвучка'};
const lanes:Record<Track,{name:string;glyph:GlyphName}>={video:{name:'Видео',glyph:'film-strip'},music:{name:'Звук',glyph:'waveform'}};
const emptyPicture:Segment[]=[];
const steps=[.1,.2,.5,1,2,5,10,15,30,60];

/** Frames at fixed places of the recording. A cut then changes only the two frames at its edges, all the others are already known. */
function tilesOf(segments:readonly Segment[],span:number){
  const step=2**Math.round(Math.log2(span/13));
  return segments.flatMap(s=>{
    const tiles:(Segment&{place:string})[]=[],end=s.start+s.duration;
    for(let k=Math.floor(s.start/step+1e-6);k*step<end-1e-6;k++){
      const from=Math.max(s.start,k*step),to=Math.min(end,(k+1)*step);
      if(to-from>1e-6)tiles.push({...s,id:`${s.id}/${k}`,start:from,duration:to-from,place:`${s.sourceId}/${step}/${k}`});
    }
    return tiles;
  });
}

function fraction(e:PointerEvent<HTMLDivElement>){
  const {left,width}=e.currentTarget.getBoundingClientRect();
  return clamp((e.clientX-left)/width,0,1);
}

function CutEditor({activeEditor,onClipEdit,fps,revision,sources,segments,total,busy,blockedReason,onCut,onKeep,onPreviewRange,playingRange,onSeek,previewPosition,musicDuration,musicRanges,musicFile,musicName,onCutMusic,onDetachMusic,onRestoreMusic,target,setTarget,words,layers,history,remarks}:Props & {revision:string;target:Track;setTarget:(t:Track)=>void;/** Undo and redo. */history:ReactNode;/** What to look at before the export. */remarks:ReactNode}){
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
  const tiles=useMemo(()=>tilesOf(picture,span),[picture,span]);
  const strips=useFilmstrip(sources,panning?emptyPicture:tiles,span),seen=useRef(new Map<string,string>());
  useEffect(()=>{
    for(const tile of tiles){const frame=strips[tile.id]?.[0];if(frame)seen.current.set(tile.place,frame);}
    // Only the frames of the last views are worth keeping.
    while(seen.current.size>240)seen.current.delete(seen.current.keys().next().value!);
  },[strips,tiles]);
  /** The same place, or a known frame close to it while the exact one is being read. */
  function near({place,sourceId,start,duration}:Segment&{place:string}){
    const known=seen.current.get(place);if(known)return known;
    let best:string|undefined,gap=span/3;
    for(const [key,frame] of seen.current){if(!key.startsWith(sourceId+'/'))continue;const [step,k]=key.slice(sourceId.length+1).split('/').map(Number),far=Math.abs((k+.5)*step-start-duration/2);if(far<gap){gap=far;best=frame;}}
    return best;
  }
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
  const tools=useClipTools({activeEditor,onClipEdit,fps,sources,segments,head,locked,video:target==='video',hasMarks:a!==null||b!==null,ownSound:lengths.music>0,clear:clearMarks,seek,position,from,to,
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
  /** Marks take the place of the clip tools, so the row never grows. */
  const ranging=!onClipEdit||target==='music'||tools.marking||a!==null||b!==null;
  const hint=blockedReason||(busy?'Закончу, и дорожки снова откроются.':unavailable?(lengths.music?'Эту звуковую дорожку можно только слушать.':'Добавь озвучку или музыку, чтобы вырезать из неё кусок.'):outside?`Границы: от 0 до ${limit.toFixed(2)} с.`:whole?'Оставь хотя бы часть дорожки: сдвинь одну из границ.':range?hasKeep&&!canKeep?`${timecode(b-a)}. Чтобы оставить только это, выдели не меньше 0,2 с в каждом фрагменте.`:`${timecode(b-a)}, ${target==='music'?'видео':'звук'} не изменится`:a!==null&&b!==null?'Поставь конец позже начала.':a!==null?'Поставь курсор на конец и нажми «Конец».':b!==null?'Поставь курсор на начало и нажми «Начало».':guided?'Сначала выбери начало и конец.':ranging?'Протяни по дорожке, чтобы выделить кусок.':'');
  const said=!locked&&!guided&&tools.info||hint;
  function cut(){
    if(!locked&&!unavailable&&range&&!whole){(target==='video'?onCut:onCutMusic)?.(a,b);clearMarks();return;}
    guide(true);rails.current[target]?.focus({preventScroll:true});
  }
  const locate=(start:number,end:number)=>({left:position(start),width:pct(Math.min(end,to)-Math.max(start,from),span)});
  function lane(track:Track,content:ReactNode){
    const active=target===track,{name,glyph}=lanes[track];
    return <div className={`cut-lane cut-${track}-lane`} data-active={active}>
      <div className="cut-lane-heading"><button type="button" className="cut-lane-name" disabled={locked} aria-pressed={active} aria-label={names[track]} title={track==='video'?'Резать видео':'Резать звук'} onClick={()=>activate(track)}><Glyph name={glyph} size={16}/><span>{name}</span></button>
        {track==='music'&&onDetachMusic&&<button type="button" className="icon-button cut-detach" disabled={locked} onClick={onDetachMusic} aria-label="Удалить звук" title="Убрать звук из ролика. Файл останется в «Твоих звуках»"><Glyph name="trash" size={16}/></button>}
        {track==='music'&&onRestoreMusic&&<button type="button" className="icon-button cut-detach" disabled={locked} onClick={onRestoreMusic} aria-label="Вернуть звук" title="Вернуть звук"><Glyph name="arrow-counter-clockwise" size={16}/></button>}</div>
      <div ref={el=>{rails.current[track]=el;}} className="cut-track" data-scrub={track==='video'&&!ranging||undefined} tabIndex={locked?-1:0} role="slider" aria-label={`Позиция: ${names[track]}`} aria-disabled={locked} aria-valuemin={0} aria-valuemax={output} aria-valuenow={head} aria-valuetext={fmt(head)} aria-describedby="cut-help" onKeyDown={e=>keyboard(e,track)} aria-keyshortcuts={track==='video'?'I O Escape Control+B Meta+B S Delete Backspace Q W':'I O Escape'} onPointerDown={e=>begin(e,track)} onPointerMove={update} onPointerUp={e=>{if(drag.current?.id===e.pointerId){update(e);drag.current=null;}}} onLostPointerCapture={()=>{drag.current=null;}}>
        <div className="cut-rail">{content}</div>
        {track==='video'&&tools.selection}
        {active&&range&&b>from&&a<to&&<div className="cut-selection" data-drag="move" style={{left:position(a),right:pct(to-b,span)}}><i hidden={!inside(a)} data-drag="start"/><i hidden={!inside(b)} data-drag="end"/></div>}
        {active&&!outside&&a!==null&&b===null&&inside(a)&&<div className="cut-pin" data-drag="start" style={{left:position(a)}}/>}
        {active&&!outside&&b!==null&&a===null&&inside(b)&&<div className="cut-pin" data-drag="end" style={{left:position(b)}}/>}
      </div>
    </div>;
  }
  /** The ruler and the lanes that are only watched: a press goes to that place. */
  const scrub={onPointerDown:(e:PointerEvent<HTMLDivElement>)=>{if(!locked&&e.button===0){e.currentTarget.setPointerCapture(e.pointerId);rails.current[target]?.focus({preventScroll:true});seek(point(e));}},onPointerMove:(e:PointerEvent<HTMLDivElement>)=>{if(!locked&&e.currentTarget.hasPointerCapture(e.pointerId))seek(point(e));}};
  const passive=(key:string,kind:'words'|'music',name:string,glyph:GlyphName,content:ReactNode)=><div className="cut-lane" key={key} data-kind={kind}>
    <div className="cut-lane-heading"><span className="cut-lane-name" title={name}><Glyph name={glyph} size={16}/><span>{kind==='words'?name:'Поверх'}</span></span></div>
    <div className="cut-track" role="group" aria-label={name} data-scrub {...scrub}><div className="lane" data-kind={kind}>{content}</div></div>
  </div>;
  const cannotMark=locked||unavailable||head>limit,step=steps.find(n=>span/n<=12)??Math.ceil(span/720)*60;
  const ticks=[];
  for(let k=Math.ceil(from/step-1e-6);k*step<to-span*.02;k++)ticks.push(k*step);
  const kills=killTimes(segments).filter(inside),tail=lengths.music-total;
  return <div className="cut-tools" onKeyDown={shortcuts}>
    <div className="cut-bar">
      {history}<i className="cut-rule"/>
      {ranging?<div className="cut-controls" role="group" aria-label="Выделенный интервал">
        <button type="button" className="tool" disabled={cannotMark} data-marked={a!==null} aria-keyshortcuts="I" aria-label="Начало здесь" title="Начало здесь (I)" onClick={()=>setA(head)}>Начало</button>
        <span className="cut-exact"><input type="number" aria-label="Начало, с" min={0} max={limit} step="any" disabled={locked||unavailable} value={a===null?'':Number(a.toFixed(3))} placeholder="0" onChange={e=>input(e.target.value,'a')}/></span>
        <button type="button" className="tool" disabled={cannotMark} data-marked={b!==null} aria-keyshortcuts="O" aria-label="Конец здесь" title="Конец здесь (O)" onClick={()=>setB(head)}>Конец</button>
        <span className="cut-exact"><input type="number" aria-label="Конец, с" min={0} max={limit} step="any" disabled={locked||unavailable} value={b===null?'':Number(b.toFixed(3))} placeholder={limit.toFixed(1)} onChange={e=>input(e.target.value,'b')}/></span>
        <button type="button" className="tool cut-clear" disabled={locked||(a===null&&b===null)} onClick={clearMarks} aria-label="Снять выделение" aria-keyshortcuts="Escape" title="Снять выделение (Esc)"><Glyph name="x" size={16}/></button>
        <i className="cut-rule"/>
        {onPreviewRange&&<button type="button" className="tool" disabled={locked||!range} aria-keyshortcuts="P" aria-label={playingRange?'Пауза':'Посмотреть выделение'} title="Посмотреть выделение со звуком (P)" onClick={()=>{if(range)onPreviewRange(a,b);}}><Glyph name={playingRange?'pause-fill':'play-fill'} size={16}/><span>{playingRange?'Пауза':'Посмотреть'}</span></button>}
        {onKeep&&target==='video'&&<button type="button" className="tool cut-keep" disabled={locked||!canKeep} aria-label="Оставить выделенное" title="Убрать видео до и после выделения" onClick={()=>{if(canKeep&&range&&!locked){onKeep(a,b);clearMarks();}}}><Glyph name="crop"/><span>Оставить</span></button>}
        <button type="button" className="tool cut-remove" disabled={locked||unavailable} aria-label={target==='video'?'Вырезать из видео':'Вырезать из звука'} title="Вырезать выделенное (Delete)" onClick={cut}><Glyph name="scissors"/><span>Вырезать</span></button>
      </div>:tools.toolbar}
      {tools.range&&<><i className="cut-rule"/>{tools.range}</>}
      <p id="cut-help" className="cut-feedback" role="status" title={said||undefined}>{said}</p>
      {remarks}
      {target==='video'&&segments.length>1&&<div className="clip-jumps"><button type="button" className="tool" aria-label="Предыдущий стык" title="Предыдущий стык (↑)" disabled={locked||head<=0} onClick={()=>tools.jump(-1)}><Glyph name="skip-back"/></button><button type="button" className="tool" aria-label="Следующий стык" title="Следующий стык (↓)" disabled={locked||head>=total-segments[segments.length-1].duration-1e-8} onClick={()=>tools.jump(1)}><Glyph name="skip-forward"/></button></div>}
      {maxZoom>1&&<div className="cut-zoom" role="group" aria-label="Масштаб дорожек">
        <button type="button" className="tool" disabled={locked||zoom===1} aria-label="Уменьшить масштаб" title="Уменьшить масштаб (−)" onClick={()=>magnify(zoom/2)}><Glyph name="magnifying-glass-minus"/></button>
        <button type="button" className="tool cut-scale" disabled={locked||zoom===1} aria-label={`Масштаб ${zoom}×. Показать всё`} title="Показать всё (0)" onClick={()=>magnify(1)}>{zoom}×</button>
        <button type="button" className="tool" disabled={locked||zoom===maxZoom} aria-label="Увеличить масштаб" title="Увеличить масштаб (+)" onClick={()=>magnify(zoom*2)}><Glyph name="magnifying-glass-plus"/></button>
      </div>}
      <Shortcuts disabled={busy} bare/>
    </div>
    <div className="cut-editor">
      <div className="cut-lane"><span/>
        <div className="cut-ruler ruler" title="Нажми или проведи для перемотки" {...scrub}>{ticks.map(t=><span key={t} aria-hidden="true" style={{left:position(t)}}>{timecode(t,step<1)}</span>)}</div></div>
      {lane('video',<>{picture.map(s=>{
        const source=sources.find(v=>v.id===s.sourceId);
        return <div className="cut-piece" data-selected={tools.selected?.clip.id===s.id||undefined} key={s.id} style={{width:pct(s.duration,span)}}><div className="cut-tiles" aria-hidden="true">{tiles.filter(t=>t.id.startsWith(s.id+'/')).map(t=>{const frame=strips[t.id]?.[0]??near(t);return <i key={t.id} style={{flexGrow:t.duration,backgroundImage:frame&&`url(${frame})`}}/>;})}</div><span className="piece" style={{left:0,width:'100%'}}><b>{source?.name||'Видео'}</b></span></div>;
      })}{tail>1e-9&&to>total&&<div className="cut-hold" style={{width:pct(to-Math.max(total,from),span)}} title="Видео кончилось, а звук ещё идёт: на экране останется последний кадр"><span>Последний кадр</span></div>}
      {kills.map((k,i)=><span className="kill" key={i} aria-hidden="true" style={{left:position(k)}}><Glyph name="skull-fill" size={11}/></span>)}</>)}
      {!!words?.length&&passive('words','words','Слова','subtitles',words.filter(w=>w.end>from&&w.start<to).map((w,i)=><span className="word" key={i} data-accent={w.accent||undefined} style={locate(w.start,w.end)}><b>{w.text}</b></span>))}
      {lane('music',<>
        {sound.length?sound.map((r,i)=><div className="cut-sound-piece" key={i} style={{width:pct(r.duration,span)}}><span>{musicName||'Звук'}</span></div>):<span className="cut-no-sound lane-empty">{onRestoreMusic?'Звук убран':'Без озвучки и музыки'}</span>}
        {musicFile&&<MusicWaveform file={musicFile} ranges={sound} duration={span}/>}
      </>)}
      {layers?.map(l=>passive(l.soundId,'music','Поверх: '+l.name,'music-notes',l.start<to&&(l.length===undefined||l.start+l.length>from)&&<span className="block" style={locate(l.start,Math.min(output,l.start+(l.length??output)))}><b>{l.name}</b></span>))}
      <div className="cut-heads" aria-hidden="true">{inside(head)&&<div className="cut-playhead playhead" style={{left:position(head)}}/>}</div>
      {zoom>1&&<div className="cut-overview">
        <button type="button" disabled={locked||from<=0} aria-label="Сдвинуть шкалу влево" onClick={()=>setFrom(Math.max(0,from-span/2))}><Glyph name="caret-down" size={12}/></button>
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
        <button type="button" disabled={locked||to>=output} aria-label="Сдвинуть шкалу вправо" onClick={()=>setFrom(Math.min(output-span,from+span/2))}><Glyph name="caret-down" size={12}/></button>
      </div>}
    </div>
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
  const history=<div className="cut-history" role="group" aria-label="История правок">
    <button type="button" className="tool" disabled={busy||!!blockedReason||!canUndo} onClick={onUndo} title="Отменить (Ctrl+Z)" aria-label="Отменить"><Glyph name="arrow-counter-clockwise"/></button>
    <button type="button" className="tool" disabled={busy||!!blockedReason||!canRedo} onClick={onRedo} title="Вернуть (Ctrl+Shift+Z)" aria-label="Вернуть"><Glyph name="arrow-clockwise"/></button>
  </div>;
  const advice=!blockedReason&&segments.length>0?[smallPicture&&'Картинка мелкая',hasTail&&`Звук длиннее на ${tailLabel}`].filter(Boolean):[];
  const remarks=sources.length>0&&(errors.length>0||advice.length>0)&&<details className="cut-remarks" onBlur={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))e.currentTarget.open=false;}} onKeyDown={e=>{if(e.key==='Escape'&&e.currentTarget.open){e.stopPropagation();e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus();}}}>
    <summary className="tool" data-error={errors.length>0||undefined}><Glyph name="warning-circle"/><span>{errors.length?`Исправить: ${errors.length}`:advice.length>1?`Замечания: ${advice.length}`:advice[0]}</span></summary>
    <div role="group" tabIndex={-1} aria-label="Проверка перед сохранением">
      {errors.map(c=><p key={c.id} data-error>{c.message}</p>)}
      {!blockedReason&&smallPicture&&<p>{smallPicture.message}</p>}
      {!blockedReason&&hasTail&&<><p>Звук длиннее видео на {tailLabel}: пока он доигрывает, на экране останется последний кадр.</p>
        {props.onTrimMusicTail&&<button type="button" className="btn" disabled={busy} onClick={props.onTrimMusicTail}>Обрезать звук по концу видео</button>}</>}
    </div>
  </details>;
  return <section className="full-video-panel cut-dock" aria-labelledby="full-video-title">
    <h2 id="full-video-title" className="sr-only">Дорожки монтажа</h2>
    {segments.length>0&&total>0?<CutEditor revision={revision} {...props} target={target} setTarget={setTarget} history={history} remarks={remarks}/>:<div className="cut-tools"><div className="cut-bar">{history}<p className="cut-feedback">{blockedReason||'Добавь видео, и дорожки появятся здесь.'}</p>{remarks}</div></div>}
  </section>;
}
