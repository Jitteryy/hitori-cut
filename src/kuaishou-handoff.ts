import type {SimpleAudioSettings} from './simple-audio';

export type AppliedSound={file:File;id:string;name:string;duration:number};
export type SeparateTrack=AppliedSound&{musicStart:number;musicVolume:number;gameVolume:number};
type Item={original:File;file:File;appliedSound:AppliedSound|null;audioSettings:SimpleAudioSettings};

/** Only applied per-result state belongs in this plan; the current library selection is a draft. */
export function editorHandoff(items:readonly Item[]){
  const first=items[0];
  if(!first)throw new Error('Нет роликов для редактора.');
  const {appliedSound:sound,audioSettings:mix}=first;
  for(const item of items){
    if(item.appliedSound?.id!==sound?.id||(sound&&(item.audioSettings.originalVolume!==mix.originalVolume||
      item.audioSettings.addedStart!==mix.addedStart||item.audioSettings.addedVolume!==mix.addedVolume))){
      throw new Error('В партии разные дорожки или настройки громкости и старта. Открывай ролики по одному кнопкой «Открыть в редакторе» или примени одинаковый звук ко всей партии.');
    }
  }
  const separate:SeparateTrack|undefined=sound?{...sound,musicStart:mix.addedStart,musicVolume:mix.addedVolume,gameVolume:mix.originalVolume}:undefined;
  return {files:items.map(item=>separate?item.original:item.file),separate};
}

export function retainedBytes(items:readonly {file:File;original:File;appliedSound?:AppliedSound|null}[],selected?:File){
  const files=new Set<File>();
  for(const item of items){files.add(item.file);files.add(item.original);if(item.appliedSound)files.add(item.appliedSound.file);}
  if(selected)files.add(selected);
  return [...files].reduce((sum,file)=>sum+file.size,0);
}
