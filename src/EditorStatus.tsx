import {useEffect,useRef,useState} from 'react';
import type {TaskProgress} from './contracts';
import {clock} from './project';
import {MonitorDemo} from './MonitorDemo';
import {FilmLandscape} from './FilmLandscape';
import {elapsedLabel,progressLabel} from './editor-ui';
import {ToolIcon} from './StudioControls';

export function NewMontage({busy,onAdd,onOpen,onImport,onArchive}:{busy:boolean;onAdd:()=>void;onOpen:()=>void;onImport:()=>void;onArchive:()=>void}){
  const [over,setOver]=useState(false);
  return <section className={'new-montage'+(over?' drag-target':'')} aria-labelledby="new-title"
    onDragOver={e=>{if(!busy&&e.dataTransfer.types.includes('Files'))setOver(true);}}
    onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}}
    onDrop={()=>setOver(false)}>
    <FilmLandscape/>
    <h1 id="new-title">Новый монтаж</h1>
    <p>{over?'Отпусти файлы, чтобы открыть их в редакторе.':'Перетащи видео сюда или выбери на устройстве.'}</p>
    <div className="start-actions">
      <button type="button" disabled={busy} onClick={onAdd}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v14M3 10h14"/></svg>Добавить видео
      </button>
      <button type="button" disabled={busy} onClick={onOpen}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 15V4h6l2 2h7v2M2 16l2-7h14l-2 7Z"/></svg>Открыть проект
      </button>
    </div>
    <small className="start-limits">До 10 видео · 5 минут суммарно · до 1,5 ГБ на файл</small>
    <div className="start-links">
      <button type="button" disabled={busy} onClick={onImport}><ToolIcon name="import"/>Из Kuaishou</button>
      <button type="button" disabled={busy} onClick={onArchive}><ToolIcon name="videos"/>Из моих видео</button>
    </div>
    <MonitorDemo busy={busy}/>
  </section>;
}

export function TaskProgressPanel({kind,progress,onCancel}:{kind:'upload'|'analyze'|'export';progress:TaskProgress;onCancel:()=>void}){
  const started=useRef(performance.now());const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{started.current=performance.now();setElapsed(0);const timer=setInterval(()=>setElapsed(performance.now()-started.current),1000);return()=>clearInterval(timer);},[kind]);
  const percentage=Math.round(Math.max(0,Math.min(1,progress.progress))*100);
  return <section className="task-panel" aria-label="Текущая обработка"><div className="task-panel-head"><div><strong>{kind==='export'?'Готовим твоё видео':kind==='analyze'?'Проверяем видео':'Подключаем файл'}</strong><span role="status">{progressLabel(progress.message)}</span></div><b>{percentage}%</b></div><progress value={progress.progress} max="1" aria-label="Выполнение операции"/><div className="task-panel-foot"><span>Прошло {elapsedLabel(elapsed)} · держи вкладку открытой</span><button className="quiet" onClick={onCancel}>Остановить</button></div><p>Исходный файл не меняется. Скорость зависит от длины видео и компьютера.</p></section>;
}

export function OpeningReview({busy,reviewing,canTrim,position,onPreview,onTrim}:{
  busy:boolean;reviewing:boolean;canTrim:boolean;position:number;onPreview:()=>void;onTrim:()=>void;
}){
  return <details className="opening-review">
    <summary>Проверить первые 3 секунды</summary>
    <p>Сразу понятно, на что смотреть? Если нет, поставь курсор на первый интересный момент и вырежи всё до него.</p>
    <div className="opening-actions">
      <button type="button" disabled={busy} onClick={onPreview}>{reviewing?'Остановить просмотр начала':'Посмотреть первые 3 секунды'}</button>
      <button type="button" disabled={busy||!canTrim} onClick={onTrim}>Вырезать видео до курсора{canTrim&&<small> {clock(position,true)}</small>}</button>
    </div>
    <p>Музыка и озвучка при вырезании остаются на месте.</p>
  </details>;
}

export function ExportDock({count,busy,valid,tiktokValid,hasResult,onExport,onTikTok}:{
  count:number;busy:boolean;valid:boolean;tiktokValid:boolean;hasResult:boolean;onExport:()=>void;onTikTok:()=>void;
}){
  if(!count)return null;
  return <aside className="editor-export-dock" aria-label="Сохранить видео">
    <div><strong>{hasResult?'Сохранить ещё одну версию':valid||tiktokValid?'Готово к экспорту':'Экспорт видео'}</strong><small>{valid||tiktokValid?'Для TikTok: 9:16, звук до конца видео. Склейки и логотип — по проекту.':'Проверь замечания перед сохранением.'}</small></div>
    <div className="editor-export-actions">
      <button type="button" className="export-button" disabled={busy||!tiktokValid} onClick={onTikTok}>{busy?'Обработка…':'Сохранить для TikTok'}</button>
      <button type="button" className="text-button" disabled={busy||!valid} onClick={onExport}>Обычный MP4</button>
    </div>
  </aside>;
}
