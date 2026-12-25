import {useEffect,useEffectEvent,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent,type ReactNode} from 'react';
import {fetchFacts,type Facts} from './auto/known';
import {confirmed} from './auto/plan';
import {loadFeedback,moveReview,rememberWatched,saveFeedback,undoSkip,type Candidate,type Feedback} from './discovery';
import {bestClips,clipsIn,fetchLibrary,lastLibrary,openingOf,planFeed,seenClips,since,type Clip,type Library,type Slot} from './metro-feed';
import {ClipBar,ClipPlayer,useReel} from './ClipReel';
import {ClipStrip} from './ClipStrip';
import {timecode} from './ui/Monitor';
import {stageVideo} from './ui/clip-frames';
import {Glyph} from './ui/Glyph';
import {InBar} from './ui/Shell';

type Tab='feed'|'top'|'later'|'skipped';
const tabs:Record<Tab,string>={feed:'Для тебя',top:'Топ-10',later:'На потом',skipped:'Отклонённые'};
const tabKeys=Object.keys(tabs) as Tab[];
const SOUND='hitori-cut:feed-sound:v1';
function storedSound(){try{return localStorage.getItem(SOUND)==='on';}catch{return false;}}
function clipWord(n:number){
  const tail=n%100>10&&n%100<20?0:n%10;
  return tail===1?'ролик':tail>1&&tail<5?'ролика':'роликов';
}
const NO_KILLS:readonly number[]=[];
/** Kills that the game itself confirmed to the player. */
const killsOf=(facts:Facts|undefined)=>facts?.events.filter(e=>e.own&&confirmed(e)).map(e=>e.result);
const sight=(clip:Clip)=>clip.coverage>=.5?'Читы видно почти весь ролик':clip.coverage>=.25?'Читы видно в большинстве боёв':'Читы видно в отдельных боях';
const Fact=({name,children}:{name:string;children:ReactNode})=><div><dt>{name}</dt><dd>{children}</dd></div>;
const toSlots=(clips:Clip[]):Slot[]=>clips.map(clip=>({key:clip.id,clip,again:false}));

type Props={
  active:boolean;disabled:boolean;onQueue:(url:string)=>string;onStop:()=>void;
  visible:boolean;
  /** One button: the whole edit from this very clip. */
  onAuto:(clip:Clip)=>void;
  onLoad:(item:Candidate,report:(message:string,canStop:boolean,progress?:number)=>void)=>Promise<void>;
};

