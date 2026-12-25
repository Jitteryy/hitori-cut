import {useEffect,useMemo,useRef,useState,useSyncExternalStore,type CSSProperties,type DragEvent,type ReactNode} from 'react';
import {Ability,useLack} from './Ability';
import ArchiveFrame from './ArchiveFrame';
import {runner} from './auto/live';
import {changedKit,MAX_LOOK,MIN_LOOK,openKit,readKit,useVoice,voiceCandidates,voiceTurns,writeKit,type Kit,type VoiceKit} from './auto/kit';
import {DEFAULT_INVITE,DEFAULT_POST,MAX_POST,parseHeadings,postText,type InviteTexts} from './auto/invite';
import {countRatings,usedClips,type Complaint,type ReelRecord} from './auto/memory';
import {describeRules} from './auto/ratings';
import type {Chosen,Job,Reel,SeriesRun,Stage} from './auto/runner';
import {BUILT_IN_PHRASES,parsePhrases,plural} from './auto/titles';
import {confirmed} from './auto/plan';
import {canScan} from './auto/scan';
import {lostNote} from './auto/tunes';
import {Icon} from './AutoIcon';
import {ReelSound,SoundSettings,TunePrompt,useSoundWork,useVoiceFile} from './AutoSound';
import {addVoices,PickVoices,seconds,Voices} from './AutoVoices';
import {droppedFiles} from './dropped-files';
import {elapsedLabel} from './editor-ui';
import {endurance,useEndurance} from './endurance';
import {OUTRO_LIMITS} from './outro';
import {loadSound,type SavedSound} from './sound-library';
import {saveFolder} from './save-folder';
import {FolderChoice,SeriesChoice} from './SaveFolder';
import {readSeries,writeSeries} from './series';
import {Glyph} from './ui/Glyph';
import {Monitor} from './ui/Monitor';
import {InBar} from './ui/Shell';
import {Tabs} from './ui/Tabs';
import {Timeline,VideoLane,WaveLane,WordLane,type Row} from './ui/Timeline';
import {openVideo} from './video-archive';
import './ui/desk.css';
import './ui/reels.css';

export const useAuto=()=>useSyncExternalStore(runner.subscribe,runner.get);
type Props={
  /** The editor is saving a video or reading files: the encoder is taken. */
  blocked:boolean;
  /** Pressed before the voice was chosen: starts by itself after the setup. */
  waiting:{chosen?:Chosen[]}|null;onWaited:()=>void;
  onEdit:()=>Promise<void>;onFeed:()=>void;
};
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const stages:Record<Stage,string>={search:'Ищу ролик',download:'Скачиваю',scan:'Ищу бои',sound:'Делаю звук',render:'Собираю',save:'Проверяю и сохраняю'};
const order=Object.keys(stages) as Stage[];
const complaints:Record<Complaint,string>={kills:'Слабые киллы',gaps:'Есть паузы',quality:'Плохая картинка',effects:'Много эффектов'};
/** Without these nothing begins, and it is said before the press. */
const reelLack=()=>canScan()?null:'Здесь ролик не собрать: этот браузер не умеет разбирать видео. Открой сайт в свежем Chrome или Edge на компьютере.';
const amount=(n:number,digits=1)=>n.toLocaleString('ru-RU',{maximumFractionDigits:digits});
const SERIES_KEY='hitori-cut:auto-series';
/** Which reel of a series is in the making. */
const place=({total,made}:SeriesRun)=>total?`${Math.min(made.length+1,total)} из ${total}`:String(made.length+1);
const day=(at:number|string)=>new Date(at).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});

