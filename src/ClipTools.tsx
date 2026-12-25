import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent} from 'react';
import {clipAt,clipSpans,MIN_CLIP,removeClip,splitClip,splitIssue,trimClip,trimIssue,trimLimits,type ClipEdit,type Edge} from './clip-edit';
import {removedNote} from './editor-ui';
import {timecode} from './ui/Monitor';
import {Glyph} from './ui/Glyph';
import type {Segment,VideoSource} from './contracts';

export type ClipOptions={
  onClipEdit?:(edit:ClipEdit)=>void;
  fps?:number;
  activeEditor?:boolean;
};
type Options=ClipOptions & {
  sources:VideoSource[];segments:Segment[];head:number;locked:boolean;video:boolean;hasMarks:boolean;ownSound?:boolean;
  focus:()=>void;clear:()=>void;seek:(at:number)=>void;
  from:number;to:number;position:(at:number)=>string;
};
type EdgeDrag={pointer:number;edge:Edge;origin:number;x:number;time:number;min:number;max:number;initial:number;scale:number;id:string};
// Phosphor's arrow to a line: everything between the edge of the clip and the cursor goes away.
const Trim=({edge}:{edge:Edge})=><svg className="glyph" aria-hidden="true" width="18" height="18" viewBox="0 0 256 256" fill="currentColor"><path transform={edge==='left'?'matrix(-1 0 0 1 256 0)':undefined} d="M224,128a8,8,0,0,1-8,8H91.31l34.35,34.34a8,8,0,0,1-11.32,11.32l-48-48a8,8,0,0,1,0-11.32l48-48a8,8,0,0,1,11.32,11.32L91.31,120H216A8,8,0,0,1,224,128ZM40,32a8,8,0,0,0-8,8V216a8,8,0,0,0,16,0V40A8,8,0,0,0,40,32Z"/></svg>;

