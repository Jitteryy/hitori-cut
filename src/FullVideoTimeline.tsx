import type {VideoSource} from './contracts';
import type {MontageCheck} from './montage-tools';
import {clock} from './project';
import './full-video.css';

type Props={sources:VideoSource[];total:number;checks:MontageCheck[];busy:boolean;valid:boolean;onExport:()=>void;canUndo:boolean;canRedo:boolean;onUndo:()=>void;onRedo:()=>void};
export default function FullVideoTimeline({sources,total,checks,busy,valid,onExport,canUndo,canRedo,onUndo,onRedo}:Props){
  const errors=checks.filter(check=>check.kind==='error');
  return <section className="timeline-panel full-video-panel" aria-labelledby="full-video-title">
    <div className="history-tools"><button disabled={busy||!canUndo} onClick={onUndo} title="Ctrl+Z">↶ Отменить</button><button disabled={busy||!canRedo} onClick={onRedo} title="Ctrl+Shift+Z">↷ Вернуть</button><span>История настроек</span></div>
    <div className="timeline-header"><div><h2 id="full-video-title">Видео целиком</h2><span>Ничего не вырезается. Порядок записей не меняется.</span></div><strong className="full-video-duration">{clock(total,true)}</strong></div>
    {sources.length?<ol className="full-video-sequence" aria-label="Полные записи в порядке добавления">{sources.map(source=><li key={source.id}><div><strong title={source.name}>{source.name}</strong><span>От 00:00 до {clock(source.duration,true)}</span></div><div className="full-video-span" aria-label="Вся запись без вырезанных участков"><span>Вся запись</span><b>{clock(source.duration,true)}</b></div></li>)}</ol>:<div className="empty-timeline"><p>Добавь видео, выбери звук и качество.<br/><span>Сохраним всю запись, а не подборку моментов.</span></p></div>}
    {sources.length>0&&<details className={'preflight'+(errors.length?' has-error':'')}><summary>Проверка перед сохранением · {errors.length?errors.length+' ошибок':'можно сохранить целиком'}</summary><ul>{checks.map(check=><li className={check.kind} key={check.id}>{check.message}</li>)}</ul></details>}
    <div className="export-bar"><div><strong>{sources.length?clock(total,true)+' · вся запись':'Готовый файл — MP4'}</strong><p>{errors[0]?.message||'Звук и оформление меняются, вся длительность остаётся. До 5 минут суммарно.'}</p></div><button className="export-button" disabled={busy||!valid} onClick={onExport}>{busy?'Обработка…':'Сохранить видео целиком'}</button></div>
  </section>;
}