export default function AutoPanel({blocked,waiting,onWaited,onEdit,onFeed}:Props){
  const {job,reel,problem,notice,memory,series}=useAuto();
  const [kit,setKit]=useState(readKit),[lost,setLost]=useState(''),[trouble,setTrouble]=useState(''),[opening,setOpening]=useState(false),[over,setOver]=useState(false);
  const [lostTunes,setLostTunes]=useState<{text:string;silent:boolean}|null>(null);
  const [past,setPast]=useState<{record:ReelRecord;url:string}|null>(null),[video,setVideo]=useState<HTMLVideoElement|null>(null),[page,setPage]=useState<'reel'|'sound'|'settings'>('reel');
  const [count,setCount]=useState(()=>readSeries(SERIES_KEY)),adding=useSoundWork((next,note='')=>{
    setKit(next);setTrouble(note);setLost('');
    if(waiting&&!ready){onWaited();void(waiting.chosen?runner.edit(waiting.chosen):endurance.start({kind:'reel',of:count}));}
  // What came in before a stop is there, also the sound of a narration that was lost. Nothing begins by itself then.
  },()=>{const now=readKit();setKit(now);if(lost)openKit(now,loadSound,voiceTurns(now.voices,memory.reels)).then(()=>setLost(''),()=>{});});
  const turns=useMemo(()=>voiceTurns(kit.voices,memory.reels),[kit.voices,memory.reels]);
  const lack=useLack(reelLack),picker=useRef<HTMLInputElement>(null),voice=turns[0],ready=!!voice&&!lost;
  // The settings may outlive the sound, for example after the browser was cleaned.
  useEffect(()=>{let live=true;if(voice)openKit(kit,loadSound,turns).then(({tune,lost})=>{if(live){setLost('');setLostTunes(lost?{text:lostNote(lost,tune?.name),silent:!tune}:null);}},error=>{if(live)setLost(messageOf(error));});return()=>{live=false;};},[kit.voices.map(v=>v.soundId).join(),kit.music.on,kit.tunes.map(t=>t.soundId).join()]);
  useEffect(()=>()=>{if(past)URL.revokeObjectURL(past.url);},[past]);
  // Whoever watches an earlier reel of a series is not interrupted by the next one.
  useEffect(()=>{if(reel&&!(series&&series.total!==1))setPast(null);},[reel?.id]);
  /** `before` is what the wish was built on. */
  function change(wanted:Kit,note='',before=kit){try{const next=changedKit(before,wanted);writeKit(next);setKit(next);setTrouble(note);}catch(error){setTrouble(messageOf(error));}}
  // While only the sound is made again, the reel stays on the screen.
  const busy=!!job||blocked||opening,work=job?.mode==='sound'?null:job;
  function start(task:()=>Promise<boolean>){if(busy)return;setTrouble('');setPast(null);setPage('reel');void task();}
  /** The big button. The same click may open the folder again after a restart of the browser. */
  async function make(){
    if(busy)return;
    setOpening(true);
    try{const folder=await saveFolder.state();if(folder&&!folder.ready)await saveFolder.allow();}catch{/* The reels wait on the page then. */}finally{setOpening(false);}
    setTrouble('');setPast(null);setPage('reel');void endurance.start({kind:'reel',of:count});
  }
  function pick(files:FileList|File[]|null){
    // The browser empties this very list when the picker is cleared.
    const given=Array.from(files??[]),videos=given.filter(f=>f.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)).slice(0,5);
    if(picker.current)picker.current.value='';
    if(!given.length)return;
    if(!videos.length&&given.some(f=>/\.(hitori-sounds|mp3|wav|m4a|ogg|opus|aac|flac)$/i.test(f.name))){setPage('sound');addVoices(adding,given);return;}
    if(!videos.length){setTrouble('Нужен видеофайл: MP4, MOV или WebM.');return;}
    start(()=>runner.edit(videos.map(file=>({file}))));
  }
  function drop(event:DragEvent){setOver(false);if(!event.dataTransfer.types.includes('Files'))return;event.preventDefault();const given=droppedFiles(event.dataTransfer);if(ready)void given.then(pick);else void given.then(files=>addVoices(adding,files));}
  async function edit(){
    if(busy)return;
    setOpening(true);setTrouble('');
    try{await onEdit();}catch(error){setTrouble(messageOf(error));}finally{setOpening(false);}
  }
  async function watch(record:ReelRecord){
    if(!record.video)return;
    try{const blob=await openVideo(record.video,saveFolder.allow);setTrouble('');setPage('reel');setPast({record,url:URL.createObjectURL(blob)});document.getElementById('auto-stage')?.scrollIntoView({block:'nearest'});}
    catch(error){setTrouble(messageOf(error));}
  }
  const narration=useVoiceFile(voice?.soundId),shown=past?{url:past.url,name:past.record.name}:reel;
  if(!ready)return <section className="desk" data-plain aria-labelledby="auto-title" onDragOver={e=>e.preventDefault()} onDrop={drop}>
    <div className="stage"><Setup kit={kit} lost={lost} lack={lack} blocked={blocked} work={adding}/></div>
    <Timeline label="Дорожки будущего ролика" seconds={18} rows={planned(null,kit)}/>
  </section>;
  const recent=[...memory.reels].reverse().filter(r=>r.video||r.folder),sounding=job?.mode==='sound',said=trouble||(work?'':problem?.text??notice),going=series?.running?series:null;
  const label=count?count>1?`Собрать ${count} ${plural(count,'ролик','ролика','роликов')}`:shown?'Собрать новый ролик':'Собрать ролик':'Собирать без остановки';
  /* One white button on the page: a reel that lies nowhere yet is taken first. */
  const kept=!shown||!!(past?past.record.folder:reel?.folder),keys=<><button type="button" className={`btn tall auto-go${kept?' solid':''}`} disabled={busy||!!lack} onClick={()=>void make()}><Icon name="star"/>{label}</button>
    <button type="button" className="btn" disabled={busy||!!lack} title="Смонтировать свою запись, работает и без интернета" onClick={()=>picker.current?.click()}><Icon name="file"/>Свой файл</button><button type="button" className="btn" disabled={busy} title="Выбрать бой в ленте самому" onClick={onFeed}><Glyph name="cards"/>Из ленты</button></>;
  const howMany=<SeriesChoice value={count} disabled={busy} onChange={n=>{setCount(n);writeSeries(SERIES_KEY,n);}}/>;
  return <section className="desk" aria-labelledby="auto-title" data-over={over||undefined}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!busy)setOver(true);}}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}} onDrop={drop}>
    <h1 className="sr-only" id="auto-title">Автомонтаж</h1>
    <input ref={picker} type="file" accept="video/*,.mkv" multiple hidden onChange={e=>pick(e.target.files)}/>
    {shown&&(past||!work)&&<InBar side="right">{reel&&!past&&(reel.saved||reel.folder)&&<p className="bar-note"><Glyph name="check" size={15}/><span>{series&&series.made.length>1?`Готово роликов: ${series.made.length}`:`${reel.draft?'Черновик собран':'Собрано'} за ${elapsedLabel(reel.seconds*1000)}`}, {reel.folder?`${series&&series.made.length>1?'лежат':'лежит'} в папке «${reel.folder}»`:`${series&&series.made.length>1?'копии':'копия'} в «Моих видео»`}</span></p>}
      <a className={`btn auto-download${kept?'':' solid'}`} href={sounding&&!past?undefined:shown.url} aria-disabled={sounding&&!past||undefined} role="link" download={shown.name} onClick={()=>{if(!past&&!sounding)runner.release();}}><Icon name="down"/>Скачать MP4</a></InBar>}
    <aside className="bin" aria-label="Готовые ролики">
      {shown&&!work&&<div className="bin-make auto-actions">{keys}<div className="bin-more">{howMany}<FolderChoice/></div></div>}
      <div className="bin-title"><h2>Готовые ролики</h2>{going&&going.total!==1?<span>{going.made.length}{going.total?` из ${going.total}`:' в этот раз'}</span>:recent.length>0&&<span>{recent.length}</span>}</div>
      {recent.length?<ul className="bin-list">{recent.slice(0,24).map(r=><li key={r.id}><button type="button" disabled={!r.video||sounding} title={r.video?undefined:'Копии в браузере нет, файл лежит в твоей папке'} aria-current={past?r.id===past.record.id:shown&&!work?r.id===reel?.id:undefined} onClick={()=>{if(r.id===reel?.id&&!work)setPast(null);else void watch(r);}}>{r.video?<ArchiveFrame id={r.video}/>:<span className="va-frame"/>}<span><strong>{r.title||'Без надписи'}</strong><small>{r.video?day(r.at):`в папке «${r.folder}»`}{r.draft?', черновик':''}</small></span></button></li>)}</ul>:<p className="bin-none">Здесь появятся ролики, которые соберёт сайт.</p>}
    </aside>
    <div className="stage" id="auto-stage">
      {work&&!past?<Working/>:shown?<Monitor id={past?past.record.id:reel!.id} url={shown.url} label="Готовый ролик" marks={past?[]:reel!.parts.plan.kills} onVideo={setVideo}>{work&&<StillWorking onBack={()=>setPast(null)}/>}</Monitor>:
        <div className="start"><h2>{count===1?'Новый ролик':'Новые ролики'}</h2><p>Найду в ленте свежий бой с читами, оставлю одни киллы и положу сверху твою озвучку, выстрелы, музыку и субтитры.</p><Ability lack={lack}/><div className="start-keys auto-actions">{keys}</div><div className="start-more">{howMany}<FolderChoice/></div></div>}
      {!!said&&(!work||trouble)&&<div className="stage-note" role={trouble||problem?'alert':'status'}><p className={trouble||problem?'auto-problem':'auto-note'}>{said}</p><div>
        {!trouble&&(problem?.offer==='drop'?<button type="button" className="btn" disabled={busy} onClick={runner.release}>Он не нужен</button>
          :problem?.offer&&<button type="button" className="btn solid" disabled={busy} onClick={()=>start(problem.offer==='again'?runner.again:runner.draft)}>{problem.offer==='again'?'Собрать из прошлых роликов':'Собрать черновик по звуку'}</button>)}
        {!trouble&&problem?.rest&&<button type="button" className="btn" disabled={busy} onClick={()=>start(()=>runner.auto(true))}>Взять новый как есть</button>}
        <button type="button" className="text-button" onClick={()=>{setTrouble('');runner.dismiss();}}>Понятно</button></div></div>}
    </div>
    <aside className="inspector" aria-label="Ролик и настройки">
      <Tabs label="Ролик и настройки" value={page} onChange={setPage} tabs={{reel:'Ролик',sound:'Звук',settings:'Настройки'}}/>
      <div className="inspector-page" role="tabpanel" aria-labelledby={'side-'+page}>
        {page==='reel'&&<>
          {kit.music.on&&(lostTunes?.silent||!kit.tunes.length&&!shown)&&<TunePrompt kit={kit} lost={lostTunes?.text} disabled={busy} onKit={change}/>}
          {lostTunes&&!lostTunes.silent&&<section><p className="auto-note" role="status">{lostTunes.text}</p></section>}
          {blocked&&!work&&<section><p className="auto-note">Сейчас занят редактор. Кнопки включатся, когда он закончит.</p></section>}
          {past?<Past record={past.record} post={postText(kit.post,past.record.title,past.record.invite)} onBack={reel?()=>setPast(null):undefined}/>
            :reel&&!work?<Finished reel={reel} post={postText(kit.post,reel.title,reel.invite)} busy={busy} onEdit={()=>void edit()} rate={memory.reels.find(r=>r.id===reel.id)?.complaints??[]} rules={describeRules(countRatings(memory),kit.look)}/>:<Coming kit={kit} voice={voice} many={turns.length} onSound={()=>setPage('sound')}/>}
        </>}
        {page==='sound'&&<Sound kit={kit} voice={voice} busy={blocked||opening} reel={past||work?null:reel} job={job} blocked={blocked||opening} work={adding} onChange={change}/>}
        {page==='settings'&&<Settings kit={kit} busy={blocked||opening} onChange={change}/>}
      </div>
    </aside>
    <Timeline label={shown?'Дорожки ролика':'Дорожки будущего ролика'} video={shown&&(past||!work)?video:null} busy={!!work&&!past} seconds={past?past.record.duration:reel&&!work?reel.duration:voice.duration}
      rows={past?[{name:'Видео',glyph:'film-strip',kind:'video',children:<VideoLane url={past.url} seconds={past.record.duration} pieces={[]}/>},{name:'Звук',glyph:'waveform',kind:'voice',children:<PastWave url={past.url} seconds={past.record.duration}/>}]:reel&&!work?tracks(reel):planned(voice,kit,narration,!!work)}/>
  </section>;
}

