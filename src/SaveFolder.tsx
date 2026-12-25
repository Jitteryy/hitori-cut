import {useEffect,useState} from 'react';
import {Glyph} from './ui/Glyph';
import {canSaveToFolder,saveFolder,type Folder} from './save-folder';
import {SERIES,seriesName,type Series} from './series';

/** Shown once, used for every finished video. */
export function FolderChoice({disabled}:{disabled?:boolean}){
  const [folder,setFolder]=useState<Folder|null>(null),[trouble,setTrouble]=useState('');
  useEffect(()=>{let gone=false;void saveFolder.state().then(f=>{if(!gone)setFolder(f);});return()=>{gone=true;};},[]);
  if(!canSaveToFolder())return null;
  async function run(work:()=>Promise<Folder|null>){setTrouble('');try{const next=await work();if(next)setFolder(next);}catch(e){setTrouble(e instanceof Error?e.message:String(e));}}
  return <div className="field save-folder"><span aria-hidden="true">Папка для готовых видео</span>
    {folder&&!folder.ready?<button type="button" className="btn" disabled={disabled} onClick={()=>void run(async()=>({name:folder.name,ready:await saveFolder.allow()}))}><Glyph name="folder-open"/>Разрешить «{folder.name}»</button>:
      <button type="button" className="btn" disabled={disabled} onClick={()=>void run(saveFolder.choose)}><Glyph name="folder-open"/>{folder?<span>{folder.name}</span>:'Выбрать папку'}</button>}
    <p>{folder?folder.gone?'Этой папки больше нет. Выбери другую.':folder.ready?'Каждое готовое видео само ложится сюда.':'Браузер перезапускался и просит разрешить папку ещё раз.':'Готовые видео будут сами ложиться туда.'}{folder&&<> <button type="button" className="text-button" disabled={disabled} onClick={()=>void run(async()=>{await saveFolder.forget();setFolder(null);return null;})}>Не сохранять сюда</button></>}</p>
    {trouble&&<p role="alert">{trouble}</p>}
  </div>;
}
export const SeriesChoice=({value,disabled,onChange}:{value:Series;disabled?:boolean;onChange:(n:Series)=>void})=><div className="field"><span id="series-name">Сколько видео сделать подряд</span><div className="switch wide" role="group" aria-labelledby="series-name">{SERIES.map(n=><button type="button" key={n} disabled={disabled} aria-pressed={value===n} title={n?undefined:'Пока не остановишь'} aria-label={seriesName(n)} onClick={()=>onChange(n)}>{n||'∞'}</button>)}</div></div>;
