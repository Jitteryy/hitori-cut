import {useEffect,useRef,useState,type InputHTMLAttributes,type ReactNode} from 'react';
import {Icon} from './AutoIcon';
import {useLibrary,type useSoundWork} from './AutoSound';
import {addSetup,addSiteVoices,MAX_VOICES,withVoice,wordsFile,type Kit,type VoiceKit} from './auto/kit';
import {runner} from './auto/live';
import {createVoicePack,PACK_TYPE} from './auto/voice-pack';
import {loadSound} from './sound-library';
import {isSubtitleToken} from './subtitles';
import {Glyph} from './ui/Glyph';

const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
export const voiceFiles='.hitori-sounds,audio/*,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac,.json,.txt';
const folder={webkitdirectory:''} as InputHTMLAttributes<HTMLInputElement>;
export const seconds=(n:number)=>`${n.toLocaleString('ru-RU',{maximumFractionDigits:1})} с`;

/** The list of clips that are already in finished videos lies next to the voice. Without it another browser would take the same fights again. */
async function takeUsed(files:readonly File[]){for(const f of files)if(/^used-sources.*\.txt$/i.test(f.name)&&f.size<1e6)runner.markUsed(await f.text());}
/** Whatever was picked or dropped goes through one door. */
export const addVoices=(work:Pick<ReturnType<typeof useSoundWork>,'run'>,given:readonly File[])=>{if(given.length)void work.run(async(signal,report)=>{await takeUsed(given);return addSetup(given,signal,report);});};

function save(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10_000);}

/** The buttons that bring narrations in: one file with everything, separate recordings, or a folder. On the first visit the voice of the site stands before them. */
export function PickVoices({work,main,own,disabled,children}:{work:ReturnType<typeof useSoundWork>;main?:boolean;/** Narrations were here before, so their file comes first. */own?:boolean;disabled?:boolean;children?:ReactNode}){
  const files=useRef<HTMLInputElement>(null),dir=useRef<HTMLInputElement>(null);
  const take=(input:HTMLInputElement)=>{const given=Array.from(input.files??[]);input.value='';addVoices(work,given);};
  return <>
    <input ref={files} type="file" multiple hidden accept={voiceFiles} onChange={e=>take(e.currentTarget)}/><input ref={dir} type="file" hidden {...folder} onChange={e=>take(e.currentTarget)}/>
    {work.status?<div className="auto-setup-work"><p role="status">{work.status}</p><progress aria-label="Добавляю озвучки"/><button type="button" className={main?'btn':'text-button'} onClick={work.stop}>Остановить</button></div>:
      main?<div className="start-keys">{(own?['file','site','dir']:['site','file','dir']).map((key,i)=><button type="button" className={`${i?'btn':'btn solid tall'}${key==='file'?' auto-go':''}`} key={key} disabled={disabled} onClick={()=>key==='site'?void work.run(addSiteVoices):(key==='file'?files:dir).current?.click()}>{key==='site'?<><Icon name="star"/>{i?'Голос сайта':'Взять голос сайта'}</>:key==='file'?<><Icon name="voice"/>{i?'Свой файл':'Выбрать файл'}</>:<><Glyph name="folder-open"/>Своя папка</>}</button>)}</div>:
      <div className="pair"><button type="button" className="btn" disabled={disabled} title="Файл со всеми озвучками, MP3, WAV или M4A" onClick={()=>files.current?.click()}><Icon name="plus"/>Добавить</button><button type="button" className="btn" disabled={disabled} onClick={()=>dir.current?.click()}><Glyph name="folder-open"/>Из папки</button></div>}
    {children}
    {work.problem&&<p className="auto-problem" role="alert">{work.problem}</p>}{work.note&&<p className="auto-note" role="status">{work.note}</p>}
  </>;
}

