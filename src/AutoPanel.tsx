import {useEffect,useRef,useState,useSyncExternalStore,type DragEvent,type InputHTMLAttributes} from 'react';
import {runner} from './auto/live';
import {addVoice,MAX_LOOK,MIN_LOOK,openKit,readKit,useVoice,voiceCandidates,withVoice,wordsFile,writeKit,type Kit,type VoiceKit} from './auto/kit';
import {DEFAULT_INVITE,DEFAULT_POST,MAX_POST,parseHeadings,postText,type InviteTexts} from './auto/invite';
import {countRatings,usedClips,type Complaint,type ReelRecord} from './auto/memory';
import {describeRules} from './auto/ratings';
import type {Chosen,Reel,Stage} from './auto/runner';
import {BUILT_IN_PHRASES,parsePhrases,plural} from './auto/titles';
import {confirmed} from './auto/plan';
import {elapsedLabel} from './editor-ui';
import {OUTRO_LIMITS} from './outro';
import {listSounds,loadSound,type SavedSound} from './sound-library';
import {isSubtitleToken} from './subtitles';
import {ToolIcon} from './StudioControls';
import {loadVideo} from './video-archive';
import './auto.css';

export const useAuto=()=>useSyncExternalStore(runner.subscribe,runner.get);
type Props={
  /** The editor is saving a video or reading files: the encoder is taken. */
  blocked:boolean;
  /** Pressed before the voice was chosen: starts by itself after the setup. */
  waiting:{chosen?:Chosen[]}|null;onWaited:()=>void;
  onEdit:()=>Promise<void>;onFeed:()=>void;
};
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const icons={
  star:'M12 3l2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3z',
  file:'M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5',down:'M12 4v12m-5-5 5 5 5-5M4 15v5h16v-5',
  again:'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',
  next:'M5 5l9 7-9 7zM18 5v14',cut:'M9 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8 9l12 11M8 15 20 4',
  play:'m8 5 11 7-11 7z',stop:'M6 6h12v12H6z',copy:'M9 9h11v11H9zM5 15H4V4h11v1',voice:'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
};
const Icon=({name}:{name:keyof typeof icons})=><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]}/></svg>;
const stages:Record<Stage,string>={search:'Ищу ролик',download:'Скачиваю',scan:'Ищу бои',render:'Собираю',save:'Проверяю и сохраняю'};
const order=Object.keys(stages) as Stage[];
const complaints:Record<Complaint,string>={kills:'Слабые киллы',gaps:'Есть паузы',quality:'Плохая картинка',effects:'Много эффектов'};
const amount=(n:number,digits=1)=>n.toLocaleString('ru-RU',{maximumFractionDigits:digits});
const folder={webkitdirectory:''} as InputHTMLAttributes<HTMLInputElement>;

