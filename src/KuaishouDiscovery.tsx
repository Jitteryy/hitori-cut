import {useEffect,useRef,useState} from 'react';
import {VARIANT_COUNT,fetchCandidates,loadCatalog,loadFeedback,rankCandidates,saveFeedback,type Candidate,type Feedback} from './discovery';
import {clock} from './project';
import './kuaishou-discovery.css';

type Props={active:boolean;disabled:boolean;onQueue:(url:string)=>string};
type Phase='idle'|'loading'|'ready'|'empty'|'error';
function initialFeedback():Feedback{
  try{return loadFeedback();}catch{return {approved:[],rejected:[]};}
}
type Catalog=Map<string,Candidate>;
async function catalogSnapshot(signal:AbortSignal):Promise<Catalog>{
  const controller=new AbortController(),stop=()=>controller.abort();
  signal.addEventListener('abort',stop,{once:true});const timer=setTimeout(stop,4000);
  try{return new Map((await loadCatalog(controller.signal)).map(c=>[c.id,c]));}
  finally{clearTimeout(timer);signal.removeEventListener('abort',stop);}
}
function mergeVerified(items:Candidate[],catalog:Catalog){
  return items.map(item=>{
    const match=catalog.get(item.id);if(!match)return item;
    return {...item,title:match.title,author:match.author??item.author,duration:match.duration??item.duration,
      tags:[...new Set([...(match.tags??[]),...(item.tags??[])])]};
  });
}
function nextBatch(items:Candidate[],feedback:Feedback,seen:Set<string>,verified:Catalog|null){
  const used=new Set([...seen,...feedback.approved.map(item=>item.url)]),ids=new Set(feedback.rejected);
  for(const item of feedback.approved)ids.add(item.id);
  return rankCandidates(items,feedback).filter(item=>{
    if(used.has(item.url)||ids.has(item.id))return false;
    used.add(item.url);ids.add(item.id);return true;
  }).sort((a,b)=>Number(!!verified?.has(b.id))-Number(!!verified?.has(a.id)));
}
const tagLabels=new Map(Object.entries({tpp:'Камера за плечом',ads:'Прицел',montage:'Нарезка',vertical:'Вертикальный кадр',
  'radiation zone':'Зона радиации','combat commentary':'Бой с комментариями','inverted colors':'Инверсия цветов',
  'solo vs squad':'Один против отряда','underground combat':'Бой под землёй'}));
