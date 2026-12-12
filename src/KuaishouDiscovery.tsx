import {useEffect,useRef,useState} from 'react';
import {loadCatalog,loadFeedback,saveFeedback,screeningPicks,searchFeeds,topPicks,undoSkip,VARIANT_COUNT,type ArchiveSample,type Candidate,type Feedback,type FeedReport} from './discovery';
import {listVideos} from './video-archive';
import {clock} from './project';
import './kuaishou-discovery.css';

type Props={
  active:boolean;disabled:boolean;onQueue:(url:string)=>string;onStop:()=>void;
  visible:boolean;
  onLoad:(item:Candidate,report:(message:string,canStop:boolean)=>void,edit:boolean,local?:File)=>Promise<File>;
};

function InlinePreview({item,loading,onPreview,disabled}:{item:Candidate;loading:boolean;onPreview:()=>void;disabled:boolean}){
  const [failed,setFailed]=useState(false);
  if(!item.preview||failed)return <div className="ks-source">
    {item.review&&item.duration&&<>
      <span>Подсветка с</span>
      <strong>{clock(item.review.at,true)}</strong>
      <div className="ks-ruler" aria-hidden="true"><i style={{left:`${100*item.review.at/item.duration}%`}}/></div>
    </>}
    <button disabled={disabled} onClick={onPreview}>▶ Загрузить для просмотра</button>
    <small>{loading&&!failed?'Ищу превью… ':''}Загрузится весь ролик без одобрения.</small>
  </div>;
  return <video className="ks-inline-video" src={item.review?`${item.preview}#t=${item.review.at}`:item.preview} controls playsInline preload="metadata" aria-label={`Предпросмотр: ${item.title}`} onError={()=>setFailed(true)}/>;
}

