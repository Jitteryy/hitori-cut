import {memo,useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {loadSubtitleFont} from './subtitle-font';
import {forgetSubtitleReplacement,readSubtitleDictionary,rememberSubtitleReplacement} from './subtitle-dictionary';
import {
  canReplaceSubtitleWords,drawSubtitle,editSubtitleWord,samePose,isSubtitleToken,MAX_SUBTITLE_REPLACEMENTS,recognizedSubtitleText,
  removeSubtitleReplacement,replaceSubtitleWords,resetSubtitleWord,subtitleReplacementMatches,subtitleTokenKey,
  subtitlePoseAt,type CaptionStyle,type SubtitlePose,type SubtitleReplacement,type SubtitleWord,type VoiceSubtitles,
} from './subtitles';
import {clock} from './project';
import './subtitles.css';

export const SubtitlePreview=memo(function SubtitlePreview({words,width,height,position,playing,time,look}:{
  words:readonly SubtitleWord[];width:number;height:number;position:RefObject<number>;playing:boolean;time:number;look?:CaptionStyle;
}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [fontReady,setFontReady]=useState(false);
  useEffect(()=>{let live=true;void loadSubtitleFont().catch(()=>{}).then(()=>{if(live)setFontReady(true);});return()=>{live=false;};},[]);
  const pausedTime=playing?undefined:time;
  useLayoutEffect(()=>{
    const ctx=canvas.current?.getContext('2d');if(!ctx||!fontReady)return;
    const preference=matchMedia('(prefers-reduced-motion: reduce)');
    let frame=0,previous:SubtitlePose|undefined;
    const paint=()=>{
      const pose=subtitlePoseAt(words,pausedTime??position.current,look);
      const value=preference.matches?{...pose,phase:0}:pose;
      if(!samePose(previous,value)){
        ctx.clearRect(0,0,width,height);drawSubtitle(ctx,width,height,value,1,look);previous=value;
      }
      if(playing)frame=requestAnimationFrame(paint);
    };
    paint();return()=>cancelAnimationFrame(frame);
  },[words,width,height,position,pausedTime,playing,fontReady,look?.y,look?.pairs]);
  return <canvas ref={canvas} width={width} height={height} className="voice-subtitle-preview" aria-hidden="true"/>;
});

type SubtitleEditProps={track:VoiceSubtitles;disabled:boolean;onChange:(track:VoiceSubtitles)=>void};

function SubtitleWordEdit({track,index,disabled,onChange}:SubtitleEditProps&{index:number}){
  const word=track.words[index];
  const [value,setValue]=useState(word.text);
  const text=value.trim(), recognized=recognizedSubtitleText(word);
  const canEdit=isSubtitleToken(text)&&text!==word.text;
  const canReplace=canReplaceSubtitleWords(track,index,text);
  return <form onSubmit={e=>{e.preventDefault();if(canEdit&&!disabled)onChange(editSubtitleWord(track,index,text));}}>
    <label>Исправление<input disabled={disabled} value={value} maxLength={96} onChange={e=>setValue(e.target.value)} autoComplete="off"/></label>
    {word.recognizedText!==undefined&&<p className="voice-subtitle-original">Модель распознала: <strong>{recognized}</strong></p>}
    <div className="voice-subtitle-edit-actions">
      <button type="submit" disabled={disabled||!canEdit}>Только здесь</button>
      <button type="button" disabled={disabled||!canReplace} onClick={()=>onChange(replaceSubtitleWords(track,index,text))}>Во всей озвучке{canReplace&&` (${subtitleReplacementMatches(track,index)})`}</button>
    </div>
    <label className="voice-subtitle-accent"><input type="checkbox" checked={!!word.accent} disabled={disabled} onChange={e=>{const accent=e.target.checked;onChange({...track,words:track.words.map((w,i)=>{if(i!==index)return w;const {accent:_old,...plain}=w;return accent?{...plain,accent}:plain;})});}}/>Выделить цветом</label>
    {word.manual&&<button type="button" className="text-button voice-subtitle-reset" disabled={disabled} onClick={()=>onChange(resetSubtitleWord(track,index))}>Сбросить правку слова</button>}
  </form>;
}

function SubtitleEditor({track,disabled,onChange,saved,onRemember}:SubtitleEditProps&{
  saved:readonly SubtitleReplacement[];onRemember:(rule:SubtitleReplacement)=>void;
}){
  const [selected,setSelected]=useState(0);
  const index=Math.min(selected,track.words.length-1), word=track.words[index];
  if(!word)return null;
  return <div className="voice-subtitle-editor">
    <label>Слово в озвучке<select disabled={disabled} value={index} onChange={e=>setSelected(Number(e.target.value))}>{track.words.map((w,i)=><option key={i} value={i}>{clock(w.start,true)} · {w.text}</option>)}</select></label>
    <SubtitleWordEdit key={JSON.stringify([index,word])} track={track} index={index} disabled={disabled} onChange={onChange}/>
    <p>«Во всей озвучке» заменяет точные совпадения и запоминает правило для повторного распознавания этой записи. Отдельные правки не меняются.</p>
    {track.replacements?.length?<details className="voice-subtitle-rules" open>
      <summary>Правила для этой озвучки ({track.replacements.length})</summary>
      <ul>{track.replacements.map(rule=>{
        const {from,to}=rule, stored=saved.find(r=>subtitleTokenKey(r.from)===subtitleTokenKey(from));
        const isSaved=stored?.to===to, full=!stored&&saved.length>=MAX_SUBTITLE_REPLACEMENTS;
        return <li key={from}>
          <span>{from} → <strong>{to}</strong></span>
          <div className="voice-subtitle-rule-actions">
            <button type="button" className="text-button" disabled={disabled||isSaved||full} onClick={()=>onRemember(rule)}>{isSaved?'Запомнено для новых озвучек':full?'Словарь заполнен':stored?'Обновить для новых озвучек':'Запомнить для новых озвучек'}</button>
            <button type="button" className="text-button" aria-label={`Удалить правило «${from} → ${to}» для этой озвучки`} disabled={disabled} onClick={()=>onChange(removeSubtitleReplacement(track,from))}>Удалить</button>
          </div>
        </li>;
      })}</ul>
      <p>Запоминай для новых озвучек только те замены, которые подходят и другим записям.</p>
    </details>:null}
  </div>;
}

export function SubtitleControls({track,disabled,progress,problem,onToggle,onRegenerate,onCancel,onChange}:{
  track?:VoiceSubtitles;disabled:boolean;progress:string;problem:string;
  onToggle:()=>void;onRegenerate:()=>void;onCancel:()=>void;onChange:(track:VoiceSubtitles)=>void;
}){
  const [editing,setEditing]=useState(false);
  const [saved,setSaved]=useState(()=>readSubtitleDictionary()),[dictionaryProblem,setDictionaryProblem]=useState('');
  useEffect(()=>{
    const refresh=()=>setSaved(readSubtitleDictionary());
    window.addEventListener('storage',refresh);
    return ()=>window.removeEventListener('storage',refresh);
  },[]);
  const updateDictionary=(update:()=>readonly SubtitleReplacement[])=>{
    try{setSaved(update());setDictionaryProblem('');}
    catch{setDictionaryProblem('Не удалось изменить словарь. Проверь, разрешено ли хранение данных в браузере.');}
  };
  return <section className="voice-subtitle-tool" aria-label="Субтитры озвучки">
    <div className="voice-subtitle-bar"><button type="button" className="voice-subtitle-switch" aria-pressed={!!track} disabled={disabled} onClick={()=>{setEditing(false);onToggle();}}><span aria-hidden="true">CC</span>Субтитры{track&&<b aria-hidden="true">✓</b>}</button>
    {track&&<button type="button" className="text-button" disabled={disabled} onClick={()=>{setEditing(false);onRegenerate();}}>Распознать заново</button>}
    {track&&<button type="button" className="text-button" disabled={disabled} aria-expanded={editing} onClick={()=>setEditing(!editing)}>Исправить слова</button>}</div>
    {progress?<div role="status">{progress} <button type="button" className="text-button" onClick={onCancel}>Отменить</button></div>:problem?<p role="alert">{problem}</p>:<p>{track?(track.model?'Включены в просмотр и MP4.':'Это слова от старой модели. Нажми «Распознать заново», чтобы заменить их.'):'При первом распознавании загрузится модель русской речи (225 МБ). Озвучка останется на устройстве.'}</p>}
    {editing&&track&&<SubtitleEditor track={track} disabled={disabled} onChange={onChange} saved={saved} onRemember={rule=>updateDictionary(()=>rememberSubtitleReplacement(rule))}/>}
    {dictionaryProblem&&<p role="alert">{dictionaryProblem}</p>}
    {!!saved.length&&<details className="voice-subtitle-rules voice-subtitle-dictionary">
      <summary>Словарь для новых озвучек ({saved.length})</summary>
      <p>Словарь хранится в этом браузере. Новые озвучки используют его автоматически; удаление правила не меняет уже готовые субтитры.</p>
      <ul>{saved.map(({from,to})=><li key={from}>
        <span>{from} → <strong>{to}</strong></span>
        <button type="button" className="text-button" aria-label={`Удалить правило «${from} → ${to}» из словаря`} disabled={disabled} onClick={()=>updateDictionary(()=>forgetSubtitleReplacement(from))}>Удалить</button>
      </li>)}</ul>
    </details>}
  </section>;
}
