import {useEffect,useMemo,useRef,useState,useSyncExternalStore,type CSSProperties,type DragEvent,type ReactNode} from 'react';
import ArchiveFrame from './ArchiveFrame';
import {Icon} from './AutoIcon';
import {AddTune,TuneSelect,useLibrary} from './AutoSound';
import {getVideoMetadata} from './analyze';
import {readable,readKit} from './auto/kit';
import {shotsNote} from './auto/tunes';
import {elapsedLabel} from './editor-ui';
import {clock,sizeLabel} from './project';
import {Glyph,type GlyphName} from './ui/Glyph';
import {Monitor} from './ui/Monitor';
import {InBar,JobBadge} from './ui/Shell';
import {Tabs} from './ui/Tabs';
import {BlockLane,Timeline,VideoLane,type Row} from './ui/Timeline';
import {loadVideo} from './video-archive';
import {LIMITS,WHOLE,type Line} from './youtube/contracts';
import {kindFor,LENGTHS,readChoice,writeChoice,type Choice,type Kind as Content,type PastFilm} from './youtube/keep';
import {filmRunner as runner} from './youtube/live';
import {plural} from './youtube/numbers';
import {cleanOldFilms} from './youtube/render';
import type {Film,Offer,Stage} from './youtube/runner';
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
const kinds:{id:Kind;name:string;note:string;glyph:GlyphName}[]=[{id:'reel',name:'Для ТикТока',note:'Короткий ролик 9:16 на твою озвучку',glyph:'device-mobile'},{id:'film',name:'Для YouTube',note:'Видео 16:9 с диктором: целая катка или нарезка боёв',glyph:'monitor-play'}];
export default function MontageModes({blocked,children}:{/** The editor is saving a video or reading files. */blocked:boolean;children:ReactNode}){
  const shown=useSyncExternalStore(watchKind,()=>kind),{job}=useFilm();
  return <>
    <InBar side="left"><div className="switch montage-kinds" role="group" aria-label="Что собираем">{kinds.map(({id,name,note,glyph})=><button type="button" key={id} title={note} aria-pressed={shown===id} onClick={()=>showMontage(id)}><Glyph name={glyph} size={16}/>{name}{id==='film'&&job&&shown!=='film'&&<JobBadge progress={job.progress}/>}</button>)}</div></InBar>
    {shown==='film'?<YouTubePanel blocked={blocked}/>:children}
  </>;
}

const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const stages:Record<Stage,string>={search:'Ищу ролики',download:'Скачиваю',scan:'Ищу бои',story:'Пишу текст',voice:'Озвучиваю',shots:'Ловлю выстрелы',render:'Собираю',check:'Проверяю'};
const order=Object.keys(stages) as Stage[];
/** The plan of a whole match needs the shots first. */
const wholeOrder:Stage[]=['scan','shots','story','voice','render','check'];
const contents:Record<Content,string>={whole:'Целая катка',fights:'Нарезка боёв'};
const offers:Record<Offer,{text:string;icon:'again'|'cut'|'next'}>={retry:{text:'Попробовать ещё раз',icon:'again'},silent:{text:'Собрать без диктора',icon:'cut'},used:{text:'Добавить прошлые ролики',icon:'next'}};
const isVideo=(file:File)=>file.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name);

