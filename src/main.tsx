import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {EditSettings, MusicSource, Segment, TaskProgress, VideoSource} from './contracts';
import {analyzeMusic, analyzeVideo, getVideoMetadata} from './analyze';
import {planMontage, validateSegments} from './planner';
import {cancelEncoder, exportVideo,getOutputDimensions} from './render';
import {clock, DEFAULT_SETTINGS, followGameVolume, parseProject, serializeProject, sizeLabel, sourceKey} from './project';
import type {Project} from './project';
import KuaishouPanel from './KuaishouPanel';
import SoundLibrary from './SoundLibrary';
import EditorSoundMixer from './EditorSoundLayers';
import type {SavedSound} from './sound-library';
import {createEditHistory,createSoundMixes,grouped,joinSources,noRoom,reorderSources,returnedTrack,withoutSource} from './edit-history';
import {createSections} from './sections';
import {keepSliders} from './slider-touch';
import {arrivingMix} from './arriving-mix';
import {previewPosition,stepFrame,reached} from './preview-position';
import {useMonitorTools} from './MonitorTools';
import {beginDraft,createAutosave,dropAside,leaveDraft,openingOver,putAside,readAside,readDraft,readOwn,writeDraft,removeDraft} from './draft';
import type {EditorDraft} from './draft';
import {applyPreset,strongOpening,inspectMontage} from './montage-tools';
import {awaitedBy,coversPieces,findSavedSound,mistaken,namesake,projectSources,reconcileProjectSources,sameRecording} from './relink';
import {gradeFilter} from './grade';
import {copySaved} from './offline-copy';
import {CUT_SHORT,cutShort,readable} from './whole-file';
import {cutVideoRange,fullVideoSegments,validateEditedVideo,validateFullVideo} from './full-video';
import {keepVideoRange} from './keep-video-range';
import ProjectShelf,{type ShelfMode} from './ProjectShelf';
import {listLocalProjects,readLocalProject,relinkDraft,saveLocalProject,type LocalProjectInfo,type ProjectAudio} from './local-projects';
import FullVideoTimeline from './FullVideoTimeline';
import {SubtitleControls,SubtitlePreview} from './SubtitleControls';
import {createRecognizedSubtitles,mapSubtitleWords,type VoiceSubtitles} from './subtitles';
import {readSubtitleDictionary} from './subtitle-dictionary';
import {tidyWords} from './auto/captions';
import {BrandPreview,BrandControls} from './BrandOverlay';
import {IntroTitleControls,IntroTitlePreview} from './IntroTitleControls';
import {OverlayControls,OverlayPreview} from './OverlayControls';
import {activeIntroText} from './intro-title';
import {EditorNotes,EditorStart,FinishedVideo,OpeningReview,TaskProgressPanel} from './EditorStatus';
import {exportFileName,giveOut,isLivePreviewPatch,mayBeRecording,previewProblem,recordingProblem,refusedText,stoppedText} from './editor-ui';
import {createSourceUrlPool,prepareSourcePreview} from './source-urls';
import SoundBackup from './SoundBackup';
import VideoArchive from './VideoArchive';
import AutoPanel,{useAuto} from './AutoPanel';
import {runner} from './auto/live';
import {readKit} from './auto/kit';
import type {Chosen} from './auto/runner';
import MontageModes,{showMontage,useFilm} from './YouTubePanel';
import Resume from './Resume';
import {announce,occupied} from './one-job';
import {saveVideo} from './video-archive';
import {audioRanges,audioLength,audioPoint,cutAudioRange} from './audio-timeline';
import PreviewFullscreen from './PreviewFullscreen';
import AppBoundary from './AppBoundary';
import {listSounds,loadSound} from './sound-library';
import {FormatPicker,Slider,Toggle,ToolIcon} from './StudioControls';
import {Glyph} from './ui/Glyph';
import {timecode} from './ui/Monitor';
import {InBar,Rail,TopBar,type Page} from './ui/Shell';
import {Tabs} from './ui/Tabs';
import './ui/tokens.css';
import './ui/base.css';
import './ui/shell.css';
import './ui/feed.css';
import './ui/archive.css';
import './ui/editor.css';
import './ui/touch.css';
import {continuousFootage,type ClipEdit} from './clip-edit';
import {panCrop,panShift,pictureClip,pictureRatio,pictureStyle,punchScale} from './picture';

type Source = VideoSource & {thumbnail?:string};
type Result = {url:string;name:string;size:number;duration:number;width:number;height:number;fps:number;hasLogo:boolean;archiveIssue?:string};
type StudioTab=Page;
const reasonNames={audio:'Пик звука',motion:'Движение',manual:'Твоя отметка',fallback:'Черновой выбор'};
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));

