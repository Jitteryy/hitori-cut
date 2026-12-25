import {useEffect,useMemo,useRef,useState,useSyncExternalStore,type CSSProperties,type DragEvent,type ReactNode} from 'react';
import {Ability,useLack} from './Ability';
import ArchiveFrame from './ArchiveFrame';
import {Icon} from './AutoIcon';
import {AddTune,useLibrary} from './AutoSound';
import {readKit,tunesAmong} from './auto/kit';
import {runner as reels} from './auto/live';
import {shotsNote} from './auto/tunes';
import {elapsedLabel} from './editor-ui';
import {endurance,useEndurance} from './endurance';
import {clock,sizeLabel} from './project';
import {Queued,useQueued} from './Queue';
import {canSaveToFolder,fileName,saveFolder,type Finished as Ready} from './save-folder';
import {FolderChoice,SeriesChoice} from './SaveFolder';
import {readSeries,writeSeries,type Series} from './series';
import {Glyph,type GlyphName} from './ui/Glyph';
import {Monitor} from './ui/Monitor';
import {InBar,JobBadge} from './ui/Shell';
import {Tabs} from './ui/Tabs';
import {BlockLane,Timeline,VideoLane,type Row} from './ui/Timeline';
import {openVideo} from './video-archive';
import {LIMITS,WHOLE,type Line} from './youtube/contracts';
import {loadCover} from './youtube/cover-store';
import {readChoice,writeChoice,type Choice,type PastFilm} from './youtube/keep';
import {filmRunner as runner} from './youtube/live';
import {isSiteTune,SITE_TUNES} from './youtube/music-library';
import {plural} from './youtube/numbers';
import {cleanOldFilms,filmTrouble} from './youtube/render';
import {filesOf,type Film,type Offer,type Stage} from './youtube/runner';
import {place} from './youtube/timeline';
import './ui/desk.css';

export const useFilm=()=>useSyncExternalStore(runner.subscribe,runner.get);

/* The two kinds of montage. The choice lives outside React, because the editor and the feed open the short one directly. */
type Kind='reel'|'film';
const KIND='hitori-cut:montage-kind',told=new Set<()=>void>();
let kind:Kind=(()=>{try{return localStorage.getItem(KIND)==='film'?'film':'reel';}catch{return 'reel';}})();
export function showMontage(next:Kind){
  if(next===kind)return;
  kind=next;try{localStorage.setItem(KIND,next);}catch{/* Only not remembered. */}
  for(const tell of told)tell();
}
const watchKind=(tell:()=>void)=>{told.add(tell);return()=>{told.delete(tell);};};
const kinds:{id:Kind;name:string;note:string;glyph:GlyphName}[]=[{id:'reel',name:'Для ТикТока',note:'Короткий ролик 9:16 на твою озвучку',glyph:'device-mobile'},{id:'film',name:'Для YouTube',note:'Видео 16:9 от 10 минут: диктор, обложка, название и описание',glyph:'monitor-play'}];
export default function MontageModes({blocked,children}:{/** The editor is saving a video or reading files. */blocked:boolean;children:ReactNode}){
  const shown=useSyncExternalStore(watchKind,()=>kind),{job}=useFilm(),reel=useSyncExternalStore(reels.subscribe,reels.get).job,doing={film:job,reel:reel?.mode==='sound'?null:reel};
  return <>
    <InBar side="left"><div className="switch montage-kinds" role="group" aria-label="Что собираем">{kinds.map(({id,name,note,glyph})=><button type="button" key={id} title={note} aria-pressed={shown===id} onClick={()=>showMontage(id)}><Glyph name={glyph} size={16}/>{name}{shown!==id&&doing[id]&&<JobBadge progress={doing[id].progress}/>}</button>)}</div></InBar>
    {shown==='film'?<YouTubePanel blocked={blocked}/>:children}
  </>;
}