function YouTubePanel({blocked}:{blocked:boolean}){
  const {job,film,problem,notice,past}=useFilm();
  const [page,setPage]=useState<'video'|'texts'|'words'|'order'>('order'),[video,setVideo]=useState<HTMLVideoElement|null>(null),[choice,setChoice]=useState(()=>readChoice(readKit().tunes[0]?.soundId)),[trouble,setTrouble]=useState(''),[over,setOver]=useState(false),[old,setOld]=useState<{record:PastFilm;url:string}|null>(null),[guess,setGuess]=useState<Content>(),[ask,setAsk]=useState<{videos:File[];text:string}|null>(null);
  const picker=useRef<HTMLInputElement>(null),busy=!!job||blocked;
  useEffect(()=>{void cleanOldFilms();},[]);
  useEffect(()=>()=>{if(old?.url)URL.revokeObjectURL(old.url);},[old]);
  useEffect(()=>{if(film){setOld(null);setPage('video');}},[film?.id]);
  // As long as nothing is chosen, the recordings decide. The switch shows what they have decided.
  const content=choice.kind??guess??'whole',whole=content==='whole';
  function change(patch:Partial<Choice>){const next={...choice,...patch};setChoice(next);writeChoice(next);if(patch.kind)setAsk(null);}
  function start(work:()=>Promise<boolean>){if(busy)return;setTrouble('');setAsk(null);setOld(null);void work();}
  async function pick(files:FileList|null){
    // The browser empties this very list when the picker is cleared.
    const given=Array.from(files??[]),videos=given.filter(isVideo);
    if(picker.current)picker.current.value='';
    if(!given.length)return;
    if(!videos.length){setTrouble('Нужны видеофайлы: MP4, MOV или WebM.');return;}
    if(busy)return;
    setTrouble('');setAsk(null);runner.dismiss();
    // A length that cannot be read here is no trouble: the look at the recording says more.
    const seconds=choice.kind==='whole'||!choice.kind&&videos.length===1?await Promise.all(videos.map(v=>getVideoMetadata(v).then(m=>m.duration,()=>0))):videos.map(()=>0),kind=kindFor(choice.kind,seconds),longest=Math.max(...seconds);
    setGuess(kind);
    if(kind==='whole'&&longest>0&&longest<WHOLE.film)setAsk({videos,text:`Запись длится ${clock(longest)}, поэтому видео выйдет короче 10 минут.`});
    else start(()=>runner.files(videos,{...choice,kind}));
  }
  function drop(event:DragEvent){setOver(false);if(!event.dataTransfer.types.includes('Files'))return;event.preventDefault();void pick(event.dataTransfer.files);}
  async function open(record:PastFilm){
    let url='';runner.dismiss();setAsk(null);
    try{if(record.video)url=URL.createObjectURL(await loadVideo(record.video));setTrouble('');}catch{setTrouble('Этого видео больше нет в «Моих видео». Тексты к нему остались.');}
    setOld({record,url});setPage('texts');document.getElementById('film-stage')?.scrollIntoView({block:'nearest'});
  }
  // The finished video still has the sound it was made with. What was chosen since then can be put into it.
  const other=!!film&&(film.ready.choice.music!==choice.music||!!film.ready.choice.recorded!==!!choice.recorded);
  function again(lines:Line[]){start(()=>runner.again(lines,choice));}
  const shown=old??film,recent=[...past].reverse(),said=trouble||(job?'':problem?.text??notice);
  const pages={...film&&!old&&{video:'Видео'},...shown&&{texts:'Тексты'},...film&&!old&&film.ready.choice.narrator&&{words:'Диктор'},order:shown?'Новое':'Каким будет'},at=page in pages?page:'order';
  const seconds=old?old.record.seconds:film?film.seconds:whole?WHOLE.film:choice.minutes*60;
  const feed=(name:string,solid?:boolean)=><button type="button" className={solid?'btn solid tall auto-go':'btn'} disabled={busy} title="Сам возьму лучшие новые ролики без чужих надписей" onClick={()=>start(()=>runner.feed(choice))}><Icon name="star"/>{name}</button>;
  const own=(name:string,solid?:boolean)=><button type="button" className={solid?'btn solid tall auto-go':'btn'} disabled={busy} title={solid?'Одна запись матча от начала до конца':`До ${LIMITS.recordings} файлов, можно целые матчи`} onClick={()=>picker.current?.click()}><Icon name="file"/>{name}</button>;
  const keys=whole?<>{own(shown||job?'Новая катка':'Выбрать запись катки',true)}{feed('Нарезка из ленты')}</>:<>{feed(shown?'Собрать ещё из ленты':'Собрать из ленты',true)}{own('Свои записи')}</>;
  return <section className="desk film" aria-labelledby="film-title" data-over={over||undefined}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!busy)setOver(true);}}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}} onDrop={drop}>
    <h1 className="sr-only" id="film-title">Видео для YouTube</h1>
    <input ref={picker} type="file" accept="video/*,.mkv" multiple hidden onChange={e=>void pick(e.target.files)}/>
    {shown?.url&&!job&&<InBar side="right">{film&&!old&&film.saved&&<p className="bar-note"><Glyph name="check" size={15}/><span>Собрано за {elapsedLabel(film.took*1000)}, копия в «Моих видео»</span></p>}
      <a className="btn solid auto-download" href={shown.url} download={old?old.record.name:film!.name}><Icon name="down"/>Скачать MP4</a></InBar>}
    <aside className="bin" aria-label="Готовые видео">
      {(shown||job)&&<div className="bin-make auto-actions one">{keys}</div>}
      <div className="bin-title"><h2>Готовые видео</h2>{recent.length>0&&<span>{recent.length}</span>}</div>
      {recent.length?<ul className="bin-list" data-wide>{recent.slice(0,24).map(p=><li key={p.id}><button type="button" disabled={!!job} aria-current={shown?p.id===(old?old.record.id:film?.id):undefined} onClick={()=>{if(p.id===film?.id){setOld(null);setPage('video');}else void open(p);}}>{p.video?<ArchiveFrame id={p.video}/>:<span className="va-frame"/>}<span><strong>{p.title}</strong><small>{clock(p.seconds)}, {new Date(p.at).toLocaleString('ru-RU',{day:'numeric',month:'short'})}{p.video?'':', только тексты'}</small></span></button></li>)}</ul>:<p className="bin-none">Здесь появятся видео, которые соберёт сайт.</p>}
    </aside>
    <div className="stage" id="film-stage">
      {job?<Working choice={film&&job.mode==='again'?{...film.ready.choice,recorded:choice.recorded}:choice}/>:shown?.url?<Monitor id={old?old.record.id:film!.id} url={shown.url} label="Готовое видео" marks={old?[]:film!.project.chapters.map(c=>c.at)} marksName="раздел" onVideo={setVideo}/>:
        <div className="start"><h2>{old?'Самого видео в браузере нет':'Видео для YouTube'}</h2><p>{old?'Тексты к нему справа.':whole?'Вся катка по порядку, от 10 минут. Диктор нагло комментирует её от первого лица и объявляет каждый килл.':'Все бои подряд, русский диктор, главы, счётчик киллов и лучший бой в конце. Можно дать свои записи целых матчей или взять бои из ленты.'}</p>{!old&&<><div className="start-keys auto-actions">{keys}</div><small>{whole?'Запись':'Записи'} можно просто перетащить сюда</small></>}</div>}
      {ask&&!job&&<div className="stage-note" role="status"><p className="auto-note">{ask.text}</p><div>
        <button type="button" className="btn" disabled={busy} onClick={()=>start(()=>runner.files(ask.videos,{...choice,kind:'whole'}))}><Icon name="next"/>Всё равно собрать</button>
        <button type="button" className="text-button" onClick={()=>setAsk(null)}>Отмена</button></div></div>}
      {!!said&&!job&&!ask&&<div className="stage-note" role={trouble||problem?'alert':'status'}><p className={trouble||problem?'auto-problem':'auto-note'}>{said}</p><div>
        {!trouble&&problem?.offers.map(o=><button type="button" className="btn" key={o} disabled={busy} onClick={()=>start(o==='retry'?runner.retry:o==='silent'?runner.silent:()=>runner.feed(choice,true))}><Icon name={offers[o].icon}/>{offers[o].text}</button>)}
        <button type="button" className="text-button" onClick={()=>{setTrouble('');runner.dismiss();}}>Понятно</button></div></div>}
    </div>
    <aside className="inspector" aria-label="Видео и настройки">
      <Tabs label="Видео и настройки" value={at} onChange={setPage} tabs={pages}/>
      <div className="inspector-page" role="tabpanel" aria-labelledby={'side-'+at}>
        {blocked&&!job&&<section><p className="auto-note">Сейчас занят редактор. Кнопки включатся, когда он закончит.</p></section>}
        {at==='video'&&film&&<Finished film={film}/>}
        {at==='texts'&&shown&&<Texts key={old?old.record.id:film!.id} {...(old?old.record:film!)}/>}
        {at==='words'&&film&&<Words key={`words-${film.id}`} film={film} busy={busy} sound={other} onAgain={again}/>}
        {at==='order'&&<Order choice={choice} content={content} busy={busy} onSound={other&&!old&&!job?()=>again(changedLines(film!)):undefined} onChange={change}/>}
      </div>
    </aside>
    <Timeline label={shown?'Дорожки видео':'Дорожки будущего видео'} video={shown?.url&&!job?video:null} busy={!!job} seconds={seconds} rows={film&&!old&&!job?tracks(film):[
      {name:'Видео',glyph:'film-strip',kind:'video',empty:job||old?'':whole?'Вся катка, спокойные места чуть быстрее':'Бои по порядку, дорога и лут вырезаны',children:old?.url&&<VideoLane url={old.url} seconds={old.record.seconds} pieces={[]}/>},
      {name:'Диктор',glyph:'microphone',kind:'voice',empty:job||old?'':choice.narrator?whole?'Говорит почти всё видео':'Комментарии к каждому бою':'Без диктора'},{name:'Музыка',glyph:'music-notes',kind:'music',empty:job||old?'':choice.music?'Тихо под словами, громче между ними':'Без музыки'}]}/>
  </section>;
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