/** The first picture of a recording, '' when it does not come in time: a slow computer may need seconds to decode one. */
async function thumbnail(url:string,signal:AbortSignal):Promise<string|undefined>{
  if(signal.aborted)throw new DOMException('Отменено','AbortError');
  const video=document.createElement('video');video.muted=true;video.preload='auto';video.playsInline=true;
  try{return await new Promise((resolve,reject)=>{
    let done=false;
    const cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);};
    const finish=(data:string|undefined)=>{if(done)return;done=true;cleanup();resolve(data);};
    const abort=()=>{if(done)return;done=true;cleanup();reject(new DOMException('Отменено','AbortError'));};
    const timer=setTimeout(()=>finish(''),10000);signal.addEventListener('abort',abort,{once:true});
    video.onerror=()=>finish(undefined);video.onloadeddata=()=>{video.currentTime=Math.min(2,(video.duration||0)*.1);};video.onseeked=()=>{try{const canvas=document.createElement('canvas');canvas.width=240;canvas.height=135;canvas.getContext('2d')?.drawImage(video,0,0,240,135);finish(canvas.toDataURL('image/jpeg',.65));}catch{finish(undefined);}};video.src=url;
  });}finally{video.onloadeddata=null;video.onseeked=null;video.onerror=null;video.removeAttribute('src');video.load();}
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
  const [sections]=useState(()=>createSections(history,location)),[tab,setTab]=useState<StudioTab>(sections.first);
  const autoJob=useAuto().job,filmJob=useFilm().job;
  const [archiveBusy,setArchiveBusy]=useState(false);
  const [shelf,setShelf]=useState<ShelfMode|null>(null),[projectBusy,setProjectBusy]=useState(false);
  const [activeProject,setActiveProject]=useState<LocalProjectInfo|null>(null);
  const [projectLayers,setProjectLayers]=useState<Record<string,File>>({});
  const [importBusy,setImportBusy]=useState(false);
  const [libraryBusy,setLibraryBusy]=useState(false);
  const [selectedSoundId,setSelectedSoundId]=useState<string|null>(null);
  const [sources,setSources]=useState<Source[]>([]);
  const [removedSource,setRemovedSource]=useState<{source:Source;index:number;kept:Segment[];/** The whole track, when recordings alternated on it. */was?:Segment[];edited:boolean;/** Stood beside it without a piece when nothing else was on the track. */bare:string[]}|null>(null);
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
  const [offlineLoading,setOfflineLoading]=useState(false),offlineWaiting=useRef(false);
  const [offlineMessage,setOfflineMessage]=useState('');
  const [pending,setPending]=useState<Project|null>(null);
  const [dragging,setDragging]=useState(false);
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
  const [soundMixes]=useState(()=>createSoundMixes());
  const [,setHistoryRevision]=useState(0);
  const historyReset=useRef(false),historyReplaying=useRef(false),historyDesk=useRef(''),press=useRef(0);
  const [draftOffer,setDraftOffer]=useState<EditorDraft|null>(null),[draftRead,setDraftRead]=useState(false),draftAside=useRef(false),[autosave]=useState(()=>createAutosave(window,leaveDraft));
  const baseline=useRef('');
  const [draftStatus,setDraftStatus]=useState(''),[draftProblem,setDraftProblem]=useState('');
  const abortRef=useRef<AbortController|null>(null);
  const restoredMusicName=useRef<string|null>(null),/** Why the last files were not added. */refusal=useRef('');
  const fileInput=useRef<HTMLInputElement>(null),projectInput=useRef<HTMLInputElement>(null);
  const videoRef=useRef<HTMLVideoElement>(null),audioRef=useRef<HTMLAudioElement>(null),canvasRef=useRef<HTMLCanvasElement>(null);
  const bridgeRef=useRef<HTMLCanvasElement>(null),bridgeGeneration=useRef(0);
  function captureMonitor(){
    ++bridgeGeneration.current;
    const video=videoRef.current,bridge=bridgeRef.current;
    if(!bridge||!bridge.hidden||!video||video.seeking||video.readyState<2||!video.videoWidth)return;
    const scale=Math.min(1,768/Math.max(video.videoWidth,video.videoHeight));
    bridge.width=Math.max(1,Math.round(video.videoWidth*scale));bridge.height=Math.max(1,Math.round(video.videoHeight*scale));
    bridge.style.filter=video.style.filter;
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
    setTab(next);sections.open(next);
    window.scrollTo({top:0,behavior:'instant'});
  }
  // An open dialog keeps the section as a job does: hidden together with it, it would still hold the whole page.
  useEffect(()=>{const navigate=()=>{const next=sections.moved(tab,busy||!!document.querySelector('dialog[open]'));if(next!==tab)changeTab(next);};window.addEventListener('hashchange',navigate);return()=>window.removeEventListener('hashchange',navigate);});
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
  const mainSound=music?selectedSoundId??`${music.name}|${music.duration}`:null,deskKey=JSON.stringify([sources.map(source=>source.id).sort(),mainSound]);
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
    if(historyReset.current||historyDesk.current!==deskKey){
      // Another project begins anew. A recording or a sound that came or left keeps the steps made before it.
      const desk={recordings:sources.map(({id,duration})=>({id,duration})),sound:mainSound,awaited:!!restoredMusicName.current};
      if(historyReset.current||pending)editHistory.reset(snapshot,desk);else if(editHistory.move(snapshot,desk))soundMixes.clear();
      historyReset.current=false;historyReplaying.current=false;historyDesk.current=deskKey;setHistoryRevision(value=>value+1);return;
    }
    if(historyReplaying.current){historyReplaying.current=false;return;}
    if(editHistory.push(snapshot,press.current))setHistoryRevision(value=>value+1);
  },[segments,settings,busy,sources,deskKey,editHistory]);
  useEffect(()=>keepSliders(window),[]);
  // A new press begins a new undo step. A drag with pauses or a text typed slowly stays one.
  useEffect(()=>{const down=()=>{press.current++;};window.addEventListener('pointerdown',down,true);return()=>window.removeEventListener('pointerdown',down,true);},[]);
  useEffect(()=>{
    let alive=true;
    async function inspect(){
      try{
        let draft=readOwn()??readDraft();const link=draft?.linked;
        if(link?.unchanged){
          const entries=await listLocalProjects().catch(()=>[]);
          // A saved project needs no draft. Behind it another tab may have left a montage that nobody has answered about.
          if(entries.some(item=>item.id===link.id&&item.revision===link.revision)&&!(draft=readAside()))return;
        }
        if(alive){draftAside.current=!!draft?.aside;setDraftOffer(draft);}
      }catch(error){if(alive)setDraftProblem(messageOf(error));}
      finally{if(alive)setDraftRead(true);}
    }
    void inspect();return()=>{alive=false;};
  },[]);
  useEffect(()=>{
    if(!draftRead)return;
    if(!busy&&!sources.length&&!pending){beginDraft();return;}
    const save=()=>{try{
      // Nobody has answered about the last montage yet: it waits aside, and the new work is kept from the first minute.
      if(draftOffer&&!draftAside.current){putAside();draftAside.current=true;}
      const text=projectText();
      const linked=activeProject?{id:activeProject.id,revision:activeProject.revision,position:positionRef.current,
        unchanged:baseline.current===JSON.stringify(parseProject(text))}:undefined;
      writeDraft(text,selectedSoundId,linked);
      setDraftStatus(linked?.unchanged?'Проект сохранён с файлами':linked?'Правки в черновике · проект не обновлён':'Черновик сохранён на устройстве');setDraftProblem('');return true;
    }catch(error){setDraftProblem(messageOf(error));return false;}};
    return autosave(busy,busy?null:save,!!activeProject);
  },[draftRead,draftOffer,busy,sources,timeline,settings,music?.name,selectedSoundId,pending,full,activeProject]);
  useEffect(()=>{
    const key=(event:KeyboardEvent)=>{
      if(tab!=='edit'||busy||event.defaultPrevented||event.altKey||document.querySelector('dialog[open]'))return;
      if(event.code==='Escape'&&focusMode&&!document.fullscreenElement){setFocusMode(false);return;}
      const target=event.target instanceof Element?event.target:null;
      if((event.ctrlKey||event.metaKey)&&event.code==='KeyS'){event.preventDefault();if(sources.length||pending)showProjects('save');else setNotice('Сначала добавь видео, затем можно сохранить проект.');return;}
      if((event.ctrlKey||event.metaKey)&&event.code==='KeyO'){event.preventDefault();fileInput.current?.click();return;}
      if((event.ctrlKey||event.metaKey)&&event.code==='Enter'){event.preventDefault();void doExport();return;}
      const undoing=(event.ctrlKey||event.metaKey)&&(event.code==='KeyZ'||event.code==='KeyY');
      // A slider, a switch and a list keep the focus after use, but have no undo of their own.
      if(target?.closest('input,textarea,select,[contenteditable]')&&!(undoing&&target.matches('input[type=range],input[type=checkbox],select')))return;
      if(undoing){event.preventDefault();travelHistory(event.code==='KeyY'||event.shiftKey?'redo':'undo');return;}
      if(event.ctrlKey||event.metaKey)return;
      if(event.code==='KeyK'&&!full){event.preventDefault();markMoment();}
      else if(event.code==='Space'){if(target?.closest('button,summary,video,audio'))return;const video=videoRef.current;if(!video)return;event.preventDefault();if(full||previewing)void playMontage();else if(video.paused)void video.play().catch(()=>setNotice('Нажми кнопку воспроизведения на видео.'));else video.pause();}
      else if(event.code==='ArrowLeft'||event.code==='ArrowRight'){if(target?.closest('button,summary,video,audio'))return;const video=videoRef.current;if(!video||!Number.isFinite(video.duration))return;event.preventDefault();if(event.shiftKey&&canStep){step(event.code==='ArrowRight'?1:-1);return;}const delta=event.code==='ArrowRight'?5:-5;if(full)seekTimeline(clamp(previewClock+delta,0,outputTotal));else video.currentTime=clamp(video.currentTime+delta,0,video.duration);}
    };window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  });
  useEffect(()=>{
    const hasFiles=(event:DragEvent)=>Array.from(event.dataTransfer?.types||[]).includes('Files');
    const over=(event:DragEvent)=>{if(hasFiles(event))event.preventDefault();};
    const drop=(event:DragEvent)=>{if(!hasFiles(event))return;const handled=event.defaultPrevented;event.preventDefault();if(handled||busy)return;const files=Array.from(event.dataTransfer?.files||[]);if(tab==='videos'||tab==='auto')return;if(tab==='edit'&&files.length===1&&/\.json$/i.test(files[0].name)){void loadProject(files[0]);return;}if(tab==='edit'&&files.length&&files.every(file=>!file.size||mayBeRecording(file)))void addFiles(files);else setNotice('Сюда можно перетащить видео. Звук добавь на вкладке «Звуки», он останется в списке.');};
    window.addEventListener('dragover',over);window.addEventListener('drop',drop);return()=>{window.removeEventListener('dragover',over);window.removeEventListener('drop',drop);};
  });
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;abortRef.current?.abort();sourceUrls.clear();cancelEncoder();};},[sourceUrls]);
  useEffect(()=>{const before=(event:BeforeUnloadEvent)=>{if(busy||autoJob||filmJob){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[busy,!!autoJob,!!filmJob]);
  useEffect(()=>announce('editor',()=>job==='export'),[job]);
  useEffect(()=>{if(!('serviceWorker' in navigator))return;navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL).then(reg=>setOffline(Boolean(reg?.active))).catch(()=>{});const listener=(event:MessageEvent)=>{if(event.data?.type==='offline-progress'&&offlineWaiting.current)setOfflineMessage(event.data.done===event.data.total?'Офлайн-копия готова. Для новых ссылок Kuaishou всё равно нужен интернет.':`Сохраняю приложение: ${event.data.done} из ${event.data.total} файлов`);};navigator.serviceWorker.addEventListener('message',listener);return()=>navigator.serviceWorker.removeEventListener('message',listener);},[]);

  function applyConnectedSources(accepted:Source[],returning?:{id:string;kept:Segment[];was?:Segment[]}){
    const recovery=pending?reconcileProjectSources(accepted,pending):null,next=recovery?.sources||accepted;
    setSources(next);
    if(recovery?.issue)setError(recovery.issue);
    if(recovery?.complete){historyReset.current=true;setSegments(pending!.segments);setPending(null);setNotice('Исходники проекта подключены. Монтаж восстановлен.');}
    else if(!pending&&edited){setSegments(current=>joinSources(sources,next,current,s=>returning?.id===s.id?returning.kept:fullVideoSegments([s]),returning?.was));}
    return next;
  }
  async function addFiles(files:FileList|File[]|null){
    if(!files||job!==null||libraryBusy)return;
    stopPreview();setError('');setNotice('');setJob('upload');
    const controller=new AbortController();abortRef.current=controller;
    const accepted=[...sources],failures:[string,string][]=[],notes:[string,string][]=[];refusal.current='';
    const incoming=Array.from(files),came=new Set<string>(),strangers:[File,number][]=[];let renewed=false;
    setProgress({progress:0,message:'Проверяю видео…'});
    try{
      for(let index=0;index<incoming.length;index++){
        if(controller.signal.aborted)break;
        const file=incoming[index],id=sourceKey(file),at=accepted.findIndex(source=>source.id===id),here=accepted[at];
        // The player never tries a recording again that it has given up on. Chosen anew, the file takes the place of the one that cannot be read.
        const lost=here&&(!!videoRef.current?.error&&videoRef.current.src===here.url||!await readable(here.file));
        if(!lost&&accepted.length>=10){failures.push(['','Можно добавить максимум 10 записей.']);break;}
        // One clip may lie in a project twice: the file that is here already can be waited for once more.
        if(here&&!lost&&!pending?.sources.some(item=>sameRecording(item,file)&&!accepted.some(source=>source.id===item.id)))continue;
        const crowded=!lost&&!pending&&edited&&noRoom(segments.length+accepted.length-sources.length,1);if(crowded){failures.push(['',crowded]);break;}
        const problem=recordingProblem(file);if(problem){failures.push([file.name,problem]);continue;}
        setProgress({progress:index/incoming.length,message:`Читаю ${file.name}`});
        let url:string|undefined;
        try{
          const meta=await getVideoMetadata(file,controller.signal),unfit=recordingProblem(file,meta.duration);
          if(unfit)throw new Error(unfit);
          if(controller.signal.aborted||!mounted.current)break;
          const awaited=pending?awaitedBy(pending.sources,accepted,file,id,meta.duration).slice(0,10-accepted.length):[];
          if(here&&!lost&&!awaited.length)continue;
          const prepared=await prepareSourcePreview(file,controller.signal,sourceUrls,thumbnail);url=prepared.url;
          const image=prepared.image,short=await cutShort(file);
          if(controller.signal.aborted||!mounted.current)throw new DOMException('Отменено','AbortError');
          const added={file,name:file.name,...meta,audioAvailable:null,thumbnail:image};
          if(lost){sourceUrls.revoke(here.url);accepted[at]={...here,file,url,thumbnail:image||here.thumbnail};renewed=true;}
          else if(!awaited.length){accepted.push({...added,id,url,candidates:[],analyzed:false});strangers.push([file,meta.duration]);}
          awaited.forEach((item,i)=>{came.add(item.id);accepted.push({...added,id:item.id,url:i||lost?sourceUrls.create(file):prepared.url,candidates:item.candidates,analyzed:!!item.candidates.length});});
          url=undefined;
          if(short)notes.push([file.name,CUT_SHORT]);else if(!image)notes.push([file.name,`картинка ${image===''?'долго не открывается':'не открылась'}. Проверь запись в просмотре.`]);
        }catch(error){if(url)sourceUrls.revoke(url);if(controller.signal.aborted||!mounted.current)break;failures.push([file.name,messageOf(error)]);}
      }
      if(!mounted.current)return;
      if(accepted.length===sources.length&&!renewed){
        if(failures.length)setError(refusal.current=refusedText(failures));
        else if(incoming.length&&!controller.signal.aborted){setNotice('Эти записи уже в проекте.');return true;}
        return false;
      }
      const wrong=pending?mistaken(accepted,pending.sources,came):[];wrong.forEach(source=>sourceUrls.revoke(source.url));
      const connected=applyConnectedSources(accepted.filter(source=>!wrong.includes(source)));if(connected.length&&!connected.some(source=>source.id===selectedId))setSelectedId(connected[0].id);
      if(wrong.length)setNotice(said=>`${said} Прежняя запись ${wrong.map(source=>source.name).join(', ')} убрана: она не из этого проекта.`.trim());
      // Another recording of that name is on the desk all the same: what is there can be watched and cut.
      const missed=pending?.sources.filter(item=>!accepted.some(source=>source.id===item.id))??[];
      for(const [file,seconds] of strangers){const other=namesake(missed,file,seconds);if(other)notes.push([file.name,`это другая запись с тем же именем. Проекту нужна на ${clock(other.duration)} и ${sizeLabel(other.size)}.`]);}
      // The montage is the same with a recording that is only connected again.
      if(accepted.length===sources.length)setNotice(said=>said||'Запись снова подключена.');else invalidate();
      if(failures.length||notes.length)setError(refusal.current=refusedText([...failures,...notes]));
      if(!sources.length&&tab==='edit')window.scrollTo({top:0,behavior:'instant'});
      return !controller.signal.aborted&&incoming.every(file=>accepted.some(s=>s.file===file||s.id===sourceKey(file)));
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
    const crowded=edited&&noRoom(segments.length,1);if(crowded)throw new Error(crowded);
    if(!await addFiles([file]))throw new Error(refusal.current||'Не удалось подключить запись. Проверь формат и длительность видео.');
    updateSettings(arrivingMix({recordings:sources.length,sound:!!music,awaited:!!restoredMusicName.current}).settings);
    if(full)commandPreview(total,false);
    setSelectedId(sourceKey(file));setTab('edit');sections.open('edit');
    window.scrollTo({top:0,behavior:'instant'});
  }
  function removeSource(id:string){if(busy)return;stopPreview();const index=sources.findIndex(item=>item.id===id),source=sources[index];if(!source)return;const left=withoutSource(sources,segments,id,edited);sourceUrls.revoke(source.url);setRemovedSource({source:{...source,url:''},index,kept:timeline.filter(c=>c.sourceId===id),was:grouped(sources,timeline)?undefined:timeline,edited,bare:left.bare});setSources(items=>items.filter(item=>item.id!==id));setSegments(left.segments);if(!pending&&edited&&!left.videoCuts)setSettings(current=>({...current,videoCuts:false}));if(!pending&&sources.length===1)setActiveProject(null);if(selectedId===id)setSelectedId(sources.find(item=>item.id!==id)?.id||null);invalidate();}
  function restoreRemovedSource(){
    if(busy||!removedSource||sources.length>=10||sources.some(source=>source.id===removedSource.source.id))return;
    const crowded=!pending&&(edited||removedSource.edited)&&noRoom(edited?segments.length:sources.length-removedSource.bare.length,removedSource.kept.length);if(crowded){setError(crowded);return;}
    const restored={...removedSource.source,url:sourceUrls.create(removedSource.source.file)},next=[...sources];next.splice(Math.min(removedSource.index,next.length),0,restored);
    stopPreview();invalidate();editHistory.returning(restored.id,removedSource.kept);applyConnectedSources(next,{id:restored.id,kept:removedSource.kept,was:removedSource.was});if(!pending&&!edited&&removedSource.edited){setSegments(returnedTrack(next,removedSource,s=>fullVideoSegments([s])));setSettings(current=>({...current,videoCuts:true}));}setSelectedId(restored.id);setRemovedSource(null);if(!pending)setNotice('Видео возвращено.');
  }
  function useSavedSound(file:File,sound:SavedSound){
    if(job!==null||importBusy)return;attachSound(file,sound);
  }
  // A project whose sound is still to be connected has its own sound already: its saved volume stays.
  const hasOwnSound=(layers=settings.soundLayers)=>!!music||!!restoredMusicName.current||!!layers?.length;
  function addSoundLayer(sound:SavedSound){
    if(busy)return;
    const layers=settings.soundLayers??[];
    if(sound.id===selectedSoundId||layers.some(layer=>layer.soundId===sound.id))return;
    if(layers.length>=3){setNotice('Уже наложено три звука. Убери один, чтобы добавить другой.');return;}
    updateSettings({soundLayers:[...layers,{soundId:sound.id,name:sound.name,start:0,volume:.3}],gameVolume:followGameVolume(settings.gameVolume,hasOwnSound(),true)});
    setNotice('');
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
      // Only an automatic montage sets the look of the captions.
      const made=!!settings.captions,track=createRecognizedSubtitles(selectedSoundId,made?tidyWords(words):words,subtitleTrack??subtitleCache.current.get(selectedSoundId),readSubtitleDictionary(),made);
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
    soundMixes.keep(selectedSoundId,settings);
    setDetached({track:music,id:selectedSoundId,mix:{voiceSubtitles:subtitleTrack,musicStart:settings.musicStart,musicRanges:settings.musicRanges,bpm:settings.bpm,musicVolume:settings.musicVolume}});
    sourceUrls.revoke(music.url);setMusic(null);setSelectedSoundId(null);restoredMusicName.current=null;
    const audio=audioRef.current;if(audio){audio.pause();audio.removeAttribute('src');audio.load();}
    setSettings(s=>({...s,voiceSubtitles:undefined,bpm:null,musicStart:0,musicRanges:undefined,gameVolume:followGameVolume(s.gameVolume,true,!!s.soundLayers?.length)}));setNotice('Звук убран из ролика. Файл остался в списке звуков.');
  }
  function restoreDetached(){
    if(!detached||music||busy||pending)return;
    stopPreview();invalidate();setMusic({...detached.track,url:sourceUrls.create(detached.track.file)});setSelectedSoundId(detached.id);setSettings(s=>({...s,...detached.mix,gameVolume:followGameVolume(s.gameVolume,!!s.soundLayers?.length,true)}));setDetached(null);setNotice('Звук возвращён в ролик.');
  }
  function attachSound(file:File,sound:SavedSound,restore?:boolean){
    const restoring=restore===true||restoredMusicName.current===sound.name||restoredMusicName.current===sound.fileName;
    if(restoring&&settingsRef.current.musicRanges){try{audioRanges(sound.duration,settingsRef.current.musicStart,settingsRef.current.musicRanges);}catch{setError('Этот звук не подходит к сохранённым вырезкам. Подключи исходный аудиофайл.');return;}}
    const hadSound=restoring||hasOwnSound();
    stopPreview();setError('');
    // One that was here before comes back with its cuts, its volume and its words.
    const before=restoring||sound.id===selectedSoundId?undefined:soundMixes.of(sound.id);if(music)soundMixes.keep(selectedSoundId,settingsRef.current);
    setDetached(null);const url=sourceUrls.create(file);if(music)sourceUrls.revoke(music.url);
    setMusic({file,url,name:sound.name,duration:sound.duration,analysis:null});setSelectedSoundId(sound.id);
    setSettings(current=>({...current,soundLayers:current.soundLayers?.filter(layer=>layer.soundId!==sound.id),voiceSubtitles:current.voiceSubtitles?.soundId===sound.id?current.voiceSubtitles:undefined,musicStart:restoring?Math.min(current.musicStart,Math.max(0,sound.duration-.1)):0,musicRanges:restoring?current.musicRanges:undefined,bpm:restoring?current.bpm:null,gameVolume:followGameVolume(current.gameVolume,hadSound,true),...before}));
    restoredMusicName.current=null;invalidate();setNotice(restoring?'Звук проекта подключён. Начало трека и BPM сохранены.':before?'Звук возвращён в ролик.':'');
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
    const name=exportFileName(videos.map(source=>source.name),options),url=sourceUrls.create(output.blob);
    const archiveIssue=await giveOut(()=>{
      const link=document.createElement('a');
      link.href=url;link.download=name;link.click();
      setProgress({progress:1,message:'Файл уже в загрузках, кладу копию в «Мои видео»…'});
    },()=>saveVideo(output.blob,name,output.duration));
    // No look at the signal here: the file is out, a stop that comes only now changes nothing.
    if(!mounted.current)return;
    setResult({url,name,size:output.blob.size,duration:output.duration,width:output.width,height:output.height,fps:options.fps,hasLogo:(options.logoOpacity||0)>0,archiveIssue});
    setNotice(archiveIssue?'MP4 готов, но копия в «Мои видео» не сохранилась.':'MP4 готов и добавлен в «Мои видео».');
    requestAnimationFrame(()=>document.getElementById('montage-output')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'}));
  }
  async function doExport(){
    if(busy||!valid)return;
    stopPreview();setError('');setNotice('');invalidate();const controller=new AbortController();abortRef.current=controller;
    try{await encodeMontage(sources,playback,renderSettings,controller);}catch(error){if(controller.signal.aborted)setNotice(stoppedText(renderSettings));else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;}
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
    commandPreview(fromStart||reached(positionRef.current,outputTotal)?0:positionRef.current,true,endAt);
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
        }catch{if(live()){audio.pause();voiceMaster.current=false;setNotice('Браузер не включил музыку в предпросмотре. Экспорт всё равно использует её.');if(reached(positionRef.current,total))stopPreview();}}
      };
      const tick=()=>{
        if(!live())return;
        const range=musicEdit.ranges[index];
        const local=audio.ended?range.duration:clamp(audio.currentTime-range.start,0,range.duration);
        const pos=Math.max(positionRef.current,offset+local);
        if(reached(pos,previewEnd)){commandPreview(previewEnd,false);return;}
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
        if(reached(next,previewEnd)){commandPreview(previewEnd,false);return;}
        if(reached(next,total)&&total<outputTotal){commandPreview(next,false);return;}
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
        // A recording that broke has been named by the player already.
      }catch{if(live()){if(!video!.error)setError('Предпросмотр не запустился. Попробуй ещё раз или проверь исходник.');if(previewing)stopPreview();}}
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
    ctx.filter=`blur(16px) ${video.style.filter}`.trim();ctx.drawImage(video,0,cut,video.videoWidth,seen,(canvas.width-video.videoWidth*scale)/2,(canvas.height-seen*scale)/2,video.videoWidth*scale,seen*scale);
  }
  useEffect(()=>{
    const video=videoRef.current;if(!video||settings.fit!=='blur')return;let frame=0,last=0,decodedFrame:number|undefined;
    const tick=(now:number)=>{if(now-last>65||video.paused){drawBackdrop();last=now;}if(!video.paused)frame=requestAnimationFrame(tick);};
    const start=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(tick);};
    const events=['play','loadeddata','canplay','seeked','resize'];events.forEach(event=>video.addEventListener(event,start));
    if(typeof video.requestVideoFrameCallback==='function')decodedFrame=video.requestVideoFrameCallback(start);
    start();return()=>{cancelAnimationFrame(frame);if(decodedFrame!==undefined)video.cancelVideoFrameCallback(decodedFrame);events.forEach(event=>video.removeEventListener(event,start));};
  },[activeSource?.id,settings.fit,settings.format,settings.cutTop,settings.cutBottom]);
  function openBackups(){if(busy)return;stopPreview();document.querySelector<HTMLVideoElement>('#montage-output video')?.pause();backups.current?.showModal();}
  async function installOffline(){if(!('serviceWorker' in navigator)){setOfflineMessage('Офлайн-режим недоступен в этом браузере. Скачай исходники и запускай локально.');return;}offlineWaiting.current=true;setOfflineLoading(true);setOfflineMessage('Сохраняю приложение и локальный видеодвижок…');try{const reg=await navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js',{scope:import.meta.env.BASE_URL});await reg.update();const worker=reg.installing||reg.waiting;if(worker)await copySaved(worker,navigator.serviceWorker);else if(!reg.active)throw new Error('Установка офлайн-версии не началась.');setOffline(true);setOfflineMessage('Приложение сохранено в этом браузере. Браузер может очистить кэш — держи и копию исходников.');if(navigator.storage?.persist)void navigator.storage.persist();}catch(error){setOfflineMessage('Офлайн-копия не сохранена. '+messageOf(error));}finally{offlineWaiting.current=false;setOfflineLoading(false);}}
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
  /** The sound that a draft got after its project was saved, unless the library has lost it or it is too short for the cuts. */
  async function draftSound({project:{musicName,settings:{musicStart,musicRanges}},soundId}:EditorDraft):Promise<ProjectAudio|null>{
    try{
      const sound=musicName?findSavedSound(await listSounds(),soundId,musicName):undefined;if(!sound)return null;
      audioRanges(sound.duration,musicStart,musicRanges);
      return {file:await loadSound(sound.id),id:sound.id,duration:sound.duration};
    }catch{return null;}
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
        if(!coversPieces(source.id,project.segments,meta.duration))throw new Error('Длительность сохранённой записи изменилась. Монтаж не заменён.');
        const {url,image}=await prepareSourcePreview(file,controller.signal,sourceUrls,thumbnail);temp.push(url);
        loaded.push({...source,file,url,width:meta.width,height:meta.height,thumbnail:image,analyzed:!!source.candidates.length,audioAvailable:null});
      }
      const voice=saved.music??(draft?await draftSound(draft):null);
      const track=voice?{file:voice.file,url:sourceUrls.create(voice.file),duration:voice.duration,name:project.musicName!,analysis:null}:null;
      if(track)temp.push(track.url);
      controller.signal.throwIfAborted();
      // Prepare every new URL before releasing any live media. Failure leaves the desk intact.
      const picture=project.segments.reduce((n,c)=>n+c.duration,0);
      const sound=track?audioLength(audioRanges(track.duration,project.settings.musicStart,project.settings.musicRanges)):0;
      const position=Math.min(saved.position,Math.max(picture,sound));
      commandPreview(position,false);invalidate();historyReset.current=true;
      for(const source of sources)sourceUrls.revoke(source.url);
      if(music)sourceUrls.revoke(music.url);
      beginDraft();soundMixes.clear();setRemovedSource(null);setDetached(null);setSelectedSegment(null);setPending(null);setFocusMode(false);
      setSources(loaded);setSegments(project.settings.videoCuts?project.segments:[]);setSettings(project.settings);
      setSelectedId(project.segments[previewPosition(project.segments,position,project.settings.fps)?.index??0].sourceId);
      setMusic(track);setSelectedSoundId(voice?.id??null);setProjectLayers(saved.layers);
      baseline.current=JSON.stringify(original.project);
      if(draft||draftOffer&&draftOffer.soundId===(saved.music?.id??null)&&JSON.stringify(draftOffer.project)===baseline.current)answerDraft();
      restoredMusicName.current=track?null:project.musicName;setActiveProject(saved.info);setError('');
      setNotice(draft?`Правки к проекту восстановлены.${project.musicName&&!track?` Звука «${project.musicName}» в библиотеке нет, добавь его заново.`:''}`:'Проект открыт.');
      temp.length=0;window.scrollTo({top:0,behavior:'instant'});return true;
    }finally{
      for(const url of temp)sourceUrls.revoke(url);
      setProjectBusy(false);abortRef.current=null;
    }
  }
  // The push into the picture and the way after an enemy follow the same clock and the same formula as the export.
  const {punch,pan}=full&&!pending&&playback[previewIndex]||{punch:undefined,pan:undefined};
  useLayoutEffect(()=>{
    const layers=[videoRef.current,bridgeRef.current];let frame=0,shown=NaN,aside=0;
    const apply=(zoom:number)=>{
      if(zoom===shown)return;shown=zoom;
      for(const layer of layers)if(layer){layer.style.transform=zoom>1?`scale(${zoom})`:'';layer.style.clipPath=pictureClip(zoom,settings.cutTop,settings.cutBottom);}
    };
    const go=(shift:number)=>{
      if(shift===aside||!activeSource)return;aside=shift;
      const seen=activeSource.width/(activeSource.height*(1-(settings.cutTop??0)-(settings.cutBottom??0))),out=outputShape.width/outputShape.height;
      const x=panCrop(settings.cropX,shift,seen,settings.fit==='crop'?out:pictureRatio(outputShape.width,outputShape.height,seen,1,settings.pictureShape));
      for(const layer of layers)if(layer)layer.style.objectPosition=`${x*100}% ${layer.style.objectPosition.split(' ')[1]??'center'}`;
    };
    const tick=()=>{const p=previewPosition(playback,positionRef.current,settings.fps),here=p?.index===previewIndex;apply(here?punchScale(punch,p.sourceTime):1);go(here?panShift(pan,p.sourceTime):0);if((punch||pan)&&previewing)frame=requestAnimationFrame(tick);};
    tick();return()=>{cancelAnimationFrame(frame);go(0);};
  },[punch,pan,playback,previewIndex,previewing,previewClock,activeSource?.url,settings.fps,settings.fit,settings.cropX,settings.pictureShape,settings.cutTop,settings.cutBottom]);
  // Without a window the element keeps its plain fit, as before.
  const picture=activeSource&&full&&(settings.fit==='blur'&&settings.pictureShape!==undefined||punch||settings.cutTop||settings.cutBottom)
    ?pictureStyle(outputShape.width,outputShape.height,activeSource.width,activeSource.height,settings.fit,settings.cropX,settings.pictureShape,settings.cutTop,settings.cutBottom)
    :{objectFit:settings.fit==='crop'?'cover' as const:'contain' as const,objectPosition:`${settings.cropX*100}% center`};
  /** An automatic montage lights its scenes, and the file gets them so. */
  const light=(full||previewing)&&!pending?gradeFilter(playback[previewIndex]?.grade):'';
  const sourceShape=activeSource?activeSource.width/activeSource.height:16/9;
  const [autoWaiting,setAutoWaiting]=useState<{chosen?:Chosen[]}|null>(null),[buildNote,setBuildNote]=useState('');
  useEffect(()=>{if(!autoJob)setBuildNote('');},[!!autoJob]);
  /** One button. Without a clip it finds one itself; a chosen clip is never replaced. */
  function startAuto(chosen?:Chosen[]){
    if(busy)return;
    showMontage('reel');changeTab('auto');
    // The builder takes one order at a time and would drop this one without a word.
    const other=autoJob&&occupied('editor');if(other){setBuildNote(other);return;}
    if(readKit().voices.length)void(chosen?runner.edit(chosen):runner.auto());else setAutoWaiting({chosen});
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
    setTab('edit');sections.open('edit');
    setNotice(`Ролик открыт как проект «${info.name}». Двигай склейки, меняй слова и надпись, потом нажми «Скачать MP4».${before?` Прошлый монтаж сохранён как «${before.name}».`:''}`);
  }
  function connectProject(project:Project){
    const legacy=!project.settings.keepFullVideo;
    if(legacy||!project.settings.videoCuts)project={...project,settings:{...project.settings,keepFullVideo:true,videoCuts:false},segments:fullVideoSegments(project.sources)};
    const retained=projectSources(sources,project.sources);
    const complete=project.sources.every(item=>retained.some(source=>source.id===item.id));
    if(complete&&project.segments.length){const issue=project.settings.videoCuts?validateEditedVideo(retained,project.segments,3010):validateFullVideo(retained,project.segments,3010);if(issue)throw new Error(issue);}
    // Only now is it sure that this project opens: until here the montage on the desk keeps its steps and its offers.
    beginDraft();soundMixes.clear();setDetached(null);setRemovedSource(null);commandPreview(0,false);historyReset.current=true;
    setActiveProject(null);setProjectLayers({});
    const retainedUrls=new Set(retained.map(source=>source.url));sources.filter(source=>!retainedUrls.has(source.url)).forEach(source=>sourceUrls.revoke(source.url));
    if(music)sourceUrls.revoke(music.url);setMusic(null);setSelectedSoundId(null);restoredMusicName.current=project.musicName;
    setSources(retained);setSettings(project.settings);setPending(complete?null:project);setSegments(complete?project.segments:[]);setSelectedId(retained[0]?.id||null);setSelectedSegment(null);invalidate();
    setNotice(`Проект прочитан. ${legacy?'Старую нарезку не применяем: записи будут целиком. ':''}${complete?'Видео уже подключены.':'Добавь исходные записи с теми же именами.'}${project.musicName?' Выбери звук в библиотеке или добавь файл: '+project.musicName:''}`);
    return complete;
  }
  /** The last montage is on the desk again or thrown away: a copy that was put aside for the new work goes too. */
  function answerDraft(opened=true){if(draftAside.current){try{dropAside(opened);}catch{/* It is offered once more, nothing is lost. */}}draftAside.current=false;setDraftOffer(null);}
  async function restoreDraft(){
    if(!draftOffer||busy)return;
    if((sources.length||pending)&&!window.confirm('Заменить текущий монтаж сохранённым черновиком? Несохранённые изменения будут потеряны.'))return;
    if(draftOffer.linked){
      try{if(await openSnapshot(draftOffer.linked,draftOffer))return;}
      catch(error){if(!window.confirm(`${messageOf(error)}\nОткрыть только настройки и подключить файлы вручную?`))return;}
    }
    stopPreview();setError('');setJob('upload');setProgress({progress:0,message:'Восстанавливаю черновик…'});
    const saved=draftOffer,controller=new AbortController();abortRef.current=controller;
    try{
      const complete=connectProject(saved.project);
      const sounds=await listSounds();if(controller.signal.aborted)return;
      const sound=findSavedSound(sounds,saved.soundId,saved.project.musicName);
      if(sound){const file=await loadSound(sound.id);if(controller.signal.aborted)return;attachSound(file,sound,true);}
      // Its copy goes last: closed, stopped or failed on the way it is offered once more.
      answerDraft();setDraftStatus(complete?'Черновик восстановлен':'Черновик восстановлен — подключи исходные видео');
    }catch(error){setError('Не всё удалось восстановить: '+messageOf(error));}finally{setJob(null);abortRef.current=null;}
  }
  function discardDraft(){if(busy||!window.confirm('Удалить сохранённый черновик? Исходные файлы и готовые видео останутся на месте.'))return;try{if(draftOffer&&draftAside.current)answerDraft(false);else{removeDraft();const next=readDraft();draftAside.current=!!next?.aside;setDraftOffer(next);}setDraftProblem('');setDraftStatus('Старый черновик удалён');}catch(error){setDraftProblem(messageOf(error));}}
  async function loadProject(file:File|undefined){
    if(!file||busy)return;stopPreview();setError('');setJob('upload');setProgress({progress:0,message:'Открываю проект…'});
    const controller=new AbortController();abortRef.current=controller;
    try{
      if(file.size>1024*1024)throw new Error('Проект больше 1 МБ. Выбери JSON, сохранённый в HITORI CUT.');
      const project=parseProject(await file.text());if(controller.signal.aborted)throw new DOMException('Отменено','AbortError');
      const {ask,answered}=openingOver({sources:sources.length,waiting:!!pending},draftOffer,project);
      if(ask&&!window.confirm('Открыть другой проект вместо текущего? Сохрани текущий проект в JSON, если хочешь вернуться к нему.'))return;
      // An unanswered card stays: the autosave puts its montage aside before it keeps this one.
      connectProject(project);if(draftOffer&&answered)answerDraft();
    }catch(error){if(controller.signal.aborted)setNotice('Открытие проекта отменено.');else setError(messageOf(error));}finally{setJob(null);abortRef.current=null;if(projectInput.current)projectInput.current.value='';}
  }

  const [bin,setBin]=useState<'edit-clips'|'edit-sounds'>('edit-clips'),[side,setSide]=useState<'edit-frame'|'edit-sound'|'edit-text'|'edit-export'>('edit-frame');
  const [seenResult,setSeenResult]=useState<Result|null>(null),[layerLengths,setLayerLengths]=useState<Record<string,number|undefined>>({}),backups=useRef<HTMLDialogElement>(null);
  // The finished file leaves the stage as soon as the montage is played or moved.
  useEffect(()=>{if(result)setSeenResult(result);},[transport.serial]);
  const pickSound=()=>{setBin('edit-sounds');requestAnimationFrame(()=>document.querySelector('#desk .bin')?.scrollIntoView({block:'nearest'}));};
  const recoveryActions=pending&&<div className="cut-recovery" role="region" aria-label="Исходники проекта"><h2>Проект ждёт исходники</h2><p>{missing.map(s=>s.name).join(', ')||'Проверь исходные файлы.'}</p><div>{sources.length>0&&<button type="button" className="btn" disabled={busy} title="Прежний проект сохраню в JSON" onClick={useConnectedFootage}>Монтировать {sources.length===1?'это видео':'открытые видео'}</button>}<button type="button" className="btn solid" disabled={busy} onClick={()=>fileInput.current?.click()}>Подключить исходник</button></div></div>;
  const draftCard=draftOffer&&<section className="draft-offer" aria-label="Сохранённый черновик"><div><strong>Продолжить прошлый монтаж?</strong><small title={draftOffer.linked?'Подключу файлы сохранённого проекта':'Понадобятся исходные файлы'}>{new Date(draftOffer.savedAt).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}, {draftOffer.project.sources[0]?.name}</small></div><button type="button" className="btn" disabled={busy} onClick={()=>void restoreDraft()}>Восстановить</button><button type="button" className="icon-button" disabled={busy} title="Удалить черновик" aria-label="Удалить черновик" onClick={discardDraft}><Glyph name="trash" size={16}/></button></section>;
  const removedNote=removedSource&&!sources.some(source=>source.id===removedSource.source.id)&&<div className="removed-source-note" role="status"><span title={removedSource.source.name}>Убрано: {removedSource.source.name}</span><button type="button" className="text-button" disabled={busy||sources.length>=10} onClick={restoreRemovedSource}>Вернуть</button></div>;
  const stageNotes=<>
    <EditorNotes error={error} notice={result&&seenResult!==result?'':notice} onError={()=>setError('')} onNotice={()=>setNotice('')}>
      {draftProblem&&<div className="alert error" role="alert"><Glyph name="warning-circle-fill"/><span>{draftProblem}</span><button type="button" className="text-button" disabled={busy} onClick={discardDraft}>Удалить старый черновик</button></div>}
    </EditorNotes>
    {job&&job!=='subtitles'&&<TaskProgressPanel kind={job} progress={progress} onCancel={cancel}/>}
  </>;
  const frame=Math.min(Math.ceil(outputTotal*settings.fps),1+Math.floor(previewClock*settings.fps+1e-7)),saved=!draftProblem;
  const cutDock=full&&<div id="player-cut-dock" className="player-cut-dock" tabIndex={-1}><FullVideoTimeline activeEditor={tab==='edit'} onClipEdit={editClip} fps={settings.fps} sources={sources} previewPosition={previewClock} segments={timeline} onSeek={seekTimeline} onCut={removeRange} onKeep={keepRange} onPreviewRange={previewRange} playingRange={transport.playing&&transport.endAt!==null} onCutMusic={removeMusicRange} onTrimMusicTail={()=>removeMusicRange(total,musicDuration,{preview:false})} onDetachMusic={music?detachSound:undefined} onRestoreMusic={!music&&detached?restoreDetached:undefined} musicFile={music?.file} musicRanges={musicEdit.ranges} musicDuration={musicDuration} musicName={music?.name} words={subtitleWords} layers={settings.soundLayers?.map(l=>({...l,length:layerLengths[l.soundId]}))} total={total} checks={checks} busy={busy} blockedReason={pending?'Подключи исходник или выбери открытое видео.':undefined} canUndo={editHistory.canUndo()} canRedo={editHistory.canRedo()} onUndo={()=>travelHistory('undo')} onRedo={()=>travelHistory('redo')}/></div>;
  return <>
    <a className="skip" href="#workspace">К содержимому</a>
    <TopBar home={()=>changeTab('auto')}/>
    <Resume blocked={busy} onGo={(kind,pressed)=>{showMontage(kind);if(pressed&&tab!=='auto')changeTab('auto');}}/>
    <Rail page={tab} select={changeTab} disabled={busy} job={filmJob??autoJob} offline={offline} saving={offlineLoading} onOffline={()=>void installOffline()} onBackups={openBackups}/>
    <main id="workspace">
      {(offlineMessage||buildNote)&&<p className="offline-status" role="status"><ToolIcon name={offlineMessage?'offline':'auto'}/>{offlineMessage||buildNote}<button className="dismiss-tool" aria-label={offlineMessage?'Закрыть статус офлайн-копии':'Закрыть сообщение'} onClick={()=>offlineMessage?setOfflineMessage(''):setBuildNote('')}><ToolIcon name="close"/></button></p>}
      <div id="videos-panel" role="tabpanel" aria-labelledby="tab-videos" hidden={tab!=='videos'}>{tab==='videos'&&<VideoArchive onBusyChange={setArchiveBusy} onUseInEditor={useArchiveVideo} onOpenEditor={()=>changeTab('edit')}/>}</div>
      <div id="auto-panel" role="tabpanel" aria-labelledby="tab-auto" hidden={tab!=='auto'}>{tab==='auto'&&<MontageModes blocked={busy}><AutoPanel blocked={busy} waiting={autoWaiting} onWaited={()=>setAutoWaiting(null)} onEdit={editReel} onFeed={()=>changeTab('import')}/></MontageModes>}</div>
      <div id="import-panel" role="tabpanel" aria-labelledby="tab-import" hidden={tab!=='import'}><KuaishouPanel active={tab==='import'} onAuto={chosen=>startAuto([chosen])} onBusyChange={setImportBusy} onUseInEditor={async(files,separate,reviewAt)=>{
        if(reviewAt!==undefined&&pending)throw new Error('Сначала подключи исходники открытого проекта во вкладке «Видео».');
        const existing=reviewAt!==undefined&&files.length===1?sources.find(s=>sameRecording(s.file,files[0])):undefined;
        if(reviewAt!==undefined&&!existing&&sources.length>=10)throw new Error('В проекте уже 10 записей. Убери одну во вкладке «Видео».');
        // A clip that comes down once more is another file for the browser, but the same recording.
        const fresh=files.filter(file=>!sources.some(s=>sameRecording(s.file,file)));if(!fresh.length)setNotice('Эти записи уже в проекте.');
        if(fresh.length&&!await addFiles(fresh))throw new Error(refusal.current||'Не удалось добавить видео. Проверь формат и лимит длительности (5 минут).');
        if(reviewAt!==undefined){
          if(existing&&full){
            const first=timeline.findIndex(c=>c.sourceId===existing.id);
            if(first<0)throw new Error('Все фрагменты этой записи вырезаны. Верни их в редакторе.');
            const at=timeline.findIndex(c=>c.sourceId===existing.id&&reviewAt>=c.start&&reviewAt<c.start+c.duration);
            const index=at<0?first:at;
            const offset=timeline.slice(0,index).reduce((sum,c)=>sum+c.duration,0);
            commandPreview(offset+(at<0?0:reviewAt-timeline[index].start),false);
          }else if(full)commandPreview(total+reviewAt,false);
          else setSelectedId(existing?.id??sourceKey(files[0]));
          setTab('edit');sections.open('edit');
          requestAnimationFrame(()=>document.querySelector('#edit-panel .preview-panel')?.scrollIntoView({block:'start'}));
          return;
        }
        const mix=arrivingMix({recordings:pending?1:sources.length,sound:!!music,awaited:!!restoredMusicName.current,gameVolume:settings.gameVolume,layered:hasOwnSound()},separate);
        if(separate&&mix.takesSound){setDetached(null);stopPreview();invalidate();restoredMusicName.current=null;setMusic({file:separate.file,url:sourceUrls.create(separate.file),name:separate.name,duration:separate.duration,analysis:null});setSelectedSoundId(separate.id);updateSettings({...mix.settings,soundLayers:settingsRef.current.soundLayers?.filter(layer=>layer.soundId!==separate.id),voiceSubtitles:settings.voiceSubtitles?.soundId===separate.id?settings.voiceSubtitles:undefined});}
        else{updateSettings(mix.settings);if(separate&&separate.id!==selectedSoundId)setNotice(`Твоя озвучка осталась. Звук «${separate.name}» можно наложить во вкладке «Звуки».`);}
        setTab('edit');sections.open('edit');}}/></div>
      <div id="edit-panel" role="tabpanel" aria-labelledby="tab-edit" hidden={tab!=='edit'}
        onDragOver={event=>{if(!busy&&event.dataTransfer.types.includes('Files'))setDragging(true);}} onDragLeave={event=>{if(!(event.relatedTarget instanceof Node&&event.currentTarget.contains(event.relatedTarget)))setDragging(false);}} onDrop={()=>setDragging(false)}>
      {tab==='edit'&&!starting&&<>
        <InBar side="left"><h1 className="bar-title" title={activeProject?.name}>{activeProject?.name??'Новый монтаж'}</h1><p className="bar-note" role="status" data-warn={!saved||undefined}><Glyph name={saved?'check':'warning-circle'} size={15}/><span>{draftProblem?'Черновик не сохраняется':(draftStatus||'Автосохранение включено').replace(' · ',', ')}</span></p></InBar>
        <InBar side="right">
          {result&&seenResult===result&&<button type="button" className="btn plain result-again" onClick={()=>{stopPreview();/* after the effect that puts it away */setTimeout(()=>setSeenResult(null));}}><Glyph name="check-circle-fill"/><span>MP4 готов</span></button>}
          <button type="button" className="btn plain desk-key" disabled={busy} title="Открыть проект" aria-label="Открыть проект" onClick={()=>showProjects('open')}><Glyph name="folder-open"/><span>Открыть</span></button>
          <button type="button" className="btn plain desk-key" disabled={busy||!sources.length&&!pending} title="Сохранить проект (Ctrl+S)" aria-label="Сохранить проект" onClick={()=>showProjects('save')}><Glyph name="floppy-disk"/><span>Сохранить</span></button>
          <button type="button" className="btn plain desk-key" disabled={busy||!sources.length||!!pending} title="Собрать из этих записей готовый ролик с твоей озвучкой. Этот монтаж не изменится" aria-label="Автомонтаж" onClick={()=>startAuto(sources.map(s=>({file:s.file})))}><Glyph name="lightning"/><span>Автомонтаж</span></button>
          {result?<a className="btn solid" href={result.url} download={result.name}><Glyph name="download-simple"/>Скачать MP4</a>:<button type="button" className="btn solid" disabled={busy||!valid} title={valid||busy?'Скачать MP4 (Ctrl+Enter)':checks.find(check=>check.kind==='error')?.message} onClick={()=>void doExport()}><Glyph name="download-simple"/>{job==='export'?`Собираю, ${Math.round(clamp(progress.progress,0,1)*100)}%`:'Скачать MP4'}</button>}
        </InBar>
      </>}
      {starting&&<EditorStart busy={busy} over={dragging} settings={settings} draft={<>{draftCard}{removedNote}</>} onPick={id=>updateSettings(applyPreset(settings,id))} onAdd={()=>fileInput.current?.click()} onOpen={()=>showProjects('open')} onImport={()=>changeTab('import')} onArchive={()=>changeTab('videos')}>{stageNotes}</EditorStart>}
      <ProjectShelf mode={shelf} active={activeProject} busy={busy} starting={starting&&tab==='edit'}
        defaultName={sources[0]?.name.replace(/\.[^.]+$/,'')||'Мой монтаж'} sourceBytes={sources.reduce((n,s)=>n+s.file.size,0)}
        canSave={!pending&&!!sources.length} onSave={storeSnapshot} onRestore={openSnapshot} onCancel={()=>setShelf(null)}
        onBrowse={()=>showProjects('open')} onRemove={id=>{if(activeProject?.id===id)setActiveProject(null);}}
        onJson={()=>{setShelf(null);projectInput.current?.click();}} onDownload={()=>{setShelf(null);saveProject();}}/>
      <input ref={projectInput} type="file" accept=".json,application/json" hidden onChange={event=>void loadProject(event.target.files?.[0])}/>
      <input ref={fileInput} id="video-input" type="file" accept="video/*,.mkv" multiple hidden onChange={event=>void addFiles(event.target.files)}/>
      <div id="desk" hidden={starting} className="desk edit-desk" data-focus={focusMode&&!!activeSource||undefined} data-over={dragging||undefined}>
        <aside tabIndex={-1} className="bin" aria-label="Записи и звуки">
          <Tabs label="Записи и звуки" value={bin} onChange={setBin} tabs={{'edit-clips':'Записи','edit-sounds':'Звуки'}}/>
          <div className="bin-page source-bin" role="tabpanel" aria-labelledby="side-edit-clips" hidden={bin!=='edit-clips'}>
            <button type="button" className="btn" disabled={busy||sources.length>=10} title="MP4, MOV, WebM или MKV до 1,5 ГБ. До 10 записей, вместе до 5 минут" onClick={()=>fileInput.current?.click()}><Glyph name="plus"/>Добавить записи</button>
            {!starting&&draftCard}
            <ul className="source-list">{sources.map((source,index)=><li className="source-row" key={source.id} data-selected={source.id===selectedId||undefined}>
              <button type="button" className="source-open" disabled={busy} aria-current={source.id===selectedId||undefined} onClick={()=>selectSourceForPreview(source.id)}><span className="source-thumb" style={source.thumbnail?{backgroundImage:`url(${source.thumbnail})`}:undefined}>{!source.thumbnail&&<Glyph name="film-strip"/>}</span><span className="source-copy"><strong title={source.name}>{source.name}</strong><small>{clock(source.duration)}, {sizeLabel(source.file.size)}</small></span></button>
              <span className="source-keys">{full&&!pending&&sources.length>1&&<>
                <button type="button" className="icon-button" disabled={busy||!index} aria-label={'Переместить выше: '+source.name} title="Раньше в монтаже" onClick={()=>moveSource(index,-1)}><Glyph name="arrow-up" size={15}/></button>
                <button type="button" className="icon-button" disabled={busy||index===sources.length-1} aria-label={'Переместить ниже: '+source.name} title="Позже в монтаже" onClick={()=>moveSource(index,1)}><Glyph name="arrow-down" size={15}/></button></>}
                <button type="button" className="icon-button" disabled={busy} onClick={()=>removeSource(source.id)} aria-label={'Убрать '+source.name} title="Убрать из монтажа"><Glyph name="x" size={15}/></button></span>
            </li>)}</ul>
            {!starting&&removedNote}
          </div>
          <div className="bin-page audio-shelf" role="tabpanel" aria-labelledby="side-edit-sounds" hidden={bin!=='edit-sounds'}>
            <SoundLibrary onLayer={addSoundLayer} layerIds={settings.soundLayers?.map(layer=>layer.soundId)} addLabel="Добавить звук" selectionLabel="В ролике" disabled={busy} active={tab==='edit'&&!starting&&!focusMode&&bin==='edit-sounds'} selectedId={selectedSoundId} currentName={music?.name||null} onSelect={useSavedSound} onRename={sound=>{if(selectedSoundId===sound.id)setMusic(current=>current?{...current,name:sound.name}:current);}} onBusyChange={value=>{if(value)stopPreview();setLibraryBusy(value);}} onListen={stopPreview}/>
          </div>
        </aside>
        <section className="stage monitor preview-panel" data-format={settings.format} tabIndex={-1} aria-labelledby="preview-title"><h2 id="preview-title" className="sr-only">{previewing?'Смотрим монтаж':'Предпросмотр'}</h2>
          <div className="preview-stage">{activeSource?<div className={'video-screen '+settings.fit+' '+settings.format}><canvas ref={canvasRef} width={settings.format==='landscape'?640:360} height={settings.format==='landscape'?360:640} className="blur-backdrop" hidden={settings.fit!=='blur'} aria-hidden="true"/><video ref={videoRef} src={activeSource.url} playsInline disablePictureInPicture={full} controlsList="nofullscreen" preload="metadata" style={light?{...picture,filter:light}:picture} onLoadedData={drawBackdrop} onSeeked={drawBackdrop} onError={event=>setError(previewProblem(event.currentTarget.error?.code,clock(positionRef.current)))}/>{full&&<canvas ref={bridgeRef} hidden aria-hidden="true" className="monitor-bridge" style={picture}/>}<BrandPreview settings={settings}/>{introText&&!pending&&(full||previewing)&&<IntroTitlePreview {...outputShape} y={settings.introTitle?.y} text={introText} position={positionRef} time={previewClock} playing={previewing}/>}{!pending&&timeline.length>0&&(full||previewing)&&<OverlayPreview {...outputShape} settings={settings} segments={timeline} duration={outputTotal} position={positionRef} time={previewClock} playing={previewing}/>}{subtitleTrack&&!pending&&(full||previewing)&&<SubtitlePreview {...outputShape} look={settings.captions} words={subtitleWords} position={positionRef} playing={previewing} time={previewClock}/>}{guides.overlay}{canStep&&<button type="button" className="monitor-hit" aria-label={previewing?'Поставить монтаж на паузу':'Воспроизвести монтаж'} disabled={busy} onClick={()=>void playMontage()}/>}</div>:!pending&&<p className="empty-preview">Добавь запись, и она появится здесь.</p>}</div>
          <div className="transport montage-transport" role="group" aria-label="Управление монтажом">
            <input aria-label="Перемотка монтажа" type="range" min="0" max={outputTotal||1} step="any" value={previewClock} disabled={busy||!canStep} style={{'--v':`${outputTotal?previewClock/outputTotal*100:0}%`} as React.CSSProperties} onChange={e=>seekTimeline(Number(e.target.value))}/>
            <div className="timecode transport-time" aria-label="Время"><b>{timecode(previewClock)}</b><span>/ {timecode(outputTotal)}</span>{canStep&&<span className="frame-number" title="Номер кадра в монтаже">кадр {frame}</span>}</div>
            <div className="transport-keys" aria-label="Воспроизведение" role="group">
              <button type="button" className="icon-button frame-back" disabled={busy||!canStep||previewClock<=0} title="Предыдущий кадр (Shift ←)" aria-label="Предыдущий кадр" onClick={()=>step(-1)}><Glyph name="caret-down"/></button>
              <button type="button" className="icon-button play transport-toggle" disabled={busy||!canStep} title={previewing?'Пауза (пробел)':'Смотреть (пробел)'} aria-label={previewing?'Пауза':'Смотреть монтаж'} onClick={()=>void playMontage()}><Glyph name={previewing?'pause-fill':'play-fill'} size={22}/></button>
              <button type="button" className="icon-button frame-next" disabled={busy||!canStep||previewClock>=outputTotal} title="Следующий кадр (Shift →)" aria-label="Следующий кадр" onClick={()=>step(1)}><Glyph name="caret-down"/></button>
            </div>
            <div className="transport-end" role="group" aria-label="Вид">{activeSource&&<>{guides.buttons}<i className="cut-rule"/>
              <button type="button" className="icon-button focus-toggle" aria-pressed={focusMode} aria-label={focusMode?'Вернуть панели':'Фокус'} title={focusMode?'Вернуть панели (Esc)':'Спрятать панели'} onClick={()=>setFocusMode(!focusMode)}><Glyph name="sidebar-simple"/></button>
              <PreviewFullscreen disabled={busy} target={()=>videoRef.current?.closest<HTMLElement>('.preview-panel')||null}/></>}</div>
          </div>
          {(guides.hint||holdMusic&&previewClock>=total&&previewClock<outputTotal)&&<p className="stage-hint" role="status">{holdMusic&&previewClock>=total&&previewClock<outputTotal?'Видео кончилось, звук доигрывает на последнем кадре.':guides.hint}</p>}
          {recoveryActions}{!starting&&stageNotes}
          {result&&<FinishedVideo result={result} busy={busy} hidden={seenResult===result} onVideos={()=>changeTab('videos')} onBack={()=>{setNotice('');setSeenResult(result);}}/>}
          <audio ref={audioRef} hidden/><p className="sr-only" aria-live="polite">{previewing?'Воспроизводится монтаж':''}</p>
        </section>
        <aside className="inspector settings-panel" tabIndex={-1} aria-label="Настройки видео">
          <Tabs label="Настройки видео" value={side} onChange={setSide} tabs={{'edit-frame':'Кадр','edit-sound':'Звук','edit-text':'Надписи','edit-export':'Экспорт'}}/>
          <div className="inspector-page" role="tabpanel" aria-labelledby="side-edit-frame" hidden={side!=='edit-frame'}><fieldset disabled={busy}>
            <section>
              <div className="field"><span>Формат</span><div className="switch wide" id="format" role="group" aria-label="Формат">{([['vertical','9:16, ТикТок'],['landscape','16:9, YouTube']] as const).map(([format,name])=><button type="button" key={format} aria-pressed={settings.format===format} onClick={()=>{if(settings.format!==format)updateSettings({format});}}>{name}</button>)}</div></div>
              <label className="field" htmlFor="fit"><span>Как вписать запись</span><select id="fit" value={settings.fit} onChange={event=>updateSettings({fit:event.target.value as EditSettings['fit']})}><option value="blur">Весь кадр и размытый фон</option><option value="crop">Заполнить экран, края обрежу</option><option value="contain">Весь кадр и чёрные поля</option></select></label>
              {settings.fit==='blur'&&settings.pictureShape!==undefined&&sourceShape>outputShape.width/outputShape.height+.02&&<Slider name="Сколько видно по ширине" said={Math.round(Math.min(1,settings.pictureShape/sourceShape)*100)+'%'} min={outputShape.width/outputShape.height} max={sourceShape} step={.005} value={Math.min(sourceShape,settings.pictureShape)} onChange={pictureShape=>updateSettings({pictureShape})}/>}
              {(settings.fit==='crop'||settings.fit==='blur'&&settings.pictureShape!==undefined&&sourceShape>outputShape.width/outputShape.height+.02)&&<Slider name="Центр кадра" said={Math.round(settings.cropX*100)+'%'} min={0} max={1} step={.01} value={settings.cropX} onChange={cropX=>updateSettings({cropX})}/>}
            </section>
            {full&&activeSource&&<section><h3>Срезать лишнее</h3>
              <Slider name="Сверху" title="Чужой канал или название чужого чита" said={Math.round((settings.cutTop??0)*100)+'%'} min={0} max={Math.max(.25,settings.cutTop??0)} step={.005} value={settings.cutTop??0} onChange={cut=>updateSettings({cutTop:cut||undefined})}/>
              <Slider name="Снизу" title="Версия игры, дата и пинг" said={Math.round((settings.cutBottom??0)*100)+'%'} min={0} max={Math.max(.25,settings.cutBottom??0)} step={.001} value={settings.cutBottom??0} onChange={cut=>updateSettings({cutBottom:cut||undefined})}/></section>}
            <BrandControls settings={settings} onChange={updateSettings}/>
          </fieldset></div>
          <div className="inspector-page" role="tabpanel" aria-labelledby="side-edit-sound" hidden={side!=='edit-sound'}>
            <section className="music-controls"><h3>Озвучка или музыка</h3>
              {music?<><div className="layer-name"><strong title={music.name}>{music.name}</strong><button type="button" className="icon-button" disabled={busy||!!pending} title="Убрать звук из ролика" aria-label="Убрать звук" onClick={detachSound}><Glyph name="trash" size={16}/></button></div>
                <label className="field beside"><span>Начать с, секунд</span><input type="number" min="0" max={Math.max(0,music.duration-.1)} step=".1" value={settings.musicStart} disabled={busy||!!settings.musicRanges} title={settings.musicRanges?'Начало задано вырезками на звуковой дорожке':undefined} onChange={event=>updateSettings({musicStart:clamp(Number(event.target.value)||0,0,Math.max(0,music.duration-.1))})}/></label>
                {settings.musicRanges&&<div><button type="button" className="text-button" disabled={busy} onClick={()=>updateSettings({musicRanges:undefined})}>Вернуть звук без вырезок</button></div>}
                {musicEdit.issue?<p className="warn-line">{musicEdit.issue}</p>:musicDuration<total&&<small>Кончится на {timecode(musicDuration)}, раньше видео.</small>}</>:
              <><p>Пока слышно только игру.</p><div className="pair"><button type="button" className="btn" disabled={busy} onClick={pickSound}>Выбрать звук</button>{detached&&<button type="button" className="btn" disabled={busy||!!pending} title={detached.track.name} onClick={restoreDetached}>Вернуть убранный</button>}</div></>}
            </section>
            <EditorSoundMixer projectFiles={projectLayers} layers={settings.soundLayers} onChange={soundLayers=>updateSettings({soundLayers,gameVolume:followGameVolume(settings.gameVolume,hasOwnSound(),hasOwnSound(soundLayers))})} onLengths={setLayerLengths} disabled={busy} positionRef={positionRef} serial={transport.serial} playing={tab==='edit'&&previewing&&!pending&&!busy} duration={outputTotal} gameVolume={settings.gameVolume} onGameVolume={gameVolume=>updateSettings({gameVolume})} musicName={music?.name} musicVolume={settings.musicVolume} onMusicVolume={musicVolume=>updateSettings({musicVolume})}/>
          </div>
          <div className="inspector-page" role="tabpanel" aria-labelledby="side-edit-text" hidden={side!=='edit-text'}>
            {music&&selectedSoundId?<SubtitleControls key={selectedSoundId} track={subtitleTrack} disabled={busy} progress={job==='subtitles'?progress.message:''} problem={subtitleProblem?.id===selectedSoundId?subtitleProblem.text:''} onToggle={()=>void toggleSubtitles()} onRegenerate={()=>void toggleSubtitles(true)} onCancel={cancel} onChange={updateSubtitleTrack}>
              {settings.captions&&<Slider name="Высота субтитров" said={Math.round(settings.captions.y*100)+'%'} min={.3} max={.92} step={.005} value={settings.captions.y} onChange={y=>updateSettings({captions:{...settings.captions!,y}})}/>}
            </SubtitleControls>:<section aria-label="Субтитры озвучки"><Toggle name="Субтитры" note="Сделаю по озвучке, сначала поставь её на дорожку" on={false} disabled onChange={()=>{}}/><div><button type="button" className="text-button" disabled={busy} onClick={pickSound}>Выбрать озвучку</button></div></section>}
            <fieldset disabled={busy}>
              <IntroTitleControls title={settings.introTitle} canPreview={!pending&&timeline.length>0} onChange={introTitle=>updateSettings({introTitle})} onPreview={()=>playMontage(true)}/>
              <OverlayControls settings={settings} segments={timeline} canPreview={!busy&&!pending&&timeline.length>0} onChange={updateSettings} onPreview={outro=>commandPreview(Math.max(0,outputTotal-outro.seconds-.4),true)}/>
            </fieldset>
          </div>
          <div className="inspector-page" role="tabpanel" aria-labelledby="side-edit-export" hidden={side!=='edit-export'}>
            <fieldset disabled={busy}><section>
              <div className="field"><span>Готовые настройки</span><FormatPicker settings={settings} disabled={busy} onPick={id=>updateSettings(applyPreset(settings,id))}/></div>
              <div className="pair"><label className="field"><span>Разрешение</span><select aria-label="Разрешение экспорта" value={settings.resolution} onChange={event=>updateSettings({resolution:Number(event.target.value) as 720|1080})}><option value="1080">1080p</option><option value="720">720p, быстрее</option></select></label><label className="field"><span>Плавность</span><select aria-label="Кадров в секунду" value={settings.fps} onChange={event=>updateSettings({fps:Number(event.target.value) as EditSettings['fps']})}><option value="60">60 fps</option>{settings.fps===48&&<option value="48">48 fps, как в записи</option>}<option value="30">30 fps, быстрее</option></select></label></div>
            </section></fieldset>
            <section><h3>Что получится</h3><ul className="facts"><li><span>Файл</span><span>MP4, H.264 и AAC</span></li><li><span>Кадр</span><span>{outputShape.width}×{outputShape.height}</span></li><li><span>Длина</span><span>{timecode(outputTotal)}{edited?'':', целиком'}</span></li>{activeSource&&<li><span>Исходник</span><span>{activeSource.width}×{activeSource.height}</span></li>}</ul></section>
            {full&&settings.format==='vertical'&&!pending&&total>0&&<OpeningReview busy={busy} reviewing={previewing&&transport.endAt===3} canTrim={!previewing&&previewClock>=.1&&previewClock<=total-.2+1e-9} position={previewClock} onPreview={()=>!previewing?playMontage(true,3):stopPreview()} onTrim={()=>removeRange(0,positionRef.current,{opening:true})}/>}
          </div>
        </aside>
        {cutDock}
      </div>
      </div>
    </main>
    <dialog ref={backups} className="workspace-help" aria-labelledby="backups-title" onKeyDown={event=>event.stopPropagation()} onClick={event=>{if(event.target===event.currentTarget)backups.current?.close();}}><div>
      <header><h2 id="backups-title">Копия звуков и проектов</h2><button type="button" className="dismiss-tool" aria-label="Закрыть" onClick={()=>backups.current?.close()}><Glyph name="x"/></button></header>
      <div className="backups-body"><p>Звуки, проекты и готовые видео лежат только в этом браузере. Очистка данных сайта их удалит, поэтому важное держи и отдельно.</p><SoundBackup disabled={busy} onBusyChange={setLibraryBusy}/><p>Проект переносится файлом JSON: «Сохранить», потом «Скачать JSON без файлов». Исходные видео понадобятся те же.</p></div>
    </div></dialog>
  </>;
}
createRoot(document.getElementById('root')!).render(<AppBoundary><App/></AppBoundary>);
