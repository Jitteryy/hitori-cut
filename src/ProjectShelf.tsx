import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {deleteLocalProject,listLocalProjects,type LocalProjectInfo} from './local-projects';
import {afterListRead,type ShelfProblem} from './editor-ui';
import {clock,sizeLabel} from './project';
import {Glyph} from './ui/Glyph';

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
    <span className="saved-poster">{row.cover?<img src={row.cover} alt=""/>:<Glyph name="film-strip"/>}</span>
    <span className="saved-identity"><strong title={row.name}>{row.name}</strong><small>{stamp.format(row.savedAt)}, {row.vertical?'9:16':'16:9'}, {storageSize(row.bytes)}</small></span>
    <time>{clock(row.duration)}</time>
  </button>;
}
export default function ProjectShelf({mode,active,busy,starting,defaultName,sourceBytes,canSave,onCancel,onJson,onDownload,onRemove,onRestore,onSave,onBrowse}:Props){
  const ref=useRef<HTMLDialogElement>(null),field=useRef<HTMLInputElement>(null);
  const [rows,setRows]=useState<LocalProjectInfo[]>([]),[name,setName]=useState('');
  const [problem,setProblem]=useState<ShelfProblem>(null),[operation,setOperation]=useState(''),[checking,setChecking]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const lock=useRef(false),locked=busy||!!operation;
  // The dialog stays in one place while the list of the last projects stands on the start screen.
  const [host,setHost]=useState<HTMLElement|null>(null);
  useLayoutEffect(()=>setHost(starting?document.getElementById('recent-projects'):null),[starting]);
  useEffect(()=>{
    // The person opened or closed the window or asked for the list again: what was said before is answered.
    setProblem(null);
    if(!mode&&!starting)return;
    let alive=true;
    const reload=()=>{
      setChecking(true);
      void listLocalProjects().then(items=>{if(alive){setRows(items);setProblem(said=>afterListRead(said));}})
        .catch(error=>{if(alive)setProblem(said=>afterListRead(said,message(error)));}).finally(()=>{if(alive)setChecking(false);});
    };
    reload();window.addEventListener('focus',reload);
    return ()=>{alive=false;window.removeEventListener('focus',reload);};
  },[mode,starting,refresh]);
  useEffect(()=>{
    if(!mode){ref.current?.close();return;}
    if(!ref.current?.open)ref.current?.showModal();
    setProblem(null);setName((active?.name||defaultName).slice(0,80));
    if(mode==='save')field.current?.select();
  },[mode,active?.id,defaultName]);
  async function work(label:string,fn:()=>Promise<void>){
    if(locked||lock.current)return;
    lock.current=true;setOperation(label);setProblem(null);
    try{await fn();}catch(e){setProblem({text:message(e)});}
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
  const list=(items:LocalProjectInfo[],remover:boolean)=><ul className="saved-list">{items.map(row=><li key={row.id}><ProjectEntry row={row} disabled={locked} onClick={()=>open(row)}/>
    {remover&&<button type="button" className="icon-button shelf-delete" title="Удалить локальную копию" aria-label={'Удалить проект: '+row.name} disabled={locked} onClick={()=>remove(row)}><Glyph name="trash" size={16}/></button>}</li>)}</ul>;
  return <>
    {host&&starting&&rows.length>0&&createPortal(<section className="recent-edits" aria-label="Последние проекты">
      <header><h2>Последние проекты</h2>{rows.length>3&&<button type="button" className="text-button" disabled={locked} onClick={onBrowse}>Все {rows.length}</button>}</header>
      {list(rows.slice(0,3),false)}
      {!mode&&problem&&<p className="sound-error" role="alert">{problem.text}</p>}
      {!mode&&operation&&<p role="status">{operation}</p>}
    </section>,host)}
    <dialog ref={ref} className="project-shelf" aria-labelledby="shelf-title" onCancel={e=>{e.preventDefault();if(!locked)onCancel();}} onClose={()=>{if(!mode)return;if(locked)ref.current?.showModal();else onCancel();}} onKeyDown={e=>{e.stopPropagation();if((e.ctrlKey||e.metaKey)&&['KeyS','KeyO'].includes(e.code))e.preventDefault();}} onClick={e=>{if(e.currentTarget===e.target&&!locked)onCancel();}}>
      <div>
        <header><h2 id="shelf-title">{mode==='save'?'Сохранить проект':'Мои проекты'}</h2><button type="button" disabled={locked} className="dismiss-tool" aria-label="Закрыть" onClick={onCancel}><Glyph name="x"/></button></header>
        {mode==='save'?<form className="shelf-body" onSubmit={e=>{e.preventDefault();save(active??undefined);}}>
          <label className="field"><span>Название</span><input ref={field} disabled={locked||!canSave} value={name} maxLength={80} placeholder="Мой монтаж" onChange={e=>setName(e.currentTarget.value)}/></label>
          <p>{canSave?`Сохраню в этом браузере вместе с видео и звуком, ${storageSize(sourceBytes)}. Файлы заново выбирать не придётся.`:'Чтобы сохранить проект с файлами, сначала подключи недостающие исходники.'}</p>
          <div className="shelf-actions">
            <button className="btn solid" type="submit" disabled={locked||!canSave||!name.trim()}>{active?'Обновить проект':'Сохранить'}</button>
            {active&&<button type="button" className="btn" disabled={locked||!canSave||!name.trim()} onClick={()=>save()}>Как новый</button>}
          </div>
        </form>:<div className="shelf-body">
          {rows.length>0?list(rows,true):<p className="shelf-empty">{checking?'Открываю список…':'Здесь появятся монтажи, которые ты сохранишь в этом браузере.'}</p>}
        </div>}
        {operation&&<p className="shelf-said" role="status">{operation}</p>}
        {problem&&<p className="shelf-said sound-error" role="alert"><span>{problem.text}</span><button className="text-button" disabled={locked} type="button" onClick={()=>setRefresh(n=>n+1)}>Обновить список</button></p>}
        <footer>{mode==='save'?<button type="button" className="btn plain" disabled={locked} title="Только склейки и настройки, без видео и звука" onClick={onDownload}><Glyph name="download-simple"/>Скачать JSON без файлов</button>:<button type="button" className="btn plain" disabled={locked} title="Понадобятся исходные файлы" onClick={onJson}><Glyph name="folder-open"/>Открыть JSON</button>}
          <small title="Очистка данных сайта удалит проекты. Храни оригиналы отдельно">{mode==='open'&&rows.length>0?`${storageSize(rows.reduce((n,row)=>n+row.bytes,0))} из 4 ГБ`:'Очистка данных сайта удалит проекты'}</small></footer>
      </div>
    </dialog>
  </>;
}
