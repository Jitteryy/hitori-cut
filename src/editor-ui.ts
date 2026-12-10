import type {EditSettings} from './contracts';

export function isLivePreviewPatch(patch:Partial<EditSettings>,current?:Pick<EditSettings,'soundLayers'>):boolean{
  const keys=Object.keys(patch);
  return keys.length>0&&keys.every(key=>{
    if(key!=='soundLayers')return ['gameVolume','musicVolume','logoOpacity','cropX','introTitle'].includes(key);
    const before=current?.soundLayers??[],after=patch.soundLayers??[];
    // Changing gain doesn't retime playback; additions, removals and offsets do.
    return before.length===after.length&&after.every((layer,i)=>layer.soundId===before[i].soundId&&layer.start===before[i].start);
  });
}

export type ExportMode = 'standard' | 'tiktok';

/** A vertical finish is an export choice, not a project edit. Keep any existing portrait framing. */
export function tiktokExportSettings(settings:EditSettings):EditSettings{
  return settings.format==='vertical'?settings:{...settings,format:'vertical',fit:'blur'};
}

export function exportFileName(names:readonly string[],settings:Pick<EditSettings,'resolution'|'fps'|'logoOpacity'>,mode:ExportMode='standard'):string{
  const raw=names[0]?.replace(/\.[^.]+$/,'')||'video';
  const clean=Array.from(raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').trim()).slice(0,90).join('')||'video';
  return `${clean}${names.length>1?'-plus-'+(names.length-1):''}-${settings.resolution}p${settings.fps}${(settings.logoOpacity||0)>0?'-hsoftt':''}${mode==='tiktok'?'-tiktok':''}.mp4`;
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
  if(/video.track verification|duration verification|partial video|partial result/i.test(message))return 'Проверка готового видео не прошла. Неполный файл не выдаём. Попробуй быстрый режим или другой исходник.';
  return null;
}
