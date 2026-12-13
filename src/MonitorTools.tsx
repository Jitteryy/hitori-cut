import {useState} from 'react';

/** Transient monitor aids. They never enter settings or the export canvases. */
export function useMonitorTools(vertical:boolean,showZones=false){
  const [grid,setGrid]=useState(false);
  const [social,setSocial]=useState(showZones);
  const safe=vertical&&social;
  const overlay=(grid||safe)&&<div className="monitor-guide" aria-hidden="true">
    {grid&&<svg viewBox="0 0 300 300" preserveAspectRatio="none"><path d="M100 0V300M200 0V300M0 100H300M0 200H300" vectorEffect="non-scaling-stroke"/></svg>}
    {safe&&<><div className="social-clear"/><svg viewBox="0 0 180 320">
      <circle cx="162" cy="146" r="10"/>
      <path d="M162 183l-8-8c-6-7 3-13 8-7 5-6 14 0 8 7zM154 202a9 8 0 1 1 6 7l-5 3 1-5zM153 240q2-12 10-12v-5l9 8-9 8v-5q-6 0-10 6Z"/>
      <path d="M10 260h44M10 272h115M10 282h82M10 301h65" strokeWidth="4" strokeLinecap="round"/>
    </svg></>}
  </div>;
  const buttons=<div className="monitor-guides" role="group" aria-label="Направляющие предпросмотра">
    <button type="button" aria-pressed={grid} title={grid?'Скрыть сетку':'Показать сетку третей'} onClick={()=>setGrid(!grid)}><svg aria-hidden="true" viewBox="0 0 20 20"><rect x="1.5" y="1.5" width="17" height="17" rx="3"/><path d="M7 2v16M13 2v16M2 7h16M2 13h16"/></svg>Сетка</button>
    {vertical&&<button type="button" aria-pressed={social} title={social?'Скрыть зоны TikTok':'Показать, где кнопки и подпись могут закрыть кадр'} onClick={()=>setSocial(!social)}><svg aria-hidden="true" viewBox="0 0 16 16"><rect x="3" y="1" width="10" height="14" rx="2"/><path d="M6 12h4"/></svg>Зоны TikTok</button>}
  </div>;
  const hint=(grid||safe)&&<p className="guide-hint" role="status">{safe?'Затемнённые края могут закрыть кнопки и подпись. Это примерная разметка. ':''}Направляющие не попадут в MP4.</p>;
  return {buttons,overlay,hint};
}
