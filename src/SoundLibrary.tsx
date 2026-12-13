import {useEffect,useMemo,useRef,useState} from 'react';
import {deleteSound,listSounds,loadSound,renameSound,saveSound,SOUND_LIBRARY_LIMITS} from './sound-library';
import type {SavedSound} from './sound-library';
import {readSoundDuration} from './sound-metadata';
import {clock} from './project';
import {canAutoSelectSound,soundCountLabel,soundSizeLabel,visibleSounds} from './sound-library-ui';
import type {SoundSort} from './sound-library-ui';
import VoiceRecorder from './VoiceRecorder';
import './sound-library.css';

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
function Icon({kind}:{kind:'add'|'play'|'stop'|'check'|'search'}){
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind==='add'?<path d="M12 5v14M5 12h14"/>:kind==='play'?<path d="m9 5 11 7-11 7z" fill="currentColor" stroke="none"/>:kind==='stop'?<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>:kind==='check'?<path d="m5 12 4 4L19 6"/>:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>}</svg>;
}

export default function SoundLibrary({disabled,active,selectedId,currentName,selectionTools,onSelect,onLayer,layerIds=[],onRename,onBusyChange,onListen,idPrefix='sound-library',addLabel='Добавить звуки',selectionLabel='В монтаже',showRecorder=true}:Props){
  const [sounds,setSounds]=useState<SavedSound[]>([]),[ready,setReady]=useState(false);
  const [recordingBusy,setRecordingBusy]=useState(false);
  const [dragging,setDragging]=useState(false);
  const [operation,setOperation]=useState<string|null>(null),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [search,setSearch]=useState(''),[sort,setSort]=useState<SoundSort>('recent'),[listExpanded,setListExpanded]=useState(true);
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
    audio.current?.play().catch(()=>{if(mounted.current&&previewUrl.current===preview.url)setMessage('Нажми ▶ на плеере, чтобы прослушать звук.');});
  },[preview,disabled,active]);
  function start(label:string){if(locked||busy.current)return false;busy.current=true;setOperation(label);setError('');setMessage('');stopListening();onBusyChange(true);return true;}
  function finish(){busy.current=false;abort.current=null;if(mounted.current){setOperation(null);onBusyChange(false);}}
  function closeMenu(event:React.MouseEvent<HTMLButtonElement>){event.currentTarget.closest('details')?.removeAttribute('open');}
  function restoreMoreFocus(id:string){requestAnimationFrame(()=>shelf.current?.querySelector<HTMLElement>(`[data-sound-id="${id}"] summary`)?.focus());}
  function cancelEdit(id:string){setRenameId(null);setDeleteId(null);restoreMoreFocus(id);}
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
        setMessage(controller.signal.aborted?'Добавление остановлено. Уже сохранённые звуки остались в библиотеке.':saved.size?`${added?`Добавлено: ${soundCountLabel(added)}.`:'Эти звуки уже есть в библиотеке.'} ${autoSelect?'Первый звук выбран.':'Текущий звук не изменён. Нажми «Выбрать» у нужного.'}`:'Ни один звук не сохранён.');
        if(saved.size){setSearch('');setListExpanded(true);}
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
    try{const updated=await renameSound(item.id,name);if(mounted.current){onRename(updated);setRenameId(null);setMessage('Название сохранено: '+updated.name);restoreMoreFocus(item.id);}await changed();}
    catch(error){if(mounted.current)setError(messageOf(error));}finally{finish();}
  }
  async function remove(item:SavedSound){
    if(!start('Удаляю из библиотеки…'))return;
    try{await deleteSound(item.id);if(mounted.current){setDeleteId(null);setMessage(layerIds.includes(item.id)?`«${item.name}» удалён из библиотеки. Убери слой из монтажа или добавь файл заново перед экспортом.`:`«${item.name}» удалён из библиотеки. Звук в текущем ролике и исходный файл на устройстве не изменены.`);}await changed();if(mounted.current)requestAnimationFrame(()=>shelf.current?.querySelector<HTMLButtonElement>('.sound-add')?.focus({preventScroll:true}));}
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
    if(mounted.current){const autoSelect=canAutoSelectSound(selection.current);if(autoSelect)onSelect(file,sound);setSearch('');setListExpanded(true);setMessage(autoSelect?'Озвучка сохранена и выбрана для ролика.':'Озвучка сохранена. Текущий звук не изменён — нажми «Выбрать», чтобы заменить его.');}
  }
  async function protect(){
    if(!canPersist||!start('Запрашиваю хранение…'))return;
    try{const granted=await navigator.storage.persist();if(mounted.current){setPersisted(granted);setMessage(granted?'Браузер разрешил постоянное хранение. Ручная очистка данных сайта всё равно удалит библиотеку.':'Браузер не выдал защиту от автоочистки. Звуки сохранены, но держи исходные файлы отдельно.');}}
    catch{if(mounted.current)setError('Браузер не разрешил запросить постоянное хранение. Держи исходные файлы отдельно.');}finally{finish();}
  }
  return <section ref={shelf} className="sound-library" aria-labelledby={idPrefix+'-title'}>
    <div className="panel-title"><h2 id={idPrefix+'-title'}>Твои звуки</h2><span>{sounds.length} / {SOUND_LIBRARY_LIMITS.tracks}<span className="sr-only"> звуков</span></span></div>
    <input ref={input} id={idPrefix+'-input'} type="file" aria-label={addLabel} accept="audio/*,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac" multiple hidden disabled={locked} onChange={event=>void upload(Array.from(event.target.files||[]))}/>
    <button type="button" className={'sound-add'+(dragging?' dragging':'')} disabled={locked} onClick={()=>input.current?.click()}
      onDragOver={event=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();event.dataTransfer.dropEffect=locked?'none':'copy';setDragging(!locked);}}}
      onDragLeave={()=>setDragging(false)}
      onDrop={event=>{event.preventDefault();setDragging(false);if(!locked)void upload(Array.from(event.dataTransfer.files));}}>
      <span className="sound-add-icon"><Icon kind="add"/></span><span><strong>{addLabel}</strong><small>Выбери или перетащи аудио</small></span>
    </button>
    <p className="sound-storage-note">До 150 МБ на файл · 500 МБ всего</p>
    {currentName&&<div className="sound-current"><Icon kind="check"/><div><span>{selectionLabel}</span><strong>{currentName}</strong></div></div>}
    {currentName&&selectionTools}
    {operation&&<div className="sound-operation" role="status"><span>{operation}</span>{abort.current&&<button type="button" className="text-button" onClick={()=>abort.current?.abort()}>Остановить</button>}</div>}
    {error&&<div className="sound-error" role="alert"><span>{error}</span><button type="button" className="text-button" disabled={locked} onClick={()=>{setError('');void refresh();}}>Обновить библиотеку</button></div>}
    {message&&<p className="sound-message" role="status">{message}</p>}
    {preview&&<div className="sound-audition"><div className="sound-audition-heading"><span>{playing?'Сейчас слушаешь':'Прослушивание'}</span><button type="button" className="text-button" onClick={stopListening} aria-label="Закрыть прослушивание">Закрыть</button></div><strong>{preview.name}</strong><audio ref={audio} src={preview.url} controls preload="metadata" aria-label={'Прослушивание: '+preview.name} onPlay={event=>{if(disabled||!active){event.currentTarget.pause();return;}setPlaying(true);}} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onError={()=>{setError('Не удалось прослушать этот звук. Скачай оригинал или добавь файл заново.');stopListening();}}/><small>Прослушивание не меняет звук в ролике.</small></div>}
    {!ready&&<p className="sound-empty" role="status">Открываю библиотеку…</p>}
    {sounds.length>0&&<>
      {sounds.length>3&&<button type="button" className="text-button sound-shelf-toggle" aria-expanded={listExpanded} aria-controls={idPrefix+'-shelf'} onClick={()=>setListExpanded(value=>!value)}>{listExpanded?'Свернуть список':`Показать ${soundCountLabel(sounds.length)}`}<span aria-hidden="true">{listExpanded?'⌃':'⌄'}</span></button>}
      <div id={idPrefix+'-shelf'} hidden={!listExpanded&&sounds.length>3}>
      <div className="sound-toolbar"><label className="sound-search" htmlFor={idPrefix+'-search'}><span>Найти звук</span><span className="sound-search-field"><Icon kind="search"/><input id={idPrefix+'-search'} type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Название или файл"/>{search&&<button type="button" className="text-button" aria-label="Очистить поиск звуков" onClick={()=>{setSearch('');document.getElementById(idPrefix+'-search')?.focus();}}>×</button>}</span></label>
      {sounds.length>1&&<label className="sound-sort" htmlFor={idPrefix+'-sort'}><span>Порядок</span><select id={idPrefix+'-sort'} value={sort} onChange={event=>setSort(event.target.value as SoundSort)}><option value="recent">Сначала новые</option><option value="name">По названию</option><option value="duration">Сначала короткие</option></select></label>}</div>
      {search.trim()&&<p className="sound-results" role="status">Найдено: {visible.length} из {sounds.length}</p>}
      <ul className="sound-list" aria-label="Сохранённые звуки">{visible.map(item=>{
        const selected=selectedId===item.id,listening=preview?.id===item.id,layered=layerIds.includes(item.id);
        return <li key={item.id} data-sound-id={item.id} className={`sound-item${selected?' selected':''}${listening?' previewing':''}`}>
          <div className="sound-info"><strong title={item.name}>{item.name}</strong><div className="sound-metadata"><span><span className="sr-only">Длительность </span>{clock(item.duration)}</span><span>{soundSizeLabel(item.size)}</span>{selected&&<span className="sound-selected"><Icon kind="check"/>{selectionLabel}</span>}{listening&&<span className="sound-preview-label">{playing?'Слушаешь':'В плеере'}</span>}</div></div>
          {renameId===item.id?<form className="sound-rename" onSubmit={event=>{event.preventDefault();void rename(item);}} onKeyDown={event=>{if(event.key==='Escape'&&!locked){event.preventDefault();cancelEdit(item.id);}}}><label htmlFor={idPrefix+'-name-'+item.id}>Новое название</label><input id={idPrefix+'-name-'+item.id} autoFocus onFocus={event=>event.currentTarget.select()} maxLength={SOUND_LIBRARY_LIMITS.nameLength} value={name} disabled={locked} onChange={event=>setName(event.target.value)}/><small>Исходный файл останется без изменений.</small><div><button type="submit" disabled={locked||!name.trim()||name.trim()===item.name}>Сохранить</button><button type="button" className="text-button" disabled={locked} onClick={()=>cancelEdit(item.id)}>Отмена</button></div></form>:<div className="sound-item-actions"><button type="button" disabled={locked||selected} aria-label={(selected?'Выбран звук ':'Выбрать звук ')+item.name} onClick={()=>void choose(item)}>{selected&&<Icon kind="check"/>}{selected?'Выбран':'Выбрать'}</button>{onLayer&&<button type="button" disabled={locked||selected||layered||layerIds.length>=3} aria-label={(layered?'Наложен звук: ':'Наложить звук: ')+item.name} title={selected?'Уже на основной дорожке':layered?'Уже на отдельной дорожке':layerIds.length>=3?'Можно наложить до трёх звуков':'Добавить отдельной дорожкой, не заменяя основной звук'} onClick={()=>{stopListening();onLayer(item);setMessage('Наложен звук: '+item.name);}}>{layered?'Наложен':'Наложить'}</button>}<button type="button" className={'text-button sound-listen'+(listening?' is-previewing':'')} disabled={locked} aria-label={(listening?'Остановить прослушивание: ':'Прослушать: ')+item.name} aria-pressed={listening} onClick={()=>void listen(item)}><Icon kind={listening?'stop':'play'}/>{listening?'Стоп':'Слушать'}</button><details onKeyDown={event=>{if(event.key==='Escape'){event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}}}><summary>Ещё<span className="sr-only">: {item.name}</span></summary><div className="sound-more"><button type="button" className="text-button" disabled={locked} onClick={event=>{closeMenu(event);setRenameId(item.id);setName(item.name);setDeleteId(null);}}>Переименовать</button><button type="button" className="text-button" disabled={locked} onClick={event=>{closeMenu(event);void download(item);}}>Скачать оригинал</button><button type="button" className="text-button sound-delete-action" disabled={locked} onClick={event=>{closeMenu(event);setDeleteId(item.id);setRenameId(null);}}>Удалить из библиотеки…</button></div></details></div>}
          {deleteId===item.id&&<div className="sound-confirm" role="group" aria-label={'Удаление звука '+item.name} onKeyDown={event=>{if(event.key==='Escape'&&!locked)cancelEdit(item.id);}}><strong>Удалить «{item.name}»?</strong><p>{layered?'Этот файл нужен звуковому слою. Если удалишь его, перед экспортом придётся вернуть файл в библиотеку или убрать слой.':'Только из библиотеки. Исходный файл и звук в текущем ролике останутся. Чтобы вернуть звук, добавь файл заново.'}</p><div><button type="button" autoFocus className="text-button" disabled={locked} onClick={()=>cancelEdit(item.id)}>Оставить</button><button type="button" className="sound-delete-confirm" disabled={locked} onClick={()=>void remove(item)}>Удалить звук</button></div></div>}
        </li>;
      })}</ul>
      {!visible.length&&<div className="sound-no-results"><strong>Ничего не найдено</strong><p>Попробуй часть названия или имя исходного файла.</p><button type="button" className="text-button" onClick={()=>setSearch('')}>Сбросить поиск</button></div>}
      </div>
      <div className="sound-storage-total"><span>{soundCountLabel(sounds.length)}</span><span>{soundSizeLabel(totalSize)} из 500 МБ</span></div>
    </>}
    {showRecorder&&<VoiceRecorder disabled={disabled||operation!==null||!ready||!active} onSave={saveRecording} onBusyChange={value=>{busy.current=value;setRecordingBusy(value);if(value){stopListening();document.querySelectorAll<HTMLMediaElement>('video,audio').forEach(media=>media.pause());}onBusyChange(value);}}/>}
    <details className="sound-storage-help"><summary>Где хранятся звуки?</summary><p>Только на этом устройстве и в этом браузере. На сервер они не отправляются и между устройствами не синхронизируются. Очистка данных сайта или приватный режим могут удалить библиотеку. Храни исходники отдельно; у каждого звука есть «Скачать оригинал».</p>{persisted?<p className="sound-persisted">Браузер разрешил постоянное хранение.</p>:canPersist&&<button type="button" disabled={locked} onClick={()=>void protect()}>Защитить от автоочистки</button>}</details>
  </section>;
}
