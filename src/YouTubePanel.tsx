import {useEffect,useMemo,useRef,useState,useSyncExternalStore,type DragEvent,type ReactNode} from 'react';
import {Icon} from './AutoIcon';
import {AddTune,TuneSelect,useLibrary} from './AutoSound';
import {readable,readKit} from './auto/kit';
import {shotsNote} from './auto/tunes';
import {elapsedLabel} from './editor-ui';
import {clock,sizeLabel} from './project';
import {JobBadge,ToolIcon} from './StudioControls';
import {loadVideo} from './video-archive';
import {LIMITS,type Line} from './youtube/contracts';
import {LENGTHS,readChoice,writeChoice,type Choice,type PastFilm} from './youtube/keep';
import {filmRunner as runner} from './youtube/live';
import {plural} from './youtube/numbers';
import {cleanOldFilms} from './youtube/render';
import type {Film,Offer,Stage} from './youtube/runner';
import './auto.css';
import './youtube.css';

export const useFilm=()=>useSyncExternalStore(runner.subscribe,runner.get);

/* The two kinds of montage. The choice lives outside React, because the editor and the feed open the short one directly. */
type Kind='reel'|'film';
const KIND='hitori-cut:montage-kind',told=new Set<()=>void>();
let kind:Kind=(()=>{try{return localStorage.getItem(KIND)==='film'?'film':'reel';}catch{return 'reel';}})();
export function showMontage(next:Kind){
  if(next===kind)return;
  kind=next;try{localStorage.setItem(KIND,next);}catch{/* Only not remembered. */}
  for(const tell of told)tell();
}
const watchKind=(tell:()=>void)=>{told.add(tell);return()=>{told.delete(tell);};};
const kinds:{id:Kind;name:string;note:string;frame:ReactNode}[]=[
  {id:'reel',name:'Для ТикТока',note:'Короткий ролик на твою озвучку',frame:<><rect x="9" y="3" width="14" height="26" rx="3"/><path d="m14 12 6 4-6 4z"/></>},
  {id:'film',name:'Для YouTube',note:'Видео на несколько минут с диктором',frame:<><rect x="2" y="7" width="28" height="18" rx="3"/><path d="m13 12 7 4-7 4z"/></>},
];
export default function MontageModes({blocked,children}:{/** The editor is saving a video or reading files. */blocked:boolean;children:ReactNode}){
  const shown=useSyncExternalStore(watchKind,()=>kind),{job}=useFilm();
  return <>
    <div className="montage-kinds" role="group" aria-label="Что собираем">{kinds.map(({id,name,note,frame})=><button type="button" key={id} aria-pressed={shown===id} onClick={()=>showMontage(id)}>
      <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">{frame}</svg><span><strong>{name}</strong><small>{note}</small></span>{id==='film'&&job&&shown!=='film'&&<JobBadge progress={job.progress}/>}
    </button>)}</div>
    {shown==='film'?<YouTubePanel blocked={blocked}/>:children}
  </>;
}

const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const stages:Record<Stage,string>={search:'Ищу ролики',download:'Скачиваю',scan:'Ищу бои',story:'Пишу текст',voice:'Озвучиваю',shots:'Ловлю выстрелы',render:'Собираю',check:'Проверяю'};
const order=Object.keys(stages) as Stage[];
const offers:Record<Offer,{text:string;icon:'again'|'cut'|'next'}>={retry:{text:'Попробовать ещё раз',icon:'again'},silent:{text:'Собрать без диктора',icon:'cut'},used:{text:'Добавить прошлые ролики',icon:'next'}};
const isVideo=(file:File)=>file.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name);

