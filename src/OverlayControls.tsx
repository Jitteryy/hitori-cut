import {memo,useEffect,useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
import type {EditSettings,Segment} from './contracts';
import {DEFAULT_KILL_COUNTER,killTimes} from './kill-counter';
import {MAX_OUTRO,MIN_OUTRO,OUTRO_LIMITS,OUTRO_STILL,OUTRO_TEXTS,plainLine,switchOutro,type Outro} from './outro';
import {openOverlay,overlayKey,planOverlay,type OverlayPainter} from './overlay';
import {Slider,Toggle} from './StudioControls';

/** The same drawing as in the saved file: title, kill counter and invitation. */
export const OverlayPreview=memo(function OverlayPreview({settings,segments,duration,width,height,position,playing,time}:{
  settings:EditSettings;segments:readonly Segment[];duration:number;width:number;height:number;position:RefObject<number>;playing:boolean;time:number;
}){
  const {introTitle,killCounter,outro}=settings;
  const plan=useMemo(()=>planOverlay({introTitle,killCounter,outro},segments,duration),[introTitle,killCounter,outro,segments,duration]);
  const canvas=useRef<HTMLCanvasElement>(null),[painter,setPainter]=useState<OverlayPainter|null>(null);
  useEffect(()=>{
    if(!plan){setPainter(null);return;}
    const work=new AbortController();
    openOverlay(plan,width,height,work.signal).then(next=>{if(work.signal.aborted)next.dispose();else setPainter(next);}).catch(()=>{});
    return()=>work.abort();
  },[plan,width,height]);
  // The previous drawing stays until the next one is on screen, so typing does not make it blink.
  useEffect(()=>()=>painter?.dispose(),[painter]);
  const pausedTime=playing?undefined:time;
  useLayoutEffect(()=>{
    const ctx=canvas.current?.getContext('2d');if(!ctx)return;
    const calm=matchMedia('(prefers-reduced-motion: reduce)');
    let frame=0,previous:string|undefined;
    const paint=()=>{
      const pose=painter?.at(pausedTime??position.current);
      const value=pose&&calm.matches?{...pose,scale:1,counter:{...pose.counter,phase:0},outro:pose.outro<0?-1:OUTRO_STILL}:pose,key=value?overlayKey(value):'';
      if(key!==previous){ctx.clearRect(0,0,width,height);if(value)painter!.draw(ctx,value);previous=key;}
      if(playing)frame=requestAnimationFrame(paint);
    };
    paint();return()=>cancelAnimationFrame(frame);
  },[painter,width,height,position,pausedTime,playing]);
  return plan&&<canvas ref={canvas} width={width} height={height} className="overlay-preview" aria-hidden="true"/>;
});

const labels:Record<typeof OUTRO_TEXTS[number],string>={heading:'Вопрос',name:'Имя канала',note:'Под именем',button:'Кнопка',link:'Нижняя строка'};
export function OverlayControls({settings,segments,canPreview,onChange,onPreview}:{
  settings:EditSettings;segments:readonly Segment[];canPreview:boolean;onChange:(patch:Partial<EditSettings>)=>void;onPreview:(outro:Outro)=>void;
}){
  const {outro,killCounter}=settings,marks=useMemo(()=>killTimes(segments).length,[segments]);
  return <>
    <section className="overlay-controls">
      <Toggle name="Призыв в конце" note="Карточка твоего Telegram на последних секундах" on={!!outro} onChange={on=>onChange({outro:switchOutro(on,outro)})}/>
      {outro&&<>
        {OUTRO_TEXTS.map(key=><label className="field" key={key}><span>{labels[key]}</span><input value={outro[key]} maxLength={OUTRO_LIMITS[key]} onChange={event=>onChange({outro:{...outro,[key]:plainLine(event.target.value)}})}/></label>)}
        <Slider name="Сколько секунд" said={outro.seconds.toLocaleString('ru-RU',{maximumFractionDigits:1})+' с'} min={MIN_OUTRO} max={MAX_OUTRO} step={.1} value={outro.seconds} onChange={seconds=>onChange({outro:{...outro,seconds}})}/>
        <div><button className="text-button" type="button" disabled={!canPreview} onClick={()=>onPreview(outro)}>Посмотреть концовку</button></div>
      </>}
    </section>
    {marks>0&&<section className="overlay-controls"><Toggle name="Счётчик киллов" note={`Отмечено в видео: ${marks}`} on={!!killCounter} onChange={on=>onChange({killCounter:on?{...DEFAULT_KILL_COUNTER}:undefined})}/></section>}
  </>;
}
