import {useEffect,useRef,useState} from 'react';
import {useMonitorTools} from './MonitorTools';
import {stepFrame} from './preview-position';

// An isolated frame study; no file access, media URLs or draft writes.
export function MonitorDemo({busy}:{busy:boolean}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [frame,setFrame]=useState(40);
  const guides=useMonitorTools(true,true);
  const step=(direction:-1|1)=>setFrame(n=>Math.round(stepFrame(n/30,direction,30,4)*30));
  useEffect(()=>{
    if(new URLSearchParams(location.search).get('demo')==='1'&&!dialog.current?.open)dialog.current?.showModal();
  },[]);
  return <>
    <button className="demo-trigger" aria-label="Попробовать на примере" type="button" disabled={busy} onClick={()=>dialog.current?.showModal()}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path fill="currentColor" d="M4 2v14L16 9z"/></svg><span>Попробовать<span className="demo-long"> на примере</span></span>
    </button>
    <dialog ref={dialog} className="monitor-demo" aria-labelledby="demo-title" onKeyDown={event=>event.stopPropagation()}>
      <div className="demo-layout">
        <div className="demo-frame" aria-hidden="true">
          <svg viewBox="0 0 180 320">
            <defs>
              <linearGradient id="study-sky" x2="0" y2="1"><stop stopColor="#172d65"/><stop offset=".36" stopColor="#729ddd"/><stop offset=".62" stopColor="#ffdaab"/></linearGradient>
              <mask id="study-eclipse"><circle cx="90" cy="114" r="56" fill="white"/><circle cx={-22+frame*112/60} cy="107" r="56"/></mask>
            </defs>
            <rect width="180" height="320" fill="url(#study-sky)"/>
            <g className="study-stars" display="none" fill="#e9ddff">
              <path d="M28 38h1v1h-1zM137 24h1v1h-1zM151 66h1v1h-1zM89 29h1v1h-1zM32 48h1v1h-1zM51 22h1v1h-1zM41 78h1v1h-1zM117 46h1v1h-1zM67 53h1v1h-1zM123 29h1v1h-1z"/>
              <path d="m44 50 1 4 3 1-3 1-1 4-1-4-3-1 3-1zm108-16 .7 3 2.3.7-2.3.7-.7 3-.7-3-2.3-.7 2.3-.7z"/>
            </g>
            <circle cx="90" cy="114" r="56" fill="#fff3ce" mask="url(#study-eclipse)"/>
            <path fill="#7487b8" d="M0 159l35 9 31-10 20 5 42-20 17 6 35-15V320H0Z"/>
            <path fill="#395683" d="M0 139l17 10 11-4 37 23 24 2 35 19 56-17V320H0Z"/>
            <path fill="#142342" d="M0 217l31-18 20 4 45-24 30-3 35-21 19-1V320H0Z"/>
            <text x="90" y="226" textAnchor="middle" fill="white" fontWeight="700" fontSize="22" letterSpacing="-1">Затмение</text>
          </svg>
          {guides.overlay}
        </div>
        <div className="demo-controls">
          <h2 id="demo-title">Проверка кадра</h2>
          <p>Подвинь ползунок до затмения. Кнопками −1 и +1 найди точный кадр.</p>
          <input type="range" aria-label="Кадр примера" min="0" max="120" value={frame} onChange={e=>setFrame(+e.target.value)}/>
          <div className="monitor-tools">
            <div className="frame-step">
              <button type="button" disabled={!frame} aria-label="Предыдущий кадр" onClick={()=>step(-1)}>−1</button>
              <span>Кадр {frame+1} из 121</span>
              <button type="button" disabled={frame===120} aria-label="Следующий кадр" onClick={()=>step(1)}>+1</button>
            </div>
            {guides.buttons}
          </div>
          {guides.hint}
          <button className="primary" type="button" onClick={()=>dialog.current?.close()}>Вернуться в редактор</button>
        </div>
      </div>
    </dialog>
  </>;
}
