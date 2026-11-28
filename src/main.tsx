import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {EditSettings, MusicSource, Segment, TaskProgress, VideoSource} from './contracts';
import {analyzeMusic, analyzeVideo, getVideoMetadata} from './analyze';
import {planMontage, validateSegments} from './planner';
import {cancelEncoder, exportVideo} from './render';
import {clock, DEFAULT_SETTINGS, parseProject, serializeProject, sizeLabel, sourceKey} from './project';
import type {Project} from './project';
import KuaishouPanel from './KuaishouPanel';
import './style.css';

type Source = VideoSource & {thumbnail?:string};
type Result = {url:string;name:string;size:number;duration:number};
const reasonNames={audio:'Пик звука',motion:'Движение',manual:'Твоя отметка',fallback:'Черновой выбор'};
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
const Icon=({name,size=20}:{name:string;size?:number})=><svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name==='upload'?<><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></>:name==='play'?<path d="m8 4 13 8-13 8z"/>:name==='cut'?<><path d="M5 5 19 19M5 19 19 5"/><circle cx="5" cy="5" r="3"/><circle cx="5" cy="19" r="3"/></>:name==='download'?<><path d="M12 3v13m-5-5 5 5 5-5M4 18v3h16v-3"/></>:name==='music'?<><path d="M9 17V5l12-2v12M9 8l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="16" rx="3" ry="2"/></>:name==='check'?<path d="m5 12 4 4L20 5"/>:name==='flag'?<><path d="M5 22V3m0 0h14l-3 5 3 5H5"/></>:name==='close'?<path d="m6 6 12 12M6 18 18 6"/>:name==='spark'?<><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/></>:<><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 8 6 4-6 4z"/></>}</svg>;

async function audioDuration(file:File,signal?:AbortSignal):Promise<number>{
  if(signal?.aborted)throw new DOMException('Отменено','AbortError');
  const url=URL.createObjectURL(file);const audio=document.createElement('audio');audio.preload='metadata';
  try{return await new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);audio.onloadedmetadata=null;audio.onerror=null;signal?.removeEventListener('abort',abort);};
    const abort=()=>{cleanup();reject(new DOMException('Отменено','AbortError'));};
    const timer=setTimeout(()=>{cleanup();reject(new Error('Не удалось прочитать музыку за 15 секунд. Попробуй MP3 или WAV.'));},15000);
    signal?.addEventListener('abort',abort,{once:true});
    audio.onloadedmetadata=()=>{const duration=audio.duration;cleanup();Number.isFinite(duration)&&duration>0?resolve(duration):reject(new Error('Не удалось определить длину музыки.'));};
    audio.onerror=()=>{cleanup();reject(new Error('Этот аудиофайл не поддерживается браузером. Попробуй MP3, M4A или WAV.'));};audio.src=url;
  });}finally{audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);}
}
async function thumbnail(url:string):Promise<string|undefined>{
  const video=document.createElement('video');video.muted=true;video.preload='auto';video.playsInline=true;
  try{return await new Promise(resolve=>{const timer=setTimeout(()=>finish(undefined),5000);let done=false;const finish=(data:string|undefined)=>{if(done)return;done=true;clearTimeout(timer);resolve(data);};video.onerror=()=>finish(undefined);video.onloadeddata=()=>{try{const canvas=document.createElement('canvas');canvas.width=240;canvas.height=135;canvas.getContext('2d')?.drawImage(video,0,0,240,135);finish(canvas.toDataURL('image/jpeg',.65));}catch{finish(undefined);}};video.src=url;});}finally{video.removeAttribute('src');video.load();}
}

async function waitForMedia(media:HTMLMediaElement,eventName:string,ready:()=>boolean,signal:AbortSignal,trigger?:()=>void):Promise<void>{
  if(signal.aborted)throw new DOMException('Отменено','AbortError');
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);media.removeEventListener(eventName,done);media.removeEventListener('error',failed);signal.removeEventListener('abort',abort);};
    const done=()=>{if(!ready())return;cleanup();resolve();};
    const failed=()=>{cleanup();reject(new Error('Не удалось подготовить видео к предпросмотру.'));};
    const abort=()=>{cleanup();reject(new DOMException('Отменено','AbortError'));};
    const timer=setTimeout(failed,10000);media.addEventListener(eventName,done);media.addEventListener('error',failed,{once:true});signal.addEventListener('abort',abort,{once:true});
    try{trigger?.();done();}catch(error){cleanup();reject(error);}
  });
}

