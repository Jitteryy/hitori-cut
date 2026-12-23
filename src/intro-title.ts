/** y is the middle of the title as a share of the frame height; the middle of the frame when absent. */
export type IntroTitle = {enabled:boolean; text:string; y?:number};
export const MAX_INTRO_TITLE_LENGTH = 300;
export const INTRO_TITLE_SECONDS = 2;
export const INTRO_TITLE_FADE_SECONDS = 0.5;

export function parseIntroTitle(value:unknown):IntroTitle {
  const title=value as Partial<IntroTitle>|null;
  if(!title||typeof title!=='object'||typeof title.enabled!=='boolean'||typeof title.text!=='string'||title.text.length>MAX_INTRO_TITLE_LENGTH){
    throw new Error('В проекте недопустимая надпись в начале видео.');
  }
  if(title.y!==undefined&&(typeof title.y!=='number'||!Number.isFinite(title.y)||title.y<.1||title.y>.9))throw new Error('В проекте недопустимая высота надписи.');
  return {enabled:title.enabled,text:title.text,...(title.y===undefined?{}:{y:title.y})};
}

export function activeIntroText(title?:IntroTitle):string {
  return title?.enabled ? title.text.trim() : '';
}

export function introTitleOpacity(time:number):number {
  return time<0?0:Math.max(0,Math.min(1,(INTRO_TITLE_SECONDS-time)/INTRO_TITLE_FADE_SECONDS));
}

// A strip saves memory in both encoders. Keep its origin chroma-aligned for FFmpeg.
export function introTitleStrip(height:number,centre=.5){
  const half=Math.min(.32,centre-.02,.98-centre);
  const y=2*Math.floor(height*(centre-half)/2);
  return centre===.5?{y,height:height-2*y}:{y,height:2*Math.floor(height*half)};
}

export function wrapIntroTitle(text:string,maxWidth:number,measure:(line:string)=>number):string[] {
  const lines:string[]=[];
  for(const paragraph of text.split(/\r\n?|\n/)){
    let line='';
    for(const word of paragraph.trim().split(/[^\S\r\n]+/u)){
      const combined=line?`${line} ${word}`:word;
      if(measure(combined)<=maxWidth){line=combined;continue;}
      if(line){lines.push(line);line='';}
      if(measure(word)<=maxWidth){line=word;continue;}
      const glyphs=typeof Intl.Segmenter==='function'
        ? Array.from(new Intl.Segmenter().segment(word),part=>part.segment) : Array.from(word);
      for(const glyph of glyphs){
        if(line&&measure(line+glyph)>maxWidth){lines.push(line);line='';}
        line+=glyph;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Paint once, then fade the whole raster as a group (including its outline). */
export function paintIntroTitle(canvas:HTMLCanvasElement,text:string,width:number,height:number,centre?:number){
  const strip=introTitleStrip(height,centre);
  canvas.width=width;canvas.height=strip.height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Не удалось создать слой надписи.');
  const squeeze=.88,maxWidth=width*.84/squeeze;
  let fontSize=Math.min(width*.065,height*.09),lines:string[],lineHeight:number;
  do{
    ctx.font=`bold ${fontSize}px Arial, sans-serif`;
    lines=wrapIntroTitle(text,maxWidth,line=>ctx.measureText(line).width);
    lineHeight=fontSize*1.22;
    if(lines.length*lineHeight<=strip.height*.92)break;
    fontSize*=.85;
  }while(true);
  ctx.translate(width/2,strip.height/2);
  ctx.scale(squeeze,1);
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  ctx.lineWidth=Math.max(1,fontSize*.087);
  ctx.strokeStyle='rgba(0,0,0,0.8)';ctx.fillStyle='#fff';
  for(const [i,line] of lines.entries()){
    const y=(i-(lines.length-1)/2)*lineHeight;
    ctx.strokeText(line,0,y,maxWidth);ctx.fillText(line,0,y,maxWidth);
  }
}

export async function introTitlePng(text:string,width:number,height:number,centre?:number):Promise<Uint8Array<ArrayBuffer>> {
  const canvas=document.createElement('canvas');
  try{
    paintIntroTitle(canvas,text,width,height,centre);
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>{
      if(value)resolve(value);else reject(new Error('Не удалось сохранить слой надписи.'));
    },'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }finally{canvas.width=canvas.height=1;}
}
