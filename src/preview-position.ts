import type {Segment} from './contracts';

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