/** The tracks of the finished reel, from the very files that sound in it. */
function tracks(reel:Reel):Row[]{
  const {plan,made}=reel.parts,ends=[...plan.cuts,reel.duration],{shots,music}=made.tracks;
  return [
    {name:'Видео',glyph:'film-strip',kind:'video',children:<VideoLane url={reel.url} seconds={reel.duration} pieces={ends.map((end,i)=>({start:i?ends[i-1]:0,length:end-(i?ends[i-1]:0)}))} kills={plan.kills}/>},
    {name:'Слова',glyph:'subtitles',kind:'words',children:<WordLane words={reel.voice.words} seconds={reel.duration}/>},
    {name:'Озвучка',glyph:'microphone',kind:'voice',children:<WaveLane file={made.tracks.voice.file} seconds={reel.duration}/>},
    {name:'Выстрелы',glyph:'crosshair',kind:'shots',empty:'Без выстрелов',children:shots&&<WaveLane file={shots.file} seconds={reel.duration}/>},
    {name:'Музыка',glyph:'music-notes',kind:'music',empty:'Без музыки',children:music&&<WaveLane file={music.file} seconds={reel.duration}/>},
  ];
}
/** Before the reel exists only the narration is certain: it already lies on its track. */
function planned(voice:VoiceKit|null,kit:Kit,file?:File,busy=false):Row[]{
  return [
    {name:'Видео',glyph:'film-strip',kind:'video',empty:busy?'':'Сюда лягут киллы'},
    {name:'Слова',glyph:'subtitles',kind:'words',empty:'Субтитры по твоей озвучке',children:voice&&<WordLane words={voice.words} seconds={voice.duration}/>},
    {name:'Озвучка',glyph:'microphone',kind:'voice',empty:voice?voice.name:'Твоя озвучка, целиком',children:voice&&file&&<WaveLane file={file} seconds={voice.duration}/>},
    {name:'Выстрелы',glyph:'crosshair',kind:'shots',empty:busy?'':kit.shots.on?'Выстрелы из самого боя':'Без выстрелов'},
    {name:'Музыка',glyph:'music-notes',kind:'music',empty:kit.music.on?kit.tunes[0]?.name??'Мелодия для фона':'Без музыки'},
  ];
}
function PastWave({url,seconds}:{url:string;seconds:number}){
  const [file,setFile]=useState<File|null>(null);
  useEffect(()=>{let live=true;void fetch(url).then(r=>r.blob()).then(b=>{if(live)setFile(new File([b],'reel.mp4'));},()=>{});return()=>{live=false;};},[url]);
  return file&&<WaveLane file={file} seconds={seconds}/>;
}

