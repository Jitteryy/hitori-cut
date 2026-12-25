import {useState} from 'react';
import {Glyph} from './ui/Glyph';

/** Transient monitor aids. They never enter settings or the export canvases. */
export function useMonitorTools(vertical:boolean){
  const [grid,setGrid]=useState(false),[social,setSocial]=useState(false);
  const safe=vertical&&social;
  // Drawn over footage, so the lines are light with a dark edge in both themes.
  const overlay=(grid||safe)&&<div className="monitor-guide" aria-hidden="true">
    {grid&&<svg viewBox="0 0 300 300" preserveAspectRatio="none" fill="none" vectorEffect="non-scaling-stroke">{[['black',.4,3],['white',.85,1]].map(([stroke,opacity,width])=><path key={stroke} d="M100 0V300M200 0V300M0 100H300M0 200H300" stroke={String(stroke)} strokeOpacity={opacity} strokeWidth={width} vectorEffect="non-scaling-stroke"/>)}</svg>}
    {safe&&<svg viewBox="0 0 180 320" fill="none" stroke="white" strokeWidth="1.4">
      <path d="M0 0H180V320H0ZM11 32V246H146V32Z" fill="black" fillOpacity=".42" fillRule="evenodd" stroke="none"/>
      <rect x="11" y="32" width="135" height="214" strokeWidth="1" strokeDasharray="4 3"/>
      <circle cx="162" cy="146" r="10"/>
      <path d="M162 183l-8-8c-6-7 3-13 8-7 5-6 14 0 8 7zM154 202a9 8 0 1 1 6 7l-5 3 1-5zM153 240q2-12 10-12v-5l9 8-9 8v-5q-6 0-10 6Z"/>
      <path d="M10 260h44M10 272h115M10 282h82M10 301h65" strokeWidth="4" strokeLinecap="round"/>
    </svg>}
  </div>;
  const buttons=<>
    <button type="button" className="icon-button" aria-label="Сетка" aria-pressed={grid} title={grid?'Скрыть сетку':'Сетка третей'} onClick={()=>setGrid(!grid)}><Glyph name="grid-four"/></button>
    {vertical&&<button type="button" className="icon-button" aria-label="Зоны TikTok" aria-pressed={social} title={social?'Скрыть зоны TikTok':'Зоны TikTok: где кнопки и подпись закроют кадр'} onClick={()=>setSocial(!social)}><Glyph name="device-mobile"/></button>}
  </>;
  const hint=safe?'Тёмные края закроют кнопки и подпись TikTok. Разметка примерная, в MP4 её не будет.':'';
  return {buttons,overlay,hint};
}
