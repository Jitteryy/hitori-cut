/** y is the middle of the title as a share of the frame height; the middle of the frame when absent.
 * `look` gives it the letters of the captions with one coloured word; absent keeps the plain white title. */
export type IntroTitle = {enabled:boolean; text:string; y?:number; look?:'heavy'};
export const MAX_INTRO_TITLE_LENGTH = 300;
export const INTRO_TITLE_SECONDS = 2;
export const INTRO_TITLE_FADE_SECONDS = 0.5;

export function parseIntroTitle(value:unknown):IntroTitle {
  const title=value as Partial<IntroTitle>|null;
  if(!title||typeof title!=='object'||typeof title.enabled!=='boolean'||typeof title.text!=='string'||title.text.length>MAX_INTRO_TITLE_LENGTH){
    throw new Error('В проекте недопустимая надпись в начале видео.');
  }
  if(title.y!==undefined&&(typeof title.y!=='number'||!Number.isFinite(title.y)||title.y<.1||title.y>.9))throw new Error('В проекте недопустимая высота надписи.');
  if(title.look!==undefined&&title.look!=='heavy')throw new Error('В проекте неизвестный вид надписи.');
  return {enabled:title.enabled,text:title.text,...(title.y===undefined?{}:{y:title.y}),...(title.look?{look:title.look}:{})};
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

/** The part that carries the colour: a number, otherwise the point of the phrase, which in short lines stands at the end. */
export function titleAccent(lines:readonly string[]):{line:number;from:number;to:number}[] {
  const words=lines.flatMap((text,line)=>[...text.matchAll(/[\p{L}\p{N}-]+/gu)].map(m=>({line,from:m.index,to:m.index+m[0].length,text:m[0],after:/^[,:;.!?]/.exec(text.slice(m.index+m[0].length))?.[0]??''})));
  if(words.length<2)return [];
  let from=words.findIndex(w=>/^\d+$/.test(w.text)),to=from;
  if(from>=0){if(/^килл/i.test(words[from+1]?.text??''))to++;}
  else{
    from=to=words.length-1;
    // «Прятаться уже поздно, ребята»: a single word after a comma only addresses the viewer.
    if(words[to-1].after===',')from=--to;
    // A short word alone would look like a slip, and «не» belongs to what it denies.
    if(from&&words[from].text.length<=4&&!words[from-1].after)from--;
    if(from&&/^н[еи]$/i.test(words[from-1].text))from--;
  }
  const parts:{line:number;from:number;to:number}[]=[];
  for(const w of words.slice(from,to+1)){const last=parts.at(-1);if(last?.line===w.line)last.to=w.to;else parts.push({line:w.line,from:w.from,to:w.to});}
  return parts;
}
const TITLE_FONT=(size:number)=>`900 ${size}px "Unbounded Captions", "Arial Black", Arial, sans-serif`;
/** The letters of the captions, larger, with one coloured part. */
export function paintHeavyTitle(canvas:HTMLCanvasElement,text:string,width:number,height:number,centre?:number){
  const strip=introTitleStrip(height,centre),room=width*.88,base=Math.min(width*.074,height*.1);
  canvas.width=width;canvas.height=strip.height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Не удалось создать слой надписи.');
  const measure=(line:string)=>ctx.measureText(line).width;
  // The lines were chosen on purpose: a slightly long one gets smaller letters, only a really long one is broken again.
  let lines=text.split(/\r\n?|\n/).map(line=>line.trim()).filter(Boolean),size=base;
  ctx.font=TITLE_FONT(base);
  const share=Math.min(1,room/Math.max(1,...lines.map(measure)));
  if(share>=.74)size=base*share;
  else lines=wrapIntroTitle(text,room,measure);
  while(lines.length*size*1.2>strip.height*.92&&size>12){size*=.94;ctx.font=TITLE_FONT(size);if(share<.74)lines=wrapIntroTitle(text,room,measure);}
  ctx.font=TITLE_FONT(size);
  const accents=titleAccent(lines),place=(i:number)=>({x:-measure(lines[i])/2,y:(i-(lines.length-1)/2)*size*1.2+size*.35});
  ctx.translate(width/2,strip.height/2);ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.lineJoin='round';
  ctx.lineWidth=size*.13;ctx.strokeStyle='rgba(8,10,20,.92)';ctx.shadowColor='rgba(4,6,14,.85)';ctx.shadowBlur=size*.22;ctx.shadowOffsetY=size*.08;
  for(const [i,line] of lines.entries()){const {x,y}=place(i);ctx.strokeText(line,x,y);}
  ctx.shadowColor='transparent';
  for(const [i,line] of lines.entries()){
    const {x,y}=place(i);ctx.fillStyle='#fff';ctx.fillText(line,x,y);
    for(const part of accents.filter(a=>a.line===i)){
      // The coloured part is cut out of the same line, so the spacing of the letters stays.
      const from=measure(line.slice(0,part.from)),to=measure(line.slice(0,part.to));
      ctx.save();ctx.beginPath();ctx.rect(x+from-1,y-size*1.1,to-from+2,size*1.5);ctx.clip();ctx.fillStyle='#5fe3ff';ctx.fillText(line,x,y);ctx.restore();
    }
  }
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
