import {useLayoutEffect,useRef,type RefObject} from 'react';
import {introTitleOpacity,introTitleStrip,MAX_INTRO_TITLE_LENGTH,paintIntroTitle,type IntroTitle} from './intro-title';
import {Slider,Toggle} from './StudioControls';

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
  return <section className="intro-title-controls">
    <Toggle name="Надпись в начале" note="Первые 2 секунды, потом плавно исчезает" on={enabled} onChange={enabled=>onChange({...title,enabled,text})}/>
    {enabled&&<>
      <textarea id="intro-title-text" aria-label="Текст надписи" rows={2} maxLength={MAX_INTRO_TITLE_LENGTH} placeholder="Твой текст" value={text} onChange={event=>onChange({...title,enabled,text:event.target.value})}/>
      {title?.y!==undefined&&<Slider name="Высота надписи" said={Math.round(title.y*100)+'%'} min={.1} max={.9} step={.01} value={title.y} onChange={y=>onChange({...title,enabled,text,y})}/>}
      <div><button className="text-button" type="button" disabled={!canPreview||!text.trim()} onClick={onPreview}>Посмотреть с начала</button></div>
    </>}
  </section>;
}