const Toggle=({name,note,on,onChange}:{name:string;note?:string;on:boolean;onChange:(on:boolean)=>void})=><label className="toggle"><span>{name}{note&&<small>{note}</small>}</span><input type="checkbox" checked={on} onChange={e=>onChange(e.target.checked)}/></label>;
function Order({choice,content,busy,onSound,onChange}:{choice:Choice;content:Content;busy:boolean;/** The finished video once more with the sound chosen here. */onSound?:()=>void;onChange:(patch:Partial<Choice>)=>void}){
  const whole=content==='whole',[kit,setKit]=useState(readKit),[added,setAdded]=useState(''),sounds=useLibrary(kit),chosen=sounds?.find(s=>s.id===choice.music);
  // A tune that was just added stands in the list a moment later.
  const gone=!!choice.music&&!!sounds&&!chosen&&choice.music!==added;
  useEffect(()=>{if(gone)onChange({music:null});},[gone]);
  return <fieldset disabled={busy} className="film-order"><legend className="sr-only">Каким будет видео</legend>
    <section><h3 id="film-content">Что собрать</h3><div className="switch wide" role="group" aria-labelledby="film-content">{(Object.keys(contents) as Content[]).map(k=><button type="button" key={k} aria-pressed={content===k} onClick={()=>onChange({kind:k})}>{contents[k]}</button>)}</div>
      {whole&&<p>Из одной твоей записи, от 10 минут. Вырезаю только экраны загрузки.</p>}</section>
    {!whole&&<section><h3 id="film-length">Длина</h3><div className="switch wide" role="group" aria-labelledby="film-length">{LENGTHS.map(n=><button type="button" key={n} aria-pressed={choice.minutes===n} onClick={()=>onChange({minutes:n})}>{n} мин</button>)}</div>
      <p>Дорогу и лут вырезаю: из матча на 4 минуты выходит минута-полторы. Для длинного видео возьми несколько записей.</p></section>}
    <section><Toggle name={whole?'Диктор комментирует катку':'Диктор комментирует бои'} on={choice.narrator} onChange={narrator=>onChange({narrator})}/>
      {!whole&&<Toggle name="В моих записях видно подсветку врагов" note="Тогда скажу о ней в видео и в описании" on={choice.sight??false} onChange={on=>onChange({sight:on||undefined})}/>}</section>
    <section><label className="field"><span>Звук игры</span><select value={choice.recorded?'recorded':''} aria-describedby={choice.recorded?'film-recorded':undefined} onChange={e=>onChange({recorded:e.target.value==='recorded'||undefined})}><option value="">Только выстрелы</option><option value="recorded">Как в записи</option></select></label>
      {choice.recorded&&<p id="film-recorded">Вместе с игрой будет слышно всё, что есть в записи: чужую музыку и голоса тоже.</p>}
      <div className="field"><span aria-hidden="true">Музыка</span><div className="tune-line"><TuneSelect kit={kit} sounds={sounds} value={choice.music} also={chosen&&{soundId:chosen.id,name:readable(chosen.name)}} onPick={tune=>onChange({music:tune?.soundId??null})}/><AddTune aside onAdded={(next,_note,tunes)=>{setKit(next);if(tunes?.[0]){setAdded(tunes[0].soundId);onChange({music:tunes[0].soundId});}}}/></div></div>
      {!choice.recorded&&!choice.music&&<p>Без мелодии между выстрелами и словами будет совсем тихо.</p>}
      <label className="field"><span>Качество</span><select value={choice.quality} onChange={e=>onChange({quality:e.target.value as Choice['quality']})}><option value="best">1080p, лучшее</option><option value="light">720p, для слабого компьютера</option></select></label>
      {onSound&&<button type="button" className="btn film-sound" onClick={onSound}><Icon name="again"/>Пересобрать с этим звуком</button>}</section>
    <section><h3>Перед загрузкой</h3><p>Голос синтетический: YouTube спросит про ИИ, отметь это честно. А правила PUBG Mobile запрещают видео про читы, на основной канал лучше не выкладывать.</p></section>
  </fieldset>;
}