export default function AutoPanel({blocked,waiting,onWaited,onEdit,onFeed}:Props){
  const {job,reel,problem,notice,memory}=useAuto();
  const [kit,setKit]=useState(readKit),[lost,setLost]=useState(''),[trouble,setTrouble]=useState(''),[opening,setOpening]=useState(false),[over,setOver]=useState(false);
  const [past,setPast]=useState<{record:ReelRecord;url:string}|null>(null);
  const picker=useRef<HTMLInputElement>(null),voice=kit.voices[0],ready=!!voice&&!lost;
  // The settings may outlive the sound, for example after the browser was cleaned.
  useEffect(()=>{let live=true;if(voice)openKit(kit).then(()=>{if(live)setLost('');},error=>{if(live)setLost(messageOf(error));});return()=>{live=false;};},[voice?.soundId,kit.music?.soundId]);
  useEffect(()=>()=>{if(past)URL.revokeObjectURL(past.url);},[past]);
  useEffect(()=>{if(reel)setPast(null);},[reel?.id]);
  function change(next:Kit){try{writeKit(next);setKit(next);setTrouble('');}catch(error){setTrouble(messageOf(error));}}
  const busy=!!job||blocked||opening;
  function start(work:()=>Promise<boolean>){if(busy)return;setTrouble('');setPast(null);void work();}
  function pick(files:FileList|File[]|null){
    // The browser empties this very list when the picker is cleared.
    const given=Array.from(files??[]),videos=given.filter(f=>f.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)).slice(0,5);
    if(picker.current)picker.current.value='';
    if(!given.length)return;
    if(!videos.length){setTrouble('Нужен видеофайл: MP4, MOV или WebM.');return;}
    start(()=>runner.edit(videos.map(file=>({file}))));
  }
  function drop(event:DragEvent){setOver(false);if(!event.dataTransfer.types.includes('Files'))return;event.preventDefault();if(ready)pick(event.dataTransfer.files);}
  async function edit(){
    if(busy)return;
    setOpening(true);setTrouble('');
    try{await onEdit();}catch(error){setTrouble(messageOf(error));}finally{setOpening(false);}
  }
  async function watch(record:ReelRecord){
    if(!record.video)return;
    try{const blob=await loadVideo(record.video);setTrouble('');setPast({record,url:URL.createObjectURL(blob)});window.scrollTo({top:0,behavior:'instant'});}
    catch{setTrouble('Этого ролика больше нет в «Моих видео».');}
  }
  if(!ready)return <section className="auto" aria-labelledby="auto-title">
    <header className="auto-head"><h1 id="auto-title">Автомонтаж</h1><p>Одна кнопка: сайт сам найдёт ролик, вырежет киллы, наложит твою озвучку, субтитры и логотип.</p></header>
    <Setup kit={kit} lost={lost} blocked={blocked} onReady={next=>{setKit(next);setLost('');if(waiting){onWaited();void(waiting.chosen?runner.edit(waiting.chosen):runner.auto());}}}/>
  </section>;
  const shown=past?{url:past.url,name:past.record.name}:reel;
  const recent=[...memory.reels].reverse().filter(r=>r.video&&r.id!==reel?.id).slice(0,6);
  return <section className="auto" aria-labelledby="auto-title" data-over={over||undefined}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!busy)setOver(true);}}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}} onDrop={drop}>
    <header className="auto-head"><h1 id="auto-title">Автомонтаж</h1>{(over||!shown&&!job)&&<p>{over?'Отпусти файл, и я его смонтирую.':'Ролик на всю озвучку: лучшие киллы, субтитры, логотип. Всё собирается на твоём устройстве.'}</p>}</header>
    <input ref={picker} type="file" accept="video/*,.mkv" multiple hidden onChange={e=>pick(e.target.files)}/>
    <div className="auto-desk">
      <div className="auto-screen">
        {shown&&!job?<video key={shown.url} src={shown.url} controls playsInline preload="auto" aria-label="Готовый ролик"/>:
          <div className="auto-blank" data-busy={!!job||undefined}>{job?<strong>{job.progress!==null?`${Math.round(job.progress*100)}%`:'…'}</strong>:<><Icon name="play"/><span>Здесь будет готовый ролик</span></>}</div>}
      </div>
      <div className="auto-side">
        {job?<Working/>:past?<Past record={past.record} url={past.url} post={postText(kit.post,past.record.title,past.record.invite)} onBack={()=>setPast(null)}/>:reel?<Finished reel={reel} post={postText(kit.post,reel.title,reel.invite)} busy={busy} onEdit={()=>void edit()} rate={memory.reels.find(r=>r.id===reel.id)?.complaints??[]} rules={describeRules(countRatings(memory))}/>:null}
        {(problem||trouble)&&!job&&<div className="auto-problem" role="alert"><p>{trouble||problem!.text}</p>{!trouble&&problem!.offer&&<button type="button" className="auto-offer" disabled={busy} onClick={()=>start(problem!.offer==='again'?runner.again:runner.draft)}><Icon name={problem!.offer==='again'?'again':'cut'}/>{problem!.offer==='again'?'Собрать из прошлых роликов':'Собрать черновик по звуку'}</button>}{!trouble&&problem!.rest&&<button type="button" className="auto-offer" disabled={busy} onClick={()=>start(()=>runner.auto(true))}><Icon name="next"/>Взять новый как есть</button>}<button type="button" className="text-button" onClick={()=>{setTrouble('');runner.dismiss();}}>Понятно</button></div>}
        {notice&&!job&&<p className="auto-note" role="status">{notice}</p>}
        {!job&&<div className="auto-actions" data-first={!reel&&!past||undefined}>
          <button type="button" className="auto-go" disabled={busy} onClick={()=>start(runner.auto)}><Icon name={reel?'next':'star'}/><span><strong>{reel?'Найти другой':'Автомонтаж'}</strong><small>{reel?'Возьму новый ролик из ленты':'Сам найду ролик и соберу видео'}</small></span></button>
          <button type="button" disabled={busy} onClick={()=>picker.current?.click()}><Icon name="file"/><span><strong>Смонтировать свой файл</strong><small>Работает и без интернета</small></span></button>
          <button type="button" disabled={busy} onClick={onFeed}><ToolIcon name="import" size={20}/><span><strong>Выбрать в ленте</strong><small>Там кнопка «Смонтировать»</small></span></button>
        </div>}
        {blocked&&!job&&<p className="auto-note">Сейчас занят редактор. Кнопки включатся, когда он закончит.</p>}
      </div>
    </div>
    {recent.length>0&&<section className="auto-recent" aria-labelledby="auto-recent-title"><h2 id="auto-recent-title">Последние ролики</h2><ul>{recent.map(r=><li key={r.id}><button type="button" disabled={!!job} onClick={()=>void watch(r)}><Icon name="play"/><span><strong>{r.title||'Без надписи'}</strong><small>{new Date(r.at).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}{r.draft?' · черновик':''}</small></span></button></li>)}</ul></section>}
    <Settings kit={kit} voice={voice} busy={busy} onChange={change} onVoice={next=>setKit(next)}/>
  </section>;
}