/** Over an earlier reel: the work goes on, and one click leads back to it. */
function StillWorking({onBack}:{onBack:()=>void}){
  const {job,series}=useAuto();
  return job&&<div className="still-working"><span>{series?.running&&series.total!==1?`Собираю ролик ${place(series)}`:'Собираю ролик'}: {stages[job.stage].toLowerCase()}{job.progress!==null&&`, ${Math.round(job.progress*100)}%`}</span><button type="button" className="text-button" onClick={onBack}>К монтажу</button></div>;
}
function Working(){
  const {job,series}=useAuto(),{note}=useEndurance(),[now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[]);
  if(!job)return null;
  const steps=order.filter(s=>job.mode==='auto'||s!=='search'&&(s!=='download'||job.stage==='download')&&(s!=='scan'||job.mode!=='remake')),at=steps.indexOf(job.stage),known=job.progress!==null;
  return <div className="auto-working" aria-label="Идёт монтаж">
    {series?.running&&series.total!==1&&<p className="series-place">Ролик {place(series)}</p>}
    <strong aria-hidden="true">{known?`${Math.round(job.progress!*100)}%`:'…'}</strong>
    <h2>{stages[job.stage]}</h2>
    <p role="status">{job.note===stages[job.stage]?'':job.note}</p>
    <progress className="sr-only" max={1} value={job.progress??undefined} aria-label="Выполнение"/>
    <ol style={{'--v':`${Math.round((job.progress??0)*100)}%`} as CSSProperties}>{steps.map((s,i)=><li key={s} data-state={i<at?'done':i===at?'now':undefined} data-open={i===at&&!known||undefined}><span className="sr-only">{stages[s]}</span></li>)}</ol>
    <footer><span>Прошло {elapsedLabel(now-job.startedAt)}</span><button type="button" className="btn" onClick={runner.cancel}><Icon name="stop" size={15}/>Остановить</button></footer>
    <small>{note||series?.running&&series.room||(series?.running&&series.made.length?`Уже готово: ${series.made.length}. ${series.reused?'Свежие бои в ленте кончились, поэтому беру прошлые: с другими киллами и другой озвучкой.':'Их можно смотреть и скачивать, пока собираются остальные.'}`:'Можно уйти в другой раздел сайта, монтаж продолжится. Окно не закрывай и не сворачивай, иначе ноутбук уснёт.')}</small>
  </div>;
}

