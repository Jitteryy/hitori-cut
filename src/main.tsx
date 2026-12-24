import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {EditSettings, MusicSource, Segment, TaskProgress, VideoSource} from './contracts';
import {analyzeMusic, analyzeVideo, getVideoMetadata} from './analyze';
import {planMontage, validateSegments} from './planner';
import {cancelEncoder, exportVideo,getOutputDimensions} from './render';
import {clock, DEFAULT_SETTINGS, parseProject, serializeProject, sizeLabel, sourceKey} from './project';
import type {Project} from './project';
import KuaishouPanel from './KuaishouPanel';
import SoundLibrary from './SoundLibrary';
import EditorSoundMixer from './EditorSoundLayers';
import type {SavedSound} from './sound-library';
import {createEditHistory,joinSources,reorderSources} from './edit-history';
import {previewPosition,stepFrame} from './preview-position';
import {useMonitorTools} from './MonitorTools';
import {readDraft,writeDraft,removeDraft} from './draft';
import type {EditorDraft} from './draft';
import {PRESETS,applyPreset,strongOpening,inspectMontage} from './montage-tools';
import {findSavedSource,reconcileProjectSources} from './relink';
import {cutVideoRange,fullVideoSegments,validateEditedVideo,validateFullVideo} from './full-video';
import {keepVideoRange} from './keep-video-range';
import ProjectShelf,{type ShelfMode} from './ProjectShelf';
import {listLocalProjects,readLocalProject,relinkDraft,saveLocalProject,type LocalProjectInfo} from './local-projects';
import FullVideoTimeline from './FullVideoTimeline';
import {SubtitleControls,SubtitlePreview} from './SubtitleControls';
import {createRecognizedSubtitles,mapSubtitleWords,type VoiceSubtitles} from './subtitles';
import {readSubtitleDictionary} from './subtitle-dictionary';
import {BrandPreview,BrandControls} from './BrandOverlay';
import {IntroTitleControls,IntroTitlePreview} from './IntroTitleControls';
import {OverlayControls,OverlayPreview} from './OverlayControls';
import {activeIntroText} from './intro-title';
import {NewMontage,ExportDock,OpeningReview,TaskProgressPanel} from './EditorStatus';
import {exportFileName,exportErrorHint,isLivePreviewPatch} from './editor-ui';
import {createSourceUrlPool,prepareSourcePreview} from './source-urls';
import SoundBackup from './SoundBackup';
import VideoArchive from './VideoArchive';
import AutoPanel,{useAuto} from './AutoPanel';
import {runner} from './auto/live';
import {readKit} from './auto/kit';
import type {Chosen} from './auto/runner';
import MontageModes,{showMontage,useFilm} from './YouTubePanel';
import {announce,occupied} from './one-job';
import {saveVideo} from './video-archive';
import {audioRanges,audioLength,audioPoint,cutAudioRange} from './audio-timeline';
import PreviewFullscreen from './PreviewFullscreen';
import AppBoundary from './AppBoundary';
import {listSounds,loadSound} from './sound-library';
import './style.css';
import './studio.css';
import './editor-workspace.css';
import './cut-workspace.css';
import './gallery.css';
import {DeskLinks,FormatPicker,Shortcuts,ToolIcon,WorkTabs} from './StudioControls';
import './monitor.css';
import './studio-desk.css';
import './afterglow.css';
import './night.css';
import './night-inspector.css';
import './night-tracks.css';
import './night-collections.css';
import './night-import.css';
import './studio-night.css';
import './splice.css';
import {ThemeSwitch} from './ThemeSwitch';
import {continuousFootage,type ClipEdit} from './clip-edit';
import {pictureClip,pictureStyle,punchScale} from './picture';

type Source = VideoSource & {thumbnail?:string};
type Result = {url:string;name:string;size:number;duration:number;width:number;height:number;fps:number;hasLogo:boolean;archiveIssue?:string};
type StudioTab = 'edit'|'auto'|'import'|'videos';
const tabHash:Record<StudioTab,string>={edit:'',auto:'#auto',import:'#kuaishou',videos:'#videos'};
const tabOf=(hash:string)=>(Object.keys(tabHash) as StudioTab[]).find(tab=>tabHash[tab]===hash)??'edit';
const reasonNames={audio:'Пик звука',motion:'Движение',manual:'Твоя отметка',fallback:'Черновой выбор'};
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
const Icon=({name,size=20}:{name:string;size?:number})=><svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name==='upload'?<><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></>:name==='play'?<path d="m8 4 13 8-13 8z" fill="currentColor" strokeLinejoin="round"/>:name==='cut'?<><path d="M5 5 19 19M5 19 19 5"/><circle cx="5" cy="5" r="3"/><circle cx="5" cy="19" r="3"/></>:name==='download'?<><path d="M12 3v13m-5-5 5 5 5-5M4 18v3h16v-3"/></>:name==='music'?<><path d="M9 17V5l12-2v12M9 8l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="16" rx="3" ry="2"/></>:name==='check'?<path d="m5 12 4 4L20 5"/>:name==='flag'?<><path d="M5 22V3m0 0h14l-3 5 3 5H5"/></>:name==='close'?<path d="m6 6 12 12M6 18 18 6"/>:name==='spark'?<><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/></>:<><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 8 6 4-6 4z"/></>}</svg>;

