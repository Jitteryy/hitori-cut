import {useEffect,useLayoutEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Shortcuts} from '../StudioControls';
import {useTheme} from '../ThemeSwitch';
import {Glyph,type GlyphName} from './Glyph';

export const VERSION='2.3';

/** What the open page puts into the bar on top. */
export function InBar({side,children}:{side:'left'|'right';children:ReactNode}){
  const [host,setHost]=useState<HTMLElement|null>(null);
  useLayoutEffect(()=>setHost(document.getElementById('bar-'+side)),[side]);
  return host&&createPortal(children,host);
}
export function TopBar({home}:{home:()=>void}){
  return <header className="topbar">
    <a className="wordmark" href={import.meta.env.BASE_URL} aria-label="HITORI CUT, на главную" onClick={event=>{if(event.ctrlKey||event.metaKey||event.shiftKey)return;event.preventDefault();home();}}>
      <svg viewBox="0 0 26 26" aria-hidden="true"><path fill="currentColor" d="M3 3h6v7.2L17 6.9V3h6v20h-6v-8.1L9 18.2V23H3z"/></svg><span>HITORI CUT</span>
    </a>
    <div className="bar-slot" id="bar-left"/><div className="bar-slot" id="bar-right"/>
  </header>;
}

/** A job that goes on out of sight. Without a number only a dot. */
export const JobBadge=({progress}:{progress:number|null})=><i className="job-badge" data-dot={progress===null||undefined}>{progress!==null&&`${Math.round(progress*100)}%`}<span className="sr-only">{progress===null?', видео собирается':' готово'}</span></i>;

export type Page='auto'|'import'|'edit'|'videos';
const pages:{id:Page;name:string;glyph:GlyphName}[]=[{id:'auto',name:'Монтаж',glyph:'film-slate'},{id:'import',name:'Лента',glyph:'cards'},{id:'edit',name:'Редактор',glyph:'scissors'},{id:'videos',name:'Мои видео',glyph:'film-strip'}];
type RailProps={page:Page;select:(page:Page)=>void;disabled:boolean;/** The montage that is being made. */job?:{progress:number|null}|null;offline:boolean;saving:boolean;onOffline:()=>void;onBackups:()=>void};
export function Rail({page,select,disabled,job,offline,saving,onOffline,onBackups}:RailProps){
  const [open,setOpen]=useState(false),box=useRef<HTMLDivElement>(null),[night,toggleTheme]=useTheme();
  useEffect(()=>{
    if(!open)return;
    const away=(e:PointerEvent)=>{if(!(e.target instanceof Node&&box.current?.contains(e.target)))setOpen(false);},key=(e:globalThis.KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);box.current?.querySelector('button')?.focus();}};
    window.addEventListener('pointerdown',away);window.addEventListener('keydown',key);
    return()=>{window.removeEventListener('pointerdown',away);window.removeEventListener('keydown',key);};
  },[open]);
  function move(event:KeyboardEvent<HTMLDivElement>){
    const at=pages.findIndex(p=>p.id===page),n=pages.length,next=event.key==='Home'?0:event.key==='End'?n-1:event.key==='ArrowUp'||event.key==='ArrowLeft'?(at+n-1)%n:event.key==='ArrowDown'||event.key==='ArrowRight'?(at+1)%n:-1;
    if(disabled||next<0)return;
    event.preventDefault();select(pages[next].id);document.getElementById('tab-'+pages[next].id)?.focus();
  }
  return <nav className="rail" aria-label="Разделы">
    <div role="tablist" aria-label="Разделы" aria-orientation="vertical" onKeyDown={move}>{pages.map(({id,name,glyph})=><button type="button" className="rail-button" key={id} id={'tab-'+id} role="tab" tabIndex={page===id?0:-1} aria-selected={page===id} aria-controls={id+'-panel'} /* The open one keeps the keyboard. */ disabled={disabled&&page!==id} onClick={()=>select(id)}><Glyph name={glyph} size={21}/>{name}{id==='auto'&&job&&page!=='auto'&&<JobBadge progress={job.progress}/>}</button>)}</div>
    <div className="rail-end" ref={box}>
      <button type="button" className="rail-button" aria-expanded={open} aria-controls="more-menu" onClick={()=>setOpen(!open)}><Glyph name="dots-three" size={21}/>Ещё</button>
      {open&&<div className="more" id="more-menu">
        <button type="button" onClick={toggleTheme}><Glyph name={night?'sun':'moon'}/>{night?'Светлая тема':'Тёмная тема'}</button>
        <button type="button" disabled={saving||disabled} onClick={()=>{setOpen(false);onOffline();}}><Glyph name="cloud-arrow-down"/><span>{saving?'Сохраняю…':offline?'Обновить офлайн-копию':'Работать без интернета'}<small>{offline?'Сайт уже сохранён в браузере':'Сохраню сайт в этом браузере'}</small></span></button>
        <button type="button" disabled={disabled} onClick={()=>{setOpen(false);onBackups();}}><Glyph name="archive-box"/><span>Копия звуков и проектов<small>Перенести в другой браузер</small></span></button>
        <Shortcuts disabled={disabled}/>
        <footer>Всё собирается на твоём устройстве. Файлы никуда не загружаются.<br/><a href="https://github.com/Jitteryy/hitori-cut" target="_blank" rel="noreferrer">Версия {VERSION}</a></footer>
      </div>}
    </div>
  </nav>;
}