/** What to write under the video when it is published. */
function Post({text}:{text:string}){
  const [state,setState]=useState<'copied'|'failed'|''>('');
  useEffect(()=>setState(''),[text]);
  return <section className="auto-post"><h3>Подпись для публикации</h3><p className="post">{text}</p><button type="button" className="btn" onClick={()=>void navigator.clipboard.writeText(text).then(()=>setState('copied'),()=>setState('failed'))}><Glyph name={state==='copied'?'check':'copy'}/>{state==='copied'?'Скопировано':'Скопировать подпись'}</button>{state==='failed'&&<small role="alert">Браузер не дал скопировать. Выдели текст и нажми Ctrl+C.</small>}</section>;
}
const Fact=({name,children}:{name:string;children:ReactNode})=><div><dt>{name}</dt><dd>{children}</dd></div>;
function Coming({kit,voice,many,onSound}:{kit:Kit;voice:VoiceKit;/** So many narrations take turns. */many:number;onSound:()=>void}){
  return <section><h2>Что получится</h2><dl className="facts">
    <Fact name="Длина">{amount(voice.duration)} с, по озвучке</Fact><Fact name="Кадр">1080×1920, 60 к/с</Fact><Fact name="Озвучка">{voice.name}</Fact>{many>1&&<Fact name="Всего озвучек">{many}, по очереди</Fact>}<Fact name="Музыка">{kit.music.on?kit.tunes[0]?.name??'не выбрана':'без музыки'}</Fact>
    <Fact name="Счётчик киллов">{kit.counter?'да':'нет'}</Fact><Fact name="Зову в Telegram">{kit.invite.on?kit.invite.name:'нет'}</Fact>
  </dl><button type="button" className="btn" onClick={onSound}><Glyph name="sliders-horizontal"/>Настроить звук</button></section>;
}
function Finished({reel,post,busy,onEdit,rate,rules}:{reel:Reel;post:string;busy:boolean;onEdit:()=>void;rate:Complaint[];rules:string[]}){
  const {edit}=reel,sure=edit.scenes.flatMap(s=>s.events).filter(confirmed).length,maybe=edit.eliminations-sure,scenes=reel.parts.plan.cuts.length+1;
  const originals=reel.material.flatMap(m=>m.clip??[]);
  return <div className="auto-finished">
    <section><h2>{reel.title}</h2>
      {reel.draft&&<p className="warn-line">{edit.guesses?`Подтверждённых киллов не хватило. ${edit.guesses} ${plural(edit.guesses,'момент выбран','момента выбраны','моментов выбраны')} только по звуку, проверь их.`:'Киллов в записи немного, поэтому подводка к ним длиннее обычной.'}</p>}
      <dl className="facts auto-facts">
        <Fact name="Киллы">{sure}{edit.knocks>0&&`, ${edit.knocks} ${plural(edit.knocks,'нок','нока','ноков')}`}{maybe>0&&`, ещё ${maybe} под вопросом`}</Fact>
        <Fact name="Длина">{amount(reel.duration)} с, {scenes} {plural(scenes,'сцена','сцены','сцен')}</Fact><Fact name="Озвучка">{reel.voice.name}</Fact><Fact name="Видео">{reel.width}×{reel.height}, {reel.fps} к/с</Fact>
        <Fact name="Исходник">{originals.map((c,i)=><span key={c.id}><a href={c.url} target="_blank" rel="noreferrer">Kuaishou{originals.length>1&&` ${i+1}`}</a>, </span>)}{[...new Set(reel.material.map(m=>`${m.scan.width}×${m.scan.height}`))].join('; ')}</Fact>
        {!!reel.names.cut&&<Fact name="Сверху">чужое название срезано</Fact>}{reel.names.left&&<Fact name="Внимание">ниже осталась чужая надпись</Fact>}
      </dl>
      <div className="pair"><button type="button" className="btn" disabled={busy} onClick={()=>void runner.remake()}><Icon name="again"/>Другая сборка</button><button type="button" className="btn" disabled={busy} onClick={onEdit}><Icon name="cut"/>В редактор</button></div>
      {reel.folderProblem&&<p className="warn-line" role="alert">В папку не легло. {reel.folderProblem}</p>}
      {reel.saved?<p className="sr-only auto-saved">Копия лежит в «Моих видео»</p>:<p className="warn-line auto-saved" role="alert">Не сохранилось в «Мои видео»: {reel.saveProblem} <button type="button" className="text-button" onClick={()=>void runner.keep()}>Попробовать ещё раз</button></p>}
    </section>
    <Post text={post}/>
    <section className="auto-rate"><h3 id="rate-title">Что не понравилось?</h3><div className="chips" role="group" aria-labelledby="rate-title">{(Object.keys(complaints) as Complaint[]).map(c=><button type="button" className="chip" key={c} aria-pressed={rate.includes(c)} onClick={()=>runner.rate(reel.id,c)}>{complaints[c]}</button>)}</div>
      {rate.length>0&&<p className="auto-note" role="status">Учту в следующих роликах. {rules.join(' ')}</p>}</section>
  </div>;
}
function Past({record,post,onBack}:{record:ReelRecord;post:string;onBack?:()=>void}){
  return <div className="auto-finished"><section><h2>{record.title||'Без надписи'}</h2><dl className="facts"><Fact name="Собран">{day(record.at)}</Fact><Fact name="Длина">{seconds(record.duration)}</Fact>{record.told&&<Fact name="Озвучка">{record.told}</Fact>}{record.folder&&<Fact name="Папка">{record.folder}</Fact>}</dl>{onBack&&<button type="button" className="btn" onClick={onBack}>К последнему ролику</button>}</section><Post text={post}/></div>;
}