/** Every narration that is switched on takes its turn. A click on the name opens its words. */
export function Voices({kit,next,heard,busy,work,onKit}:{kit:Kit;/** Who speaks in the next reel. */next?:string;/** Who speaks in the reel on the page. */heard?:string;busy:boolean;work:ReturnType<typeof useSoundWork>;onKit:(kit:Kit)=>void}){
  const {voices}=kit,sounds=useLibrary(kit),[open,setOpen]=useState(''),[playing,setPlaying]=useState(''),[packing,setPacking]=useState(''),[problem,setProblem]=useState('');
  const audio=useRef<{play:HTMLAudioElement;url:string}|null>(null),on=voices.filter(v=>!v.off).length,chosen=voices.find(v=>v.soundId===open);
  const quiet=()=>{if(audio.current){audio.current.play.pause();URL.revokeObjectURL(audio.current.url);audio.current=null;}setPlaying('');};
  useEffect(()=>quiet,[]);
  async function listen(id:string){
    const same=playing===id;quiet();if(same)return;
    try{const url=URL.createObjectURL(await loadSound(id)),play=new Audio(url);audio.current={play,url};play.onended=quiet;setPlaying(id);setProblem('');await play.play();}
    catch(error){if((error as Error)?.name!=='AbortError'){quiet();setProblem('Этой озвучки больше нет в браузере. Добавь её ещё раз.');}}
  }
  async function pack(){
    setPacking('Собираю файл…');setProblem('');
    try{save(await createVoicePack(kit,{onProgress:(done,total)=>setPacking(`Собираю файл: ${done} из ${total}`)}),'Озвучки и музыка для сайта'+PACK_TYPE);}catch(error){setProblem(messageOf(error));}finally{setPacking('');}
  }
  return <section className="voices"><h3>Озвучки<small>{voices.length>1?on===voices.length?`${on}, по очереди`:`${on} из ${voices.length}`:''}</small></h3>
    <p>{voices.length>1?'В каждом ролике одна, целиком и с самого начала. В следующем уже другая.':'Звучит целиком, с самого начала и громче всего остального. Добавь ещё, и они пойдут по очереди.'}</p>
    <ul>{voices.map(v=>{const gone=!!sounds&&!sounds.some(s=>s.id===v.soundId);return <li key={v.soundId} data-off={v.off} data-open={v.soundId===open||undefined}>
      <button type="button" className="icon-button" aria-label={`${playing===v.soundId?'Остановить':'Послушать'} «${v.name}»`} disabled={gone} onClick={()=>void listen(v.soundId)}><Glyph name={playing===v.soundId?'stop-fill':'play-fill'} size={14}/></button>
      <button type="button" className="voice-name" aria-expanded={v.soundId===open} title="Слова и удаление" onClick={()=>setOpen(v.soundId===open?'':v.soundId)}><strong>{v.name}</strong><small>{gone?'нет в браузере':v.soundId===heard?`${seconds(v.duration)}, в этом ролике`:v.soundId===next&&voices.length>1?`${seconds(v.duration)}, следующая`:seconds(v.duration)}</small></button>
      <input type="checkbox" checked={!v.off} disabled={busy||!v.off&&on<2} aria-label={`Брать «${v.name}» в ролики`} title={!v.off&&on<2?'Нужна хотя бы одна':v.off?'Не участвует':'Участвует по очереди'} onChange={e=>{const {off:_off,...rest}=v;onKit(withVoice(kit,e.target.checked?rest:{...rest,off:true}));}}/>
      {v===chosen&&<fieldset disabled={busy} className="voice-open"><Words key={v.soundId} voice={v} onChange={words=>onKit(withVoice(kit,{...v,words}))}/>
        <div><button type="button" className="text-button" title="Файл со словами и их временем" onClick={()=>save(new Blob([wordsFile(v)],{type:'application/json'}),`${v.name.replace(/[\\/:*?"<>|]+/g,'-')}-слова.json`)}>Слова в файл</button>{voices.length>1&&<button type="button" className="text-button" onClick={()=>{if(playing===v.soundId)quiet();setOpen('');onKit({...kit,voices:voices.filter(x=>x!==v)});}}>Убрать из списка</button>}</div></fieldset>}
    </li>;})}</ul>
    <PickVoices work={work} disabled={busy||voices.length>=MAX_VOICES}/>
    {packing?<p role="status">{packing}</p>:<div><button type="button" className="text-button" title="Все озвучки со словами и музыка: для другого браузера или телефона" onClick={()=>void pack()}>Сохранить всё одним файлом</button></div>}
    {problem&&<p className="auto-problem" role="alert">{problem}</p>}
  </section>;
}

function Words({voice,onChange}:{voice:VoiceKit;onChange:(words:VoiceKit['words'])=>void}){
  const [at,setAt]=useState<number|null>(null),audio=useRef<HTMLAudioElement|null>(null),url=useRef(''),timer=useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(()=>()=>{audio.current?.pause();clearTimeout(timer.current);if(url.current)URL.revokeObjectURL(url.current);},[]);
  const word=at===null?undefined:voice.words[at];
  function set(patch:Partial<VoiceKit['words'][number]>){
    if(at===null||!word)return;
    const low=voice.words[at-1]?.end??0,high=voice.words[at+1]?.start??voice.duration,next={...word,...patch};
    next.start=Math.min(Math.max(next.start,low),high-.04);next.end=Math.max(next.start+.04,Math.min(next.end,high));
    if(!next.accent)delete next.accent;
    onChange(voice.words.map((w,i)=>i===at?next:w));
  }
  async function listen(){
    if(!word)return;
    try{
      if(!audio.current){url.current=URL.createObjectURL(await loadSound(voice.soundId));audio.current=new Audio(url.current);}
      const from=Math.max(0,word.start-.25);audio.current.currentTime=from;await audio.current.play();
      clearTimeout(timer.current);timer.current=setTimeout(()=>audio.current?.pause(),(word.end+.2-from)*1000);
    }catch{/* The word list stays usable without sound. */}
  }
  return <>
    <small>Нажми на слово, чтобы исправить его или выделить цветом.</small>
    <div className="word-list">{voice.words.map((w,i)=><button type="button" key={i} aria-pressed={i===at} data-accent={w.accent} onClick={()=>setAt(i===at?null:i)}>{w.text}</button>)}</div>
    {word&&<div className="word-edit" key={at}>
      <label className="field"><span>Слово</span><input defaultValue={word.text} maxLength={60} onBlur={e=>{const text=e.target.value.trim();if(isSubtitleToken(text)&&text!==word.text)set({text});else e.target.value=word.text;}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
      <label className="field"><span>С</span><input type="number" step=".01" min="0" defaultValue={word.start.toFixed(2)} onBlur={e=>set({start:Number(e.target.value)||0})}/></label>
      <label className="field"><span>До</span><input type="number" step=".01" min="0" defaultValue={word.end.toFixed(2)} onBlur={e=>set({end:Number(e.target.value)||0})}/></label>
      <label className="toggle"><span>Цветом</span><input type="checkbox" checked={!!word.accent} onChange={e=>set({accent:e.target.checked||undefined})}/></label>
      <button type="button" className="btn" onClick={()=>void listen()}><Icon name="play" size={15}/>Послушать</button>
    </div>}
  </>;
}
