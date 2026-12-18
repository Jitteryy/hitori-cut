import {useLayoutEffect,useRef,type KeyboardEvent,type ReactNode} from 'react';
import type {EditSettings} from './contracts';
import {tiktokExportSettings,type ExportMode} from './editor-ui';
import {getOutputDimensions} from './render';
import './export-menu.css';
import {PRESETS,type PresetId} from './montage-tools';
import {clock} from './project';

const icons={
  edit:'M3 5h18v14H3z M8 5v14 M16 5v14 M3 10h5 M16 10h5 M3 14h5 M16 14h5',
  videos:'M3 7h18v14H3z M6 3h12 M10 11l5 3-5 3z',
  import:'M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7 M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7',
  backup:'M4 7h16v14H4z M2 3h20v4H2z M9 11h6',
  offline:'M12 3v12 M7 10l5 5 5-5 M3 15v5h18v-5',
  check:'M4 12l5 5L20 6', close:'M6 6l12 12M6 18L18 6',
  cut:'M9 7a3 3 0 11-6 0 3 3 0 016 0 M9 17a3 3 0 11-6 0 3 3 0 016 0 M8 9l12 11 M8 15L20 4',
  sound:'M3 10v4 M7 5v14 M12 2v20 M17 7v10 M21 10v4',
  adjust:'M3 7h5m4 0h9 M3 17h10m4 0h4 M8 7a2 2 0 104 0 2 2 0 10-4 0 M13 17a2 2 0 104 0 2 2 0 10-4 0',
  exports:'M12 15V3m-5 5 5-5 5 5 M4 13v7h16v-7',
  arrow:'M5 12h14m-5-5 5 5-5 5', fold:'M5 9l7 7 7-7',
  keys:'M2 5h20v14H2z M6 9h.2 M10 9h.2 M14 9h.2 M18 9h.2 M6 12h.2 M10 12h.2 M14 12h.2 M18 12h.2 M9 15h6',
  shield:'M12 2L4 5v6q0 7 8 11 8-4 8-11V5z M8.5 12l2.5 2.5 4.5-5',
};
export function ToolIcon({name,size=18}:{name:keyof typeof icons;size?:number}){
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]}/></svg>;
}
const tabs=['edit','videos','import'] as const;
type Tab=typeof tabs[number];
export function WorkTabs({tab,select,disabled}:{tab:Tab;select:(tab:Tab)=>void;disabled:boolean}){
  const track=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const list=track.current!, selected=list.querySelector<HTMLElement>('[aria-selected=true]')!;
    const place=()=>{
      list.style.setProperty('--tab-left',`${selected.offsetLeft}px`);
      list.style.setProperty('--tab-width',`${selected.offsetWidth}px`);
    };
    place();
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(place);
    for(const item of list.children)observer.observe(item);
    return()=>observer.disconnect();
  },[tab]);
  function move(event:KeyboardEvent<HTMLDivElement>){
    const index=tabs.indexOf(tab);
    const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='ArrowRight'?(index+1)%tabs.length:-1;
    if(disabled||next<0)return;
    event.preventDefault();select(tabs[next]);document.getElementById('tab-'+tabs[next])?.focus();
  }
  return <nav className="work-tabs" aria-label="Навигация по студии"><div ref={track} className="work-tab-list" role="tablist" aria-label="Инструменты" onKeyDown={move}>
    {tabs.map((id,i)=><button key={id} id={'tab-'+id} role="tab" tabIndex={tab===id?0:-1} aria-selected={tab===id} aria-controls={id+'-panel'} disabled={disabled} onClick={()=>select(id)}><ToolIcon name={id}/>{['Видео','Мои видео','Kuaishou'][i]}</button>)}
  </div></nav>;
}