/** The first visit: one press, and the big button works. Whatever is dropped, picked or pressed here is one work, so only its last words stand under the buttons. */
function Setup({kit,lost,lack,blocked,work}:{kit:Kit;lost:string;lack:string|null;blocked:boolean;work:ReturnType<typeof useSoundWork>}){
  const [sounds,setSounds]=useState<SavedSound[]>([]);
  useEffect(()=>{let live=true;void voiceCandidates().then(list=>{if(live)setSounds(list);}).catch(()=>{});return()=>{live=false;};},[]);
  const saved=(sound:SavedSound)=>void work.run(async(signal,report)=>({kit:await useVoice(sound,await loadSound(sound.id),[],signal,report)}));
  return <div className="start auto-setup">
    <h2 id="auto-title">{lost?'Озвучки пропали из браузера':'Кто говорит в роликах?'}</h2>
    <p>{lost||'Выбрать нужно один раз. Дальше только кнопка: бои, выстрелы, музыку и субтитры сайт подберёт сам.'}</p>
    <Ability lack={lack}/>
    <PickVoices work={work} main own={!!lost} disabled={blocked}>
      {!work.status&&sounds.length>0&&<div className="chips auto-setup-saved"><small>Уже лежат в этом браузере:</small>{sounds.slice(0,3).map(s=><button type="button" className="chip" key={s.id} disabled={blocked} onClick={()=>saved(s)}>{s.name}, {Math.round(s.duration)} с</button>)}</div>}
      {!work.status&&<small>Голос сайта это 6 готовых озвучек про читы и музыка к ним, вместе 6 МБ. Свой файл это «Озвучки и музыка для сайта» или MP3, можно перетащить сюда.{kit.voices.length===0&&' Слова в MP3 сайт распознает сам, для этого один раз загрузит 225\u00a0МБ.'}</small>}
    </PickVoices>
  </div>;
}