function Working(){
  const {job}=useAuto(),[now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[]);
  if(!job)return null;
  const steps=order.filter(s=>job.mode==='auto'||s!=='search'&&(s!=='download'||job.stage==='download')&&(s!=='scan'||job.mode!=='remake')),at=steps.indexOf(job.stage);
  return <div className="auto-working" aria-label="Идёт монтаж">
    <ol>{steps.map((s,i)=><li key={s} data-state={i<at?'done':i===at?'now':undefined}>{i<at&&<ToolIcon name="check" size={14}/>}{stages[s]}</li>)}</ol>
    <p role="status" className={job.note===stages[job.stage]?'sr-only':undefined}>{job.note}</p>
    <progress max={1} value={job.progress??undefined} aria-label="Выполнение"/>
    <div><span>Прошло {elapsedLabel(now-job.startedAt)}</span><button type="button" onClick={runner.cancel}><Icon name="stop"/>Остановить</button></div>
    <small>Можно перейти на другие вкладки сайта, монтаж продолжится. Страницу не закрывай.</small>
  </div>;
}

/** What to write under the video when it is published. */
function Post({text}:{text:string}){
  const [state,setState]=useState<'copied'|'failed'|''>('');
  useEffect(()=>setState(''),[text]);
  return <div className="auto-post"><p>{text}</p><button type="button" onClick={()=>void navigator.clipboard.writeText(text).then(()=>setState('copied'),()=>setState('failed'))}>{state==='copied'?<ToolIcon name="check" size={18}/>:<Icon name="copy"/>}{state==='copied'?'Скопировано':'Скопировать подпись'}</button>{state==='failed'&&<small role="alert">Браузер не дал скопировать. Выдели текст и нажми Ctrl+C.</small>}</div>;
}
function Finished({reel,post,busy,onEdit,rate,rules}:{reel:Reel;post:string;busy:boolean;onEdit:()=>void;rate:Complaint[];rules:string[]}){
  const {edit}=reel,sure=edit.scenes.flatMap(s=>s.events).filter(confirmed).length,maybe=edit.eliminations-sure;
  const originals=reel.material.flatMap(m=>m.clip??[]);
  return <div className="auto-finished">
    <p className="auto-ready"><ToolIcon name="check"/>{reel.draft?'Черновик готов':'Готово'}<span>за {elapsedLabel(reel.seconds*1000)}</span></p>
    <h2>{reel.title}</h2>
    {reel.draft&&<p className="auto-draft">{edit.guesses?`Подтверждённых киллов не хватило. ${edit.guesses} ${plural(edit.guesses,'момент выбран','момента выбраны','моментов выбраны')} только по звуку, проверь их.`:'Киллов в записи немного, поэтому подводка к ним длиннее обычной.'}</p>}
    <ul className="auto-facts">
      <li>{amount(reel.duration)} с</li><li>{sure} {plural(sure,'килл','килла','киллов')}{edit.knocks>0&&`, ${edit.knocks} ${plural(edit.knocks,'нок','нока','ноков')}`}{maybe>0&&`, ещё ${maybe} под вопросом`}</li><li>{edit.segments.length} {plural(edit.segments.length,'сцена','сцены','сцен')}</li>
      <li>{reel.width}×{reel.height}, {reel.fps} к/с</li><li>Исходник {[...new Set(reel.material.map(m=>`${m.scan.width}×${m.scan.height}, ${Math.round(m.scan.fps)} к/с`))].join('; ')}</li>
      {!!reel.settings.cutTop&&<li>Чужое название сверху срезано</li>}{reel.names.left&&<li>Ниже осталась чужая надпись или наклейка</li>}
      {originals.map((c,i)=><li key={c.id}><a href={c.url} target="_blank" rel="noreferrer">Ролик{originals.length>1&&` ${i+1}`} на Kuaishou</a></li>)}
    </ul>
    <div className="auto-buttons">
      <a className="auto-download" href={reel.url} download={reel.name}><Icon name="down"/>Скачать</a>
      <button type="button" disabled={busy} onClick={()=>void runner.remake()}><Icon name="again"/>Переделать</button>
      <button type="button" disabled={busy} onClick={onEdit}><Icon name="cut"/>Править вручную</button>
    </div>
    <Post text={post}/>
    {reel.saved?<p className="auto-saved"><ToolIcon name="check" size={15}/>Копия лежит в «Моих видео»</p>:<p className="auto-saved" role="alert">Не сохранилось в «Мои видео»: {reel.saveProblem} <button type="button" className="text-button" onClick={()=>void runner.keep()}>Попробовать ещё раз</button></p>}
    <div className="auto-rate" role="group" aria-label="Что не так с роликом"><span>Что не так?</span>{(Object.keys(complaints) as Complaint[]).map(c=><button type="button" key={c} aria-pressed={rate.includes(c)} onClick={()=>runner.rate(reel.id,c)}>{complaints[c]}</button>)}</div>
    {rate.length>0&&<p className="auto-note" role="status">Учту в следующих роликах. {rules.join(' ')}</p>}
  </div>;
}
function Past({record,url,post,onBack}:{record:ReelRecord;url:string;post:string;onBack:()=>void}){
  return <div className="auto-finished"><p className="auto-ready">Прошлый ролик</p><h2>{record.title||'Без надписи'}</h2>
    <div className="auto-buttons"><a className="auto-download" href={url} download={record.name}><Icon name="down"/>Скачать</a><button type="button" onClick={onBack}>Закрыть</button></div>
    <Post text={post}/>
  </div>;
}

