import type {Project,SavedSource} from './project';
import type {Segment,VideoSource} from './contracts';
import {fullVideoSegments,validateEditedVideo,validateFullVideo} from './full-video';
import {validateSegments} from './planner';
/** Exact IDs first; a unique name/size/duration match supports re-downloaded originals with a new mtime. */
export function findSavedSource(saved:SavedSource[],file:Pick<File,'name'|'size'>,id:string,duration:number,used:ReadonlySet<string>):SavedSource|undefined{
  if(!Number.isFinite(duration)||duration<=0)return;
  const compatible=(item:SavedSource)=>!used.has(item.id)&&item.name===file.name&&item.size===file.size&&Math.abs(item.duration-duration)<=.15;
  const exact=saved.find(item=>item.id===id&&compatible(item));if(exact)return exact;
  const matches=saved.filter(compatible);return matches.length===1?matches[0]:undefined;
}

/** A copy kept with a project is the same file. Its sound may outlast the picture, so only a file that ends before its pieces do is refused. */
export function coversPieces(id:string,pieces:readonly Segment[],measured:number):boolean{
  return pieces.every(piece=>piece.sourceId!==id||piece.start+piece.duration<=measured+.05);
}

/** The main sound of a draft in the library: by its id, or by its name when only one sound has that name. */
export function findSavedSound<T extends {id:string;name:string;fileName:string}>(sounds:readonly T[],id:string|null,name:string|null):T|undefined{
  const named=sounds.filter(item=>item.name===name||item.fileName===name);
  return sounds.find(item=>item.id===id)??(named.length===1?named[0]:undefined);
}

/** Both upload and undo-remove must finish the same pending-project recovery. */
export function reconcileProjectSources<T extends VideoSource>(sources:readonly T[],project:Pick<Project,'sources'|'segments'|'settings'>){
  const ranks=new Map(project.sources.map((source,index)=>[source.id,index]));
  const ordered=[...sources].sort((a,b)=>(ranks.get(a.id)??ranks.size)-(ranks.get(b.id)??ranks.size));
  const complete=project.sources.every(saved=>ordered.some(source=>source.id===saved.id));
  const issue=complete?(project.settings.keepFullVideo&&project.settings.videoCuts?validateEditedVideo(ordered,project.segments,3010):project.settings.keepFullVideo?validateFullVideo(ordered,fullVideoSegments(ordered),3010):project.segments.length?validateSegments(ordered,project.segments,30):null):null;
  const restored=complete&&!issue?ordered.map(source=>{const saved=project.sources.find(item=>item.id===source.id);return saved?{...source,candidates:saved.candidates.map(candidate=>({...candidate})),analyzed:!!saved.candidates.length}:source;}):ordered;
  return{sources:restored,complete:complete&&!issue,issue};
}