function Working({choice:{narrator,recorded}}:{choice:Choice}){
  const {job}=useFilm(),[now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[]);
  if(!job)return null;
  const planned=!!job.whole&&job.mode!=='again',steps=(planned?wholeOrder:order).filter(s=>(s!=='voice'||narrator)&&(s!=='shots'||planned||!recorded)&&(job.mode==='feed'||s!=='search'&&s!=='download')&&(job.mode!=='again'||s!=='scan'&&s!=='story')),at=steps.indexOf(job.stage),known=job.progress!==null,name=(s:Stage)=>s==='story'&&!narrator?'Складываю план':stages[s];
  return <div className="auto-working" aria-label="Собираю видео">
    <strong aria-hidden="true">{known?`${Math.round(job.progress!*100)}%`:'…'}</strong>
    <h2 role="status">{name(job.stage)}</h2>
    <p>{job.note}</p>
    <progress className="sr-only" max={1} value={job.progress??undefined} aria-label="Выполнение"/>
    <ol style={{'--v':`${Math.round((job.progress??0)*100)}%`} as CSSProperties}>{steps.map((s,i)=><li key={s} data-state={i<at?'done':i===at?'now':undefined} data-open={i===at&&!known||undefined}><span className="sr-only">{name(s)}</span></li>)}</ol>
    <footer><span>Прошло {elapsedLabel(now-job.startedAt)}</span>{!job.saving&&<button type="button" className="btn" onClick={runner.cancel}><Icon name="stop" size={15}/>Остановить</button>}</footer>
    <small>{job.whole&&job.mode!=='again'?'Целая катка собирается минут двадцать.':'Длинное видео собирается несколько минут.'} Можно уйти в другой раздел сайта, но саму страницу не закрывай.</small>
  </div>;
}

