import {useEffect,useRef,useState} from 'react';
import {VoiceCapture,VOICE_MAX_SECONDS} from './voice-recorder';
import './voice-recorder.css';

export type VoiceRecorderProps={
  disabled:boolean;
  onSave:(file:File,duration:number)=>Promise<void>;
  onBusyChange:(busy:boolean)=>void;
};
type Phase='idle'|'requesting'|'recording'|'stopping'|'ready'|'saving';
type Preview={file:File;duration:number;url:string};
const timer=(seconds:number)=>`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
function Icon({kind}:{kind:'mic'|'stop'|'save'|'discard'}){
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind==='mic'?<><rect x="8" y="2" width="8" height="13" rx="4"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></>:kind==='stop'?<rect x="5" y="5" width="14" height="14" rx="2"/>:kind==='save'?<><path d="m5 12 4 4L19 6M5 21h14"/></>:<><path d="m7 7 10 10M17 7 7 17"/></>}</svg>;
}

export default function VoiceRecorder({disabled,onSave,onBusyChange}:VoiceRecorderProps){
  const [phase,setPhase]=useState<Phase>('idle');
  const [duration,setDuration]=useState(0),[peak,setPeak]=useState(0);
  const [preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
  const session=useRef<VoiceCapture|null>(null),audio=useRef<HTMLAudioElement>(null);
  const mounted=useRef(true),busy=useRef(false),url=useRef<string|null>(null);
  const busyCallback=useRef(onBusyChange);busyCallback.current=onBusyChange;
  function changeBusy(value:boolean){if(busy.current!==value){busy.current=value;busyCallback.current(value);}}
  function releasePreview(){audio.current?.pause();audio.current?.removeAttribute('src');audio.current?.load();if(url.current)URL.revokeObjectURL(url.current);url.current=null;}
  useEffect(()=>{
    mounted.current=true;
    return()=>{mounted.current=false;session.current?.cancel();session.current=null;releasePreview();changeBusy(false);};
  },[]);
  useEffect(()=>{if(disabled&&!busy.current)audio.current?.pause();},[disabled]);
  function failed(reason:Error){
    session.current=null;
    if(!mounted.current)return;
    setError(reason.message);setPhase('idle');setPeak(0);changeBusy(false);
  }
  function start(){
    if(disabled||busy.current||preview)return;
    setError('');setMessage('');setDuration(0);setPeak(0);setPhase('requesting');changeBusy(true);
    // This is the only path that requests microphone permission: an explicit button click.
    const capture=new VoiceCapture({
      workletUrl:import.meta.env.BASE_URL+'voice-capture.worklet.js',
      onStarted:()=>{if(mounted.current)setPhase('recording');},
      onProgress:(seconds,level)=>{if(mounted.current){setDuration(seconds);setPeak(level);}},
      onComplete:recording=>{
        session.current=null;
        if(!mounted.current)return;
        try{
          const name='Озвучка '+new Date().toISOString().replace(/[:.]/g,'-')+'.wav';
          const file=new File([recording.wav],name,{type:'audio/wav'});
          const previewUrl=URL.createObjectURL(file);url.current=previewUrl;
          setPreview({file,duration:recording.duration,url:previewUrl});setDuration(recording.duration);setPeak(0);setPhase('ready');
          setMessage('Запись готова. Прослушай её и сохрани в библиотеку.');changeBusy(false);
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
  function discard(){
    if(phase==='saving'||(!busy.current&&disabled))return;
    session.current?.cancel();session.current=null;releasePreview();setPreview(null);
    setPhase('idle');setDuration(0);setPeak(0);setError('');setMessage('Запись отменена.');changeBusy(false);
  }
  async function save(){
    if(disabled||busy.current||!preview)return;
    setError('');setMessage('');audio.current?.pause();setPhase('saving');changeBusy(true);
    try{
      await onSave(preview.file,preview.duration);
      if(!mounted.current)return;
      releasePreview();setPreview(null);setPhase('idle');setDuration(0);setMessage('Озвучка сохранена в библиотеку.');
    }catch{
      if(mounted.current){setPhase('ready');setError('Не удалось сохранить озвучку в библиотеку. Запись осталась здесь — попробуй сохранить ещё раз.');}
    }finally{if(mounted.current)changeBusy(false);}
  }
  const capturing=phase==='requesting'||phase==='recording'||phase==='stopping';
  return <section className="voice-recorder" aria-label="Запись озвучки" aria-busy={busy.current}>
    <div className="voice-recorder-heading"><span><Icon kind="mic"/>Своя озвучка</span><small>До {VOICE_MAX_SECONDS} секунд</small></div>
    {phase==='idle'&&<><button type="button" className="voice-record-start" disabled={disabled} onClick={start}><Icon kind="mic"/>Записать с микрофона</button><p className="voice-note">Микрофон включится только по нажатию. Запись остаётся в этом браузере.</p></>}
    {capturing&&<>
      <div className="voice-capture-status" role="status"><span className={phase==='recording'?'voice-live-dot':''} aria-hidden="true"/><span>{phase==='requesting'?'Разреши доступ к микрофону…':phase==='stopping'?'Готовлю запись…':'Идёт запись'}</span><time>{timer(duration)} / 1:00</time></div>
      <div className="voice-peak" role="meter" aria-label="Уровень микрофона" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(peak*100)}><span style={{width:`${peak*100}%`}}/></div>
      <div className="voice-actions">{phase==='recording'&&<button type="button" onClick={stop}><Icon kind="stop"/>Остановить</button>}<button type="button" className="text-button" onClick={discard}><Icon kind="discard"/>{phase==='requesting'?'Отменить запрос':'Отменить запись'}</button></div>
      {phase==='requesting'&&<p className="voice-note">Если отменишь запрос здесь, микрофон не включится даже после разрешения в браузере.</p>}
    </>}
    {preview&&<div className="voice-preview">
      <p className="voice-preview-title">Твоя запись <time>{timer(preview.duration)}</time></p>
      <audio ref={audio} src={preview.url} controls={!disabled&&phase!=='saving'} preload="metadata" aria-label="Прослушать свою озвучку" aria-disabled={disabled||phase==='saving'} onPlay={event=>{if(disabled||phase==='saving')event.currentTarget.pause();}}/>
      <div className="voice-actions"><button type="button" disabled={disabled||phase==='saving'} onClick={()=>void save()}><Icon kind="save"/>{phase==='saving'?'Сохраняю…':'Сохранить в библиотеку'}</button><button type="button" className="text-button" disabled={disabled||phase==='saving'} onClick={discard}><Icon kind="discard"/>Удалить запись</button></div>
    </div>}
    {error&&<p className="voice-error" role="alert">{error}</p>}
    {message&&<p className="voice-message" role="status">{message}</p>}
  </section>;
}
