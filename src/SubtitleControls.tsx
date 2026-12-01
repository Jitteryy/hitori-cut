import {memo,useLayoutEffect,useRef,useState} from 'react';
import {drawSubtitle,type VoiceSubtitles} from './subtitles';
import {clock} from './project';
import './subtitles.css';

export const SubtitlePreview=memo(function SubtitlePreview({text,width,height}:{text:string;width:number;height:number}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const ctx=canvas.current?.getContext('2d');if(!ctx)return;
    ctx.clearRect(0,0,width,height);drawSubtitle(ctx,width,height,text);
  },[text,width,height]);
  return <canvas ref={canvas} width={width} height={height} className="voice-subtitle-preview" aria-hidden="true"/>;
});

export function SubtitleControls({track,disabled,progress,problem,onToggle,onRegenerate,onCancel,onCorrect}:{
  track?:VoiceSubtitles;disabled:boolean;progress:string;problem:string;
  onToggle:()=>void;onRegenerate:()=>void;onCancel:()=>void;onCorrect:(index:number,text:string)=>void;
}){
  const [editing,setEditing]=useState(false),[index,setIndex]=useState(0),[value,setValue]=useState('');
  const words=track?.words;
  const select=(i:number)=>{setIndex(i);setValue(words?.[i]?.text??'');};
  const valid=value.trim()!==''&&!/[\s\x00-\x1f]/u.test(value.trim())&&value.trim()!==words?.[index]?.text;
  return <section className="voice-subtitle-tool" aria-label="Субтитры озвучки">
    <div className="voice-subtitle-bar"><button type="button" className="voice-subtitle-switch" aria-pressed={!!track} disabled={disabled} onClick={()=>{setEditing(false);onToggle();}}><span aria-hidden="true">CC</span>Субтитры{track&&<b aria-hidden="true">✓</b>}</button>
    {track&&<button type="button" className="text-button" disabled={disabled} onClick={()=>{setEditing(false);onRegenerate();}}>Распознать заново</button>}
    {track&&<button type="button" className="text-button" disabled={disabled} aria-expanded={editing} onClick={()=>{select(0);setEditing(!editing);}}>Исправить слова</button>}</div>
    {progress?<div role="status">{progress} <button type="button" className="text-button" onClick={onCancel}>Отменить</button></div>:problem?<p role="alert">{problem}</p>:<p>{track?(track.model?'Включены в просмотр и MP4.':'Это слова от старой модели. Нажми «Распознать заново», чтобы заменить их.'):'При первом распознавании загрузится модель русской речи (225 МБ). Озвучка останется на устройстве.'}</p>}
    {editing&&words&&<form onSubmit={e=>{e.preventDefault();if(valid&&!disabled)onCorrect(index,value.trim());}}>
      <label>Слово в озвучке<select disabled={disabled} value={index} onChange={e=>select(Number(e.target.value))}>{words.map((w,i)=><option key={i} value={i}>{clock(w.start,true)} · {w.text}</option>)}</select></label>
      <label>Исправление<input disabled={disabled} value={value} maxLength={96} onChange={e=>setValue(e.target.value)}/></label>
      <button type="submit" disabled={disabled||!valid}>Сохранить слово</button>
    </form>}
  </section>;
}
