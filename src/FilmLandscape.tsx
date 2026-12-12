import {useEffect,useRef} from 'react';

/** Decorative planes stay outside the monitor and do no work during editing. */
export function FilmLandscape(){
  const landscape=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const art=landscape.current!, hero=art.parentElement!;
    const motion=matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    let frame=0,x=0,y=0;
    function draw(){
      frame=0;
      art.style.setProperty('--pan-x',`${x*15}px`);
      art.style.setProperty('--pan-y',`${y*10}px`);
    }
    function follow(event:PointerEvent){
      if(event.pointerType!=='mouse'||frame)return;
      frame=requestAnimationFrame(()=>{
        const rect=hero.getBoundingClientRect();
        if(!rect.width||!rect.height){frame=0;return;}
        x=2*(event.clientX-rect.left)/rect.width-1;
        y=2*(event.clientY-rect.top)/rect.height-1;
        draw();
      });
    }
    function reset(){cancelAnimationFrame(frame);x=0;y=0;draw();}
    function configure(){
      reset();
      if(motion.matches){hero.addEventListener('pointermove',follow);hero.addEventListener('pointerleave',reset);}
      else detach();
    }
    function detach(){
      cancelAnimationFrame(frame);hero.removeEventListener('pointermove',follow);hero.removeEventListener('pointerleave',reset);
    }
    configure();motion.addEventListener('change',configure);
    return()=>{detach();motion.removeEventListener('change',configure);};
  },[]);
  return <div ref={landscape} className="film-landscape" aria-hidden="true">
    <div className="film-sky"><i/><i/><i/></div>
    <div className="film-print"/>
  </div>;
}
