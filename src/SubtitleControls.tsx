import {memo,useEffect,useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from 'react';
import {loadSubtitleFont} from './subtitle-font';
import {forgetSubtitleReplacement,readSubtitleDictionary,rememberSubtitleReplacement} from './subtitle-dictionary';
import {
  canReplaceSubtitleWords,drawSubtitle,editSubtitleWord,samePose,isSubtitleToken,MAX_SUBTITLE_REPLACEMENTS,recognizedSubtitleText,
  removeSubtitleReplacement,replaceSubtitleWords,resetSubtitleWord,subtitleReplacementMatches,subtitleTokenKey,
  subtitlePoseAt,type CaptionStyle,type SubtitlePose,type SubtitleReplacement,type SubtitleWord,type VoiceSubtitles,
} from './subtitles';
import {Toggle} from './StudioControls';
import {Glyph} from './ui/Glyph';
import {timecode} from './ui/Monitor';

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
  return <form className="voice-word" onSubmit={e=>{e.preventDefault();if(canEdit&&!disabled)onChange(editSubtitleWord(track,index,text));}}>
    <label className="field"><span>Слово на {timecode(word.start)}</span><input disabled={disabled} value={value} maxLength={96} onChange={e=>setValue(e.target.value)} autoComplete="off"/></label>
    <div className="pair">
      <button type="submit" className="btn" disabled={disabled||!canEdit}>Только здесь</button>
      <button type="button" className="btn" disabled={disabled||!canReplace} title="Заменит все такие слова и запомнит замену для повторного распознавания" onClick={()=>onChange(replaceSubtitleWords(track,index,text))}>Везде{canReplace&&` (${subtitleReplacementMatches(track,index)})`}</button>
    </div>
    <Toggle name="Выделить цветом" on={!!word.accent} disabled={disabled} onChange={accent=>onChange({...track,words:track.words.map((w,i)=>{if(i!==index)return w;const {accent:_old,...plain}=w;return accent?{...plain,accent}:plain;})})}/>
    {word.manual&&<div><button type="button" className="text-button" disabled={disabled} onClick={()=>onChange(resetSubtitleWord(track,index))}>Вернуть «{recognized}»</button></div>}
  </form>;
}

function SubtitleEditor({track,disabled,onChange,saved,onRemember}:SubtitleEditProps&{
  saved:readonly SubtitleReplacement[];onRemember:(rule:SubtitleReplacement)=>void;
}){
  const [selected,setSelected]=useState(0);
  const index=Math.min(selected,track.words.length-1), word=track.words[index];
  if(!word)return null;
  return <>
    <div className="word-list" role="group" aria-label="Слова в озвучке">{track.words.map((w,i)=><button type="button" key={i} title={timecode(w.start)} aria-pressed={i===index} data-accent={w.accent} disabled={disabled} onClick={()=>setSelected(i)}>{w.text}</button>)}</div>
    <SubtitleWordEdit key={JSON.stringify([index,word])} track={track} index={index} disabled={disabled} onChange={onChange}/>
    {track.replacements?.length?<div className="voice-rules">
      <h3>Замены в этой озвучке</h3>
      <ul>{track.replacements.map(rule=>{
        const {from,to}=rule, stored=saved.find(r=>subtitleTokenKey(r.from)===subtitleTokenKey(from));
        const isSaved=stored?.to===to, full=!stored&&saved.length>=MAX_SUBTITLE_REPLACEMENTS;
        const note=isSaved?'Запомнено для новых озвучек':full?'Словарь заполнен':stored?'Обновить для новых озвучек':'Запомнить для новых озвучек';
        return <li key={from}><span>{from} → <strong>{to}</strong></span>
          <button type="button" className="icon-button" title={note} aria-label={note} aria-pressed={isSaved} disabled={disabled||isSaved||full} onClick={()=>onRemember(rule)}><Glyph name={isSaved?'bookmark-simple-fill':'bookmark-simple'} size={16}/></button>
          <button type="button" className="icon-button" title="Удалить замену" aria-label={`Удалить правило «${from} → ${to}» для этой озвучки`} disabled={disabled} onClick={()=>onChange(removeSubtitleReplacement(track,from))}><Glyph name="trash" size={16}/></button>
        </li>;
      })}</ul>
    </div>:null}
  </>;
}

export function SubtitleControls({track,disabled,progress,problem,onToggle,onRegenerate,onCancel,onChange,children}:{
  track?:VoiceSubtitles;disabled:boolean;progress:string;problem:string;
  onToggle:()=>void;onRegenerate:()=>void;onCancel:()=>void;onChange:(track:VoiceSubtitles)=>void;/** The look of the captions. */children?:ReactNode;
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
    <Toggle name="Субтитры" note={track?(track.model?'По словам твоей озвучки':'Слова от старой модели, лучше распознать заново'):'Распознаю речь здесь же. В первый раз скачаю модель, 225 МБ'} on={!!track} disabled={disabled} onChange={()=>{setEditing(false);onToggle();}}/>
    {progress&&<div className="voice-working"><p role="status">{progress}</p><progress aria-label="Распознавание"/><button type="button" className="btn" onClick={onCancel}>Остановить</button></div>}
    {!progress&&problem&&<p className="sound-error" role="alert">{problem}</p>}
    {track&&!progress&&<div className="pair"><button type="button" className="btn" disabled={disabled} aria-expanded={editing} onClick={()=>setEditing(!editing)}>{editing?'Готово':'Исправить слова'}</button><button type="button" className="btn" disabled={disabled} onClick={()=>{setEditing(false);onRegenerate();}}>Распознать заново</button></div>}
    {editing&&track&&<SubtitleEditor track={track} disabled={disabled} onChange={onChange} saved={saved} onRemember={rule=>updateDictionary(()=>rememberSubtitleReplacement(rule))}/>}
    {track&&children}
    {dictionaryProblem&&<p className="sound-error" role="alert">{dictionaryProblem}</p>}
    {!!saved.length&&<details className="voice-rules">
      <summary className="text-button">Словарь для новых озвучек: {saved.length}</summary>
      <ul>{saved.map(({from,to})=><li key={from}><span>{from} → <strong>{to}</strong></span>
        <button type="button" className="icon-button" title="Удалить замену" aria-label={`Удалить правило «${from} → ${to}» из словаря`} disabled={disabled} onClick={()=>updateDictionary(()=>forgetSubtitleReplacement(from))}><Glyph name="trash" size={16}/></button>
      </li>)}</ul>
    </details>}
  </section>;
}
