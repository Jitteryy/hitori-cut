import {useEffect,useRef,useState} from 'react';
import {deleteLocalProject,listLocalProjects,type LocalProjectInfo} from './local-projects';
import {clock,sizeLabel} from './project';
import {ToolIcon} from './StudioControls';
import './project-shelf.css';

export type ShelfMode='open'|'save';
type Props={
  mode:ShelfMode|null;active:LocalProjectInfo|null;busy:boolean;starting:boolean;
  defaultName:string;sourceBytes:number;canSave:boolean;
  onCancel:()=>void;onJson:()=>void;onDownload:()=>void;onRemove:(id:string)=>void;
  onRestore:(row:LocalProjectInfo)=>Promise<boolean>;
  onSave:(title:string,replace?:LocalProjectInfo)=>Promise<LocalProjectInfo>;
  onBrowse:()=>void;
};
const storageSize=(bytes:number)=>bytes>0&&bytes<1024**2?`${Math.ceil(bytes/1024)} КБ`:sizeLabel(bytes);
const stamp=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function message(e:unknown){return e instanceof Error?e.message:String(e);}
function ProjectEntry({row,disabled,onClick}:{row:LocalProjectInfo;disabled:boolean;onClick:()=>void}){
  return <button type="button" disabled={disabled} className="saved-edit" onClick={onClick}>
    <span className="saved-poster">{row.cover?<img src={row.cover} alt=""/>:<ToolIcon name="edit"/>}<small>{clock(row.duration)}</small></span>
    <span className="saved-identity"><strong title={row.name}>{row.name}</strong><small>{stamp.format(row.savedAt)}</small><small>{row.count} видео · {row.vertical?'9:16':'16:9'} · {storageSize(row.bytes)}</small></span>
  </button>;
}
export default function ProjectShelf({mode,active,busy,starting,defaultName,sourceBytes,canSave,onCancel,onJson,onDownload,onRemove,onRestore,onSave,onBrowse}:Props){
  const ref=useRef<HTMLDialogElement>(null),field=useRef<HTMLInputElement>(null);
  const [rows,setRows]=useState<LocalProjectInfo[]>([]),[name,setName]=useState('');
  const [problem,setProblem]=useState(''),[operation,setOperation]=useState(''),[checking,setChecking]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const lock=useRef(false),locked=busy||!!operation;
  useEffect(()=>{
    if(!mode&&!starting)return;
    let alive=true;
    const reload=()=>{
      setChecking(true);
      void listLocalProjects().then(items=>{if(alive){setRows(items);setProblem('');}})
        .catch(error=>{if(alive)setProblem(message(error));}).finally(()=>{if(alive)setChecking(false);});
    };
    reload();window.addEventListener('focus',reload);
    return ()=>{alive=false;window.removeEventListener('focus',reload);};
  },[mode,starting,refresh]);
  useEffect(()=>{
    if(!mode){ref.current?.close();return;}
    if(!ref.current?.open)ref.current?.showModal();
    setProblem('');setName((active?.name||defaultName).slice(0,80));
    if(mode==='save')field.current?.select();
  },[mode,active?.id,defaultName]);
  async function work(label:string,fn:()=>Promise<void>){
    if(locked||lock.current)return;
    lock.current=true;setOperation(label);setProblem('');
    try{await fn();}catch(e){setProblem(message(e));}
    finally{lock.current=false;setOperation('');}
  }
  function open(row:LocalProjectInfo){
    void work('Подключаю исходники…',async()=>{if(await onRestore(row))onCancel();});
  }
  function save(replace?:LocalProjectInfo){
    void work('Сохраняю проект с файлами…',async()=>{
      const entry=await onSave(name,replace);
      setRows(old=>[entry,...old.filter(item=>item.id!==entry.id)]);onCancel();
    });
  }
  function remove(row:LocalProjectInfo){
    if(!window.confirm(`Удалить проект «${row.name}» и его локальные копии исходников? Текущий монтаж, оригиналы на устройстве и готовые MP4 останутся.`))return;
    void work('Удаляю проект…',async()=>{
      await deleteLocalProject(row);onRemove(row.id);setRows(old=>old.filter(item=>item.id!==row.id));
    });
  }
  return <>
    {starting&&rows.length>0&&<section className="recent-edits" aria-label="Последние проекты">
      <header><h2>Последние проекты</h2><button type="button" disabled={locked} onClick={onBrowse}>Все проекты ({rows.length}) <ToolIcon name="arrow"/></button></header>
      <div>{rows.slice(0,3).map(row=><ProjectEntry key={row.id} row={row} disabled={locked} onClick={()=>open(row)}/>)}</div>
      {!mode&&problem&&<p role="alert">{problem}</p>}
      {!mode&&operation&&<p role="status">{operation}</p>}
    </section>}
    <dialog ref={ref} className="project-shelf" aria-labelledby="shelf-title" onCancel={e=>{e.preventDefault();if(!locked)onCancel();}} onKeyDown={e=>{e.stopPropagation();if((e.ctrlKey||e.metaKey)&&['KeyS','KeyO'].includes(e.code))e.preventDefault();}} onClick={e=>{if(e.currentTarget===e.target&&!locked)onCancel();}}>
      <div>
        <header><h2 id="shelf-title">{mode==='save'?'Сохранить проект':'Мои проекты'}</h2><button type="button" disabled={locked} className="dismiss-tool" aria-label="Закрыть" onClick={onCancel}><ToolIcon name="close"/></button></header>
        {mode==='save'?<>
          <form onSubmit={e=>{e.preventDefault();save(active??undefined);}}>
            <label>Название проекта<input ref={field} disabled={locked||!canSave} value={name} maxLength={80} placeholder="Мой монтаж" onChange={e=>setName(e.currentTarget.value)}/></label>
            <p>{canSave?`Копии видео (${storageSize(sourceBytes)}), звук и склейки останутся в этом браузере. При открытии не придётся выбирать файлы заново.`:'Для сохранения с файлами сначала подключи недостающие исходники.'}</p>
            <div className="shelf-actions">
              <button className="shelf-primary" type="submit" disabled={locked||!canSave||!name.trim()}>{active?'Обновить проект':'Сохранить с файлами'}</button>
              {active&&<button type="button" disabled={locked||!canSave||!name.trim()} onClick={()=>save()}>Как новый проект</button>}
            </div>
          </form>
          <div className="shelf-exchange"><button type="button" disabled={locked} onClick={onDownload}><ToolIcon name="offline"/>Скачать JSON</button><span>Только настройки и склейки, без медиа.</span></div>
        </>:<>
          {rows.length>0?<><p>В этом браузере · {storageSize(rows.reduce((n,row)=>n+row.bytes,0))} из 4 ГиБ</p>
            <ul>{rows.map(row=><li key={row.id}><ProjectEntry row={row} disabled={locked} onClick={()=>open(row)}/>
              <button type="button" className="shelf-delete" title="Удалить локальную копию" aria-label={'Удалить проект: '+row.name} disabled={locked} onClick={()=>remove(row)}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7"/></svg>
              </button></li>)}</ul></>:<p className="shelf-empty">
            <svg aria-hidden="true" display="none" viewBox="0 0 108 76" fill="none">
              <path d="M13 60V20a5 5 0 0 1 5-5h23l9 8h37a5 5 0 0 1 5 5v32z" fill="#71619d"/>
              <g transform="rotate(-9 55 36)"><rect x="27" y="9" width="55" height="45" rx="4" fill="#d2c3ff"/><rect x="31" y="13" width="47" height="37" rx="2" fill="#403665"/><path d="m50 20 12 7-12 7z" fill="#d2c3ff"/></g>
              <path d="M10 39a5 5 0 0 1 5-6h77a5 5 0 0 1 5 6l-5 24a6 6 0 0 1-6 5H21a6 6 0 0 1-6-5z" fill="#a48bdc"/>
              <path d="M46 42h15" stroke="#413563" strokeWidth="3" strokeLinecap="round"/>
            </svg>
            {checking?'Открываю список…':'Сохрани монтаж с файлами, и он появится здесь. Или открой проект в формате JSON.'}</p>}
          <div className="shelf-exchange"><button type="button" disabled={locked} onClick={onJson}><ToolIcon name="backup"/>Открыть JSON</button><span>Понадобятся исходные файлы.</span></div>
        </>}
        {operation&&<p role="status">{operation}</p>}
        {problem&&<p role="alert">{problem} <button disabled={locked} type="button" onClick={()=>setRefresh(n=>n+1)}>Обновить список</button></p>}
        <footer>Очистка данных сайта удалит локальные проекты. Храни оригиналы отдельно.</footer>
      </div>
    </dialog>
  </>;
}
