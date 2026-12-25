import type {SavedSound} from './sound-library';

export type SoundSort = 'recent' | 'name' | 'duration';
const normalize = (value:string) => value.toLocaleLowerCase('ru').replace(/ё/g, 'е').trim();
const names = new Intl.Collator('ru', {numeric:true, sensitivity:'base'});

/** Metadata only: searching a shelf never opens or decodes audio blobs. */
export function visibleSounds(sounds:readonly SavedSound[], query:string, sort:SoundSort):SavedSound[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return sounds.filter(sound => {
    const text = normalize(sound.name + ' ' + sound.fileName);
    return words.every(word => text.includes(word));
  }).sort((a,b) => {
    if (sort === 'name') return names.compare(a.name,b.name) || b.createdAt-a.createdAt || a.id.localeCompare(b.id);
    if (sort === 'duration') return a.duration-b.duration || names.compare(a.name,b.name) || a.id.localeCompare(b.id);
    return b.createdAt-a.createdAt || a.id.localeCompare(b.id);
  });
}

/** Both identifiers matter: an external/current file may not have a library ID. */
export function canAutoSelectSound(selection:{selectedId:string|null;currentName:string|null}):boolean {
  return !selection.selectedId && !selection.currentName;
}

export function soundSizeLabel(bytes:number):string {
  if(bytes<1024*1024)return `${Math.max(1,Math.ceil(bytes/1024))} КБ`;
  return (bytes/(1024*1024)).toLocaleString('ru-RU',{maximumFractionDigits:1})+' МБ';
}

export function soundCountLabel(count:number):string {
  const last=count%10, pair=count%100;
  const word=pair>=11&&pair<=14?'звуков':last===1?'звук':last>=2&&last<=4?'звука':'звуков';
  return `${count} ${word}`;
}