export default function KuaishouDiscovery({active,visible,disabled,onQueue,onAuto,onLoad,onStop}:Props){
  const [feedback,setFeedback]=useState(loadFeedback),[storageWarning,setStorageWarning]=useState(false);
  const [library,setLibrary]=useState<Library>(),[offline,setOffline]=useState(false),[round,setRound]=useState(0);
  const [tab,setTab]=useState<Tab>('feed'),[places,setPlaces]=useState<Record<Tab,number>>({feed:0,top:0,later:0,skipped:0});
  const [feed,setFeed]=useState<Slot[]>([]),[shortOnly,setShortOnly]=useState(false);
  const [sound,setSound]=useState(storedSound),[playing,setPlaying]=useState(true);
  const [broken,setBroken]=useState<ReadonlySet<string>>(new Set()),[stalled,setStalled]=useState(false),[attempt,setAttempt]=useState(0);
  const [ready,setReady]=useState<ReadonlySet<string>>(new Set());
  const [undo,setUndo]=useState<{clip:Clip;message:string}|null>(null),[notice,setNotice]=useState(''),[failure,setFailure]=useState('');
  const [transfer,setTransfer]=useState<{message:string;canStop:boolean;progress?:number}|null>(null);
  const [seen]=useState(seenClips),failures=useRef(0),busy=useRef(false),selected=useRef<HTMLButtonElement>(null);
  const [facts,setFacts]=useState<ReadonlyMap<string,Facts>>(new Map()),[video,setVideo]=useState<HTMLVideoElement|null>(null),[started,setStarted]=useState(false),[full,setFull]=useState(false);
  const stage=useRef<HTMLDivElement>(null);
  const follow=(player:HTMLVideoElement|null)=>{setVideo(player);stageVideo(player);};
  const open=active&&visible,locked=disabled||!!transfer;
  const all=library?.clips;
  const clips=useMemo(()=>(all??[]).filter(c=>!broken.has(c.id)&&(!shortOnly||c.duration<=60)),[all,broken,shortOnly]);
  const lists=useMemo(()=>({
    top:toSlots(bestClips(clips,feedback)),later:toSlots(clipsIn(feedback.later,all??[])),skipped:toSlots(clipsIn(feedback.rejected,all??[])),
  }),[clips,all,feedback]);
  const slots=tab==='feed'?feed:lists[tab],place=Math.max(0,Math.min(places[tab],slots.length-1)),current=slots[place];
  const fresh=feed.slice(places.feed).filter(slot=>!slot.again).length;
  const {reel,step}=useReel(tab,slots,place,move,open&&!locked);

  // Everything after the current clip is planned again: a vote or a new find counts at once.
  const replan=useEffectEvent((votes:Feedback,keep:number)=>
    setFeed(old=>planFeed(old.slice(0,keep).filter(slot=>!broken.has(slot.clip.id)),clips,votes,seen)));
  useEffect(()=>{replan(feedback,places.feed+1);},[clips]);
  useEffect(()=>{if(feed.length&&feed.length-places.feed<6)replan(feedback,feed.length);},[places.feed,feed.length]);
  useEffect(()=>{
    if(!open)return;
    const request=new AbortController(),timer=setTimeout(()=>request.abort(),20000);
    let next=0,disposed=false;
    if(!library)void lastLibrary(request.signal).then(result=>{if(!disposed)setLibrary(old=>old??result);}).catch(()=>{/* The fresh one is on its way. */});
    void fetchLibrary(request.signal).then(result=>{
      if(disposed)return;
      setOffline(false);setLibrary(old=>old&&old.updated>=result.updated?old:result);
    }).catch(()=>{if(!disposed)setOffline(true);}).finally(()=>{
      clearTimeout(timer);
      // The search runs on a server around the clock. This page only collects what it has found.
      if(!disposed)next=window.setTimeout(()=>setRound(n=>n+1),library?120000:15000);
    });
    const online=()=>setRound(n=>n+1);
    window.addEventListener('online',online);
    return ()=>{disposed=true;clearTimeout(timer);clearTimeout(next);request.abort();window.removeEventListener('online',online);};
  },[open,round]);
  // Kills are counted on a server too. Without the numbers the feed works as before.
  const updated=library?.updated;
  useEffect(()=>{
    if(!open||!updated)return;
    const request=new AbortController();
    void fetchFacts(request.signal).then(found=>{if(found.size&&!request.signal.aborted)setFacts(found);});
    return ()=>request.abort();
  },[open,updated]);
  useEffect(()=>{
    const change=()=>setFull(!!stage.current&&document.fullscreenElement===stage.current);
    document.addEventListener('fullscreenchange',change);
    return ()=>document.removeEventListener('fullscreenchange',change);
  },[]);
  function toggleFull(){
    if(document.fullscreenElement)void document.exitFullscreen();
    else if(stage.current?.requestFullscreen)void stage.current.requestFullscreen().catch(()=>{});
    else (video as HTMLVideoElement&{webkitEnterFullscreen?:()=>void}|null)?.webkitEnterFullscreen?.();
  }
  useEffect(()=>{
    if(!open||!current)return;
    setFailure('');
    const timer=setTimeout(()=>rememberWatched(current.clip.id),1200);
    return ()=>clearTimeout(timer);
  },[open,current?.key]);
  useEffect(()=>{
    if(!undo)return;
    const timer=setTimeout(()=>setUndo(null),9000);
    return ()=>clearTimeout(timer);
  },[undo]);

  function move(to:number){
    if(current&&to>place)rememberWatched(current.clip.id);
    setPlaces(old=>({...old,[tab]:to}));setPlaying(true);setNotice('');
  }
  function browse(to:Tab){
    setTab(to);setPlaying(true);setFailure('');setNotice('');
    if(to==='top')setPlaces(old=>({...old,top:0}));
  }
  function persist(votes:Feedback){
    setFeedback(votes);replan(votes,places.feed+1);
    try{saveFeedback(votes);setStorageWarning(false);}catch{setStorageWarning(true);}
  }
  function decide(to:'later'|'skipped'|'fresh'){
    if(!current||locked)return;
    const {clip}=current;
    persist(moveReview(feedback,clip,to));setPlaying(true);
    if(to==='fresh'){setUndo(null);setNotice('Ролик вернулся в подбор.');}
    else setUndo({clip,message:to==='later'?'Отложено. Похожих роликов станет больше.':'Убрано. Похожих роликов станет меньше.'});
  }
  function restore(){
    if(!undo||locked)return;
    const {clip}=undo,votes=undoSkip({...feedback,later:(feedback.later??[]).filter(id=>id!==clip.id)},clip.id);
    persist(votes);setUndo(null);setPlaying(true);
    if(tab==='feed')setFeed(old=>planFeed([...old.slice(0,place).filter(slot=>slot.clip.id!==clip.id),{key:`${clip.id}:back${Date.now()}`,clip,again:false}],clips,votes,seen));
  }
  async function edit(item:Candidate){
    if(locked||busy.current)return;
    busy.current=true;setFailure('');setNotice('');setUndo(null);setTransfer({message:'Загружаю ролик…',canStop:true});
    try{
      await onLoad(item,(message,canStop,progress)=>setTransfer({message,canStop,progress}));
      if(!feedback.approved.some(c=>c.id===item.id))persist(moveReview(feedback,item,'approved'));
    }catch(error){setFailure(error instanceof Error?error.message:String(error));}
    finally{busy.current=false;setTransfer(null);}
  }
  function lose(clip:Clip,silent:boolean){
    // One dead link is skipped silently. Several in a row mean that the connection is gone, and two are enough when no server even answers.
    if((failures.current+=silent?2:1)>=4||navigator.onLine===false){setStalled(true);return;}
    setBroken(old=>new Set(old).add(clip.id));
  }
  function retry(){failures.current=0;setStalled(false);setAttempt(n=>n+1);setRound(n=>n+1);}
  const again=useEffectEvent(retry);
  // The connection comes back without anybody pressing a button.
  useEffect(()=>{
    if(!open||!stalled)return;
    const timer=setInterval(()=>{if(navigator.onLine)again();},15000),online=()=>again();
    window.addEventListener('online',online);
    return ()=>{clearInterval(timer);window.removeEventListener('online',online);};
  },[open,stalled]);
  function toggleSound(){
    setSound(!sound);
    try{localStorage.setItem(SOUND,sound?'off':'on');}catch{/* Session only. */}
  }
  function seek(way:1|-1){if(video&&current)video.currentTime=Math.min(Math.max(0,video.currentTime+way*(current.clip.duration<90?1:5)),current.clip.duration-.1);}
  const press=useEffectEvent((event:globalThis.KeyboardEvent)=>{
    if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!current||locked)return;
    if(document.fullscreenElement&&document.fullscreenElement!==stage.current||document.querySelector('dialog[open]'))return;
    const element=event.target instanceof Element?event.target:null;
    if(element?.closest('input,textarea,select,[contenteditable],audio,summary')||event.key===' '&&element?.closest('button,a'))return;
    const actions:Record<string,()=>void>={
      ArrowDown:()=>step(1),PageDown:()=>step(1),ArrowUp:()=>step(-1),PageUp:()=>step(-1),Space:()=>setPlaying(!playing),KeyM:toggleSound,
      ArrowLeft:()=>seek(-1),ArrowRight:()=>seek(1),
      KeyX:()=>{if(tab!=='skipped')decide('skipped');},KeyL:()=>{if(tab!=='later')decide('later');},
    };
    const run=actions[event.code];
    if(!run)return;
    event.preventDefault();
    if(!event.repeat||event.code==='ArrowLeft'||event.code==='ArrowRight')run();
  });
  useEffect(()=>{
    if(!open)return;
    const listen=(event:globalThis.KeyboardEvent)=>press(event);
    window.addEventListener('keydown',listen);
    return ()=>window.removeEventListener('keydown',listen);
  },[open]);
  function stepTab(event:KeyboardEvent,key:Tab){
    const by=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
    if(!by||locked||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    event.preventDefault();browse(tabKeys[(tabKeys.indexOf(key)+by+tabKeys.length)%tabKeys.length]);
    requestAnimationFrame(()=>selected.current?.focus());
  }

  function slide(slot:Slot,i:number){
    const {clip}=slot,now=i===place;
    // The one after the next is fetched only when the next has enough: on a slow connection they would take it from each other.
    const load=i<place+2||ready.has(slots[place+1].key);
    return <section className="feed-slide" key={slot.key} inert={!now} aria-label={now?`Ролик ${place+1}`:undefined}>
      <div className="feed-view">{open?<ClipPlayer key={attempt} clip={clip} take={slot.take} kills={killsOf(facts.get(clip.id))} load={load} current={now} sound={sound} playing={playing&&!transfer&&!stalled} onPlaying={setPlaying} onMuted={()=>setSound(false)} onVideo={follow}
        onStart={()=>{failures.current=0;setStarted(true);}} onReady={()=>setReady(old=>old.has(slot.key)?old:new Set(old).add(slot.key))} onBroken={silent=>lose(clip,silent)}/>:<div className="feed-frame" style={{'--ratio':clip.ratio} as CSSProperties}/>}</div>
      <p className="feed-about" dir="auto"><b>{sight(clip)}</b>{clip.author&&<strong>{clip.author}</strong>} {clip.title}</p>
    </section>;
  }
  const first=Math.max(0,place-1),counts:Record<Tab,number>={feed:fresh,top:lists.top.length,later:lists.later.length,skipped:lists.skipped.length};
  const loading=!library&&!offline&&tab!=='later'&&tab!=='skipped',clip=current?.clip,known=clip&&facts.get(clip.id),kills=useMemo(()=>killsOf(known)??NO_KILLS,[known]);
  const empty=tab==='later'?['Отложенных роликов нет','Нажми «На потом» у ролика, и он появится здесь.']:
    tab==='skipped'?['Отклонённых роликов нет','Сюда попадает всё, что отмечено «Не то». Любой ролик можно вернуть.']:
    !library?['Лента не загрузилась','Проверь интернет. Повторяю сам каждые 15 секунд.']:
    shortOnly?['Роликов до минуты больше нет','Сними фильтр, чтобы увидеть остальные.']:
    ['Все найденные ролики разобраны','Ищу дальше сам, новые появятся здесь.'];
  const views=tabKeys.map(key=>({key,name:tabs[key],count:counts[key]}));
  // A mouse click must not leave the focus on a button, or the next Space would press it again.
  const found=library&&<>Проверил {library.checked.toLocaleString('ru-RU')} {clipWord(library.checked)}, с читами {library.clips.length.toLocaleString('ru-RU')}{library.foundToday>0&&`, за сутки +${library.foundToday}`}.<br/>Искал {since(library.updated)}.{offline&&' Сейчас нет связи.'}</>;
  return <section className="feed" data-plain={!clip&&!loading&&!feedback.approved.length||undefined} aria-label="Metro Royale с читами" onMouseDown={event=>{if((event.target as Element).closest('button'))event.preventDefault();}}>
    {open&&<InBar side="left">
      <div className="switch feed-views" role="group" aria-label="Разделы ленты">{views.map(({key,name,count})=><button type="button" key={key} ref={tab===key?selected:null} onKeyDown={event=>stepTab(event,key)} disabled={locked} aria-pressed={tab===key} onClick={()=>browse(key)}>{name}{library&&<span>{count}</span>}</button>)}</div>
      <select className="feed-pick" aria-label="Раздел ленты" disabled={locked} value={tab} onChange={event=>browse(event.target.value as Tab)}>{views.map(({key,name,count})=><option key={key} value={key}>{name}{library&&`, ${count}`}</option>)}</select>
    </InBar>}
    {open&&(tab==='feed'||tab==='top')&&<InBar side="right"><button type="button" className="chip feed-short" disabled={locked} aria-pressed={shortOnly} onClick={()=>setShortOnly(!shortOnly)}>До минуты</button></InBar>}
    <div className="stage feed-stage" ref={stage}>
      {current&&clip?<>
        <div className="feed-reel" ref={reel} key={tab}>
          <div aria-hidden="true" style={{height:`${first*100}%`}}/>
          {slots.slice(first,place+3).map((slot,i)=>slide(slot,first+i))}
          <div aria-hidden="true" style={{height:`${Math.max(0,slots.length-place-3)*100}%`}}/>
        </div>
        <ClipBar clip={clip} video={video} kills={kills} playing={playing&&!transfer&&!stalled} sound={sound} full={full} onPlaying={setPlaying} onSound={toggleSound} onFull={toggleFull}>
          <div className="feed-pager" role="group" aria-label="Листать ролики">
            <button type="button" className="icon-button" disabled={locked||!place} aria-label="Предыдущий ролик" title="Предыдущий ролик (стрелка вверх)" onClick={()=>step(-1)}><Glyph name="arrow-up"/></button>
            <button type="button" className="btn" disabled={locked||place>=slots.length-1} aria-label="Следующий ролик" title="Следующий ролик (стрелка вниз)" onClick={()=>step(1)}><span>Следующий</span><Glyph name="arrow-down"/></button>
          </div>
        </ClipBar>
        {transfer?<div className="feed-note">
          <p role="status">{transfer.message}</p><progress aria-label="Загрузка ролика" value={transfer.progress} max={1}/>
          {transfer.canStop&&<div><button type="button" className="btn" onClick={onStop}>Остановить</button></div>}
        </div>:stalled&&<div className="feed-note">
          <p role="alert">Видео не открываются. Похоже, нет связи с Kuaishou. Пробую снова каждые 15 секунд.</p><div><button type="button" className="btn" onClick={()=>{setBroken(new Set());retry();}}><Glyph name="arrow-clockwise"/>Попробовать сейчас</button></div>
        </div>}
      </>:loading?<><div className="feed-slide feed-loading"><div className="feed-view"><div className="feed-frame" style={{'--ratio':2.1} as CSSProperties}/></div><span className="sr-only" role="status">Открываю ленту</span></div><div className="feed-bar"/></>:<div className="start feed-empty">
        <h2 role="status">{empty[0]}</h2>{empty[1]&&<p>{empty[1]}</p>}
        <div className="start-keys">
          {!library&&(tab==='feed'||tab==='top')&&<button type="button" className="btn" onClick={()=>setRound(n=>n+1)}><Glyph name="arrow-clockwise"/>Повторить</button>}
          {tab!=='feed'&&feed.length>0&&<button type="button" className="btn" onClick={()=>browse('feed')}><Glyph name="cards"/>Смотреть ленту</button>}
          {tab==='feed'&&library&&shortOnly&&<button type="button" className="btn" onClick={()=>setShortOnly(false)}>Показать любые</button>}
          {tab==='feed'&&library&&!shortOnly&&lists.skipped.length>0&&<button type="button" className="btn" onClick={()=>browse('skipped')}>Пересмотреть отклонённые</button>}
        </div>
        {found&&!feedback.approved.length&&<small>{found}</small>}
      </div>}
      {undo&&<div className="feed-toast"><span role="status">{undo.message}</span><button type="button" className="text-button" disabled={locked} onClick={restore}>Отменить</button></div>}
    </div>
    <aside className="inspector" aria-label="О ролике">
      <div className="inspector-page">
        {(clip||loading)&&<section className="feed-do" aria-label="Что сделать с роликом">
          <button type="button" className="btn solid tall" disabled={locked||!clip} title="Готовый ролик с твоей озвучкой одной кнопкой" onClick={()=>clip&&onAuto(clip)}><Glyph name="lightning-fill"/>Смонтировать</button>
          <button type="button" className="btn feed-edit" disabled={locked||!clip} title="Открыть ролик в редакторе целиком" onClick={()=>clip&&void edit(clip)}><Glyph name="scissors"/>В редактор</button>
          {tab!=='later'&&<button type="button" className="btn" disabled={locked||!clip} title="Отложить (L). Похожих роликов станет больше" onClick={()=>decide('later')}><Glyph name="bookmark-simple"/>На потом<kbd aria-hidden="true">L</kbd></button>}
          {tab==='feed'||tab==='top'?<button type="button" className="btn" disabled={locked||!clip} title="Убрать (X). Похожих роликов станет меньше" onClick={()=>decide('skipped')}><Glyph name="thumbs-down"/>Не то<kbd aria-hidden="true">X</kbd></button>:
            <button type="button" className="btn" disabled={locked||!clip} title="Вернуть в ленту" onClick={()=>decide('fresh')}><Glyph name="arrow-counter-clockwise"/>Вернуть</button>}
        </section>}
        {(failure||storageWarning||notice)&&<div className={failure||storageWarning?'alert error':'alert notice'} role={failure||storageWarning?'alert':'status'}>
          <span>{failure||(storageWarning?'Браузер не сохранил выбор. Он действует только в этой вкладке.':notice)}</span>
        </div>}
        {clip&&<section>
          <h2>{sight(clip)}</h2>
          <dl className="facts">
            {tab==='top'&&<Fact name="Место">{place+1} из {slots.length}</Fact>}
            {known&&<Fact name="Киллы">{kills.length?`${kills.length}${known.score>0?', на ролик хватит':kills.length<4?', на ролик маловато':''}`:'не подтвердились'}</Fact>}
            <Fact name="Длина">{timecode(clip.duration,false)}</Fact>
            {known&&<Fact name="Видео">{known.width}×{known.height}, {Math.round(known.fps)} к/с</Fact>}
            {clip.likeness>=.8&&<Fact name="Стиль">как в твоих монтажах</Fact>}
            <Fact name="Найден">{since(clip.added)}</Fact>
            {current.again&&<Fact name="Повтор">{openingOf(clip,current.take,kills)===openingOf(clip)?'уже был в ленте':'с другого места'}</Fact>}
          </dl>
        </section>}
        {clip&&<section className="feed-author">
          <p dir="auto" title={clip.title}>{clip.author&&<strong>{clip.author}</strong>} {clip.title}</p>
          <a className="text-button" href={clip.url} target="_blank" rel="noopener noreferrer">Открыть на Kuaishou</a>
        </section>}
        {feedback.approved.length>0&&<details className="fold feed-used"><summary>Были в монтаже <small>{feedback.approved.length}</small></summary><ul>{[...feedback.approved].reverse().map(item=><li key={item.id}>
          <a href={item.url} target="_blank" rel="noopener noreferrer" dir="auto" title={item.title}>{item.title}</a>
          <button type="button" className="icon-button" disabled={locked} title="В редактор" aria-label={`В редактор: ${item.title}`} onClick={()=>void edit(all?.find(c=>c.id===item.id)??item)}><Glyph name="scissors" size={16}/></button>
          <button type="button" className="icon-button" disabled={locked} title="Загрузить по ссылке" aria-label={`Загрузить по ссылке: ${item.title}`} onClick={()=>setNotice(onQueue(item.url))}><Glyph name="link-simple" size={16}/></button>
          <button type="button" className="icon-button" disabled={locked} title="Убрать из списка" aria-label={`Убрать из списка: ${item.title}`} onClick={()=>persist({...feedback,approved:feedback.approved.filter(c=>c.id!==item.id)})}><Glyph name="x" size={16}/></button>
        </li>)}</ul></details>}
      </div>
      <p className="feed-search" data-state={offline?'offline':undefined}>{found??(offline?'Нет связи с лентой.':'Загружаю найденные ролики.')}{current&&tab==='feed'&&!fresh&&<><br/>Новые закончились. Пока ищу, показываю старые с других мест.</>}</p>
    </aside>
    {(slots.length>0||loading)&&<ClipStrip slots={slots} place={place} name={tab==='feed'?'Дальше':tabs[tab]} note={loading?'':tab==='feed'?fresh>1?`${fresh-1} новых`:'повторы':`${place+1} из ${slots.length}`} numbered={tab==='top'} go={started} kills={clip=>killsOf(facts.get(clip.id))?.length} disabled={locked} onPick={move}/>}
  </section>;
}
