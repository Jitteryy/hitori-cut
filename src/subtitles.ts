import type {AudioRange} from './contracts';

/** Source seconds until mapped through the selected audio's retained ranges. */
export type SubtitleWord = {start:number; end:number; text:string};
export const CURRENT_SUBTITLE_MODEL = 'gigaam-v3-ctc-int8' as const;
export type VoiceSubtitles = {soundId:string; words:SubtitleWord[]; model?:typeof CURRENT_SUBTITLE_MODEL};

export function parseVoiceSubtitles(value:unknown):VoiceSubtitles {
  const fail=():never=>{throw new Error('Некорректные слова или таймкоды субтитров.');};
  if(!value||typeof value!=='object')return fail();
  const {soundId,words,model}=value as Partial<VoiceSubtitles>;
  if(typeof soundId!=='string'||!/^sound-[a-f0-9]{64}$/.test(soundId)||!Array.isArray(words)||!words.length||words.length>6000)return fail();
  let previousEnd=0;
  return {soundId,...(model===CURRENT_SUBTITLE_MODEL?{model}:{}),words:words.map(w=>{
    if(!w||!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<previousEnd||w.end<=w.start||w.end>3601||typeof w.text!=='string'||!w.text.trim()||w.text.length>96||/[\s\x00-\x1f]/u.test(w.text))return fail();
    previousEnd=w.end;return {start:w.start,end:w.end,text:w.text};
  })};
}

/** Cuts in the picture never move captions; cuts in the voice clip and shift them. */
export function mapSubtitleWords(words:readonly SubtitleWord[],ranges:readonly AudioRange[]):SubtitleWord[] {
  const out:SubtitleWord[]=[];let offset=0,index=0;
  for(const range of ranges){
    const end=range.start+range.duration;
    while(index<words.length&&words[index].end<=range.start)index++;
    for(let i=index;i<words.length&&words[i].start<end;i++){
      const w=words[i];
      out.push({start:offset+(Math.max(range.start,w.start)-range.start),end:offset+(Math.min(end,w.end)-range.start),text:w.text});
    }
    offset+=range.duration;
  }
  return out;
}

export function subtitleAt(words:readonly SubtitleWord[],time:number):string {
  let lo=0,hi=words.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(words[mid].end<=time)lo=mid+1;else hi=mid;}
  const w=words[lo];return w&&w.start<=time?w.text:'';
}

/** One narrow, high-contrast line inside the bottom safe area, as in the reference. */
export function drawSubtitle(ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,width:number,height:number,text:string):void {
  if(!text)return;
  const size=Math.round(Math.min(width,height)*.078),x=width*.5,y=height*.90,limit=width*.87;
  const label=text.toLocaleUpperCase('ru');
  ctx.save();
  try{
    ctx.filter='none';ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
    ctx.font=`900 ${size}px Impact, "Arial Black", Arial, sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.lineJoin='round';
    ctx.lineWidth=size*.13;ctx.strokeStyle='#17151a';ctx.fillStyle='#fffdf8';
    ctx.shadowColor='rgba(8,6,12,.75)';ctx.shadowBlur=size*.055;ctx.shadowOffsetY=size*.055;
    ctx.strokeText(label,x,y,limit);ctx.shadowColor='transparent';ctx.fillText(label,x,y,limit);
  }finally{ctx.restore();}
}