const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const stages:Record<Stage,string>={search:'Смотрю ленту',download:'Собираю катки',scan:'Собираю катки',shots:'Собираю катки',story:'Пишу текст',voice:'Озвучиваю',render:'Собираю видео',check:'Проверяю'};
/** What stands on the line under the percents, for a film of the feed, of own recordings, and for one that is made again. */
const steps:Record<'feed'|'files'|'again',Stage[][]>={feed:[['search'],['download','scan','shots'],['story'],['voice'],['render'],['check']],files:[['scan','shots'],['story'],['voice'],['render'],['check']],again:[['voice'],['shots'],['render'],['check']]};
const offers:Record<Offer,{text:string;icon:'again'|'cut'}>={retry:{text:'Попробовать ещё раз',icon:'again'},silent:{text:'Собрать без диктора',icon:'cut'}};
const isVideo=(file:File)=>file.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name);
const SERIES='hitori-cut:youtube-series';
/** One click, all files. The browser asks once whether the site may give several. */
async function downloadAll(files:readonly Ready[]){
  for(const {name,blob} of files){
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=fileName(name);document.body.append(a);a.click();a.remove();
    await new Promise(done=>setTimeout(done,500));setTimeout(()=>URL.revokeObjectURL(url),120_000);
  }
}
/** A film of earlier, opened again out of «Мои видео». */
type Old={record:PastFilm;url:string;file?:Blob;cover?:{blob:Blob;url:string}};

