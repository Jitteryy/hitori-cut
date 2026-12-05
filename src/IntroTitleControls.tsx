import {useLayoutEffect,useRef,type RefObject} from 'react';
import {introTitleOpacity,introTitleStrip,MAX_INTRO_TITLE_LENGTH,paintIntroTitle,type IntroTitle} from './intro-title';
import './intro-title.css';

export function IntroTitlePreview({text,width,height,position,playing,time,speed}:{
  text:string;width:number;height:number;position:RefObject<number>;playing:boolean;time:number;speed:number;
}){
  const raster=useRef<HTMLCanvasElement>(null),strip=introTitleStrip(height);
  useLayoutEffect(()=>{if(raster.current)paintIntroTitle(raster.current,text,width,height);},[text,width,height]);
  const pausedAt=playing?undefined:time;
  useLayoutEffect(()=>{
    const canvas=raster.current;if(!canvas)return;
    let frame=0,previous=-1;
    const tick=()=>{
      const alpha=introTitleOpacity((pausedAt??position.current)/speed);
      if(alpha!==previous){canvas.style.opacity=String(alpha);previous=alpha;}
      if(playing)frame=requestAnimationFrame(tick);
    };
    tick();return()=>cancelAnimationFrame(frame);
  },[pausedAt,playing,position,speed]);
  return <canvas ref={raster} className="intro-title-preview" style={{top:strip.y/height*100+'%',height:strip.height/height*100+'%'}} aria-hidden="true"/>;
}

export function IntroTitleControls({title,canPreview,onChange,onPreview}:{
  title?:IntroTitle;canPreview:boolean;onChange:(title:IntroTitle)=>void;onPreview:()=>void;
}){
  const {enabled=false,text=''}=title??{};
  return <div className="intro-title-controls">
    <label className="intro-title-toggle"><input type="checkbox" checked={enabled} onChange={event=>onChange({enabled:event.target.checked,text})}/><span>Надпись в начале</span></label>
    {enabled&&<>
      <label className="sr-only" htmlFor="intro-title-text">Текст надписи</label>
      <textarea id="intro-title-text" rows={2} maxLength={MAX_INTRO_TITLE_LENGTH} placeholder="Напиши свой текст" aria-describedby="intro-title-hint" value={text} onChange={event=>onChange({enabled,text:event.target.value})}/>
      <p id="intro-title-hint">По центру кадра, первые 2 секунды. В конце плавно исчезает.</p>
      <button className="text-button" type="button" disabled={!canPreview||!text.trim()} onClick={onPreview}>Посмотреть с начала</button>
    </>}
  </div>;
}
