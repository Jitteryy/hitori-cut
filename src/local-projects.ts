import {parseProject,type Project} from './project';
import {audioRanges} from './audio-timeline';
import type {EditorDraft} from './draft';

// Named snapshots are opt-in and separate from the lightweight autosave and MP4 gallery.
const META='index', MEDIA='media';
export const PROJECT_LIMIT=20, PROJECT_BYTES=4*1024**3;
export type LocalProjectInfo={
  id:string; revision:string; name:string; savedAt:number; count:number; duration:number;
  bytes:number; vertical:boolean; cover?:string;
};
export type ProjectAudio={file:File;id:string|null;duration:number};
export type ProjectMedia={videos:File[];music:ProjectAudio|null;layers:Record<string,File>};
export type LocalProject=ProjectMedia & {project:Project;position:number;info:LocalProjectInfo};
type Payload=ProjectMedia & {json:string;position:number};
type SaveRequest=Payload & {name:string;cover?:string;replace?:LocalProjectInfo};

function friendly(error:unknown){
  if(error instanceof DOMException){
    if(error.name==='QuotaExceededError')return new Error('В браузере недостаточно места. Освободи место или скачай проект в JSON.');
    if(error.name==='NotReadableError')return new Error('Исходный файл больше не читается. Подключи его заново.');
  }else if(error instanceof Error)return error;
  return new Error('Браузер не смог открыть локальные проекты. Скачай JSON и сохрани исходники отдельно.');
}
function database(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    if(!globalThis.indexedDB)throw new Error('Для локальных проектов нужен браузер с IndexedDB.');
    const req=indexedDB.open('hitori-cut-local-projects',1);
    req.onupgradeneeded=()=>{req.result.createObjectStore(META,{keyPath:'id'});req.result.createObjectStore(MEDIA);};
    req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();resolve(req.result);};
    req.onerror=()=>reject(req.error);
  });
}
async function run<T>(mode:IDBTransactionMode,media:boolean,work:(tx:IDBTransaction,result:(v:T)=>void,fail:(reason:unknown)=>void)=>void){
  let db:IDBDatabase|undefined;
  try{
    db=await database();
    const tx=db.transaction(media?[META,MEDIA]:[META],mode);
    return await new Promise<T>((resolve,reject)=>{
      let outcome:T,failure:unknown;
      const fail=(reason:unknown)=>{failure=reason;tx.abort();};
      tx.oncomplete=()=>resolve(outcome);
      tx.onabort=()=>reject(failure??tx.error);
      try{work(tx,value=>{outcome=value;},fail);}catch(e){fail(e);}
    });
  }catch(e){throw friendly(e);}finally{db?.close();}
}
export function listLocalProjects(){
  return run<LocalProjectInfo[]>('readonly',false,(tx,result)=>{
    const req=tx.objectStore(META).getAll();
    req.onsuccess=()=>result(req.result.sort((a,b)=>b.savedAt-a.savedAt));
  });
}
function title(value:string){
  if(typeof value!=='string'||!value.trim()||value.trim().length>80||/[\x00-\x1f\x7f]/.test(value))throw new Error('Введи название проекта до 80 символов.');
  return value.trim();
}
function checkRevision(current:LocalProjectInfo|undefined,expected:LocalProjectInfo){
  if(!current||current.revision!==expected.revision)throw new Error('Проект уже изменён в другой вкладке. Обнови список или сохрани новую копию.');
}
function checkPayload({videos,music,layers,json,position}:Payload){
  const project=parseProject(json);
  if(!project.sources.length||!project.settings.keepFullVideo||videos.length!==project.sources.length||!Number.isFinite(position)||position<0)throw new Error('Подключи все исходные видео перед сохранением.');
  let bytes=0;
  function add(file:File){
    if(!(file instanceof Blob)||!file.size)throw new Error('Не удалось прочитать файл проекта.');
    bytes+=file.size;
  }
  videos.forEach((file,i)=>{
    add(file);
    const source=project.sources[i];
    // A File can round-trip through structured cloning as a plain Blob.
    if(file.size!==source.size||('name' in file&&(file.name!==source.name||file.lastModified!==source.lastModified)))throw new Error('Исходное видео изменилось. Подключи его заново.');
  });
  if(!!project.musicName!==!!music)throw new Error('Сначала подключи основной звук проекта.');
  if(music){
    add(music.file);
    if(!Number.isFinite(music.duration)||music.duration<=0)throw new Error('Недопустимая длина звука.');
    audioRanges(music.duration,project.settings.musicStart,project.settings.musicRanges);
  }
  const tracks=project.settings.soundLayers??[];
  if(Object.keys(layers).length!==tracks.length)throw new Error('Проверь дополнительные звуковые дорожки.');
  for(const track of tracks)add(layers[track.soundId]);
  return {project,bytes};
}
export async function saveLocalProject({name,cover,replace,...body}:SaveRequest){
  const normalized=title(name),{project,bytes}=checkPayload(body);
  if(bytes>PROJECT_BYTES)throw new Error('Проект больше 4 ГиБ. Скачай JSON и сохрани исходники отдельно.');
  const info:LocalProjectInfo={id:replace?.id??crypto.randomUUID(),revision:crypto.randomUUID(),name:normalized,
    count:project.sources.length,duration:project.segments.reduce((n,s)=>n+s.duration,0),
    vertical:project.settings.format==='vertical',savedAt:Date.now(),bytes,
    cover:cover&&cover.length<=100000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(cover)?cover:undefined};
  return run<LocalProjectInfo>('readwrite',true,(tx,result,fail)=>{
    const index=tx.objectStore(META),req=index.getAll();
    req.onsuccess=()=>{
      try{
        const rows=req.result as LocalProjectInfo[];
        if(replace)checkRevision(rows.find(r=>r.id===replace.id),replace);
        const others=rows.filter(r=>r.id!==info.id);
        if(others.length>=PROJECT_LIMIT||others.reduce((n,r)=>n+r.bytes,bytes)>PROJECT_BYTES)throw new Error('Место для проектов закончилось. Лимит — 20 проектов или 4 ГиБ. Освободи место или скачай JSON.');
        // Never delete an earlier version until both the media and metadata commit.
        index.put(info);tx.objectStore(MEDIA).put(body,info.id);result(info);
      }catch(e){fail(e);}
    };
  });
}
export async function readLocalProject(id:string):Promise<LocalProject>{
  const {info,body}=await run<{info:LocalProjectInfo;body:Payload}>('readonly',true,(tx,result,fail)=>{
    const a=tx.objectStore(META).get(id),b=tx.objectStore(MEDIA).get(id);
    b.onsuccess=()=>{
      if(!a.result||!b.result){fail(new Error('Проект больше не найден в этом браузере.'));return;}
      result({info:a.result,body:b.result});
    };
  });
  const {project,bytes}=checkPayload(body);
  if(bytes!==info.bytes||info.count!==project.sources.length)throw new Error('Не все файлы проекта доступны. Текущий монтаж не изменён.');
  const videos=project.sources.map((source,i)=>new File([body.videos[i]],source.name,{type:body.videos[i].type,lastModified:source.lastModified}));
  return {info,project,videos,music:body.music,layers:body.layers,position:body.position};
}
/** A lightweight draft may reuse only media from the exact snapshot it was edited from.
 * Its main sound may be another one by now: then `music` is null and the caller looks for that sound, the videos are here all the same. */
