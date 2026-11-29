import type {SavedSource} from './project';
/** Exact IDs first; a unique name/size/duration match supports re-downloaded originals with a new mtime. */
export function findSavedSource(saved:SavedSource[],file:Pick<File,'name'|'size'>,id:string,duration:number,used:ReadonlySet<string>):SavedSource|undefined{
  if(!Number.isFinite(duration)||duration<=0)return;
  const compatible=(item:SavedSource)=>!used.has(item.id)&&item.name===file.name&&item.size===file.size&&Math.abs(item.duration-duration)<=.15;
  const exact=saved.find(item=>item.id===id&&compatible(item));if(exact)return exact;
  const matches=saved.filter(compatible);return matches.length===1?matches[0]:undefined;
}