async function thumbnail(url:string,signal:AbortSignal):Promise<string|undefined>{
  if(signal.aborted)throw new DOMException('Отменено','AbortError');
  const video=document.createElement('video');video.muted=true;video.preload='auto';video.playsInline=true;
  try{return await new Promise((resolve,reject)=>{
    let done=false;
    const cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);};
    const finish=(data:string|undefined)=>{if(done)return;done=true;cleanup();resolve(data);};
    const abort=()=>{if(done)return;done=true;cleanup();reject(new DOMException('Отменено','AbortError'));};
    const timer=setTimeout(()=>finish(undefined),5000);signal.addEventListener('abort',abort,{once:true});
    video.onerror=()=>finish(undefined);video.onloadeddata=()=>{try{const canvas=document.createElement('canvas');canvas.width=240;canvas.height=135;canvas.getContext('2d')?.drawImage(video,0,0,240,135);finish(canvas.toDataURL('image/jpeg',.65));}catch{finish(undefined);}};video.src=url;
  });}finally{video.onloadeddata=null;video.onerror=null;video.removeAttribute('src');video.load();}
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
  const [tab,setTab]=useState<StudioTab>(()=>tabOf(location.hash));
  const autoJob=useAuto().job,filmJob=useFilm().job;
  const [archiveBusy,setArchiveBusy]=useState(false);
  const [shelf,setShelf]=useState<ShelfMode|null>(null),[projectBusy,setProjectBusy]=useState(false);
  const [activeProject,setActiveProject]=useState<LocalProjectInfo|null>(null);
  const [projectLayers,setProjectLayers]=useState<Record<string,File>>({});
  const [importBusy,setImportBusy]=useState(false);
  const [libraryBusy,setLibraryBusy]=useState(false);
  const [selectedSoundId,setSelectedSoundId]=useState<string|null>(null);
  const [sources,setSources]=useState<Source[]>([]);
  const [removedSource,setRemovedSource]=useState<{source:Source;index:number;kept:Segment[];edited:boolean}|null>(null);
  const [music,setMusic]=useState<MusicSource|null>(null);
  const [detached,setDetached]=useState<{track:MusicSource;id:string|null;mix:Pick<EditSettings,'musicStart'|'musicRanges'|'bpm'|'musicVolume'|'voiceSubtitles'>}|null>(null);
  const [settings,setSettings]=useState<EditSettings>({...DEFAULT_SETTINGS});
  const [segments,setSegments]=useState<Segment[]>([]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [selectedSegment,setSelectedSegment]=useState<string|null>(null);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [job,setJob]=useState<'upload'|'analyze'|'export'|'subtitles'|null>(null);
  const subtitleCache=useRef(new Map<string,VoiceSubtitles>());
  const [subtitleProblem,setSubtitleProblem]=useState<{id:string;text:string}|null>(null);
  const [progress,setProgress]=useState<TaskProgress>({progress:0,message:''});
  const [result,setResult]=useState<Result|null>(null);
  const [transport,setTransport]=useState<{serial:number;playing:boolean;endAt:number|null}>({serial:0,playing:false,endAt:null});
  const previewing=transport.playing;
  const [outputPosition,setOutputPosition]=useState(0);
  const positionRef=useRef(0),playingRef=useRef(false),mediaTask=useRef<AbortController|null>(null);
  const [offline,setOffline]=useState(false);
  const [offlineLoading,setOfflineLoading]=useState(false);
  const [offlineMessage,setOfflineMessage]=useState('');
  const [pending,setPending]=useState<Project|null>(null);
  const [dragging,setDragging]=useState(false);
  const [quickOptions,setQuickOptions]=useState(false);
  const [toolsOpen,setToolsOpen]=useState(false);
  const starting=!sources.length&&!pending;
  const hasFootage=!!sources.length;
  useEffect(()=>{
    if(!hasFootage||pending||tab!=='edit')return;
    const frame=requestAnimationFrame(()=>document.querySelector('#desk .preview-panel')?.scrollIntoView({block:'start'}));
    return()=>cancelAnimationFrame(frame);
  },[hasFootage,tab,pending]);
  const [focusMode,setFocusMode]=useState(false);
  useEffect(()=>{if(!sources.length)setFocusMode(false);},[sources.length]);
  const [time,setTime]=useState(0);
  const [editHistory]=useState(()=>createEditHistory({segments:[],settings:{...DEFAULT_SETTINGS}}));
  const [,setHistoryRevision]=useState(0);
  const historyReset=useRef(false),historyReplaying=useRef(false),historySources=useRef('');
  const [draftOffer,setDraftOffer]=useState<EditorDraft|null>(null),[draftRead,setDraftRead]=useState(false);
  const baseline=useRef('');
  const [draftStatus,setDraftStatus]=useState(''),[draftProblem,setDraftProblem]=useState('');
  const abortRef=useRef<AbortController|null>(null);
  const restoredMusicName=useRef<string|null>(null);
  const fileInput=useRef<HTMLInputElement>(null),projectInput=useRef<HTMLInputElement>(null);
  const videoRef=useRef<HTMLVideoElement>(null),audioRef=useRef<HTMLAudioElement>(null),canvasRef=useRef<HTMLCanvasElement>(null);
  const bridgeRef=useRef<HTMLCanvasElement>(null),bridgeGeneration=useRef(0);
  function captureMonitor(){
    ++bridgeGeneration.current;
    const video=videoRef.current,bridge=bridgeRef.current;
    if(!bridge||!bridge.hidden||!video||video.seeking||video.readyState<2||!video.videoWidth)return;
    const scale=Math.min(1,768/Math.max(video.videoWidth,video.videoHeight));
    bridge.width=Math.max(1,Math.round(video.videoWidth*scale));bridge.height=Math.max(1,Math.round(video.videoHeight*scale));
    try{const ctx=bridge.getContext('2d');if(!ctx)return;ctx.drawImage(video,0,0,bridge.width,bridge.height);bridge.hidden=false;}catch{/* Keep live playback if no decoded frame is available. */}
  }
  function revealMonitor(){
    const video=videoRef.current,bridge=bridgeRef.current,token=bridgeGeneration.current;
    if(!video||!bridge||bridge.hidden)return;
    // Leave a paint between seek completion and exposing the newly decoded video surface.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{if(token===bridgeGeneration.current&&video===videoRef.current&&!video.seeking&&video.readyState>=2)bridge.hidden=true;}));
  }
  const [sourceUrls]=useState(()=>createSourceUrlPool());
  const mounted=useRef(true),settingsRef=useRef(settings);settingsRef.current=settings;
  const variant=useRef(0),previewFrame=useRef(0),playSequence=useRef(0);
  const busy=job!==null||importBusy||libraryBusy||archiveBusy||projectBusy;
  function changeTab(next:StudioTab){
    if(busy)return;
    stopPreview();document.querySelector<HTMLVideoElement>('#montage-output video')?.pause();
    setTab(next);history.replaceState(null,'',location.pathname+location.search+tabHash[next]);
    window.scrollTo({top:0,behavior:'instant'});
  }
  useEffect(()=>{const navigate=()=>{if(busy){history.replaceState(null,'',location.pathname+location.search+tabHash[tab]);return;}const next=tabOf(location.hash);if(next!==tab)changeTab(next);};window.addEventListener('hashchange',navigate);return()=>window.removeEventListener('hashchange',navigate);},[busy,tab]);
  const full=settings.keepFullVideo===true;
  const edited=full&&settings.videoCuts===true;
  const timeline=useMemo(()=>full&&!edited?fullVideoSegments(sources):segments,[full,edited,sources,segments]);
  const total=timeline.reduce((sum,item)=>sum+item.duration,0);
  const musicEdit=useMemo(()=>{try{return {ranges:music?audioRanges(music.duration,settings.musicStart,settings.musicRanges):[],issue:''};}catch(e){return {ranges:[],issue:messageOf(e)};}},[music?.duration,settings.musicStart,settings.musicRanges]);
  const subtitleTrack=music&&settings.voiceSubtitles?.soundId===selectedSoundId?settings.voiceSubtitles:undefined;
  const subtitleWords=useMemo(()=>subtitleTrack?mapSubtitleWords(subtitleTrack.words,musicEdit.ranges):[],[subtitleTrack,musicEdit]);
  const musicDuration=audioLength(musicEdit.ranges);
  const holdMusic=full&&total>0&&musicDuration>total;
  const outputTotal=holdMusic?musicDuration:total;
  const previewEnd=Math.min(transport.endAt??outputTotal,outputTotal);
  // A full uncut picture can also need the frame-hold renderer; this is not a saved edit.
  const renderSettings=holdMusic&&!edited?{...settings,videoCuts:true}:settings;
  const introText=settings.introTitle?.look==='heavy'?'':activeIntroText(settings.introTitle);
  const outputShape=getOutputDimensions(settings);
  const sourceFingerprint=sources.map(source=>source.id).sort().join('|');
  const missing=pending?.sources.filter(item=>!sources.some(source=>source.id===item.id))||[];
  const checks=inspectMontage(sources,timeline,music,renderSettings);
  if(missing.length)checks.push({id:'missing-project-sources',kind:'error',message:'Подключи все исходники проекта: '+missing.map(item=>item.name).join(', ')});
  const issues=checks.filter(check=>check.kind!=='info');
  const activeSegment=segments.find(item=>item.id===selectedSegment);
  const previewClock=clamp(outputPosition,0,outputTotal);
  const guides=useMonitorTools(settings.format==='vertical');
  const canStep=full&&!pending&&timeline.length>0;
  const step=(direction:-1|1)=>seekTimeline(stepFrame(positionRef.current,direction,settings.fps,outputTotal));
  const playback=useMemo(()=>edited?continuousFootage(timeline):timeline,[edited,timeline]);
  const locationOnTrack=previewPosition(playback,previewClock,settings.fps);
  const previewIndex=locationOnTrack?.index??0,holdingFrame=locationOnTrack?.hold??false;
  const transportSource=playback[previewIndex]?.sourceId;
  const activeSource=sources.find(item=>item.id===((full||previewing)&&transportSource&&!pending?transportSource:selectedId));
  const validTimeline=!pending&&(full?!(edited?validateEditedVideo:validateFullVideo)(sources,timeline):segments.length>0&&total>=20-1e-6&&total<=30+1e-6&&segments.every(segment=>segment.duration>=1/settings.fps)&&!validateSegments(sources,segments,30));
  const valid=validTimeline&&!checks.some(check=>check.kind==='error');
  function projectText(){return pending?JSON.stringify({...pending,settings,segments:full&&!edited?fullVideoSegments(pending.sources):pending.segments,musicName:music?.name||pending.musicName}):serializeProject(sources,timeline,settings,music?.name||restoredMusicName.current||null);}
  const invalidate=()=>{setResult(current=>{if(current)sourceUrls.revoke(current.url);return null;});};
  function publishPosition(position:number){positionRef.current=position;setOutputPosition(position);}
  function commandPreview(position:number,playing:boolean,endAt:number|null=null){
    const serial=++playSequence.current;
    if((full||playing)&&timeline.length)captureMonitor();
    mediaTask.current?.abort();cancelAnimationFrame(previewFrame.current);
    videoRef.current?.pause();audioRef.current?.pause();playingRef.current=playing;
    publishPosition(position);setTransport({serial,playing,endAt});
  }
  const stopPreview=()=>commandPreview(clamp(positionRef.current,0,outputTotal),false);
  function seekTimeline(position:number,clips=timeline){
    if(busy||pending||!clips.length||!Number.isFinite(position))return;
    const picture=clips.reduce((sum,clip)=>sum+clip.duration,0);
    const at=clamp(position,0,full?Math.max(picture,musicDuration):picture);
    commandPreview(at,false);setSelectedId(clips[previewPosition(clips,at,settings.fps)!.index].sourceId);setSelectedSegment(null);
  }
  function selectSourceForPreview(id:string){
    if(busy)return;
    const index=timeline.findIndex(clip=>clip.sourceId===id);
    if(full&&!pending){if(index<0){setNotice('Все фрагменты этого исходника вырезаны.');return;}seekTimeline(timeline.slice(0,index).reduce((sum,clip)=>sum+clip.duration,0));}
    else {stopPreview();setSelectedId(id);setSelectedSegment(null);}
  }
  function editClip(edit:ClipEdit){
    if(busy||pending||!full)return;
    invalidate();setError('');setNotice('');
    setSegments(edit.segments);setSettings(s=>({...s,videoCuts:true}));
    seekTimeline(edit.position,edit.segments);
  }
  function removeRange(start:number,end:number,{opening=false}={}){
    if(busy||pending||!full)return;
    try{const next=cutVideoRange(timeline,start,end);
      invalidate();setError('');setSegments(next);setSettings(current=>({...current,videoCuts:true}));
      const pictureEnd=next.reduce((sum,clip)=>sum+clip.duration,0);
      const at=Math.min(start,pictureEnd),continues=at<Math.max(pictureEnd,musicDuration)-1e-9;
      commandPreview(at,continues&&!opening);setSelectedSegment(null);
      setNotice(opening?'Начало видеодорожки вырезано. Музыка и озвучка не сдвинулись.':at>=pictureEnd-1e-9&&continues?'Конец видео вырезан. Озвучка доигрывает поверх последнего кадра.':continues?'Фрагмент вырезан. Смотрим монтаж со склейки. Музыка не изменилась.':'Конец вырезан. На экране последний оставшийся кадр.');
    }catch(error){setError(messageOf(error));}
  }
  function keepRange(start:number,end:number){
    if(busy||pending||!full)return;
    try{
      const next=keepVideoRange(timeline,start,end);
      commandPreview(0,false);invalidate();setError('');setSegments(next);
      setSettings(s=>({...s,videoCuts:true}));setSelectedId(next[0].sourceId);setSelectedSegment(null);
      setNotice('Оставлен выделенный фрагмент видео. Музыка и озвучка не изменились.');
    }catch(error){setError(messageOf(error));}
  }
  function removeMusicRange(start:number,end:number,{preview=true}={}){
    if(busy||pending||!full||!music)return;
    try{const next=cutAudioRange(musicEdit.ranges,start,end);
      invalidate();setError('');setSettings(s=>({...s,musicRanges:next}));
      const length=Math.max(total,audioLength(next));
      commandPreview(Math.min(preview?start:positionRef.current,length),preview&&start<length);
      setNotice(preview?'Вырезано только из звука. Видео не изменилось.':'Звук обрезан по концу видео. Видеодорожка не изменилась.');
    }catch(e){setError(messageOf(e));}
  }
  function useConnectedFootage(){
    if(!pending||busy||!sources.length)return;
    // The current draft will switch to the connected files. Keep the original edit decisions as a portable project first.
    saveProject();commandPreview(0,false);invalidate();historyReset.current=true;
    const savedIds=new Set(pending.sources.map(s=>s.id));
    const kept=sources.flatMap(s=>savedIds.has(s.id)?pending.segments.filter(c=>c.sourceId===s.id):fullVideoSegments([s]));
    const useCuts=edited&&kept.length>0&&!validateEditedVideo(sources,kept,3010);
    setSegments(useCuts?kept:[]);setSettings(s=>({...s,keepFullVideo:true,videoCuts:useCuts}));
    setPending(null);setRemovedSource(null);setSelectedSegment(null);setSelectedId((useCuts?kept[0].sourceId:sources[0].id));setError('');
    setNotice('Можно монтировать открытые видео. Предыдущий проект сохранён в JSON.');
  }
  function updateSettings(patch:Partial<EditSettings>){if(!isLivePreviewPatch(patch,settings))stopPreview();invalidate();setSettings(current=>({...current,...patch}));}
  function travelHistory(direction:'undo'|'redo'){
    if(busy)return;const snapshot=editHistory[direction]();if(!snapshot)return;
    historyReplaying.current=true;stopPreview();invalidate();setSettings(snapshot.settings);setSegments(snapshot.segments);
    const order=snapshot.sourceOrder;
    if(order&&order.some((id,i)=>sources[i]?.id!==id))setSources([...sources].sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)));
    setSelectedSegment(snapshot.segments[0]?.id||null);if(snapshot.segments[0])setSelectedId(snapshot.segments[0].sourceId);
    setHistoryRevision(value=>value+1);
  }
  useEffect(()=>{
    if(busy)return;const snapshot={segments,settings,sourceOrder:sources.map(s=>s.id)};
    if(historyReset.current||historySources.current!==sourceFingerprint){editHistory.reset(snapshot);historyReset.current=false;historyReplaying.current=false;historySources.current=sourceFingerprint;setHistoryRevision(value=>value+1);return;}
    if(historyReplaying.current){historyReplaying.current=false;return;}
    if(editHistory.push(snapshot))setHistoryRevision(value=>value+1);
  },[segments,settings,busy,sources,sourceFingerprint,editHistory]);
  useEffect(()=>{
    let alive=true;
    async function inspect(){
      try{
        const draft=readDraft(),link=draft?.linked;
        if(link?.unchanged){
          const entries=await listLocalProjects().catch(()=>[]);
          if(entries.some(item=>item.id===link.id&&item.revision===link.revision))return;
        }
        if(alive)setDraftOffer(draft);
      }catch(error){if(alive)setDraftProblem(messageOf(error));}
      finally{if(alive)setDraftRead(true);}
    }
    void inspect();return()=>{alive=false;};
  },[]);
  useEffect(()=>{
    if(!draftRead||draftOffer||busy||(!sources.length&&!pending))return;
    const save=()=>{try{
      const text=projectText();
      const linked=activeProject?{id:activeProject.id,revision:activeProject.revision,position:positionRef.current,
        unchanged:baseline.current===JSON.stringify(parseProject(text))}:undefined;
      writeDraft(text,selectedSoundId,linked);
      setDraftStatus(linked?.unchanged?'Проект сохранён с файлами':linked?'Правки в черновике · проект не обновлён':'Черновик сохранён на устройстве');setDraftProblem('');
    }catch(error){setDraftProblem(messageOf(error));}};
    const timer=setTimeout(save,700);window.addEventListener('pagehide',save);
    return()=>{clearTimeout(timer);window.removeEventListener('pagehide',save);};
  },[draftRead,draftOffer,busy,sources,timeline,settings,music?.name,selectedSoundId,pending,full,activeProject]);
  useEffect(()=>{
    const key=(event:KeyboardEvent)=>{
      if(tab!=='edit'||busy||event.defaultPrevented||event.altKey||document.querySelector('dialog[open]'))return;
      if(event.code==='Escape'&&focusMode&&!document.fullscreenElement){setFocusMode(false);return;}
      const target=event.target instanceof Element?event.target:null;
      if((event.ctrlKey||event.metaKey)&&event.code==='KeyS'){event.preventDefault();if(sources.length||pending)showProjects('save');else setNotice('Сначала добавь видео, затем можно сохранить проект.');return;}
      if((event.ctrlKey||event.metaKey)&&event.code==='KeyO'){event.preventDefault();fileInput.current?.click();return;}
      if((event.ctrlKey||event.metaKey)&&event.code==='Enter'){event.preventDefault();void doExport();return;}
      if(target?.closest('input,textarea,select,[contenteditable]'))return;
      if((event.ctrlKey||event.metaKey)&&(event.code==='KeyZ'||event.code==='KeyY')){event.preventDefault();travelHistory(event.code==='KeyY'||event.shiftKey?'redo':'undo');return;}
      if(event.ctrlKey||event.metaKey)return;
      if(event.code==='KeyK'&&!full){event.preventDefault();markMoment();}
      else if(event.code==='Space'){if(target?.closest('button,summary,video,audio'))return;const video=videoRef.current;if(!video)return;event.preventDefault();if(full||previewing)void playMontage();else if(video.paused)void video.play().catch(()=>setNotice('Нажми кнопку воспроизведения на видео.'));else video.pause();}
      else if(event.code==='ArrowLeft'||event.code==='ArrowRight'){if(target?.closest('button,summary,video,audio'))return;const video=videoRef.current;if(!video||!Number.isFinite(video.duration))return;event.preventDefault();if(event.shiftKey&&canStep){step(event.code==='ArrowRight'?1:-1);return;}const delta=event.code==='ArrowRight'?5:-5;if(full)seekTimeline(clamp(previewClock+delta,0,outputTotal));else video.currentTime=clamp(video.currentTime+delta,0,video.duration);}
    };window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  });
  useEffect(()=>{
    const hasFiles=(event:DragEvent)=>Array.from(event.dataTransfer?.types||[]).includes('Files');
    const over=(event:DragEvent)=>{if(hasFiles(event))event.preventDefault();};
    const drop=(event:DragEvent)=>{if(!hasFiles(event))return;const handled=event.defaultPrevented;event.preventDefault();if(handled||busy)return;const files=Array.from(event.dataTransfer?.files||[]);if(tab==='videos'||tab==='auto')return;if(tab==='edit'&&files.length===1&&/\.json$/i.test(files[0].name)){void loadProject(files[0]);return;}if(tab==='edit'&&files.length&&files.every(file=>file.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)))void addFiles(files);else setNotice('Видео можно перетащить в редактор. Аудио добавляй через «Добавить звуки» — файлы останутся в твоей библиотеке.');};
    window.addEventListener('dragover',over);window.addEventListener('drop',drop);return()=>{window.removeEventListener('dragover',over);window.removeEventListener('drop',drop);};
  });
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;abortRef.current?.abort();sourceUrls.clear();cancelEncoder();};},[sourceUrls]);
  useEffect(()=>{const before=(event:BeforeUnloadEvent)=>{if(busy||autoJob||filmJob){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[busy,!!autoJob,!!filmJob]);
  useEffect(()=>announce('editor',()=>job==='export'),[job]);
  useEffect(()=>{if(!('serviceWorker' in navigator))return;navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL).then(reg=>setOffline(Boolean(reg?.active))).catch(()=>{});const listener=(event:MessageEvent)=>{if(event.data?.type==='offline-progress')setOfflineMessage(event.data.done===event.data.total?'Офлайн-копия готова. Для новых ссылок Kuaishou всё равно нужен интернет.':`Сохраняю приложение: ${event.data.done} из ${event.data.total} файлов`);};navigator.serviceWorker.addEventListener('message',listener);return()=>navigator.serviceWorker.removeEventListener('message',listener);},[]);

  function applyConnectedSources(accepted:Source[],returning?:{id:string;kept:Segment[]}){
    const recovery=pending?reconcileProjectSources(accepted,pending):null,next=recovery?.sources||accepted;
    setSources(next);
    if(recovery?.issue)setError(recovery.issue);
    if(recovery?.complete){setSegments(pending!.segments);setPending(null);setNotice('Исходники проекта подключены. Монтаж восстановлен.');}
    else if(!pending&&edited){setSegments(current=>joinSources(sources,next,current,s=>returning?.id===s.id?returning.kept:fullVideoSegments([s])));}
    return next;
  }
  async function addFiles(files:FileList|File[]|null){
    if(!files||job!==null||libraryBusy)return;
    stopPreview();setError('');setNotice('');setJob('upload');
    const controller=new AbortController();abortRef.current=controller;
    const accepted=[...sources],failures:string[]=[];
    const incoming=Array.from(files);
    setProgress({progress:0,message:'Проверяю видео…'});
    try{
      for(let index=0;index<incoming.length;index++){
        if(controller.signal.aborted)break;
        const file=incoming[index];let id=sourceKey(file);
        if(accepted.length>=10){failures.push('Можно добавить максимум 10 записей.');break;}
        if(accepted.some(source=>source.id===id))continue;
        if(file.size>1.5*1024**3){failures.push(`${file.name}: больше 1,5 ГБ. Нужен файл меньшего размера, без сокращения длительности.`);continue;}
        if(!file.size||(!file.type.startsWith('video/')&&!/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name))){failures.push(`${file.name}: нужен видеофайл.`);continue;}
        setProgress({progress:index/incoming.length,message:`Читаю ${file.name}`});
        let url:string|undefined;
        try{
          const meta=await getVideoMetadata(file,controller.signal);
          if(meta.duration>301)throw new Error('запись длиннее 5 минут; полная обработка такой длительности пока не поддерживается. Видео не обрезано.');
          if(meta.duration<.2)throw new Error('запись слишком короткая.');
          if(controller.signal.aborted||!mounted.current)break;
          const restored=pending?findSavedSource(pending.sources,file,id,meta.duration,new Set(accepted.map(source=>source.id))):undefined;
          if(restored)id=restored.id;
          if(accepted.some(source=>source.id===id))continue;
          const prepared=await prepareSourcePreview(file,controller.signal,sourceUrls,thumbnail);url=prepared.url;
          if(controller.signal.aborted||!mounted.current)throw new DOMException('Отменено','AbortError');
          const image=prepared.image;
          accepted.push({id,file,url,name:file.name,...meta,candidates:restored?.candidates||[],analyzed:Boolean(restored?.candidates.length),audioAvailable:null,thumbnail:image});
          url=undefined;
        }catch(error){if(url)sourceUrls.revoke(url);if(controller.signal.aborted||!mounted.current)break;failures.push(`${file.name}: ${messageOf(error)}`);}
      }
      if(!mounted.current)return;
      if(accepted.length===sources.length){
        if(failures.length)setError(failures.join(' '));
        else if(incoming.length&&!controller.signal.aborted)setNotice('Эти записи уже в проекте.');
        return false;
      }
      const connected=applyConnectedSources(accepted);if(!selectedId&&connected.length)setSelectedId(connected[0].id);
      invalidate();if(failures.length)setError(failures.join(' '));
      if(!sources.length&&tab==='edit')window.scrollTo({top:0,behavior:'instant'});
      return !controller.signal.aborted&&incoming.every(file=>connected.some(s=>s.file===file||s.id===sourceKey(file)));
    }finally{if(mounted.current){setJob(null);abortRef.current=null;if(fileInput.current)fileInput.current.value='';}}
  }
  function moveSource(index:number,delta:-1|1){
    if(busy||pending||!full)return;
    const next=reorderSources(sources,timeline,index,delta);
    if(!next)return;
    commandPreview(next.position,false);invalidate();setSources(next.sources);
    setSelectedId(sources[index].id);setSelectedSegment(null);
    if(edited)setSegments(next.segments);
  }
  async function useArchiveVideo(file:File){
    if(pending)throw new Error('Сначала подключи недостающие исходники проекта во вкладке «Видео».');
    if(sources.length>=10)throw new Error('В проекте уже 10 записей. Убери одну и повтори.');
    if(sources.some(s=>s.id===sourceKey(file)))throw new Error('Эта запись уже в проекте. Открой вкладку «Видео».');
    if(!await addFiles([file]))throw new Error('Не удалось подключить запись. Проверь формат и длительность видео.');
    if(full)commandPreview(total,false);
    setSelectedId(sourceKey(file));setTab('edit');history.replaceState(null,'',location.pathname+location.search);
    window.scrollTo({top:0,behavior:'instant'});
  }
  function removeSource(id:string){if(busy)return;stopPreview();const index=sources.findIndex(item=>item.id===id),source=sources[index];if(!source)return;sourceUrls.revoke(source.url);setRemovedSource({source:{...source,url:''},index,kept:timeline.filter(c=>c.sourceId===id),edited});setSources(items=>items.filter(item=>item.id!==id));setSegments(items=>items.filter(item=>item.sourceId!==id));if(!pending&&sources.length===1){setSettings(current=>({...current,videoCuts:false}));setActiveProject(null);}if(selectedId===id)setSelectedId(sources.find(item=>item.id!==id)?.id||null);invalidate();}
  function restoreRemovedSource(){
    if(busy||!removedSource||sources.length>=10||sources.some(source=>source.id===removedSource.source.id))return;
    const restored={...removedSource.source,url:sourceUrls.create(removedSource.source.file)},next=[...sources];next.splice(Math.min(removedSource.index,next.length),0,restored);
    stopPreview();invalidate();applyConnectedSources(next,{id:restored.id,kept:removedSource.kept});if(!pending&&!edited&&removedSource.edited){setSegments(next.flatMap(s=>s.id===restored.id?removedSource.kept:fullVideoSegments([s])));setSettings(current=>({...current,videoCuts:true}));}setSelectedId(restored.id);setRemovedSource(null);if(!pending)setNotice('Видео возвращено.');
  }
  function useSavedSound(file:File,sound:SavedSound){
    if(job!==null||importBusy)return;attachSound(file,sound);
  }
  function addSoundLayer(sound:SavedSound){
    if(busy)return;
    const layers=settings.soundLayers??[];
    if(sound.id===selectedSoundId||layers.some(layer=>layer.soundId===sound.id))return;
    if(layers.length>=3){setNotice('Уже наложено три звука. Убери один, чтобы добавить другой.');return;}
    updateSettings({soundLayers:[...layers,{soundId:sound.id,name:sound.name,start:0,volume:.3}]});
    setNotice(`Наложен звук «${sound.name}». Начало и громкость — в разделе «Громкость дорожек».`);
  }
  function rememberSubtitles(track:VoiceSubtitles){
    const cache=subtitleCache.current;cache.delete(track.soundId);cache.set(track.soundId,track);
    if(cache.size>8)cache.delete(cache.keys().next().value!);
  }
  async function toggleSubtitles(regenerate=false){
    if(busy||!music||!selectedSoundId)return;
    setSubtitleProblem(null);
    if(!regenerate){
      if(subtitleTrack){rememberSubtitles(subtitleTrack);updateSettings({voiceSubtitles:undefined});return;}
      const cached=subtitleCache.current.get(selectedSoundId);
      if(cached){updateSettings({voiceSubtitles:cached});return;}
    }
    // Keep the previous words, including manual corrections, until recognition succeeds.
    const controller=new AbortController();abortRef.current=controller;
    stopPreview();setJob('subtitles');setProgress({progress:0,message:'Готовлю распознавание…'});
    try{
      const {transcribeVoice}=await import('./transcribe');
      const words=await transcribeVoice(music.file,controller.signal,message=>{if(!controller.signal.aborted)setProgress({progress:0,message});});
      if(controller.signal.aborted)return;
      if(!words.length)throw new Error('Не удалось разобрать речь. Проверь, что выбрана озвучка, а не музыка.');
      const track=createRecognizedSubtitles(selectedSoundId,words,subtitleTrack??subtitleCache.current.get(selectedSoundId),readSubtitleDictionary());
      rememberSubtitles(track);updateSettings({voiceSubtitles:track});
    }catch(e){if(!controller.signal.aborted)setSubtitleProblem({id:selectedSoundId,text:messageOf(e)});}
    finally{if(mounted.current){setJob(null);abortRef.current=null;}}
  }
  function updateSubtitleTrack(track:VoiceSubtitles){
    if(busy||!subtitleTrack||track===subtitleTrack||track.soundId!==selectedSoundId)return;
    rememberSubtitles(track);updateSettings({voiceSubtitles:track});
  }
  function detachSound(){
    if(!music||busy||pending)return;
    commandPreview(Math.min(positionRef.current,total),false);invalidate();
    setDetached({track:music,id:selectedSoundId,mix:{voiceSubtitles:subtitleTrack,musicStart:settings.musicStart,musicRanges:settings.musicRanges,bpm:settings.bpm,musicVolume:settings.musicVolume}});
    sourceUrls.revoke(music.url);setMusic(null);setSelectedSoundId(null);restoredMusicName.current=null;historyReset.current=true;
    const audio=audioRef.current;if(audio){audio.pause();audio.removeAttribute('src');audio.load();}
    setSettings(s=>({...s,voiceSubtitles:undefined,bpm:null,musicStart:0,musicRanges:undefined}));setNotice('Звук убран из ролика. Файл остался в «Твоих звуках».');
  }
  function restoreDetached(){
    if(!detached||music||busy||pending)return;
    stopPreview();invalidate();historyReset.current=true;setMusic({...detached.track,url:sourceUrls.create(detached.track.file)});setSelectedSoundId(detached.id);setSettings(s=>({...s,...detached.mix}));setDetached(null);setNotice('Звук возвращён в ролик.');
  }
  function attachSound(file:File,sound:SavedSound,restore?:boolean){
    const restoring=restore===true||restoredMusicName.current===sound.name||restoredMusicName.current===sound.fileName;
    if(restoring&&settingsRef.current.musicRanges){try{audioRanges(sound.duration,settingsRef.current.musicStart,settingsRef.current.musicRanges);}catch{setError('Этот звук не подходит к сохранённым вырезкам. Подключи исходный аудиофайл.');return;}}
    historyReset.current=true;stopPreview();setError('');
    setDetached(null);const url=sourceUrls.create(file);if(music)sourceUrls.revoke(music.url);
    setMusic({file,url,name:sound.name,duration:sound.duration,analysis:null});setSelectedSoundId(sound.id);
    setSettings(current=>({...current,soundLayers:current.soundLayers?.filter(layer=>layer.soundId!==sound.id),voiceSubtitles:current.voiceSubtitles?.soundId===sound.id?current.voiceSubtitles:undefined,musicStart:restoring?Math.min(current.musicStart,Math.max(0,sound.duration-.1)):0,musicRanges:restoring?current.musicRanges:undefined,bpm:restoring?current.bpm:null}));
    restoredMusicName.current=null;invalidate();setNotice(restoring?'Звук проекта подключён. Начало трека и BPM сохранены.':'Звук выбран. Его можно использовать в любом следующем ролике.');
  }
  async function autoPlan(reanalyze=false,exportAfter=false){
    if(busy||!sources.length)return;if(full){if(exportAfter)await doExport();return;}stopPreview();invalidate();setError('');setNotice('');setJob('analyze');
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
      const plan=strongOpening(planMontage(working,nextSettings,{variant:variant.current++}));
      setSegments(plan);setSelectedSegment(plan[0]?.id||null);if(plan.length)setSelectedId(plan[0].sourceId);
      const fallback=plan.some(segment=>segment.reason==='fallback');
      setNotice(fallback?'Подборка готова, но часть моментов — черновой выбор. Проверь их: звук и движение не доказывают килл.':'Подборка готова. Первый фрагмент выбран по отметкам или оценке активности, не по распознаванию киллов.');
      if(exportAfter)await encodeMontage(working,plan,nextSettings,controller);
    }catch(error){if(controller.signal.aborted)setNotice(exportAfter?'Сборка черновика остановлена. Записи и подборка остались.':'Подбор остановлен. Уже прочитанные записи остались.');else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;}
  }
  function markMoment(){
    if(full||!activeSource||busy||previewing)return;
    const time=videoRef.current?.currentTime||0;
    if(activeSource.candidates.filter(item=>item.reason==='manual').length>=100){setNotice('На одной записи достаточно до 100 отметок. Удали лишние отметки ниже.');return;}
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
  async function encodeMontage(videos:Source[],clips:Segment[],options:EditSettings,controller:AbortController){
    const other=occupied('editor');if(other)throw new Error(other);
    setJob('export');setProgress({progress:0,message:'Готовлю MP4…'});
    requestAnimationFrame(()=>document.querySelector('#edit-panel .task-panel')?.scrollIntoView({block:'nearest'}));
    const soundLayers=await Promise.all((options.soundLayers??[]).map(async layer=>{
      try{return {...layer,file:projectLayers[layer.soundId]??await loadSound(layer.soundId)};}
      catch{throw new Error(`Не удалось открыть наложенный звук «${layer.name}». Верни файл в «Твои звуки» или убери его из наложения.`);}
    }));
    controller.signal.throwIfAborted();
    const output=await exportVideo({sources:videos,segments:clips,music,soundLayers,subtitles:subtitleWords,settings:options,signal:controller.signal,onProgress:setProgress});
    if(controller.signal.aborted)return;
    const name=exportFileName(videos.map(source=>source.name),options);
    setProgress({progress:1,message:'Сохраняю в «Мои видео»…'});
    let archiveIssue:string|undefined;
    try{await saveVideo(output.blob,name,output.duration);}catch(error){archiveIssue=messageOf(error);}
    if(!mounted.current||controller.signal.aborted)return;
    const url=sourceUrls.create(output.blob);
    setResult({url,name,size:output.blob.size,duration:output.duration,width:output.width,height:output.height,fps:options.fps,hasLogo:(options.logoOpacity||0)>0,archiveIssue});
    const link=document.createElement('a');
    link.href=url;link.download=name;link.click();
    setNotice(archiveIssue?'MP4 готов, но копия в «Мои видео» не сохранилась.':'MP4 готов и добавлен в «Мои видео».');
    requestAnimationFrame(()=>document.getElementById('montage-output')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'}));
  }
  async function doExport(){
    if(busy||!valid)return;
    stopPreview();setError('');setNotice('');invalidate();const controller=new AbortController();abortRef.current=controller;
    try{await encodeMontage(sources,playback,renderSettings,controller);}catch(error){if(controller.signal.aborted)setNotice('Экспорт остановлен. Можно попробовать быстрый пресет 720p / 30 fps.');else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;}
  }
  function cancel(){abortRef.current?.abort();if(job==='export')cancelEncoder();setProgress(current=>({...current,message:'Останавливаю…'}));}
  function previewRange(start:number,end:number){
    if(busy||pending||!timeline.length||start<0||end>outputTotal||end<=start)return;
    if(transport.playing&&transport.endAt!==null){stopPreview();return;}
    setError('');setSelectedSegment(null);commandPreview(start,true,end);
    videoRef.current?.closest('.preview-stage')?.scrollIntoView({block:'nearest'});
  }
  function playMontage(fromStart=false,endAt:number|null=null){
    if(busy||pending||!timeline.length)return;
    if(!fromStart&&playingRef.current){stopPreview();return;}
    setError('');setSelectedSegment(null);
    commandPreview(fromStart||positionRef.current>=outputTotal?0:positionRef.current,true,endAt);
    if(fromStart)videoRef.current?.closest('.preview-stage')?.scrollIntoView({block:'nearest'});
  }
  const voiceMaster=useRef(false),lastPaint=useRef(0);
  function sampleOutput(time:number){
    const before=previewPosition(playback,positionRef.current,settings.fps);
    const next=previewPosition(playback,time,settings.fps);
    const seam=before?.index!==next?.index||before?.hold!==next?.hold;
    if(seam){captureMonitor();videoRef.current?.pause();}
    positionRef.current=time;
    const now=performance.now();
    if(seam||now-lastPaint.current>=65){lastPaint.current=now;setOutputPosition(time);}
  }
  // Voice owns the output clock for its entire retained range. Picture changes,
  // video buffering and decoder seeks must never cancel this transaction.
  useEffect(()=>{
    if(!previewing||pending||tab!=='edit'||transport.serial!==playSequence.current)return;
    const controller=new AbortController(),{signal}=controller;
    mediaTask.current=controller;
    const live=()=>!signal.aborted&&transport.serial===playSequence.current;
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&live())stopPreview();},{signal});
    const audio=audioRef.current,at=positionRef.current;
    const first=audioPoint(musicEdit.ranges,at);
    if(audio&&music&&first){
      voiceMaster.current=true;
      if(audio.getAttribute('src')!==music.url)audio.src=music.url;
      audio.volume=settingsRef.current.musicVolume;audio.loop=false;
      let index=first.index,offset=first.offset;
      const startRange=async(sourceTime:number)=>{
        try{
          await waitForMedia(audio,'loadedmetadata',()=>audio.readyState>=1,signal);
          if(!live())return;
          if(audio.seeking||Math.abs(audio.currentTime-sourceTime)>.001)
            await waitForMedia(audio,'seeked',()=>!audio.seeking,signal,()=>{audio.currentTime=sourceTime;});
          if(!live())return;
          await audio.play();if(live())tick();
        }catch{if(live()){audio.pause();voiceMaster.current=false;setNotice('Браузер не включил музыку в предпросмотре. Экспорт всё равно использует её.');if(positionRef.current>=total)stopPreview();}}
      };
      const tick=()=>{
        if(!live())return;
        const range=musicEdit.ranges[index];
        const local=audio.ended?range.duration:clamp(audio.currentTime-range.start,0,range.duration);
        const pos=Math.max(positionRef.current,offset+local);
        if(pos>=previewEnd){commandPreview(previewEnd,false);return;}
        sampleOutput(pos);
        if(local>=range.duration){
          offset+=range.duration;index++;
          if(index>=musicEdit.ranges.length){audio.pause();voiceMaster.current=false;return;}
          void startRange(musicEdit.ranges[index].start);return;
        }
        previewFrame.current=requestAnimationFrame(tick);
      };
      void startRange(first.sourceTime);
    }
    return()=>{controller.abort();cancelAnimationFrame(previewFrame.current);audio?.pause();voiceMaster.current=false;};
  },[transport,timeline,pending,tab,previewEnd,total,music?.url,musicEdit,settings.fps]);
  // Picture follows the output clock. Only this decoder transaction is replaced
  // on a picture seam. Without a voice track, the picture drives output instead.
  useEffect(()=>{
    if(transport.serial!==playSequence.current||pending||tab!=='edit'||(!full&&!previewing))return;
    const at=clamp(positionRef.current,0,outputTotal);
    if(at!==positionRef.current)publishPosition(at);
    const point=previewPosition(playback,at,settings.fps),video=videoRef.current;
    if(!video||!point||point.index!==previewIndex||point.hold!==holdingFrame)return;
    const segment=playback[point.index],controller=new AbortController(),{signal}=controller;
    const target=()=>previewPosition(playback,positionRef.current,settings.fps);
    const live=()=>{const p=target();return !signal.aborted&&transport.serial===playSequence.current&&p?.index===point.index&&p.hold===point.hold;};
    setSelectedId(segment.sourceId);
    let frame=0,brakeUntil:number|null=null;
    const tick=()=>{
      if(!live())return;
      const end=segment.start+segment.duration,remaining=end-video.currentTime;
      if(brakeUntil===null&&((end<video.duration-.001&&remaining<=Math.max(2/settings.fps,.06))||video.ended||remaining<=.001)){
        video.pause();brakeUntil=performance.now()+Math.max(0,remaining)*1000;
      }
      if(!voiceMaster.current){
        const pos=brakeUntil===null?point.offset+video.currentTime-segment.start:point.end-Math.max(0,brakeUntil-performance.now())/1000;
        const next=clamp(pos,positionRef.current,point.end);
        if(next>=previewEnd){commandPreview(previewEnd,false);return;}
        if(next>=total&&total<outputTotal){commandPreview(next,false);return;}
        sampleOutput(next);
      }else if(brakeUntil===null){
        const drift=target()!.sourceTime-video.currentTime;
        if(Math.abs(drift)>.4){void prepare();return;}
        const rate=Math.abs(drift)<.04?1:clamp(1+drift*.75,.9,1.1);
        if(Math.abs(video.playbackRate-rate)>.01||rate===1&&video.playbackRate!==1)video.playbackRate=rate;
      }
      frame=requestAnimationFrame(tick);
    };
    async function prepare(){
      try{
        await waitForMedia(video!,'loadedmetadata',()=>video!.readyState>=1,signal);
        if(!live())return;
        const sourceTime=target()!.sourceTime;
        if(video!.seeking||Math.abs(video!.currentTime-sourceTime)>.001){
          captureMonitor();video!.pause();
          await waitForMedia(video!,'seeked',()=>!video!.seeking,signal,()=>{video!.currentTime=sourceTime;});
        }
        await waitForMedia(video!,'loadeddata',()=>!video!.seeking&&video!.readyState>=2,signal);
        if(!live())return;
        revealMonitor();
        if(!previewing||point!.hold)return;
        video!.volume=settingsRef.current.gameVolume;
        await video!.play();if(live())tick();
      }catch{if(live()){setError('Предпросмотр не запустился. Попробуй ещё раз или проверь исходник.');if(previewing)stopPreview();}}
    }
    void prepare();
    return()=>{controller.abort();cancelAnimationFrame(frame);video.pause();video.playbackRate=1;};
  },[transport,timeline,activeSource?.url,pending,tab,previewIndex,holdingFrame,outputTotal,previewEnd,total,settings.fps,full]);
  useEffect(()=>{if(previewing||full)return;const video=videoRef.current;if(video&&activeSegment&&activeSegment.sourceId===selectedId){const seek=()=>{video.currentTime=activeSegment.start;};if(video.readyState>=1)seek();else{video.addEventListener('loadedmetadata',seek,{once:true});return()=>video.removeEventListener('loadedmetadata',seek);}}},[selectedId,selectedSegment,activeSegment?.start,activeSegment?.sourceId,previewing]);
  useEffect(()=>{if(videoRef.current)videoRef.current.volume=settings.gameVolume;if(audioRef.current)audioRef.current.volume=settings.musicVolume;},[settings.gameVolume,settings.musicVolume,activeSource?.id]);
  function drawBackdrop(){
    const video=videoRef.current,canvas=canvasRef.current;if(settings.fit!=='blur'||!video||!canvas||!video.videoWidth||video.readyState<2)return;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    const cut=video.videoHeight*(settings.cutTop??0),seen=video.videoHeight*(1-(settings.cutBottom??0))-cut,scale=Math.max((canvas.width+64)/video.videoWidth,(canvas.height+64)/seen);
    ctx.filter='blur(16px)';ctx.drawImage(video,0,cut,video.videoWidth,seen,(canvas.width-video.videoWidth*scale)/2,(canvas.height-seen*scale)/2,video.videoWidth*scale,seen*scale);
  }
  useEffect(()=>{
    const video=videoRef.current;if(!video||settings.fit!=='blur')return;let frame=0,last=0,decodedFrame:number|undefined;
    const tick=(now:number)=>{if(now-last>65||video.paused){drawBackdrop();last=now;}if(!video.paused)frame=requestAnimationFrame(tick);};
    const start=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(tick);};
    const events=['play','loadeddata','canplay','seeked','resize'];events.forEach(event=>video.addEventListener(event,start));
    if(typeof video.requestVideoFrameCallback==='function')decodedFrame=video.requestVideoFrameCallback(start);
    start();return()=>{cancelAnimationFrame(frame);if(decodedFrame!==undefined)video.cancelVideoFrameCallback(decodedFrame);events.forEach(event=>video.removeEventListener(event,start));};
  },[activeSource?.id,settings.fit,settings.format,settings.cutTop,settings.cutBottom]);
  function openBackups(){if(busy)return;changeTab('edit');requestAnimationFrame(()=>{const details=document.querySelector<HTMLDetailsElement>('.workspace-help');if(details){details.open=true;details.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}});}
  async function installOffline(){if(!('serviceWorker' in navigator)){setOfflineMessage('Офлайн-режим недоступен в этом браузере. Скачай исходники и запускай локально.');return;}setOfflineLoading(true);setOfflineMessage('Сохраняю приложение и локальный видеодвижок…');try{const reg=await navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js',{scope:import.meta.env.BASE_URL});await reg.update();await Promise.race([new Promise<void>((resolve,reject)=>{if(reg.active&&!reg.installing&&!reg.waiting){resolve();return;}const worker=reg.installing||reg.waiting;if(!worker){reject(new Error('Установка офлайн-версии не началась.'));return;}worker.addEventListener('statechange',()=>{if(worker.state==='activated')resolve();else if(worker.state==='redundant')reject(new Error('Офлайн-версия не сохранилась. Проверь свободное место и интернет.'));});}),new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('Загрузка офлайн-версии заняла слишком долго. Попробуй ещё раз при стабильном интернете.')),180000))]);setOffline(true);setOfflineMessage('Приложение сохранено в этом браузере. Браузер может очистить кэш — держи и копию исходников.');if(navigator.storage?.persist)void navigator.storage.persist();}catch(error){setOfflineMessage('Офлайн-копия не сохранена. '+messageOf(error));}finally{setOfflineLoading(false);}}
  function saveProject(){const blob=new Blob([projectText()],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='hitori-cut-project.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice('Проект сохранён. JSON содержит настройки и таймкоды, не сами видео и звуки. Библиотека звуков остаётся в этом браузере; сохрани исходники отдельно.');}
  function showProjects(mode:ShelfMode){
    if(busy)return;
    stopPreview();document.querySelector<HTMLVideoElement>('#montage-output video')?.pause();setShelf(mode);
  }
  async function storeSnapshot(name:string,replace?:LocalProjectInfo){
    if(busy||pending||!sources.length)throw new Error('Сначала подключи исходники.');
    setProjectBusy(true);
    try{
      const layers:Record<string,File>={};
      for(const {soundId,name} of settings.soundLayers??[]){
        try{layers[soundId]=projectLayers[soundId]??await loadSound(soundId);}
        catch{throw new Error(`Не удалось подключить звук «${name}». Верни его в библиотеку или убери слой.`);}
      }
      const json=projectText();
      const info=await saveLocalProject({name,replace,cover:sources.find(s=>s.id===timeline[0]?.sourceId)?.thumbnail,json,position:previewClock,
        videos:sources.map(s=>s.file),music:music?{file:music.file,id:selectedSoundId,duration:music.duration}:null,layers});
      baseline.current=JSON.stringify(parseProject(json));
      setActiveProject(info);setNotice(`«${info.name}» сохранён с файлами. Новые изменения можно записать через «Сохранить проект».`);
      return info;
    }finally{setProjectBusy(false);}
  }
  async function openSnapshot(info:Pick<LocalProjectInfo,'id'>,draft?:EditorDraft,kept=false){
    if(busy)return false;
    if(!draft&&!kept&&(sources.length||pending||music)&&!window.confirm('Открыть сохранённый проект вместо текущего монтажа? Изменения после последнего сохранения будут потеряны.'))return false;
    stopPreview();setProjectBusy(true);
    const temp:string[]=[],controller=new AbortController();abortRef.current=controller;
    try{
      const original=await readLocalProject(info.id);
      const saved=draft?relinkDraft(original,draft):original;
      if(!saved)return false;
      const {project}=saved;
      const loaded:Source[]=[];
      for(const [index,file] of saved.videos.entries()){
        const source=project.sources[index],meta=await getVideoMetadata(file,controller.signal);
        if(Math.abs(meta.duration-source.duration)>.05)throw new Error('Длительность сохранённой записи изменилась. Монтаж не заменён.');
        const {url,image}=await prepareSourcePreview(file,controller.signal,sourceUrls,thumbnail);temp.push(url);
        loaded.push({...source,file,url,width:meta.width,height:meta.height,thumbnail:image,analyzed:!!source.candidates.length,audioAvailable:null});
      }
      const track=saved.music?{file:saved.music.file,url:sourceUrls.create(saved.music.file),duration:saved.music.duration,name:project.musicName!,analysis:null}:null;
      if(track)temp.push(track.url);
      controller.signal.throwIfAborted();
      // Prepare every new URL before releasing any live media. Failure leaves the desk intact.
      const picture=project.segments.reduce((n,c)=>n+c.duration,0);
      const sound=track?audioLength(audioRanges(track.duration,project.settings.musicStart,project.settings.musicRanges)):0;
      const position=Math.min(saved.position,Math.max(picture,sound));
      commandPreview(position,false);invalidate();historyReset.current=true;
      for(const source of sources)sourceUrls.revoke(source.url);
      if(music)sourceUrls.revoke(music.url);
      setRemovedSource(null);setDetached(null);setSelectedSegment(null);setPending(null);setFocusMode(false);
      setSources(loaded);setSegments(project.settings.videoCuts?project.segments:[]);setSettings(project.settings);
      setSelectedId(project.segments[previewPosition(project.segments,position,project.settings.fps)?.index??0].sourceId);
      setMusic(track);setSelectedSoundId(saved.music?.id??null);setProjectLayers(saved.layers);
      baseline.current=JSON.stringify(original.project);
      if(draft||draftOffer&&draftOffer.soundId===(saved.music?.id??null)&&JSON.stringify(draftOffer.project)===baseline.current)setDraftOffer(null);
      restoredMusicName.current=null;setActiveProject(saved.info);setError('');
      setNotice(draft?`Восстановлены правки к проекту «${saved.info.name}».`:`Открыт проект «${saved.info.name}».`);
      temp.length=0;window.scrollTo({top:0,behavior:'instant'});return true;
    }finally{
      for(const url of temp)sourceUrls.revoke(url);
      setProjectBusy(false);abortRef.current=null;
    }
  }
  // The push into the picture follows the same clock and the same formula as both exporters.
  const punch=full&&!pending?playback[previewIndex]?.punch:undefined;
  useLayoutEffect(()=>{
    const layers=[videoRef.current,bridgeRef.current];let frame=0,shown=NaN;
    const apply=(zoom:number)=>{
      if(zoom===shown)return;shown=zoom;
      for(const layer of layers)if(layer){layer.style.transform=zoom>1?`scale(${zoom})`:'';layer.style.clipPath=pictureClip(zoom,settings.cutTop,settings.cutBottom);}
    };
    const tick=()=>{const p=previewPosition(playback,positionRef.current,settings.fps);apply(p?.index===previewIndex?punchScale(punch,p.sourceTime):1);if(punch&&previewing)frame=requestAnimationFrame(tick);};
    tick();return()=>cancelAnimationFrame(frame);
  },[punch,playback,previewIndex,previewing,previewClock,activeSource?.url,settings.fps,settings.cutTop,settings.cutBottom]);
  // Without a window the element keeps its plain fit, as before.
  const picture=activeSource&&full&&(settings.fit==='blur'&&settings.pictureShape!==undefined||punch||settings.cutTop||settings.cutBottom)
    ?pictureStyle(outputShape.width,outputShape.height,activeSource.width,activeSource.height,settings.fit,settings.cropX,settings.pictureShape,settings.cutTop,settings.cutBottom)
    :{objectFit:settings.fit==='crop'?'cover' as const:'contain' as const,objectPosition:`${settings.cropX*100}% center`};
  const sourceShape=activeSource?activeSource.width/activeSource.height:16/9;
  const [autoWaiting,setAutoWaiting]=useState<{chosen?:Chosen[]}|null>(null);
  /** One button. Without a clip it finds one itself; a chosen clip is never replaced. */
  function startAuto(chosen?:Chosen[]){
    if(busy)return;
    showMontage('reel');
    if(readKit().voices.length)void(chosen?runner.edit(chosen):runner.auto());else setAutoWaiting({chosen});
    changeTab('auto');
  }
  /** Opens the finished reel as an ordinary project. The montage on the desk becomes a saved project first. */
  async function editReel(){
    const reel=runner.project();
    if(!reel||busy)return;
    const unsaved=sources.length>0&&!pending&&!(activeProject&&baseline.current===JSON.stringify(parseProject(projectText())));
    const before=unsaved?await storeSnapshot(`${(activeProject?.name??sources[0].name.replace(/\.[^.]+$/,'')).slice(0,55)} (до автомонтажа)`):null;
    const url=sourceUrls.create(reel.videos[0]);
    let cover:string|undefined;
    try{cover=await thumbnail(url,new AbortController().signal);}finally{sourceUrls.revoke(url);}
    const info=await saveLocalProject({...reel,cover});
    if(!await openSnapshot(info,undefined,!pending))return;
    setTab('edit');history.replaceState(null,'',location.pathname+location.search);
    setNotice(`Ролик открыт как проект «${info.name}». Двигай склейки, меняй слова и надпись, потом нажми «Скачать MP4».${before?` Прошлый монтаж сохранён как «${before.name}».`:''}`);
  }
  function connectProject(project:Project){
    setDetached(null);
    commandPreview(0,false);setRemovedSource(null);
    const legacy=!project.settings.keepFullVideo;
    if(legacy||!project.settings.videoCuts)project={...project,settings:{...project.settings,keepFullVideo:true,videoCuts:false},segments:fullVideoSegments(project.sources)};
    historyReset.current=true;
    const retained=sources.flatMap(source=>{
      const saved=findSavedSource(project.sources,source.file,source.id,source.duration,new Set<string>());
      return saved?[{...source,id:saved.id,candidates:saved.candidates,analyzed:Boolean(saved.candidates.length)}]:[];
    }).filter((source,index,array)=>array.findIndex(item=>item.id===source.id)===index);
    retained.sort((a,b)=>project.sources.findIndex(item=>item.id===a.id)-project.sources.findIndex(item=>item.id===b.id));
    const complete=project.sources.every(item=>retained.some(source=>source.id===item.id));
    if(complete&&project.segments.length){const issue=project.settings.videoCuts?validateEditedVideo(retained,project.segments,3010):validateFullVideo(retained,project.segments,3010);if(issue)throw new Error(issue);}
    setActiveProject(null);setProjectLayers({});
    const retainedUrls=new Set(retained.map(source=>source.url));sources.filter(source=>!retainedUrls.has(source.url)).forEach(source=>sourceUrls.revoke(source.url));
    if(music)sourceUrls.revoke(music.url);setMusic(null);setSelectedSoundId(null);restoredMusicName.current=project.musicName;
    setSources(retained);setSettings(project.settings);setPending(complete?null:project);setSegments(complete?project.segments:[]);setSelectedId(retained[0]?.id||null);setSelectedSegment(null);invalidate();
    setNotice(`Проект прочитан. ${legacy?'Старую нарезку не применяем: записи будут целиком. ':''}${complete?'Видео уже подключены.':'Добавь исходные записи с теми же именами.'}${project.musicName?' Выбери звук в библиотеке или добавь файл: '+project.musicName:''}`);
    return complete;
  }
  async function restoreDraft(){
    if(!draftOffer||busy)return;
    if(sources.length&&!window.confirm('Заменить текущий монтаж сохранённым черновиком? Несохранённые изменения будут потеряны.'))return;
    if(draftOffer.linked){
      try{if(await openSnapshot(draftOffer.linked,draftOffer))return;}
      catch(error){if(!window.confirm(`${messageOf(error)}\nОткрыть только настройки и подключить файлы вручную?`))return;}
    }
    stopPreview();setError('');setJob('upload');setProgress({progress:0,message:'Восстанавливаю черновик…'});
    const saved=draftOffer,controller=new AbortController();abortRef.current=controller;
    try{
      const complete=connectProject(saved.project);setDraftOffer(null);
      const sounds=await listSounds();if(controller.signal.aborted)return;
      const matches=sounds.filter(item=>item.name===saved.project.musicName||item.fileName===saved.project.musicName);
      const sound=sounds.find(item=>item.id===saved.soundId)||(matches.length===1?matches[0]:undefined);
      if(sound){const file=await loadSound(sound.id);if(!controller.signal.aborted)attachSound(file,sound,true);}
      setDraftStatus(complete?'Черновик восстановлен':'Черновик восстановлен — подключи исходные видео');
    }catch(error){setError('Не всё удалось восстановить: '+messageOf(error));}finally{setJob(null);abortRef.current=null;}
  }
  function discardDraft(){if(busy||!window.confirm('Удалить сохранённый черновик? Исходные файлы и готовые видео останутся на месте.'))return;try{removeDraft();setDraftOffer(null);setDraftProblem('');setDraftStatus('Старый черновик удалён');}catch(error){setDraftProblem(messageOf(error));}}
  async function loadProject(file:File|undefined){
    if(!file||busy)return;stopPreview();setError('');setJob('upload');setProgress({progress:0,message:'Открываю проект…'});
    const controller=new AbortController();abortRef.current=controller;
    try{
      if(file.size>1024*1024)throw new Error('Проект больше 1 МБ. Выбери JSON, сохранённый в HITORI CUT.');
      const project=parseProject(await file.text());if(controller.signal.aborted)throw new DOMException('Отменено','AbortError');
      if(sources.length&&!window.confirm('Открыть другой проект вместо текущего? Сохрани текущий проект в JSON, если хочешь вернуться к нему.'))return;
      connectProject(project);setDraftOffer(null);
    }catch(error){if(controller.signal.aborted)setNotice('Открытие проекта отменено.');else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;if(projectInput.current)projectInput.current.value='';}
  }

  const recoveryActions=pending&&<div className="cut-recovery" role="region" aria-label="Исходники проекта"><strong>Проект ждёт исходник</strong><p>{missing.map(s=>s.name).join(', ')||'Проверь исходные файлы.'}</p><div>{sources.length>0&&<button className="primary" disabled={busy} onClick={useConnectedFootage}>Монтировать {sources.length===1?'это видео':'открытые видео'}</button>}<button className="quiet" disabled={busy} onClick={()=>fileInput.current?.click()}>Подключить исходник</button></div>{sources.length>0&&<small>При переходе к открытым видео сохраним прежний проект в JSON.</small>}</div>;
  const cutDock=full&&<div id="player-cut-dock" className="player-cut-dock" tabIndex={-1}>{recoveryActions}<FullVideoTimeline activeEditor={tab==='edit'} onClipEdit={editClip} fps={settings.fps} playing={previewing} onTogglePlay={()=>playMontage()} sources={sources} previewPosition={previewClock} segments={timeline} edited={edited} onSeek={seekTimeline} onCut={removeRange} onKeep={keepRange} onPreviewRange={previewRange} playingRange={transport.playing&&transport.endAt!==null} onCutMusic={removeMusicRange} onTrimMusicTail={()=>removeMusicRange(total,musicDuration,{preview:false})} onDetachMusic={music?detachSound:undefined} onRestoreMusic={!music&&detached?restoreDetached:undefined} musicFile={music?.file} musicRanges={musicEdit.ranges} musicDuration={musicDuration} musicName={music?.name} total={total} checks={checks} busy={busy} blockedReason={pending?'Подключи исходник или выбери открытое видео.':undefined} valid={valid} onExport={()=>void doExport()} canUndo={editHistory.canUndo()} canRedo={editHistory.canRedo()} onUndo={()=>travelHistory('undo')} onRedo={()=>travelHistory('redo')}/></div>;
  return <>
    <a className="skip" href="#workspace">К редактору</a>
    <header className="app-header">
      <a className="wordmark" href={import.meta.env.BASE_URL} onClick={event=>{if(event.ctrlKey||event.metaKey||event.shiftKey)return;event.preventDefault();changeTab('edit');}}>
        <img src={import.meta.env.BASE_URL+'icon.svg'} width="36" height="36" alt=""/><span>HITORI <b>CUT</b></span>
      </a>
      <div className="header-actions">
        <ThemeSwitch/>
        <button className="quiet" onClick={installOffline} disabled={offlineLoading||busy} title={offline?'Обновить офлайн-копию':'Сохранить редактор для работы без интернета'}><ToolIcon name={offline?'check':'offline'}/><span className="header-wide-label">{offlineLoading?'Сохраняю…':offline?'Обновить офлайн':'Сохранить офлайн'}</span><span className="header-compact-label">Офлайн</span></button>
        <button className="quiet copies-button" onClick={openBackups} disabled={busy}><ToolIcon name="backup"/><span className="header-wide-label">Мои копии</span><span className="header-compact-label">Копии</span></button>
      </div>
    </header>
    <WorkTabs tab={tab} select={changeTab} disabled={busy} job={filmJob??autoJob}/>
    <main id="workspace">
      {offlineMessage&&<p className="offline-status" role="status"><ToolIcon name="offline"/>{offlineMessage}<button className="dismiss-tool" aria-label="Закрыть статус офлайн-копии" onClick={()=>setOfflineMessage('')}><ToolIcon name="close"/></button></p>}
      <div id="videos-panel" role="tabpanel" aria-labelledby="tab-videos" hidden={tab!=='videos'}>{tab==='videos'&&<VideoArchive onBusyChange={setArchiveBusy} onUseInEditor={useArchiveVideo} onOpenEditor={()=>changeTab('edit')}/>}</div>
      <div id="auto-panel" role="tabpanel" aria-labelledby="tab-auto" hidden={tab!=='auto'}>{tab==='auto'&&<MontageModes blocked={busy}><AutoPanel blocked={busy} waiting={autoWaiting} onWaited={()=>setAutoWaiting(null)} onEdit={editReel} onFeed={()=>changeTab('import')}/></MontageModes>}</div>
      <div id="import-panel" role="tabpanel" aria-labelledby="tab-import" hidden={tab!=='import'}><KuaishouPanel active={tab==='import'} onAuto={chosen=>startAuto([chosen])} onBusyChange={setImportBusy} onUseInEditor={async(files,separate,reviewAt)=>{
        if(reviewAt!==undefined&&pending)throw new Error('Сначала подключи исходники открытого проекта во вкладке «Видео».');
        const existing=reviewAt!==undefined&&files.length===1?sources.find(s=>s.id===sourceKey(files[0])):undefined;
        if(reviewAt!==undefined&&!existing&&sources.length>=10)throw new Error('В проекте уже 10 записей. Убери одну во вкладке «Видео».');
        const connected=existing||await addFiles(files);
        if(!connected)throw new Error('Не удалось добавить видео. Проверь формат и лимит длительности (5 минут).');
        if(reviewAt!==undefined){
          if(existing&&full){
            const first=timeline.findIndex(c=>c.sourceId===existing.id);
            if(first<0)throw new Error('Все фрагменты этой записи вырезаны. Верни их в редакторе.');
            const at=timeline.findIndex(c=>c.sourceId===existing.id&&reviewAt>=c.start&&reviewAt<c.start+c.duration);
            const index=at<0?first:at;
            const offset=timeline.slice(0,index).reduce((sum,c)=>sum+c.duration,0);
            commandPreview(offset+(at<0?0:reviewAt-timeline[index].start),false);
          }else if(full)commandPreview(total+reviewAt,false);
          else setSelectedId(sourceKey(files[0]));
          setTab('edit');history.replaceState(null,'',location.pathname+location.search);
          requestAnimationFrame(()=>document.querySelector('#edit-panel .preview-panel')?.scrollIntoView({block:'start'}));
          return;
        }
        setDetached(null);if(separate){stopPreview();invalidate();historyReset.current=true;restoredMusicName.current=null;if(music)sourceUrls.revoke(music.url);setMusic({file:separate.file,url:sourceUrls.create(separate.file),name:separate.name,duration:separate.duration,analysis:null});setSelectedSoundId(separate.id);updateSettings({voiceSubtitles:settings.voiceSubtitles?.soundId===separate.id?settings.voiceSubtitles:undefined,gameVolume:separate.gameVolume,musicVolume:separate.musicVolume,musicStart:separate.musicStart,musicRanges:undefined});}else updateSettings({gameVolume:1});setTab('edit');history.replaceState(null,'',location.pathname+location.search);}}/></div>
      <div id="edit-panel" className={starting?'studio-start':'cut-workspace-open'} role="tabpanel" aria-labelledby="tab-edit" hidden={tab!=='edit'}>
      {starting?
        <NewMontage busy={busy} onAuto={()=>startAuto()} onFilm={()=>{showMontage('film');changeTab('auto');}} onAdd={()=>fileInput.current?.click()} onOpen={()=>showProjects('open')} onImport={()=>changeTab('import')} onArchive={()=>changeTab('videos')}/>:
        <div className="page-title">
          <div className="desk-identity"><h1 title={activeProject?.name}>{activeProject?.name??'Видеоредактор'}</h1><span>{pending?'Подключи исходники':`${clock(outputTotal,true)} · ${settings.resolution}p · ${settings.fps} fps`}</span></div>
          <div className="project-actions">
            {full&&sources.length>0&&<button className="quiet scissors" onClick={()=>{const dock=document.getElementById('player-cut-dock');dock?.focus({preventScroll:true});dock?.scrollIntoView({block:'center'});}}><ToolIcon name="cut"/>Ножницы</button>}
            <button className="quiet" disabled={busy||!sources.length||!!pending} title="Собрать из этих записей готовый ролик с твоей озвучкой. Этот монтаж не изменится" onClick={()=>startAuto(sources.map(s=>({file:s.file})))}><ToolIcon name="auto"/>Автомонтаж</button>
            <button className="quiet" disabled={busy} onClick={()=>showProjects('open')}>Открыть проект</button>
            <button className="quiet" disabled={busy||!sources.length} onClick={()=>showProjects('save')}>Сохранить проект</button>
          </div>
        </div>}
      <ProjectShelf mode={shelf} active={activeProject} busy={busy} starting={starting&&tab==='edit'}
        defaultName={sources[0]?.name.replace(/\.[^.]+$/,'')||'Мой монтаж'} sourceBytes={sources.reduce((n,s)=>n+s.file.size,0)}
        canSave={!pending&&!!sources.length} onSave={storeSnapshot} onRestore={openSnapshot} onCancel={()=>setShelf(null)}
        onBrowse={()=>showProjects('open')} onRemove={id=>{if(activeProject?.id===id)setActiveProject(null);}}
        onJson={()=>{setShelf(null);projectInput.current?.click();}} onDownload={()=>{setShelf(null);saveProject();}}/>
      {draftOffer&&<section className="draft-offer" aria-label="Сохранённый черновик"><div><strong>Продолжить монтаж?</strong><p>{draftOffer.project.sources[0]?.name} · {new Date(draftOffer.savedAt).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}. {draftOffer.linked?'Правки после сохранения проекта. Попробуем подключить его файлы.':'Подключи исходники, чтобы восстановить склейки и настройки.'}</p></div><div><button className="primary" disabled={busy} onClick={()=>void restoreDraft()}>Восстановить</button><button className="text-button" disabled={busy} onClick={discardDraft}>Удалить черновик</button></div></section>}
      {starting?<section className="start-formats" aria-label="Быстрый старт">
        <div><h2>Формат ролика</h2><span>Можно изменить в редакторе</span></div>
        <FormatPicker settings={settings} disabled={busy} onPick={id=>updateSettings(applyPreset(settings,id))}/>
      </section>:<section className="studio-bar" aria-label="Быстрый старт"><div className={'studio-presets'+(quickOptions?' expanded':'')}><span>Формат ролика</span><button type="button" className="quick-settings-toggle" disabled={busy} aria-expanded={quickOptions} aria-controls="quick-output-options" onClick={()=>setQuickOptions(value=>!value)}>Формат и качество <span>{settings.resolution}p · {settings.fps} fps {quickOptions?'⌃':'⌄'}</span></button><div id="quick-output-options">{PRESETS.map(preset=><button key={preset.id} disabled={busy} aria-pressed={Object.entries(preset.patch).every(([key,value])=>settings[key as keyof EditSettings]===value)} title={preset.description} onClick={()=>{updateSettings(applyPreset(settings,preset.id));setQuickOptions(false);}}>{preset.name}</button>)}</div></div><div className="studio-onepass">{full?<div className="studio-full-note"><Icon name="check" size={22}/><span><strong>Исходники не меняются</strong><small>Вырезание применяется только в монтаже</small></span></div>:<button className="primary" disabled={busy||(full?!valid:!sources.length||total<settings.duration)} onClick={()=>full?void doExport():void autoPlan(false,true)}><Icon name="download" size={18}/>{full?'Сохранить видео целиком':'Собрать черновик MP4'}</button>}</div></section>}
      <div className="studio-status">
        {starting&&<button className="show-tools" aria-controls="desk" aria-expanded={toolsOpen} onClick={()=>setToolsOpen(!toolsOpen)}><ToolIcon name="adjust"/>{toolsOpen?'Скрыть инструменты':'Все инструменты'}<ToolIcon name="fold" size={14}/></button>}
        <span role="status" className={draftProblem||(!starting&&draftOffer)?'draft-warning':undefined}><ToolIcon name="shield" size={16}/>{draftProblem||(starting?'Монтаж на устройстве':draftOffer?'Автосохранение приостановлено':draftStatus||'Автосохранение включено')}</span>
        {draftProblem&&<button className="text-button" disabled={busy} onClick={discardDraft}>Удалить старый черновик</button>}
        <Shortcuts disabled={busy}/>
      </div>
      {!starting&&full&&<DeskLinks focusMode={focusMode} restore={()=>setFocusMode(false)}/>}
      {starting&&removedSource&&<div className="removed-source-note" role="status"><span>Убрано: <strong>{removedSource.source.name}</strong></span><button className="quiet" disabled={busy} onClick={restoreRemovedSource}>Вернуть</button></div>}
      <input ref={projectInput} type="file" accept=".json,application/json" hidden onChange={event=>void loadProject(event.target.files?.[0])}/>
      <input ref={fileInput} id="video-input" type="file" accept="video/*,.mkv" multiple hidden onChange={event=>void addFiles(event.target.files)}/>
      {error&&<div className="alert error" role="alert"><div><span>{exportErrorHint(error)||error}</span>{exportErrorHint(error)&&<details className="export-error-details"><summary>Технические подробности</summary><pre>{error}</pre></details>}</div><button className="icon-button" onClick={()=>setError('')} aria-label="Закрыть сообщение об ошибке"><Icon name="close" size={16}/></button></div>}
      {notice&&<div className="alert notice" role="status"><span>{notice}</span><button className="icon-button" onClick={()=>setNotice('')} aria-label="Закрыть уведомление"><Icon name="close" size={16}/></button></div>}
      {job&&job!=='subtitles'&&<TaskProgressPanel kind={job} progress={progress} onCancel={cancel}/>}
      <div id="desk" hidden={starting&&!toolsOpen} className={'workspace-grid'+(focusMode&&activeSource?' monitor-focus':'')}>
        <aside tabIndex={-1} className="media-bin source-bin" aria-label="Исходные материалы">
          <div className="panel-title"><h2>Твои записи</h2><span>{sources.length} / 10</span></div>
          <button className={'dropzone'+(dragging?' dragging':'')} disabled={busy} onClick={()=>fileInput.current?.click()} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);void addFiles(event.dataTransfer.files);}}><span className="upload-glyph"><Icon name="upload" size={26}/></span><strong>{sources.length?'Добавить записи':'Загрузить геймплей'}</strong><span>или нажми, чтобы выбрать файлы</span><small>До 10 видео · до 5 минут суммарно<br/>MP4 / MOV / WebM · до 1,5 ГБ на файл</small></button>
          <div className="source-list">{sources.map((source,index)=><div className={'source-row'+(source.id===selectedId?' selected':'')} key={source.id}><button className="source-open" disabled={busy} onClick={()=>{if(full&&!pending){selectSourceForPreview(source.id);return;}stopPreview();setSelectedId(source.id);setSelectedSegment(null);}}><span className="source-thumb" style={source.thumbnail?{backgroundImage:`url(${source.thumbnail})`}:undefined}>{!source.thumbnail&&<Icon name="video"/>}<i>{String(index+1).padStart(2,'0')}</i></span><span className="source-copy"><strong title={source.name}>{source.name}</strong><small>{clock(source.duration)} · {sizeLabel(source.file.size)}</small><em>{full?'Исходная запись':source.candidates.some(item=>item.reason==='manual')?'Есть твои отметки':source.analyzed?'Проанализировано':'Ожидает подбора'}</em></span></button>
            {full&&!pending&&sources.length>1&&<span className="source-reorder">
              <button type="button" disabled={busy||!index} aria-label={'Переместить выше: '+source.name} title="Раньше в монтаже" onClick={()=>moveSource(index,-1)}><ToolIcon name="fold" size={16}/></button>
              <button type="button" disabled={busy||index===sources.length-1} aria-label={'Переместить ниже: '+source.name} title="Позже в монтаже" onClick={()=>moveSource(index,1)}><ToolIcon name="fold" size={16}/></button>
            </span>}
            <button className="source-remove icon-button" disabled={busy} onClick={()=>removeSource(source.id)} aria-label={'Убрать '+source.name}><Icon name="close" size={14}/></button></div>)}</div>
          {!sources.length&&<p className="bin-hint">Добавь оригинальные записи с устройства. Ссылки на ролики — во вкладке Kuaishou.</p>}
          {!starting&&removedSource&&!sources.some(source=>source.id===removedSource.source.id)&&<div className="removed-source-note" role="status"><span>Убрано: <strong>{removedSource.source.name}</strong></span><button className="quiet" disabled={busy||sources.length>=10} onClick={restoreRemovedSource}>Вернуть</button></div>}
        </aside>
        <aside tabIndex={-1} className="media-bin audio-shelf" aria-label="Свои звуки и музыка">
          <SoundLibrary onLayer={addSoundLayer} layerIds={settings.soundLayers?.map(layer=>layer.soundId)} selectionTools={music&&selectedSoundId&&<SubtitleControls key={selectedSoundId} track={subtitleTrack} disabled={busy} progress={job==='subtitles'?progress.message:''} problem={subtitleProblem?.id===selectedSoundId?subtitleProblem.text:''} onToggle={()=>void toggleSubtitles()} onRegenerate={()=>void toggleSubtitles(true)} onCancel={cancel} onChange={updateSubtitleTrack}/>} addLabel="Добавить свой звук" selectionLabel="В ролике" disabled={busy} active={tab==='edit'&&(!starting||toolsOpen)&&!focusMode} selectedId={selectedSoundId} currentName={music?.name||null} onSelect={useSavedSound} onRename={sound=>{if(selectedSoundId===sound.id)setMusic(current=>current?{...current,name:sound.name}:current);}} onBusyChange={value=>{if(value)stopPreview();setLibraryBusy(value);}} onListen={stopPreview}/>{music&&<div className="music-controls"><div className="waveform" role="img" aria-label={music.analysis?'Волновая форма музыки':'Музыка добавлена'}>{music.analysis?.waveform.length?music.analysis.waveform.map((value,index)=><i key={index} style={{height:Math.max(2,Math.min(1,value)*32)}}/>):<span>Твой звук · без автоматической нарезки</span>}</div><div className="compact-fields"><label>Начало твоего звука, с<input type="number" min="0" max={Math.max(0,music.duration-.1)} step=".1" value={settings.musicStart} disabled={busy||!!settings.musicRanges} title={settings.musicRanges?'Начало задано вырезками на звуковой дорожке':undefined} onChange={event=>updateSettings({musicStart:clamp(Number(event.target.value)||0,0,Math.max(0,music.duration-.1))})}/></label><button className="text-button" disabled={busy||!!pending} onClick={detachSound}>Убрать звук</button></div>{settings.musicRanges&&<button type="button" className="text-button" disabled={busy} onClick={()=>updateSettings({musicRanges:undefined})}>Вернуть звук без вырезок</button>}{musicDuration<total&&<p className="micro-note">Музыки не хватит до конца: оставшаяся часть будет без неё. Выбери трек длиннее или сдвинь начало.</p>}</div>}
          <EditorSoundMixer projectFiles={projectLayers} layers={settings.soundLayers} onChange={soundLayers=>updateSettings({soundLayers})} disabled={busy} positionRef={positionRef} serial={transport.serial} playing={tab==='edit'&&previewing&&!pending&&!busy} duration={outputTotal} gameVolume={settings.gameVolume} onGameVolume={gameVolume=>updateSettings({gameVolume})} musicName={music?.name} musicVolume={settings.musicVolume} onMusicVolume={musicVolume=>updateSettings({musicVolume})}/>
        </aside>
        <section className="preview-panel" tabIndex={-1} aria-labelledby="preview-title"><div className="panel-title"><h2 id="preview-title">{previewing?(full?'Смотрим монтаж':'Смотрим подборку'):'Предпросмотр'}</h2>
            {activeSource&&<button type="button" className="focus-toggle" aria-pressed={focusMode} onClick={e=>{
              const panel=e.currentTarget.closest('.preview-panel');setFocusMode(!focusMode);
              requestAnimationFrame(()=>panel?.scrollIntoView({block:'start'}));
            }}>{focusMode?'Вернуть панели':'Фокус'}</button>}
            {activeSource&&<PreviewFullscreen disabled={busy} target={()=>videoRef.current?.closest<HTMLElement>('.preview-stage')||null}/>}
            <span>{settings.format==='vertical'?'9:16':'16:9'}</span></div>
          {activeSource&&<><div className="monitor-tools">{guides.buttons}
            {canStep&&<div className="frame-step" role="group" aria-label="Покадровая перемотка">
              <button disabled={busy||previewClock<=0} title="Предыдущий кадр (Shift ←)" aria-label="Предыдущий кадр" onClick={()=>step(-1)}>−1</button>
              <span title="Номер кадра в монтаже">Кадр {Math.min(Math.ceil(outputTotal*settings.fps),1+Math.floor(previewClock*settings.fps+1e-7))}</span>
              <button disabled={busy||previewClock>=outputTotal} title="Следующий кадр (Shift →)" aria-label="Следующий кадр" onClick={()=>step(1)}>+1</button>
            </div>}
          </div>{guides.hint}</>}
          <div className={'preview-stage '+(settings.format==='landscape'?'landscape':'')}><button type="button" className="preview-fullscreen-exit quiet" onClick={()=>void document.exitFullscreen().catch(()=>{})}>Выйти из полного экрана · Esc</button><div className={'video-screen '+settings.fit+' '+settings.format}>{activeSource?<><canvas ref={canvasRef} width={settings.format==='landscape'?640:360} height={settings.format==='landscape'?360:640} className="blur-backdrop" hidden={settings.fit!=='blur'} aria-hidden="true"/><video ref={videoRef} src={activeSource.url} playsInline controls={!full&&!previewing} disablePictureInPicture={full} controlsList="nofullscreen" preload="metadata" style={picture} onTimeUpdate={event=>setTime(event.currentTarget.currentTime)} onLoadedData={drawBackdrop} onSeeked={drawBackdrop} onError={()=>setError('Браузер не смог открыть эту запись. Попробуй MP4 с H.264.')} />{full&&<canvas ref={bridgeRef} hidden aria-hidden="true" className="monitor-bridge" style={picture}/>}<BrandPreview settings={settings}/>{guides.overlay}{introText&&!pending&&(full||previewing)&&<IntroTitlePreview {...outputShape} y={settings.introTitle?.y} text={introText} position={positionRef} time={previewClock} playing={previewing}/>}{!pending&&timeline.length>0&&(full||previewing)&&<OverlayPreview {...outputShape} settings={settings} segments={timeline} duration={outputTotal} position={positionRef} time={previewClock} playing={previewing}/>}{subtitleTrack&&!pending&&(full||previewing)&&<SubtitlePreview {...outputShape} look={settings.captions} words={subtitleWords} position={positionRef} playing={previewing} time={previewClock}/>}{full&&timeline.length>0&&!pending&&<button type="button" className="monitor-hit" aria-label={previewing?'Поставить монтаж на паузу':'Воспроизвести монтаж'} disabled={busy} onClick={()=>void playMontage()}/>}</>:<div className="empty-preview"><div className="preview-cross"><Icon name="play" size={34}/></div><strong>Здесь будет твоё видео</strong><span>Сначала добавь хотя бы одну запись</span><div className="empty-frame" aria-hidden="true"><i/><i/><i/><i/></div></div>}</div></div>{full&&!pending&&timeline.length>0&&<div className="montage-transport" role="group" aria-label="Управление монтажом"><button type="button" className="transport-toggle" disabled={busy} aria-label={previewing?'Пауза':'Смотреть монтаж'} onClick={()=>void playMontage()}><span aria-hidden="true">{previewing?'Ⅱ':'▶'}</span>{previewing?'Пауза':'Смотреть'}</button><input aria-label="Перемотка монтажа" type="range" min="0" max={outputTotal} step="any" value={clamp(previewClock,0,outputTotal)} disabled={busy} onChange={e=>seekTimeline(Number(e.target.value))}/><span className="transport-time">{clock(previewClock,true)} / {clock(outputTotal,true)}</span></div>}{holdMusic&&previewClock>=total&&previewClock<outputTotal&&<p className="micro-note" role="status">Видео закончилось — музыка доигрывает поверх последнего кадра.</p>}<div className="preview-caption"><span>{activeSource?activeSource.name:'Никаких стоков. Только твой геймплей.'}</span>{activeSource&&!full&&<span>{clock(time,true)} / {clock(activeSource.duration)}</span>}</div>{activeSource&&<div className="export-options-summary" role="group" aria-label="Параметры видео"><span>Исходник {activeSource.width}×{activeSource.height}</span><span>MP4 · {outputShape.width}×{outputShape.height} · {settings.fps} fps</span>{(settings.logoOpacity||0)>0&&<span>hsoftt · {Math.round(settings.logoOpacity!*100)}%</span>}</div>}<div className="preview-buttons">{!full&&<button className="quiet" onClick={markMoment} disabled={busy||!activeSource||previewing}><Icon name="flag" size={16}/>Здесь килл</button>}{!full&&<button className="quiet" onClick={()=>void playMontage()} disabled={busy||!timeline.length}><Icon name={previewing?'close':'play'} size={15}/>{previewing?'Остановить':'Посмотреть склейку'}</button>}</div><p className="micro-note">{full?'Клик по кадру или пробел — пуск и пауза. Плеер показывает монтаж со склейками и музыкой.':activeSource?'Перемотай к киллу и нажми «Здесь килл», если автоподбор ошибся. Отметка попадёт в следующий подбор.':'Автоподбор ищет пики звука и движение. Это не ИИ-распознавание киллов.'}</p>{!full&&activeSource&&activeSource.candidates.some(item=>item.reason==='manual')&&<div className="manual-marks" role="group" aria-label="Твои отметки на записи">{activeSource.candidates.filter(item=>item.reason==='manual').sort((a,b)=>a.time-b.time).map(item=><span key={item.time}><button disabled={busy||previewing} onClick={()=>{const video=videoRef.current;if(video)video.currentTime=item.time;}}>{clock(item.time,true)}</button><button disabled={busy||previewing} aria-label={'Удалить отметку '+clock(item.time,true)} onClick={()=>{setSources(current=>current.map(source=>source.id===activeSource.id?{...source,candidates:source.candidates.filter(candidate=>candidate!==item)}:source));invalidate();}}>×</button></span>)}</div>}<audio ref={audioRef} hidden/><p className="sr-only" aria-live="polite">{previewing?(full?'Воспроизводится монтаж':'Воспроизводится монтажная подборка'):''}</p></section>
        {cutDock&&<div className="editing-table">{cutDock}
          {full&&settings.format==='vertical'&&!pending&&total>0&&<OpeningReview busy={busy} reviewing={previewing&&transport.endAt===3} canTrim={!previewing&&previewClock>=.1&&previewClock<=total-.2+1e-9} position={previewClock} onPreview={()=>!previewing?playMontage(true,3):stopPreview()} onTrim={()=>removeRange(0,positionRef.current,{opening:true})}/>}
          {!result&&<ExportDock count={sources.length} busy={busy} valid={valid} {...outputShape} fps={settings.fps} onExport={()=>void doExport()}/>}
        </div>}
        <aside className="settings-panel" tabIndex={-1} aria-label="Настройки видео"><div className="panel-title"><h2>Настройки</h2><ToolIcon name="adjust" size={20}/></div><fieldset disabled={busy}><legend className="sr-only">Параметры ролика</legend><div className="settings-fields"><div className="settings-framing"><div className="field-label">Длина ролика</div>{full?<p className="full-length-label"><strong>{edited?'После вырезания':'Видео целиком'}</strong><span>{sources.length?clock(outputTotal,true):'Как в исходнике'}</span></p>:<div className="duration-options">{[20,25,30].map(value=><button type="button" className={settings.duration===value?'chosen':''} aria-pressed={settings.duration===value} key={value} onClick={()=>updateSettings({duration:value})}>{value} сек</button>)}</div>}<label className="field-label" htmlFor="format">Формат</label><select id="format" value={settings.format} onChange={event=>updateSettings({format:event.target.value as EditSettings['format']})}><option value="vertical">9:16 · TikTok и Shorts</option><option value="landscape">16:9 · обычное видео</option></select><label className="field-label" htmlFor="fit">Что делать с кадром</label><select id="fit" value={settings.fit} onChange={event=>updateSettings({fit:event.target.value as EditSettings['fit']})}><option value="blur">Весь кадр + размытый фон</option><option value="crop">Заполнить экран, обрезать края</option><option value="contain">Весь кадр + чёрные поля</option></select>{settings.fit==='crop'?<label className="slider-label">Центр кадрирования <span>{Math.round(settings.cropX*100)}%</span><input type="range" min="0" max="1" step=".01" value={settings.cropX} onChange={event=>updateSettings({cropX:Number(event.target.value)})}/></label>:settings.fit==='blur'&&settings.pictureShape!==undefined&&sourceShape>outputShape.width/outputShape.height+.02?<>
          <label className="slider-label">Сколько видно по ширине <span>{Math.round(Math.min(1,settings.pictureShape/sourceShape)*100)}%</span><input type="range" min={outputShape.width/outputShape.height} max={sourceShape} step=".005" value={Math.min(sourceShape,settings.pictureShape)} onChange={event=>updateSettings({pictureShape:Number(event.target.value)})}/></label>
          <label className="slider-label">Центр кадрирования <span>{Math.round(settings.cropX*100)}%</span><input type="range" min="0" max="1" step=".01" value={settings.cropX} onChange={event=>updateSettings({cropX:Number(event.target.value)})}/></label>
        </>:<p className="micro-note">Весь геймплей и HUD остаются в кадре.</p>}{full&&activeSource&&<label className="slider-label" title="Срезает верх записи: чужой канал или название чужого чита">Срезать сверху <span>{Math.round((settings.cutTop??0)*100)}%</span><input type="range" min="0" max={Math.max(.25,settings.cutTop??0)} step=".005" value={settings.cutTop??0} onChange={event=>updateSettings({cutTop:Number(event.target.value)||undefined})}/></label>}{full&&activeSource&&<label className="slider-label" title="Срезает низ записи: версию игры, дату и пинг">Срезать снизу <span>{Math.round((settings.cutBottom??0)*100)}%</span><input type="range" min="0" max={Math.max(.25,settings.cutBottom??0)} step=".001" value={settings.cutBottom??0} onChange={event=>updateSettings({cutBottom:Number(event.target.value)||undefined})}/></label>}</div><div className="settings-audio"><div className="setting-row"><label>Разрешение<select aria-label="Разрешение экспорта" value={settings.resolution} onChange={event=>updateSettings({resolution:Number(event.target.value) as 720|1080})}><option value="1080">1080p</option><option value="720">720p · быстрее</option></select></label><label>Плавность<select aria-label="Кадров в секунду" value={settings.fps} onChange={event=>updateSettings({fps:Number(event.target.value) as EditSettings['fps']})}><option value="60">60 fps</option>{settings.fps===48&&<option value="48">48 fps · как в записи</option>}<option value="30">30 fps · быстрее</option></select></label></div><div className="cut-style"><Icon name="cut" size={17}/><span><strong>{full?'Ручной монтаж':'Чистые склейки'}</strong><small>{full?'Вырезай только то, что выделил сам':'Без «фух-фух» и водяных знаков'}</small></span></div><IntroTitleControls title={settings.introTitle} canPreview={!pending&&timeline.length>0} onChange={introTitle=>updateSettings({introTitle})} onPreview={()=>playMontage(true)}/>{settings.captions&&<label className="slider-label">Высота субтитров <span>{Math.round(settings.captions.y*100)}%</span><input type="range" min=".3" max=".92" step=".005" value={settings.captions.y} onChange={event=>updateSettings({captions:{...settings.captions!,y:Number(event.target.value)}})}/></label>}<BrandControls settings={settings} onChange={updateSettings}/><OverlayControls settings={settings} segments={timeline} canPreview={!busy&&!pending&&timeline.length>0} onChange={updateSettings} onPreview={outro=>commandPreview(Math.max(0,outputTotal-outro.seconds-.4),true)}/>{!full&&<><label className="bpm-field">Темп, BPM <input aria-label="Темп музыки в BPM, необязательно" type="number" min="40" max="240" placeholder="Авто" value={settings.bpm??''} onChange={event=>updateSettings({bpm:event.target.value?clamp(Number(event.target.value)||40,40,240):null})}/></label><p className="micro-note">BPM определяется приблизительно. При необходимости задай темп вручную.</p></>}</div></div></fieldset>{!full&&<button className="primary auto-button" onClick={()=>void autoPlan()} disabled={busy||!sources.length}><Icon name="spark" size={19}/>{segments.length?'Подобрать заново':'Подобрать моменты'}</button>}<span className="local-label">Без API-ключей и подписок</span></aside>
      </div>
      {!full&&<section className="timeline-panel" aria-labelledby="timeline-title"><div className="history-tools"><button disabled={busy||!editHistory.canUndo()} title="Ctrl+Z" onClick={()=>travelHistory('undo')}>↶ Отменить</button><button disabled={busy||!editHistory.canRedo()} title="Ctrl+Shift+Z" onClick={()=>travelHistory('redo')}>↷ Вернуть</button><span>История склеек и настроек</span>{segments.length>1&&<button disabled={busy} onClick={()=>{stopPreview();invalidate();setSegments(current=>strongOpening(current));}}>Сильный момент в начало</button>}</div><div className="timeline-header"><div><h2 id="timeline-title">Твоя нарезка</h2><span>{segments.length?segments.length+' фрагментов · '+total.toFixed(1)+' сек':'Здесь появятся отобранные моменты'}</span></div>{segments.length>0&&<button className="text-button" disabled={busy} onClick={()=>{stopPreview();setSegments([]);invalidate();}}>Очистить подборку</button>}</div><div className="ruler" aria-hidden="true">{[0,5,10,15,20,25,30].map(value=><span key={value}>{clock(value)}</span>)}</div>{segments.length?<div className="timeline-clips">{segments.map((segment,index)=>{const source=sources.find(source=>source.id===segment.sourceId);return <div className={'clip-card '+(selectedSegment===segment.id?'active':'')} key={segment.id} style={{'--clip-color':['#677cac','#427f83','#81649b','#96816a'][index%4]} as React.CSSProperties}><button className="clip-select" disabled={busy} onClick={()=>selectSegment(segment)}><span className="clip-image" style={source?.thumbnail?{backgroundImage:`url(${source.thumbnail})`}:undefined}><b>{index+1}</b><span>{segment.duration.toFixed(1)} с</span></span><strong title={source?.name}>{source?.name||'Исходник не подключён'}</strong><small>{reasonNames[segment.reason]}</small></button><div className="clip-trim"><label>С<input type="number" aria-label={'Начало фрагмента '+(index+1)} min="0" max={Math.max(0,(source?.duration||0)-segment.duration)} step=".1" value={Number(segment.start.toFixed(2))} disabled={busy} onChange={event=>editSegment(segment.id,{start:Number(event.target.value)||0})}/></label><label>Длина<input type="number" aria-label={'Длительность фрагмента '+(index+1)} min=".3" max={Math.min(30,source?.duration||30)} step=".1" value={Number(segment.duration.toFixed(2))} disabled={busy} onChange={event=>editSegment(segment.id,{duration:Number(event.target.value)||.3})}/></label></div><div className="clip-actions"><button aria-label={'Передвинуть фрагмент '+(index+1)+' левее'} disabled={busy||index===0} onClick={()=>moveSegment(index,-1)}>←</button><button className="replace" disabled={busy} onClick={()=>replaceSegment(segment)}>Заменить</button><button aria-label={'Передвинуть фрагмент '+(index+1)+' правее'} disabled={busy||index===segments.length-1} onClick={()=>moveSegment(index,1)}>→</button><button aria-label={'Удалить фрагмент '+(index+1)} disabled={busy} onClick={()=>{stopPreview();setSegments(items=>items.filter(item=>item.id!==segment.id));invalidate();}}>×</button></div></div>;})}</div>:<div className="empty-timeline"><Icon name="cut" size={22}/><p>Добавь записи, музыку и нажми <strong>«Подобрать моменты»</strong>.<br/><span>Сайт предложит фрагменты. Плохие можно заменить одним нажатием.</span></p></div>}{segments.length>0&&<details className={'preflight'+(issues.some(item=>item.kind==='error')?' has-error':'')}><summary>Проверка перед экспортом · {issues.length?issues.length+' замечаний':'критичных замечаний нет'}</summary><ul>{checks.map(check=><li key={check.id} className={check.kind}>{check.message}</li>)}</ul></details>}{music&&<div className="music-track"><Icon name="music" size={14}/><span>{music.name}</span><small>с {clock(settings.musicStart)} · непрерывный звук</small></div>}<div className="export-bar"><div><strong>{result?'Твой MP4 готов':segments.length?`${total.toFixed(1)} секунды твоей игры`:'Готовый файл — MP4'}</strong><p>{segments.length&&!valid?'Для экспорта нужна подборка длиной от 20 до 30 секунд, без неверных диапазонов.':'H.264 + AAC · один файл для TikTok и Shorts · твой логотип по настройке'}</p></div><button className="export-button" onClick={()=>void doExport()} disabled={busy||!valid}><Icon name="download" size={20}/>{job==='export'?'Собираю…':'Скачать MP4'}</button></div></section>}
      <details className="workspace-help"><summary>Мои копии и сохранённые файлы</summary><p>Видео обрабатывается на твоём устройстве. Исходник не меняется и не отправляется для AI-обработки. Звуки, черновик и готовые ролики в «Мои видео» хранятся в этом браузере. Скачай важные MP4 отдельно. Очистка данных браузера может удалить локальную библиотеку. Офлайн-копия приложения не содержит твоих записей.</p><SoundBackup disabled={busy} onBusyChange={setLibraryBusy}/></details>
      {result&&<section id="montage-output" className="output-panel" aria-label="Готовый ролик"><div><div className="success-label"><Icon name="check" size={18}/>Готово. Это твой файл.</div><h2>{clock(result.duration,true)} · {sizeLabel(result.size)}</h2><div className="export-options-summary"><span>{result.width}×{result.height}</span><span>{result.fps} fps · H.264 / AAC</span><span>{result.hasLogo?'Твой логотип hsoftt':'Без добавленного логотипа'}</span></div>{result.archiveIssue?<p role="alert">Не удалось добавить в «Мои видео»: {result.archiveIssue} Проверь загрузки браузера.</p>:<p>Копия в этом браузере: <button type="button" className="text-button" disabled={busy} onClick={()=>changeTab('videos')}>Открыть «Мои видео»</button></p>}<a className="export-button download-ready" href={result.url} download={result.name}><Icon name="download" size={20}/>Скачать ещё раз</a></div><video className="output-video" src={result.url} controls playsInline preload="metadata"/></section>}
      <section className="help-panel"><details><summary>Как пользоваться и что важно знать</summary><div className="help-grid"><div><h3>Три простых шага</h3><ol><li>Добавь видео с компьютера или получи его из Kuaishou.</li><li>Нажми на видео в месте разреза и выбери «Разделить» (Ctrl+B или S). Повтори в конце ненужной части. Нажми на эту часть и выбери «Удалить» (Delete). Края можно тянуть мышью или пальцем.</li><li>Для точного выделения нажми «Интервал» и протяни по видео. На музыкальной дорожке выделяй сразу. Вторая дорожка не изменится.</li><li>Нажми «Скачать MP4». Загрузка начнётся автоматически после обработки. Публикуешь его ты сам.</li></ol></div><div><h3>Честно про ограничения</h3><p>Без ручных вырезок записи сохраняются целиком в порядке добавления. Автоматического поиска киллов и удаления голосов здесь нет. Общая длительность — до 5 минут; если лимит превышен, выдаём ошибку, а не обрезанный файл.</p><p>1080p / 60 fps требует много памяти и времени. Лучше Chrome или Edge на компьютере. Если вкладка не справляется, выбери 720p / 30 fps. Держи её открытой до конца.</p></div><div><h3>Качество и музыка</h3><p>Кодирование с высоким качеством, но не побитовое копирование. 60 fps не превратит исходные 30 в настоящие 60. Соцсети дополнительно пережимают загрузки.</p><p>Используй музыку, которую тебе разрешено публиковать. Сайт не даёт прав на трек и не гарантирует отсутствие блокировок площадок.</p></div><div><h3>Как оставить себе надолго</h3><p>Сохрани приложение офлайн, скачай исходники с GitHub и резервную копию звуков в «Моих копиях». Кэш браузера может быть очищен, бесплатный хостинг может изменить условия. Для постоянной копии запускай проект локально по инструкции в README.</p><p>Проект JSON хранит только настройки, имена и таймкоды. Исходные видео и музыку сохраняй отдельно.</p></div></div></details></section>
      </div>
    </main><footer className="app-footer"><span>HITORI CUT · 1.28</span><a href="https://github.com/Jitteryy/hitori-cut" target="_blank" rel="noopener noreferrer">Код и инструкция</a></footer>
  </>;
}
createRoot(document.getElementById('root')!).render(<AppBoundary><App/></AppBoundary>);
