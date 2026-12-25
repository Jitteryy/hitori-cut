import type {SavedSound} from './sound-library';
import {SOUND_LIBRARY_LIMITS} from './sound-library';

const MAGIC=new TextEncoder().encode('HITORI-SOUNDS\n');
const HEADER_BYTES=MAGIC.length+4;
const MANIFEST_LIMIT=256*1024;
export const SOUND_BACKUP_LIMIT=SOUND_LIBRARY_LIMITS.totalBytes+MANIFEST_LIMIT+HEADER_BYTES;
type Entry={name:string;fileName:string;type:string;size:number;duration:number;sha256:string};
export type BackupTrack={entry:Entry;file:File};
export type BackupProgress=(done:number,total:number)=>void;
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('Работа с копией остановлена.','AbortError');};
function validText(value:unknown,max:number):value is string{return typeof value==='string'&&!!value.trim()&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value);}
function validateEntry(value:unknown):asserts value is Entry{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Некорректное описание звука в копии.');
  const v=value as Entry;
  if(!validText(v.name,SOUND_LIBRARY_LIMITS.nameLength)||!validText(v.fileName,SOUND_LIBRARY_LIMITS.fileNameLength)
    ||typeof v.type!=='string'||v.type.length>255||/[\x00-\x1f\x7f]/.test(v.type)
    ||!Number.isSafeInteger(v.size)||v.size<=0||v.size>SOUND_LIBRARY_LIMITS.fileBytes
    ||!Number.isFinite(v.duration)||v.duration<=0||v.duration>SOUND_LIBRARY_LIMITS.duration
    ||typeof v.sha256!=='string'||!/^([a-f0-9]{64})$/.test(v.sha256))throw new Error('Некорректные размеры, имя или контрольная сумма звука в копии.');
}
async function digest(file:Blob,signal?:AbortSignal):Promise<string>{
  check(signal);if(!globalThis.crypto?.subtle)throw new Error('Для проверки копии нужен HTTPS или localhost.');
  const value=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());check(signal);
  return [...new Uint8Array(value)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}

/** Blob parts preserve original files without a full-library ArrayBuffer or base64 expansion. */
export async function createSoundBackup(sounds:readonly SavedSound[],load:(id:string)=>Promise<File>,options:{signal?:AbortSignal;onProgress?:BackupProgress;/** What else to write beside a sound. Readers that do not know it skip it. */about?:(sound:SavedSound)=>object}={}):Promise<Blob>{
  if(!sounds.length)throw new Error('В библиотеке пока нет звуков для копии.');
  if(sounds.length>SOUND_LIBRARY_LIMITS.tracks)throw new Error('В копии не может быть больше 100 звуков.');
  const entries:Entry[]=[],files:File[]=[];let total=0;
  for(const sound of sounds){
    check(options.signal);const file=await load(sound.id);check(options.signal);
    if(file.size!==sound.size)throw new Error('Размер сохранённого звука изменился. Копия не создана.');
    const storedHash=/^sound-([a-f0-9]{64})$/.exec(sound.id)?.[1],actualHash=await digest(file,options.signal);
    if(storedHash&&storedHash!==actualHash)throw new Error(`Звук «${sound.name}» в библиотеке повреждён. Копия не создана.`);
    const entry:Entry={...options.about?.(sound),name:sound.name,fileName:sound.fileName,type:sound.type,size:file.size,duration:sound.duration,sha256:actualHash};
    validateEntry(entry);total+=file.size;if(total>SOUND_LIBRARY_LIMITS.totalBytes)throw new Error('Общий размер звуков превышает 500 МиБ.');
    entries.push(entry);files.push(file);options.onProgress?.(files.length,sounds.length);
  }
  const manifest=new TextEncoder().encode(JSON.stringify({version:1,entries}));
  if(manifest.length>MANIFEST_LIMIT)throw new Error('Описание библиотеки слишком большое.');
  const header=new Uint8Array(HEADER_BYTES);header.set(MAGIC);new DataView(header.buffer).setUint32(MAGIC.length,manifest.length,true);
  check(options.signal);return new Blob([header,manifest,...files],{type:'application/octet-stream'});
}

/** Validate the entire archive and every digest before callers are allowed to save a single track. */
export async function readSoundBackup(backup:Blob,options:{signal?:AbortSignal;onProgress?:BackupProgress}={}):Promise<BackupTrack[]>{
  check(options.signal);
  if(!backup||!Number.isSafeInteger(backup.size)||backup.size<HEADER_BYTES||backup.size>SOUND_BACKUP_LIMIT)throw new Error('Размер копии недопустим: максимум 500 МиБ звуков и описание.');
  const header=new Uint8Array(await backup.slice(0,HEADER_BYTES).arrayBuffer());check(options.signal);
  if(!MAGIC.every((value,index)=>header[index]===value))throw new Error('Это не резервная копия звуков HITORI CUT.');
  const length=new DataView(header.buffer).getUint32(MAGIC.length,true);
  if(length<1||length>MANIFEST_LIMIT||HEADER_BYTES+length>backup.size)throw new Error('Описание копии повреждено или обрезано.');
  let value:unknown;
  try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await backup.slice(HEADER_BYTES,HEADER_BYTES+length).arrayBuffer()));}
  catch{throw new Error('Описание копии не удалось прочитать.');}
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Некорректный формат копии.');
  const manifest=value as {version?:unknown;entries?:unknown};
  if(manifest.version!==1||!Array.isArray(manifest.entries)||manifest.entries.length<1||manifest.entries.length>SOUND_LIBRARY_LIMITS.tracks)throw new Error('Неподдерживаемая версия или число звуков в копии.');
  const entries=manifest.entries;let payload=0;
  for(const entry of entries){validateEntry(entry);payload+=entry.size;}
  if(payload>SOUND_LIBRARY_LIMITS.totalBytes||HEADER_BYTES+length+payload!==backup.size)throw new Error('Копия обрезана или содержит лишние данные. Ничего не восстановлено.');
  const tracks:BackupTrack[]=[];let offset=HEADER_BYTES+length;
  for(const raw of entries){
    const entry=raw as Entry;check(options.signal);const blob=backup.slice(offset,offset+entry.size);offset+=entry.size;
    if(await digest(blob,options.signal)!==entry.sha256)throw new Error(`Звук «${entry.name}» повреждён: контрольная сумма не совпала. Ничего не восстановлено.`);
    tracks.push({entry:{...entry},file:new File([blob],entry.fileName,{type:entry.type})});options.onProgress?.(tracks.length,entries.length);
  }
  check(options.signal);return tracks;
}
