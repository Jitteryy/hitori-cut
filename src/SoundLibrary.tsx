import {useEffect,useRef,useState} from 'react';
import {deleteSound,listSounds,loadSound,renameSound,saveSound,SOUND_LIBRARY_LIMITS} from './sound-library';
import type {SavedSound} from './sound-library';
import {readSoundDuration} from './sound-metadata';
import {clock,sizeLabel} from './project';
import VoiceRecorder from './VoiceRecorder';
import './sound-library.css';

type Props={
  disabled:boolean;active:boolean;selectedId:string|null;currentName:string|null;
  idPrefix?:string;addLabel?:string;selectionLabel?:string;showRecorder?:boolean;
  onSelect:(file:File,sound:SavedSound)=>void;
  onRename:(sound:SavedSound)=>void;
  onBusyChange:(busy:boolean)=>void;
  onListen:()=>void;
};
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);

export default function SoundLibrary({disabled,active,selectedId,currentName,onSelect,onRename,onBusyChange,onListen,idPrefix='sound-library',addLabel='Добавить звуки',selectionLabel='В монтаже',showRecorder=true}:Props){
  const [sounds,setSounds]=useState<SavedSound[]>([]),[ready,setReady]=useState(false);
  const [recordingBusy,setRecordingBusy]=useState(false);
  const [operation,setOperation]=useState<string|null>(null),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [search,setSearch]=useState(''),[renameId,setRenameId]=useState<string|null>(null),[name,setName]=useState('');
  const [deleteId,setDeleteId]=useState<string|null>(null),[persisted,setPersisted]=useState(false);
  const [preview,setPreview]=useState<{id:string;name:string;url:string}|null>(null);
  const input=useRef<HTMLInputElement>(null),audio=useRef<HTMLAudioElement>(null);
  const previewUrl=useRef<string|null>(null),busy=useRef(false),mounted=useRef(true),generation=useRef(0);
  const abort=useRef<AbortController|null>(null);
  const locked=disabled||operation!==null||recordingBusy||!ready;
  const canPersist=typeof navigator.storage?.persist==='function';
  const visible=sounds.filter(item=>(item.name+' '+item.fileName).toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()));
  function releaseListening(){audio.current?.pause();audio.current?.removeAttribute('src');audio.current?.load();if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);previewUrl.current=null;}
  function stopListening(){releaseListening();setPreview(null);}
  async function refresh(){
    const current=++generation.current;
    try{const items=await listSounds();if(mounted.current&&current===generation.current){setSounds(items);setReady(true);}}
    catch(error){if(mounted.current&&current===generation.current){setError(messageOf(error));setReady(true);}}
  }
  useEffect(()=>{
    mounted.current=true;void refresh();
    navigator.storage?.persisted?.().then(value=>{if(mounted.current)setPersisted(value);}).catch(()=>{});
    const focus=()=>{if(!busy.current)void refresh();};window.addEventListener('focus',focus);
    const otherPlayback=(event:Event)=>{if(event.target!==audio.current&&previewUrl.current)stopListening();};document.addEventListener('play',otherPlayback,true);
    return()=>{mounted.current=false;generation.current++;abort.current?.abort();releaseListening();window.removeEventListener('focus',focus);document.removeEventListener('play',otherPlayback,true);};
  },[]);
  useEffect(()=>{if(!active||(disabled&&!busy.current))stopListening();if(active&&!busy.current)void refresh();},[active,disabled]);
  useEffect(()=>{
    if(!preview||disabled||!active)return;
    audio.current?.play().catch(()=>{if(mounted.current&&previewUrl.current===preview.url)setMessage('Для прослушивания нажми ▶ на плеере ниже.');});
  },[preview,disabled,active]);
  function start(label:string){if(locked||busy.current)return false;busy.current=true;setOperation(label);setError('');setMessage('');stopListening();onBusyChange(true);return true;}
  function finish(){busy.current=false;abort.current=null;if(mounted.current){setOperation(null);onBusyChange(false);}}
  async function upload(files:File[]){
    if(!files.length||!start('Проверяю звуки…'))return;
    const controller=new AbortController();abort.current=controller;
    let first:{file:File;sound:SavedSound}|null=null;const saved=new Set<string>(),failures:string[]=[];
    try{
      if(files.length>20)failures.push('За один раз добавляю первые 20 файлов. Остальные можно загрузить следующей партией.');
      for(const file of files.slice(0,20)){
        if(controller.signal.aborted)break;
        setOperation('Сохраняю: '+file.name);
        try{const duration=await readSoundDuration(file,controller.signal);if(controller.signal.aborted)break;const sound=await saveSound(file,duration);saved.add(sound.id);if(!first)first={file,sound};}
        catch(error){if(controller.signal.aborted)break;failures.push(file.name+': '+messageOf(error));}
      }
      await refresh();
      if(first&&!currentName&&!controller.signal.aborted&&mounted.current)onSelect(first.file,first.sound);
      if(mounted.current){setError(failures.join(' '));setMessage(controller.signal.aborted?'Добавление остановлено. Уже сохранённые звуки остались в библиотеке.':saved.size?`Готово: ${saved.size} файл(ов) в библиотеке. ${currentName?'Выбери нужный звук в списке.':'Первый звук выбран для ролика.'}`:'Ни один звук не сохранён.');}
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
    try{const updated=await renameSound(item.id,name);if(mounted.current){onRename(updated);setRenameId(null);if(preview?.id===item.id)stopListening();}await refresh();}
    catch(error){if(mounted.current)setError(messageOf(error));}finally{finish();}
  }
  async function remove(item:SavedSound){
    if(!start('Удаляю из библиотеки…'))return;
    try{await deleteSound(item.id);if(mounted.current){setDeleteId(null);setMessage('Звук удалён из библиотеки. Если он выбран для текущего ролика, там он останется.');}await refresh();}
    catch(error){if(mounted.current)setError(messageOf(error));}finally{finish();}
  }
  async function download(item:SavedSound){
    if(!start('Готовлю файл…'))return;
    let url:string|undefined;
    try{const file=await loadSound(item.id);url=URL.createObjectURL(file);const link=document.createElement('a');link.href=url;link.download=file.name;link.click();const owned=url;setTimeout(()=>URL.revokeObjectURL(owned),60000);url=undefined;}
    catch(error){if(mounted.current)setError(messageOf(error));}finally{if(url)URL.revokeObjectURL(url);finish();}
  }
  async function saveRecording(file:File,duration:number){
    const sound=await saveSound(file,duration);await refresh();
    if(mounted.current){if(!currentName)onSelect(file,sound);setMessage(currentName?'Озвучка сохранена. Нажми «Выбрать», чтобы использовать её вместо текущего звука.':'Озвучка сохранена и выбрана для ролика.');}
  }
  async function protect(){
    if(!canPersist||!start('Запрашиваю хранение…'))return;
    try{const granted=await navigator.storage.persist();if(mounted.current){setPersisted(granted);setMessage(granted?'Браузер разрешил постоянное хранение. Ручная очистка данных сайта всё равно удалит библиотеку.':'Браузер не выдал защиту от автоочистки. Звуки сохранены, но держи исходные файлы отдельно.');}}
    catch{if(mounted.current)setError('Браузер не разрешил запросить постоянное хранение. Держи исходные файлы отдельно.');}finally{finish();}
  }
  return <section className="sound-library" aria-labelledby={idPrefix+'-title'}>
    <div className="panel-title"><h2 id={idPrefix+'-title'}>Твои звуки</h2><span>{sounds.length}/100</span></div>
    <input ref={input} id={idPrefix+'-input'} type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac" multiple hidden onChange={event=>void upload(Array.from(event.target.files||[]))}/>
    <button className="sound-add" disabled={locked} onClick={()=>input.current?.click()}><span aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z"/></svg></span><span><strong>{addLabel}</strong><small>Один раз загрузить — потом выбирать</small></span></button>
    <p className="sound-storage-note">Сохраняются в этом браузере после закрытия сайта. До 500 МБ всего, до 150 МБ на файл.</p>
    {currentName&&<p className="sound-current">{selectionLabel}: <strong>{currentName}</strong></p>}
    {operation&&<div className="sound-operation" role="status"><span>{operation}</span>{abort.current&&<button className="text-button" onClick={()=>abort.current?.abort()}>Остановить</button>}</div>}
    {error&&<div className="sound-error" role="alert"><span>{error}</span><button className="text-button" disabled={locked} onClick={()=>{setError('');void refresh();}}>Повторить чтение</button></div>}
    {message&&<p className="sound-message" role="status">{message}</p>}
    {sounds.length>0&&<>
      <label className="sound-search">Найти звук<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Название"/></label>
      <ul className="sound-list" aria-label="Сохранённые звуки">{visible.map(item=><li key={item.id} className={selectedId===item.id?'sound-item selected':'sound-item'}>
        <div className="sound-info"><strong title={item.name}>{item.name}</strong><small>{clock(item.duration)} · {sizeLabel(item.size)}{selectedId===item.id&&<span className="sound-selected">{selectionLabel}</span>}</small></div>
        {renameId===item.id?<form className="sound-rename" onSubmit={event=>{event.preventDefault();void rename(item);}}><label htmlFor={idPrefix+'-name-'+item.id} className="sr-only">Название звука</label><input id={idPrefix+'-name-'+item.id} autoFocus maxLength={SOUND_LIBRARY_LIMITS.nameLength} value={name} disabled={locked} onChange={event=>setName(event.target.value)}/><button type="submit" disabled={locked||!name.trim()}>Сохранить</button><button type="button" className="text-button" disabled={locked} onClick={()=>setRenameId(null)}>Отмена</button></form>:<div className="sound-item-actions"><button disabled={locked||selectedId===item.id} aria-label={(selectedId===item.id?'Выбран звук ':'Выбрать звук ')+item.name} onClick={()=>void choose(item)}>{selectedId===item.id?'Выбран':'Выбрать'}</button><button className="text-button" disabled={locked} aria-label={'Прослушать '+item.name} onClick={()=>void listen(item)}>{preview?.id===item.id?'Стоп':'Слушать'}</button><details><summary>Ещё<span className="sr-only">: {item.name}</span></summary><div className="sound-more"><button className="text-button" disabled={locked} onClick={()=>{setRenameId(item.id);setName(item.name);setDeleteId(null);}}>Переименовать</button><button className="text-button" disabled={locked} onClick={()=>void download(item)}>Скачать оригинал</button><button className="text-button" disabled={locked} onClick={()=>{setDeleteId(item.id);setRenameId(null);}}>Удалить</button></div></details></div>}
        {deleteId===item.id&&<div className="sound-confirm"><span>Удалить из библиотеки?</span><button disabled={locked} onClick={()=>void remove(item)}>Да, удалить</button><button className="text-button" disabled={locked} onClick={()=>setDeleteId(null)}>Отмена</button></div>}
      </li>)}</ul>
      {!visible.length&&<p className="micro-note">Такого звука нет. Измени поиск.</p>}
      <div className="sound-storage-total">{sounds.length} звук(ов) · {sizeLabel(sounds.reduce((sum,item)=>sum+item.size,0))}</div>
    </>}
    {!sounds.length&&ready&&!error&&<p className="sound-empty">Добавь музыку, свою озвучку или эффект. Они появятся здесь для любого следующего ролика.</p>}
    {showRecorder&&<VoiceRecorder disabled={disabled||operation!==null||!ready||!active} onSave={saveRecording} onBusyChange={value=>{busy.current=value;setRecordingBusy(value);if(value){stopListening();document.querySelectorAll<HTMLMediaElement>('video,audio').forEach(media=>media.pause());}onBusyChange(value);}}/>}
    <div className="sound-audition" hidden={!preview}><span>{preview?.name}</span><audio ref={audio} src={preview?.url} controls preload="metadata" aria-label="Прослушивание сохранённого звука"/><button className="text-button" onClick={stopListening}>Закрыть прослушивание</button></div>
    <details className="sound-storage-help"><summary>Где хранятся звуки?</summary><p>Только на этом устройстве и в этом браузере. На сервер они не отправляются и между устройствами не синхронизируются. Очистка данных сайта или приватный режим могут удалить библиотеку. Храни исходники отдельно; у каждого звука есть «Скачать оригинал».</p>{persisted?<p className="sound-persisted">Браузер разрешил постоянное хранение.</p>:canPersist&&<button disabled={locked} onClick={()=>void protect()}>Защитить от автоочистки</button>}</details>
  </section>;
}
