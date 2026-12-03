import {useEffect,useRef,useState} from 'react';
import {extractKuaishouLinks,importFromKuaishou} from './kuaishou-api';
import {mixSimpleAudio,cancelSimpleAudio,DEFAULT_SIMPLE_AUDIO} from './simple-audio';
import type {SimpleAudioSettings} from './simple-audio';
import SimpleAudioControls from './SimpleAudioControls';
import SoundLibrary from './SoundLibrary';
import type {SavedSound} from './sound-library';
import {prepareTikTokDownload} from './kuaishou-tiktok';
import type {TaskProgress} from './contracts';
import {convertVideoQuality,cancelVideoQuality} from './video-quality';
import type {QualityFormat} from './video-quality';
import {clock,sizeLabel} from './project';
import {getVideoMetadata} from './analyze';
import {saveVideo} from './video-archive';
import './kuaishou.css';
import './quality-controls.css';

import {editorHandoff,retainedBytes,type AppliedSound,type SeparateTrack} from './kuaishou-handoff';
type DownloadFormat=QualityFormat|'tiktok';
type RenderFormat=Exclude<DownloadFormat,'original'>;
const formatTitle={tiktok:'TikTok', '1080p60':'1080p / 60 fps', original:'Как в источнике'};
type Downloaded={
  id:string;name:string;file:File;editFile:File;original:File;url:string;originalUrl:string;editUrl:string;
  audioApplied:boolean;appliedSound:AppliedSound|null;embeddedSound:boolean;soundName:string|null;audioSettings:SimpleAudioSettings;audioDraft:SimpleAudioSettings;
  warning:string;quality:string;sourceQuality:string;qualityNote:string;delivery:'source'|'1080p60'|'tiktok'|'failed';requested:DownloadFormat;duration?:number;
};
type Props={active?:boolean;onUseInEditor:(files:File[],quality?:QualityFormat,embeddedSound?:boolean,audioAdjusted?:boolean,separate?:SeparateTrack)=>Promise<void>;onBusyChange:(busy:boolean)=>void};
const MAX_RETAINED_BYTES=600*1024**2;
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
function upgradeOptions(item:Downloaded):RenderFormat[]{
  if(item.delivery==='source')return ['tiktok','1080p60'];
  if(item.delivery==='failed'&&item.requested!=='original')return [item.requested];
  return [];
}
function revokeResult(item:Downloaded){new Set([item.url,item.originalUrl,item.editUrl]).forEach(url=>URL.revokeObjectURL(url));}
function qualityFields(output:Awaited<ReturnType<typeof convertVideoQuality>>){
  if(!Number.isFinite(output.fps)||Math.abs(output.fps-60)>.01||Math.min(output.width,output.height)!==1080)throw new Error('Готовый файл не прошёл проверку 1080p / 60 fps.');
  const fps=output.sourceFps===null?'частота не определена':`${Number(output.sourceFps.toFixed(2))} fps`;
  const notes:string[]=[];
  if(output.upscaled)notes.push('Размер увеличен: утраченная детализация исходника не восстановлена.');
  if(output.duplicatedFrames)notes.push('Для 60 fps повторяются кадры: это не новые кадры движения.');
  return {file:output.file,name:output.file.name,quality:`1080p · ${output.width}×${output.height} · 60 fps`,
    sourceQuality:`${output.sourceWidth}×${output.sourceHeight} · ${fps}`,qualityNote:notes.join(' ')||'Пропорции и полный кадр сохранены.',delivery:'1080p60' as const,duration:output.duration};
}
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
export default function KuaishouPanel({active=true,onUseInEditor,onBusyChange}:Props){
  const [text,setText]=useState(''),[qualityFormat,setQualityFormat]=useState<DownloadFormat>('tiktok');
  const [audio,setAudio]=useState<SimpleAudioSettings>({...DEFAULT_SIMPLE_AUDIO}),[ownSound,setOwnSound]=useState<AppliedSound|null>(null);
  const [busy,setBusy]=useState(false),[libraryBusy,setLibraryBusy]=useState(false),[progress,setProgress]=useState(0),[status,setStatus]=useState(''),[error,setError]=useState('');
  const [results,setResults]=useState<Downloaded[]>([]),[originalPreview,setOriginalPreview]=useState<string|null>(null),[soundTarget,setSoundTarget]=useState<string|null>(null);
  const controller=useRef<AbortController|null>(null),items=useRef(results),locked=useRef(false),mounted=useRef(true);
  const videoNodes=useRef(new Map<string,HTMLVideoElement>()),positions=useRef(new Map<string,{time:number;playing:boolean}>());
  const blocked=busy||libraryBusy;items.current=results;
  useEffect(()=>{onBusyChange(blocked);},[blocked,onBusyChange]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();cancelSimpleAudio();cancelVideoQuality();items.current.forEach(revokeResult);};},[]);
  function remember(id:string){const v=videoNodes.current.get(id);if(v)positions.current.set(id,{time:v.currentTime,playing:!v.paused});}
  function restore(id:string,v:HTMLVideoElement){const p=positions.current.get(id);if(!p)return;positions.current.delete(id);v.currentTime=Math.max(0,Math.min(p.time,v.duration-.01));if(p.playing)void v.play().catch(()=>{});}
  function compare(id:string){remember(id);setOriginalPreview(originalPreview===id?null:id);}
  function remove(id:string){videoNodes.current.delete(id);positions.current.delete(id);setSoundTarget(current=>current===id?null:current);setResults(current=>{const item=current.find(item=>item.id===id);if(item)revokeResult(item);return current.filter(item=>item.id!==id);});}
  function pauseVideos(){videoNodes.current.forEach(v=>v.pause());}
  const archivedVersions=useRef(new WeakSet<File>());
  async function keepResult(item:Downloaded){
    if(blocked||locked.current||archivedVersions.current.has(item.file))return;
    locked.current=true;setLibraryBusy(true);setError('');
    try{const duration=item.duration??(await getVideoMetadata(item.file)).duration;
      await saveVideo(item.file,item.name,duration);archivedVersions.current.add(item.file);setStatus('Ролик добавлен в «Мои видео».');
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
  function stop(){controller.current?.abort();cancelSimpleAudio();cancelVideoQuality();}
  function check(abort:AbortController){if(abort.signal.aborted||!mounted.current)throw new DOMException('Отменено','AbortError');}
  async function prepare1080(file:File,abort:AbortController,report:(state:{progress:number;message:string})=>void){
    const output=await convertVideoQuality(file,{signal:abort.signal,onProgress:report});check(abort);
    const fields=qualityFields(output);let editFile=file;
    try{await getVideoMetadata(file,abort.signal);}catch{check(abort);editFile=fields.file;}
    return {...fields,editFile};
  }
  function prepareDelivery(format:RenderFormat,file:File,abort:AbortController,report:(step:TaskProgress)=>void){
    return format==='tiktok'?prepareTikTokDownload(file,abort.signal,report):prepare1080(file,abort,report);
  }
  function returnToResult(id:string){
    setSoundTarget(null);
    requestAnimationFrame(()=>{const result=document.getElementById('import-result-'+id),details=result?.querySelector<HTMLDetailsElement>('.result-simple-audio');if(details)details.open=true;result?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});result?.querySelector<HTMLButtonElement>('.result-audio-apply')?.focus({preventScroll:true});});
  }
  function openSoundLibrary(id:string){
    setSoundTarget(id);
    const library=document.getElementById('import-sound-library');
    library?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    library?.querySelector<HTMLButtonElement>('.sound-add')?.focus({preventScroll:true});
  }
  async function run(){
    if(locked.current||libraryBusy)return;setError('');setStatus('');setProgress(0);let links:string[];
    try{links=extractKuaishouLinks(text);}catch(error){setError(messageOf(error));return;}
    const abort=begin();if(!abort)return;
    const wantsHD=qualityFormat!=='original',sound=ownSound,settings={...audio};let finished=0,hdReady=0;
    let keptAfterStop=false;
    const mixShare=qualityFormat==='tiktok' ? .1 : .35;
    const renderStart=.2+mixShare;
    const failures:string[]=[],working=[...results];
    try{
      for(let index=0;index<links.length;index++){
        if(abort.signal.aborted)break;
        const part=(value:number,message:string)=>{if(mounted.current){setProgress(current=>Math.max(current,(index+value)/links.length));setStatus(`${index+1} / ${links.length}: ${message}`);}};
        if(retainedBytes(working,sound?.file)>=MAX_RETAINED_BYTES){failures.push('Вкладка хранит 600 МБ. Скачай и убери предыдущие ролики.');break;}
        try{
          const downloaded=await importFromKuaishou(links[index],abort.signal,job=>part(job.progress*.2,job.message),{videoValidation:wantsHD?'encoder':'browser'});check(abort);
          if(retainedBytes(working,sound?.file)+downloaded.file.size*2>MAX_RETAINED_BYTES)throw new Error('Недостаточно памяти. Скачай и убери предыдущие ролики.');
          let file=downloaded.file,duration=downloaded.metadata?.duration,audioApplied=false,appliedSettings=settings,warning='Исходный звук не изменён.';
          try{
            const mixed=await mixSimpleAudio(file,{settings,sound:sound?.file,signal:abort.signal,onProgress:step=>part(.2+step.progress*(wantsHD ? mixShare : .79),simpleStatus(step.message))});check(abort);
            file=mixed.file;duration=mixed.duration;audioApplied=true;appliedSettings=mixed.settings;warning=audioNote(mixed.settings,sound?.name||null);
          }catch(error){check(abort);warning='Громкость не изменена: '+messageOf(error);failures.push(`Ссылка ${index+1}: ${warning}`);}
          let editFile=file;
          const meta=downloaded.metadata;
          let quality=meta?`${Math.min(meta.width,meta.height)}p · ${meta.width}×${meta.height}`:downloaded.job.quality||'По источнику',sourceQuality=quality;
          let qualityNote='Картинка сохранена без перекодирования.',delivery:Downloaded['delivery']='source';
          if(wantsHD){
            try{
              if(qualityFormat==='tiktok'&&!audioApplied)throw new Error('Сначала примени настройки звука к этому ролику.');
              const fields=await prepareDelivery(qualityFormat,editFile,abort,step=>part(renderStart+(.99-renderStart)*step.progress,step.message));check(abort);editFile=fields.editFile;file=fields.file;quality=fields.quality;sourceQuality=fields.sourceQuality;qualityNote=fields.qualityNote;delivery=fields.delivery;duration=fields.duration;}
            catch(error){
              if(!mounted.current)throw error;
              delivery='failed';
              if(abort.signal.aborted){keptAfterStop=true;qualityNote='Экспорт остановлен. Исходник и уже подготовленный звук доступны ниже.';}
              else {qualityNote=`${formatTitle[qualityFormat]} не подготовлен: `+messageOf(error);failures.push(`Ссылка ${index+1}: ${qualityNote}`);}
            }
          }
          if(!keptAfterStop)check(abort);
          if(retainedBytes([...working,{file,editFile,original:downloaded.file}],sound?.file)>MAX_RETAINED_BYTES)throw new Error('Готовый файл превысил бюджет памяти. Скачай и убери предыдущие ролики.');
          const url=URL.createObjectURL(file),originalUrl=file===downloaded.file?url:URL.createObjectURL(downloaded.file);
          const editUrl=editFile===file?url:editFile===downloaded.file?originalUrl:URL.createObjectURL(editFile);
          const item:Downloaded={id:crypto.randomUUID(),name:file.name,file,editFile,original:downloaded.file,url,originalUrl,editUrl,audioApplied,appliedSound:audioApplied?sound:null,embeddedSound:audioApplied&&!!sound,soundName:audioApplied?sound?.name||null:null,audioSettings:appliedSettings,audioDraft:{...appliedSettings},warning,quality,sourceQuality,qualityNote,delivery,requested:qualityFormat,duration};
          working.push(item);setResults(current=>[item,...current]);finished++;if(delivery===qualityFormat)hdReady++;part(1,delivery==='failed'?'Сохранён файл без конвертации.':'Файл готов.');
        }catch(error){if(abort.signal.aborted)break;failures.push(`Ссылка ${index+1}: ${messageOf(error)}`);}
      }
      if(!mounted.current)return;
      if(abort.signal.aborted){setProgress(0);setStatus(keptAfterStop?'Экспорт остановлен. Ролик можно скачать или обработать повторно из карточки ниже.':`Остановлено. Готовых файлов: ${finished}.`);}
      else if(finished&&wantsHD&&hdReady<finished){setProgress(hdReady?1:0);setStatus(`${formatTitle[qualityFormat]} готово: ${hdReady} из ${links.length}. Исходники сохранены; причины ниже.`);}
      else if(finished){setProgress(1);setStatus(failures.length?`Сохранено ${finished} из ${links.length}. Проверь предупреждения.`:`Готово: ${finished} из ${links.length}.`);}
      else{setProgress(0);setStatus('Видео не получено. Причина ниже.');}
      if(failures.length)setError(failures.join('\n'));
    }finally{finish();}
  }
  async function upgrade(item:Downloaded,format:RenderFormat){
    // A failed audio mix has no pre-profile master yet; retry both stages once.
    if(format==='tiktok'&&!item.audioApplied){await applyAudio(item,format);return;}
    const abort=begin();if(!abort)return;
    try{
      const fields=await prepareDelivery(format,item.editFile,abort,step=>{if(mounted.current){setProgress(step.progress);setStatus(step.message);}});check(abort);
      const updated={...item,...fields,requested:format};
      if(retainedBytes(items.current.map(other=>other.id===item.id?updated:other),ownSound?.file)>MAX_RETAINED_BYTES)throw new Error('Недостаточно памяти. Убери остальные ролики.');
      const url=URL.createObjectURL(fields.file),editUrl=fields.editFile===fields.file?url:fields.editFile===item.editFile?item.editUrl:URL.createObjectURL(fields.editFile);
      const keep=new Set([url,editUrl,item.originalUrl]);new Set([item.url,item.editUrl,item.originalUrl]).forEach(old=>{if(!keep.has(old))URL.revokeObjectURL(old);});
      setResults(current=>current.map(other=>other.id===item.id?{...updated,url,editUrl}:other));setProgress(1);setStatus(`Файл ${formatTitle[format]} готов.`);
    }catch(error){if(mounted.current){setError(abort.signal.aborted?'Конвертация отменена. Исходник сохранён.':messageOf(error));setProgress(0);}}
    finally{finish();}
  }
  async function applyAudio(item:Downloaded,format=item.requested){
    const abort=begin();if(!abort)return;const sound=ownSound;
    try{
      const output=await mixSimpleAudio(item.original,{settings:{...item.audioDraft},sound:sound?.file,extraFile:item.delivery==='1080p60'?item.file:undefined,signal:abort.signal,onProgress:step=>{if(mounted.current){setProgress(step.progress*(format==='tiktok' ? .35 : 1));setStatus(simpleStatus(step.message));}}});check(abort);
      const profile=format==='tiktok'?await prepareTikTokDownload(output.file,abort.signal,step=>{if(mounted.current){setProgress(.35+.65*step.progress);setStatus(step.message);}}):null;check(abort);
      const file=profile?.file??(item.delivery==='1080p60'?output.extraFile:output.file);if(!file)throw new Error('HD-файл не обновлён. Предыдущая версия сохранена.');
      const editFile=profile?.editFile??(item.delivery==='1080p60'&&item.editFile===item.file?file:output.file);
      const updated={...item,...profile,requested:format,file,editFile,name:profile?.name??file.name,audioApplied:true,appliedSound:sound,embeddedSound:!!sound,soundName:sound?.name||null,audioSettings:output.settings,audioDraft:{...output.settings},warning:audioNote(output.settings,sound?.name||null)};
      if(retainedBytes(items.current.map(other=>other.id===item.id?updated:other),sound?.file)>MAX_RETAINED_BYTES)throw new Error('Недостаточно памяти. Убери остальные ролики.');
      const url=URL.createObjectURL(file),editUrl=file===editFile?url:URL.createObjectURL(editFile);
      remember(item.id);const keep=new Set([url,editUrl,item.originalUrl]);new Set([item.url,item.editUrl,item.originalUrl]).forEach(old=>{if(!keep.has(old))URL.revokeObjectURL(old);});
      setResults(current=>current.map(other=>other.id===item.id?{...updated,url,editUrl}:other));setOriginalPreview(current=>current===item.id?null:current);setProgress(1);setStatus(profile?'Версия для TikTok готова с новым звуком.':'Громкость и свой звук применены. Картинка не пережималась.');
    }catch(error){if(mounted.current){setError(abort.signal.aborted?'Изменение звука отменено. Предыдущий файл сохранён.':messageOf(error));setProgress(0);}}
    finally{finish();}
  }
  async function openEditor(chosen:Downloaded[]){
    const abort=begin();if(!abort)return;
    try{
      const {files,separate,audioAdjusted}=editorHandoff(chosen);
      if(separate){
        setStatus('Проверяю оригиналы для раздельного монтажа…');
        for(const original of files){
          try{await getVideoMetadata(original,abort.signal);check(abort);}
          catch{check(abort);throw new Error(`Браузер не читает оригинал «${original.name}». Для раздельного монтажа скачай оригинал без изменений, преобразуй его в MP4 H.264 с исходным звуком и добавь свою дорожку в редакторе. Готовый файл для скачивания сохранён.`);}
        }
      }
      await onUseInEditor(files,chosen.some(item=>item.delivery==='1080p60')?'1080p60':'original',false,audioAdjusted,separate);
    }catch(error){if(mounted.current)setError(abort.signal.aborted?'Открытие отменено.':messageOf(error));}
    finally{if(mounted.current)setStatus('');finish();}
  }
  return <section className="kuaishou-panel" aria-labelledby="kuaishou-title">
    <div className="kuaishou-heading"><div><h1 id="kuaishou-title">Геймплей из Kuaishou.</h1><p>Вставь ссылку, настрой звук и скачай видео целиком. Без нарезки и нейроочистки.</p></div><span className="import-privacy">Обработка видео и звука<br/><strong>на твоём устройстве</strong></span></div>
    <div className="import-form">
      <section className="import-step import-source" aria-labelledby="import-source-title"><div className="import-step-heading"><span aria-hidden="true">1</span><div><h2 id="import-source-title"><label htmlFor="kuaishou-links">Вставь ссылки</label></h2><p id="import-links-note">Можно весь текст из «Поделиться». До 10 публичных роликов за раз.</p></div></div>
        <textarea id="kuaishou-links" aria-describedby="import-links-note" value={text} onChange={event=>setText(event.target.value)} disabled={blocked} placeholder={'https://v.kuaishou.com/…\nЕщё одну ссылку — с новой строки'} rows={3} spellCheck={false} autoCapitalize="off" autoCorrect="off"/>
      </section>
      <section className="import-step import-audio" aria-labelledby="import-audio-title"><div className="import-step-heading"><span aria-hidden="true">2</span><div><h2 id="import-audio-title">Настрой звук</h2><p>Эти настройки применятся к следующей загрузке. Свою дорожку добавлять необязательно.</p></div></div>
        <div className="import-audio-layout"><div className="import-audio-settings">
          <SimpleAudioControls value={audio} onChange={setAudio} disabled={blocked} hasSound={!!ownSound} soundDuration={ownSound?.duration}/>
          {ownSound&&<div className="import-sound-selected"><div><span>Выбранный звук</span><strong>{ownSound.name}</strong></div><button className="text-button" disabled={blocked} onClick={()=>{setOwnSound(null);setAudio(current=>({...current,addedStart:0}));}}>Убрать звук</button></div>}
        </div><aside className="import-sounds" id="import-sound-library">{soundTarget&&<div className="import-sound-return" role="status"><p>Выбери звук для готового ролика. Он заменится только после «Применить».</p><button className="text-button" onClick={()=>returnToResult(soundTarget)}>Вернуться к ролику</button></div>}<SoundLibrary idPrefix="import-sounds" addLabel="Добавить свой звук" selectionLabel="Выбран" showRecorder={false} disabled={busy} active={active} selectedId={ownSound?.id||null} currentName={ownSound?.name||null} onSelect={selectSound} onRename={renameSound} onBusyChange={setLibraryBusy} onListen={pauseVideos}/></aside></div>
      </section>
      <section className="import-step import-delivery" aria-labelledby="import-delivery-title"><div className="import-step-heading"><span aria-hidden="true">3</span><div><h2 id="import-delivery-title">Выбери качество</h2><p>Формат применится ко всем ссылкам. Оригинал можно скачать отдельно без изменений.</p></div></div>
      <fieldset className="import-quality" disabled={blocked}><legend className="sr-only">Качество скачивания</legend>
        <label className={qualityFormat==='tiktok'?'quality-choice selected':'quality-choice'}><input type="radio" name="delivery-quality" value="tiktok" checked={qualityFormat==='tiktok'} onChange={()=>setQualityFormat('tiktok')}/><span><strong>Для TikTok</strong><small>Вертикальный MP4 · 1080×1920 · 60 fps</small></span></label>
        <label className={qualityFormat==='1080p60'?'quality-choice selected':'quality-choice'}><input type="radio" name="delivery-quality" value="1080p60" checked={qualityFormat==='1080p60'} onChange={()=>setQualityFormat('1080p60')}/><span><strong>1080p / 60 fps</strong><small>MP4 · полный кадр и вся длина</small></span></label>
        <label className={qualityFormat==='original'?'quality-choice selected':'quality-choice'}><input type="radio" name="delivery-quality" value="original" checked={qualityFormat==='original'} onChange={()=>setQualityFormat('original')}/><span><strong>Как в источнике</strong><small>Картинка без перекодирования · звук по настройкам выше</small></span></label>
      </fieldset>
      <p className="quality-honesty">1080p — размер готового файла, не обещание новых деталей. Если источник меньше, он увеличится; для 60 fps кадры при необходимости повторяются.</p>
      </section>
      <div className="import-submit"><div><button className="primary" onClick={()=>void run()} disabled={blocked||!text.trim()}>{busy?'Обрабатываю…':qualityFormat==='tiktok'?'Подготовить для TikTok':qualityFormat==='1080p60'?'Подготовить 1080p / 60 fps':'Подготовить видео'}</button>{busy&&<button className="import-stop" onClick={stop}>Остановить обработку</button>}</div><p>{qualityFormat==='tiktok'?'В версии для TikTok: ускорение на 2,5% и водяной знак hsoftt.':'После обработки можно скачать файл или открыть его в редакторе.'}</p></div>
      {(busy||status)&&<div className="import-progress" role="status" aria-live="polite"><progress max="1" value={progress} aria-label="Обработка ссылок"/><p>{status}</p></div>}{error&&<div className="import-error" role="alert"><strong>Что не получилось</strong>{error.includes('\n')?<ul>{error.split('\n').map((line,index)=><li key={index}>{line}</li>)}</ul>:<p>{error}</p>}<span>{results.length>0?'Уже готовые файлы остаются ниже. ':''}Новая обработка начнётся только по кнопке.</span></div>}
    </div>
    {results.length>0&&<div className="import-results"><div className="import-results-title"><div><h2>Готовые ролики</h2><p>{results.length} в этой вкладке · {sizeLabel(retainedBytes(results,ownSound?.file))} из 600 МБ. Скачай нужное перед закрытием.</p></div><div className="import-results-tools"><button disabled={blocked} onClick={()=>void openEditor([...results].reverse())}>Всю партию в редактор</button><button className="text-button" disabled={blocked} onClick={()=>{results.forEach(revokeResult);positions.current.clear();setResults([]);setOriginalPreview(null);setSoundTarget(null);}}>Очистить список</button></div></div>
      {results.map(item=><article className="import-result" id={'import-result-'+item.id} key={item.id}><div className="import-result-preview"><div className="import-preview-label">{originalPreview===item.id?'Оригинал · без изменений':item.delivery==='failed'?'Без конвертации':'Готовый файл'}</div><video ref={node=>{if(node)videoNodes.current.set(item.id,node);else videoNodes.current.delete(item.id);}} src={originalPreview===item.id?item.originalUrl:item.url} controls playsInline preload="metadata" aria-label={originalPreview===item.id?'Просмотр оригинала':'Просмотр готового ролика'} onLoadedMetadata={event=>restore(item.id,event.currentTarget)}/><button className="import-compare" aria-pressed={originalPreview===item.id} disabled={blocked} onClick={()=>compare(item.id)}>{originalPreview===item.id?'Вернуться к результату':'Сравнить с оригиналом'}</button></div><div className="import-result-copy">
        <div className="import-result-badges"><span className={'import-result-badge '+(item.delivery==='1080p60'||item.delivery==='tiktok'?'hd':item.delivery==='failed'?'quality-failed':'original')}>{item.delivery==='tiktok'?'TikTok · 9:16':item.delivery==='1080p60'?'1080p / 60 fps':item.delivery==='failed'?'Остался исходный размер':'Исходное разрешение'}</span><span className={'import-result-badge '+(item.audioApplied?'processed':'original')}>{item.audioApplied?item.embeddedSound?'Добавлен свой звук':'Громкость настроена':'Звук не изменён'}</span></div>
        <h3 title={item.name}>{item.name}</h3><div className="import-file-facts"><span>{sizeLabel(item.file.size)}</span>{item.duration!==undefined&&<span>{clock(item.duration)} · целиком</span>}<span>{item.quality}</span></div><p className="quality-source">В источнике: {item.sourceQuality}</p><p className={'quality-disclosure'+(item.delivery==='failed'?' failed':'')}>{item.qualityNote}</p><p className="audio-applied">{item.warning}</p>
        <details className="result-simple-audio"><summary>Изменить звук этого ролика</summary><div className="result-audio-content"><p className="result-audio-selection">{ownSound?<>После применения: <strong>{ownSound.name}</strong></>:'После применения: без добавленной дорожки.'}</p><button className="text-button" disabled={blocked} onClick={()=>openSoundLibrary(item.id)}>{ownSound?'Сменить звук в библиотеке':'Выбрать звук в библиотеке'}</button><SimpleAudioControls value={item.audioDraft} hasSound={!!ownSound} soundDuration={ownSound?.duration} disabled={blocked} onChange={value=>setResults(current=>current.map(other=>other.id===item.id?{...other,audioDraft:value}:other))}/><button className="result-audio-apply" disabled={blocked} onClick={()=>void applyAudio(item)}>Применить только к этому ролику</button><p>До применения скачивается прежняя версия. Звук каждый раз берётся из оригинала. {item.requested==='tiktok'?'Вертикальная версия будет собрана заново.':'Картинка не меняется.'}</p></div></details>
        <div className="import-result-actions"><a className="export-button" href={item.url} download={item.name}>{item.delivery==='tiktok'?'Скачать для TikTok':item.delivery==='1080p60'?'Скачать 1080p / 60 fps':item.delivery==='failed'?'Скачать без конвертации':'Скачать видео'}</a><button disabled={blocked||archivedVersions.current.has(item.file)} onClick={()=>void keepResult(item)}>{archivedVersions.current.has(item.file)?'В «Моих видео»':'В «Мои видео»'}</button><button disabled={blocked} onClick={()=>void openEditor([item])}>Открыть в редакторе</button></div><div className="import-result-secondary"><a className="text-link" href={item.originalUrl} download={item.original.name}>Скачать оригинал без изменений</a>{upgradeOptions(item).map(format=><button key={format} className="text-button" disabled={blocked} onClick={()=>void upgrade(item,format)}>{item.delivery==='failed'?'Повторить: ':'Подготовить: '}{formatTitle[format]}</button>)}{item.editFile!==item.original&&item.editFile!==item.file&&<a className="text-link" href={item.editUrl} download={item.editFile.name}>Скачать со звуком в исходном размере</a>}<button className="text-button import-remove" disabled={blocked} onClick={()=>remove(item.id)}>Убрать из вкладки</button></div><p className="watermark-disclosure">{item.delivery==='tiktok'?'В редактор передаётся видео до оформления для TikTok.':'Новый логотип здесь не добавляется. Надписи и водяные знаки источника остаются.'}</p>
      </div></article>)}
    </div>}
    <p className="import-bottom-note">Скачиваются только публичные ролики. Свои звуки сохраняются в этом браузере. Исходная музыка и речь не отделяются: тише становится весь звук записи.</p>
  </section>;
}