function YouTubePanel({blocked}:{blocked:boolean}){
  const {job,film,problem,notice,past}=useFilm();
  const [choice,setChoice]=useState(()=>readChoice(readKit().tunes[0]?.soundId)),[trouble,setTrouble]=useState(''),[over,setOver]=useState(false),[old,setOld]=useState<{record:PastFilm;url:string}|null>(null);
  const picker=useRef<HTMLInputElement>(null),busy=!!job||blocked;
  useEffect(()=>{void cleanOldFilms();},[]);
  useEffect(()=>()=>{if(old?.url)URL.revokeObjectURL(old.url);},[old]);
  useEffect(()=>{if(film)setOld(null);},[film?.id]);
  function change(patch:Partial<Choice>){const next={...choice,...patch};setChoice(next);writeChoice(next);}
  function start(work:()=>Promise<boolean>){if(busy)return;setTrouble('');setOld(null);void work();}
  function pick(files:FileList|null){
    // The browser empties this very list when the picker is cleared.
    const given=Array.from(files??[]),videos=given.filter(isVideo);
    if(picker.current)picker.current.value='';
    if(!given.length)return;
    if(!videos.length){setTrouble('Нужны видеофайлы: MP4, MOV или WebM.');return;}
    start(()=>runner.files(videos,choice));
  }
  function drop(event:DragEvent){setOver(false);if(!event.dataTransfer.types.includes('Files'))return;event.preventDefault();pick(event.dataTransfer.files);}
  async function open(record:PastFilm){
    let url='';runner.dismiss();
    try{if(record.video)url=URL.createObjectURL(await loadVideo(record.video));setTrouble('');}catch{setTrouble('Этого видео больше нет в «Моих видео». Тексты к нему остались.');}
    setOld({record,url});window.scrollTo({top:0,behavior:'instant'});
  }
  // The finished video still has the sound it was made with. What was chosen since then can be put into it.
  const other=!!film&&(film.ready.choice.music!==choice.music||!!film.ready.choice.recorded!==!!choice.recorded);
  function again(lines:Line[]){window.scrollTo({top:0,behavior:'instant'});start(()=>runner.again(lines,choice));}
  const shown=old??film,recent=[...past].reverse().filter(p=>p.id!==film?.id).slice(0,6);
  return <section className="auto film" aria-labelledby="film-title" data-over={over||undefined}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!busy)setOver(true);}}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}} onDrop={drop}>
    <header className="auto-head"><h1 id="film-title">Видео для YouTube</h1>{(over||!shown&&!job)&&<p>{over?'Отпусти записи, и я соберу из них видео.':'Горизонтальное видео на несколько минут: все бои, русский диктор, главы, счётчик киллов и лучший бой в конце. Всё собирается на твоём устройстве.'}</p>}</header>
    <input ref={picker} type="file" accept="video/*,.mkv" multiple hidden onChange={e=>pick(e.target.files)}/>
    <div className="film-desk">
      <div className="film-screen">
        {shown?.url&&!job?<video key={shown.url} src={shown.url} controls playsInline preload="auto" aria-label="Готовое видео"/>:
          <div className="auto-blank" data-busy={!!job||undefined}>{job?<strong>{job.progress!==null?`${Math.round(job.progress*100)}%`:'…'}</strong>:<><Icon name="play"/><span>{old?'Самого видео в браузере нет':'Здесь будет готовое видео'}</span></>}</div>}
      </div>
      <div className="auto-side">
        {job?<Working choice={film&&job.mode==='again'?{...film.ready.choice,recorded:choice.recorded}:choice}/>:old?<Past {...old} onBack={()=>setOld(null)}/>:film?<Finished film={film}/>:null}
        {(problem||trouble)&&!job&&<div className="auto-problem" role="alert"><p>{trouble||problem!.text}</p>
          {!trouble&&problem!.offers.map(o=><button type="button" className="auto-offer" key={o} disabled={busy} onClick={()=>start(o==='retry'?runner.retry:o==='silent'?runner.silent:()=>runner.feed(choice,true))}><Icon name={offers[o].icon}/>{offers[o].text}</button>)}
          <button type="button" className="text-button" onClick={()=>{setTrouble('');runner.dismiss();}}>Понятно</button></div>}
        {notice&&!job&&<p className="auto-note" role="status">{notice}</p>}
        {!job&&!shown&&<Order choice={choice} busy={busy} first onChange={change} onFeed={()=>start(()=>runner.feed(choice))} onFiles={()=>picker.current?.click()}/>}
        {blocked&&!job&&<p className="auto-note">Сейчас занят редактор. Кнопки включатся, когда он закончит.</p>}
      </div>
    </div>
    {!job&&old&&<Texts key={old.record.id} {...old.record}/>}
    {!job&&!old&&film&&<><Texts key={film.id} {...film}/>{film.ready.choice.narrator&&<Words key={`words-${film.id}`} film={film} busy={busy} sound={other} onAgain={again}/>}</>}
    {!job&&shown&&<section className="film-next" aria-labelledby="film-next-title"><h2 id="film-next-title">Собрать ещё одно</h2><Order choice={choice} busy={busy} onSound={other&&!old?()=>again(changedLines(film!)):undefined} onChange={change} onFeed={()=>start(()=>runner.feed(choice))} onFiles={()=>picker.current?.click()}/></section>}
    {recent.length>0&&<section className="auto-recent" aria-labelledby="film-recent-title"><h2 id="film-recent-title">Последние видео</h2><ul>{recent.map(p=><li key={p.id}><button type="button" disabled={!!job} onClick={()=>void open(p)}><Icon name="play"/><span><strong>{p.title}</strong><small>{new Date(p.at).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})} · {clock(p.seconds)}{p.video?'':' · только тексты'}</small></span></button></li>)}</ul></section>}
    <div className="film-small">
      <p>Голос за кадром синтетический. При загрузке YouTube спрашивает, сделано ли что-то с помощью ИИ: отметь это честно.</p>
      <p>Правила PUBG Mobile запрещают видео про читы. На основной канал такое лучше не выкладывать.</p>
    </div>
  </section>;
}