/** The list of clips that are already in finished videos lies next to the voice. Without it another browser would take the same fights again. */
async function takeUsed(files:readonly File[]){for(const f of files)if(/^used-sources.*\.txt$/i.test(f.name)&&f.size<1e6)runner.markUsed(await f.text());}
function useVoicePicker(onReady:(kit:Kit)=>void){
  const [status,setStatus]=useState(''),[problem,setProblem]=useState(''),work=useRef<AbortController|null>(null);
  useEffect(()=>()=>work.current?.abort(),[]);
  async function run(task:(signal:AbortSignal)=>Promise<Kit>){
    if(work.current)return;
    const controller=work.current=new AbortController();setProblem('');setStatus('Открываю…');
    try{onReady(await task(controller.signal));}
    catch(error){if(!controller.signal.aborted)setProblem(messageOf(error));}
    finally{work.current=null;setStatus('');}
  }
  return {status,problem,stop:()=>work.current?.abort(),
    files:(list:FileList|null)=>{const files=Array.from(list??[]);if(files.length)void run(async signal=>{await takeUsed(files);return addVoice(files,signal,setStatus);});},
    saved:(sound:SavedSound)=>void run(async signal=>useVoice(sound,await loadSound(sound.id),[],signal,setStatus))};
}

function Setup({kit,lost,blocked,onReady}:{kit:Kit;lost:string;blocked:boolean;onReady:(kit:Kit)=>void}){
  const files=useRef<HTMLInputElement>(null),dir=useRef<HTMLInputElement>(null),pick=useVoicePicker(onReady);
  const [sounds,setSounds]=useState<SavedSound[]>([]);
  useEffect(()=>{let live=true;void voiceCandidates().then(list=>{if(live)setSounds(list);}).catch(()=>{});return()=>{live=false;};},[]);
  return <div className="auto-setup">
    <Icon name="voice"/>
    <h2>{lost?'Озвучка пропала из браузера':'Один раз выбери озвучку'}</h2>
    <p>{lost||'Она ляжет под каждый ролик целиком, без изменений. Файл останется в этом браузере, второй раз выбирать не придётся. Логотип hsoftt уже есть на сайте.'}</p>
    <input ref={files} type="file" multiple hidden accept="audio/*,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac,.json,.txt" onChange={e=>{pick.files(e.target.files);e.target.value='';}}/>
    <input ref={dir} type="file" hidden {...folder} onChange={e=>{pick.files(e.target.files);e.target.value='';}}/>
    {pick.status?<div className="auto-setup-work"><p role="status">{pick.status}</p><progress aria-label="Готовлю озвучку"/><button type="button" onClick={pick.stop}>Остановить</button></div>:<>
      <div className="auto-setup-actions">
        <button type="button" className="auto-go" disabled={blocked} onClick={()=>files.current?.click()}><Icon name="file"/><span><strong>Выбрать файл озвучки</strong><small>MP3, WAV или M4A</small></span></button>
        <button type="button" disabled={blocked} onClick={()=>dir.current?.click()}><ToolIcon name="videos" size={20}/><span><strong>Выбрать всю папку</strong><small>Возьму озвучку, её слова и список прошлых роликов</small></span></button>
      </div>
      {sounds.length>0&&<div className="auto-setup-saved"><span>Или возьми из «Твоих звуков»:</span>{sounds.slice(0,6).map(s=><button type="button" key={s.id} disabled={blocked} onClick={()=>pick.saved(s)}>{s.name} · {Math.round(s.duration)} с</button>)}</div>}
      {kit.voices.length===0&&<small>Слова для субтитров распознаются здесь же, на устройстве. В первый раз загрузится модель речи, 225 МБ. Если рядом с озвучкой лежит файл со словами, выбери и его, тогда модель не нужна.</small>}
    </>}
    {pick.problem&&<p className="auto-problem" role="alert">{pick.problem}</p>}
  </div>;
}

