import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {EditSettings,TaskProgress} from './contracts';
import {clock,sizeLabel} from './project';
import {elapsedLabel,exportErrorHint,progressLabel} from './editor-ui';
import type {PresetId} from './montage-tools';
import {FormatPicker} from './StudioControls';
import {Glyph} from './ui/Glyph';
import {Timeline} from './ui/Timeline';
import './ui/desk.css';

/** Nothing is open yet. The tracks below already show where the files will lie. */
export function EditorStart({busy,over,settings,onPick,onAdd,onOpen,onImport,onArchive,draft,children}:{
  busy:boolean;over:boolean;settings:EditSettings;onPick:(id:PresetId)=>void;onAdd:()=>void;onOpen:()=>void;onImport:()=>void;onArchive:()=>void;
  /** An unfinished montage of the last visit. */draft?:ReactNode;/** Messages over the stage. */children?:ReactNode;
}){
  return <section className="desk edit-start" data-plain aria-labelledby="new-title" data-over={over||undefined}>
    <div className="stage">
      <div className="start">
        <h1 id="new-title">Редактор</h1>
        <p>Режь и озвучивай сам. Исходники остаются целыми.</p>
        <div className="start-keys">
          <button type="button" className="btn solid tall" disabled={busy} onClick={onAdd}><Glyph name="file-video"/>Открыть видео</button>
          <button type="button" className="btn" disabled={busy} onClick={onOpen}><Glyph name="folder-open"/>Открыть проект</button>
          <button type="button" className="btn" disabled={busy} title="Скачать ролик из Kuaishou и открыть здесь" onClick={onImport}><Glyph name="cards"/>Из ленты</button>
          <button type="button" className="btn" disabled={busy} title="Взять готовое видео из этого браузера" onClick={onArchive}><Glyph name="film-strip"/>Из моих видео</button>
        </div>
        <small title="Файл до 1,5 ГБ: MP4, MOV, WebM или MKV">Можно перетащить сюда, до 10 записей на 5 минут</small>
        <div className="start-format"><span>Формат</span><FormatPicker settings={settings} disabled={busy} onPick={onPick}/></div>
        {draft}
        <div id="recent-projects"/>
      </div>
      {children}
    </div>
    <Timeline label="Дорожки будущего видео" seconds={30} rows={[{name:'Видео',glyph:'film-strip',kind:'video',empty:'Сюда лягут твои записи'},{name:'Звук',glyph:'waveform',kind:'voice',empty:'Озвучка или музыка'}]}/>
  </section>;
}

const tasks={upload:'Открываю файл',analyze:'Проверяю видео',export:'Собираю MP4'};
/** An export takes the whole stage: nothing can be changed until it ends. Opening a file is only a line. */
export function TaskProgressPanel({kind,progress,onCancel}:{kind:keyof typeof tasks;progress:TaskProgress;onCancel:()=>void}){
  const started=useRef(performance.now());const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{started.current=performance.now();setElapsed(0);const timer=setInterval(()=>setElapsed(performance.now()-started.current),1000);return()=>clearInterval(timer);},[kind]);
  const share=Math.max(0,Math.min(1,progress.progress)),bar=<progress value={progress.progress} max="1" aria-label="Выполнение операции"/>,said=<span role="status">{progressLabel(progress.message)}</span>,stop=<button type="button" className="btn" disabled={kind==='export'&&share===1/* the file is finished, only its copy is not */} onClick={onCancel}>Остановить</button>;
  if(kind!=='export')return <section className="task-panel stage-note" aria-label="Текущая обработка"><div><strong>{tasks[kind]}</strong>{said}</div>{bar}<div>{stop}</div></section>;
  return <section className="task-panel" data-whole aria-label="Текущая обработка"><div className="auto-working">
    <strong>{Math.round(share*100)}%</strong><h2>{tasks.export}</h2><p>{said}</p>{bar}
    <footer><span>Прошло {elapsedLabel(elapsed)}, держи вкладку открытой</span>{stop}</footer>
  </div></section>;
}