const Fact=({name,children}:{name:string;children:ReactNode})=><div><dt>{name}</dt><dd>{children}</dd></div>;
function Finished({film}:{film:Film}){
  const {facts}=film.outline,trimmed=Object.keys(film.project.trims??{}).length>0;
  return <div className="auto-finished">
    <section><h2>{film.title}</h2>
      <dl className="facts auto-facts"><Fact name="Длина">{clock(film.seconds)}</Fact><Fact name="Киллы">{facts.eliminations}</Fact><Fact name="Записей">{facts.recordings}</Fact><Fact name="Видео">{film.width}×{film.height}, {film.fps} к/с</Fact><Fact name="Файл">{sizeLabel(film.file.size)}</Fact>{trimmed&&<Fact name="Сверху">чужое название срезано</Fact>}</dl>
      {film.saved?<p className="sr-only auto-saved">Копия лежит в «Моих видео»</p>:<p className="warn-line auto-saved" role="alert">В «Мои видео» не положил: {film.saveProblem}. Скачай сейчас: когда закроешь страницу или соберёшь следующее видео, этот файл пропадёт.</p>}
    </section>
    {(film.notes.length>0||!!film.shots?.count)&&<section>{!!film.shots?.count&&<p>{shotsNote({shots:film.shots.count,by:film.shots.by,volumes:{shots:1,music:0}})}</p>}{film.notes.map(n=><p key={n}>{n}</p>)}</section>}
  </div>;
}

