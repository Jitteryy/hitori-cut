import type {Project,SavedSource} from './project';
import type {Segment,VideoSource} from './contracts';
import {fullVideoSegments,validateEditedVideo,validateFullVideo} from './full-video';
import {validateSegments} from './planner';
/** Exact IDs first; a unique name/size/duration match supports re-downloaded originals with a new mtime. */
export function findSavedSource(saved:readonly SavedSource[],file:Pick<File,'name'|'size'>,id:string,duration:number,used:ReadonlySet<string>):SavedSource|undefined{
  if(!Number.isFinite(duration)||duration<=0)return;
  const compatible=(item:SavedSource)=>!used.has(item.id)&&item.name===file.name&&item.size===file.size&&sameLength(item,duration);
  const exact=saved.find(item=>item.id===id&&compatible(item));if(exact)return exact;
  const matches=saved.filter(compatible);return matches.length===1?matches[0]:undefined;
}
/** What the project waits for when a file has only the name of its recording: that one had another size. */
export function namesake<T extends Pick<SavedSource,'name'|'size'>>(saved:readonly T[],file:Pick<File,'name'|'size'>):T|null{
  const named=saved.filter(item=>item.name===file.name);
  return named.length&&!named.some(item=>item.size===file.size)?named[0]:null;
}
/** One recording, also when it has come down once more: such a copy differs only in its time. */
export const sameRecording=(a:Pick<File,'name'|'size'>,b:Pick<File,'name'|'size'>):boolean=>a.name===b.name&&a.size===b.size;

/** Browsers measure one file some hundredths of a second apart. The pieces were cut by the length in the project, so a recording takes that one back. */
const APART=.15,sameLength=(saved:SavedSource,measured:number)=>Math.abs(saved.duration-measured)<=APART;

/** Recordings on the desk that belong to an opened project, in its order. */
export function projectSources<T extends VideoSource>(desk:readonly T[],saved:readonly SavedSource[]):T[]{
  const found=desk.flatMap(source=>{
    const item=findSavedSource(saved,source.file,source.id,source.duration,new Set());
    return item?[{...source,id:item.id,duration:item.duration,candidates:item.candidates,analyzed:!!item.candidates.length}]:[];
  });
  return saved.flatMap(item=>found.find(source=>source.id===item.id)??[]);
}

/** A copy kept with a project is the same file. Its sound may outlast the picture, so only a file that ends before its pieces do is refused.
 * What was near enough to be added to the project has to be near enough to open it again. */
export function coversPieces(id:string,pieces:readonly Segment[],measured:number):boolean{
  return pieces.every(piece=>piece.sourceId!==id||piece.start+piece.duration-measured<=APART+1e-9);
}

/** The main sound of a draft in the library: by its id, or by its name when only one sound has that name. */
export function findSavedSound<T extends {id:string;name:string;fileName:string}>(sounds:readonly T[],id:string|null,name:string|null):T|undefined{
  const named=sounds.filter(item=>item.name===name||item.fileName===name);
  return sounds.find(item=>item.id===id)??(named.length===1?named[0]:undefined);
}

/** Both upload and undo-remove must finish the same pending-project recovery. */
export function reconcileProjectSources<T extends VideoSource>(sources:readonly T[],project:Pick<Project,'sources'|'segments'|'settings'>){
  const ranks=new Map(project.sources.map((source,index)=>[source.id,index]));
  const ordered=[...sources].sort((a,b)=>(ranks.get(a.id)??ranks.size)-(ranks.get(b.id)??ranks.size))
    .map(source=>{const saved=project.sources.find(item=>item.id===source.id);return saved&&sameLength(saved,source.duration)?{...source,duration:saved.duration}:source;});
  const complete=project.sources.every(saved=>ordered.some(source=>source.id===saved.id));
  const issue=complete?(project.settings.keepFullVideo&&project.settings.videoCuts?validateEditedVideo(ordered,project.segments,3010):project.settings.keepFullVideo?validateFullVideo(ordered,fullVideoSegments(ordered),3010):project.segments.length?validateSegments(ordered,project.segments,30):null):null;
  const restored=complete&&!issue?ordered.map(source=>{const saved=project.sources.find(item=>item.id===source.id);return saved?{...source,candidates:saved.candidates.map(candidate=>({...candidate})),analyzed:!!saved.candidates.length}:source;}):ordered;
  return{sources:restored,complete:complete&&!issue,issue};
}