function Settings({kit,voice,busy,onChange,onVoice}:{kit:Kit;voice:VoiceKit;busy:boolean;onChange:(kit:Kit)=>void;onVoice:(kit:Kit)=>void}){
  const {memory}=useAuto(),files=useRef<HTMLInputElement>(null),pick=useVoicePicker(onVoice),[sounds,setSounds]=useState<SavedSound[]>([]),[phrases,setPhrases]=useState(()=>kit.phrases.join('\n'));
  const [open,setOpen]=useState(false),rules=describeRules(countRatings(memory),kit.look);
  useEffect(()=>{if(!open)return;let live=true;void listSounds().then(list=>{if(live)setSounds(list);}).catch(()=>{});return()=>{live=false;};},[open]);
  function saveWords(){const url=URL.createObjectURL(new Blob([wordsFile(voice)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=`${voice.name}-слова.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  return <details className="auto-settings" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary><ToolIcon name="adjust"/>Настройки автомонтажа<small>{voice.name} · {amount(voice.duration)} с</small></summary>
    <fieldset disabled={busy}>
      <section><h3>Озвучка</h3>
        <p>«{voice.name}», {amount(voice.duration,2)} с. Звучит целиком и на своей скорости.</p>
        <input ref={files} type="file" multiple hidden accept="audio/*,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac,.json,.txt" onChange={e=>{pick.files(e.target.files);e.target.value='';}}/>
        {pick.status?<p role="status">{pick.status} <button type="button" className="text-button" onClick={pick.stop}>Остановить</button></p>:<div className="auto-row"><button type="button" onClick={()=>files.current?.click()}>Сменить озвучку</button><button type="button" onClick={saveWords}>Сохранить слова в файл</button></div>}
        {pick.problem&&<p className="auto-problem" role="alert">{pick.problem}</p>}
        <Words key={voice.soundId} voice={voice} onChange={words=>onChange(withVoice(kit,{...voice,words}))}/>
      </section>
      <section><h3>Картинка</h3>
        <label>Кадр<select value={kit.frame} onChange={e=>onChange({...kit,frame:e.target.value as Kit['frame']})}><option value="auto">Сам подберу по записи</option><option value="fill">На весь экран</option><option value="whole">Весь кадр и размытый фон</option></select></label>
        <label>Смотреть на врага до выстрела <output>{amount(kit.look)} с</output><input type="range" min={MIN_LOOK} max={MAX_LOOK} step=".1" value={kit.look} onChange={e=>onChange({...kit,look:Number(e.target.value)})}/></label>
        <label>Заметность логотипа <output>{Math.round(kit.logoOpacity*100)}%</output><input type="range" min="0" max="1" step=".05" value={kit.logoOpacity} onChange={e=>onChange({...kit,logoOpacity:Number(e.target.value)})}/></label>
        <label className="auto-check"><input type="checkbox" checked={kit.effects} onChange={e=>onChange({...kit,effects:e.target.checked})}/>Лёгкое приближение на последнем килле</label>
      </section>
      <section><h3>Звук</h3>
        <label className="auto-check"><input type="checkbox" checked={kit.gameVolume==='auto'} onChange={e=>onChange({...kit,gameVolume:e.target.checked?'auto':.2})}/>Громкость игры подбирать под голос</label>
        {kit.gameVolume!=='auto'&&<label>Звук игры <output>{Math.round(kit.gameVolume*100)}%</output><input type="range" min="0" max=".6" step=".01" value={kit.gameVolume} onChange={e=>onChange({...kit,gameVolume:Number(e.target.value)})}/></label>}
        <label>Фоновая музыка<select value={kit.music?.soundId??''} onChange={e=>{const s=sounds.find(x=>x.id===e.target.value);onChange({...kit,music:s?{soundId:s.id,name:s.name,volume:kit.music?.volume??.07}:null});}}><option value="">Без музыки</option>{kit.music&&!sounds.some(s=>s.id===kit.music!.soundId)&&<option value={kit.music.soundId}>{kit.music.name}</option>}{sounds.filter(s=>s.id!==voice.soundId).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {kit.music&&<label>Громкость музыки <output>{Math.round(kit.music.volume*100)}%</output><input type="range" min="0" max=".3" step=".01" value={kit.music.volume} onChange={e=>onChange({...kit,music:{...kit.music!,volume:Number(e.target.value)}})}/></label>}
      </section>
      <section className="auto-phrases"><h3>Надписи в начале</h3>
        <label htmlFor="auto-phrases">По одной на строку. Фраза подходит к тому, что есть в ролике, и не повторяется подряд. {'{число}'} превратится в число киллов, {'{секунды}'} в длину ролика.</label>
        <textarea id="auto-phrases" rows={8} spellCheck={false} value={phrases} onChange={e=>setPhrases(e.target.value)} onBlur={()=>{const list=parsePhrases(phrases);setPhrases(list.join('\n'));onChange({...kit,phrases:list});}}/>
        <button type="button" className="text-button" onClick={()=>{setPhrases(BUILT_IN_PHRASES.join('\n'));onChange({...kit,phrases:[...BUILT_IN_PHRASES]});}}>Вернуть исходный список</button>
      </section>
      <Invitation kit={kit} onChange={onChange}/>
      <UsedClips/>
      <section><h3>Твои оценки</h3>
        {rules.length?<><ul>{rules.map(r=><li key={r}>{r}</li>)}</ul><button type="button" className="text-button" onClick={runner.resetRatings}>Сбросить оценки</button></>:<p>Пока пусто. Отметь под готовым роликом, что не понравилось, и правила отбора изменятся.</p>}
        <small>Это простые правила в этом браузере, нейросеть на оценках не учится.</small>
      </section>
    </fieldset>
  </details>;
}

/** Videos made in another browser are unknown here until the person brings the links. */
function UsedClips(){
  const {memory}=useAuto(),input=useRef<HTMLInputElement>(null),[said,setSaid]=useState(''),count=usedClips(memory).size;
  async function take(file:File|undefined){
    if(!file)return;
    try{const found=file.size<1e6?runner.markUsed(await file.text()):0;setSaid(found?`Нашёл ${found} ${plural(found,'ссылку','ссылки','ссылок')} и отметил.`:'В этом файле нет ссылок на ролики Kuaishou.');}
    catch(error){setSaid(messageOf(error));}
  }
  return <section><h3>Уже использованные ролики</h3>
    <p>{count?`Отмечено: ${count}. Новый монтаж их не берёт.`:'Каждый ролик из ленты идёт в монтаж один раз.'} Если собирал видео в другом браузере, загрузи файл со ссылками, например used-sources.txt.</p>
    <input ref={input} type="file" hidden accept=".txt,text/plain" onChange={e=>{const file=e.target.files?.[0];e.target.value='';void take(file);}}/>
    <div className="auto-row"><button type="button" onClick={()=>input.current?.click()}>Загрузить список</button></div>
    {said&&<p role="status">{said}</p>}
  </section>;
}

const inviteLabels:Record<keyof InviteTexts,string>={name:'Имя канала',note:'Строка под именем',button:'Надпись на кнопке',link:'Строка под карточкой'};
function Invitation({kit,onChange}:{kit:Kit;onChange:(kit:Kit)=>void}){
  const {invite}=kit,[headings,setHeadings]=useState(()=>invite.headings.join('\n')),[post,setPost]=useState(kit.post);
  const save=(patch:Partial<Kit['invite']>)=>onChange({...kit,invite:{...invite,...patch}});
  return <section className="auto-invite"><h3>Призыв и счётчик</h3>
    <label className="auto-check"><input type="checkbox" checked={invite.on} onChange={e=>save({on:e.target.checked})}/>Звать в Telegram на последних секундах</label>
    {invite.on&&<>
      <div className="auto-invite-texts">{(Object.keys(inviteLabels) as (keyof InviteTexts)[]).map(key=><label key={key}>{inviteLabels[key]}<input key={invite[key]} defaultValue={invite[key]} maxLength={OUTRO_LIMITS[key]} onBlur={e=>{const value=e.target.value.replace(/\s+/g,' ').trim();if(value!==invite[key])save({[key]:value||(key==='name'||key==='button'?DEFAULT_INVITE[key]:'')});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>)}</div>
      <label>Вопросы над карточкой, по одному на строку. Каждый раз новый.<textarea rows={6} spellCheck={false} value={headings} onChange={e=>setHeadings(e.target.value)} onBlur={()=>{const list=parseHeadings(headings);setHeadings(list.join('\n'));save({headings:list});}}/></label>
    </>}
    <label className="auto-check"><input type="checkbox" checked={kit.counter} onChange={e=>onChange({...kit,counter:e.target.checked})}/>Счётчик киллов наверху</label>
    <small>Появится, только когда все киллы в ролике подтверждены игрой. Иначе число могло бы врать.</small>
    <label>Подпись для публикации. {'{надпись}'} и {'{призыв}'} возьму из ролика.<textarea rows={3} maxLength={MAX_POST} spellCheck={false} value={post} onChange={e=>setPost(e.target.value)} onBlur={()=>{const text=post.trim()||DEFAULT_POST;setPost(text);onChange({...kit,post:text});}}/></label>
    <button type="button" className="text-button" onClick={()=>{setHeadings(DEFAULT_INVITE.headings.join('\n'));setPost(DEFAULT_POST);onChange({...kit,counter:true,invite:DEFAULT_INVITE,post:DEFAULT_POST});}}>Вернуть, как было</button>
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
  return <details className="auto-words"><summary>Слова субтитров ({voice.words.length})</summary>
    <p>Нажми на слово, чтобы исправить его, сдвинуть или выделить цветом.</p>
    <div className="auto-word-list">{voice.words.map((w,i)=><button type="button" key={i} aria-pressed={i===at} data-accent={w.accent} onClick={()=>setAt(i===at?null:i)}>{w.text}</button>)}</div>
    {word&&<div className="auto-word" key={at}>
      <label>Слово<input defaultValue={word.text} maxLength={60} onBlur={e=>{const text=e.target.value.trim();if(isSubtitleToken(text)&&text!==word.text)set({text});else e.target.value=word.text;}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
      <label>С<input type="number" step=".01" min="0" defaultValue={word.start.toFixed(2)} onBlur={e=>set({start:Number(e.target.value)||0})}/></label>
      <label>До<input type="number" step=".01" min="0" defaultValue={word.end.toFixed(2)} onBlur={e=>set({end:Number(e.target.value)||0})}/></label>
      <label className="auto-check"><input type="checkbox" checked={!!word.accent} onChange={e=>set({accent:e.target.checked||undefined})}/>Цветом</label>
      <button type="button" onClick={()=>void listen()}><Icon name="play"/>Послушать</button>
    </div>}
  </details>;
}