export function FormatPicker({settings,disabled,onPick}:{settings:EditSettings;disabled:boolean;onPick:(id:PresetId)=>void}){
  return <div className="format-picker" role="group" aria-label="Формат ролика">
    {PRESETS.map(p=>{
      const chosen=Object.entries(p.patch).every(([key,value])=>settings[key as keyof EditSettings]===value);
      const ratio=p.patch.format==='vertical'?'9:16':'16:9';
      return <button type="button" key={p.id} aria-pressed={chosen} title={p.description} disabled={disabled} onClick={()=>onPick(p.id)}>
        <svg className="format-sketch" width="48" height="44" viewBox="0 0 48 44" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
          {p.id==='shorts'?<><rect x="13" y="3" width="22" height="38" rx="4"/><path d="M21 11h6 M22 33l5-4-5-4z"/></>:p.id==='youtube'?<><rect x="3" y="10" width="42" height="24" rx="4"/><path d="M21 17l8 5-8 5z"/></>:<><path d="M20 3h17L26 19h9L13 41l6-16h-9z M4 11h6 M2 17h5"/></>}
        </svg>
        <span><strong>{p.name.split(' · ')[0]}</strong><small>{ratio} · {p.patch.resolution}p · {p.patch.fps} fps</small></span>
        <i>{chosen&&<ToolIcon name="check" size={14}/>}</i>
      </button>;
    })}
  </div>;
}