function App(){
  const [tab,setTab]=useState<'edit'|'import'>(location.hash==='#kuaishou'?'import':'edit');
  const [importBusy,setImportBusy]=useState(false);
  const [sources,setSources]=useState<Source[]>([]);
  const [music,setMusic]=useState<MusicSource|null>(null);
  const [settings,setSettings]=useState<EditSettings>({...DEFAULT_SETTINGS});
  const [segments,setSegments]=useState<Segment[]>([]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [selectedSegment,setSelectedSegment]=useState<string|null>(null);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [job,setJob]=useState<'upload'|'analyze'|'export'|null>(null);
  const [progress,setProgress]=useState<TaskProgress>({progress:0,message:''});
  const [result,setResult]=useState<Result|null>(null);
  const [previewing,setPreviewing]=useState(false);
  const [previewIndex,setPreviewIndex]=useState(0);
  const [offline,setOffline]=useState(false);
  const [offlineLoading,setOfflineLoading]=useState(false);
  const [offlineMessage,setOfflineMessage]=useState('');
  const [pending,setPending]=useState<Project|null>(null);
  const [dragging,setDragging]=useState(false);
  const [time,setTime]=useState(0);
  const abortRef=useRef<AbortController|null>(null);
  const restoredMusicName=useRef<string|null>(null);
  const fileInput=useRef<HTMLInputElement>(null),musicInput=useRef<HTMLInputElement>(null),projectInput=useRef<HTMLInputElement>(null);
  const videoRef=useRef<HTMLVideoElement>(null),audioRef=useRef<HTMLAudioElement>(null),canvasRef=useRef<HTMLCanvasElement>(null);
  const sourceRef=useRef(sources),musicRef=useRef(music),resultRef=useRef(result);
  const variant=useRef(0),previewFrame=useRef(0),playSequence=useRef(0);
  sourceRef.current=sources;musicRef.current=music;resultRef.current=result;
  const busy=job!==null||importBusy;
  function changeTab(next:'edit'|'import'){if(busy)return;setTab(next);history.replaceState(null,'',location.pathname+location.search+(next==='import'?'#kuaishou':''));}
  const total=segments.reduce((sum,item)=>sum+item.duration,0);
  const activeSegment=segments.find(item=>item.id===selectedSegment);
  const activeSource=sources.find(item=>item.id===(previewing?segments[previewIndex]?.sourceId:selectedId));
  const missing=pending?.sources.filter(item=>!sources.some(source=>source.id===item.id))||[];
  const valid=segments.length>0&&total>=20-1e-6&&total<=30+1e-6&&segments.every(segment=>segment.duration>=1/settings.fps)&&!validateSegments(sources,segments,30);
  const invalidate=()=>{setResult(current=>{if(current)URL.revokeObjectURL(current.url);return null;});};
  const stopPreview=()=>{playSequence.current++;cancelAnimationFrame(previewFrame.current);videoRef.current?.pause();audioRef.current?.pause();setPreviewing(false);};
  function updateSettings(patch:Partial<EditSettings>){stopPreview();invalidate();setSettings(current=>({...current,...patch}));}
  useEffect(()=>()=>{sourceRef.current.forEach(source=>URL.revokeObjectURL(source.url));if(musicRef.current)URL.revokeObjectURL(musicRef.current.url);if(resultRef.current)URL.revokeObjectURL(resultRef.current.url);abortRef.current?.abort();cancelEncoder();},[]);
  useEffect(()=>{const before=(event:BeforeUnloadEvent)=>{if(busy){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[busy]);
  useEffect(()=>{if(!('serviceWorker' in navigator))return;navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL).then(reg=>setOffline(Boolean(reg?.active))).catch(()=>{});const listener=(event:MessageEvent)=>{if(event.data?.type==='offline-progress')setOfflineMessage(`Сохраняю приложение: ${event.data.done} из ${event.data.total} файлов`);};navigator.serviceWorker.addEventListener('message',listener);return()=>navigator.serviceWorker.removeEventListener('message',listener);},[]);

  async function addFiles(files:FileList|File[]|null){
    if(!files||busy)return;
    stopPreview();setError('');setNotice('');setJob('upload');
    const controller=new AbortController();abortRef.current=controller;
    const accepted=[...sources],failures:string[]=[];
    const incoming=Array.from(files);
    try{
      for(let index=0;index<incoming.length;index++){
        if(controller.signal.aborted)break;
        const file=incoming[index],id=sourceKey(file);
        if(accepted.length>=10){failures.push('Можно добавить максимум 10 записей.');break;}
        if(accepted.some(source=>source.id===id))continue;
        if(file.size>1.5*1024**3){failures.push(`${file.name}: больше 1,5 ГБ. Сначала сократи запись.`);continue;}
        if(!file.size||(!file.type.startsWith('video/')&&!/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name))){failures.push(`${file.name}: нужен видеофайл.`);continue;}
        setProgress({progress:index/incoming.length,message:`Читаю ${file.name}`});
        let url:string|undefined;
        try{
          const meta=await getVideoMetadata(file,controller.signal);
          if(meta.duration>301)throw new Error('запись длиннее 5 минут; раздели её на части.');
          if(meta.duration<.2)throw new Error('запись слишком короткая.');
          url=URL.createObjectURL(file);
          const restored=pending?.sources.find(source=>source.id===id);
          const image=await thumbnail(url);
          accepted.push({id,file,url,name:file.name,...meta,candidates:restored?.candidates||[],analyzed:Boolean(restored?.candidates.length),audioAvailable:null,thumbnail:image});
          url=undefined;
        }catch(error){if(url)URL.revokeObjectURL(url);if(controller.signal.aborted)break;failures.push(`${file.name}: ${messageOf(error)}`);}
      }
      setSources(accepted);if(!selectedId&&accepted.length)setSelectedId(accepted[0].id);
      invalidate();if(failures.length)setError(failures.join(' '));
      if(pending&&pending.sources.every(item=>accepted.some(source=>source.id===item.id))){const issue=pending.segments.length?validateSegments(accepted,pending.segments,30):null;if(!issue){setSources(accepted.map(source=>{const saved=pending.sources.find(item=>item.id===source.id);return saved?{...source,candidates:saved.candidates,analyzed:Boolean(saved.candidates.length)}:source;}));setSegments(pending.segments);setPending(null);setNotice('Исходники проекта подключены. Проверь музыку и таймлайн.');}else setError(issue);}
    }finally{setJob(null);abortRef.current=null;if(fileInput.current)fileInput.current.value='';}
  }
  function removeSource(id:string){if(busy)return;stopPreview();const source=sources.find(item=>item.id===id);if(source)URL.revokeObjectURL(source.url);setSources(items=>items.filter(item=>item.id!==id));setSegments(items=>items.filter(item=>item.sourceId!==id));if(selectedId===id)setSelectedId(sources.find(item=>item.id!==id)?.id||null);invalidate();}
  async function addMusic(file:File|undefined){
    if(!file||busy)return;stopPreview();setError('');setJob('upload');setProgress({progress:0,message:'Читаю музыку…'});
    const controller=new AbortController();abortRef.current=controller;
    try{if(file.size>150*1024**2)throw new Error('Музыкальный файл больше 150 МБ. Выбери MP3 или сократи WAV.');const duration=await audioDuration(file,controller.signal);if(controller.signal.aborted)throw new DOMException('Отменено','AbortError');if(duration>3600)throw new Error('Музыка длиннее часа. Сначала сократи файл.');if(music)URL.revokeObjectURL(music.url);setMusic({file,url:URL.createObjectURL(file),name:file.name,duration,analysis:null});const restoring=restoredMusicName.current===file.name;setSettings(current=>({...current,musicStart:restoring?Math.min(current.musicStart,Math.max(0,duration-.1)):0,bpm:restoring?current.bpm:null}));restoredMusicName.current=null;invalidate();setNotice(restoring?'Музыка проекта подключена. Начало трека и BPM сохранены.':'Музыка добавлена. При автоподборе попробую определить её ритм.');}catch(error){if(controller.signal.aborted)setNotice('Добавление музыки отменено.');else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;if(musicInput.current)musicInput.current.value='';}
  }
  async function autoPlan(reanalyze=false){
    if(busy||!sources.length)return;stopPreview();invalidate();setError('');setNotice('');setJob('analyze');
    const controller=new AbortController();abortRef.current=controller;const working=sources.map(source=>({...source,candidates:[...source.candidates]}));let nextSettings={...settings};
    try{
      const waiting=working.filter(source=>!source.analyzed||reanalyze);
      for(let index=0;index<waiting.length;index++){
        const source=waiting[index];
        const detection=await analyzeVideo(source,{signal:controller.signal,onProgress:step=>setProgress({progress:(index+step.progress)/(waiting.length+(music&&!music.analysis?1:0)||1),message:`${index+1}/${waiting.length}: ${step.message}`})});
        const candidate=working.find(item=>item.id===source.id)!;candidate.candidates=[...source.candidates.filter(item=>item.reason==='manual'),...detection.candidates];candidate.analyzed=true;candidate.audioAvailable=detection.audioAvailable;setSources([...working]);
      }
      if(music&&!music.analysis){setProgress({progress:.8,message:'Проверяю ритм музыки…'});try{const analysis=await analyzeMusic(music.file,{signal:controller.signal});setMusic({...music,analysis});if(!nextSettings.bpm&&analysis.bpm&&analysis.confidence>=.15)nextSettings.bpm=Math.round(analysis.bpm);setSettings(nextSettings);}catch(error){if(controller.signal.aborted)throw error;setNotice('Ритм определить не удалось. Склейки останутся чистыми; BPM можно задать вручную.');}}
      if(controller.signal.aborted)throw new DOMException('Отменено','AbortError');
      const plan=planMontage(working,nextSettings,{variant:variant.current++});
      setSegments(plan);setSelectedSegment(plan[0]?.id||null);if(plan.length)setSelectedId(plan[0].sourceId);
      const fallback=plan.some(segment=>segment.reason==='fallback');
      setNotice(fallback?'Подборка готова, но часть моментов — черновой выбор. Проверь их: звук и движение не доказывают килл.':'Подборка готова. Это отбор по звуку и движению, не распознавание киллов. Проверь моменты перед экспортом.');
    }catch(error){if(controller.signal.aborted)setNotice('Подбор остановлен. Уже прочитанные записи остались.');else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;}
  }
  function markMoment(){
    if(!activeSource||busy||previewing)return;
    const time=videoRef.current?.currentTime||0;
    setSources(items=>items.map(source=>source.id===activeSource.id?{...source,candidates:[...source.candidates.filter(item=>!(item.reason==='manual'&&Math.abs(item.time-time)<.3)),{time,score:1e6,reason:'manual'}]}:source));
    setNotice(`Отметка ${clock(time,true)} сохранена. Автоподбор будет отдавать твоим отметкам приоритет.`);invalidate();
  }
  function selectSegment(segment:Segment){stopPreview();setSelectedId(segment.sourceId);setSelectedSegment(segment.id);const video=videoRef.current;if(video&&sources.find(source=>source.id===segment.sourceId)?.url===video.getAttribute('src'))video.currentTime=segment.start;}
  function editSegment(id:string,patch:Partial<Segment>){stopPreview();invalidate();setSegments(items=>items.map(segment=>{if(segment.id!==id)return segment;const source=sources.find(source=>source.id===segment.sourceId)!;const duration=clamp(patch.duration??segment.duration,.3,Math.min(30,source.duration));const start=clamp(patch.start??segment.start,0,Math.max(0,source.duration-duration));return {...segment,...patch,start,duration};}));}
  function moveSegment(index:number,delta:number){if(index+delta<0||index+delta>=segments.length)return;stopPreview();invalidate();setSegments(items=>{const next=[...items];[next[index],next[index+delta]]=[next[index+delta],next[index]];return next;});}
  function replaceSegment(segment:Segment){
    stopPreview();invalidate();
    const choices=sources.flatMap(source=>(source.candidates.length?source.candidates:[.2,.4,.6,.8].map(time=>({time:source.duration*time,score:0,reason:'fallback' as const}))).map(candidate=>({source,candidate}))).filter(({source})=>source.duration>=segment.duration);
    const available=choices.map(({source,candidate})=>({source,candidate,start:clamp(candidate.time-segment.duration*.7,0,source.duration-segment.duration)})).filter(({source,start})=>!(source.id===segment.sourceId&&Math.abs(start-segment.start)<1)&&!segments.some(other=>other.id!==segment.id&&other.sourceId===source.id&&start<other.start+other.duration&&start+segment.duration>other.start));
    if(!available.length){setNotice('Другого непересекающегося момента нет. Поставь отметку на записи или добавь ещё видео.');return;}
    const pick=available[(variant.current++)%available.length];
    if(selectedSegment===segment.id)setSelectedId(pick.source.id);
    setSegments(items=>items.map(item=>item.id===segment.id?{...item,sourceId:pick.source.id,start:pick.start,score:pick.candidate.score,reason:pick.candidate.reason}:item));
  }
  async function doExport(){
    if(busy||!valid)return;stopPreview();setError('');setNotice('');invalidate();setJob('export');const controller=new AbortController();abortRef.current=controller;
    try{const output=await exportVideo({sources,segments,music,settings,signal:controller.signal,onProgress:setProgress});if(controller.signal.aborted)return;setResult({url:URL.createObjectURL(output.blob),name:output.fileName,size:output.blob.size,duration:output.duration});setNotice('MP4 готов. Скачай его ниже. Видео не отправлялось на сервер.');}catch(error){if(controller.signal.aborted)setNotice('Экспорт остановлен. Можно попробовать 720p / 30 fps, если не хватило памяти.');else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;}
  }
  function cancel(){abortRef.current?.abort();if(job==='export')cancelEncoder();setProgress(current=>({...current,message:'Останавливаю…'}));}
  async function playMontage(){
    if(busy||!segments.length)return;
    if(previewing){stopPreview();return;}
    setError('');
    if(audioRef.current&&music){audioRef.current.pause();audioRef.current.src=music.url;audioRef.current.volume=settings.musicVolume;audioRef.current.loop=false;}
    setPreviewIndex(0);setPreviewing(true);
  }
  useEffect(()=>{
    if(!previewing||!segments[previewIndex])return;
    const token=++playSequence.current,controller=new AbortController();
    const video=videoRef.current,audio=audioRef.current;if(!video)return;
    const segment=segments[previewIndex],source=sources.find(source=>source.id===segment.sourceId);if(!source)return;
    const offset=segments.slice(0,previewIndex).reduce((sum,item)=>sum+item.duration,0);
    let audioBlocked=false,audioStarting=false;
    audio?.pause();
    const syncAudio=()=>{
      if(!audio||!music||audioBlocked)return;
      const desired=settings.musicStart+offset+Math.max(0,video.currentTime-segment.start);
      if(desired>=music.duration||video.paused||video.seeking||video.readyState<3){audio.pause();return;}
      if(Math.abs(audio.currentTime-desired)>.12)audio.currentTime=desired;
      if(audio.paused&&!audioStarting){audioStarting=true;audio.play().catch(()=>{audioBlocked=true;setNotice('Браузер не включил музыку в предпросмотре. Экспорт всё равно использует её.');}).finally(()=>audioStarting=false);}
    };
    const advance=()=>{if(token!==playSequence.current)return;audio?.pause();video.pause();if(previewIndex+1>=segments.length){stopPreview();return;}setPreviewIndex(index=>index+1);};
    const run=async()=>{
      try{
        await waitForMedia(video,'loadedmetadata',()=>video.readyState>=1,controller.signal);
        await waitForMedia(video,'seeked',()=>!video.seeking&&Math.abs(video.currentTime-segment.start)<.05,controller.signal,()=>{video.currentTime=segment.start;});
        if(token!==playSequence.current)return;
        video.volume=settings.gameVolume;
        await video.play();
        if(token!==playSequence.current)return;
        syncAudio();
        const tick=()=>{if(token!==playSequence.current)return;if(video.currentTime>=segment.start+segment.duration-.025||video.ended){advance();return;}syncAudio();previewFrame.current=requestAnimationFrame(tick);};
        previewFrame.current=requestAnimationFrame(tick);
      }catch{if(!controller.signal.aborted&&token===playSequence.current){setError('Предпросмотр не запустился. Попробуй ещё раз или проверь отдельный фрагмент.');stopPreview();}}
    };
    void run();
    return()=>{controller.abort();playSequence.current++;cancelAnimationFrame(previewFrame.current);audio?.pause();};
  },[previewing,previewIndex]);
  useEffect(()=>{if(previewing)return;const video=videoRef.current;if(video&&activeSegment&&activeSegment.sourceId===selectedId){const seek=()=>{video.currentTime=activeSegment.start;};if(video.readyState>=1)seek();else{video.addEventListener('loadedmetadata',seek,{once:true});return()=>video.removeEventListener('loadedmetadata',seek);}}},[selectedId,selectedSegment,activeSegment?.start,activeSegment?.sourceId,previewing]);
  function drawBackdrop(){const video=videoRef.current,canvas=canvasRef.current;if(!video||!canvas||!video.videoWidth)return;const ctx=canvas.getContext('2d');if(!ctx)return;const scale=Math.max(canvas.width/video.videoWidth,canvas.height/video.videoHeight);ctx.filter='blur(16px)';ctx.drawImage(video,(canvas.width-video.videoWidth*scale)/2,(canvas.height-video.videoHeight*scale)/2,video.videoWidth*scale,video.videoHeight*scale);}
  useEffect(()=>{const video=videoRef.current;if(!video)return;let frame=0,last=0;const tick=(now:number)=>{if(now-last>65){drawBackdrop();last=now;}if(!video.paused)frame=requestAnimationFrame(tick);};const start=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(tick);};video.addEventListener('play',start);return()=>{cancelAnimationFrame(frame);video.removeEventListener('play',start);};},[activeSource?.id]);
  async function installOffline(){if(!('serviceWorker' in navigator)){setError('Офлайн-режим недоступен в этом браузере. Скачай исходники и запускай локально.');return;}setOfflineLoading(true);setOfflineMessage('Сохраняю приложение, видеодвижок и аудиомодели: около 130 МБ…');try{const reg=await navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js',{scope:import.meta.env.BASE_URL});await reg.update();await Promise.race([new Promise<void>((resolve,reject)=>{if(reg.active&&!reg.installing&&!reg.waiting){resolve();return;}const worker=reg.installing||reg.waiting;if(!worker){reject(new Error('Установка офлайн-версии не началась.'));return;}worker.addEventListener('statechange',()=>{if(worker.state==='activated')resolve();else if(worker.state==='redundant')reject(new Error('Офлайн-версия не сохранилась. Проверь свободное место и интернет.'));});}),new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('Загрузка офлайн-версии заняла слишком долго. Попробуй ещё раз при стабильном интернете.')),180000))]);setOffline(true);setOfflineMessage('Приложение сохранено в этом браузере. Браузер может очистить кэш — держи и копию исходников.');if(navigator.storage?.persist)void navigator.storage.persist();}catch(error){setError(messageOf(error));setOfflineMessage('');}finally{setOfflineLoading(false);}}
  function saveProject(){const blob=new Blob([serializeProject(sources,segments,settings,music?.name||null)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='hitori-cut-project.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice('Проект сохранён. Он содержит настройки и таймкоды, не сами видео. Сохрани оригиналы отдельно.');}
  async function loadProject(file:File|undefined){
    if(!file||busy)return;stopPreview();setError('');setJob('upload');setProgress({progress:0,message:'Открываю проект…'});
    const controller=new AbortController();abortRef.current=controller;
    try{
      if(file.size>1024*1024)throw new Error('Проект больше 1 МБ. Выбери JSON, сохранённый в HITORI CUT.');
      const project=parseProject(await file.text());if(controller.signal.aborted)throw new DOMException('Отменено','AbortError');
      const retained=sources.filter(source=>project.sources.some(item=>item.id===source.id)).map(source=>{const saved=project.sources.find(item=>item.id===source.id)!;return {...source,candidates:saved.candidates,analyzed:Boolean(saved.candidates.length)};});
      const complete=project.sources.every(item=>retained.some(source=>source.id===item.id));
      if(complete&&project.segments.length){const issue=validateSegments(retained,project.segments,30);if(issue)throw new Error(issue);}
      sources.filter(source=>!retained.some(item=>item.id===source.id)).forEach(source=>URL.revokeObjectURL(source.url));
      if(music)URL.revokeObjectURL(music.url);setMusic(null);restoredMusicName.current=project.musicName;
      setSources(retained);setSettings(project.settings);setPending(complete?null:project);setSegments(complete?project.segments:[]);setSelectedId(retained[0]?.id||null);setSelectedSegment(null);invalidate();
      setNotice(`Проект прочитан. ${complete?'Видео уже подключены.':'Добавь исходные записи с теми же именами.'}${project.musicName?' Музыку подключи отдельно: '+project.musicName:''}`);
    }catch(error){if(controller.signal.aborted)setNotice('Открытие проекта отменено.');else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;if(projectInput.current)projectInput.current.value='';}
  }

  return <>
    <a className="skip" href="#workspace">К монтажу</a>
    <header className="app-header"><a className="wordmark" href={import.meta.env.BASE_URL}><img src={import.meta.env.BASE_URL+'icon.svg'} width="36" height="36" alt=""/><span>HITORI <b>CUT</b><small>Монтажёр, который остаётся у тебя</small></span></a><div className="header-actions"><span className="private-dot">{tab==='edit'?'Файлы остаются на устройстве':'Звук обрабатывается локально'}</span><button className="quiet" onClick={installOffline} disabled={offlineLoading||busy}><Icon name={offline?'check':'download'} size={16}/>{offline?'Обновить офлайн-копию':'Сохранить офлайн'}</button><a className="icon-link" href="https://github.com/Jitteryy/hitori-cut" target="_blank" rel="noopener noreferrer">Исходники <span aria-hidden="true">↗</span></a></div></header>
    <nav className="work-tabs" role="tablist" aria-label="Инструменты"><button id="tab-edit" role="tab" aria-selected={tab==='edit'} aria-controls="edit-panel" disabled={busy} onClick={()=>changeTab('edit')}>Монтаж нарезки</button><button id="tab-import" role="tab" aria-selected={tab==='import'} aria-controls="import-panel" disabled={busy} onClick={()=>changeTab('import')}>Kuaishou · скачать и очистить</button></nav>
    <main id="workspace">
      <div id="import-panel" role="tabpanel" aria-labelledby="tab-import" hidden={tab!=='import'}><KuaishouPanel onBusyChange={setImportBusy} onUseInEditor={async files=>{await addFiles(files);setTab('edit');history.replaceState(null,'',location.pathname+location.search);}}/></div>
      <div id="edit-panel" role="tabpanel" aria-labelledby="tab-edit" hidden={tab!=='edit'}>
      <div className="page-title"><div><h1>Твои килы. Твой монтаж.</h1><p>Записи + музыка = чистая нарезка на 20–30 секунд.</p></div><div className="project-actions"><button className="quiet" disabled={busy} onClick={()=>projectInput.current?.click()}>Открыть проект</button><button className="quiet" disabled={busy||!sources.length} onClick={saveProject}>Сохранить проект</button></div></div>
      <input ref={projectInput} type="file" accept=".json,application/json" hidden onChange={event=>void loadProject(event.target.files?.[0])}/>
      {offlineMessage&&<p className="offline-status" role="status"><Icon name="download" size={15}/>{offlineMessage}</p>}
      {error&&<div className="alert error" role="alert"><span>{error}</span><button className="icon-button" onClick={()=>setError('')} aria-label="Закрыть сообщение об ошибке"><Icon name="close" size={16}/></button></div>}
      {notice&&<div className="alert notice" role="status"><span>{notice}</span><button className="icon-button" onClick={()=>setNotice('')} aria-label="Закрыть уведомление"><Icon name="close" size={16}/></button></div>}
      {missing.length>0&&<div className="alert notice"><span>Для восстановления проекта добавь: {missing.map(item=>item.name).join(', ')}. Видео не хранятся на сайте.</span></div>}
      {job&&<div className="job-progress" role="status"><div><strong>{job==='export'?'Собираю MP4':job==='analyze'?'Подбираю моменты':'Добавляю файлы'}</strong><span>{progress.message}</span></div><progress max="1" value={clamp(progress.progress,0,1)} aria-label="Выполнение операции"/><button className="quiet" onClick={cancel}>Отменить</button></div>}
      <div className="workspace-grid">
        <aside className="media-bin" aria-label="Исходные материалы">
          <div className="panel-title"><h2>Твои записи</h2><span>{sources.length} / 10</span></div>
          <input ref={fileInput} id="video-input" type="file" accept="video/*,.mkv" multiple hidden onChange={event=>void addFiles(event.target.files)}/>
          <button className={'dropzone'+(dragging?' dragging':'')} disabled={busy} onClick={()=>fileInput.current?.click()} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);void addFiles(event.dataTransfer.files);}}><span className="upload-glyph"><Icon name="upload" size={26}/></span><strong>{sources.length?'Добавить записи':'Закинь сюда свои катки'}</strong><span>или нажми, чтобы выбрать файлы</span><small>До 10 видео · до 5 минут каждое<br/>MP4 / MOV / WebM · до 1,5 ГБ на файл</small></button>
          <div className="source-list">{sources.map((source,index)=><div className={'source-row'+(source.id===selectedId?' selected':'')} key={source.id}><button className="source-open" disabled={busy} onClick={()=>{stopPreview();setSelectedId(source.id);setSelectedSegment(null);}}><span className="source-thumb" style={source.thumbnail?{backgroundImage:`url(${source.thumbnail})`}:undefined}>{!source.thumbnail&&<Icon name="video"/>}<i>{String(index+1).padStart(2,'0')}</i></span><span className="source-copy"><strong title={source.name}>{source.name}</strong><small>{clock(source.duration)} · {sizeLabel(source.file.size)}</small><em>{source.candidates.some(item=>item.reason==='manual')?'Есть твои отметки':source.analyzed?'Проанализировано':'Ожидает подбора'}</em></span></button><button className="source-remove icon-button" disabled={busy} onClick={()=>removeSource(source.id)} aria-label={'Убрать '+source.name}><Icon name="close" size={14}/></button></div>)}</div>
          {!sources.length&&<p className="bin-hint">Сайт не скачивает чужие ролики. Добавь оригиналы со своего устройства — без сжатия мессенджером.</p>}
          <div className="music-section"><div className="panel-title"><h2>Твой звук</h2><Icon name="music" size={17}/></div><input ref={musicInput} id="music-input" type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg" hidden onChange={event=>void addMusic(event.target.files?.[0])}/><button className={'music-upload'+(music?' has-music':'')} disabled={busy} onClick={()=>musicInput.current?.click()}><Icon name="music" size={21}/><span><strong>{music?music.name:'Добавить музыку'}</strong><small>{music?clock(music.duration)+' · нажми, чтобы заменить':'MP3, M4A, WAV, OGG'}</small></span><span aria-hidden="true">+</span></button>{music&&<><div className="waveform" role="img" aria-label={music.analysis?'Волновая форма музыки':'Музыка добавлена'}>{music.analysis?.waveform.length?music.analysis.waveform.map((value,index)=><i key={index} style={{height:Math.max(2,Math.min(1,value)*32)}}/>):<span>Ритм проверится при подборе</span>}</div><div className="compact-fields"><label>Начало трека, с<input type="number" min="0" max={Math.max(0,music.duration-.1)} step=".1" value={settings.musicStart} disabled={busy} onChange={event=>updateSettings({musicStart:clamp(Number(event.target.value)||0,0,Math.max(0,music.duration-.1))})}/></label><button className="text-button" disabled={busy} onClick={()=>{stopPreview();URL.revokeObjectURL(music.url);setMusic(null);updateSettings({bpm:null,musicStart:0});}}>Убрать</button></div>{music.duration-settings.musicStart<total&&<p className="micro-note">Музыки не хватит до конца: оставшаяся часть будет без неё. Выбери трек длиннее или сдвинь начало.</p>}</>}</div>
        </aside>
        <section className="preview-panel" aria-labelledby="preview-title"><div className="panel-title"><h2 id="preview-title">{previewing?'Смотрим подборку':'Предпросмотр'}</h2><span>{settings.format==='vertical'?'9:16':'16:9'}</span></div><div className={'preview-stage '+(settings.format==='landscape'?'landscape':'')}><div className={'video-screen '+settings.fit+' '+settings.format}>{activeSource?<><canvas ref={canvasRef} width="360" height="640" className="blur-backdrop" hidden={settings.fit!=='blur'} aria-hidden="true"/><video ref={videoRef} src={activeSource.url} playsInline controls={!previewing} preload="metadata" style={{objectFit:settings.fit==='crop'?'cover':'contain',objectPosition:`${settings.cropX*100}% center`}} onTimeUpdate={event=>setTime(event.currentTarget.currentTime)} onLoadedData={drawBackdrop} onSeeked={drawBackdrop} onError={()=>setError('Браузер не смог открыть эту запись. Попробуй MP4 с H.264.')} /></>:<div className="empty-preview"><div className="preview-cross"><Icon name="cut" size={30}/></div><strong>Здесь будет твоя нарезка</strong><span>Сначала добавь хотя бы одну запись</span><div className="empty-frame" aria-hidden="true"><i/><i/><i/><i/></div></div>}</div></div><div className="preview-caption"><span>{activeSource?activeSource.name:'Никаких стоков. Только твой геймплей.'}</span>{activeSource&&<span>{clock(time,true)} / {clock(activeSource.duration)}</span>}</div><div className="preview-buttons"><button className="quiet" onClick={markMoment} disabled={busy||!activeSource||previewing}><Icon name="flag" size={16}/>Здесь килл</button><button className="quiet" onClick={()=>void playMontage()} disabled={busy||!segments.length}><Icon name={previewing?'close':'play'} size={15}/>{previewing?'Остановить':'Посмотреть склейку'}</button></div><p className="micro-note">{activeSource?'Перемотай к киллу и нажми «Здесь килл», если автоподбор ошибся. Отметка попадёт в следующий подбор.':'Автоподбор ищет пики звука и движение. Это не ИИ-распознавание киллов.'}</p><audio ref={audioRef} hidden/><p className="sr-only" aria-live="polite">{previewing?'Воспроизводится монтажная подборка':''}</p></section>
        <aside className="settings-panel" aria-label="Настройки монтажа"><div className="panel-title"><h2>Как собираем</h2><span>Без лишнего</span></div><fieldset disabled={busy}><legend>Длина ролика</legend><div className="duration-options">{[20,25,30].map(value=><button type="button" className={settings.duration===value?'chosen':''} aria-pressed={settings.duration===value} key={value} onClick={()=>updateSettings({duration:value})}>{value} сек</button>)}</div><label className="field-label" htmlFor="format">Формат</label><select id="format" value={settings.format} onChange={event=>updateSettings({format:event.target.value as EditSettings['format']})}><option value="vertical">9:16 · TikTok и Shorts</option><option value="landscape">16:9 · обычное видео</option></select><label className="field-label" htmlFor="fit">Что делать с кадром</label><select id="fit" value={settings.fit} onChange={event=>updateSettings({fit:event.target.value as EditSettings['fit']})}><option value="blur">Весь кадр + размытый фон</option><option value="crop">Заполнить экран, обрезать края</option><option value="contain">Весь кадр + чёрные поля</option></select>{settings.fit==='crop'?<label className="slider-label">Центр кадрирования <span>{Math.round(settings.cropX*100)}%</span><input type="range" min="0" max="1" step=".01" value={settings.cropX} onChange={event=>updateSettings({cropX:Number(event.target.value)})}/></label>:<p className="micro-note">HUD и противники по краям останутся в кадре.</p>}<div className="setting-row"><label>Разрешение<select aria-label="Разрешение экспорта" value={settings.resolution} onChange={event=>updateSettings({resolution:Number(event.target.value) as 720|1080})}><option value="1080">1080p</option><option value="720">720p · быстрее</option></select></label><label>Плавность<select aria-label="Кадров в секунду" value={settings.fps} onChange={event=>updateSettings({fps:Number(event.target.value) as 30|60})}><option value="60">60 fps</option><option value="30">30 fps · быстрее</option></select></label></div><div className="cut-style"><Icon name="cut" size={17}/><span><strong>Чистые склейки</strong><small>Без «фух-фух» и водяных знаков</small></span></div><label className="slider-label">Музыка <span>{Math.round(settings.musicVolume*100)}%</span><input type="range" min="0" max="1" step=".05" value={settings.musicVolume} onChange={event=>updateSettings({musicVolume:Number(event.target.value)})}/></label><label className="slider-label">Звук игры <span>{Math.round(settings.gameVolume*100)}%</span><input type="range" min="0" max="1" step=".05" value={settings.gameVolume} onChange={event=>updateSettings({gameVolume:Number(event.target.value)})}/></label><label className="bpm-field">Темп, BPM <input aria-label="Темп музыки в BPM, необязательно" type="number" min="40" max="240" placeholder="Авто" value={settings.bpm??''} onChange={event=>updateSettings({bpm:event.target.value?clamp(Number(event.target.value)||40,40,240):null})}/></label><p className="micro-note">Автотемп — приблизительный. Если склейки не попали в ритм, задай BPM вручную и пересобери.</p></fieldset><button className="primary auto-button" onClick={()=>void autoPlan()} disabled={busy||!sources.length}><Icon name="spark" size={19}/>{segments.length?'Подобрать заново':'Подобрать моменты'}</button><span className="local-label">Без API-ключей и подписок</span></aside>
      </div>
      <section className="timeline-panel" aria-labelledby="timeline-title"><div className="timeline-header"><div><h2 id="timeline-title">Твоя нарезка</h2><span>{segments.length?segments.length+' фрагментов · '+total.toFixed(1)+' сек':'Здесь появятся отобранные моменты'}</span></div>{segments.length>0&&<button className="text-button" disabled={busy} onClick={()=>{stopPreview();setSegments([]);invalidate();}}>Очистить подборку</button>}</div><div className="ruler" aria-hidden="true">{[0,5,10,15,20,25,30].map(value=><span key={value}>{clock(value)}</span>)}</div>{segments.length?<div className="timeline-clips">{segments.map((segment,index)=>{const source=sources.find(source=>source.id===segment.sourceId);return <div className={'clip-card '+(selectedSegment===segment.id?'active':'')} key={segment.id} style={{'--clip-color':['#b7a6da','#91c5bd','#a3b7df','#d2b29b'][index%4]} as React.CSSProperties}><button className="clip-select" disabled={busy} onClick={()=>selectSegment(segment)}><span className="clip-image" style={source?.thumbnail?{backgroundImage:`url(${source.thumbnail})`}:undefined}><b>{index+1}</b><span>{segment.duration.toFixed(1)} с</span></span><strong title={source?.name}>{source?.name||'Исходник не подключён'}</strong><small>{reasonNames[segment.reason]}</small></button><div className="clip-trim"><label>С<input type="number" aria-label={'Начало фрагмента '+(index+1)} min="0" max={Math.max(0,(source?.duration||0)-segment.duration)} step=".1" value={Number(segment.start.toFixed(2))} disabled={busy} onChange={event=>editSegment(segment.id,{start:Number(event.target.value)||0})}/></label><label>Длина<input type="number" aria-label={'Длительность фрагмента '+(index+1)} min=".3" max={Math.min(30,source?.duration||30)} step=".1" value={Number(segment.duration.toFixed(2))} disabled={busy} onChange={event=>editSegment(segment.id,{duration:Number(event.target.value)||.3})}/></label></div><div className="clip-actions"><button aria-label={'Передвинуть фрагмент '+(index+1)+' левее'} disabled={busy||index===0} onClick={()=>moveSegment(index,-1)}>←</button><button className="replace" disabled={busy} onClick={()=>replaceSegment(segment)}>Заменить</button><button aria-label={'Передвинуть фрагмент '+(index+1)+' правее'} disabled={busy||index===segments.length-1} onClick={()=>moveSegment(index,1)}>→</button><button aria-label={'Удалить фрагмент '+(index+1)} disabled={busy} onClick={()=>{stopPreview();setSegments(items=>items.filter(item=>item.id!==segment.id));invalidate();}}>×</button></div></div>;})}</div>:<div className="empty-timeline"><Icon name="cut" size={22}/><p>Добавь записи, музыку и нажми <strong>«Подобрать моменты»</strong>.<br/><span>Сайт предложит фрагменты. Плохие можно заменить одним нажатием.</span></p></div>}{music&&<div className="music-track"><Icon name="music" size={14}/><span>{music.name}</span><small>с {clock(settings.musicStart)} · непрерывный звук</small></div>}<div className="export-bar"><div><strong>{result?'Твой MP4 готов':segments.length?`${total.toFixed(1)} секунды твоей игры`:'Готовый файл — MP4'}</strong><p>{segments.length&&!valid?'Для экспорта нужна подборка длиной от 20 до 30 секунд, без неверных диапазонов.':'H.264 + AAC · один файл для TikTok и Shorts · без водяных знаков'}</p></div><button className="export-button" onClick={()=>void doExport()} disabled={busy||!valid}><Icon name="download" size={20}/>{job==='export'?'Собираю…':'Собрать MP4'}</button></div></section>
      {result&&<section className="output-panel" aria-label="Готовый ролик"><div><div className="success-label"><Icon name="check" size={18}/>Готово. Это твой файл.</div><h2>{result.duration.toFixed(1)} сек · {sizeLabel(result.size)}</h2><p>Просмотри перед публикацией. Музыка и игровые моменты — твои; сайт ничего не публикует сам.</p><a className="export-button download-ready" href={result.url} download={result.name}><Icon name="download" size={20}/>Скачать MP4</a></div><video className="output-video" src={result.url} controls playsInline preload="metadata"/></section>}
      <section className="help-panel"><details><summary>Как пользоваться и что важно знать</summary><div className="help-grid"><div><h3>Три простых шага</h3><ol><li>Добавь оригинальные записи и свою музыку.</li><li>Нажми «Подобрать моменты», проверь склейку. Если надо — отметь киллы вручную или замени фрагмент.</li><li>Собери и скачай MP4. Загружать в TikTok или YouTube нужно самостоятельно.</li></ol></div><div><h3>Честно про ограничения</h3><p>Алгоритм слышит резкие звуки и видит движение, но не знает, убил ли ты противника. Ритм тоже определяется приблизительно. Никаких обещаний «идеальных киллов».</p><p>1080p / 60 fps требует много памяти и времени. Лучше Chrome или Edge на компьютере. Если вкладка не справляется, выбери 720p / 30 fps. Держи её открытой до конца.</p></div><div><h3>Качество и музыка</h3><p>Кодирование с высоким качеством, но не побитовое копирование. 60 fps не превратит исходные 30 в настоящие 60. Соцсети дополнительно пережимают загрузки.</p><p>Используй музыку, которую тебе разрешено публиковать. Сайт не даёт прав на трек и не гарантирует отсутствие блокировок площадок.</p></div><div><h3>Как оставить себе надолго</h3><p>Сохрани приложение офлайн и скачай исходники с GitHub. Кэш браузера может быть очищен, бесплатный хостинг может изменить условия. Для постоянной копии запускай проект локально по инструкции в README.</p><p>Проект JSON хранит только настройки, имена и таймкоды. Исходные видео и музыку сохраняй отдельно.</p></div></div></details></section>
      </div>
    </main><footer className="app-footer"><span>HITORI CUT · работает на твоём устройстве</span><span>Без регистрации. Без облачных ИИ. Без счётчика экспортов.</span><a href="https://github.com/Jitteryy/hitori-cut" target="_blank" rel="noopener noreferrer">Код и инструкция</a></footer>
  </>;
}
createRoot(document.getElementById('root')!).render(<App/>);
