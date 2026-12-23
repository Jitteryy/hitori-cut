import {useEffect,useEffectEvent,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent} from 'react';
import {loadFeedback,moveReview,rememberWatched,saveFeedback,undoSkip,type Candidate,type Feedback} from './discovery';
import {bestClips,clipsIn,fetchLibrary,planFeed,seenClips,since,type Clip,type Library,type Slot} from './metro-feed';
import {ClipPlayer,useReel} from './ClipReel';
import './kuaishou-discovery.css';

type Tab='feed'|'top'|'later'|'skipped';
const tabs:Record<Tab,string>={feed:'Для тебя',top:'Топ-10',later:'На потом',skipped:'Отклонённые'};
const tabKeys=Object.keys(tabs) as Tab[];
const icons={
  auto:'M12 3l2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3z',
  edit:'M4 4h16v16H4zM4 9h16M9 4 7 9m8-5-2 5m-3 4 4 2-4 2z',
  later:'M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z',
  no:'M6 6l12 12M18 6 6 18',
  back:'M8 4 2 10l6 6M3 10h12a5 5 0 0 1 0 10h-3',
  sound:'M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  muted:'M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5',
  link:'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  up:'m5 15 7-7 7 7',down:'m5 9 7 7 7-7',
  short:'M21 13a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM10 1h4m-2 7v5l3 2',
};
function Icon({name}:{name:keyof typeof icons}){
  return <svg className="ks-icon" aria-hidden="true" viewBox="0 0 24 24"><path d={icons[name]}/></svg>;
}
const SOUND='hitori-cut:feed-sound:v1';
function storedSound(){try{return localStorage.getItem(SOUND)==='on';}catch{return false;}}
function clipWord(n:number){
  const tail=n%100>10&&n%100<20?0:n%10;
  return tail===1?'ролик':tail>1&&tail<5?'ролика':'роликов';
}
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
  const [broken,setBroken]=useState<ReadonlySet<string>>(new Set()),[stalled,setStalled]=useState(false);
  const [undo,setUndo]=useState<{clip:Clip;message:string}|null>(null),[notice,setNotice]=useState(''),[failure,setFailure]=useState('');
  const [transfer,setTransfer]=useState<{message:string;canStop:boolean;progress?:number}|null>(null);
  const [seen]=useState(seenClips),failures=useRef(0),busy=useRef(false),selected=useRef<HTMLButtonElement>(null);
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
  function lose(clip:Clip){
    // One dead link is skipped silently. Several in a row mean that the connection is gone.
    if(++failures.current>=4||navigator.onLine===false){setStalled(true);return;}
    setBroken(old=>new Set(old).add(clip.id));
  }
  function retry(){failures.current=0;setStalled(false);setBroken(new Set());setRound(n=>n+1);}
  function toggleSound(){
    setSound(!sound);
    try{localStorage.setItem(SOUND,sound?'off':'on');}catch{/* Session only. */}
  }
  const press=useEffectEvent((event:globalThis.KeyboardEvent)=>{
    if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!current||locked)return;
    if(document.fullscreenElement||document.querySelector('dialog[open]'))return;
    const element=event.target instanceof Element?event.target:null;
    if(element?.closest('input,textarea,select,[contenteditable],audio,summary')||event.key===' '&&element?.closest('button,a'))return;
    const actions:Record<string,()=>void>={
      ArrowDown:()=>step(1),PageDown:()=>step(1),ArrowUp:()=>step(-1),PageUp:()=>step(-1),Space:()=>setPlaying(!playing),KeyM:toggleSound,
      KeyX:()=>{if(tab!=='skipped')decide('skipped');},KeyL:()=>{if(tab!=='later')decide('later');},
    };
    const run=actions[event.code];
    if(!run)return;
    event.preventDefault();
    if(!event.repeat)run();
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
    const facts=[clip.coverage>=.5?'Читы видно почти весь ролик':clip.coverage>=.25?'Читы видно в большинстве боёв':'Читы видно в отдельных боях',clip.likeness>=.8&&'Похоже на твои монтажи'].filter(Boolean);
    return <section className="ks-slide" key={slot.key} inert={!now} aria-label={now?`Ролик ${place+1}`:undefined}>
      {open?<ClipPlayer clip={clip} current={now} sound={sound} playing={playing&&!transfer&&!stalled} onPlaying={setPlaying} onMuted={()=>setSound(false)}
        onStart={()=>{failures.current=0;}} onBroken={()=>lose(clip)}/>:<div className="ks-frame" style={{'--ratio':clip.ratio} as CSSProperties}/>}
      <div className="ks-rail">
        <button className="ks-primary" disabled={locked} title="Готовый ролик с твоей озвучкой одной кнопкой" onClick={()=>onAuto(clip)}><Icon name="auto"/><span>Смонтировать</span></button>
        <button disabled={locked} title="Открыть ролик в редакторе целиком" onClick={()=>void edit(clip)}><Icon name="edit"/><span>В монтаж</span></button>
        {tab!=='later'&&<button disabled={locked} onClick={()=>decide('later')}><Icon name="later"/><span>На потом</span></button>}
        {tab==='feed'||tab==='top'?<button disabled={locked} onClick={()=>decide('skipped')}><Icon name="no"/><span>Не то</span></button>:
          <button disabled={locked} onClick={()=>decide('fresh')}><Icon name="back"/><span>Вернуть</span></button>}
        <button aria-pressed={sound} onClick={toggleSound}><Icon name={sound?'sound':'muted'}/><span>{sound?'Со звуком':'Без звука'}</span></button>
        <a href={clip.url} target="_blank" rel="noopener noreferrer"><Icon name="link"/><span>Оригинал</span></a>
      </div>
      <div className="ks-about">
        <p className="ks-facts">{tab==='top'&&<b>№ {i+1}</b>}{slot.again&&<b>Повтор</b>}{facts.map(text=><span key={String(text)}>{text}</span>)}</p>
        <p className="ks-title" dir="auto" title={clip.title}>{clip.author&&<strong>{clip.author}</strong>} {clip.title}</p>
      </div>
      {now&&transfer&&<div className="ks-transfer">
        <span role="status">{transfer.message}</span>
        <progress aria-label="Загрузка ролика" value={transfer.progress} max={1}/>
        {transfer.canStop&&<button onClick={onStop}>Остановить</button>}
      </div>}
      {now&&stalled&&!transfer&&<div className="ks-transfer">
        <span role="alert">Видео не открываются. Похоже, нет связи с Kuaishou.</span>
        <button onClick={retry}>Попробовать снова</button>
      </div>}
    </section>;
  }
  const first=Math.max(0,place-1),counts:Record<Tab,number>={feed:fresh,top:lists.top.length,later:lists.later.length,skipped:lists.skipped.length};
  const empty=tab==='later'?['Отложенных роликов пока нет','Нажми «На потом» под роликом, и он появится здесь.']:
    tab==='skipped'?['Отклонённых роликов нет','Здесь собирается всё, что отмечено «Не то». Любой ролик можно вернуть.']:
    !library?[offline?'Не получается загрузить ленту':'Открываю ленту…',offline?'Проверь интернет. Повторяю автоматически.':'']:
    shortOnly?['Роликов до минуты больше нет','Сними фильтр, чтобы увидеть остальные.']:
    ['Все найденные ролики разобраны','Поиск идёт сам, новые ролики появятся здесь без твоего участия.'];
  // A mouse click must not leave the focus on a button, or the next Space would press it again.
  return <section className="ks-discovery" aria-label="Metro Royale с читами" onMouseDown={event=>{if((event.target as Element).closest('button'))event.preventDefault();}}>
    <div className="ks-navigation">
      <div className="ks-queues" role="group" aria-label="Разделы">
        {tabKeys.map(key=><button key={key} ref={tab===key?selected:null} onKeyDown={event=>stepTab(event,key)} disabled={locked} aria-pressed={tab===key} onClick={()=>browse(key)}>
          {tabs[key]} <span>{counts[key]}</span>
        </button>)}
      </div>
      {(tab==='feed'||tab==='top')&&<button className="ks-short" disabled={locked} aria-pressed={shortOnly} onClick={()=>setShortOnly(!shortOnly)}><Icon name="short"/><span>До минуты</span></button>}
    </div>
    <div className="ks-stage">
      {current?<>
        <div className="ks-reel" ref={reel} key={tab}>
          <div aria-hidden="true" style={{height:`${first*100}%`}}/>
          {slots.slice(first,place+2).map((slot,i)=>slide(slot,first+i))}
          <div aria-hidden="true" style={{height:`${Math.max(0,slots.length-place-2)*100}%`}}/>
        </div>
        <div className="ks-pager" role="group" aria-label="Листать ролики">
          <button disabled={locked||!place} aria-label="Предыдущий ролик" onClick={()=>step(-1)}><Icon name="up"/></button>
          <button disabled={locked||place>=slots.length-1} aria-label="Следующий ролик" onClick={()=>step(1)}><Icon name="down"/></button>
        </div>
      </>:<div className="ks-empty">
        <h3 role="status">{empty[0]}</h3>{empty[1]&&<p>{empty[1]}</p>}
        {tab!=='feed'&&feed.length>0&&<button onClick={()=>browse('feed')}>Смотреть ленту</button>}
        {tab==='feed'&&library&&!shortOnly&&lists.skipped.length>0&&<button onClick={()=>browse('skipped')}>Пересмотреть отклонённые</button>}
      </div>}
      {undo&&<div className="ks-toast"><span role="status">{undo.message}</span><button disabled={locked} onClick={restore}>Отменить</button></div>}
    </div>
    {(failure||storageWarning||notice)&&<p className="ks-notice" data-problem={!!failure||storageWarning} role={failure||storageWarning?'alert':'status'}>
      {failure||(storageWarning?'Браузер не сохранил выбор. Он действует только в этой вкладке.':notice)}
    </p>}
    <div className="ks-search" data-state={offline?'offline':!library?'loading':Date.now()/1000-library.updated>12*3600?'limited':'done'}>
      <p>{library?<>
        {current&&tab==='feed'&&!fresh?'Новые закончились, показываю лучшие ещё раз. ':''}Поиск обновлён {since(library.updated)}. Проверено {library.checked.toLocaleString('ru-RU')} {clipWord(library.checked)}, с читами {library.clips.length.toLocaleString('ru-RU')}{library.foundToday>0&&`, за сутки +${library.foundToday}`}.{offline&&' Сейчас нет связи.'}
      </>:offline?'Нет связи с лентой. Повторю через 15 секунд.':'Загружаю найденные ролики…'}</p>
      <p className="ks-keys"><kbd>↑</kbd><kbd>↓</kbd> листать <kbd>X</kbd> не то <kbd>L</kbd> на потом <kbd>M</kbd> звук</p>
    </div>
    {feedback.approved.length>0&&<details className="ks-selects"><summary>Были в монтаже <span>{feedback.approved.length}</span></summary><ul>{[...feedback.approved].reverse().map(item=><li key={item.id}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" dir="auto">{item.title}</a><div>
        <button disabled={locked} onClick={()=>void edit(all?.find(c=>c.id===item.id)??item)}>В монтаж</button>
        <button disabled={locked} onClick={()=>setNotice(onQueue(item.url))}>В поле импорта</button>
        <button disabled={locked} onClick={()=>persist({...feedback,approved:feedback.approved.filter(c=>c.id!==item.id)})}>Убрать</button>
      </div>
    </li>)}</ul></details>}
  </section>;
}
