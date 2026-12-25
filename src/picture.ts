import type {FitMode,Punch} from './contracts';

export type Rect={x:number;y:number;width:number;height:number};
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));

/** Shapes between the output (nothing is lost at the top) and the source (nothing is lost at the sides). */
export function pictureRatio(width:number,height:number,sourceWidth:number,sourceHeight:number,shape?:number):number {
  const out=width/height,source=sourceWidth/sourceHeight;
  return shape===undefined?source:clamp(shape,Math.min(out,source),Math.max(out,source));
}

/** The most that may be cut away at the top, and as much at the bottom: black bars may be that high. What is left counts as the whole recording everywhere below. */
export const MAX_CUT=.45;

/** Where the sharp picture sits. The same rectangle is used by the preview, the canvas and FFmpeg. */
export function pictureWindow(width:number,height:number,sourceWidth:number,sourceHeight:number,fit:FitMode,shape?:number):Rect {
  if(fit==='crop')return {x:0,y:0,width,height};
  const ratio=pictureRatio(width,height,sourceWidth,sourceHeight,fit==='blur'?shape:undefined);
  const w=Math.min(width,height*ratio),h=Math.min(height,width/ratio);
  return {x:(width-w)/2,y:(height-h)/2,width:w,height:h};
}

/** The same rectangle for a video element that lies over the whole output. What is cut away at the top and at the bottom stays in the element, outside of the window, where pictureClip() hides it. */
export function pictureStyle(width:number,height:number,sourceWidth:number,sourceHeight:number,fit:FitMode,cropX:number,shape?:number,cut=0,below=0) {
  const stays=1-cut-below,box=pictureWindow(width,height,sourceWidth,sourceHeight*stays,fit,shape),tall=box.height/stays,middle=`${(1+cut-below)*50}%`,share=(value:number,whole:number)=>`${value/whole*100}%`;
  return {left:share(box.x,width),top:share(box.y-tall*cut,height),width:share(box.width,width),height:share(tall,height),objectFit:'cover' as const,objectPosition:`${cropX*100}% ${cut||below?middle:'center'}`,...(cut||below?{transformOrigin:`50% ${middle}`}:{})};
}
/** What of that element is seen: the window, also while the picture inside it moves closer. */
export function pictureClip(zoom:number,cut=0,below=0):string {
  const side=zoom>1?(1-1/zoom)*50:0,stays=1-cut-below;
  return side||cut||below?`inset(${cut*100+stays*side}% ${side}% ${below*100+stays*side}%)`:'';
}

export const PUNCH_SECONDS=.16;
export const MAX_PUNCH=1.12;
export function parsePunch(value:unknown):Punch {
  const punch=value as Partial<Punch>|null;
  if(!punch||typeof punch!=='object'||typeof punch.at!=='number'||!Number.isFinite(punch.at)||punch.at<0||punch.at>301
    ||typeof punch.scale!=='number'||!(punch.scale>1&&punch.scale<=MAX_PUNCH))throw new Error('Некорректное приближение фрагмента.');
  return {at:punch.at,scale:punch.scale};
}

/** Scale at a source time: 1 before the moment, then a short ease to the target. */
export function punchScale(punch:Punch|undefined,sourceTime:number):number {
  if(!punch)return 1;
  const t=clamp((sourceTime-punch.at)/PUNCH_SECONDS,0,1);
  return 1+(punch.scale-1)*(1-(1-t)**3);
}
