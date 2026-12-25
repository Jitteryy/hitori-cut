import {useEffect,useRef,useState} from 'react';
import {VoiceCapture,VOICE_MAX_SECONDS} from './voice-recorder';
import {Glyph} from './ui/Glyph';

export type VoiceRecorderProps={
  disabled:boolean;
  onSave:(file:File,duration:number)=>Promise<void>;
  onBusyChange:(busy:boolean)=>void;
};
type Phase='idle'|'requesting'|'recording'|'stopping'|'ready'|'saving';
type Preview={file:File;duration:number;url:string};
const timer=(seconds:number)=>`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
export default function VoiceRecorder({disabled,onSave,onBusyChange}:VoiceRecorderProps){
  const [phase,setPhase]=useState<Phase>('idle');
  const [duration,setDuration]=useState(0),[peak,setPeak]=useState(0);
  const [preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [discardConfirm,setDiscardConfirm]=useState(false);
  const session=useRef<VoiceCapture|null>(null),audio=useRef<HTMLAudioElement>(null);
  const startButton=useRef<HTMLButtonElement>(null),saveButton=useRef<HTMLButtonElement>(null);
  const mounted=useRef(true),busy=useRef(false),url=useRef<string|null>(null);
  const busyCallback=useRef(onBusyChange);busyCallback.current=onBusyChange;
  function changeBusy(value:boolean){if(busy.current!==value){busy.current=value;busyCallback.current(value);}}
  function releasePreview(){audio.current?.pause();audio.current?.removeAttribute('src');audio.current?.load();if(url.current)URL.revokeObjectURL(url.current);url.current=null;}
  useEffect(()=>{
    mounted.current=true;
    return()=>{mounted.current=false;session.current?.cancel();session.current=null;releasePreview();changeBusy(false);};
  },[]);
  useEffect(()=>{if(disabled&&!busy.current)audio.current?.pause();},[disabled]);
  useEffect(()=>{
    if(!preview&&phase!=='recording'&&phase!=='stopping'&&phase!=='saving')return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return()=>window.removeEventListener('beforeunload',warn);
  },[preview,phase]);
  function failed(reason:Error){
    session.current=null;
    if(!mounted.current)return;
    setError(reason.message);setPhase('idle');setPeak(0);changeBusy(false);
  }
  function start(){
    if(disabled||busy.current||preview)return;
    setError('');setMessage('');setDiscardConfirm(false);setDuration(0);setPeak(0);setPhase('requesting');changeBusy(true);
    // This is the only path that requests microphone permission: an explicit button click.
    const capture=new VoiceCapture({
      workletUrl:import.meta.env.BASE_URL+'voice-capture.worklet.js',
      onStarted:()=>{if(mounted.current)setPhase('recording');},
      onProgress:(seconds,level)=>{if(mounted.current){setDuration(seconds);setPeak(level);}},
      onComplete:recording=>{
        session.current=null;
        if(!mounted.current)return;
        try{
          const now=new Date();
          const name='Озвучка '+now.toLocaleDateString('ru-RU')+' '+now.toLocaleTimeString('ru-RU',{hour12:false}).replace(/:/g,'-')+'.wav';
          const file=new File([recording.wav],name,{type:'audio/wav'});
          const previewUrl=URL.createObjectURL(file);url.current=previewUrl;
          setPreview({file,duration:recording.duration,url:previewUrl});setDuration(recording.duration);setPeak(0);setPhase('ready');
          setMessage(recording.cut?'Микрофон отключился. Всё сказанное до этого цело: прослушай запись и сохрани в библиотеку.':'Запись готова. Прослушай её и сохрани в библиотеку.');changeBusy(false);
        }catch{failed(new Error('Не удалось подготовить запись. Попробуй записать снова.'));}
      },
      onError:failed,
    });
    session.current=capture;void capture.start();
  }
  function stop(){
    // Parent disabled includes our own busy state; it must not disable this control.
    if(phase!=='recording')return;
    setPhase('stopping');session.current?.stop();
  }
  function cancelDiscard(){setDiscardConfirm(false);requestAnimationFrame(()=>saveButton.current?.focus());}
  function discard(){
    if(phase==='saving'||(!busy.current&&disabled))return;
    session.current?.cancel();session.current=null;releasePreview();setPreview(null);
    setPhase('idle');setDuration(0);setPeak(0);setDiscardConfirm(false);setError('');setMessage('Запись отменена.');changeBusy(false);requestAnimationFrame(()=>startButton.current?.focus());
  }
  async function save(){
    if(disabled||busy.current||!preview)return;
    setError('');setMessage('');setDiscardConfirm(false);audio.current?.pause();setPhase('saving');changeBusy(true);
    try{
      await onSave(preview.file,preview.duration);
      if(!mounted.current)return;
      releasePreview();setPreview(null);setPhase('idle');setDuration(0);setMessage('Озвучка сохранена в библиотеку.');requestAnimationFrame(()=>startButton.current?.focus());
    }catch(error){
      if(mounted.current){setPhase('ready');setError((error instanceof Error?error.message:'Не удалось сохранить озвучку в библиотеку.')+' Запись осталась здесь — можно сохранить ещё раз.');}
    }finally{if(mounted.current)changeBusy(false);}
  }
  const capturing=phase==='requesting'||phase==='recording'||phase==='stopping';
  return <section className="voice-recorder" aria-label="Запись озвучки" aria-busy={phase==='saving'} data-open={phase!=='idle'||undefined}>
    {phase==='idle'&&<button ref={startButton} type="button" className="btn voice-record-start" disabled={disabled} onClick={start} title={`Микрофон включится только по этой кнопке. До ${VOICE_MAX_SECONDS} секунд, запись остаётся на устройстве`}><Glyph name="microphone"/>Записать голос</button>}
    {capturing&&<>
      <div className="voice-capture-status"><span className={phase==='recording'?'voice-live-dot':undefined} aria-hidden="true"/><span role="status">{phase==='requesting'?'Разреши микрофон в окне браузера':phase==='stopping'?'Готовлю запись…':'Идёт запись'}</span><time aria-label={'Записано '+Math.floor(duration)+' секунд'}>{timer(duration)} / {timer(VOICE_MAX_SECONDS)}</time></div>
      <div className="voice-peak" role="meter" aria-label="Уровень микрофона" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(peak*100)}><span style={{width:`${peak*100}%`}}/></div>
      <div className="voice-actions">{phase==='recording'&&<button type="button" className="btn" onClick={stop}><Glyph name="stop-fill" size={16}/>Остановить</button>}<button type="button" className="btn plain" onClick={discard}>{phase==='requesting'?'Отменить запрос':'Отменить'}</button></div>
    </>}
    {preview&&<>
      <p className="voice-preview-title">Твоя запись<time>{timer(preview.duration)}</time></p>
      <audio ref={audio} src={preview.url} controls={!disabled&&phase!=='saving'} preload="metadata" aria-label="Прослушать свою озвучку" aria-disabled={disabled||phase==='saving'} onPlay={event=>{if(disabled||phase==='saving')event.currentTarget.pause();}}/>
      {discardConfirm?<div className="voice-discard-confirm" role="group" aria-label="Удаление несохранённой записи" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();cancelDiscard();}}}><p>Удалить запись? Вернуть её не получится.</p><div className="voice-actions"><button type="button" autoFocus className="btn" disabled={disabled||phase==='saving'} onClick={cancelDiscard}>Оставить</button><button type="button" className="btn danger" disabled={disabled||phase==='saving'} onClick={discard}>Удалить</button></div></div>:
      <div className="voice-actions"><button ref={saveButton} type="button" className="btn" disabled={disabled||phase==='saving'} title="Пока записи нет в библиотеке" onClick={()=>void save()}><Glyph name="check" size={16}/>{phase==='saving'?'Сохраняю…':'Сохранить'}</button><button type="button" className="btn plain" disabled={disabled||phase==='saving'} onClick={()=>setDiscardConfirm(true)}>Удалить</button></div>}
      {!disabled&&phase!=='saving'&&<a className="text-button voice-download" href={preview.url} download={preview.file.name}>Скачать WAV</a>}
    </>}
    {error&&<p className="sound-error" role="alert">{error}</p>}
    {message&&<p className="sound-message" role="status">{message}</p>}
  </section>;
}