function Order({choice,busy,first,onSound,onChange,onFeed,onFiles}:{choice:Choice;busy:boolean;first?:boolean;/** The finished video once more with the sound chosen here. */onSound?:()=>void;onChange:(patch:Partial<Choice>)=>void;onFeed:()=>void;onFiles:()=>void}){
  const [kit,setKit]=useState(readKit),[added,setAdded]=useState(''),sounds=useLibrary(kit),chosen=sounds?.find(s=>s.id===choice.music);
  // A tune that was just added stands in the list a moment later.
  const gone=!!choice.music&&!!sounds&&!chosen&&choice.music!==added;
  useEffect(()=>{if(gone)onChange({music:null});},[gone]);
  return <div className="film-order">
    <fieldset disabled={busy}><legend className="sr-only">Каким будет видео</legend>
      <div className="film-lengths" role="radiogroup" aria-label="Длина видео"><span>Длина</span>{LENGTHS.map(n=><label key={n}><input type="radio" name="film-length" value={n} checked={choice.minutes===n} onChange={()=>onChange({minutes:n})}/><span>{n} {plural(n,'минута','минуты','минут')}</span></label>)}</div>
      <label className="auto-check"><input type="checkbox" checked={choice.narrator} onChange={e=>onChange({narrator:e.target.checked})}/>Диктор комментирует бои</label>
      <label className="auto-check"><input type="checkbox" checked={choice.sight??false} onChange={e=>onChange({sight:e.target.checked||undefined})}/><span>В моих записях видно подсветку врагов<small>Тогда скажу о ней в видео и в описании</small></span></label>
      <label className="film-select"><span>Звук игры</span><select value={choice.recorded?'recorded':''} aria-describedby={choice.recorded?'film-recorded':undefined} onChange={e=>onChange({recorded:e.target.value==='recorded'||undefined})}><option value="">Только выстрелы</option><option value="recorded">Как в записи</option></select></label>
      {choice.recorded&&<p className="auto-note" id="film-recorded">Вместе с игрой будет слышно всё, что есть в записи: чужую музыку и голоса тоже.</p>}
      <div className="film-select"><span aria-hidden="true">Музыка</span><TuneSelect kit={kit} sounds={sounds} value={choice.music} also={chosen&&{soundId:chosen.id,name:readable(chosen.name)}} onPick={tune=>onChange({music:tune?.soundId??null})}/><AddTune aside onAdded={(next,_note,tunes)=>{setKit(next);if(tunes?.[0]){setAdded(tunes[0].soundId);onChange({music:tunes[0].soundId});}}}/></div>
      {!choice.recorded&&!choice.music&&<p className="auto-note">Без мелодии между выстрелами и словами будет совсем тихо.</p>}
      {onSound&&<button type="button" className="film-sound" onClick={onSound}><Icon name="again"/>Пересобрать готовое видео с этим звуком</button>}
      <label className="film-select"><span>Качество</span><select value={choice.quality} onChange={e=>onChange({quality:e.target.value as Choice['quality']})}><option value="best">1080p, лучшее</option><option value="light">720p, для слабого компьютера</option></select></label>
    </fieldset>
    <div className="auto-actions" data-first={first||undefined}>
      <button type="button" className="auto-go" disabled={busy} onClick={onFeed}><Icon name="star"/><span><strong>Собрать из ленты</strong><small>Сам возьму лучшие новые ролики без чужих надписей</small></span></button>
      <button type="button" disabled={busy} onClick={onFiles}><Icon name="file"/><span><strong>Из своих записей</strong><small>До {LIMITS.recordings} файлов, можно целые матчи. Или перетащи их сюда</small></span></button>
    </div>
    <p className="auto-note">Дорогу и лут вырезаю: из матча на 4 минуты выходит минута-полторы видео. Для длинного возьми несколько записей.</p>
  </div>;
}

