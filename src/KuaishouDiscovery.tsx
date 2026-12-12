import {useEffect,useRef,useState} from 'react';
import {loadCatalog,loadFeedback,saveFeedback,searchFeeds,topPicks,matchReason,VARIANT_COUNT,type ArchiveSample,type Candidate,type Feedback} from './discovery';
import {listVideos} from './video-archive';
import {clock} from './project';
import './kuaishou-discovery.css';

type Props={active:boolean;disabled:boolean;onQueue:(url:string)=>string};

function InlinePreview({item}:{item:Candidate}){
  const [failed,setFailed]=useState(false);
  if(!item.preview||failed)return <p>Для просмотра открой видео в Kuaishou.</p>;
  return <video className="ks-inline-video" src={`${item.preview}#t=${item.review?.at??0}`} controls playsInline preload="metadata" aria-label={`Предпросмотр: ${item.title}`} onError={()=>setFailed(true)}/>;
}

export default function KuaishouDiscovery({active,disabled,onQueue}:Props){
  const [feedback,setFeedback]=useState(loadFeedback),[storageWarning,setStorageWarning]=useState(false);
  const [catalog,setCatalog]=useState<Candidate[]>([]),[live,setLive]=useState<Candidate[]>([]);
  const [archive,setArchive]=useState<ArchiveSample[]>([]),[notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false),[searched,setSearched]=useState(false);
  const [done,setDone]=useState(0),[failed,setFailed]=useState(0),[catalogError,setCatalogError]=useState(false);
  const [verifiedOnly,setVerifiedOnly]=useState(false),[shortOnly,setShortOnly]=useState(false);
  const [open,setOpen]=useState('');
  const request=useRef<AbortController|null>(null);
  const picks=topPicks(catalog,live,feedback,archive,verifiedOnly,shortOnly);
  const checked=picks.filter(c=>c.review).length;
  useEffect(()=>{
    if(!active){setLoading(false);setOpen('');}
    return ()=>{request.current?.abort();request.current=null;};
  },[active]);

  function persist(value:Feedback){
    setFeedback(value);
    try{saveFeedback(value);setStorageWarning(false);}catch{setStorageWarning(true);}
  }
  async function search(){
    if(request.current)return;
    const controller=new AbortController();request.current=controller;
    const {signal}=controller;
    setLoading(true);setSearched(true);setDone(0);setFailed(0);setCatalogError(false);
    setOpen('');setNotice('');setLive([]);
    // Never send archive metadata or the user's votes to the search service.
    void listVideos().then(rows=>{if(request.current===controller)setArchive(rows);}).catch(()=>{});
    const timer=setTimeout(()=>controller.abort(),30000);
    try{
      await Promise.all([
        loadCatalog(signal).then(items=>{if(!signal.aborted)setCatalog(items);})
          .catch(()=>{if(request.current===controller)setCatalogError(true);}),
        searchFeeds(signal,(rows,count,errors)=>{setLive(rows);setDone(count);setFailed(errors);})
      ]);
    }finally{
      clearTimeout(timer);
      if(request.current===controller){request.current=null;setLoading(false);}
    }
  }
  function decide(item:Candidate,approve:boolean){
    persist(approve?{...feedback,approved:[...feedback.approved,item]}:{...feedback,rejected:[...feedback.rejected,item.id]});
    setNotice(approve?'Ссылка сохранена в одобренных.':'Ролик скрыт из подборки.');setOpen('');
  }
  return <section className="ks-discovery" aria-labelledby="ks-discovery-title">
    <header className="ks-discovery-intro">
      <div><h2 id="ks-discovery-title">Топ-10 для тебя</h2>
        <p>Metro Royale · Сначала ролики с проверенным таймкодом, затем совпадения по названиям и тегам.</p>
        <p>Учитываю твои одобрения, прошлые импорты, названия и длину роликов из «Моих видео». Всё это остаётся в браузере.</p>
      </div>
      {loading?<button onClick={()=>request.current?.abort()}>Остановить поиск</button>:<button className="ks-search" onClick={()=>void search()}>{searched?'Обновить топ':'Найти топ-10'}</button>}
    </header>
    {searched&&<>
      <div className="ks-toolbar">
        <button aria-pressed={verifiedOnly} onClick={()=>setVerifiedOnly(!verifiedOnly)}>Только проверенные</button>
        <button aria-pressed={shortOnly} onClick={()=>setShortOnly(!shortOnly)}>До 1 минуты</button>
        <span role="status">{loading?`Ищу · ${done} из ${VARIANT_COUNT}`:`В топе: ${picks.length} · Проверено по кадрам: ${checked}`}</span>
      </div>
      {!loading&&(done-failed<VARIANT_COUNT||catalogError)&&<p className="ks-warning">{catalogError?'Не удалось обновить проверенные ролики. ':''}Доступно направлений: {done-failed} из {VARIANT_COUNT}. Попробуй обновить топ позже.</p>}
      {!loading&&!picks.length&&<p>{shortOnly||verifiedOnly?'Нет новых совпадений. Отключи фильтры или обнови топ позже.':'Новых подходящих роликов пока нет. Одобренные и уже импортированные не повторяются.'}</p>}
      <ol className="ks-chart">{picks.map((item,index)=>{
        const expanded=open===item.id;
        return <li key={item.id}>
          <button className="ks-row" aria-expanded={expanded} onClick={()=>setOpen(expanded?'':item.id)}>
            <span className="ks-number">{index+1}</span>
            <span className="ks-topic"><strong>{matchReason(item)}</strong><small dir="auto">{item.author?item.author+' · ':''}{item.title}</small></span>
            <span className={item.review?'ks-checked':''}>{item.review?`Проверено · ${clock(item.review.at,true)}`:'По описанию'}</span>
            <span>{item.duration?clock(item.duration):'—'}</span><span aria-hidden="true">{expanded?'−':'+'}</span>
          </button>
          {expanded&&<div className="ks-detail">
            {active&&<InlinePreview key={item.preview??item.id} item={item}/>}
            <div><h3 dir="auto">{item.title}</h3>
              <p>{item.review?item.review.note:'Совпадение по описанию. Наличие подсветки в кадре не проверено.'}</p>
              <a href={item.url} target="_blank" rel="noopener noreferrer">Смотреть в Kuaishou</a>
              <div className="ks-vote"><button onClick={()=>decide(item,true)}>Одобрить</button><button onClick={()=>decide(item,false)}>Отклонить</button>
                <button disabled={disabled} onClick={()=>setNotice(onQueue(item.url))}>В поле импорта</button></div>
            </div>
          </div>}
        </li>;
      })}</ol>
    </>}
    {feedback.approved.length>0&&<details className="ks-selects"><summary>Одобренные ссылки ({feedback.approved.length})</summary><ul>{[...feedback.approved].reverse().map(item=><li key={item.id}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" dir="auto">{item.title}</a><div><button disabled={disabled} onClick={()=>setNotice(onQueue(item.url))}>В поле импорта</button><button onClick={()=>{persist({...feedback,approved:feedback.approved.filter(x=>x.id!==item.id),rejected:[...feedback.rejected,item.id]});setNotice('Ссылка убрана из одобренных.');}}>Убрать</button></div>
    </li>)}</ul></details>}
    <div role="status">{notice}</div>{storageWarning&&<p role="alert">Браузер не сохранил выбор. Ссылки доступны только в этой вкладке.</p>}
  </section>;
}
