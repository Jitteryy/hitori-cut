import {useEffect,useRef,useState} from 'react';
import {loadCatalog,loadFeedback,saveFeedback,screeningPicks,searchFeeds,topPicks,VARIANT_COUNT,type ArchiveSample,type Candidate,type Feedback,type FeedReport} from './discovery';
import {listVideos} from './video-archive';
import {clock} from './project';
import './kuaishou-discovery.css';

type Props={
  active:boolean;disabled:boolean;onQueue:(url:string)=>string;onStop:()=>void;
  onEdit:(item:Candidate,report:(message:string,canStop:boolean)=>void)=>Promise<void>;
};

function InlinePreview({item,loading}:{item:Candidate;loading:boolean}){
  const [failed,setFailed]=useState(false);
  if(!item.preview||failed)return <div className="ks-source">
    {item.review&&<strong>{clock(item.review.at,true)}</strong>}
    <a href={item.url} target="_blank" rel="noopener noreferrer">{loading&&!failed?'Загружаю превью…':'Смотреть в Kuaishou ↗'}</a>
  </div>;
  return <video className="ks-inline-video" src={item.review?`${item.preview}#t=${item.review.at}`:item.preview} controls playsInline preload="metadata" aria-label={`Предпросмотр: ${item.title}`} onError={()=>setFailed(true)}/>;
}