function Working({choice:{narrator,recorded}}:{choice:Choice}){
  const {job}=useFilm(),[now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[]);
  if(!job)return null;
  const steps=order.filter(s=>(s!=='voice'||narrator)&&(s!=='shots'||!recorded)&&(job.mode==='feed'||s!=='search'&&s!=='download')&&(job.mode!=='again'||s!=='scan'&&s!=='story')),at=steps.indexOf(job.stage);
  return <div className="auto-working" aria-label="Собираю видео">
    <ol>{steps.map((s,i)=><li key={s} data-state={i<at?'done':i===at?'now':undefined}>{i<at&&<ToolIcon name="check" size={14}/>}{s==='story'&&!narrator?'Складываю план':stages[s]}</li>)}</ol>
    <p className="sr-only" role="status">{stages[job.stage]}</p>
    <p>{job.note}</p>
    <progress max={1} value={job.progress??undefined} aria-label="Выполнение"/>
    <div><span>Прошло {elapsedLabel(now-job.startedAt)}</span>{!job.saving&&<button type="button" onClick={runner.cancel}><Icon name="stop"/>Остановить</button>}</div>
    <small>Длинное видео собирается несколько минут. Можно перейти на другие вкладки сайта, работа продолжится. Страницу не закрывай.</small>
  </div>;
}

function Finished({film}:{film:Film}){
  const {facts}=film.outline,trimmed=Object.keys(film.project.trims??{}).length>0;
  return <div className="auto-finished">
    <p className="auto-ready"><ToolIcon name="check"/>Готово<span>за {elapsedLabel(film.took*1000)}</span></p>
    <h2>{film.title}</h2>
    <ul className="auto-facts">
      <li>{clock(film.seconds)}</li><li>{facts.eliminations} {plural(facts.eliminations,'килл','килла','киллов')}</li><li>{facts.recordings} {plural(facts.recordings,'запись','записи','записей')}</li>
      <li>{film.width}×{film.height}, {film.fps} к/с</li><li>{sizeLabel(film.file.size)}</li>{trimmed&&<li>Чужое название сверху срезано</li>}
    </ul>
    <div className="auto-buttons"><a className="auto-download" href={film.url} download={film.name}><Icon name="down"/>Скачать</a></div>
    {film.saved?<p className="auto-saved"><ToolIcon name="check" size={15}/>Копия лежит в «Моих видео»</p>:<p className="auto-draft" role="alert">В «Мои видео» не положил: {film.saveProblem}. Скачай сейчас: когда закроешь страницу или соберёшь следующее видео, этот файл пропадёт.</p>}
    {film.shots&&film.shots.count>0&&<p className="auto-note">{shotsNote({shots:film.shots.count,by:film.shots.by,volumes:{shots:1,music:0}})}</p>}
    {film.notes.length>0&&<ul className="film-notes">{film.notes.map(n=><li key={n}>{n}</li>)}</ul>}
  </div>;
}
function Past({record,url,onBack}:{record:PastFilm;url:string;onBack:()=>void}){
  return <div className="auto-finished"><p className="auto-ready">Прошлое видео</p><h2>{record.title}</h2>
    <div className="auto-buttons">{url&&<a className="auto-download" href={url} download={record.name}><Icon name="down"/>Скачать</a>}<button type="button" onClick={onBack}>Закрыть</button></div>
  </div>;
}