/** One text to paste on YouTube. */
function Copied({name,text}:{name:string;text:string}){
  const [state,setState]=useState<'copied'|'failed'|''>('');
  return <section className="auto-post" aria-label={name}><h3>{name}</h3><p className="post" tabIndex={0}>{text}</p>
    <button type="button" className="btn" onClick={()=>void navigator.clipboard.writeText(text).then(()=>setState('copied'),()=>setState('failed'))}><Glyph name={state==='copied'?'check':'copy'}/><span aria-live="polite">{state==='copied'?'Скопировано':'Скопировать'}</span><span className="sr-only">: {name.toLowerCase()}</span></button>
    {state==='failed'&&<small role="alert">Браузер не дал скопировать. Выдели текст и нажми Ctrl+C.</small>}
  </section>;
}
function Texts({title,description,chapters,subtitles,tags,name}:Pick<PastFilm,'title'|'description'|'chapters'|'subtitles'|'tags'|'name'>){
  const link=useMemo(()=>subtitles?URL.createObjectURL(new Blob(['\ufeff'+subtitles],{type:'application/x-subrip'})):'',[subtitles]);
  useEffect(()=>()=>{if(link)URL.revokeObjectURL(link);},[link]);
  return <div className="film-texts"><Copied name="Название" text={title}/><Copied name="Описание" text={description}/>{tags?<Copied name="Теги" text={tags}/>:chapters&&<Copied name="Главы" text={chapters}/>}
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
    <div className="film-words-go"><button type="button" className="btn solid auto-go" disabled={busy||!edited} onClick={()=>onAgain(changedLines(film,words))}><Icon name="again"/>Озвучить и пересобрать</button><small>{edited?`${plural(edited,'Изменена','Изменены','Изменено')} ${edited} ${plural(edited,'фраза','фразы','фраз')}. Бои те же, голос новый${sound?', звук из вкладки «Новое»':''}.`:'Включится, когда изменишь хотя бы одну фразу.'}</small></div></section>
    <ol>{lines.map((l,i)=><li key={l.id} data-changed={changed(l)||undefined}><label><span className="num">{at.has(l.id)?clock(at.get(l.id)!):'—'}<span className="sr-only">, фраза {i+1}</span></span>
      <textarea rows={2} maxLength={LIMITS.phrase} disabled={busy} value={words[l.id]??l.shown} onChange={e=>{draft={film:film.id,words:{...words,[l.id]:e.target.value}};setWords(draft.words);}}/></label>{!!l.shown&&unspoken.has(l.id)&&<small>Не поместилась и в видео не звучит.</small>}</li>)}</ol>
  </div>;
}
