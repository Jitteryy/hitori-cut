import {useEffect,useMemo,useRef,useState} from 'react';
import {deleteSound,listSounds,loadSound,renameSound,saveSound,SOUND_LIBRARY_LIMITS} from './sound-library';
import type {SavedSound} from './sound-library';
import {readSoundDuration} from './sound-metadata';
import {clock} from './project';
import {canAutoSelectSound,soundCountLabel,soundSizeLabel,visibleSounds} from './sound-library-ui';
import type {SoundSort} from './sound-library-ui';
import VoiceRecorder from './VoiceRecorder';
import {Glyph} from './ui/Glyph';

type Props={
  disabled:boolean;active:boolean;selectedId:string|null;currentName:string|null;
  idPrefix?:string;addLabel?:string;selectionLabel?:string;showRecorder?:boolean;selectionTools?:React.ReactNode;
  onSelect:(file:File,sound:SavedSound)=>void;
  onLayer?:(sound:SavedSound)=>void;layerIds?:readonly string[];
  onRename:(sound:SavedSound)=>void;
  onBusyChange:(busy:boolean)=>void;
  onListen:()=>void;
};
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const libraryChanged='hitori-sound-library-changed';
export default function SoundLibrary({disabled,active,selectedId,currentName,selectionTools,onSelect,onLayer,layerIds=[],onRename,onBusyChange,onListen,idPrefix='sound-library',addLabel='Добавить звуки',selectionLabel='В монтаже',showRecorder=true}:Props){
  const [sounds,setSounds]=useState<SavedSound[]>([]),[ready,setReady]=useState(false);
  const [recordingBusy,setRecordingBusy]=useState(false);
  const [dragging,setDragging]=useState(false);
  const [operation,setOperation]=useState<string|null>(null),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [search,setSearch]=useState(''),[sort,setSort]=useState<SoundSort>('recent');
  const [menuId,setMenuId]=useState<string|null>(null);
  const [renameId,setRenameId]=useState<string|null>(null),[name,setName]=useState('');
  const [deleteId,setDeleteId]=useState<string|null>(null),[persisted,setPersisted]=useState(false);
  const [preview,setPreview]=useState<{id:string;name:string;url:string}|null>(null),[playing,setPlaying]=useState(false);
  const input=useRef<HTMLInputElement>(null),audio=useRef<HTMLAudioElement>(null),shelf=useRef<HTMLElement>(null);
  const previewUrl=useRef<string|null>(null),busy=useRef(false),mounted=useRef(true),generation=useRef(0);
  const abort=useRef<AbortController|null>(null),selection=useRef({selectedId,currentName});
  selection.current={selectedId,currentName};
  const locked=disabled||operation!==null||recordingBusy||!ready;
  const canPersist=typeof navigator.storage?.persist==='function';
  const visible=useMemo(()=>visibleSounds(sounds,search,sort),[sounds,search,sort]);
  const totalSize=useMemo(()=>sounds.reduce((sum,item)=>sum+item.size,0),[sounds]);
  function releaseListening(){audio.current?.pause();audio.current?.removeAttribute('src');audio.current?.load();if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);previewUrl.current=null;}
  function stopListening(){releaseListening();setPreview(null);setPlaying(false);}
  async function refresh(){
    const current=++generation.current;
    try{const items=await listSounds();if(mounted.current&&current===generation.current){setSounds(items);setReady(true);}}
    catch(error){if(mounted.current&&current===generation.current){setError(messageOf(error));setReady(true);}}
  }
  async function changed(){await refresh();window.dispatchEvent(new Event(libraryChanged));}
  useEffect(()=>{
    mounted.current=true;void refresh();
    navigator.storage?.persisted?.().then(value=>{if(mounted.current)setPersisted(value);}).catch(()=>{});
    const focus=()=>{if(!busy.current)void refresh();};window.addEventListener('focus',focus);window.addEventListener(libraryChanged,focus);
    const otherPlayback=(event:Event)=>{if(event.target!==audio.current&&previewUrl.current)stopListening();};document.addEventListener('play',otherPlayback,true);
    return()=>{mounted.current=false;generation.current++;abort.current?.abort();releaseListening();window.removeEventListener('focus',focus);window.removeEventListener(libraryChanged,focus);document.removeEventListener('play',otherPlayback,true);};
  },[]);
  useEffect(()=>{if(!active||(disabled&&!busy.current))stopListening();if(active&&!busy.current)void refresh();},[active,disabled]);
  useEffect(()=>{
    if(!preview||disabled||!active)return;
    audio.current?.play().catch(()=>{if(mounted.current&&previewUrl.current===preview.url)setMessage('Нажми кнопку на плеере, чтобы послушать звук.');});
  },[preview,disabled,active]);
  function start(label:string){if(locked||busy.current)return false;busy.current=true;setOperation(label);setError('');setMessage('');stopListening();onBusyChange(true);return true;}
  function finish(){busy.current=false;abort.current=null;if(mounted.current){setOperation(null);onBusyChange(false);}}
  function restoreMoreFocus(id:string){requestAnimationFrame(()=>shelf.current?.querySelector<HTMLElement>(`[data-sound-id="${id}"] .sound-menu`)?.focus());}
  function cancelEdit(id:string){setRenameId(null);setDeleteId(null);setMenuId(null);restoreMoreFocus(id);}
  async function upload(files:File[]){
    if(!files.length||!start('Проверяю звуки…'))return;
    const controller=new AbortController();abort.current=controller;
    let first:{file:File;sound:SavedSound}|null=null;const saved=new Set<string>(),existing=new Set(sounds.map(item=>item.id)),failures:string[]=[];
    try{
      if(files.length>20)failures.push('За один раз можно добавить 20 файлов. Добавь остальные следующей партией.');
      for(const [index,file] of files.slice(0,20).entries()){
        if(controller.signal.aborted)break;
        setOperation(`${index+1} из ${Math.min(files.length,20)}: ${file.name}`);
        try{const duration=await readSoundDuration(file,controller.signal);if(controller.signal.aborted)break;const sound=await saveSound(file,duration);saved.add(sound.id);if(!first)first={file,sound};}
        catch(error){if(controller.signal.aborted)break;failures.push(file.name+': '+messageOf(error));}
      }
      await changed();
      const autoSelect=first&&canAutoSelectSound(selection.current)&&!controller.signal.aborted&&mounted.current;
      if(autoSelect&&first)onSelect(first.file,first.sound);
      if(mounted.current){
        const added=[...saved].filter(id=>!existing.has(id)).length;
        setError(failures.join(' '));
        setMessage(controller.signal.aborted?'Добавление остановлено. Уже сохранённые звуки остались в библиотеке.':saved.size?`${added?`Добавлено: ${soundCountLabel(added)}.`:'Эти звуки уже есть в библиотеке.'} ${autoSelect?'Первый звук выбран.':'Текущий звук не изменён. Нажми «+» у нужного.'}`:'Ни один звук не сохранён.');
        if(saved.size){setSearch('');}
      }
    }finally{if(input.current)input.current.value='';finish();}
  }
  async function choose(item:SavedSound){
    if(!start('Подключаю звук…'))return;
    try{const file=await loadSound(item.id);if(mounted.current){onSelect(file,item);setMessage('Выбран звук: '+item.name);}}
    catch(error){if(mounted.current)setError(messageOf(error));await refresh();}finally{finish();}
  }
  async function listen(item:SavedSound){
    if(preview?.id===item.id){stopListening();return;}
    if(!start('Готовлю прослушивание…'))return;
    try{const file=await loadSound(item.id);if(mounted.current){onListen();const url=URL.createObjectURL(file);previewUrl.current=url;setPreview({id:item.id,name:item.name,url});}}
    catch(error){if(mounted.current)setError(messageOf(error));await refresh();}finally{finish();}
  }
  async function rename(item:SavedSound){
    if(!start('Сохраняю название…'))return;
    try{const updated=await renameSound(item.id,name);if(mounted.current){onRename(updated);setRenameId(null);setMenuId(null);setMessage('Название сохранено: '+updated.name);restoreMoreFocus(item.id);}await changed();}
    catch(error){if(mounted.current)setError(messageOf(error));}finally{finish();}
  }
  async function remove(item:SavedSound){
    if(!start('Удаляю из библиотеки…'))return;
    try{await deleteSound(item.id);if(mounted.current){setDeleteId(null);setMenuId(null);setMessage(layerIds.includes(item.id)?`«${item.name}» удалён из библиотеки. Убери слой из монтажа или добавь файл заново перед экспортом.`:`«${item.name}» удалён из библиотеки. Звук в текущем ролике и исходный файл на устройстве не изменены.`);}await changed();if(mounted.current)requestAnimationFrame(()=>shelf.current?.querySelector<HTMLButtonElement>('.sound-add')?.focus({preventScroll:true}));}
    catch(error){if(mounted.current)setError(messageOf(error));}finally{finish();}
  }
  async function download(item:SavedSound){
    if(!start('Готовлю файл…'))return;
    let url:string|undefined;
    try{const file=await loadSound(item.id);url=URL.createObjectURL(file);const link=document.createElement('a');link.href=url;link.download=file.name;link.click();const owned=url;setTimeout(()=>URL.revokeObjectURL(owned),60000);url=undefined;}
    catch(error){if(mounted.current)setError(messageOf(error));}finally{if(url)URL.revokeObjectURL(url);finish();}
  }
  async function saveRecording(file:File,duration:number){
    const sound=await saveSound(file,duration);await changed();
    if(mounted.current){const autoSelect=canAutoSelectSound(selection.current);if(autoSelect)onSelect(file,sound);setSearch('');setMessage(autoSelect?'Озвучка сохранена и выбрана для ролика.':'Озвучка сохранена. В ролике остался прежний звук: нажми «+», чтобы заменить.');}
  }
  async function protect(){
    if(!canPersist||!start('Запрашиваю хранение…'))return;
    try{const granted=await navigator.storage.persist();if(mounted.current){setPersisted(granted);setMessage(granted?'Браузер разрешил постоянное хранение. Ручная очистка данных сайта всё равно удалит библиотеку.':'Браузер не выдал защиту от автоочистки. Звуки сохранены, но держи исходные файлы отдельно.');}}
    catch{if(mounted.current)setError('Браузер не разрешил запросить постоянное хранение. Держи исходные файлы отдельно.');}finally{finish();}
  }
  useEffect(()=>{if(!message)return;const timer=setTimeout(()=>setMessage(''),4000+message.length*60);return()=>clearTimeout(timer);},[message]);
  // A sound of an opened project may be missing from the library of this browser.
  const outside=currentName&&!sounds.some(item=>item.id===selectedId),many=sounds.length>5||!!search;
  return <section ref={shelf} className="sound-library" aria-labelledby={idPrefix+'-title'}>
    <h2 className="sr-only" id={idPrefix+'-title'}>Твои звуки</h2>
    <input ref={input} id={idPrefix+'-input'} type="file" aria-label={addLabel} accept="audio/*,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac" multiple hidden disabled={locked} onChange={event=>void upload(Array.from(event.target.files||[]))}/>
    <div className="sound-make">
      <button type="button" className="btn sound-add" data-over={dragging||undefined} disabled={locked} title="Выбери или перетащи аудио: до 150 МБ на файл, 500 МБ всего" onClick={()=>input.current?.click()}
        onDragOver={event=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();event.dataTransfer.dropEffect=locked?'none':'copy';setDragging(!locked);}}}
        onDragLeave={()=>setDragging(false)}
        onDrop={event=>{event.preventDefault();setDragging(false);if(!locked)void upload(Array.from(event.dataTransfer.files));}}><Glyph name="plus"/>{addLabel}</button>
      {showRecorder&&<VoiceRecorder disabled={disabled||operation!==null||!ready||!active} onSave={saveRecording} onBusyChange={value=>{busy.current=value;setRecordingBusy(value);if(value){stopListening();document.querySelectorAll<HTMLMediaElement>('video,audio').forEach(media=>media.pause());}onBusyChange(value);}}/>}
    </div>
    {operation&&<div className="sound-operation" role="status"><span>{operation}</span>{abort.current&&<button type="button" className="text-button" onClick={()=>abort.current?.abort()}>Остановить</button>}</div>}
    {error&&<div className="sound-error" role="alert"><span>{error}</span><button type="button" className="text-button" disabled={locked} onClick={()=>{setError('');void refresh();}}>Обновить библиотеку</button></div>}
    {message&&<p className="sound-message" role="status">{message}</p>}
    {outside&&<div className="sound-current"><Glyph name="check" size={16}/><div><small>{selectionLabel}</small><strong title={currentName}>{currentName}</strong></div></div>}
    {currentName&&selectionTools}
    {preview&&<div className="sound-audition"><div><strong title={preview.name}>{preview.name}</strong><button type="button" className="icon-button" onClick={stopListening} aria-label="Закрыть прослушивание" title="Закрыть"><Glyph name="x" size={16}/></button></div><audio ref={audio} src={preview.url} controls preload="metadata" aria-label={'Прослушивание: '+preview.name} onPlay={event=>{if(disabled||!active){event.currentTarget.pause();return;}setPlaying(true);}} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onError={()=>{setError('Не удалось прослушать этот звук. Скачай оригинал или добавь файл заново.');stopListening();}}/></div>}
    {!ready&&<p className="sound-empty" role="status">Открываю библиотеку…</p>}
    {ready&&!sounds.length&&!operation&&<p className="sound-empty">Здесь будут твои озвучки и музыка. Добавленный звук останется для всех роликов.</p>}
    {sounds.length>0&&<div className="sound-shelf" id={idPrefix+'-shelf'}>
      {many&&<div className="sound-toolbar"><label className="sound-search" htmlFor={idPrefix+'-search'}><span className="sr-only">Найти звук</span><Glyph name="magnifying-glass" size={16}/><input id={idPrefix+'-search'} type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Найти"/>{search&&<button type="button" className="icon-button" aria-label="Очистить поиск звуков" onClick={()=>{setSearch('');document.getElementById(idPrefix+'-search')?.focus();}}><Glyph name="x" size={14}/></button>}</label>
      <label className="sound-sort" htmlFor={idPrefix+'-sort'}><span className="sr-only">Порядок</span><select id={idPrefix+'-sort'} value={sort} title="Порядок" onChange={event=>setSort(event.target.value as SoundSort)}><option value="recent">Новые</option><option value="name">По имени</option><option value="duration">Короткие</option></select></label></div>}
      {search.trim()&&<p className="sr-only" role="status">Найдено: {visible.length} из {sounds.length}</p>}
      <ul className="sound-list" aria-label="Сохранённые звуки">{visible.map(item=>{
        const selected=selectedId===item.id,listening=preview?.id===item.id,layered=layerIds.includes(item.id),open=menuId===item.id;
        return <li key={item.id} data-sound-id={item.id} data-selected={selected||undefined} className="sound-item">
          <button type="button" className="icon-button sound-listen" disabled={locked} aria-label={(listening?'Остановить прослушивание: ':'Прослушать: ')+item.name} title={listening?'Стоп':'Послушать'} aria-pressed={listening} onClick={()=>void listen(item)}><Glyph name={listening?'stop-fill':'play-fill'} size={16}/></button>
          <div className="sound-info"><strong title={item.name}>{item.name}</strong><small>{listening&&playing?'Играет, ':''}<span className="sr-only">Длительность </span>{clock(item.duration)}{selected?', '+selectionLabel.toLowerCase():layered?', наложен':''}</small></div>
          <button type="button" className="icon-button sound-choose" disabled={locked||selected} aria-label={(selected?'Выбран звук ':'Выбрать звук ')+item.name} title={selected?selectionLabel:'Поставить в ролик'} onClick={()=>void choose(item)}><Glyph name={selected?'check':'plus'}/></button>
          <button type="button" className="icon-button sound-menu" aria-expanded={open} aria-label={'Ещё: '+item.name} title="Ещё" onClick={()=>setMenuId(open?null:item.id)} onKeyDown={event=>{if(event.key==='Escape'&&open){event.stopPropagation();setMenuId(null);}}}><Glyph name="dots-three"/></button>
          {open&&renameId!==item.id&&deleteId!==item.id&&<div className="sound-more" role="group" aria-label={'Действия: '+item.name}>
            {onLayer&&<button type="button" className="chip" disabled={locked||selected||layered||layerIds.length>=3} aria-label={(layered?'Наложен звук: ':'Наложить звук: ')+item.name} title={selected?'Уже на основной дорожке':layered?'Уже на отдельной дорожке':layerIds.length>=3?'Можно наложить до трёх звуков':'Отдельной дорожкой, основной звук останется'} onClick={()=>{stopListening();setMenuId(null);onLayer(item);setMessage('Наложен звук: '+item.name);}}>{layered?'Наложен':'Наложить'}</button>}
            <button type="button" className="chip" disabled={locked} onClick={()=>{setRenameId(item.id);setName(item.name);setDeleteId(null);}}>Переименовать</button>
            <button type="button" className="chip" disabled={locked} title={'Оригинал, '+soundSizeLabel(item.size)} onClick={()=>{setMenuId(null);void download(item);}}>Скачать</button>
            <button type="button" className="chip" disabled={locked} onClick={()=>{setDeleteId(item.id);setRenameId(null);}}>Удалить</button>
          </div>}
          {renameId===item.id&&<form className="sound-rename" onSubmit={event=>{event.preventDefault();void rename(item);}} onKeyDown={event=>{if(event.key==='Escape'&&!locked){event.preventDefault();cancelEdit(item.id);}}}><input aria-label="Новое название" autoFocus onFocus={event=>event.currentTarget.select()} maxLength={SOUND_LIBRARY_LIMITS.nameLength} value={name} disabled={locked} onChange={event=>setName(event.target.value)}/><div><button type="submit" className="btn" disabled={locked||!name.trim()||name.trim()===item.name}>Сохранить</button><button type="button" className="btn plain" disabled={locked} onClick={()=>cancelEdit(item.id)}>Отмена</button></div></form>}
          {deleteId===item.id&&<div className="sound-confirm" role="group" aria-label={'Удаление звука '+item.name} onKeyDown={event=>{if(event.key==='Escape'&&!locked)cancelEdit(item.id);}}><p>{layered?'Удалить? Он наложен на ролик: перед сохранением придётся вернуть файл или убрать слой.':'Удалить из библиотеки? Файл на устройстве и звук в текущем ролике останутся.'}</p><div><button type="button" autoFocus className="btn" disabled={locked} onClick={()=>cancelEdit(item.id)}>Оставить</button><button type="button" className="btn danger" disabled={locked} onClick={()=>void remove(item)}>Удалить</button></div></div>}
        </li>;
      })}</ul>
      {!visible.length&&<p className="sound-empty">Ничего не нашлось. <button type="button" className="text-button" onClick={()=>setSearch('')}>Сбросить поиск</button></p>}
    </div>}
    <footer className="sound-storage" title="Звуки лежат только в этом браузере и никуда не отправляются. Очистка данных сайта удалит их, поэтому храни исходники отдельно">
      <span>{soundCountLabel(sounds.length)}, {soundSizeLabel(totalSize)} из 500 МБ</span>
      {!persisted&&canPersist&&sounds.length>0&&<button type="button" className="text-button" disabled={locked} title="Попросить браузер не удалять библиотеку, когда мало места" onClick={()=>void protect()}>Защитить</button>}
    </footer>
  </section>;
}