/** Everything that is heard. With a finished reel the volumes change that reel and stay for the next ones. */
function Sound({kit,voice,busy,reel,job,blocked,work,onChange}:{kit:Kit;voice:VoiceKit;busy:boolean;reel:Reel|null;job:Job|null;blocked:boolean;work:ReturnType<typeof useSoundWork>;onChange:(kit:Kit,note?:string,before?:Kit)=>void}){
  return <>
    {reel?.sound?<ReelSound sound={reel.sound} job={job} kit={kit} disabled={blocked||!!job&&job.mode!=='sound'} onKit={next=>onChange(next,'',readKit())}/>:<fieldset disabled={busy}><SoundSettings kit={kit} onKit={onChange}/></fieldset>}
    <Voices kit={kit} next={voice.soundId} heard={reel?.voice.soundId} busy={busy} work={work} onKit={onChange}/>
  </>;
}
const Fold=({name,note,open,children}:{name:string;note?:string;open?:boolean;children:ReactNode})=><details className="fold" open={open}><summary>{name}{note&&<small>{note}</small>}</summary><div>{children}</div></details>;
const Slide=({name,said,value,min,max,step,onChange}:{name:string;said:string;value:number;min:number;max:number;step:number;onChange:(value:number)=>void})=><label className="field"><span>{name}<output>{said}</output></span><input type="range" min={min} max={max} step={step} value={value} style={{'--v':`${(value-min)/(max-min)*100}%`} as CSSProperties} onChange={e=>onChange(Number(e.target.value))}/></label>;
const Toggle=({name,note,on,onChange}:{name:string;note?:string;on:boolean;onChange:(on:boolean)=>void})=><label className="toggle"><span>{name}{note&&<small>{note}</small>}</span><input type="checkbox" checked={on} onChange={e=>onChange(e.target.checked)}/></label>;

function Settings({kit,busy,onChange}:{kit:Kit;busy:boolean;onChange:(kit:Kit)=>void}){
  const {memory}=useAuto(),[phrases,setPhrases]=useState(()=>kit.phrases.join('\n')),rules=describeRules(countRatings(memory),kit.look);
  return <fieldset disabled={busy} className="auto-settings">
    <Fold name="Картинка" open>
      <label className="field"><span>Кадр</span><select value={kit.frame} onChange={e=>onChange({...kit,frame:e.target.value as Kit['frame']})}><option value="auto">Сам подберу по записи</option><option value="fill">На весь экран</option><option value="whole">Весь кадр и размытый фон</option></select></label>
      <Slide name="Смотреть на врага до выстрела" said={`${amount(kit.look)} с`} min={MIN_LOOK} max={MAX_LOOK} step={.1} value={kit.look} onChange={look=>onChange({...kit,look})}/>
      <Slide name="Заметность логотипа" said={`${Math.round(kit.logoOpacity*100)}%`} min={0} max={1} step={.05} value={kit.logoOpacity} onChange={logoOpacity=>onChange({...kit,logoOpacity})}/>
      <Toggle name="Приближение на последнем килле" on={kit.effects} onChange={effects=>onChange({...kit,effects})}/>
      <Toggle name="Счётчик киллов наверху" note="Только когда все киллы подтвердила сама игра" on={kit.counter} onChange={counter=>onChange({...kit,counter})}/>
    </Fold>
    <Fold name="Надписи в начале" note={String(kit.phrases.length)}>
      <label className="field"><span>По одной на строку</span><textarea id="auto-phrases" rows={9} spellCheck={false} value={phrases} onChange={e=>setPhrases(e.target.value)} onBlur={()=>{const list=parsePhrases(phrases);setPhrases(list.join('\n'));onChange({...kit,phrases:list});}}/></label>
      <small>Беру ту, что подходит к ролику, и не повторяю подряд. {'{число}'} станет числом киллов, {'{секунды}'} длиной ролика.</small>
      <div><button type="button" className="text-button" onClick={()=>{setPhrases(BUILT_IN_PHRASES.join('\n'));onChange({...kit,phrases:[...BUILT_IN_PHRASES]});}}>Вернуть исходный список</button></div>
    </Fold>
    <Invitation kit={kit} onChange={onChange}/>
    <UsedClips/>
    <Fold name="Твои оценки">
      {rules.length?<><ul className="rules">{rules.map(r=><li key={r}><p>{r}</p></li>)}</ul><div><button type="button" className="text-button" onClick={runner.resetRatings}>Сбросить оценки</button></div></>:<p>Пока пусто. Отметь у готового ролика, что не понравилось, и правила отбора изменятся.</p>}
      <small>Это простые правила в этом браузере, нейросеть на оценках не учится.</small>
    </Fold>
  </fieldset>;
}

