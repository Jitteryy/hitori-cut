import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {Icon} from './AutoIcon';
import {addTunes,MAX_TRACK,readKit,tunesAmong,withTune,type Added,type Kit,type Tune} from './auto/kit';
import {runner} from './auto/live';
import type {Job,Reel} from './auto/runner';
import {keepChange,shotsNote,soundChange,volumeLabel,wishOf,type Wish} from './auto/tunes';
import {listSounds,loadSound,type SavedSound} from './sound-library';
import {Glyph} from './ui/Glyph';

const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
/** One reading of chosen files at a time, with its words for the person. `onBreak` hears that it was stopped or failed: some of the files may be in by then. */
export function useSoundWork(onReady:(kit:Kit,note?:string,tunes?:Tune[])=>void,onBreak?:()=>void){
  const [status,setStatus]=useState(''),[problem,setProblem]=useState(''),[note,setNote]=useState(''),work=useRef<AbortController|null>(null),ready=useRef(onReady),broke=useRef(onBreak);
  ready.current=onReady;broke.current=onBreak;
  useEffect(()=>()=>work.current?.abort(),[]);
  return {status,problem,note,stop:()=>work.current?.abort(),
    async run(task:(signal:AbortSignal,report:(message:string)=>void)=>Promise<Added>){
      if(work.current)return;
      const controller=work.current=new AbortController();setProblem('');setNote('');setStatus('Открываю…');
      try{const done=await task(controller.signal,setStatus);setNote(done.note??'');ready.current(done.kit,done.note,done.tunes);}
      catch(error){if(!controller.signal.aborted)setProblem(messageOf(error));broke.current?.();}
      finally{work.current=null;setStatus('');}
    }};
}

/** Sounds of the browser's library. Nothing while they are not read yet. */
export function useLibrary(kit:Pick<Kit,'tunes'>,open=true){
  const [sounds,setSounds]=useState<SavedSound[]>();
  useEffect(()=>{if(!open)return;let live=true;void listSounds().then(list=>{if(live)setSounds(list);}).catch(()=>{});return()=>{live=false;};},[open,kit.tunes]);
  return sounds;
}

/** The narration itself, to draw it on its track before there is a reel. */
export function useVoiceFile(id:string|undefined){
  const [voice,setVoice]=useState<File>();
  useEffect(()=>{setVoice(undefined);if(!id)return;let live=true;void loadSound(id).then(blob=>{if(live)setVoice(blob instanceof File?blob:new File([blob],'voice'));},()=>{});return()=>{live=false;};},[id]);
  return voice;
}

/** The middle of the slider is the automatic balance. */
function Volume({kind,label,name,value,disabled,onChange}:{kind:'shots'|'music';label:string;/** For those who hear the page. */name:string;value:number;disabled?:boolean;onChange:(value:number)=>void}){
  const said=volumeLabel(value);
  return <label className="fader" data-kind={kind}><Glyph name={kind==='shots'?'crosshair':'music-notes'}/><span>{label}</span>
    <input type="range" min="0" max={MAX_TRACK} step=".1" value={value} disabled={disabled} aria-label={name} aria-valuetext={said} title="Посередине автоматический баланс" style={{'--v':`${value/MAX_TRACK*100}%`} as CSSProperties} onDoubleClick={()=>onChange(1)} onChange={e=>onChange(Number(e.target.value))}/><output>{value===1?'авто':said}</output>
  </label>;
}
const Narration=()=><div className="fader" data-kind="voice"><Glyph name="microphone"/><span>Озвучка</span><em>всегда впереди</em></div>;