/** One text to paste on YouTube. */
function Copied({name,text}:{name:string;text:string}){
  const [state,setState]=useState<'copied'|'failed'|''>('');
  return <section className="auto-post" aria-label={name}><h3>{name}</h3><p tabIndex={0}>{text}</p>
    <button type="button" onClick={()=>void navigator.clipboard.writeText(text).then(()=>setState('copied'),()=>setState('failed'))}>{state==='copied'?<ToolIcon name="check" size={18}/>:<Icon name="copy"/>}<span aria-live="polite">{state==='copied'?'Скопировано':'Скопировать'}</span><span className="sr-only">: {name.toLowerCase()}</span></button>
    {state==='failed'&&<small role="alert">Браузер не дал скопировать. Выдели текст и нажми Ctrl+C.</small>}
  </section>;
}
function Texts({title,description,chapters,subtitles,name}:Pick<PastFilm,'title'|'description'|'chapters'|'subtitles'|'name'>){
  const link=useMemo(()=>subtitles?URL.createObjectURL(new Blob(['\ufeff'+subtitles],{type:'application/x-subrip'})):'',[subtitles]);
  useEffect(()=>()=>{if(link)URL.revokeObjectURL(link);},[link]);
  return <section className="film-texts" aria-labelledby="film-texts-title"><h2 id="film-texts-title">Что вставить на YouTube</h2>
    <div><Copied name="Название" text={title}/>{chapters&&<Copied name="Главы" text={chapters}/>}
      {link&&<section className="auto-post" aria-label="Субтитры"><h3>Субтитры</h3><p>Слова диктора со временем. Загрузи файл в YouTube Studio, в самом видео их нет.</p><a className="auto-download" href={link} download={name.replace(/\.mp4$/i,'')+'.srt'}><Icon name="down"/>Субтитры (.srt)</a></section>}</div>
    <Copied name="Описание" text={description}/>
  </section>;
}

/** Typed words wait here: a stopped job or another tab must not lose them. */
let draft:{film:string;words:Record<string,string>}={film:'',words:{}};
const typedIn=(words:Record<string,string>,l:Line)=>words[l.id]?.replace(/\s+/g,' ').trim();
const changedIn=(words:Record<string,string>,l:Line)=>{const text=typedIn(words,l);return text!==undefined&&text!==l.shown;};
function changedLines({id,outline}:Film,words=draft.film===id?draft.words:{}){
  return outline.lines.map((l):Line=>{if(!changedIn(words,l))return l;const text=typedIn(words,l)!;return{...l,spoken:text,shown:text.replaceAll('+','')};});
}
/** All phrases in order. A changed one is read exactly as it is written. */
function Words({film,busy,sound,onAgain}:{film:Film;busy:boolean;/** Another sound is chosen by now. */sound:boolean;onAgain:(lines:Line[])=>void}){
  const {lines}=film.outline,[words,setWords]=useState(()=>draft.film===film.id?draft.words:{}),at=new Map(film.project.narration.map(l=>[l.id,l.at])),unspoken=new Set(film.unspoken);
  const changed=(l:Line)=>changedIn(words,l),edited=lines.filter(changed).length;
  // Unfinished changes from before are shown at once. After that the person opens and closes it.
  const box=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{if(edited&&box.current)box.current.open=true;},[]);
  return <details className="film-words" ref={box}><summary><Icon name="voice"/>Текст диктора<small>{lines.length} {plural(lines.length,'фраза','фразы','фраз')}</small></summary>
    <p className="auto-note">Поправь любую фразу или сотри её, тогда диктор её не скажет. Если слово звучит неправильно, поставь плюс перед ударной гласной: з+амок.</p>
    <ol>{lines.map((l,i)=><li key={l.id} data-changed={changed(l)||undefined}><label><span>{at.has(l.id)?clock(at.get(l.id)!):'—'}<span className="sr-only">, фраза {i+1}</span></span>
      <textarea rows={2} maxLength={LIMITS.phrase} disabled={busy} value={words[l.id]??l.shown} onChange={e=>{draft={film:film.id,words:{...words,[l.id]:e.target.value}};setWords(draft.words);}}/></label>{!!l.shown&&unspoken.has(l.id)&&<small>Не поместилась и в видео не звучит.</small>}</li>)}</ol>
    <div className="film-words-go"><button type="button" className="auto-go" disabled={busy||!edited} onClick={()=>onAgain(changedLines(film,words))}><Icon name="again"/>Озвучить заново и пересобрать</button><span className="auto-note">{edited?`${plural(edited,'Изменена','Изменены','Изменено')} ${edited} ${plural(edited,'фраза','фразы','фраз')}. Картинка тех же боёв, голос новый${sound?', а звук из настроек ниже':''}.`:'Кнопка включится, когда изменишь хотя бы одну фразу.'}</span></div>
  </details>;
}