/** Videos made in another browser are unknown here until the person brings the links. */
function UsedClips(){
  const {memory}=useAuto(),input=useRef<HTMLInputElement>(null),[said,setSaid]=useState(''),count=usedClips(memory).size;
  async function take(file:File|undefined){
    if(!file)return;
    try{const found=file.size<1e6?runner.markUsed(await file.text()):0;setSaid(found?`Нашёл ${found} ${plural(found,'ссылку','ссылки','ссылок')} и отметил.`:'В этом файле нет ссылок на ролики Kuaishou.');}
    catch(error){setSaid(messageOf(error));}
  }
  return <Fold name="Уже использованные ролики" note={count?String(count):undefined}>
    <p>{count?`Отмечено: ${count}. Новый монтаж их не берёт.`:'Каждый ролик из ленты идёт в монтаж один раз.'} Если видео собирались в другом браузере, загрузи файл со ссылками, например used-sources.txt.</p>
    <input ref={input} type="file" hidden accept=".txt,text/plain" onChange={e=>{const file=e.target.files?.[0];e.target.value='';void take(file);}}/>
    <button type="button" className="btn" onClick={()=>input.current?.click()}><Glyph name="upload-simple"/>Загрузить список</button>
    {said&&<p role="status">{said}</p>}
  </Fold>;
}

const inviteLabels:Record<keyof InviteTexts,string>={name:'Имя канала',note:'Строка под именем',button:'Надпись на кнопке',link:'Строка под карточкой'};
function Invitation({kit,onChange}:{kit:Kit;onChange:(kit:Kit)=>void}){
  const {invite}=kit,[headings,setHeadings]=useState(()=>invite.headings.join('\n')),[post,setPost]=useState(kit.post);
  const save=(patch:Partial<Kit['invite']>)=>onChange({...kit,invite:{...invite,...patch}});
  return <Fold name="Призыв и подпись">
    <Toggle name="Звать в Telegram на последних секундах" on={invite.on} onChange={on=>save({on})}/>
    {invite.on&&<>
      {(Object.keys(inviteLabels) as (keyof InviteTexts)[]).map(key=><label className="field" key={key}><span>{inviteLabels[key]}</span><input key={invite[key]} defaultValue={invite[key]} maxLength={OUTRO_LIMITS[key]} onBlur={e=>{const value=e.target.value.replace(/\s+/g,' ').trim();if(value!==invite[key])save({[key]:value||(key==='name'||key==='button'?DEFAULT_INVITE[key]:'')});}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>)}
      <label className="field"><span>Вопросы над карточкой, каждый раз новый</span><textarea rows={6} spellCheck={false} value={headings} onChange={e=>setHeadings(e.target.value)} onBlur={()=>{const list=parseHeadings(headings);setHeadings(list.join('\n'));save({headings:list});}}/></label>
    </>}
    <label className="field"><span>Подпись для публикации</span><textarea rows={4} maxLength={MAX_POST} spellCheck={false} value={post} onChange={e=>setPost(e.target.value)} onBlur={()=>{const text=post.trim()||DEFAULT_POST;setPost(text);onChange({...kit,post:text});}}/></label>
    <small>{'{надпись}'} и {'{призыв}'} возьму из ролика, {'{ссылка}'} и {'{вопрос}'} каждый раз новые.</small>
    <div><button type="button" className="text-button" onClick={()=>{setHeadings(DEFAULT_INVITE.headings.join('\n'));setPost(DEFAULT_POST);onChange({...kit,counter:true,invite:DEFAULT_INVITE,post:DEFAULT_POST});}}>Вернуть, как было</button></div>
  </Fold>;
}
