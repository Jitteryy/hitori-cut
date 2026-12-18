import {useEffect,useEffectEvent,useMemo,useRef,useState,type KeyboardEvent} from 'react';
import {scanBatch,scanCandidate,scanPreview} from './overlay-scan';
import {feedQueues,metroQueues,fetchFrameIndex,withIndexedLinks,type FrameIndex,loadCatalog,loadFeedback,mergeFeed,moveReview,saveFeedback,fetchFeed,rememberWatched,unseenFirst,undoSkip,type ArchiveSample,type Candidate,type Feedback,type ReviewQueue} from './discovery';
import {listVideos} from './video-archive';
import {clock} from './project';
import './kuaishou-discovery.css';

const queues:Record<ReviewQueue,string>={fresh:'Бои с ESP',later:'На потом',skipped:'Пропущенные'};
const queueKeys=Object.keys(queues) as ReviewQueue[];

function CueIcon({path}:{path:string}){
  return <svg className="ks-cue" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
    <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

type Props={
  active:boolean;disabled:boolean;onQueue:(url:string)=>string;onStop:()=>void;
  visible:boolean;
  onLoad:(item:Candidate,report:(message:string,canStop:boolean,progress?:number)=>void,edit:boolean,local?:File)=>Promise<File>;
};

// One step per gesture, including on trackpads that send a long tail of wheel events.
function useFeedNavigation(enabled:boolean,page:(step:number)=>void){
  const article=useRef<HTMLElement>(null);
  const step=useEffectEvent(page);
  useEffect(()=>{
    const area=article.current;
    if(!enabled||!area)return;
    const controller=new AbortController(),{signal}=controller;
    const blocked=()=>document.fullscreenElement||document.querySelector('dialog[open]');
    let distance=0,last=-Infinity,moved=false;
    area.addEventListener('wheel',e=>{
      if(blocked()||e.ctrlKey||e.metaKey||e.shiftKey||Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;
      e.preventDefault();
      if(e.timeStamp-last>160||Math.sign(distance)!==Math.sign(e.deltaY)){distance=0;moved=false;}
      last=e.timeStamp;
      distance+=e.deltaY*(e.deltaMode===0?1:40);
      if(!moved&&Math.abs(distance)>=32){moved=true;step(Math.sign(distance));}
    },{passive:false,signal});
    window.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||blocked())return;
      if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable],audio,summary'))return;
      if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
      e.preventDefault();if(!e.repeat)step(e.key==='ArrowDown'?1:-1);
    },{signal});
    let start:Touch|undefined;
    area.addEventListener('touchstart',e=>{
      start=e.touches.length===1&&e.target instanceof Element&&e.target.closest('.ks-player')?e.touches[0]:undefined;
    },{passive:true,signal});
    area.addEventListener('touchend',e=>{
      const from=start;start=undefined;
      if(!from||blocked()||e.touches.length)return;
      const end=e.changedTouches[0],dy=from.clientY-end.clientY;
      if(Math.abs(dy)>42&&Math.abs(dy)>Math.abs(from.clientX-end.clientX)*1.3)step(Math.sign(dy));
    },{passive:true,signal});
    return ()=>controller.abort();
  },[enabled]);
  return article;
}

function InlinePreview({item,loading,onPreview,disabled}:{item:Candidate;loading:boolean;onPreview:()=>void;disabled:boolean}){
  // A refreshed signed CDN URL should not restart a video mid-playback.
  const [source,setSource]=useState(item.preview);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(failed&&item.preview!==source){setSource(item.preview);setFailed(false);}
  },[failed,source,item.preview]);
  const video=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    const player=video.current;
    return ()=>player?.pause();
  },[failed]);
  const cue=item.review?clock(item.review.at,true):'';
  if(!source||failed)return <div className="ks-source">
    {item.review&&item.duration&&<>
      <span>Подсветка с</span>
      <strong>{cue.slice(0,-2)}<span>{cue.slice(-2)}</span></strong>
      <div className="ks-ruler" aria-hidden="true" data-duration={clock(item.duration)}>
        <i style={{left:`${100*item.review.at/item.duration}%`}}/>
      </div>
    </>}
    <span>{loading&&!failed?'Ищу превью…':'Превью недоступно'}</span>
    <button disabled={disabled} onClick={onPreview}><span className="ks-play">▶</span> Загрузить для просмотра</button>
    <small>Загрузится весь ролик без добавления в монтаж.</small>
  </div>;
  const at=item.review?.at??item.detectedAt;
  return <video ref={video} className="ks-inline-video" src={at!==undefined?`${source}#t=${at}`:source}
    controls muted autoPlay loop playsInline aria-label={`Предпросмотр: ${item.title}`}
    onLoadedMetadata={e=>{const v=e.currentTarget;v.dataset.portrait=String(v.videoHeight>v.videoWidth);}}
    onError={()=>setFailed(true)}/>;
}

