import {useEffect,useRef,useState} from 'react';
import {extractKuaishouLinks,importClip,importFromKuaishou} from './kuaishou-api';
import {cancelSimpleAudio} from './simple-audio';
import {KUAISHOU_AUDIO_DEFAULTS,prepareKuaishouAudio,probeKuaishouVideo,sourceVideoLabel} from './kuaishou-media';
import type {SimpleAudioSettings} from './simple-audio';
import SimpleAudioControls from './SimpleAudioControls';
import KuaishouDiscovery from './KuaishouDiscovery';
import {recordImported,type Candidate} from './discovery';
import type {Clip} from './metro-feed';
import type {Chosen} from './auto/runner';
import SoundLibrary from './SoundLibrary';
import type {SavedSound} from './sound-library';
import {clock,sizeLabel} from './project';
import {getVideoMetadata} from './analyze';
import {saveVideo} from './video-archive';
import './kuaishou.css';
import './ks-import-layout.css';
import {editorHandoff,retainedBytes,type AppliedSound,type SeparateTrack} from './kuaishou-handoff';

type Downloaded={
  id:string;file:File;original:File;url:string;originalUrl:string;previewError?:string;
  audioApplied:boolean;appliedSound:AppliedSound|null;audioSettings:SimpleAudioSettings;audioDraft:SimpleAudioSettings;
  warning:string;quality:string;duration:number;
};
type Props={active?:boolean;/** The whole edit in one go, from this exact video. */onAuto:(chosen:Chosen)=>void;onUseInEditor:(files:File[],separate?:SeparateTrack,reviewAt?:number)=>Promise<void>;onBusyChange:(busy:boolean)=>void};
const MAX_RETAINED_BYTES=600*1024**2;
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
function inspectLinks(text:string){
  if(!text.trim())return {links:[],issue:''};
  try{return {links:extractKuaishouLinks(text),issue:''};}
  catch(error){return {links:[],issue:messageOf(error)};}
}
function revokeResult(item:Downloaded){if(item.url!==item.originalUrl)URL.revokeObjectURL(item.url);URL.revokeObjectURL(item.originalUrl);}
function simpleStatus(message:string){
  if(message.startsWith('Loading'))return 'Готовлю обычную обработку громкости…';
  if(message.includes('Measuring')||message.includes('Checking'))return 'Проверяю громкость и запас до перегруза…';
  if(message.includes('Encoding'))return 'Делаю исходник тише и добавляю твой звук…';
  if(message.includes('Copying'))return 'Сохраняю звук, не перекодируя картинку…';
  if(message.startsWith('No original'))return 'В исходнике нет звука.';
  return message;
}
function audioNote(settings:SimpleAudioSettings,soundName:string|null){
  return `Исходный звук: ${Math.round(settings.originalVolume*100)}%. ${soundName?`Свой звук: «${soundName}», ${Math.round(settings.addedVolume*100)}%.`:'Без добавленной дорожки.'} Нейроочистка и разделение звука не используются.`;
}
export default function KuaishouPanel({active=true,onAuto,onUseInEditor,onBusyChange}:Props){
  const [text,setText]=useState(''),[manual,setManual]=useState(false),[pasteIssue,setPasteIssue]=useState('');
  const source=useRef<HTMLTextAreaElement>(null),discovery=useRef<HTMLDivElement>(null),audioOptions=useRef<HTMLDetailsElement>(null);
  const {links,issue}=inspectLinks(text);
  const [audio,setAudio]=useState<SimpleAudioSettings>({...KUAISHOU_AUDIO_DEFAULTS}),[ownSound,setOwnSound]=useState<AppliedSound|null>(null);
  const [busy,setBusy]=useState(false),[libraryBusy,setLibraryBusy]=useState(false),[progress,setProgress]=useState(0),[status,setStatus]=useState(''),[error,setError]=useState('');
  const [results,setResults]=useState<Downloaded[]>([]),[originalPreview,setOriginalPreview]=useState<string|null>(null),[soundTarget,setSoundTarget]=useState<string|null>(null);
  const controller=useRef<AbortController|null>(null),items=useRef(results),locked=useRef(false),mounted=useRef(true);
  const videoNodes=useRef(new Map<string,HTMLVideoElement>()),positions=useRef(new Map<string,{time:number;playing:boolean}>());
  const blocked=busy||libraryBusy;items.current=results;
  useEffect(()=>{onBusyChange(blocked);},[blocked,onBusyChange]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();cancelSimpleAudio();items.current.forEach(revokeResult);};},[]);
  useEffect(()=>{
    if(!active||!manual)pauseVideos();
    if(manual)discovery.current?.querySelectorAll('video').forEach(video=>video.pause());
  },[active,manual]);
  function updateSource(value:string){
    setText(value);setError('');setStatus('');setPasteIssue('');
  }
  function showSource(){
    setManual(true);
    requestAnimationFrame(()=>source.current?.focus());
  }
  useEffect(()=>{
    if(!active||blocked)return;
    function paste(event:ClipboardEvent){
      if(event.defaultPrevented||locked.current||!(event.target instanceof HTMLElement)||event.target.isContentEditable||event.target.closest('input,textarea,select,[role="textbox"]'))return;
      const incoming=inspectLinks(event.clipboardData?.getData('text/plain')||'');
      if(!incoming.links.length)return;
      event.preventDefault();
      updateSource([text.trimEnd(),...incoming.links].filter(Boolean).join('\n'));
      showSource();
    }
    document.addEventListener('paste',paste);
    return()=>document.removeEventListener('paste',paste);
  },[active,blocked,text]);
  async function readClipboard(){
    const input=source.current;
    if(!input)return;
    try{
      const value=await navigator.clipboard.readText();
      if(locked.current||input.value!==text||!input.getClientRects().length)return;
      const incoming=inspectLinks(value);
      if(!incoming.links.length)setPasteIssue(incoming.issue||'В буфере нет текста. Скопируй ссылку на ролик.');
      else updateSource([text.trimEnd(),...incoming.links].filter(Boolean).join('\n'));
    }catch{setPasteIssue('Нет доступа к буферу. Вставь ссылку прямо в поле.');}
    input.focus();
  }
  function remember(id:string){const v=videoNodes.current.get(id);if(v&&v.readyState>=1)positions.current.set(id,{time:v.currentTime,playing:!v.paused});}
  function restore(id:string,v:HTMLVideoElement){const p=positions.current.get(id);if(!p)return;positions.current.delete(id);v.currentTime=Math.max(0,Math.min(p.time,v.duration-.01));if(p.playing)void v.play().catch(()=>{});}
  function compare(id:string){if(originalPreview&&originalPreview!==id)remember(originalPreview);remember(id);setOriginalPreview(originalPreview===id?null:id);}
  function remove(id:string){videoNodes.current.delete(id);positions.current.delete(id);setSoundTarget(current=>current===id?null:current);setOriginalPreview(current=>current===id?null:current);setResults(current=>{const item=current.find(item=>item.id===id);if(item)revokeResult(item);return current.filter(item=>item.id!==id);});}
  function pauseVideos(except?:HTMLVideoElement){videoNodes.current.forEach(v=>{if(v!==except)v.pause();});}
  function previewFailed(id:string,src:string){positions.current.delete(id);setResults(current=>current.map(item=>item.id===id?{...item,previewError:src}:item));}
  const archivedVersions=useRef(new WeakSet<File>());
  async function keepResult(item:Downloaded){
    if(blocked||locked.current||archivedVersions.current.has(item.file))return;
    locked.current=true;setLibraryBusy(true);setError('');
    try{await saveVideo(item.file,item.file.name,item.duration);archivedVersions.current.add(item.file);setStatus('Ролик добавлен в «Мои видео».');
    }catch(e){setError('Не удалось сохранить в «Мои видео»: '+messageOf(e));}
    finally{locked.current=false;setLibraryBusy(false);}
  }
  function selectSound(file:File,sound:SavedSound){
    if(retainedBytes(items.current,file)>MAX_RETAINED_BYTES){setError('Для этого звука не хватает памяти вкладки. Скачай и убери готовые ролики.');return;}
    pauseVideos();setOwnSound({file,id:sound.id,name:sound.name,duration:sound.duration});setAudio(value=>({...value,addedStart:0}));
    if(soundTarget){setResults(current=>current.map(item=>item.id===soundTarget?{...item,audioDraft:{...item.audioDraft,addedStart:0}}:item));returnToResult(soundTarget);}
  }
  function renameSound(sound:SavedSound){setOwnSound(current=>current?.id===sound.id?{...current,name:sound.name}:current);}
  function begin(){if(locked.current||libraryBusy)return null;locked.current=true;pauseVideos();setBusy(true);setError('');setStatus('');setProgress(0);const abort=new AbortController();controller.current=abort;return abort;}
  function finish(){locked.current=false;controller.current=null;if(mounted.current)setBusy(false);}
  function stop(){controller.current?.abort();cancelSimpleAudio();}
  function check(abort:AbortController){if(abort.signal.aborted||!mounted.current)throw new DOMException('Отменено','AbortError');}
  function returnToResult(id:string){
    setSoundTarget(null);
    requestAnimationFrame(()=>{const result=document.getElementById('import-result-'+id),details=result?.querySelector<HTMLDetailsElement>('.result-simple-audio');if(details)details.open=true;result?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});result?.querySelector<HTMLButtonElement>('.result-audio-apply')?.focus({preventScroll:true});});
  }
  function openSoundLibrary(id:string){
    setSoundTarget(id);
    if(audioOptions.current)audioOptions.current.open=true;
    const library=document.getElementById('import-sound-library');
    library?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    library?.querySelector<HTMLButtonElement>('.sound-add')?.focus({preventScroll:true});
  }
  function queueDiscoveryLink(url:string){
    if(blocked||locked.current)return 'Дождись завершения текущей операции.';
    try{
      const next=[text.trimEnd(),url].filter(Boolean).join('\n');
      const links=extractKuaishouLinks(next);
      let before:string[]=[];try{before=extractKuaishouLinks(text);}catch{/* The existing text may be a note without links. */}
      if(before.length===links.length)return 'Эта ссылка уже есть в поле импорта.';
      updateSource(next);return 'Ссылка добавлена. Открой «По ссылке», чтобы начать загрузку.';
    }catch(e){return messageOf(e);}
  }
  async function loadPick(item:Candidate,report:(message:string,canStop:boolean,progress?:number)=>void){
    const abort=begin();
    if(!abort)throw new Error('Дождись завершения текущей операции.');
    try{
      const retained=retainedBytes(items.current,ownSound?.file);
      if(retained>=MAX_RETAINED_BYTES)throw new Error('Убери готовые ролики, чтобы освободить память.');
      const {file,duration}=await importClip(item,abort.signal,(...step)=>{if(!abort.signal.aborted)report(...step);});
      check(abort);
      if(retained+file.size>MAX_RETAINED_BYTES)throw new Error('Не хватает памяти. Убери готовые ролики и повтори.');
      report('Открываю монтаж…',false);
      const at=item.detectedAt??0;
      await onUseInEditor([file],undefined,at<duration?at:0);
      recordImported(item.url,item.title);
    }catch(error){
      if(abort.signal.aborted)throw new Error('Загрузка остановлена. Ролик остался в ленте.');
      throw error;
    }finally{finish();}
  }
  async function run(){
    if(!links.length||locked.current||libraryBusy)return;
    const abort=begin();if(!abort)return;
    setPasteIssue('');setStatus('Запрашиваю видео…');
    const sound=ownSound,settings={...audio};let finished=0;
    const failures:string[]=[],working=[...results];
    try{
      for(let index=0;index<links.length;index++){
        if(abort.signal.aborted)break;
        const part=(value:number,message:string)=>{if(mounted.current){setProgress(current=>Math.max(current,(index+value)/links.length));setStatus(`${index+1} / ${links.length}: ${message}`);}};
        const retained=retainedBytes(working,sound?.file);
        if(retained>=MAX_RETAINED_BYTES){failures.push('Вкладка хранит 600 МБ. Скачай и убери предыдущие ролики.');break;}
        try{
          const {file:original,job}=await importFromKuaishou(links[index],abort.signal,job=>part(job.progress*.8,job.message),{videoValidation:'caller'});check(abort);
          if(retained+original.size>MAX_RETAINED_BYTES)throw new Error('Недостаточно памяти. Скачай и убери предыдущие ролики.');
          part(.81,'Проверяю исходный MP4…');
          const meta=await probeKuaishouVideo(original,abort.signal);check(abort);
          let audioResult={file:original,settings:{...KUAISHOU_AUDIO_DEFAULTS},sound:null as AppliedSound|null};
          let warning='Исходный звук не изменён.';
          try{
            const mixed=await prepareKuaishouAudio(original,settings,sound,{signal:abort.signal,onProgress:step=>part(.82+.17*step.progress,simpleStatus(step.message))});check(abort);
            if(mixed.file!==original&&retained+original.size+mixed.file.size>MAX_RETAINED_BYTES)throw new Error('Не хватает памяти для отдельной версии со звуком.');
            audioResult=mixed;if(mixed.file!==original)warning=audioNote(mixed.settings,mixed.sound?.name||null);
          }catch(error){
            if(!mounted.current)throw error;
            warning=abort.signal.aborted?'Обработка звука остановлена. Исходник сохранён.':'Звук не изменён: '+messageOf(error);
            if(!abort.signal.aborted)failures.push(`Ссылка ${index+1}: ${warning}`);
          }
          const {file,settings:audioSettings,sound:appliedSound}=audioResult;
          const originalUrl=URL.createObjectURL(original),url=file===original?originalUrl:URL.createObjectURL(file);
          const item:Downloaded={id:crypto.randomUUID(),file,original,url,originalUrl,audioApplied:file!==original,appliedSound,audioSettings,
            audioDraft:{...settings},warning,quality:sourceVideoLabel(meta),duration:meta.duration};
          working.push(item);
          try{recordImported(links[index],job.title);}catch{/* History storage must not interrupt a successful import. */}
          setResults(current=>[item,...current]);finished++;part(1,'Файл готов.');
        }catch(error){if(abort.signal.aborted)break;failures.push(`Ссылка ${index+1}: ${messageOf(error)}`);}
      }
      if(!mounted.current)return;
      if(abort.signal.aborted){setProgress(0);setStatus(`Остановлено. Готовых файлов: ${finished}.`);}
      else if(finished){setProgress(1);setStatus(failures.length?`Сохранено ${finished} из ${links.length}. Проверь предупреждения.`:`Готово: ${finished} из ${links.length}.`);}
      else{setProgress(0);setStatus('Видео не получено. Причина ниже.');}
      if(failures.length)setError(failures.join('\n'));
    }finally{finish();}
  }
  async function applyAudio(item:Downloaded){
    const abort=begin();if(!abort)return;
    try{
      const output=await prepareKuaishouAudio(item.original,item.audioDraft,ownSound,{signal:abort.signal,onProgress:step=>{if(mounted.current){setProgress(step.progress);setStatus(simpleStatus(step.message));}}});check(abort);
      const {file,settings:audioSettings,sound:appliedSound}=output,audioApplied=file!==item.original;
      const updated={...item,file,audioApplied,appliedSound,audioSettings,audioDraft:{...audioSettings},previewError:undefined,
        warning:audioApplied?audioNote(audioSettings,appliedSound?.name||null):'Исходный звук не изменён.'};
      if(retainedBytes(items.current.map(other=>other.id===item.id?updated:other),ownSound?.file)>MAX_RETAINED_BYTES)throw new Error('Недостаточно памяти. Убери остальные ролики.');
      const url=audioApplied?URL.createObjectURL(file):item.originalUrl;
      const shownUrl=originalPreview===item.id?item.originalUrl:item.url;
      if(url!==shownUrl)remember(item.id);
      if(item.url!==item.originalUrl)URL.revokeObjectURL(item.url);
      setResults(current=>current.map(other=>other.id===item.id?{...updated,url}:other));setOriginalPreview(current=>current===item.id?null:current);setProgress(1);
      setStatus(audioApplied?'Звук обновлён. Картинка не пережималась.':'Восстановлен исходный звук.');
    }catch(error){if(mounted.current){setError(abort.signal.aborted?'Изменение звука отменено. Предыдущий файл сохранён.':messageOf(error));setProgress(0);}}
    finally{finish();}
  }
  async function openEditor(chosen:Downloaded[]){
    const abort=begin();if(!abort)return;
    try{
      const {files,separate}=editorHandoff(chosen);
      setStatus('Проверяю, поддерживает ли браузер видео…');
      for(const file of files){
        try{await getVideoMetadata(file,abort.signal);check(abort);}
        catch{check(abort);throw new Error(`Браузер не смог открыть «${file.name}». Файл доступен для скачивания; попробуй открыть его в другом браузере или плеере.`);}
      }
      await onUseInEditor(files,separate);
    }catch(error){if(mounted.current)setError(abort.signal.aborted?'Открытие отменено.':messageOf(error));}
    finally{if(mounted.current)setStatus('');finish();}
  }
  return <section className="kuaishou-panel" data-mode={manual?'link':'feed'} aria-labelledby="kuaishou-title">
    <div className="ks-workspace-head">
      <h1 id="kuaishou-title">Kuaishou</h1>
      <div className="ks-mode" role="group" aria-label="Способ импорта">
        <button aria-controls="ks-search" aria-pressed={!manual} disabled={blocked} onClick={()=>setManual(false)}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="m10 9 5 3-5 3zM7 2h10M7 22h10"/></svg>Лента
        </button>
        <button aria-controls="ks-manual" aria-pressed={manual} disabled={blocked} onClick={showSource}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 14a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M15 10a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2"/></svg>По ссылке
          {links.length>0&&<small aria-label={`Ссылок: ${links.length}`}>{links.length}</small>}
        </button>
      </div>
    </div>
    <div id="ks-search" ref={discovery} hidden={manual}>
      <KuaishouDiscovery active={active} visible={!manual} disabled={blocked} onQueue={queueDiscoveryLink} onAuto={(clip:Clip)=>onAuto({clip})} onLoad={loadPick} onStop={stop}/>
    </div>
    <div id="ks-manual" className="ks-manual" hidden={!manual}>
    <div className="import-form">
      <section className="ks-entry" aria-labelledby="import-source-title">
        <div className="ks-entry-head">
          <div><h2 id="import-source-title"><label htmlFor="kuaishou-links">Вставь ссылки</label></h2>
            <p id="import-links-note">Можно вставить весь текст из «Поделиться». До 10 публичных роликов за раз.</p>
          </div>
          <div className="ks-entry-tools">
            {text&&<button disabled={blocked} onClick={()=>{updateSource('');source.current?.focus();}}>Очистить</button>}
            <button disabled={blocked} onClick={()=>void readClipboard()}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="8" y="2" width="8" height="5" rx="2"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M9 12h6m-6 4h4"/></svg>Вставить из буфера
            </button>
          </div>
        </div>
        <textarea ref={source} id="kuaishou-links" aria-describedby="import-links-note ks-entry-feedback" aria-invalid={!!issue} value={text} onChange={event=>updateSource(event.target.value)} disabled={blocked} placeholder="https://v.kuaishou.com/…" rows={3} spellCheck={false} autoCapitalize="off" autoCorrect="off"/>
        <p id="ks-entry-feedback" role="status" className="ks-entry-hint" data-recognized={links.length>0} data-invalid={!!(issue||pasteIssue)}>
          {pasteIssue||issue||(links.length?`Распознано ссылок: ${links.length} из 10. Повторы не учитываются.`:'Каждую ссылку вставляй с новой строки.')}
        </p>
      </section>
      <details className="ks-audio-options" ref={audioOptions}>
        <summary><svg className="ks-cue" style={{display:'var(--ks-cues, none)'}} aria-hidden="true" viewBox="0 0 24 24"><path d="M3 10v4m4-8v12m5-16v20m5-15v10m4-8v6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>Настроить звук<small>{ownSound?.name||`Оригинал ${Math.round(audio.originalVolume*100)}%`}</small></summary>
        <div className="import-audio-layout"><div className="import-audio-settings">
          <SimpleAudioControls value={audio} onChange={setAudio} disabled={blocked} hasSound={!!ownSound} soundDuration={ownSound?.duration}/>
          {ownSound&&<div className="import-sound-selected"><div><span>Выбранный звук</span><strong>{ownSound.name}</strong></div><button className="text-button" disabled={blocked} onClick={()=>{setOwnSound(null);setAudio(current=>({...current,addedStart:0}));}}>Убрать звук</button></div>}
        </div><aside className="import-sounds" id="import-sound-library">{soundTarget&&<div className="import-sound-return" role="status"><p>Выбери звук для готового ролика. Он заменится только после «Применить».</p><button className="text-button" onClick={()=>returnToResult(soundTarget)}>Вернуться к ролику</button></div>}<SoundLibrary idPrefix="import-sounds" addLabel="Добавить свой звук" selectionLabel="Выбран" showRecorder={false} disabled={busy} active={active&&manual} selectedId={ownSound?.id||null} currentName={ownSound?.name||null} onSelect={selectSound} onRename={renameSound} onBusyChange={setLibraryBusy} onListen={pauseVideos}/></aside></div>
      </details>
      <div className="import-submit">
        <div><button className="primary" onClick={()=>void run()} disabled={blocked||!links.length}>Загрузить в лучшем качестве</button>
          {busy&&<button className="import-stop" onClick={stop}>Остановить обработку</button>}
        </div>
        <p>MP4 без перекодирования видео. Звук обрабатывается на устройстве.</p>
      </div>
      {(busy||status)&&<div className="import-progress" role="status">
        <p>{status||'Подготовка…'}{busy&&progress>0&&<strong>{Math.round(progress*100)}%</strong>}</p>
        {busy&&<progress max="1" value={progress||undefined} aria-label="Обработка ссылок"/>}
      </div>}
      {error&&<div className="import-error" role="alert"><strong>Что не получилось</strong>{error.includes('\n')?<ul>{error.split('\n').map((line,index)=><li key={index}>{line}</li>)}</ul>:<p>{error}</p>}{results.length>0&&<span>Уже готовые файлы остаются ниже.</span>}</div>}
    </div>
    {results.length>0&&<div className="import-results"><div className="import-results-title"><div><h2>Готовые ролики</h2><p>{results.length} в этой вкладке · {sizeLabel(retainedBytes(results,ownSound?.file))} из 600 МБ. Скачай нужное перед закрытием.</p></div><div className="import-results-tools"><button disabled={blocked} onClick={()=>void openEditor([...results].reverse())}>Всю партию в редактор</button><button className="text-button" disabled={blocked} onClick={()=>{results.forEach(revokeResult);positions.current.clear();setResults([]);setOriginalPreview(null);setSoundTarget(null);}}>Очистить список</button></div></div>
      {results.map(item=>{
        const showingOriginal=originalPreview===item.id,src=showingOriginal?item.originalUrl:item.url;
        return <article className="import-result" id={'import-result-'+item.id} key={item.id}><div className="import-result-preview">
          <div className="import-preview-label">{showingOriginal||!item.audioApplied?'Как в Kuaishou':'С настроенным звуком'}</div>
          <video ref={node=>{if(node)videoNodes.current.set(item.id,node);else videoNodes.current.delete(item.id);}} src={src} controls playsInline preload={positions.current.has(item.id)?'metadata':'none'} aria-label={showingOriginal?'Просмотр оригинала':'Просмотр готового ролика'} onLoadedMetadata={event=>restore(item.id,event.currentTarget)} onPlay={event=>pauseVideos(event.currentTarget)} onError={()=>previewFailed(item.id,src)}/>
          {item.previewError===src&&<p className="import-preview-error" role="status">Браузер не смог показать видео. Скачай файл и открой его в плеере.</p>}
          {item.audioApplied&&<button className="import-compare" aria-pressed={showingOriginal} disabled={blocked} onClick={()=>compare(item.id)}>{showingOriginal?'Вернуться к результату':'Послушать исходный звук'}</button>}
        </div><div className="import-result-copy">
          <div className="import-result-badges"><span className="import-result-badge original">Картинка без перекодирования</span><span className={'import-result-badge '+(item.audioApplied?'processed':'original')}>{item.audioApplied?item.appliedSound?'Добавлен свой звук':'Громкость настроена':'Звук не изменён'}</span></div>
          <h3 title={item.file.name}>{item.file.name}</h3><div className="import-file-facts"><span>{item.quality}</span><span>{clock(item.duration)} · целиком</span><span>{sizeLabel(item.file.size)}</span></div><p className="audio-applied">{item.warning}</p>
          <details className="result-simple-audio"><summary>Изменить звук этого ролика</summary><div className="result-audio-content"><p className="result-audio-selection">{ownSound?<>После применения: <strong>{ownSound.name}</strong></>:'После применения: без добавленной дорожки.'}</p><button className="text-button" disabled={blocked} onClick={()=>openSoundLibrary(item.id)}>{ownSound?'Сменить звук в библиотеке':'Выбрать звук в библиотеке'}</button><SimpleAudioControls value={item.audioDraft} hasSound={!!ownSound} soundDuration={ownSound?.duration} disabled={blocked} onChange={value=>setResults(current=>current.map(other=>other.id===item.id?{...other,audioDraft:value}:other))}/><button className="result-audio-apply" disabled={blocked} onClick={()=>void applyAudio(item)}>Применить только к этому ролику</button><p>Звук берётся из оригинала. Картинка не меняется.</p></div></details>
          <div className="import-result-actions"><a className="export-button" href={item.url} download={item.file.name}>Скачать MP4</a><button disabled={blocked||archivedVersions.current.has(item.file)} onClick={()=>void keepResult(item)}>{archivedVersions.current.has(item.file)?'В «Моих видео»':'В «Мои видео»'}</button><button disabled={blocked} title="Готовый ролик с твоей озвучкой одной кнопкой" onClick={()=>onAuto({file:item.original})}>Смонтировать</button><button disabled={blocked} onClick={()=>void openEditor([item])}>Открыть в редакторе</button></div>
          <div className="import-result-secondary">{item.audioApplied&&<a className="text-link" href={item.originalUrl} download={item.original.name}>Скачать оригинал без изменений</a>}<button className="text-button import-remove" disabled={blocked} onClick={()=>remove(item.id)}>Убрать из вкладки</button></div>
        </div></article>;
      })}
    </div>}
    </div>
    <p className="import-bottom-note">Публикуй только свои ролики или видео, на которые у тебя есть разрешение автора.</p>
  </section>;
}