function YouTubePanel({blocked}:{blocked:boolean}){
  const {job,chain,film,problem,notice,past}=useFilm();
  const [page,setPage]=useState<'video'|'texts'|'words'|'order'>('order'),[video,setVideo]=useState<HTMLVideoElement|null>(null),[choice,setChoice]=useState(()=>readChoice()),[series,setSeries]=useState<Series>(()=>readSeries(SERIES)),[trouble,setTrouble]=useState(''),[over,setOver]=useState(false),[old,setOld]=useState<Old|null>(null),[asked,setAsked]=useState(0);
  const lack=useLack(()=>filmTrouble(choice.quality==='light'?{width:1280,height:720,fps:30}:{width:1920,height:1080,fps:30}),choice.quality);
  const picker=useRef<HTMLInputElement>(null),working=!!job||!!chain,queued=useQueued('film'),busy=working||queued||blocked;
  useEffect(()=>{void cleanOldFilms();},[]);
  useEffect(()=>()=>{if(old){if(old.url)URL.revokeObjectURL(old.url);if(old.cover)URL.revokeObjectURL(old.cover.url);}},[old]);
  // In a chain the next film is already on its way, and somebody may be watching an earlier one.
  useEffect(()=>{if(film&&!runner.get().chain){setOld(null);setPage('video');}},[film?.id,!chain]);
  function change(patch:Partial<Choice>){const next={...choice,...patch};setChoice(next);writeChoice(next);}
  /** After a restart the browser wants one more click for the folder, and every one that begins a film will do. */
  async function allow(){
    if(!canSaveToFolder())return;
    const folder=await saveFolder.state().catch(()=>null);if(folder&&!folder.ready){await saveFolder.allow().catch(()=>false);setAsked(n=>n+1);}
  }
  async function start(work:()=>Promise<boolean>){if(busy)return;await allow();setTrouble('');setOld(null);void work();}
  async function choose(){
    if(busy)return;
    await allow();
    // A long look at the question of the browser uses up the click, and then it opens no files.
    if(navigator.userActivation?.isActive===false){setTrouble('Нажми «Из своих записей» ещё раз.');return;}
    setTrouble('');picker.current?.click();
  }
  function pick(files:FileList|null){
    // The browser empties this very list when the picker is cleared.
    const given=Array.from(files??[]),videos=given.filter(isVideo);
    if(picker.current)picker.current.value='';
    if(!given.length||busy)return;
    if(!videos.length){setTrouble('Нужны видеофайлы: MP4, MOV или WebM.');return;}
    void start(()=>runner.files(videos,choice));
  }
  function drop(event:DragEvent){setOver(false);if(!event.dataTransfer.types.includes('Files'))return;event.preventDefault();pick(event.dataTransfer.files);}
  async function open(record:PastFilm){
    let file:Blob|undefined;if(!working)runner.dismiss();setTrouble('');
    if(record.video)file=await openVideo(record.video,saveFolder.allow).catch(()=>undefined);
    const cover=await loadCover(record.id);
    setOld({record,url:file?URL.createObjectURL(file):'',file,...(cover?{cover:{blob:cover,url:URL.createObjectURL(cover)}}:{})});setPage('video');document.getElementById('film-stage')?.scrollIntoView({block:'nearest'});
  }
  // The finished video still has the sound it was made with. What was chosen since then can be put into it.
  const other=!!film&&(film.ready.choice.music!==choice.music||!!film.ready.choice.recorded!==!!choice.recorded);
  function again(lines:Line[]){void start(()=>runner.again(lines,choice));}
  const shown=old??film,recent=[...past].reverse(),said=trouble||(working?'':problem?.text??notice);
  const pages={...shown&&{video:'Готово',texts:'Тексты'},...film&&!old&&film.ready.choice.narrator&&{words:'Диктор'},order:'Настройки'},at=page in pages?page:'order';
  const seconds=old?old.record.seconds:film?film.seconds:WHOLE.film,bundle=():Ready[]=>old?old.file?filesOf({...old.record,file:old.file,covers:old.cover?[old.cover.blob]:[]}):[]:film?filesOf({...film,covers:film.cover?[film.cover.blob,...film.spare]:[]}):[];
  const kept=!shown?.url||!!(old?old.record.folder:film?.folder),go=<button type="button" className={`btn tall auto-go${kept?' solid':''}`} disabled={busy||!!lack} title="Сам возьму катки, озвучу, соберу и нарисую обложку" onClick={()=>void start(async()=>{await endurance.start({kind:'film',of:series,choice});return true;})}><Icon name="star"/>{series===1?shown?'Сделать ещё видео':'Сделать видео':series?`Сделать ${series} видео`:'Делать без остановки'}</button>;
  const own=<button type="button" className="btn" disabled={busy||!!lack} title={`До ${LIMITS.recordings} файлов, можно целые катки`} onClick={()=>void choose()}><Icon name="file"/>Из своих записей</button>;
  const rows=<><SeriesChoice value={series} disabled={busy} onChange={n=>{setSeries(n);writeSeries(SERIES,n);}}/><FolderChoice key={asked} disabled={busy}/></>;
  const watching=!!old&&working;
  return <section className="desk film" aria-labelledby="film-title" data-over={over||undefined}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!busy)setOver(true);}}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}} onDrop={drop}>
    <h1 className="sr-only" id="film-title">Видео для YouTube</h1>
    <input ref={picker} type="file" accept="video/*,.mkv" multiple hidden onChange={e=>pick(e.target.files)}/>
    {shown?.url&&(!working||watching)&&<InBar side="right">{(old?old.record.folder:film?.folder)?<p className="bar-note"><Glyph name="check" size={15}/><span>Всё лежит в папке «{old?old.record.folder:film!.folder}»</span></p>:film&&!old&&film.saved&&<p className="bar-note"><Glyph name="check" size={15}/><span>Собрано за {elapsedLabel(film.took*1000)}, копия в «Моих видео»</span></p>}
      <button type="button" className={`btn film-all${kept?'':' solid'}`} title="Видео, обложка, тексты и субтитры" onClick={()=>void downloadAll(bundle())}><Icon name="down"/>Скачать всё</button></InBar>}
    <aside className="bin" aria-label="Готовые видео">
      {shown&&!working&&<div className="bin-make auto-actions one">{lack&&<Ability lack={lack}/>}{go}{own}<div className="bin-more">{rows}</div></div>}
      <div className="bin-title"><h2>Готовые видео</h2>{recent.length>0&&<span>{recent.length}</span>}</div>
      {recent.length?<ul className="bin-list" data-wide>{recent.map(p=><li key={p.id}><button type="button" aria-current={shown&&(!working||watching)?p.id===(old?old.record.id:film?.id):undefined} onClick={()=>{if(p.id===film?.id&&!working){setOld(null);setPage('video');}else void open(p);}}><Thumb film={p}/><span><strong title={p.title}>{p.title.split(' | ')[0]}</strong><small>{clock(p.seconds)}, {new Date(p.at).toLocaleString('ru-RU',{day:'numeric',month:'short'})}{p.video?'':p.folder?', в папке':', только тексты'}</small></span></button></li>)}</ul>:<p className="bin-none">Здесь появятся видео, которые соберёт сайт.</p>}
    </aside>
    <div className="stage" id="film-stage">
      {working&&!watching?<Working narrator={job?.mode==='again'&&film?film.ready.choice.narrator:choice.narrator}/>:shown?.url?<Monitor id={old?old.record.id:film!.id} url={shown.url} label="Готовое видео" marks={old?[]:film!.project.chapters.map(c=>c.at)} marksName="раздел" poster={(old?old.cover:film!.cover)?.url} onVideo={setVideo}/>:
        old?<div className="start"><h2>{old.record.folder?'Видео лежит в папке':'Этого видео тут уже нет'}</h2><p>{old.record.folder?`Папка «${old.record.folder}». Обложка и тексты к нему ещё и справа.`:'В «Моих видео» копии больше нет, а обложка и тексты остались справа.'}</p></div>:
        <div className="start"><h2>Видео для YouTube</h2><p>Сам возьму катки с читами, нагло озвучу и соберу видео от 10 минут, с обложкой и описанием. Займёт примерно полчаса.</p><Ability lack={lack}/><div className="start-keys auto-actions">{go}{own}</div><div className="start-more">{rows}</div></div>}
      {watching&&<button type="button" className="btn film-back" onClick={()=>setOld(null)}><Icon name="next"/>{chain?.of?`Собираю ${chain.number} из ${chain.of}`:'Собираю следующее'}{job?.progress!=null&&<b>{Math.round(job.progress*100)}%</b>}</button>}
      {queued&&!trouble?<Queued kind="film"/>:!!said&&<div className="stage-note" role={trouble||problem?'alert':'status'}><p className={trouble||problem?'auto-problem':'auto-note'}>{said}</p><div>
        {!trouble&&!working&&problem?.offers.map(o=><button type="button" className="btn" key={o} disabled={busy} onClick={()=>void start(o==='retry'?runner.retry:runner.silent)}><Icon name={offers[o].icon}/>{offers[o].text}</button>)}
        <button type="button" className="text-button" onClick={()=>{setTrouble('');if(!working)runner.dismiss();}}>Понятно</button></div></div>}
    </div>
    <aside className="inspector" aria-label="Видео и настройки">
      <Tabs label="Видео и настройки" value={at} onChange={setPage} tabs={pages}/>
      <div className="inspector-page" role="tabpanel" aria-labelledby={'side-'+at}>
        {blocked&&!working&&<section><p className="auto-note">Сейчас занят редактор. Кнопки включатся, когда он закончит.</p></section>}
        {at==='video'&&shown&&<Finished key={old?old.record.id:film!.id} film={old?undefined:film!} old={old??undefined} busy={working}/>}
        {at==='texts'&&shown&&<Texts key={old?old.record.id:film!.id} {...(old?old.record:film!)}/>}
        {at==='words'&&film&&<Words key={`words-${film.id}`} film={film} busy={busy} sound={other} onAgain={again}/>}
        {at==='order'&&<Order choice={choice} busy={busy} onSound={other&&!old&&!working?()=>again(changedLines(film!)):undefined} onChange={change}/>}
      </div>
    </aside>
    <Timeline label={shown?'Дорожки видео':'Дорожки будущего видео'} video={shown?.url&&(!working||watching)?video:null} busy={working&&!watching} seconds={seconds} rows={film&&!old&&!working?tracks(film):old?.url?[{name:'Видео',glyph:'film-strip',kind:'video',children:<VideoLane url={old.url} seconds={old.record.seconds} pieces={[]}/>}]:[
      {name:'Видео',glyph:'film-strip',kind:'video',empty:working||old?'':'Каждая катка целиком и по порядку'},
      {name:'Диктор',glyph:'microphone',kind:'voice',empty:working||old?'':'Говорит почти всё видео'},{name:'Музыка',glyph:'music-notes',kind:'music',empty:working||old?'':choice.music?'Тихо под словами, громче между ними':'Без музыки'}]}/>
  </section>;
}
/** The cover says more than a frame. Without one a frame of the copy stands there. */
function Thumb({film}:{film:PastFilm}){
  const [src,setSrc]=useState('');
  useEffect(()=>{let url='',gone=false;void loadCover(film.id).then(b=>{if(b&&!gone)setSrc(url=URL.createObjectURL(b));});return()=>{gone=true;if(url)URL.revokeObjectURL(url);};},[film.id]);
  return src?<span className="va-frame"><img src={src} alt="" draggable={false}/></span>:film.video?<ArchiveFrame id={film.video}/>:<span className="va-frame"/>;
}