export default function KuaishouDiscovery({active,visible,disabled,onQueue,onLoad,onStop}:Props){
  const [feedback,setFeedback]=useState(loadFeedback),[storageWarning,setStorageWarning]=useState(false);
  const [catalog,setCatalog]=useState<Candidate[]>([]),[live,setLive]=useState<Candidate[]>([]);
  const [archive,setArchive]=useState<ArchiveSample[]>([]),[notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false),[catalogError,setCatalogError]=useState(false);
  const [shortOnly,setShortOnly]=useState(false),[transfer,setTransfer]=useState<{message:string;canStop:boolean}|null>(null);
  const [failure,setFailure]=useState('');
  const [report,setReport]=useState<FeedReport|null>(null),[round,setRound]=useState(0);
  const [screen,setScreen]=useState<Candidate|null>(null);
  const [skipped,setSkipped]=useState<{item:Candidate;shortOnly:boolean}|null>(null);
  const [pin,setPin]=useState<string|null>(null);
  const [online,setOnline]=useState(()=>globalThis.navigator?.onLine!==false);
  const editing=useRef(false);
  const [local,setLocal]=useState<{id:string;file:File;url:string}|null>(null);
  // Keep the playable source across partial refreshes, without mixing old hits
  // into the live search counts or its unverified queue.
  const [playing,setPlaying]=useState<Candidate|null>(null);
  const picks=topPicks(catalog,live,feedback,archive,shortOnly);
  const matches=screeningPicks(catalog,live,feedback,archive,shortOnly);
  // A refresh can reorder feeds. Never replace a clip mid-review, and never
  // promote a saved screening preview into the timestamped catalog.
  const current=screen?(matches.find(c=>c.id===screen.id)??screen):(picks.find(c=>c.id===pin)??picks[0]);
  const locked=disabled||!!transfer;
  const exhausted=!current&&!loading;
  const unavailable=report&&report.failed===report.done;
  useEffect(()=>{
    if(current?.review)setPin(current.id);
    if(current?.id!==playing?.id||(current?.preview&&playing?.preview!==current.preview))setPlaying(current??null);
  },[current,playing]);
  const cached=local&&local.id===current?.id?local:null;
  const preview=cached&&current?{...current,preview:cached.url}:!current?.preview&&playing?.id===current?.id&&playing?.preview?playing:current;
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

  function next(){
    if(!current||locked||editing.current)return;
    const value={...feedback,rejected:[...feedback.rejected,current.id]};
    persist(value);setNotice('');setFailure('');
    setSkipped({item:current,shortOnly});
    if(!current.review)setScreen(matches.find(c=>c.id!==current.id)??null);
  }
  function undo(){
    if(!skipped||locked||editing.current)return;
    const {item}=skipped;
    persist(undoSkip(feedback,item.id));setShortOnly(skipped.shortOnly);
    setScreen(item.review?null:item);setPin(item.id);
    setSkipped(null);setFailure('');setNotice('');
  }
  async function edit(item:Candidate,approve=true){
    if(locked||editing.current)return;
    editing.current=true;setFailure('');setNotice('');
    setTransfer({message:'Загружаю ролик…',canStop:true});
    try{
      const file=await onLoad(item,(message,canStop)=>setTransfer({message,canStop}),approve,approve&&cached?.id===item.id?cached.file:undefined);
      if(!approve){setLocal({id:item.id,file,url:URL.createObjectURL(file)});return;}
      if(screen?.id===item.id)setScreen(null);
      if(!feedback.approved.some(c=>c.id===item.id))persist({...feedback,approved:[...feedback.approved,item]});
    }catch(error){setFailure(error instanceof Error?error.message:String(error));}
    finally{editing.current=false;setTransfer(null);}
  }
  const transferStatus=transfer&&<div className="ks-transfer">
    <span role="status">{transfer.message}</span>
    {transfer.canStop&&<button onClick={onStop}>Остановить</button>}
  </div>;
  return <section className="ks-discovery" aria-labelledby="ks-discovery-title">
    <header className="ks-discovery-intro">
      <h2 id="ks-discovery-title">Подсветка в кадре</h2>
      <div className="ks-tools">
        {skipped&&<button className="ks-undo" disabled={locked} onClick={undo}>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M7 3 2 8l5 5M2 8h10a5 5 0 0 1 0 10H9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>
          Отменить пропуск
        </button>}
        <button disabled={locked} aria-pressed={shortOnly} onClick={()=>{setShortOnly(!shortOnly);setScreen(null);setFailure('');}}>До 1 минуты</button>
      </div>
    </header>
    {current?<article className="ks-detail">
      {active&&visible&&!transfer&&preview?<InlinePreview key={preview.preview??preview.id} item={preview} loading={loading&&online} onPreview={()=>void edit(current,false)} disabled={locked||!online}/>:<div className="ks-source">
        {transferStatus}
      </div>}
      <div>
        <div aria-live="polite" aria-atomic="true">
          {current.review?<>
            <p className="ks-checked">Проверено · С {clock(current.review.at,true)} из {clock(current.duration!)}</p>
            <h3>{current.tags?.at(-1)??'Подсветка за укрытием'}</h3>
            <p>{current.review.note}</p>
          </>:<>
            <p className="ks-warning">Подсветка не проверена · {clock(current.duration!)}</p>
            <h3>Совпадение по описанию</h3>
            <p dir="auto">{current.title}</p>
          </>}
        </div>
        <div className="ks-credit">
          {current.author&&<bdi>{current.author}</bdi>}
          <a href={current.url} target="_blank" rel="noopener noreferrer">{current.preview?'Открыть оригинал ↗':'Смотреть в Kuaishou ↗'}</a>
        </div>
        {!transfer&&<div className="ks-vote">
          <button className="ks-primary" disabled={locked||(!online&&!cached)} onClick={()=>void edit(current)}>Одобрить и в монтаж</button>
          <button disabled={locked} onClick={next} title="Отклонить и показать следующий ролик">Следующий</button>
          {!current.review&&<button disabled={locked} onClick={()=>{setScreen(null);setFailure('');}}>Закрыть просмотр</button>}
        </div>}
      </div>
    </article>:<div className="ks-empty">
      {transferStatus}
      <h3 role="status">{loading&&!report?'Обновляю подборку…':catalogError&&!catalog.length?'Подборка недоступна':shortOnly?'Проверенных роликов до минуты больше нет':'Новых проверенных роликов нет'}</h3>
      {shortOnly&&<p>Отключи фильтр «До 1 минуты», чтобы увидеть длинные ролики.</p>}
      {matches.length>0&&<div className="ks-screening">
        <p>Совпадения по описанию. Подсветка в кадре не проверена.</p>
        <button disabled={locked} onClick={()=>setScreen(matches[0])}>Посмотреть совпадения ({matches.length})</button>
      </div>}
    </div>}
    <div className="ks-search">
      <div role="status">
        {!online?'Нет сети. Продолжу поиск после подключения.':loading?`Ищу в Kuaishou… Направлений: ${report?.done??0} из ${VARIANT_COUNT}.`:
          report?.limited?'Kuaishou ограничил частоту запросов.':unavailable?'Поиск в Kuaishou недоступен.':report?`Поиск завершён. Доступно направлений: ${report.done-report.failed} из ${report.total}.`:null}
        {online&&loading&&<progress aria-label="Поиск в Kuaishou" value={report?.done} max={VARIANT_COUNT}/>}
        {online&&report&&!unavailable&&<span> Уникальных роликов: {live.length}. Совпадений по описанию: {matches.length}.</span>}
        {catalogError&&online&&!!catalog.length&&<p className="ks-warning">Не удалось обновить проверенную подборку.</p>}
        {online&&exhausted&&report&&!locked&&<p>Повторю поиск через {retryMinutes===1?'минуту':'10 минут'}, если останешься в этом разделе.</p>}
      </div>
      {online&&!loading&&<button disabled={locked} onClick={refresh}>Искать ещё</button>}
    </div>
    {failure&&<p role="alert" className="ks-warning">{failure}</p>}
    {feedback.approved.length>0&&<details className="ks-selects"><summary>Одобренные ссылки ({feedback.approved.length})</summary><ul>{[...feedback.approved].reverse().map(item=><li key={item.id}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" dir="auto">{item.title}</a><div>
        <button disabled={locked||!online} onClick={()=>void edit(catalog.find(c=>c.id===item.id)??item)}>В монтаж</button>
        <button disabled={locked} onClick={()=>setNotice(onQueue(item.url))}>В поле импорта</button>
        <button disabled={locked} onClick={()=>{persist({...feedback,approved:feedback.approved.filter(x=>x.id!==item.id),rejected:[...feedback.rejected,item.id]});setNotice('Ссылка убрана из одобренных.');}}>Убрать</button>
      </div>
    </li>)}</ul></details>}
    <div role="status">{notice}</div>{storageWarning&&<p role="alert">Браузер не сохранил выбор. Ссылки доступны только в этой вкладке.</p>}
  </section>;
}