export type Finished={url:string;name:string;size:number;duration:number;width:number;height:number;fps:number;hasLogo:boolean;archiveIssue?:string};
/** The saved file stands on the stage until the montage is touched again. */
export function FinishedVideo({result,busy,hidden,onVideos,onBack}:{result:Finished;busy:boolean;hidden:boolean;onVideos:()=>void;onBack:()=>void}){
  return <section id="montage-output" className="output-panel" aria-label="Готовый ролик" hidden={hidden}>
    <video className="output-video" src={result.url} controls playsInline preload="metadata"/>
    <div>
      <p className="good-line" role="status"><Glyph name="check-circle-fill"/>MP4 готов</p>
      <h2>{clock(result.duration,true)}, {sizeLabel(result.size)}</h2>
      <ul className="facts"><li><span>Кадр</span><span>{result.width}×{result.height}</span></li><li><span>Плавность</span><span>{result.fps} кадров в секунду</span></li><li><span>Логотип</span><span>{result.hasLogo?'hsoftt':'Нет'}</span></li></ul>
      {result.archiveIssue?<p className="warn-line" role="alert">Файл скачан, но в «Мои видео» не попал: {result.archiveIssue}</p>:<p className="output-kept">Файл в загрузках, копия в «Моих видео».</p>}
      <div className="output-keys"><a className="btn download-ready" href={result.url} download={result.name}><Glyph name="download-simple"/>Скачать ещё раз</a><button type="button" className="btn" disabled={busy} onClick={onVideos}><Glyph name="film-strip"/>Мои видео</button></div>
      <button type="button" className="text-button" onClick={onBack}>Вернуться к монтажу</button>
    </div>
  </section>;
}

/** What the site has to say, over the stage and never over the tracks. A notice goes away by itself, an error does not. */
export function EditorNotes({error,notice,onError,onNotice,children}:{error:string;notice:string;onError:()=>void;onNotice:()=>void;children?:ReactNode}){
  const [held,hold]=useState(false),hint=exportErrorHint(error),plain=error.replace('This media cannot be decoded by this browser','браузер не смог открыть этот файл. Попробуй MP4 с H.264'),away=useRef(onNotice);away.current=onNotice;
  useEffect(()=>{if(!notice||held)return;const timer=setTimeout(()=>away.current(),4000+notice.length*60);return()=>clearTimeout(timer);},[notice,held]);
  return <div className="edit-notes">
    {children}
    {error&&<div className="alert error" role="alert"><Glyph name="warning-circle-fill"/><div><span>{hint||plain}</span>{hint&&<details className="export-error-details"><summary className="text-button">Технические подробности</summary><pre>{error}</pre></details>}</div><button type="button" className="icon-button" onClick={onError} aria-label="Закрыть сообщение об ошибке"><Glyph name="x" size={16}/></button></div>}
    {notice&&<div className="alert notice" role="status" onPointerEnter={()=>hold(true)} onPointerLeave={()=>hold(false)} onFocus={()=>hold(true)} onBlur={()=>hold(false)}><span>{notice}</span><button type="button" className="icon-button" onClick={onNotice} aria-label="Закрыть уведомление"><Glyph name="x" size={16}/></button></div>}
  </div>;
}

export function OpeningReview({busy,reviewing,canTrim,position,onPreview,onTrim}:{
  busy:boolean;reviewing:boolean;canTrim:boolean;position:number;onPreview:()=>void;onTrim:()=>void;
}){
  return <section className="opening-review">
    <h3>Первые 3 секунды</h3>
    <p>Если сразу непонятно, на что смотреть, поставь курсор на первый интересный момент и вырежи всё до него. Звук останется на месте.</p>
    <div className="pair">
      <button type="button" className="btn" disabled={busy} aria-label={reviewing?'Остановить просмотр начала':'Посмотреть первые 3 секунды'} onClick={onPreview}><Glyph name={reviewing?'pause-fill':'play-fill'} size={16}/>{reviewing?'Стоп':'Посмотреть'}</button>
      <button type="button" className="btn" disabled={busy||!canTrim} aria-label="Вырезать видео до курсора" title={canTrim?`Вырезать всё до ${clock(position,true)}`:'Поставь курсор дальше начала'} onClick={onTrim}><Glyph name="scissors" size={16}/>До курсора</button>
    </div>
  </section>;
}
