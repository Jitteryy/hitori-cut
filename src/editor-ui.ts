import type {EditSettings} from './contracts';

export function isLivePreviewPatch(patch:Partial<EditSettings>,current?:Pick<EditSettings,'soundLayers'>):boolean{
  const keys=Object.keys(patch);
  return keys.length>0&&keys.every(key=>{
    if(key!=='soundLayers')return ['gameVolume','musicVolume','logoOpacity','logoY','cropX','introTitle','captions','pictureShape','cutTop','cutBottom','killCounter','outro'].includes(key);
    const before=current?.soundLayers??[],after=patch.soundLayers??[];
    // Changing gain doesn't retime playback; additions, removals and offsets do.
    return before.length===after.length&&after.every((layer,i)=>layer.soundId===before[i].soundId&&layer.start===before[i].start);
  });
}

/** What the project window says in red; ofList: only its list could not be read. */
export type ShelfProblem={text:string;ofList?:boolean}|null;
/** The list is read again on every return to the window and takes back only its own complaint: a failed save, opening or removal is said nowhere else. */
export const afterListRead=(said:ShelfProblem,failure=''):ShelfProblem=>said&&!said.ofList?said:failure?{text:failure,ofList:true}:null;

export function exportFileName(names:readonly string[],settings:Pick<EditSettings,'resolution'|'fps'|'logoOpacity'>):string{
  const raw=names[0]?.replace(/\.[^.]+$/,'')||'video';
  const clean=Array.from(raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').trim()).slice(0,90).join('')||'video';
  return `${clean}${names.length>1?'-plus-'+(names.length-1):''}-${settings.resolution}p${settings.fps}${(settings.logoOpacity||0)>0?'-hsoftt':''}.mp4`;
}

/** Whether a chosen file may be a recording. A name without an ending says nothing about what is inside, so the browser may try it. */
export const mayBeRecording=(file:Pick<File,'name'|'type'>):boolean=>file.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)||!file.type&&!/\.[^.\s]+$/.test(file.name);

/** Words after a piece was deleted: its own sound went with it, only what was laid over the picture stays. */
export function removedNote(ownSound:boolean):string{
  return ownSound?'Фрагмент удалён вместе со своим звуком. Озвучка и музыка остались на месте.':'Фрагмент удалён вместе со своим звуком.';
}

/** A finished video goes to the person first and is copied after that: a slow or full archive may cost the copy, never the file. Returns why there is no copy. */
export async function giveOut(give:()=>void,copy:()=>Promise<unknown>):Promise<string|undefined>{
  give();
  try{await copy();}catch(error){return error instanceof Error?error.message:String(error);}
}

export function elapsedLabel(milliseconds:number):string{
  const seconds=Math.floor(Math.max(0,Number.isFinite(milliseconds)?milliseconds:0)/1000);
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
}

export function progressLabel(message:string):string{
  if(/loading local encoder/i.test(message))return 'Запускаю локальный видеодвижок';
  if(/mixing music|packaging mp4/i.test(message))return 'Добавляю звук и сохраняю MP4';
  if(/mp4 ready/i.test(message))return 'Видео готово';
  if(/rendering cut/i.test(message))return 'Обрабатываю видео';
  return message.replace(/…$/,'');
}

/** Both limits at once, so that a person who has met the one is not sent back by the other. */
const PIECE='Отрежь нужный кусок до 5 минут и до 1,5 ГБ, например в галерее телефона. Для целого матча есть «Монтаж» → «Для YouTube» → «Из своих записей».';
/** Why the editor does not take this recording. Its length is known only after it was opened. */
export function recordingProblem(file:Pick<File,'name'|'size'|'type'>,seconds?:number):string|null{
  if(file.size>1.5*1024**3)return `больше 1,5 ГБ. ${PIECE}`;
  if(!file.size)return 'файл пустой, в нём 0 байт.';
  if(!mayBeRecording(file))return 'нужен видеофайл.';
  if(seconds===undefined)return null;
  if(seconds>301)return `запись длиннее 5 минут. ${PIECE}`;
  if(seconds<.2)return 'запись слишком короткая.';
  return null;
}
/** Files with the same trouble share one sentence: five whole matches must not repeat the way out five times. */
export function refusedText(refused:readonly (readonly [name:string,why:string])[]):string{
  const names=new Map<string,string[]>();
  for(const [name,why] of refused)names.set(why,[...names.get(why)??[],name]);
  return Array.from(names,([why,list])=>list.some(Boolean)?`${list.join(', ')}: ${why}`:why).join(' ');
}

/** Said when the person has stopped the export. The faster setting is worth a word only while it is not on. The ready-made one also sets
 * the frame: a wide or a cropped video would come out as another one, so there the two lists are named. */
export const stoppedText=({resolution,fps,format,fit}:Pick<EditSettings,'resolution'|'fps'|'format'|'fit'>):string=>'Экспорт остановлен.'+(resolution<=720&&fps<=30?'':
  format==='vertical'&&fit==='blur'?' С настройкой «Быстрый» соберу скорее: 720p и 30 fps.':' Скорее соберу в 720p и 30 fps: их меняют списки «Разрешение» и «Плавность».');
/** Why the preview stopped, by the code of the media error: 3 breaks inside a recording that played well so far, 2 cannot read the file any more. */
export function previewProblem(code:number|undefined,at:string):string{
  if(code===3)return `Запись повреждена около ${at}: это место не читается. Вырежи его с запасом в несколько секунд после него или возьми другую копию файла.`;
  if(code===2)return 'Файл записи больше не читается. Проверь, что он на прежнем месте, и добавь его снова.';
  return 'Браузер не смог открыть эту запись. Попробуй MP4 с H.264.';
}

export function exportErrorHint(message:string):string|null{
  if(/out of memory|memory access|allocation|Array buffer allocation/i.test(message))return 'Не хватило памяти. Закрой тяжёлые вкладки и попробуй быстрый режим 720p / 30 fps. Исходное видео не менялось.';
  if(/WORKERFS.*unavailable|memory-copy fallback/i.test(message))return 'Этот браузер не умеет читать большой файл без копирования. Открой редактор в свежем Chrome или Edge на компьютере.';
  if(/exceed.*(250|242).*MiB|intermediates exceed/i.test(message))return 'Готовый файл не поместился в безопасный лимит памяти. Попробуй 720p / 30 fps; сокращать запись автоматически мы не будем.';
  if(/exceeded|превысил.*минут|не отвечает/i.test(message))return 'Обработка не успела завершиться. Попробуй 720p / 30 fps и держи вкладку открытой. Исходник сохранён без изменений.';
  // The last two are how the browsers say that a part of the program did not come down.
  if(/Could not load.*encoder|ffmpeg assets|dynamically imported module|Importing a module script failed/i.test(message))return 'Не удалось загрузить видеодвижок. Проверь интернет или обнови офлайн-копию приложения.';
  if(/Decoder error|decoding error|Could not inspect the recording/i.test(message))return 'Запись повреждена: в ней есть место, которое не читается. Вырежи его с запасом в несколько секунд после него или возьми другую копию файла. Исходник не менялся.';
  if(/video.track verification|duration verification|partial video|partial result/i.test(message))return 'Проверка готового видео не прошла. Неполный файл не выдаём. Попробуй быстрый режим или другой исходник.';
  return null;
}
