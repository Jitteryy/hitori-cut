import type {Segment} from './contracts';

/** Move to the next or previous output frame, even from an off-grid scrub. */
export function stepFrame(position:number,direction:-1|1,fps:number,duration:number){
  const frame=position*fps;
  const next=direction>0?Math.floor(frame+1e-7)+1:Math.ceil(frame-1e-7)-1;
  return Math.min(duration,Math.max(0,next/fps));
}

/** The same length added up in another order (split pieces, pieces played as one, the sound) differs in the last digit.
 * Wider than the slack below: a clock that is held at the last frame has arrived. */
export const reached=(position:number,end:number)=>position>=end-1e-6;

/** Output intervals are half-open. At a cut, seek the first frame AFTER the gap. */
export function previewPosition(clips:readonly Pick<Segment,'start'|'duration'>[],position:number,fps:number){
  let offset=0;
  for(const [index,clip] of clips.entries()){
    const end=offset+clip.duration;
    const pastEnd=position >= end-8*Number.EPSILON*Math.max(1,end);
    if(!pastEnd || index===clips.length-1){
      const local=pastEnd?Math.max(0,clip.duration-1/fps):Math.max(0,position-offset);
      return {index,offset,end,sourceTime:clip.start+local,hold:pastEnd};
    }
    offset=end;
  }
  return null;
}
