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

export function exportFileName(names:readonly string[],settings:Pick<EditSettings,'resolution'|'fps'|'logoOpacity'>):string{
  const raw=names[0]?.replace(/\.[^.]+$/,'')||'video';
  const clean=Array.from(raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').trim()).slice(0,90).join('')||'video';
  return `${clean}${names.length>1?'-plus-'+(names.length-1):''}-${settings.resolution}p${settings.fps}${(settings.logoOpacity||0)>0?'-hsoftt':''}.mp4`;
}

/** Why a chosen file is no recording. A name without an ending says nothing about what is inside, so the browser may try it. */
export function recordingIssue(file:Pick<File,'name'|'size'|'type'>):string|null{
  if(!file.size)return 'файл пустой, в нём 0 байт.';
  if(file.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)||!file.type&&!/\.[^.\s]+$/.test(file.name))return null;
  return 'нужен видеофайл.';
}

/** Words after a piece was deleted: its own sound went with it, only what was laid over the picture stays. */
export function removedNote(ownSound:boolean):string{
  return ownSound?'Фрагмент удалён вместе со своим звуком. Озвучка и музыка остались на месте.':'Фрагмент удалён вместе со своим звуком.';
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

export function exportErrorHint(message:string):string|null{
  if(/out of memory|memory access|allocation|Array buffer allocation/i.test(message))return 'Не хватило памяти. Закрой тяжёлые вкладки и попробуй быстрый режим 720p / 30 fps. Исходное видео не менялось.';
  if(/WORKERFS.*unavailable|memory-copy fallback/i.test(message))return 'Этот браузер не умеет читать большой файл без копирования. Открой редактор в свежем Chrome или Edge на компьютере.';
  if(/exceed.*(250|242).*MiB|intermediates exceed/i.test(message))return 'Готовый файл не поместился в безопасный лимит памяти. Попробуй 720p / 30 fps; сокращать запись автоматически мы не будем.';
  if(/exceeded|превысил.*минут|не отвечает/i.test(message))return 'Обработка не успела завершиться. Попробуй 720p / 30 fps и держи вкладку открытой. Исходник сохранён без изменений.';
  if(/Could not load.*encoder|ffmpeg assets/i.test(message))return 'Не удалось загрузить видеодвижок. Проверь интернет или обнови офлайн-копию приложения.';
  if(/Decoder error|decoding error|Could not inspect the recording/i.test(message))return 'Запись повреждена: в ней есть место, которое не читается. Вырежи его с запасом в несколько секунд после него или возьми другую копию файла. Исходник не менялся.';
  if(/video.track verification|duration verification|partial video|partial result/i.test(message))return 'Проверка готового видео не прошла. Неполный файл не выдаём. Попробуй быстрый режим или другой исходник.';
  return null;
}
