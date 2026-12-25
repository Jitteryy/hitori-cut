import type {Project,SavedSource} from './project';
import type {Segment,VideoSource} from './contracts';
import {fullVideoSegments,validateEditedVideo,validateFullVideo} from './full-video';
import {validateSegments} from './planner';
/** Every recording of the project that this file is and that is not on the desk yet. The feed once added a clip twice when it was taken twice: one file serves both. */
export function awaitedBy(saved:readonly SavedSource[],desk:readonly {id:string}[],file:Pick<File,'name'|'size'>,id:string,duration:number):SavedSource[]{
  const used=new Set(desk.map(source=>source.id)),found:SavedSource[]=[];
  for(let item=findSavedSource(saved,file,id,duration,used);item;item=findSavedSource(saved,file,id,duration,used)){found.push(item);used.add(item.id);}
  return found;
}
/** Exact IDs first; name, size and duration support re-downloaded originals with a new mtime. Where several fit, all of them are this recording. */
export function findSavedSource(saved:readonly SavedSource[],file:Pick<File,'name'|'size'>,id:string,duration:number,used:ReadonlySet<string>):SavedSource|undefined{
  if(!Number.isFinite(duration)||duration<=0)return;
  const compatible=(item:SavedSource)=>!used.has(item.id)&&sameRecording(item,file)&&sameLength(item,duration);
  const matches=saved.filter(compatible);
  return matches.find(item=>item.id===id)??matches.find(item=>item.name===file.name)??matches[0];
}
/** What the project waits for when a file has only the name of its recording: that one had another size or another length. */
export function namesake<T extends Pick<SavedSource,'name'|'size'|'duration'>>(saved:readonly T[],file:Pick<File,'name'|'size'>,duration:number):T|null{
  const named=saved.filter(item=>item.name===file.name);
  return named.length&&!named.some(item=>item.size===file.size&&sameLength(item,duration))?named[0]:null;
}
/** Recordings that were added for one of the project and have only its name. They leave when the right one comes, which `came` names:
 * without cuts every recording on the desk would be in the film. One that was added beside it later is wanted. */
export function mistaken<T extends {id:string;name:string}>(desk:readonly T[],saved:readonly SavedSource[],came:ReadonlySet<string>):T[]{
  return desk.filter(source=>!saved.some(item=>item.id===source.id)&&saved.some(item=>came.has(item.id)&&item.name===source.name));
}
/** The clip that a file of the feed is, '' for one without its id: the import server gives every download another name. Undefined for any other file. */
const clipOf=(name:string)=>{const id=/^kuaishou-([a-z0-9]+)\.mp4$/.exec(name)?.[1];return id&&(/^3x[a-z0-9]{13}$/.test(id)?id:'');};
/** The name without what a browser or a system puts behind that of a second copy: «game (1).mp4», «game — копия.mp4». */
const bare=(name:string)=>name.normalize('NFC').replace(/(?: ?\(\d+\)| [-–—] (?:копия|copy)(?: ?\(?\d+\)?)?| copy(?: \d+)?)+(?=\.[^.]+$|$)/i,'');
const sameName=(a:string,b:string)=>{const [x,y]=[bare(a),bare(b)],one=clipOf(x),two=clipOf(y);return x===y||one!==undefined&&two!==undefined&&(!one||!two);};
/** One recording, also when it has come down once more: such a copy differs in its time and perhaps in its name, never in its size. */
export const sameRecording=(a:Pick<File,'name'|'size'>,b:Pick<File,'name'|'size'>):boolean=>a.size===b.size&&sameName(a.name,b.name);

/** Browsers measure one file some hundredths of a second apart, and some of them count a sound that outlasts the picture.
 * The pieces were cut by the length in the project, so a recording takes that one back. */
const APART=.15,OUTLASTS=1,sameLength=(saved:Pick<SavedSource,'duration'>,measured:number)=>measured-saved.duration>=-APART&&measured-saved.duration<=OUTLASTS;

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