export default function KuaishouDiscovery({active,visible,disabled,onQueue,onLoad,onStop}:Props){
  const [feedback,setFeedback]=useState(loadFeedback),[storageWarning,setStorageWarning]=useState(false);
  const [catalog,setCatalog]=useState<Candidate[]>([]),[live,setLive]=useState<Candidate[]>([]);
  const [archive,setArchive]=useState<ArchiveSample[]>([]),[notice,setNotice]=useState('');
  const [loading,setLoading]=useState(true),[catalogError,setCatalogError]=useState(false);
  const [shortOnly,setShortOnly]=useState(false),[transfer,setTransfer]=useState<{message:string;canStop:boolean;progress?:number}|null>(null);
  const [failure,setFailure]=useState('');
  const [unavailable,setUnavailable]=useState(false),[round,setRound]=useState(0);
  const [arrivals,setArrivals]=useState<string[]>([]);
  const revision=useRef(0);
  const [skipped,setSkipped]=useState<{item:Candidate;shortOnly:boolean}|null>(null);
  const [pin,setPin]=useState<string|null>(null);
  const [queue,setQueue]=useState<ReviewQueue>('fresh');
  const [detections,setDetections]=useState(new Map<string,number>());
  const scanned=useRef(new Set<string>());
  const retryAfter=useRef(new Map<string,number>());
  const [scanning,setScanning]=useState(false);
  const [manual,setManual]=useState(false),[progress,setProgress]=useState('');
  const saveData=(navigator as Navigator&{connection?:{saveData?:boolean}}).connection?.saveData;
  const browsing=queue==='fresh';
  const selectedQueue=useRef<HTMLButtonElement>(null);
  const [online,setOnline]=useState(()=>globalThis.navigator?.onLine!==false);
  const editing=useRef(false);
  const [local,setLocal]=useState<{id:string;file:File;url:string}|null>(null);
  const [index,setIndex]=useState<FrameIndex>();
  const [indexError,setIndexError]=useState(false);
  const pool=useMemo(()=>feedQueues(catalog,withIndexedLinks(live,index),feedback,archive,shortOnly),[catalog,live,index,feedback,archive,shortOnly]);
  const lists=useMemo(()=>metroQueues(pool,detections,index),[pool,detections,index]);
  const approved=feedback.approved.filter(item=>catalog.some(c=>c.id===item.id&&c.review?.metroCombat)||detections.has(item.id)||index?.matches.has(item.id));
  const delayed=indexError||!!index&&Date.now()/1000-index.updated>3*3600;
  const picks=lists[queue],position=Math.max(0,picks.findIndex(c=>c.id===pin));
  const firstBatch=loading&&online&&!live.length&&browsing;
  const current=firstBatch?undefined:picks[position],locked=disabled||!!transfer,open=active&&visible;
  const added=browsing?picks.filter(c=>arrivals.includes(c.id)&&c.id!==current?.id):[];
  const cached=local&&local.id===current?.id?local:null;
  const next=picks.length>1?picks[(position+1)%picks.length]:undefined;
  const article=useFeedNavigation(open&&!locked&&!!current&&picks.length>1,page);
  useEffect(()=>{
    if(current?.preview)setPin(current.id);
    if(current)setArrivals(ids=>ids.includes(current.id)?ids.filter(id=>id!==current.id):ids);
  },[current?.id,current?.preview]);
  // Never persist a local preview or retain skipped footage.
  useEffect(()=>()=>{if(local)URL.revokeObjectURL(local.url);},[local]);
  useEffect(()=>{if(!open||local?.id!==current?.id)setLocal(null);},[open,current?.id,local]);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine!==false);
    window.addEventListener('online',update);window.addEventListener('offline',update);
    return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  const refresh=()=>setRound(n=>n+1);

  function persist(value:Feedback){
    setFeedback(value);
    try{saveFeedback(value);setStorageWarning(false);}catch{setStorageWarning(true);}
  }
  const publish=useEffectEvent((rows:Candidate[])=>{
    if(!rows.length)return;
    const known=new Set(live.map(c=>c.id));
    const merged=mergeFeed(live,rows,catalog,feedback,archive);
    if(!live.length){setLive(unseenFirst(merged));return;}
    const incoming=merged.filter(c=>!known.has(c.id)).map(c=>c.id);
    if(incoming.length)setArrivals(ids=>[...ids,...incoming]);
    setLive(merged);
  });
  useEffect(()=>{
    if(!open)return;
    const request=new AbortController();
    const timer=setTimeout(()=>request.abort(),8000);
    let disposed=false;
    void loadCatalog(request.signal).then(items=>{
      if(!disposed){setCatalog(items);setCatalogError(false);}
    }).catch(()=>{if(!disposed)setCatalogError(true);}).finally(()=>clearTimeout(timer));
    return ()=>{disposed=true;clearTimeout(timer);request.abort();};
  },[open,online]);
  const publishIndex=useEffectEvent((result:FrameIndex)=>{
    setIndexError(false);
    if(index&&index.updated>=result.updated)return;
    if(index)setArrivals(ids=>[...new Set([...ids,...[...result.matches.keys()].filter(id=>!index.matches.has(id))])]);
    setIndex(result);
  });
  // Index and live previews update independently. Preserve the last successful
  // index during an outage, and never wait for the next scan to show a match.
  useEffect(()=>{
    if(!open||!online)return;
    const request=new AbortController();
    const timer=setTimeout(()=>request.abort(),12000);
    let disposed=false;
    void fetchFrameIndex(request.signal).then(result=>{if(!disposed)publishIndex(result);})
      .catch(()=>{if(!disposed)setIndexError(true);}).finally(()=>clearTimeout(timer));
    return ()=>{disposed=true;clearTimeout(timer);request.abort();};
  },[open,online,round]);
  // The server keeps collecting while the browser is closed. Poll only for
  // changes and keep the current player mounted across updates and outages.
  useEffect(()=>{
    if(!open||!online){setLoading(false);return;}
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),30000);
    let disposed=false;
    setLoading(true);
    void fetchFeed(controller.signal,revision.current).then(result=>{
      if(disposed)return;
      publish(result.items);
      revision.current=result.revision;
      setUnavailable(result.age===null||result.age>300);
    }).catch(()=>{if(!disposed)setUnavailable(true);}).finally(()=>{
      clearTimeout(timer);if(!disposed)setLoading(false);
    });
    return ()=>{disposed=true;clearTimeout(timer);controller.abort();};
  },[open,round,online]);
  useEffect(()=>{
    if(!open||!online||loading||manual)return;
    const timer=setTimeout(refresh,30000);
    return ()=>clearTimeout(timer);
  },[open,online,loading,manual]);
  useEffect(()=>{
    if(!active)return;
    let cancelled=false;
    void listVideos().then(rows=>{if(!cancelled)setArchive(rows);}).catch(()=>{});
    return ()=>{cancelled=true;};
  },[active]);

  const ready=(c:Candidate)=>(retryAfter.current.get(c.id)??0)<=Date.now();
  const nextScan=useEffectEvent(()=>pool.fresh.find(c=>ready(c)&&!index?.matches.has(c.id)&&!scanned.current.has(c.id)&&scanCandidate(c)));
  const batch=useEffectEvent(()=>scanBatch(pool.fresh.filter(ready),scanned.current,index?.matches));
  function search(){
    browse('fresh');setProgress('');setManual(true);setLoading(true);refresh();
  }
  async function check(card:Candidate,signal:AbortSignal){
    let at:number|undefined;
    try{at=await scanPreview(card,AbortSignal.any([signal,AbortSignal.timeout(16000)]));}
    catch(error){
      if(!signal.aborted)retryAfter.current.set(card.id,Date.now()+300000);
      throw error;
    }
    signal.throwIfAborted();
    retryAfter.current.delete(card.id);
    scanned.current.add(card.id);
    if(at===undefined)return false;
    setDetections(prev=>new Map(prev).set(card.id,at));
    setArrivals(ids=>[...ids,card.id]);
    return true;
  }
  useEffect(()=>{
    if(!manual)return;
    if(!open||locked||!online||saveData){setManual(false);return;}
    if(loading)return;
    const stop=new AbortController(),cards=batch();
    async function run(){
      let found=0,failed=0;
      for(const [i,card] of cards.entries()){
        setProgress(`Проверяю кадры · ${i+1} из ${cards.length}`);
        try{if(await check(card,stop.signal))found++;}
        catch{if(stop.signal.aborted)return;failed++;}
      }
      if(stop.signal.aborted)return;
      setProgress(!cards.length?(unavailable?'Не удалось обновить ленту. Попробуй ещё раз позже.':'Новых роликов для проверки пока нет.'):
        `Проверено сейчас: ${cards.length-failed} · Совпадений: ${found}`+(failed?` · Не удалось открыть: ${failed}`:''));
      setManual(false);
    }
    void run();
    return ()=>stop.abort();
  },[manual,open,locked,online,loading,saveData,unavailable]);
  useEffect(()=>{
    if(manual||!open||locked||!online||!live.length||saveData)return;
    const stop=new AbortController();
    let timer:number;
    async function sample(){
      if(stop.signal.aborted)return;
      const card=!document.hidden&&nextScan();
      if(card){
        setScanning(true);
        try{await check(card,stop.signal);}catch{/* Retry inaccessible previews on a future search. */}
        if(stop.signal.aborted)return;
        setScanning(false);
      }
      timer=window.setTimeout(sample,30000);
    }
    void sample();
    return ()=>{stop.abort();clearTimeout(timer);setScanning(false);};
  },[open,locked,online,!!live.length,manual,saveData]);

  function browse(to:ReviewQueue,id:string|null=null){
    setQueue(to);setPin(id);setFailure('');setNotice('');
  }
  function stepQueue(event:KeyboardEvent,key:ReviewQueue){
    if(locked||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    const step=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
    if(!step)return;
    event.preventDefault();browse(queueKeys[(queueKeys.indexOf(key)+step+queueKeys.length)%queueKeys.length]);
    requestAnimationFrame(()=>selectedQueue.current?.focus());
  }
  function page(step:number){
    if(locked||picks.length<2)return;
    if(browsing&&current)rememberWatched(current.id);
    browse(queue,picks[(position+step+picks.length)%picks.length].id);
  }
  function decide(to:ReviewQueue){
    if(!current||locked||editing.current)return;
    persist(moveReview(feedback,current,to));
    if(to==='skipped')setSkipped({item:current,shortOnly});
    else if(skipped?.item.id===current.id)setSkipped(null);
    if(to==='fresh'){
      if(!current.duration||current.duration>60)setShortOnly(false);
      browse('fresh',current.id);
    }else browse(queue,next?.id);
    if(to==='later')setNotice('Ролик добавлен в «На потом».');
    if(to==='fresh'||!next)requestAnimationFrame(()=>selectedQueue.current?.focus());
  }
  function undo(){
    if(!skipped||locked||editing.current)return;
    const {item}=skipped;
    persist(undoSkip(feedback,item.id));setShortOnly(skipped.shortOnly);
    browse('fresh',item.id);setSkipped(null);requestAnimationFrame(()=>selectedQueue.current?.focus());
  }
  async function edit(item:Candidate,approve=true){
    if(locked||editing.current)return;
    editing.current=true;setFailure('');setNotice('');
    setTransfer({message:'Загружаю ролик…',canStop:true});
    try{
      const file=await onLoad(item,(message,canStop,progress)=>setTransfer({message,canStop,progress}),approve,approve&&cached?.id===item.id?cached.file:undefined);
      if(!approve){setLocal({id:item.id,file,url:URL.createObjectURL(file)});return;}
      if(skipped?.item.id===item.id)setSkipped(null);
      if(current?.id===item.id)setPin(next?.id??null);
      if(!feedback.approved.some(c=>c.id===item.id))persist(moveReview(feedback,item,'approved'));
    }catch(error){setFailure(error instanceof Error?error.message:String(error));}
    finally{editing.current=false;setTransfer(null);}
  }
  const transferStatus=transfer&&<div className="ks-transfer">
    <span role="status">{transfer.message}</span>
    <progress aria-label="Загрузка ролика" value={transfer.progress} max={1}/>
    {transfer.canStop&&<button onClick={onStop}>Остановить</button>}
  </div>;
  return <section className="ks-discovery" aria-labelledby="ks-discovery-title">
    <div className="ks-navigation" style={{display:'var(--ks-navigation, contents)'}}>
      <header className="ks-discovery-intro">
        <h2 id="ks-discovery-title">Metro Royale</h2>
        <div className="ks-tools">
          {skipped&&<button className="ks-undo" disabled={locked} onClick={undo}>
            <CueIcon path="M8 4 2 10l6 6M3 10h12a5 5 0 0 1 0 10h-3"/>Отменить пропуск
          </button>}
          {browsing&&<button className="ks-short" disabled={locked} aria-pressed={shortOnly} onClick={()=>{setShortOnly(!shortOnly);browse(queue);}}><CueIcon path="M21 13a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM10 1h4m-2 7v5l3 2m3-9 2-2"/>До 1 минуты</button>}
        </div>
      </header>
      <div className="ks-queues" role="group" aria-label="Ролики">
        {queueKeys.map(key=><button key={key} ref={queue===key?selectedQueue:null} onKeyDown={e=>stepQueue(e,key)}
          disabled={locked} aria-pressed={queue===key} onClick={()=>{if(queue!==key)browse(key);}}>
          {queues[key]} <span>{lists[key].length}</span>
        </button>)}
      </div>
    </div>
    {current?<article className="ks-detail" ref={article}>
      <div className="ks-player" data-swipe={!!next&&!locked}>
        {open&&!transfer?<InlinePreview key={cached?.url??(current.preview?current.id:'loading-'+current.id)} item={cached?{...current,preview:cached.url}:current} loading={loading&&online} onPreview={()=>void edit(current,false)} disabled={locked||!online}/>:<div className="ks-source">{transferStatus}</div>}
        {open&&online&&!locked&&next?.preview&&<video hidden muted playsInline preload="metadata" src={next.preview} aria-hidden="true"/>}
      </div>
      <div className="ks-review">
        {next&&<div className="ks-pager" role="group" aria-label="Листать ролики">
          <button disabled={locked} aria-label="Предыдущий ролик" onClick={()=>page(-1)}><CueIcon path="m5 15 7-7 7 7"/></button>
          <span aria-live="polite">{position+1} из {picks.length}</span>
          <button disabled={locked} aria-label="Следующий ролик" onClick={()=>page(1)}><CueIcon path="m5 9 7 7 7-7"/></button>
          <span className="ks-wheel-hint">Колесо или ↑ ↓</span><span className="ks-touch-hint">Свайп по видео</span>
        </div>}
        <div className="ks-description" key={current.id}>
          {current.review?<>
            <p className="ks-checked">Подсветка в кадре · {clock(current.review.at,true)} из {clock(current.duration!)}</p>
            <h3>{current.tags?.at(-1)??'Подсветка за укрытием'}</h3>
            <p>{current.review.note}</p>
          </>:<>
            {current.detectedAt!==undefined&&<p className="ks-warning">Автопоиск · {clock(current.detectedAt,true)}</p>}
            <h3 dir="auto">{current.author||'Kuaishou'}</h3>
            <p className="ks-caption" dir="auto" title={current.title}>{current.title}</p>
          </>}
          <div className="ks-credit">
            {current.review&&current.author&&<bdi>{current.author}</bdi>}
            {!current.review&&current.duration&&<span>{clock(current.duration)}</span>}
            <a href={current.url} target="_blank" rel="noopener noreferrer">Открыть оригинал ↗</a>
          </div>
        </div>
        {!transfer&&<div className="ks-vote">
          <button className="ks-primary" disabled={locked||(!online&&!cached)} onClick={()=>void edit(current)}><CueIcon path="M4 4h16v16H4zM4 9h16M9 4 7 9m8-5-2 5m-3 4 4 2-4 2z"/>В монтаж</button>
          {queue!=='later'&&<button className="ks-bookmark" disabled={locked} onClick={()=>decide('later')}>
            <CueIcon path="M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z"/>Отложить
          </button>}
          {browsing?<button disabled={locked} onClick={()=>decide('skipped')}>Пропустить</button>:
            <button disabled={locked} onClick={()=>decide('fresh')}>Вернуть в ленту</button>}
        </div>}
      </div>
    </article>:<div className="ks-empty">
      {transferStatus}
      <h3 role="status">{queue==='later'?'Нет отложенных роликов':queue==='skipped'?'Нет пропущенных роликов':
        !online?'Нет подключения к сети':firstBatch||!index&&!indexError?'Ищу ролики…':shortOnly?'Нет роликов до минуты':unavailable?'Не удалось загрузить ленту':delayed?'Проверка кадров задерживается':'Новых боёв с ESP пока нет'}</h3>
      {browsing&&index&&online&&!shortOnly&&!delayed&&<p>Поиск работает и с закрытой вкладкой. Новые совпадения появятся здесь автоматически.</p>}
      {queue==='later'&&<p>Нажми «Отложить» под роликом, чтобы вернуться к нему позже.</p>}
      {queue==='skipped'&&<p>Здесь появятся ролики, для которых ты выберешь «Пропустить».</p>}
      {!browsing&&!!lists.fresh.length&&<button disabled={locked} onClick={()=>browse('fresh')}>Смотреть найденные · {lists.fresh.length}</button>}
      {browsing&&!loading&&(shortOnly?<button disabled={locked} onClick={()=>setShortOnly(false)}>Показать все длительности</button>:
        !!lists.skipped.length&&<button disabled={locked} onClick={()=>browse('skipped')}>Смотреть пропущенные</button>)}
    </div>}
    <div className="ks-notice" role="status">{notice}</div>
    {storageWarning&&<p className="ks-warning" role="alert">Браузер не сохранил выбор. Ссылки доступны только в этой вкладке.</p>}
    <div className="ks-search" data-state={!online?'offline':loading||manual?'loading':unavailable||delayed?'limited':'done'}>
      <div role="status">
        {manual?(loading?'Запрашиваю новые ролики…':progress):<>
        {!online?'Нет сети. Продолжу после подключения.':unavailable?'Обновление задерживается. Повторю через 30 секунд.':
          firstBatch?'Загружаю ленту…':scanning?'Проверяю кадры Metro Royale…':delayed?'Не удалось обновить проверку кадров. Повторю автоматически.':index?
            `В «Бои с ESP»: ${lists.fresh.length} · Автопоиск проверил: ${index.checked} · ${new Date(index.updated*1000).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}`:'Загружаю результаты автопоиска…'}
        {progress&&<p>{progress}</p>}
        </>}
        {online&&index&&!!(index.pending+index.failed)&&<p>В очереди на проверку: {index.pending+index.failed} · Проверка по расписанию раз в час</p>}
        {catalogError&&online&&<p className="ks-warning">Не удалось обновить проверенную подборку.</p>}
      </div>
      {added.length>0&&<button disabled={locked} onClick={()=>browse(queue,added[0].id)}>К новым роликам · {added.length}</button>}
      {online&&(manual?<button onClick={()=>{setManual(false);setProgress('Поиск остановлен.');}}>Остановить поиск</button>:
        <button disabled={locked||loading} onClick={search}><CueIcon path="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/>{saveData?'Обновить':'Искать ещё'}</button>)}
    </div>
    {failure&&<p role="alert" className="ks-warning">{failure}</p>}
    {approved.length>0&&<details className="ks-selects"><summary>Одобренные ссылки ({approved.length})</summary><ul>{[...approved].reverse().map(item=><li key={item.id}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" dir="auto">{item.title}</a><div>
        <button disabled={locked||!online} onClick={()=>void edit(catalog.find(c=>c.id===item.id)??index?.matches.get(item.id)??item)}>В монтаж</button>
        <button disabled={locked} onClick={()=>setNotice(onQueue(item.url))}>В поле импорта</button>
        <button disabled={locked} onClick={()=>{persist({...feedback,approved:feedback.approved.filter(x=>x.id!==item.id),rejected:[...feedback.rejected,item.id]});setNotice('Ссылка убрана из одобренных.');}}>Убрать</button>
      </div>
    </li>)}</ul></details>}
  </section>;
}