export default function KuaishouDiscovery({active,disabled,onQueue,onEdit,onStop}:Props){
  const [feedback,setFeedback]=useState(loadFeedback),[storageWarning,setStorageWarning]=useState(false);
  const [catalog,setCatalog]=useState<Candidate[]>([]),[live,setLive]=useState<Candidate[]>([]);
  const [archive,setArchive]=useState<ArchiveSample[]>([]),[notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false),[catalogError,setCatalogError]=useState(false);
  const [shortOnly,setShortOnly]=useState(false),[transfer,setTransfer]=useState<{message:string;canStop:boolean}|null>(null);
  const [failure,setFailure]=useState('');
  const [report,setReport]=useState<FeedReport|null>(null),[round,setRound]=useState(0);
  const [screenId,setScreenId]=useState<string|null>(null);
  const editing=useRef(false);
  const picks=topPicks(catalog,live,feedback,archive,shortOnly);
  const matches=screeningPicks(catalog,live,feedback,archive,shortOnly);
  // Pin the selected preview while later feeds arrive and change the ranking.
  const current=picks[0]??matches.find(c=>c.id===screenId),locked=disabled||!!transfer;
  const retryMinutes=report&&(report.limited||report.failed===report.done)?1:10;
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
    setLoading(true);setCatalogError(false);setReport(null);setScreenId(null);setLive([]);
    async function search(){
      let items:Candidate[]=[];
      try{items=await loadCatalog(catalogRequest.signal);if(!signal.aborted)setCatalog(items);}
      catch{if(!signal.aborted)setCatalogError(true);}
      finally{clearTimeout(timer);}
      if(signal.aborted)return;
      await searchFeeds(signal,(rows,state)=>{setLive(rows);setReport(state);},items,true);
      if(!signal.aborted)setLoading(false);
    }
    void search();
    return ()=>{clearTimeout(timer);controller.abort();catalogRequest.abort();};
  },[active,round]);
  useEffect(()=>{
    if(!active||loading||locked||current||!report)return;
    const timer=setTimeout(refresh,retryMinutes*60000);
    return ()=>clearTimeout(timer);
  },[active,loading,locked,current,report,retryMinutes]);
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
    if(!current.review)setScreenId(matches.find(c=>c.id!==current.id)?.id??null);
  }
  async function edit(item:Candidate){
    if(locked||editing.current)return;
    editing.current=true;setFailure('');setNotice('');
    setTransfer({message:'Загружаю ролик…',canStop:true});
    try{
      await onEdit(item,(message,canStop)=>setTransfer({message,canStop}));
      if(!feedback.approved.some(c=>c.id===item.id))persist({...feedback,approved:[...feedback.approved,item]});
    }catch(error){setFailure(error instanceof Error?error.message:String(error));}
    finally{editing.current=false;setTransfer(null);}
  }
  return <section className="ks-discovery" aria-labelledby="ks-discovery-title">
    <header className="ks-discovery-intro">
      <h2 id="ks-discovery-title">Подсветка в кадре</h2>
      <button disabled={locked} aria-pressed={shortOnly} onClick={()=>{setShortOnly(!shortOnly);setScreenId(null);setFailure('');}}>До 1 минуты</button>
    </header>
    {current?<article className="ks-detail" key={current.id}>
      {active&&!transfer&&<InlinePreview key={current.preview??current.id} item={current} loading={loading}/>}
      <div>
        <div aria-live="polite">
          {current.review?<>
            <h3>{current.tags?.at(-1)??'Подсветка за укрытием'}</h3>
            <p className="ks-checked">С {clock(current.review.at,true)} из {clock(current.duration!)} · <bdi>{current.author}</bdi></p>
            <p>{current.review.note}</p>
          </>:<>
            <h3>Совпадение по описанию</h3>
            <p className="ks-warning">Подсветка не проверена · {clock(current.duration!)} · <bdi>{current.author}</bdi></p>
            <p dir="auto">{current.title}</p>
          </>}
        </div>
        {current.preview&&<a href={current.url} target="_blank" rel="noopener noreferrer">Открыть оригинал ↗</a>}
        {!transfer&&<div className="ks-vote">
          <button disabled={locked} onClick={()=>void edit(current)}>Одобрить и в монтаж</button>
          <button disabled={locked} onClick={next} title="Отклонить и показать следующий ролик">Следующий</button>
          {!current.review&&<button disabled={locked} onClick={()=>{setScreenId(null);setFailure('');}}>Закрыть просмотр</button>}
        </div>}
      </div>
    </article>:<div className="ks-search">
      <div role="status">
        {loading&&<progress aria-label="Поиск в Kuaishou" value={report?.done} max={VARIANT_COUNT}/>}
        {loading?'Ищу в Kuaishou…':'Поиск в Kuaishou.'} Направлений: {report?.done??0} из {VARIANT_COUNT}.
        {report&&<> Уникальных роликов: {live.length}. Отсеяно: {live.length-matches.length}.</>}
      </div>
      {report?.limited?<p className="ks-warning">Сервис ограничил частоту запросов.</p>:!!report?.failed&&<p className="ks-warning">Недоступно направлений: {report.failed}.</p>}
      {matches.length>0?<p>Есть совпадения по описанию. Подсветка в кадре не проверена.</p>:!loading&&!!live.length&&<p>Новых совпадений нет.</p>}
      {!!live.length&&<p>Исключаю уже просмотренные ролики, видео без превью и описания без признаков подсветки в Metro Royale.</p>}
      {shortOnly&&<p>Только ролики до минуты. Чтобы увидеть длинные, отключи фильтр.</p>}
      {!loading&&<p>Повторю поиск через {retryMinutes===1?'минуту':'10 минут'}, если останешься в этом разделе.</p>}
      <div className="ks-vote">
        {matches.length>0&&<button disabled={locked} onClick={()=>setScreenId(matches[0].id)}>Посмотреть совпадения ({matches.length})</button>}
        {!loading&&<button disabled={locked} onClick={refresh}>Искать ещё</button>}
      </div>
    </div>}
    {catalogError&&<p className="ks-warning">Не удалось обновить проверенную подборку.</p>}
    {transfer&&<div className="ks-transfer"><span role="status">{transfer.message}</span>{transfer.canStop&&<button onClick={onStop}>Остановить</button>}</div>}
    {failure&&<p role="alert" className="ks-warning">{failure}</p>}
    {feedback.approved.length>0&&<details className="ks-selects"><summary>Одобренные ссылки ({feedback.approved.length})</summary><ul>{[...feedback.approved].reverse().map(item=><li key={item.id}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" dir="auto">{item.title}</a><div>
        <button disabled={locked} onClick={()=>void edit(catalog.find(c=>c.id===item.id)??item)}>В монтаж</button>
        <button disabled={locked} onClick={()=>setNotice(onQueue(item.url))}>В поле импорта</button>
        <button disabled={locked} onClick={()=>{persist({...feedback,approved:feedback.approved.filter(x=>x.id!==item.id),rejected:[...feedback.rejected,item.id]});setNotice('Ссылка убрана из одобренных.');}}>Убрать</button>
      </div>
    </li>)}</ul></details>}
    <div role="status">{notice}</div>{storageWarning&&<p role="alert">Браузер не сохранил выбор. Ссылки доступны только в этой вкладке.</p>}
  </section>;
}