function tracks(film:Film):Row[]{
  const {project,outline,seconds}=film,said=new Map(outline.lines.map(l=>[l.id,l.shown])),shots=place(project);
  return [
    {name:'Главы',glyph:'list',kind:'parts',empty:'Без глав',children:project.chapters.length>0&&<BlockLane seconds={seconds} blocks={project.chapters.map((c,i,all)=>({start:c.at,length:(all[i+1]?.at??seconds)-c.at,text:c.title}))}/>},
    {name:'Видео',glyph:'film-strip',kind:'video',children:<VideoLane url={film.url} seconds={seconds} pieces={shots.map(s=>({start:s.start,length:s.seconds}))} kills={shots.flatMap(({shot,start})=>(shot.kills??[]).map(k=>start+(k-shot.from)/shot.speed))}/>},
    {name:'Диктор',glyph:'microphone',kind:'voice',empty:'Без диктора',children:project.narration.length>0&&<BlockLane seconds={seconds} blocks={project.narration.map(n=>({start:n.at,length:n.seconds,text:said.get(n.id)??''}))}/>},
    {name:'Музыка',glyph:'music-notes',kind:'music',empty:'Без музыки',children:project.music&&<BlockLane seconds={seconds} blocks={[{start:0,length:seconds,text:'Мелодия, тише под словами'}]}/>},
  ];
}