function visibleTags(item:Candidate){
  const labels=new Set<string>(),caption=item.title.toLowerCase();
  for(const tag of item.tags??[]){
    const raw=tag.replace(/^#+/,'').trim(),label=tagLabels.get(raw.toLowerCase());
    if(raw&&(label||!caption.includes(raw.toLowerCase())))labels.add(label??raw);
  }
  return [...labels].slice(0,6);
}
function InlinePreview({src,title}:{src:string;title:string}){
  const [state,setState]=useState<'closed'|'open'|'failed'>('closed'),video=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    const player=video.current;if(state!=='open'||!player)return;
    player.src=src;
    return ()=>{player.pause();player.removeAttribute('src');player.load();};
  },[src,state]);
  if(state==='closed')return <button className="ks-open-preview" onClick={()=>setState('open')}>Смотреть здесь</button>;
  if(state==='failed')return <p className="ks-video-error" role="status">Предпросмотр недоступен. Открой ролик в Kuaishou.</p>;
  return <video className="ks-inline-video" ref={video} controls playsInline preload="none" autoPlay aria-label={`Предпросмотр: ${title}`} onError={()=>setState('failed')}/>;
}
export default function KuaishouDiscovery({active,disabled,onQueue}:Props){
  const [feedback,setFeedback]=useState(initialFeedback),[pool,setPool]=useState<Candidate[]>([]),[phase,setPhase]=useState<Phase>('idle');
  const [catalog,setCatalog]=useState(false),[notice,setNotice]=useState(''),[storageWarning,setStorageWarning]=useState(false);
  const request=useRef<AbortController|null>(null),variant=useRef(0),seen=useRef(new Set<string>());
  const catalogCache=useRef<Catalog|null>(null);
  const current=pool[0],tags=current?visibleTags(current):[];
  useEffect(()=>{
    if(!active){request.current?.abort();request.current=null;setPhase(p=>p==='loading'?'idle':p);}
    return ()=>{request.current?.abort();request.current=null;};
  },[active]);
  function persist(value:Feedback){
    setFeedback(value);
    try{saveFeedback(value);setStorageWarning(false);}catch{setStorageWarning(true);}
  }
  async function search(value:Feedback){
    if(request.current)return;
    const controller=new AbortController();request.current=controller;const {signal}=controller;
    setPhase('loading');setPool([]);setCatalog(false);
    const liveRequest=new AbortController(),stopLive=()=>liveRequest.abort();
    signal.addEventListener('abort',stopLive,{once:true});
    const timer=setTimeout(stopLive,25000);
    let liveFailed=false,catalogFailed=false;
    const snapshot=catalogCache.current?Promise.resolve(catalogCache.current):catalogSnapshot(signal).then(map=>{
      if(!signal.aborted)catalogCache.current=map;return map;
    }).catch(()=>{catalogFailed=true;return new Map<string,Candidate>();});
    try{
      for(let i=0;i<VARIANT_COUNT;i++){
        let live:Candidate[];
        try{live=await fetchCandidates((variant.current++)%VARIANT_COUNT,liveRequest.signal);}catch{liveFailed=true;break;}
        if(signal.aborted)return;
        const verified=await snapshot;if(signal.aborted)return;
        const batch=nextBatch(mergeVerified(live,verified),value,seen.current,verified);
        if(batch.length){setPool(batch);setPhase('ready');return;}
      }
      if(signal.aborted)return;
      const verified=await snapshot;if(signal.aborted)return;
      const batch=nextBatch([...verified.values()],value,seen.current,verified);
      if(batch.length){setPool(batch);setCatalog(true);setPhase('ready');}
      else setPhase(liveFailed||catalogFailed?'error':'empty');
    }catch{if(!signal.aborted)setPhase('error');}
    finally{clearTimeout(timer);signal.removeEventListener('abort',stopLive);if(request.current===controller)request.current=null;}
  }
  function decide(approve:boolean){
    if(!current||seen.current.has(current.url))return;
    seen.current.add(current.url);
    const value=approve?{...feedback,approved:[...feedback.approved,current]}:{...feedback,rejected:[...new Set([...feedback.rejected,current.id])]};
    persist(value);setNotice(approve?'Ссылка в одобренных.':'Ролик отклонён.');
    const remaining=nextBatch(pool.slice(1),value,seen.current,catalogCache.current);
    if(remaining.length)setPool(remaining);else void search(value);
  }
  return <section className="ks-discovery" aria-labelledby="ks-discovery-title">
    <header className="ks-discovery-intro"><div><h2 id="ks-discovery-title">Подбор геймплея Metro Royale</h2><p>Ориентир — твои нарезки длиной 15–31 с: камера за плечом, переход в прицел и нок. Бои на снегу и в помещениях, иногда с цветными силуэтами. Подойдут и горизонтальные, и вертикальные ролики.</p></div>
      {phase==='idle'&&<button onClick={()=>{setNotice('');void search(feedback);}}>Найти ролик</button>}
    </header>
    {phase==='ready'&&current&&<article className="ks-review">
      <div className="ks-review-copy" aria-live="polite" aria-atomic="true"><p>{catalog?'Из проверенной подборки':'Из поиска Kuaishou'}{current.duration!=null&&current.duration>0&&` · ${clock(current.duration)}`}</p><h3 dir="auto">{current.title}</h3>
        {current.author&&<p>Автор: <bdi>{current.author}</bdi></p>}
        {tags.length>0&&<ul className="ks-review-tags" aria-label="Темы">{tags.map(tag=><li key={tag} dir="auto">{tag}</li>)}</ul>}
        {active&&current.preview&&<InlinePreview key={current.id} src={current.preview} title={current.title}/>}
      </div><div className="ks-review-actions"><a href={current.url} target="_blank" rel="noopener noreferrer" className="ks-watch">Смотреть в Kuaishou <span aria-hidden="true">↗</span><span className="ks-visually-hidden"> (в новой вкладке)</span></a>
        <div><button className="ks-approve" onClick={()=>decide(true)}>Одобрить</button><button onClick={()=>decide(false)}>Отклонить</button></div>
      </div>
    </article>}
    {phase==='loading'&&<p className="ks-search-state" role="status">Ищу следующий ролик…</p>}
    {(phase==='error'||phase==='empty')&&<div className="ks-search-state"><p role="status">{phase==='error'?'Не удалось найти новые ролики. Попробуй позже или вставь ссылку ниже.':'Новых роликов в этой подборке нет. Одобренные ссылки остаются у тебя.'}</p><button onClick={()=>void search(feedback)}>{phase==='error'?'Повторить поиск':'Искать ещё'}</button></div>}
    {feedback.approved.length>0&&<details className="ks-selects"><summary>Одобренные ссылки <span>{feedback.approved.length}</span></summary><p>Добавь ссылку в поле импорта ниже, затем настрой звук и запусти загрузку.</p><ul>{[...feedback.approved].reverse().map(item=><li key={item.id}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" dir="auto">{item.title}</a><div><button disabled={disabled} onClick={()=>setNotice(onQueue(item.url))}>В поле импорта</button><button className="text-button" onClick={()=>{persist({...feedback,approved:feedback.approved.filter(x=>x.id!==item.id),rejected:[...new Set([...feedback.rejected,item.id])]});setNotice('Ссылка убрана из одобренных.');}}>Убрать</button></div>
    </li>)}</ul></details>}
    <div className="ks-review-notice" role="status">{notice}</div>{storageWarning&&<p className="ks-review-notice" role="alert">Браузер не сохранил выбор. Ссылки доступны только в этой вкладке.</p>}
  </section>;
}
