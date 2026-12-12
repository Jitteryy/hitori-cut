import {useEffect,useRef,useState} from 'react';
import {loadCatalog,loadFeedback,saveFeedback,searchFeeds,topPicks,type ArchiveSample,type Candidate,type Feedback} from './discovery';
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
    <strong>{clock(item.review!.at,true)}</strong>
    <a href={item.url} target="_blank" rel="noopener noreferrer">{loading&&!failed?'Загружаю превью…':'Смотреть в Kuaishou ↗'}</a>
  </div>;
  return <video className="ks-inline-video" src={`${item.preview}#t=${item.review!.at}`} controls playsInline preload="metadata" aria-label={`Предпросмотр: ${item.title}`} onError={()=>setFailed(true)}/>;
}

export default function KuaishouDiscovery({active,disabled,onQueue,onEdit,onStop}:Props){
  const [feedback,setFeedback]=useState(loadFeedback),[storageWarning,setStorageWarning]=useState(false);
  const [catalog,setCatalog]=useState<Candidate[]>([]),[live,setLive]=useState<Candidate[]>([]);
  const [archive,setArchive]=useState<ArchiveSample[]>([]),[notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false),[catalogError,setCatalogError]=useState(false);
  const [shortOnly,setShortOnly]=useState(false),[transfer,setTransfer]=useState<{message:string;canStop:boolean}|null>(null);
  const [failure,setFailure]=useState('');
  const request=useRef<AbortController|null>(null),editing=useRef(false);
  const picks=topPicks(catalog,live,feedback,archive,shortOnly);
  const current=picks[0],locked=disabled||!!transfer;

  function persist(value:Feedback){
    setFeedback(value);
    try{saveFeedback(value);setStorageWarning(false);}catch{setStorageWarning(true);}
  }
  async function search(){
    request.current?.abort();
    const controller=new AbortController();request.current=controller;
    const {signal}=controller;
    setLoading(true);setCatalogError(false);
    const timer=setTimeout(()=>controller.abort(),30000);
    try{
      const items=await loadCatalog(signal);
      if(signal.aborted)return;
      setCatalog(items);
      await searchFeeds(signal,setLive,items);
    }catch{if(request.current===controller)setCatalogError(true);}
    finally{
      clearTimeout(timer);
      if(request.current===controller){request.current=null;setLoading(false);}
    }
  }
  useEffect(()=>{
    if(!active)return;
    let cancelled=false;
    void listVideos().then(rows=>{if(!cancelled)setArchive(rows);}).catch(()=>{});
    void search();
    return ()=>{cancelled=true;request.current?.abort();request.current=null;};
  },[active]);

  function next(){
    if(!current||locked||editing.current)return;
    const value={...feedback,rejected:[...feedback.rejected,current.id]};
    persist(value);setNotice('');setFailure('');
    // The next reviewed card is already buffered. Refresh only when exhausted.
    if(!topPicks(catalog,live,value,archive,shortOnly).length)void search();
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
      <button disabled={locked} aria-pressed={shortOnly} onClick={()=>{setShortOnly(!shortOnly);setFailure('');}}>До 1 минуты</button>
    </header>
    {current?<article className="ks-detail" key={current.id}>
      {active&&!transfer&&<InlinePreview key={current.preview??current.id} item={current} loading={loading}/>}
      <div>
        <div aria-live="polite">
          <h3>{current.tags?.at(-1)??'Подсветка за укрытием'}</h3>
          <p className="ks-checked">С {clock(current.review!.at,true)} из {clock(current.duration!)} · <bdi>{current.author}</bdi></p>
          <p>{current.review!.note}</p>
        </div>
        {current.preview&&<a href={current.url} target="_blank" rel="noopener noreferrer">Открыть оригинал ↗</a>}
        {!transfer&&<div className="ks-vote">
          <button disabled={locked} onClick={()=>void edit(current)}>Одобрить и в монтаж</button>
          <button disabled={locked} onClick={next} title="Отклонить и показать следующий ролик">Следующий</button>
        </div>}
      </div>
    </article>:loading?<p role="status">Ищу следующий проверенный ролик…</p>:!catalogError&&<p>{shortOnly?'Проверенных роликов до минуты больше нет. Отключи фильтр длительности.':'Новых проверенных роликов пока нет. Пропущенные не повторяются.'}</p>}
    {catalogError&&<p className="ks-warning">Не удалось обновить подборку.</p>}
    {!loading&&(!current||catalogError)&&<button disabled={locked} onClick={()=>void search()}>Искать ещё</button>}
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