function StudioDialog({title,trigger,disabled,children,kind,onOpen}:{title:string;trigger:ReactNode;disabled:boolean;children:ReactNode;kind:string;onOpen?:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className={kind+'-trigger'} aria-haspopup="dialog" disabled={disabled} onClick={()=>{onOpen?.();ref.current?.showModal();}}>{trigger}</button>
    <dialog className={'studio-dialog '+kind+'-dialog'} ref={ref} aria-label={title} onKeyDown={e=>e.stopPropagation()} onClick={e=>{if(e.target===e.currentTarget)ref.current?.close();}}>
      <div><header><h2>{title}</h2><button type="button" className="dismiss-tool" aria-label="Закрыть" onClick={()=>ref.current?.close()}><ToolIcon name="close"/></button></header>
        {children}
      </div>
    </dialog>
  </>;
}
export function Shortcuts({disabled}:{disabled:boolean}){
  const cmd=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl';
  const bindings=[['Пуск и пауза','Пробел'],['Перемотать на 5 секунд','← / →'],['Перейти на один кадр','Shift + ← / →'],['Разделить видео',cmd+' + B или S'],['Удалить фрагмент или интервал','Delete / Backspace'],['Выделить интервал на видео','Shift + протянуть'],['Обрезать слева / справа','Q / W'],['Предыдущий / следующий стык','↑ / ↓'],['Начало и конец на дорожке','I / O'],['Просмотреть выделение','P'],['Масштаб дорожек','+ / − / 0'],['Снять выделение на дорожке','Esc'],['Отменить действие',cmd+' + Z'],['Вернуть действие',cmd+' + Shift + Z'],['Добавить видео',cmd+' + O'],['Сохранить проект',cmd+' + S'],['Сохранить MP4',cmd+' + Enter'],['Выйти из фокуса','Esc']];
  return <StudioDialog title="Горячие клавиши" kind="shortcuts" trigger={<><ToolIcon name="keys"/>Горячие клавиши</>} disabled={disabled}>
    <dl>{bindings.map(([action,key])=><div key={action}><dt>{action}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
  </StudioDialog>;
}
function ExportFrame({vertical}:{vertical:boolean}){
  return <svg className="export-frame" viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">
    <path d="M2 9V2h7m30 0h7v7m0 30v7h-7M9 46H2v-7" fill="none" stroke="currentColor" strokeWidth="1.5" opacity=".4"/>
    <rect x={vertical?12.75:4} y={vertical?4:12.75} width={vertical?22.5:40} height={vertical?40:22.5} rx="3"/>
    <path d="M21 18.5 30 24l-9 5.5z" fill="white"/>
  </svg>;
}

export function ExportMenu({disabled,settings,valid,tiktokValid,videoLength,outputLength,onExport,onOpen,onQuality,problem}:{
  disabled:boolean;settings:EditSettings;valid:boolean;tiktokValid:boolean;videoLength:number;outputLength:number;
  onExport:(mode:ExportMode)=>void;onOpen:()=>void;onQuality?:(patch:Partial<EditSettings>)=>void;problem?:string;
}){
  const hold=outputLength>videoLength;
  const framing={blur:'Весь кадр, размытый фон',contain:'Весь кадр, чёрные поля',crop:`Обрезка краёв, центр ${Math.round(settings.cropX*100)}%`};
  function option(mode:ExportMode){
    const tiktok=mode==='tiktok';
    const output=tiktok?tiktokExportSettings(settings):settings;
    const vertical=output.format==='vertical';
    const {width,height}=getOutputDimensions(output);
    const duration=tiktok?videoLength:outputLength;
    return <button className="render-option" type="button" disabled={disabled||!(tiktok?tiktokValid:valid)} onClick={event=>{event.currentTarget.closest('dialog')?.close();onExport(mode);}}>
      <ExportFrame vertical={vertical}/>
      <span>
        <strong>{tiktok?'Копия для TikTok':'Сохранить MP4 как в предпросмотре'}</strong>
        <small className="export-spec">{vertical?'9:16':'16:9'} · {width}×{height} · {clock(duration,true)}</small>
        <small>{framing[output.fit]}</small>
        {hold&&<small>{tiktok?'Музыка обрежется по длине видео':'Последний кадр останется до конца музыки'}</small>}
      </span>
      <ToolIcon name="arrow"/>
    </button>;
  }
  return <StudioDialog title="Экспорт видео" kind="export" trigger={<><ToolIcon name="exports"/>Экспорт</>} disabled={disabled} onOpen={onOpen}>
    {onQuality?<>
      <div className="export-quality">
        <div><strong>Разрешение</strong><div role="group" aria-label="Разрешение">
          {([720,1080] as const).map(resolution=><button key={resolution} type="button" aria-pressed={settings.resolution===resolution} disabled={disabled} onClick={()=>{if(settings.resolution!==resolution)onQuality({resolution});}}>{resolution}p</button>)}
        </div></div>
        <div><strong>Плавность</strong><div role="group" aria-label="Плавность">
          {([30,60] as const).map(fps=><button key={fps} type="button" aria-pressed={settings.fps===fps} disabled={disabled} onClick={()=>{if(settings.fps!==fps)onQuality({fps});}}>{fps} fps</button>)}
        </div></div>
      </div>
      <p>Это настройки проекта. Для быстрого экспорта — 720p и 30 fps.</p>
    </>:<p>{settings.resolution}p · {settings.fps} fps</p>}
    <p className="export-logo">{settings.logoOpacity?`Логотип hsoftt · заметность ${Math.round(settings.logoOpacity*100)}%`:'Логотип hsoftt не добавится'}</p>
    {option('standard')}
    {option('tiktok')}
    {(!valid||!tiktokValid)&&<p role="alert">{problem||'Перед сохранением проверь замечания под дорожками.'}</p>}
    <p>{settings.format==='vertical'&&!hold?'Кадр и длительность одинаковы в обоих вариантах. ':''}Видео соберётся на устройстве. Не закрывай вкладку до завершения.</p>
  </StudioDialog>;
}

const tools=[['edit','Видео','preview-panel'],['cut','Монтаж','player-cut-dock'],['videos','Файлы','source-bin'],['sound','Звук','audio-shelf'],['adjust','Кадр','settings-panel']] as const;
export function DeskLinks({focusMode,restore}:{focusMode:boolean;restore:()=>void}){
  return <nav className="desk-links" aria-label="К инструментам монтажа">
    {tools.map(([icon,label,section],index)=><button type="button" key={section} onClick={()=>{
      if(focusMode&&index>1)restore();
      requestAnimationFrame(()=>{
        const target=document.querySelector<HTMLElement>('#edit-panel .'+section);
        target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});
      });
    }}><ToolIcon name={icon}/>{label}</button>)}
  </nav>;
}
