// Original Telegram icon + hsoftt lettering, bundled as one transparent image.
export const BRAND_LOGO_PATH='branding/hsoftt-775fa2b3cfea.png';
export const BRAND_LOGO_WIDTH=1024;
export const BRAND_LOGO_HEIGHT=305;
export const DEFAULT_LOGO_OPACITY=.45;
export const MAX_LOGO_BYTES=512*1024;

/** Missing property means no overlay for low-level/legacy render callers. */
export function logoOpacity(value:unknown):number{
  if(value===undefined)return 0;
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1)throw new Error('Заметность логотипа должна быть от 0 до 100%.');
  return value;
}

/** The usual height of the mark in an upright video, as a share of the frame. */
export const LOGO_Y=.8;
export function parseLogoY(value:unknown):number{
  if(typeof value!=='number'||!(value>=.1&&value<=.95))throw new Error('В проекте недопустимая высота логотипа.');
  return value;
}
/** The same output-relative rectangle is used by CSS, Canvas and FFmpeg. `y` is the middle of the mark and only counts in an upright video. */
export function brandGeometry(width:number,height:number,y=LOGO_Y){
  if(![width,height].every(value=>Number.isFinite(value)&&value>=2&&value<=16384))throw new Error('Некорректный размер кадра для логотипа.');
  const portrait=height>width;
  const w=Math.max(1,Math.min(Math.round(width*(portrait?.165:.20)),Math.max(1,Math.floor(height*.2*BRAND_LOGO_WIDTH/BRAND_LOGO_HEIGHT))));
  const h=Math.max(1,Math.round(w*BRAND_LOGO_HEIGHT/BRAND_LOGO_WIDTH));
  // Portrait reference: a compact mark inset from the right, centered at 80% frame height unless something else stands there.
  if(portrait)return {x:width-w-Math.round(width*.15),y:Math.round(height*y-h/2),width:w,height:h};
  const right=Math.round(Math.min(width,height)*.035),bottom=Math.round(height*.045);
  return {x:width-w-right,y:height-h-bottom,width:w,height:h};
}

export function drawBrandLogo(context:OffscreenCanvasRenderingContext2D|CanvasRenderingContext2D,image:CanvasImageSource,width:number,height:number,opacity:number,y?:number){
  const alpha=logoOpacity(opacity);if(!alpha)return;
  const box=brandGeometry(width,height,y);
  context.save();
  try{context.globalAlpha=alpha;context.globalCompositeOperation='source-over';context.filter='none';context.drawImage(image,box.x,box.y,box.width,box.height);}
  finally{context.restore();}
}

export async function loadBrandBytes(signal?:AbortSignal):Promise<Uint8Array<ArrayBuffer>>{
  const url=new URL(import.meta.env.BASE_URL+BRAND_LOGO_PATH,location.origin);
  const response=await fetch(url,{signal});
  if(!response.ok)throw new Error('Не удалось загрузить логотип hsoftt. Обнови страницу или офлайн-копию.');
  const blob=await response.blob();
  if(!blob.size||blob.size>MAX_LOGO_BYTES)throw new Error('Файл логотипа пуст или слишком большой.');
  const bytes=new Uint8Array(await blob.arrayBuffer());
  if(bytes.length<8||![137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value))throw new Error('Логотип должен быть настоящим PNG с прозрачностью.');
  return bytes;
}
