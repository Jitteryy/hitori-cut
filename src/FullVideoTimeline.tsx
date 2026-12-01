import {useRef, useState, type PointerEvent} from 'react';
import type {Segment, VideoSource} from './contracts';
import type {MontageCheck} from './montage-tools';
import {clock} from './project';
import './full-video.css';

type Props={sources:VideoSource[];segments:Segment[];total:number;checks:MontageCheck[];busy:boolean;valid:boolean;onExport:()=>void;canUndo:boolean;canRedo:boolean;onUndo:()=>void;onRedo:()=>void;onCut:(start:number,end:number)=>void;musicDuration:number;musicName?:string;edited?:boolean;onSeek?:(position:number)=>void;previewPosition?:number};
type EditorProps=Pick<Props,'sources'|'segments'|'total'|'busy'|'onCut'|'onSeek'|'previewPosition'>;
const percent=(n:number,total:number)=>`${Math.max(0,Math.min(100,n/total*100))}%`;

function CutEditor({sources,segments,total,busy,onCut,onSeek,previewPosition}:EditorProps){
  const [from,setFrom]=useState('0');
  const [to,setTo]=useState('');
  const drag=useRef<{id:number;anchor:number}|null>(null);
  const start=Number(from), end=Number(to);
  const complete=from!==''&&to!=='';
  const inRange=complete&&start>=0&&start<end&&end<=total;
  const all=inRange&&start===0&&end===total;
  const allowed=inRange&&!all&&!busy;
  function point(e:PointerEvent<HTMLDivElement>){
    const r=e.currentTarget.getBoundingClientRect();
    const x=Math.max(0, Math.min(1,(e.clientX-r.left)/r.width));
    return x===1?total:Math.min(total,Math.round(x*total*100)/100);
  }
  function update(e:PointerEvent<HTMLDivElement>){
    if(busy||drag.current?.id!==e.pointerId)return;
    const position=point(e),anchor=drag.current.anchor;
    setFrom(String(Math.min(position,anchor)));setTo(String(Math.max(position,anchor)));onSeek?.(position);
  }
  function begin(e:PointerEvent<HTMLDivElement>){
    if(busy||e.button!==0||drag.current)return;
    const edge=(e.target as HTMLElement).dataset.edge;
    drag.current={id:e.pointerId,anchor:edge==='start'?end:edge==='end'?start:point(e)};
    e.currentTarget.setPointerCapture(e.pointerId);update(e);
  }
  function input(value:string,side:'start'|'end'){
    (side==='start'?setFrom:setTo)(value);
    if(value!==''&&Number(value)>=0&&Number(value)<=total)onSeek?.(Number(value));
  }
  const name=(s:Segment)=>sources.find(v=>v.id===s.sourceId)?.name||'Видео';
  return <div className="cut-editor">
    <p id="cut-help">Протяни по дорожке, чтобы выделить лишнее, или введи границы в секундах.</p>
    <div className="cut-ruler" aria-hidden="true"><span>00:00</span><span>{clock(total/2,true)}</span><span>{clock(total,true)}</span></div>
    <div className="cut-rail" aria-label="Видеодорожка" role="group" aria-describedby="cut-help" onPointerDown={begin} onPointerMove={update} onPointerUp={e=>{update(e);if(drag.current?.id===e.pointerId)drag.current=null;}} onLostPointerCapture={e=>{if(drag.current?.id===e.pointerId)drag.current=null;}}>
      {segments.map(s=><div className="cut-piece" key={s.id} style={{width:percent(s.duration,total)}} title={`${name(s)} · ${clock(s.start,true)}–${clock(s.start+s.duration,true)}`}><span>{name(s)}</span></div>)}
      {inRange&&<div className="cut-selection" style={{left:percent(start,total),width:percent(end-start,total)}}><i data-edge="start"/><i data-edge="end"/></div>}
      {previewPosition!==undefined&&Number.isFinite(previewPosition)&&<span className="cut-playhead" style={{left:percent(previewPosition,total)}}/>}
    </div>
    <div className="cut-controls">
      <label>Начало, с<input type="number" min="0" max={total} step="any" disabled={busy} value={from} onChange={e=>input(e.target.value,'start')}/></label>
      <label>Конец, с<input type="number" min="0" max={total} step="any" disabled={busy} value={to} placeholder="—" onChange={e=>input(e.target.value,'end')}/></label>
      <button className="cut-remove" disabled={!allowed} onClick={()=>{if(allowed)onCut(start,end);}}>Вырезать выделенное</button>
    </div>
    <p className="cut-feedback">{all?'Оставь хотя бы часть видео.':inRange?`Будет вырезано ${clock(end-start,true)}. Звуковая дорожка не изменится.`:complete&&start!==end?`Начало должно быть раньше конца, границы — от 0 до ${Number(total.toFixed(3))} с.`:'Границы отсчитываются от начала собранного видео.'}</p>
    <details className="cut-pieces"><summary>Фрагменты в сборке: {segments.length}</summary><ol>{segments.map(s=><li key={s.id}><strong>{name(s)}</strong><span>{clock(s.start,true)} – {clock(s.start+s.duration,true)}</span></li>)}</ol></details>
  </div>;
}

export default function FullVideoTimeline(props:Props){
  const {sources,total,segments,checks,busy,valid,onExport,canUndo,canRedo,onUndo,onRedo,musicDuration,musicName,edited}=props;
  const errors=checks.filter(check=>check.kind==='error');
  const output=total>0?Math.max(total,musicDuration||0):total;
  const tail=output-total;
  return <section className="timeline-panel full-video-panel" aria-labelledby="full-video-title">
    <div className="history-tools"><button disabled={busy||!canUndo} onClick={onUndo} title="Ctrl+Z">↶ Отменить</button><button disabled={busy||!canRedo} onClick={onRedo} title="Ctrl+Shift+Z">↷ Вернуть</button><span>История изменений</span></div>
    <div className="timeline-header"><div><h2 id="full-video-title">{edited?'Монтаж видео':'Видео целиком'}</h2><span>Записи идут в порядке добавления</span></div><strong className="full-video-duration" title="Длительность изображения">{clock(total,true)}</strong></div>
    {segments.length&&total>0?<><CutEditor key={JSON.stringify(segments.map(s=>[s.sourceId,s.start,s.duration]))} {...props}/>
      {musicDuration>0&&<div className="cut-audio"><strong>{musicName||'Звуковая дорожка'}</strong><span>{clock(musicDuration,true)} с выбранного старта</span></div>}
      {tail>0&&<p className="cut-hold">Последний кадр останется на экране ещё {clock(tail,true)}, до конца звука.</p>}
    </>:<div className="empty-timeline"><p>Добавь видео, чтобы собрать дорожку.<br/><span>Запись можно сохранить целиком или вырезать лишнее.</span></p></div>}
    {sources.length>0&&<details className={'preflight'+(errors.length?' has-error':'')}><summary>Проверка перед сохранением · {errors.length?errors.length+' ошибок':'можно сохранить'}</summary><ul>{checks.map(check=><li className={check.kind} key={check.id}>{check.message}</li>)}</ul></details>}
    <div className="export-bar"><div><strong>{sources.length?clock(output,true)+' · готовое видео':'Готовый файл — MP4'}</strong><p>{errors[0]?.message||'Исходные файлы останутся без изменений.'}</p></div><button className="export-button" disabled={busy||!valid} onClick={onExport}>{busy?'Обработка…':edited?'Сохранить видео':'Сохранить видео целиком'}</button></div>
  </section>;
}
