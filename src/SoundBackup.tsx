import {useEffect,useRef,useState} from 'react';
import {listSounds,loadSound,saveSound,SOUND_LIBRARY_LIMITS} from './sound-library';
import {readSoundDuration} from './sound-metadata';
import {createSoundBackup,readSoundBackup} from './sound-backup';
import {savingOrder} from './local-sound-pack';
import {sizeLabel} from './project';
import {Glyph} from './ui/Glyph';

type Props={disabled:boolean;onBusyChange:(busy:boolean)=>void};
export default function SoundBackup({disabled,onBusyChange}:Props){
  const[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState(''),[download,setDownload]=useState<{url:string;size:number;date:string}|null>(null);
  const input=useRef<HTMLInputElement>(null),controller=useRef<AbortController|null>(null),mounted=useRef(true),busyRef=useRef(false),downloadRef=useRef(download),notify=useRef(onBusyChange);
  downloadRef.current=download;notify.current=onBusyChange;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();if(downloadRef.current)URL.revokeObjectURL(downloadRef.current.url);if(busyRef.current)notify.current(false);};},[]);
  const check=(signal:AbortSignal)=>{if(signal.aborted||!mounted.current)throw new DOMException('Остановлено','AbortError');};
  function begin(){if(disabled||busyRef.current)return null;const abort=new AbortController();controller.current=abort;busyRef.current=true;setBusy(true);setError('');notify.current(true);return abort;}
  function finish(){controller.current=null;busyRef.current=false;if(mounted.current)setBusy(false);notify.current(false);}
  async function backup(){
    const abort=begin();if(!abort)return;
    try{
      setStatus('Читаю библиотеку…');const sounds=await listSounds();check(abort.signal);
      const blob=await createSoundBackup(sounds,loadSound,{signal:abort.signal,onProgress:(done,total)=>{if(mounted.current)setStatus(`Проверяю и сохраняю звуки: ${done} / ${total}`);}});check(abort.signal);
      const url=URL.createObjectURL(blob);if(downloadRef.current)URL.revokeObjectURL(downloadRef.current.url);const ready={url,size:blob.size,date:new Date().toISOString().slice(0,10)};downloadRef.current=ready;setDownload(ready);
      setStatus(`Копия готова: ${sounds.length} звуков. Скачай файл и храни отдельно от браузера.`);
    }catch(problem){if(mounted.current){if(abort.signal.aborted)setStatus('Создание копии остановлено. Библиотека не менялась.');else{setError(problem instanceof Error?problem.message:String(problem));setStatus('');}}}
    finally{finish();}
  }
  async function restore(file:File|undefined){
    if(!file)return;const abort=begin();if(!abort)return;let added=0,duplicates=0;
    try{
      setStatus('Проверяю формат и контрольные суммы. Пока ничего не меняется…');
      const tracks=await readSoundBackup(file,{signal:abort.signal,onProgress:(done,total)=>{if(mounted.current)setStatus(`Проверяю файлы в копии: ${done} / ${total}`);}});check(abort.signal);
      const existing=await listSounds();check(abort.signal);const ids=new Set(existing.map(sound=>sound.id)),seen=new Set<string>();
      const fresh=savingOrder(tracks.filter(track=>{const id='sound-'+track.entry.sha256;if(ids.has(id)||seen.has(id)){duplicates++;return false;}seen.add(id);return true;}));
      if(existing.length+fresh.length>SOUND_LIBRARY_LIMITS.tracks||existing.reduce((sum,sound)=>sum+sound.size,0)+fresh.reduce((sum,track)=>sum+track.file.size,0)>SOUND_LIBRARY_LIMITS.totalBytes)throw new Error('Все новые звуки не помещаются в библиотеку (100 звуков / 500 МиБ). Сначала освободи место. Ничего не восстановлено.');
      const durations:number[]=[];
      for(let i=0;i<fresh.length;i++){
        check(abort.signal);setStatus(`Проверяю воспроизведение звуков: ${i+1} / ${fresh.length}`);
        durations.push(await readSoundDuration(fresh[i].file,abort.signal));check(abort.signal);
      }
      for(let i=0;i<fresh.length;i++){
        check(abort.signal);setStatus(`Добавляю в библиотеку: ${i+1} / ${fresh.length}`);
        await saveSound(fresh[i].file,durations[i],fresh[i].entry.name);added++;
      }
      check(abort.signal);setStatus(`Восстановлено: ${added}. Уже были в библиотеке: ${duplicates}. Выбранный звук и старые названия не менялись.`);
    }catch(problem){if(mounted.current){const ending=added?` Уже добавлено ${added}; существующие звуки не менялись.`:' Библиотека не менялась.';if(abort.signal.aborted)setStatus('Восстановление остановлено.'+ending);else{setError((problem instanceof Error?problem.message:String(problem))+ending);setStatus('');}}}
    finally{if(input.current)input.current.value='';finish();}
  }
  return <section className="sound-backup" aria-label="Копия библиотеки звуков">
    <div className="sound-backup-actions"><button type="button" className="btn" disabled={disabled||busy} onClick={()=>void backup()}><Glyph name="archive-box"/>Собрать копию</button><button type="button" className="btn" disabled={disabled||busy} onClick={()=>input.current?.click()}><Glyph name="folder-open"/>Восстановить</button>{busy&&<button type="button" className="text-button" onClick={()=>controller.current?.abort()}>Остановить</button>}</div>
    <input ref={input} type="file" accept=".hitori-sounds,application/octet-stream" hidden onChange={event=>void restore(event.target.files?.[0])}/>
    {status&&<p className="sound-backup-status" role="status">{status}</p>}{error&&<p className="sound-error" role="alert">{error}</p>}
    {download&&<a className="btn solid sound-backup-download" href={download.url} download={'hitori-sounds-'+download.date+'.hitori-sounds'}><Glyph name="download-simple"/>Скачать копию, {sizeLabel(download.size)}</a>}
    <small>Восстановление только добавляет недостающие звуки: ничего не удаляет и не меняет выбранную музыку.</small>
  </section>;
}