/** Every film another tune, or one of the site, of the person, or none. */
function TuneChoice({value,onChange}:{value:string|null;onChange:(music:string|null)=>void}){
  const [kit,setKit]=useState(readKit),[added,setAdded]=useState(''),sounds=useLibrary(kit),own=[...kit.tunes,...tunesAmong(sounds??[],kit)].filter(t=>!sounds||sounds.some(s=>s.id===t.soundId));
  // A tune that was just added stands in the list a moment later.
  const gone=!!value&&value!=='auto'&&(isSiteTune(value)?!SITE_TUNES.some(t=>t.id===value):!!sounds&&value!==added&&!sounds.some(s=>s.id===value));
  useEffect(()=>{if(gone)onChange('auto');},[gone]);
  const mine=!!value&&(value.startsWith('sound-')||value==='auto'&&!SITE_TUNES.length&&own.length>0);
  return <div className="field"><span aria-hidden="true">Музыка</span><div className="tune-line"><select aria-label="Музыка" value={value??''} onChange={e=>onChange(e.target.value||null)}>
    <option value="auto">Сама меняется</option>
    {SITE_TUNES.length>0&&<optgroup label="С сайта, без жалоб">{SITE_TUNES.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}
    {own.length>0&&<optgroup label="Твои мелодии">{own.map(t=><option key={t.soundId} value={t.soundId}>{t.name}</option>)}</optgroup>}
    <option value="">Без музыки</option></select>
    <AddTune aside onAdded={(next,_note,tunes)=>{setKit(next);if(tunes?.[0]){setAdded(tunes[0].soundId);onChange(tunes[0].soundId);}}}/></div>
    {mine?<p>За известную песню YouTube может кинуть жалобу или забрать деньги с видео.</p>:value==='auto'&&!SITE_TUNES.length?<p>Мелодий пока нет, видео выйдет без музыки. Можно добавить свою.</p>:null}
  </div>;
}
function Order({choice,busy,onSound,onChange}:{choice:Choice;busy:boolean;/** The finished video once more with the sound chosen here. */onSound?:()=>void;onChange:(patch:Partial<Choice>)=>void}){
  return <fieldset disabled={busy} className="film-order"><legend className="sr-only">Каким будет видео</legend>
    <section><TuneChoice value={choice.music} onChange={music=>onChange({music})}/>
      <label className="field"><span>Звук игры</span><select value={choice.recorded?'recorded':''} aria-describedby={choice.recorded?'film-recorded':undefined} onChange={e=>onChange({recorded:e.target.value==='recorded'||undefined})}><option value="">Только выстрелы</option><option value="recorded">Как в записи</option></select></label>
      {choice.recorded&&<p id="film-recorded">Вместе с игрой будет слышно всё, что есть в записи: чужую музыку и голоса тоже.</p>}
      <label className="field"><span>Качество</span><select value={choice.quality} onChange={e=>onChange({quality:e.target.value as Choice['quality']})}><option value="best">1080p, лучшее</option><option value="light">720p, быстрее</option></select></label>
      {onSound&&<button type="button" className="btn film-sound" onClick={onSound}><Icon name="again"/>Пересобрать готовое видео с этим звуком</button>}</section>
    {canSaveToFolder()&&<section><h3>Что ляжет в папку</h3><p>Каждому видео своя папка: MP4, обложка, тексты и субтитры. Второй копии на диске нет, «Мои видео» показывают файл прямо из папки.</p></section>}
    <section><h3>Перед загрузкой</h3><p>Голос синтетический: YouTube спросит про ИИ, отметь это честно. А правила PUBG Mobile запрещают видео про читы, на основной канал лучше не выкладывать.</p></section>
  </fieldset>;
}

function Working({narrator}:{narrator:boolean}){
  const {job,chain}=useFilm(),{note}=useEndurance(),[now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[]);
  const line=job?steps[job.mode].filter(s=>s[0]!=='voice'||narrator):[],at=job?line.findIndex(s=>s.includes(job.stage)):-1,known=job?.progress!=null;
  return <div className="auto-working" aria-label="Собираю видео">
    {chain&&<p className="film-chain">{chain.of?<>Видео <b>{chain.number}</b> из {chain.of}</>:<>Видео <b>{chain.number}</b>, без остановки</>}</p>}
    <strong aria-hidden="true">{known?`${Math.round(job.progress!*100)}%`:'…'}</strong>
    <h2 role="status">{job?job.saving?'Почти готово':job.stage==='story'&&!narrator?'Складываю план':stages[job.stage]:chain?.waiting?'Жду':'Беру следующее'}</h2>
    <p>{job?.note??chain?.waiting??'Сейчас начну.'}</p>
    <progress className="sr-only" max={1} value={job?.progress??undefined} aria-label="Выполнение"/>
    <ol style={{'--v':`${Math.round((job?.progress??0)*100)}%`} as CSSProperties}>{line.map((s,i)=><li key={s[0]} data-state={i<at?'done':i===at?'now':undefined} data-open={i===at&&!known||undefined}><span className="sr-only">{stages[s[0]]}</span></li>)}</ol>
    <footer>{job&&<span>{at>=0&&`Шаг ${at+1} из ${line.length}, прошло `}{at<0&&'Прошло '}{elapsedLabel(now-job.startedAt)}</span>}{(!job?.saving||chain)&&<button type="button" className="btn" onClick={runner.cancel}><Icon name="stop" size={15}/>Остановить</button>}</footer>
    <small>{note||chain?.trouble||chain?.room||`${chain&&chain.made>0?'Готовые видео слева, их уже можно смотреть.':'Можно уйти в другой раздел сайта.'} Окно не закрывай и не сворачивай, иначе ноутбук уснёт.`}</small>
  </div>;
}

const Fact=({name,children}:{name:string;children:ReactNode})=><div><dt>{name}</dt><dd>{children}</dd></div>;
function Finished({film,old,busy}:{film?:Film;old?:Old;busy:boolean}){
  const cover=old?old.cover:film?.cover,title=old?old.record.title:film!.title,name=old?old.record.name:film!.name,url=old?old.url:film!.url,folder=old?old.record.folder:film?.folder,trimmed=Object.keys(film?.project.trims??{}).length>0;
  return <div className="auto-finished">
    <section className="film-cover" aria-label="Обложка">{cover?<img src={cover.url} alt={`Обложка: ${title}`} data-drawing={film?.drawing||undefined}/>:<p className="film-cover-none">{film?.coverProblem?`Обложка не вышла: ${film.coverProblem}`:'Обложки к этому видео нет.'}</p>}
      {(cover||film)&&<div className="pair">{cover&&<a className="btn" href={cover.url} download="Обложка.jpg"><Icon name="down"/>Скачать</a>}{film&&<button type="button" className="btn" disabled={busy||film.drawing} onClick={()=>void runner.recover()}><Icon name="again"/>{film.drawing?'Рисую…':'Другая обложка'}</button>}</div>}</section>
    <section><h2>{title}</h2>
      {film?<dl className="facts auto-facts"><Fact name="Длина">{clock(film.seconds)}</Fact><Fact name="Киллы">{film.outline.facts.eliminations}</Fact><Fact name="Каток">{film.outline.facts.recordings}</Fact><Fact name="Видео">{film.width}×{film.height}, {film.fps} к/с</Fact><Fact name="Файл">{sizeLabel(film.file.size)}</Fact>{trimmed&&<Fact name="Чужое название">срезано</Fact>}</dl>:<dl className="facts auto-facts"><Fact name="Длина">{clock(old!.record.seconds)}</Fact></dl>}
      {url&&<a className="btn auto-download" href={url} download={name}><Icon name="down"/>Скачать только видео</a>}
      {folder&&<p className="film-folder">Всё лежит в папке «{folder}».</p>}
      {film?.folderProblem&&<p className="warn-line" role="alert">В папку не положил: {film.folderProblem} Скачай видео здесь.</p>}
      {film&&!film.saved&&!folder&&<p className="warn-line auto-saved" role="alert">В «Мои видео» не положил: {film.saveProblem}. Скачай сейчас: когда закроешь страницу или соберёшь следующее видео, этот файл пропадёт.</p>}
    </section>
    {film&&(film.notes.length>0||!!film.shots?.count)&&<section>{film.notes.map(n=><p key={n}>{n}</p>)}{!!film.shots?.count&&<p>{shotsNote({shots:film.shots.count,by:film.shots.by,volumes:{shots:1,music:0}})}</p>}</section>}
  </div>;
}

/** One text to paste on YouTube. */
function Copied({name,text,note}:{name:string;text:string;note?:string}){
  const [state,setState]=useState<'copied'|'failed'|''>('');
  return <section className="auto-post" aria-label={name}><header><h3>{name}</h3><button type="button" className="btn" onClick={()=>void navigator.clipboard.writeText(text).then(()=>setState('copied'),()=>setState('failed'))}><Glyph name={state==='copied'?'check':'copy'}/><span aria-live="polite">{state==='copied'?'Скопировано':'Скопировать'}</span><span className="sr-only">: {name.toLowerCase()}</span></button></header>
    {note&&<p>{note}</p>}<p className="post" tabIndex={0}>{text}</p>
    {state==='failed'&&<small role="alert">Браузер не дал скопировать. Выдели текст и нажми Ctrl+C.</small>}
  </section>;
}
function Texts({title,description,chapters,subtitles,tags,comment,name}:Pick<PastFilm,'title'|'description'|'chapters'|'subtitles'|'tags'|'comment'|'name'>){
  const link=useMemo(()=>subtitles?URL.createObjectURL(new Blob(['\ufeff'+subtitles],{type:'application/x-subrip'})):'',[subtitles]);
  useEffect(()=>()=>{if(link)URL.revokeObjectURL(link);},[link]);
  return <div className="film-texts"><Copied name="Название" text={title}/><Copied name="Описание" text={description}/>{tags?<Copied name="Теги" text={tags}/>:chapters&&<Copied name="Главы" text={chapters}/>}{comment&&<Copied name="Первый комментарий" text={comment} note="Оставь его под видео сразу и закрепи: ссылка будет на самом виду."/>}
    {link&&<section aria-label="Субтитры"><h3>Субтитры</h3><p>Слова диктора со временем. Загрузи файл в YouTube Studio, в самом видео их нет.</p><a className="btn" href={link} download={name.replace(/\.mp4$/i,'')+'.srt'}><Icon name="down"/>Скачать .srt</a></section>}
  </div>;
}

/** Typed words wait here: a stopped job or another tab must not lose them. */
let draft:{film:string;words:Record<string,string>}={film:'',words:{}};
const typedIn=(words:Record<string,string>,l:Line)=>words[l.id]?.replace(/\s+/g,' ').trim();
const changedIn=(words:Record<string,string>,l:Line)=>{const text=typedIn(words,l);return text!==undefined&&text!==l.shown;};
function changedLines({id,outline}:Film,words=draft.film===id?draft.words:{}){
  return outline.lines.map((l):Line=>{if(!changedIn(words,l))return l;const text=typedIn(words,l)!;return{...l,spoken:text,shown:text.replaceAll('+','')};});
}
/** All phrases in order. A changed one is read exactly as it is written. */
function Words({film,busy,sound,onAgain}:{film:Film;busy:boolean;/** Another sound is chosen by now. */sound:boolean;onAgain:(lines:Line[])=>void}){
  const {lines}=film.outline,[words,setWords]=useState(()=>draft.film===film.id?draft.words:{}),at=new Map(film.project.narration.map(l=>[l.id,l.at])),unspoken=new Set(film.unspoken);
  const changed=(l:Line)=>changedIn(words,l),edited=lines.filter(changed).length;
  return <div className="film-words"><section><p>Поправь любую фразу или сотри её, тогда диктор её не скажет. Если слово звучит неправильно, поставь плюс перед ударной гласной: з+амок.</p>
    <div className="film-words-go"><button type="button" className="btn solid auto-go" disabled={busy||!edited} onClick={()=>onAgain(changedLines(film,words))}><Icon name="again"/>Озвучить и пересобрать</button><small>{edited?`${plural(edited,'Изменена','Изменены','Изменено')} ${edited} ${plural(edited,'фраза','фразы','фраз')}. Катки те же, голос новый${sound?', звук из настроек':''}.`:'Включится, когда изменишь хотя бы одну фразу.'}</small></div></section>
    <ol>{lines.map((l,i)=><li key={l.id} data-changed={changed(l)||undefined}><label><span className="num">{at.has(l.id)?clock(at.get(l.id)!):'—'}<span className="sr-only">, фраза {i+1}</span></span>
      <textarea rows={2} maxLength={LIMITS.phrase} disabled={busy} value={words[l.id]??l.shown} onChange={e=>{draft={film:film.id,words:{...words,[l.id]:e.target.value}};setWords(draft.words);}}/></label>{!!l.shown&&unspoken.has(l.id)&&<small>Не поместилась и в видео не звучит.</small>}</li>)}</ol>
  </div>;
}