export function relinkDraft(saved:LocalProject,draft:EditorDraft):LocalProject|null {
  const {linked,project,soundId}=draft;
  if(!linked||linked.id!==saved.info.id||linked.revision!==saved.info.revision||!project.settings.keepFullVideo||!project.sources.length)return null;
  const videos:File[]=[];
  for(const source of project.sources){
    const index=saved.project.sources.findIndex(s=>s.id===source.id&&s.name===source.name&&s.size===source.size&&s.lastModified===source.lastModified&&s.duration===source.duration);
    if(index<0)return null;
    videos.push(saved.videos[index]);
  }
  // A sound that got a new name in the library is still the same one. Without an id only the name tells.
  const same=saved.music?.id===soundId&&(soundId!==null||project.musicName===saved.project.musicName);
  const music=project.musicName&&same?saved.music:null;
  if(music)audioRanges(music.duration,project.settings.musicStart,project.settings.musicRanges);
  return {...saved,project,videos,music,position:linked.position};
}
export function deleteLocalProject(info:LocalProjectInfo){
  return run<void>('readwrite',true,(tx,result,fail)=>{
    const store=tx.objectStore(META),req=store.get(info.id);
    req.onsuccess=()=>{
      try{checkRevision(req.result,info);store.delete(info.id);tx.objectStore(MEDIA).delete(info.id);result();}
      catch(e){fail(e);}
    };
  });
}
