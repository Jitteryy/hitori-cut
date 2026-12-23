import {useLayoutEffect,useRef,type RefObject} from 'react';
import {introTitleOpacity,introTitleStrip,MAX_INTRO_TITLE_LENGTH,paintIntroTitle,type IntroTitle} from './intro-title';
import './intro-title.css';

export function IntroTitlePreview({text,width,height,position,playing,time,y}:{
  y?:number;text:string;width:number;height:number;position:RefObject<number>;playing:boolean;time:number;
}){
  const raster=useRef<HTMLCanvasElement>(null),strip=introTitleStrip(height,y);
  useLayoutEffect(()=>{if(raster.current)paintIntroTitle(raster.current,text,width,height,y);},[text,width,height,y]);
  const pausedAt=playing?undefined:time;
  useLayoutEffect(()=>{
    const canvas=raster.current;if(!canvas)return;
    let frame=0,previous=-1;
    const tick=()=>{
      const alpha=introTitleOpacity(pausedAt??position.current);
      if(alpha!==previous){canvas.style.opacity=String(alpha);previous=alpha;}
      if(playing)frame=requestAnimationFrame(tick);
    };
    tick();return()=>cancelAnimationFrame(frame);
  },[pausedAt,playing,position]);
  return <canvas ref={raster} className="intro-title-preview" style={{top:strip.y/height*100+'%',height:strip.height/height*100+'%'}} aria-hidden="true"/>;
}

export function IntroTitleControls({title,canPreview,onChange,onPreview}:{
  title?:IntroTitle;canPreview:boolean;onChange:(title:IntroTitle)=>void;onPreview:()=>void;
}){
  const {enabled=false,text=''}=title??{};
  return <div className="intro-title-controls">
    <label className="intro-title-toggle"><input type="checkbox" checked={enabled} onChange={event=>onChange({...title,enabled:event.target.checked,text})}/><span>Надпись в начале</span></label>
    {enabled&&<>
      <label className="sr-only" htmlFor="intro-title-text">Текст надписи</label>
      <textarea id="intro-title-text" rows={2} maxLength={MAX_INTRO_TITLE_LENGTH} placeholder="Напиши свой текст" aria-describedby="intro-title-hint" value={text} onChange={event=>onChange({...title,enabled,text:event.target.value})}/>
      <p id="intro-title-hint">{title?.y===undefined?'По центру кадра':'Чуть выше середины'}, первые 2 секунды. В конце плавно исчезает.</p>
      {title?.y!==undefined&&<label className="slider-label">Высота надписи <span>{Math.round(title.y*100)}%</span><input type="range" min=".1" max=".9" step=".01" value={title.y} onChange={event=>onChange({...title,enabled,text,y:Number(event.target.value)})}/></label>}
      <button className="text-button" type="button" disabled={!canPreview||!text.trim()} onClick={onPreview}>Посмотреть с начала</button>
    </>}
  </div>;
}
