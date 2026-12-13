import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {loadCatalog,loadFeedback,moveReview,reviewQueues,saveFeedback,screeningPicks,searchFeeds,undoSkip,VARIANT_COUNT,type ArchiveSample,type Candidate,type Feedback,type FeedReport,type ReviewQueue} from './discovery';
import {listVideos} from './video-archive';
import {clock} from './project';
import './kuaishou-discovery.css';

const queues:Record<ReviewQueue,string>={fresh:'Новые',later:'На потом',skipped:'Пропущенные'};
const queueKeys=Object.keys(queues) as ReviewQueue[];

function CueIcon({path}:{path:string}){
  return <svg className="ks-cue" aria-hidden="true" viewBox="0 0 24 24" style={{display:'var(--ks-cues, none)'}}>
    <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

function horizontalStep(event:KeyboardEvent){
  if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return 0;
  const step=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
  if(step)event.preventDefault();
  return step;
}

type Props={
  active:boolean;disabled:boolean;onQueue:(url:string)=>string;onStop:()=>void;
  visible:boolean;
  onLoad:(item:Candidate,report:(message:string,canStop:boolean,progress?:number)=>void,edit:boolean,local?:File)=>Promise<File>;
};

function InlinePreview({item,loading,onPreview,disabled}:{item:Candidate;loading:boolean;onPreview:()=>void;disabled:boolean}){
  const [failed,setFailed]=useState(false);
  const cue=item.review?clock(item.review.at,true):'';
  if(!item.preview||failed)return <div className="ks-source">
    {item.review&&item.duration&&<>
      <span>Подсветка с</span>
      <strong>{cue.slice(0,-2)}<span>{cue.slice(-2)}</span></strong>
      <div className="ks-ruler" aria-hidden="true" data-duration={clock(item.duration)}>
        <i style={{left:`${100*item.review.at/item.duration}%`}}/>
      </div>
    </>}
    <button disabled={disabled} onClick={onPreview}><span className="ks-play">▶</span> Загрузить для просмотра</button>
    <small>{loading&&!failed?'Ищу превью… ':''}Загрузится весь ролик без одобрения.</small>
  </div>;
  return <video className="ks-inline-video" src={item.review?`${item.preview}#t=${item.review.at}`:item.preview} controls playsInline preload="metadata" aria-label={`Предпросмотр: ${item.title}`} onError={()=>setFailed(true)}/>;
}

export default function KuaishouDiscovery({active,visible,disabled,onQueue,onLoad,onStop}:Props){
  const [feedback,setFeedback]=useState(loadFeedback),[storageWarning,setStorageWarning]=useState(false);
  const [catalog,setCatalog]=useState<Candidate[]>([]),[live,setLive]=useState<Candidate[]>([]);
  const [archive,setArchive]=useState<ArchiveSample[]>([]),[notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false),[catalogError,setCatalogError]=useState(false);
  const [shortOnly,setShortOnly]=useState(false),[transfer,setTransfer]=useState<{message:string;canStop:boolean;progress?:number}|null>(null);
  const [failure,setFailure]=useState('');
  const [report,setReport]=useState<FeedReport|null>(null),[round,setRound]=useState(0);
  const [screen,setScreen]=useState<Candidate|null>(null);
  const [skipped,setSkipped]=useState<{item:Candidate;shortOnly:boolean}|null>(null);
  const [pin,setPin]=useState<string|null>(null);
  const [queue,setQueue]=useState<ReviewQueue>('fresh');
  const selectedQueue=useRef<HTMLButtonElement>(null);
  const [online,setOnline]=useState(()=>globalThis.navigator?.onLine!==false);
  const editing=useRef(false);
  const [local,setLocal]=useState<{id:string;file:File;url:string}|null>(null);
  // Keep the playable source across partial refreshes, without mixing old hits
  // into the live search counts or its unverified queue.
  const [playing,setPlaying]=useState<Candidate|null>(null);
  const lists=reviewQueues(catalog,live,feedback,archive,shortOnly),picks=lists[queue];
  const position=Math.max(0,picks.findIndex(c=>c.id===pin));
  const matches=screeningPicks(catalog,live,feedback,archive,shortOnly);
  // A refresh can reorder feeds. Never replace a clip mid-review, and never
  // promote a saved screening preview into the timestamped catalog.
  const current=screen?(matches.find(c=>c.id===screen.id)??screen):picks[position];
  const locked=disabled||!!transfer;
  const exhausted=queue==='fresh'&&!current&&!loading;
  const unavailable=report&&report.failed===report.done;
  useEffect(()=>{
    if(current?.review)setPin(current.id);
    if(current?.id!==playing?.id||(current?.preview&&playing?.preview!==current.preview))setPlaying(current??null);
  },[current,playing]);
  const cached=local&&local.id===current?.id?local:null;
  const preview=current&&{...current,preview:cached?.url??current.preview??(playing?.id===current.id?playing.preview:undefined)};
  // A local preview is temporary. Never persist its URL or retain skipped footage.
  useEffect(()=>()=>{if(local)URL.revokeObjectURL(local.url);},[local]);
  useEffect(()=>{if(!active||!visible||local?.id!==current?.id)setLocal(null);},[active,visible,current?.id,local]);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine!==false);
    window.addEventListener('online',update);window.addEventListener('offline',update);
    return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  const retryMinutes=report?.limited||unavailable?1:10;
  const refresh=()=>setRound(n=>n+1);

  function persist(value:Feedback){
    setFeedback(value);
    try{saveFeedback(value);setStorageWarning(false);}catch{setStorageWarning(true);}
  }
  // Search ahead while the reviewed cards are being watched. A failed catalog
  // refresh must not prevent the independent public feeds from being queried.
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController(),{signal}=controller;
    const catalogRequest=new AbortController();
    const timer=setTimeout(()=>catalogRequest.abort(),8000);
    setLoading(true);setCatalogError(false);setReport(null);
    async function search(){
      let items:Candidate[]=[];
      try{items=await loadCatalog(catalogRequest.signal);if(!signal.aborted)setCatalog(items);}
      catch{if(!signal.aborted)setCatalogError(true);}
      finally{clearTimeout(timer);}
      if(signal.aborted)return;
      if(online)await searchFeeds(signal,(rows,state)=>{
        if(signal.aborted)return;
        if(state.done>state.failed)setLive(rows);
        setReport(state);
      },items,true);
      if(!signal.aborted)setLoading(false);
    }
    void search();
    return ()=>{clearTimeout(timer);controller.abort();catalogRequest.abort();};
  },[active,round,online]);
  useEffect(()=>{
    if(!active||!online||!exhausted||locked||!report)return;
    const timer=setTimeout(refresh,retryMinutes*60000);
    return ()=>clearTimeout(timer);
  },[active,online,exhausted,locked,report,retryMinutes]);
  useEffect(()=>{
    if(!active)return;
    let cancelled=false;
    void listVideos().then(rows=>{if(!cancelled)setArchive(rows);}).catch(()=>{});
    return ()=>{cancelled=true;};
  },[active]);

  function browse(to:ReviewQueue,id:string|null=null){
    setQueue(to);setScreen(null);setPin(id);setFailure('');setNotice('');
  }
  function stepQueue(event:KeyboardEvent,key:ReviewQueue){
    const step=horizontalStep(event);
    if(!step||locked)return;
    browse(queueKeys[(queueKeys.indexOf(key)+step+queueKeys.length)%queueKeys.length]);
    requestAnimationFrame(()=>selectedQueue.current?.focus());
  }
  function page(step:number){
    if(!step||locked||!picks.length)return;
    browse(queue,picks[(position+step+picks.length)%picks.length].id);
  }
  function decide(to:ReviewQueue){
    if(!current||locked||editing.current)return;
    persist(moveReview(feedback,current,to));
    if(to==='skipped')setSkipped({item:current,shortOnly});
    else if(skipped?.item.id===current.id)setSkipped(null);
    if(to==='fresh'){
      if((current.duration??0)>60)setShortOnly(false);
      browse('fresh',current.id);
    }else{
      browse(queue,picks[position+1]?.id??picks[position-1]?.id);
      if(!current.review)setScreen(matches.find(c=>c.id!==current.id)??null);
    }
    if(to==='later')setNotice('Ролик добавлен в «На потом».');
    if(to==='fresh'||(current.review&&picks.length===1)||(!current.review&&matches.length<=1)){
      requestAnimationFrame(()=>selectedQueue.current?.focus());
    }
  }
  function undo(){
    if(!skipped||locked||editing.current)return;
    const {item}=skipped;
    persist(undoSkip(feedback,item.id));setShortOnly(skipped.shortOnly);
    browse('fresh',item.id);setScreen(item.review?null:item);
    setSkipped(null);requestAnimationFrame(()=>selectedQueue.current?.focus());
  }
  async function edit(item:Candidate,approve=true){
    if(locked||editing.current)return;
    editing.current=true;setFailure('');setNotice('');
    setTransfer({message:'Загружаю ролик…',canStop:true});
    try{
      const file=await onLoad(item,(message,canStop,progress)=>setTransfer({message,canStop,progress}),approve,approve&&cached?.id===item.id?cached.file:undefined);
      if(!approve){setLocal({id:item.id,file,url:URL.createObjectURL(file)});return;}
      if(screen?.id===item.id)setScreen(null);
      if(skipped?.item.id===item.id)setSkipped(null);
      if(!feedback.approved.some(c=>c.id===item.id))persist(moveReview(feedback,item,'approved'));
    }catch(error){setFailure(error instanceof Error?error.message:String(error));}
    finally{editing.current=false;setTransfer(null);}
  }
  const transferStatus=transfer&&<div className="ks-transfer">
    <span role="status">{transfer.message}</span>
    <progress aria-label="Загрузка ролика" value={transfer.progress} max={1} style={{display:'var(--ks-cues, none)'}}/>
    {transfer.canStop&&<button onClick={onStop}>Остановить</button>}
  </div>;
  return <section className="ks-discovery" aria-labelledby="ks-discovery-title">
    <div className="ks-navigation" style={{display:'var(--ks-navigation, contents)'}}>
    <header className="ks-discovery-intro">
      <h2 id="ks-discovery-title">Подсветка в кадре</h2>
      <div className="ks-tools">
        {skipped&&<button className="ks-undo" disabled={locked} onClick={undo}>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M7 3 2 8l5 5M2 8h10a5 5 0 0 1 0 10H9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>
          Отменить пропуск
        </button>}
        {queue==='fresh'&&<button className="ks-short" disabled={locked} aria-pressed={shortOnly} onClick={()=>{setShortOnly(!shortOnly);setScreen(null);setFailure('');setNotice('');}}><CueIcon path="M21 13a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM10 1h4m-2 7v5l3 2m3-9 2-2"/>До 1 минуты</button>}
      </div>
    </header>
    <div className="ks-queues" role="group" aria-label="Проверенные ролики">
      {queueKeys.map(key=><button key={key} ref={queue===key?selectedQueue:null} onKeyDown={e=>stepQueue(e,key)}
        disabled={locked} aria-pressed={queue===key} onClick={()=>{if(queue!==key||screen)browse(key);}}>
        {queues[key]} <span>{lists[key].length}</span>
      </button>)}
    </div>
    </div>
    {current?<article className="ks-detail">
      {active&&visible&&!transfer&&preview?<InlinePreview key={preview.preview??preview.id} item={preview} loading={loading&&online} onPreview={()=>void edit(current,false)} disabled={locked||!online}/>:<div className="ks-source">
        {transferStatus}
      </div>}
      <div className="ks-review">
        {queue!=='fresh'&&picks.length>1&&<div className="ks-pager" role="group" aria-label="Листать ролики" onKeyDown={e=>page(horizontalStep(e))}>
          <button disabled={locked} aria-label="Предыдущий ролик" onClick={()=>page(-1)}>‹</button>
          <span aria-live="polite">{position+1} из {picks.length}</span>
          <button disabled={locked} aria-label="Следующий ролик" onClick={()=>page(1)}>›</button>
        </div>}
        <div aria-live="polite" aria-atomic="true">
          <div className="ks-description" key={current.id}>{current.review?<>
            <p className="ks-checked">Проверено · С {clock(current.review.at,true)} из {clock(current.duration!)}</p>
            <h3>{current.tags?.at(-1)??'Подсветка за укрытием'}</h3>
            <p>{current.review.note}</p>
          </>:<>
            <p className="ks-warning">Подсветка не проверена · {clock(current.duration!)}</p>
            <h3>Совпадение по описанию</h3>
            <p dir="auto">{current.title}</p>
          </>}</div>
        </div>
        <div className="ks-credit">
          {current.author&&<bdi>{current.author}</bdi>}
          <a href={current.url} target="_blank" rel="noopener noreferrer">{current.preview?'Открыть оригинал ↗':'Смотреть в Kuaishou ↗'}</a>
        </div>
        {!transfer&&<div className="ks-vote">
          <button className="ks-primary" disabled={locked||(!online&&!cached)} onClick={()=>void edit(current)}><CueIcon path="m4 12 5 5L20 6"/>Одобрить и в монтаж</button>
          {current.review&&queue!=='later'&&<button className="ks-bookmark" disabled={locked} onClick={()=>decide('later')}>
            <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h10a1 1 0 0 1 1 1v14l-6-4-6 4v-14a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
            Отложить
          </button>}
          {queue==='fresh'?<button disabled={locked} onClick={()=>decide('skipped')} title="Отклонить и показать следующий ролик">Следующий<CueIcon path="m9 5 7 7-7 7"/></button>:
            <button disabled={locked} onClick={()=>decide('fresh')}>Вернуть в новые</button>}
          {!current.review&&<button disabled={locked} onClick={()=>{setScreen(null);setFailure('');}}>Закрыть просмотр</button>}
        </div>}
      </div>
    </article>:<div className="ks-empty">
      {transferStatus}
      <h3 role="status">{loading&&!catalog.length&&!report?'Обновляю подборку…':catalogError&&!catalog.length?'Подборка недоступна':
        queue==='later'?'Нет отложенных роликов':queue==='skipped'?'Нет пропущенных проверенных роликов':
        shortOnly?'Проверенных роликов до минуты больше нет':'Новых проверенных роликов нет'}</h3>
      {queue==='later'&&<p>Нажми «Отложить» под проверенным роликом. В этом браузере сохранится только его идентификатор.</p>}
      {queue==='skipped'&&<p>Сюда попадают проверенные ролики, когда ты нажимаешь «Следующий».</p>}
      {queue==='fresh'&&shortOnly&&<p>Отключи фильтр «До 1 минуты», чтобы увидеть длинные ролики.</p>}
      {queue==='fresh'&&matches.length>0&&<div className="ks-screening">
        <p>Совпадения по описанию. Подсветка в кадре не проверена.</p>
        <button disabled={locked} onClick={()=>{setNotice('');setScreen(matches[0]);}}>Посмотреть совпадения ({matches.length})</button>
      </div>}
    </div>}
    <div className="ks-notice" role="status">{notice}</div>
    {storageWarning&&<p className="ks-warning" role="alert">Браузер не сохранил выбор. Ссылки доступны только в этой вкладке.</p>}
    <div className="ks-search" data-state={!online?'offline':loading?'loading':unavailable||report?.limited?'limited':'done'}>
      <div role="status">
        {!online?'Нет сети. Продолжу поиск после подключения.':loading?`Ищу в Kuaishou… Направлений: ${report?.done??0} из ${VARIANT_COUNT}.`:
          report?.limited?'Kuaishou ограничил частоту запросов.':unavailable?'Поиск в Kuaishou недоступен.':report?`Поиск завершён. Доступно направлений: ${report.done-report.failed} из ${report.total}.`:null}
        {online&&loading&&<progress aria-label="Поиск в Kuaishou" value={report?.done} max={VARIANT_COUNT}/>}
        {online&&report&&!unavailable&&<span> Уникальных роликов: {live.length}. Совпадений по описанию: {matches.length}.</span>}
        {catalogError&&online&&!!catalog.length&&<p className="ks-warning">Не удалось обновить проверенную подборку.</p>}
        {online&&exhausted&&report&&!locked&&<p>Повторю поиск через {retryMinutes===1?'минуту':'10 минут'}, если останешься в этом разделе.</p>}
      </div>
      {online&&!loading&&<button disabled={locked} onClick={refresh}><CueIcon path="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/>Искать ещё</button>}
    </div>
    {failure&&<p role="alert" className="ks-warning">{failure}</p>}
    {feedback.approved.length>0&&<details className="ks-selects"><summary>Одобренные ссылки ({feedback.approved.length})</summary><ul>{[...feedback.approved].reverse().map(item=><li key={item.id}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" dir="auto">{item.title}</a><div>
        <button disabled={locked||!online} onClick={()=>void edit(catalog.find(c=>c.id===item.id)??item)}>В монтаж</button>
        <button disabled={locked} onClick={()=>setNotice(onQueue(item.url))}>В поле импорта</button>
        <button disabled={locked} onClick={()=>{persist({...feedback,approved:feedback.approved.filter(x=>x.id!==item.id),rejected:[...feedback.rejected,item.id]});setNotice('Ссылка убрана из одобренных.');}}>Убрать</button>
      </div>
    </li>)}</ul></details>}
  </section>;
}
