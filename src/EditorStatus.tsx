import {useEffect,useRef,useState} from 'react';
import type {TaskProgress} from './contracts';
import {clock} from './project';
import {elapsedLabel,progressLabel} from './editor-ui';

export function EditorGuide({hasVideo,hasSound,hasLogo,ready,hideOnMobile=false}:{hasVideo:boolean;hasSound:boolean;hasLogo:boolean;ready:boolean;hideOnMobile?:boolean}){
  return <ol className={'editor-guide'+(hasVideo||hideOnMobile?' has-video':'')} aria-label="Как подготовить видео"><li className={hasVideo?'done':''}><span>1</span><div><strong>Добавь видео</strong><small>{hasVideo?'Запись подключена целиком':'Файл с компьютера или ссылка Kuaishou'}</small></div></li><li className={hasSound||hasLogo?'done':''}><span>2</span><div><strong>Настрой под себя</strong><small>{hasSound?'Твой звук выбран':hasLogo?'Логотип hsoftt уже включён':'Громкость, свой звук и логотип'}</small></div></li><li className={ready?'ready':''}><span>3</span><div><strong>Сохрани MP4</strong><small>По твоему таймлайну</small></div></li></ol>;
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
  if(!count||hasResult)return null;
  return <aside className="editor-export-dock" aria-label="Сохранить видео">
    <div><strong>{valid||tiktokValid?'Готово к экспорту':'Экспорт видео'}</strong><small>{valid||tiktokValid?'Для TikTok: 9:16, звук до конца видео. Склейки и логотип — по проекту.':'Проверь замечания перед сохранением.'}</small></div>
    <div className="editor-export-actions">
      <button type="button" className="export-button" disabled={busy||!tiktokValid} onClick={onTikTok}>{busy?'Обработка…':'Сохранить для TikTok'}</button>
      <button type="button" className="text-button" disabled={busy||!valid} onClick={onExport}>Обычный MP4</button>
    </div>
  </aside>;
}
