import type {Segment,VideoSource} from './contracts';
import {validateEditedVideo,MAX_VIDEO_PIECES} from './full-video';
import {sameGrade} from './grade';

type Source=Pick<VideoSource,'id'|'duration'>;
export type Edge='left'|'right';
export type ClipEdit={segments:Segment[];position:number;selected:string|null};
export const MIN_CLIP=.2;
const epsilon=1e-10;
// Splitting adds edit points, not decoder seeks. Coalesce only contiguous
// pieces from one recording; never play across a deleted range or a new source.
export function continuousFootage(segments:readonly Segment[]):Segment[]{
  const result:Segment[]=[];
  for(const piece of segments){
    const prev=result.at(-1);
    if(prev&&prev.sourceId===piece.sourceId&&Math.abs(prev.start+prev.duration-piece.start)<1e-10&&prev.punch?.at===piece.punch?.at&&prev.punch?.scale===piece.punch?.scale&&prev.pan===piece.pan&&sameGrade(prev.grade,piece.grade)){
      const kills=[...new Set([...prev.kills??[],...piece.kills??[]])].sort((a,b)=>a-b);
      result[result.length-1]={...prev,duration:piece.start+piece.duration-prev.start,...(kills.length?{kills}:{})};
    }else result.push(piece);
  }
  return result;
}
export function clipSpans(segments:readonly Segment[]){
  let cursor=0;
  return segments.map((clip,index)=>{
    const start=cursor;cursor+=clip.duration;
    return {clip,index,start,end:cursor};
  });
}
export function clipAt(segments:readonly Segment[],position:number){
  const spans=clipSpans(segments);
  if(!Number.isFinite(position)||position<0||!spans.length||position>spans[spans.length-1].end+epsilon)return;
  return spans.find(s=>position<s.end-epsilon)??spans[spans.length-1];
}
/** Resolve a screen position to the edit grid. Nearby seams win even when the
 * original file duration isn't an exact multiple of the output frame time. */
export function snapPosition(segments:readonly Segment[],raw:number,fps:number,secondsPerPixel:number,output:number){
  const t=Math.max(0,Math.min(raw,output));
  const radius=Math.min(.08,6*secondsPerPixel);
  let nearest=Math.min(t,output-t),at=t<output/2?0:output;
  let end=0;
  for(const clip of segments){
    end+=clip.duration;
    if(Math.abs(t-end)<nearest){nearest=Math.abs(t-end);at=end;}
  }
  return nearest<=radius?at:Math.min(output,Math.round(t*fps)/fps);
}
export function trimIssue(segments:readonly Segment[],position:number,edge?:Edge){
  const span=clipAt(segments,position);
  if(!span)return 'Перемести курсор на видео.';
  const before=position-span.start,after=span.end-position;
  if(edge){
    if(before<=epsilon||after<=epsilon)return 'Поставь курсор внутри фрагмента.';
    return (edge==='left'?after:before)<MIN_CLIP-epsilon?'Оставь не менее 0,2 с видео.':'';
  }
  return before<MIN_CLIP-epsilon||after<MIN_CLIP-epsilon?'Оставь по 0,2 с с обеих сторон разреза.':'';
}
export function splitIssue(segments:readonly Segment[],position:number){
  if(segments.length>=MAX_VIDEO_PIECES)return 'На дорожке уже 100 фрагментов.';
  return trimIssue(segments,position);
}
function result(sources:readonly Source[],segments:Segment[],position:number,selected:string|null):ClipEdit {
  const issue=validateEditedVideo(sources,segments,3010);
  if(issue)throw new Error(issue);
  return {segments,position,selected};
}
export function splitClip(sources:readonly Source[],segments:readonly Segment[],position:number):ClipEdit {
  const issue=splitIssue(segments,position);if(issue)throw new Error(issue);
  const {clip,index,start}=clipAt(segments,position)!;
  let n=1;const used=new Set(segments.map(s=>s.id));
  while(used.has(`split-${n}`))n++;
  const duration=Math.min(clip.duration-MIN_CLIP,Math.max(MIN_CLIP,position-start));
  // Keep the old source end as the anchor. Repeated duration subtraction can
  // otherwise accumulate enough round-off to run beyond the last frame.
  const sourceEnd=clip.start+clip.duration,rightStart=clip.start+duration;
  const right={...clip,id:`split-${n}`,start:rightStart,duration:Math.max(MIN_CLIP,sourceEnd-rightStart)};
  const next=segments.slice();next.splice(index,1,{...clip,duration:Math.max(MIN_CLIP,duration)},right);
  return result(sources,next,start+duration,right.id);
}
export function removeClip(sources:readonly Source[],segments:readonly Segment[],id:string):ClipEdit {
  if(segments.length<=1)throw new Error('Нельзя удалить последний фрагмент.');
  const span=clipSpans(segments).find(s=>s.clip.id===id);
  if(!span)throw new Error('Выбери фрагмент на дорожке.');
  return result(sources,segments.filter(s=>s.id!==id),span.start,null);
}
// All timings shown to the user are in the composed edit. The persistent clip
// offsets stay relative to their source, including after an earlier ripple edit.
export function trimLimits(sources:readonly Source[],segments:readonly Segment[],id:string){
  const span=clipSpans(segments).find(s=>s.clip.id===id);
  if(!span)throw new Error('Выбери фрагмент на дорожке.');
  const {clip,start,end}=span;
  const source=sources.find(s=>s.id===clip.sourceId);
  if(!source)throw new Error('Подключи исходное видео.');
  // Neighbours in the recording, not on the track: pieces may be arranged in any order.
  let min=0,max=source.duration;
  for(const other of segments){
    if(other===clip||other.sourceId!==clip.sourceId)continue;
    if(other.start<clip.start)min=Math.max(min,other.start+other.duration);
    else max=Math.min(max,other.start);
  }
  return {...span,left:start+min-clip.start,right:end+max-(clip.start+clip.duration)};
}
export function trimClip(sources:readonly Source[],segments:readonly Segment[],id:string,edge:Edge,at:number):ClipEdit {
  const {clip,index,start,end,left,right}=trimLimits(sources,segments,id);
  const low=edge==='left'?left:start+MIN_CLIP,high=edge==='left'?end-MIN_CLIP:right;
  if(!Number.isFinite(at)||at<low-epsilon||at>high+epsilon)throw new Error('Оставь не менее 0,2 с и не заходи на соседний фрагмент.');
  const time=Math.max(low,Math.min(high,at));
  const next=segments.slice();
  const sourceStart=edge==='left'?Math.max(0,clip.start+(time-start)):clip.start;
  next[index]={...clip,start:sourceStart,
    duration:Math.max(MIN_CLIP,edge==='left'?clip.start+clip.duration-sourceStart:time-start)};
  return result(sources,next,edge==='left'?start:start+next[index].duration,id);
}