/** Clip selection is UI state, never a second timeline. A trim is one commit at pointer-up. */
export function useClipTools(options:Options){
  const {head,segments,sources,locked,onClipEdit,video,hasMarks,clear,seek,focus,from,to,position,activeEditor,ownSound,fps=30}=options;
  const [chosen,choose]=useState<string|null>(null),[marking,mark]=useState(false);
  const [message,say]=useState(''),[pending,show]=useState<EdgeDrag|null>(null);
  const drag=useRef<EdgeDrag|null>(null);
  const enabled=!!onClipEdit&&activeEditor!==false&&!locked;
  const spans=clipSpans(segments);
  const selected=video&&!hasMarks?spans.find(s=>s.clip.id===chosen):undefined;
  const current=clipAt(segments,head),issue=splitIssue(segments,head);
  const trimProblem={left:trimIssue(segments,head,'left'),right:trimIssue(segments,head,'right')};
  function select(id:string|null){choose(id);say('');}
  const expected=useRef<Segment[]|null>(null);
  useLayoutEffect(()=>{
    if(expected.current!==segments){select(null);drag.current=null;show(null);}
    expected.current=null;
  },[segments]);
  function cancel(){const d=drag.current;drag.current=null;show(null);if(d)seek(d.initial);}
  useLayoutEffect(()=>{if(!enabled||!video){drag.current=null;show(null);select(null);mark(false);}},[enabled,video]);
  function apply(fn:()=>ClipEdit,note:string){
    if(!enabled||!onClipEdit||drag.current)return;
    try{
      const edit=fn();clear();mark(false);choose(edit.selected);expected.current=edit.segments;onClipEdit(edit);say(note);focus();
    }catch(error){say(error instanceof Error?error.message:'Проверь положение курсора.');}
  }
  function split(){apply(()=>splitClip(sources,segments,head),'Разрезано. Выбери ненужную часть и нажми Delete.');}
  function remove(){
    if(!selected){say('Сначала нажми на фрагмент видео.');return;}
    apply(()=>removeClip(sources,segments,selected.clip.id),removedNote(!!ownSound));
  }
  function shorten(edge:Edge){
    if(!current||trimProblem[edge]){say(trimProblem[edge]);return;}
    apply(()=>trimClip(sources,segments,current.clip.id,edge,head),edge==='left'?'Начало фрагмента обрезано.':'Конец фрагмента обрезан.');
  }
  function jump(offset:-1|1){
    if(!enabled)return;
    const dest=offset===1?spans.find(s=>s.start>head+1e-8):spans.slice().reverse().find(s=>s.start<head-1e-8);
    if(dest){clear();mark(false);select(dest.clip.id);seek(dest.start);focus();}
  }
  // Never steal text-editing shortcuts or process commands from a hidden workspace.
  useEffect(()=>{
    if(!enabled)return;
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.altKey||e.isComposing||e.repeat||document.querySelector('dialog[open]'))return;
      const el=e.target instanceof Element?e.target:null;
      if(el?.closest('textarea,select,input,[contenteditable],audio,video')&&!el.closest('.montage-transport'))return;
      if(drag.current){if(e.key==='Escape'){e.preventDefault();cancel();}return;}
      if(!video)return;
      if(e.ctrlKey||e.metaKey){if(e.code==='KeyB'&&!e.shiftKey){e.preventDefault();split();}return;}
      if(e.code==='KeyS'&&!e.shiftKey){e.preventDefault();split();return;}
      if(!el?.closest('#player-cut-dock,.preview-panel'))return;
      if(el.closest('input[type=range]')&&e.key.startsWith('Arrow'))return;
      if(e.key==='Escape'&&(chosen||marking)){e.preventDefault();select(null);mark(false);clear();}
      if(e.key==='Delete'||e.key==='Backspace'){
        if(selected&&!hasMarks){e.preventDefault();remove();}
      }else if(e.code==='KeyQ'||e.code==='KeyW'){e.preventDefault();shorten(e.code==='KeyQ'?'left':'right');}
      else if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();jump(e.key==='ArrowUp'?-1:1);}
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  });
  function start(e:PointerEvent<HTMLDivElement>,edge:Edge){
    if(!selected||!enabled||drag.current||e.button!==0||!e.isPrimary)return;
    e.stopPropagation();e.preventDefault();
    const rail=e.currentTarget.closest<HTMLElement>('.cut-track');if(!rail)return;
    const {left,right,start,end}=trimLimits(sources,segments,selected.clip.id);
    const min=edge==='left'?left:start+MIN_CLIP,max=edge==='left'?end-MIN_CLIP:right;
    const origin=edge==='left'?start:end;
    const d={pointer:e.pointerId,edge,origin,x:e.clientX,time:origin,min,max,initial:head,scale:(to-from)/rail.getBoundingClientRect().width,id:selected.clip.id};
    drag.current=d;show(d);e.currentTarget.setPointerCapture(e.pointerId);rail.focus({preventScroll:true});seek(Math.max(0,origin-(edge==='right'?1/fps:0)));
  }
  function move(e:PointerEvent<HTMLDivElement>){
    const d=drag.current;if(!d||e.pointerId!==d.pointer)return;
    e.stopPropagation();
    const delta=e.clientX-d.x;
    const t=Math.abs(delta)<2?d.origin:Math.round((d.origin+delta*d.scale)*fps)/fps;
    const time=Math.max(d.min,Math.min(d.max,t));
    if(time===d.time)return;
    drag.current={...d,time};show(drag.current);
    if(selected)seek(Math.min(selected.end-1/fps,Math.max(selected.start,time-(d.edge==='right'?1/fps:0))));
  }
  function finish(e:PointerEvent<HTMLDivElement>){
    if(!drag.current||drag.current.pointer!==e.pointerId)return;
    e.stopPropagation();move(e);
    const d=drag.current;drag.current=null;show(null);
    if(Math.abs(d.time-d.origin)<1e-8)return;
    apply(()=>trimClip(sources,segments,d.id,d.edge,d.time),'Край обрезан. Ctrl+Z отменит действие.');
  }
  function handle(edge:Edge,at:number){
    if((at<from||at>to)&&pending?.edge!==edge)return null;
    return <div aria-hidden="true" className={`clip-edge edge-${edge}`} style={{left:position(at)}}
      onPointerDown={e=>start(e,edge)} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}
      onLostPointerCapture={()=>{if(drag.current?.edge===edge)cancel();}}/>;
  }
  const left=pending?.edge==='left'?pending.time:selected?.start??0;
  const right=pending?.edge==='right'?pending.time:selected?.end??0;
  const selection=selected&&(pending||right>from&&left<to)&&<>
    <div className="clip-border" style={{left:position(left),right:`${100-parseFloat(position(right))}%`}}/>
    {handle('left',left)}{handle('right',right)}
  </>;
  const toolbar=onClipEdit&&video&&<div className="splice-tools" role="group" aria-label="Монтаж фрагментов">
    <button type="button" className="tool" disabled={!enabled||!!issue} title={issue||'Разделить по курсору (Ctrl+B или S)'} aria-keyshortcuts="Control+B Meta+B S" onClick={split}><Glyph name="square-split-horizontal"/><span>Разделить</span></button>
    <button type="button" className="tool" disabled={!enabled||!selected||segments.length<2} onClick={remove} aria-keyshortcuts="Delete Backspace" title="Удалить выбранный фрагмент (Delete)"><Glyph name="trash"/><span>Удалить</span></button>
    <button type="button" className="tool" disabled={!enabled||!!trimProblem.left} onClick={()=>shorten('left')} aria-label="Обрезать начало фрагмента до курсора" title="Обрезать слева до курсора (Q)" aria-keyshortcuts="Q"><Trim edge="left"/><span>Слева</span></button>
    <button type="button" className="tool" disabled={!enabled||!!trimProblem.right} onClick={()=>shorten('right')} aria-label="Обрезать конец фрагмента от курсора" title="Обрезать справа от курсора (W)" aria-keyshortcuts="W"><Trim edge="right"/><span>Справа</span></button>
  </div>;
  const range=onClipEdit&&video&&<button type="button" className="tool splice-range" disabled={!enabled} aria-label="Интервал" aria-pressed={marking} onClick={()=>{clear();select(null);mark(!marking);}} title="Выделить кусок видео мышью (Shift и протянуть)"><Glyph name="selection"/><span>Интервал</span></button>;
  const info=video&&!hasMarks?(pending?`Длина фрагмента: ${(right-left).toFixed(2)} с`:message|| (marking?'Протяни по видео, чтобы выделить интервал.':selected?`Фрагмент ${selected.index+1} из ${segments.length}, ${timecode(selected.clip.duration)}. Край можно тянуть.`:'')):'';
  return {select,selected,marking,toolbar,range,stop:()=>mark(false),selection,info,jump,dragging:!!pending};
}