/** The button with its file picker, and what became of the files. */
export function AddTune({disabled,main,aside,onAdded}:{disabled?:boolean;main?:boolean;/** The tune of the short video stays as it is. */aside?:boolean;onAdded:(kit:Kit,note?:string,tunes?:Tune[])=>void}){
  const input=useRef<HTMLInputElement>(null),work=useSoundWork(onAdded);
  return <div className="auto-add-tune">
    <input ref={input} type="file" multiple hidden accept="audio/*,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void work.run((signal,report)=>addTunes(files,signal,report,aside));}}/>
    {work.status?<p role="status">{work.status} <button type="button" className="text-button" onClick={work.stop}>Остановить</button></p>:
      main?<button type="button" className="btn" disabled={disabled} onClick={()=>input.current?.click()}><Icon name="plus"/>Добавить мелодию</button>:<button type="button" className="btn" disabled={disabled} title="Добавить мелодию" aria-label="Добавить мелодию" onClick={()=>input.current?.click()}><Icon name="plus"/></button>}
    {work.problem&&<p className="auto-problem" role="alert">{work.problem}</p>}{work.note&&<p className="auto-note" role="status">{work.note}</p>}
  </div>;
}

/** The added tunes, silence, and under them the sounds that are already in the browser. */
export function TuneSelect({kit,sounds,value,also,disabled,onPick}:{kit:Pick<Kit,'voices'|'tunes'>;sounds?:SavedSound[];value:string|null;/** The chosen tune, when it is no longer in the list. */also?:Tune|null;disabled?:boolean;onPick:(tune:Tune|null)=>void}){
  const own=also&&!kit.tunes.some(t=>t.soundId===also.soundId)?[...kit.tunes,also]:kit.tunes,more=tunesAmong(sounds??[],{voices:kit.voices,tunes:own}),gone=(id:string)=>!!sounds&&!sounds.some(s=>s.id===id);
  return <select aria-label="Мелодия" value={value??''} disabled={disabled} onChange={e=>onPick([...own,...more].find(t=>t.soundId===e.target.value)??null)}>
    {own.map(t=><option key={t.soundId} value={t.soundId} disabled={gone(t.soundId)}>{t.name}{gone(t.soundId)&&' (нет в браузере)'}</option>)}
    <option value="">Без музыки</option>
    {more.length>0&&<optgroup label="Из «Твоих звуков»">{more.map(t=><option key={t.soundId} value={t.soundId}>{t.name}</option>)}</optgroup>}
  </select>;
}

/** Shown until there is a tune or the person says that none is needed. */
export function TunePrompt({kit,lost,disabled,onKit}:{kit:Kit;lost?:string;disabled:boolean;/** This card is gone by then, so the page says what was left out. */onKit:(kit:Kit,note?:string)=>void}){
  const more=tunesAmong(useLibrary(kit)??[],kit).slice(0,4);
  return <section className="auto-tune-prompt" aria-labelledby="auto-tune-title">
    <h2 id="auto-tune-title">{lost?'Мелодия пропала':'Добавь мелодию для фона'}</h2><p>{lost??'Один раз. Дальше она будет в каждом ролике.'}</p>
    <div className="pair"><AddTune main disabled={disabled} onAdded={onKit}/><button type="button" className="btn plain" disabled={disabled} onClick={()=>onKit({...kit,music:{...kit.music,on:false}})}>Без музыки</button></div>
    {more.length>0&&<div className="chips" aria-label="Из «Твоих звуков»">{more.map(t=><button type="button" className="chip" key={t.soundId} disabled={disabled} onClick={()=>onKit(withTune(kit,t))}>{t.name}</button>)}</div>}
  </section>;
}

/** The balance and the tune of the next reels. */
export function SoundSettings({kit,onKit}:{kit:Kit;onKit:(kit:Kit)=>void}){
  const sounds=useLibrary(kit),tune=kit.music.on?kit.tunes[0]:undefined;
  return <section className="auto-sound"><h3>Громкость</h3>
    <div><Narration/><Volume kind="shots" label="Выстрелы" name="Громкость выстрелов" value={kit.shots.on?kit.shots.volume:0} onChange={volume=>onKit({...kit,shots:{on:volume>0,volume}})}/>
      {tune&&<Volume kind="music" label="Музыка" name="Громкость музыки" value={kit.music.volume} onChange={volume=>onKit({...kit,music:{on:true,volume}})}/>}</div>
    <h3>Мелодия</h3>
    <div className="tune-line"><TuneSelect kit={kit} sounds={sounds} value={tune?.soundId??null} onPick={picked=>onKit(picked?withTune(kit,picked):{...kit,music:{...kit.music,on:false}})}/><AddTune onAdded={next=>onKit(next)}/></div>
    {tune&&<div><button type="button" className="text-button" onClick={()=>onKit({...kit,tunes:kit.tunes.filter(t=>t!==tune)})}>Убрать эту мелодию из списка</button></div>}
  </section>;
}

/** Another tune or another balance for the finished reel. Only the sound is made again, so it is heard a few seconds later. */
export function ReelSound({sound,job,kit,disabled,onKit}:{sound:Reel['sound'];job:Job|null;kit:Kit;disabled:boolean;onKit:(kit:Kit)=>void}){
  const [asked,setAsked]=useState<Wish|null>(null),[failed,setFailed]=useState(''),wanted=useRef<Wish|null>(null),timer=useRef<ReturnType<typeof setTimeout>>(undefined),running=useRef(false);
  const sounds=useLibrary(kit),shown=asked??wishOf(sound),known=useRef<Tune[]>([]);
  known.current=[...sound.tune?[sound.tune]:[],...tunesAmong(sounds??[],kit)];
  useEffect(()=>()=>{clearTimeout(timer.current);wanted.current=null;},[]);
  /** The last wish wins. What was asked for while the sound was being made comes right after it. */
  async function push(){
    if(running.current)return;
    running.current=true;
    try{
      while(wanted.current&&timer.current===undefined){
        const want=wanted.current,now=runner.get().reel?.sound,change=now?soundChange(wishOf(now),want):null;
        // Only what really sounds in the reel stays for the next ones.
        if(change&&await runner.resound(change)){onKit(keepChange(readKit(),change,known.current));continue;}
        if(wanted.current!==want)continue;
        // The reel is as it was. What went wrong is said here, beside the volumes.
        if(change){setFailed(runner.get().problem?.text??'');runner.dismiss();}
        wanted.current=null;setAsked(null);
      }
    }finally{running.current=false;}
  }
  function ask(next:Wish,wait=0){
    wanted.current=next;setAsked(next);setFailed('');clearTimeout(timer.current);
    timer.current=setTimeout(()=>{timer.current=undefined;void push();},wait);
  }
  const play=(id:string|null)=>ask({...shown,tuneId:id,music:shown.music||kit.music.volume||1});
  return <section className="auto-reel-sound" aria-label="Звук ролика"><h3>Громкость</h3>
    <div><Narration/><Volume kind="shots" label="Выстрелы" name="Громкость выстрелов" value={shown.shots} disabled={disabled} onChange={shots=>ask({...shown,shots},500)}/>
      {shown.tuneId!==null&&<Volume kind="music" label="Музыка" name="Громкость музыки" value={shown.music} disabled={disabled} onChange={music=>ask({...shown,music},500)}/>}</div>
    <h3>Мелодия</h3>
    <div className="tune-line"><TuneSelect kit={kit} sounds={sounds} value={shown.tuneId} also={sound.tune} disabled={disabled} onPick={tune=>play(tune?.soundId??null)}/><AddTune disabled={disabled} onAdded={next=>{onKit(next);play(next.tunes[0].soundId);}}/></div>
    {job?.mode==='sound'?<div className="auto-sound-work"><div><p role="status">{job.note}</p><button type="button" className="text-button" onClick={runner.cancel}>Остановить</button></div><progress max={1} value={job.progress??undefined} aria-label="Меняю звук"/></div>:<p className="auto-note">{shotsNote(sound)}</p>}
    {failed&&<p className="auto-problem" role="alert">{failed}</p>}
  </section>;
}
