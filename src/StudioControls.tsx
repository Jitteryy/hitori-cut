import {useRef,type ReactNode} from 'react';
import type {EditSettings} from './contracts';
import {PRESETS,type PresetId} from './montage-tools';
import {Glyph,type GlyphName} from './ui/Glyph';

const names={edit:'scissors',auto:'lightning',videos:'film-strip',import:'cards',backup:'archive-box',offline:'cloud-arrow-down',check:'check',close:'x',cut:'scissors',sound:'waveform',adjust:'sliders-horizontal',exports:'upload-simple',arrow:'arrow-right',fold:'caret-down',keys:'keyboard',shield:'shield-check'} satisfies Record<string,GlyphName>;
export const ToolIcon=({name,size=18}:{name:keyof typeof names;size?:number})=><Glyph name={names[name]} size={size}/>;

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

function StudioDialog({title,trigger,disabled,children,kind}:{title:string;trigger:ReactNode;disabled:boolean;children:ReactNode;kind:string}){
  const ref=useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className={kind+'-trigger'} aria-haspopup="dialog" disabled={disabled} onClick={()=>ref.current?.showModal()}>{trigger}</button>
    <dialog className={'studio-dialog '+kind+'-dialog'} ref={ref} aria-label={title} onKeyDown={e=>e.stopPropagation()} onClick={e=>{if(e.target===e.currentTarget)ref.current?.close();}}>
      <div><header><h2>{title}</h2><button type="button" className="dismiss-tool" aria-label="Закрыть" onClick={()=>ref.current?.close()}><ToolIcon name="close"/></button></header>
        {children}
      </div>
    </dialog>
  </>;
}
export function Shortcuts({disabled}:{disabled:boolean}){
  const cmd=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl';
  const bindings=[['Пуск и пауза','Пробел'],['Перемотать на 5 секунд','← / →'],['Перейти на один кадр','Shift + ← / →'],['Разделить видео',cmd+' + B или S'],['Удалить фрагмент или интервал','Delete / Backspace'],['Выделить интервал на видео','Shift + протянуть'],['Обрезать слева / справа','Q / W'],['Предыдущий / следующий стык','↑ / ↓'],['Начало и конец на дорожке','I / O'],['Просмотреть выделение','P'],['Масштаб дорожек','+ / − / 0'],['Снять выделение на дорожке','Esc'],['Отменить действие',cmd+' + Z'],['Вернуть действие',cmd+' + Shift + Z'],['Добавить видео',cmd+' + O'],['Сохранить проект',cmd+' + S'],['Скачать MP4',cmd+' + Enter'],['Выйти из фокуса','Esc']];
  return <StudioDialog title="Горячие клавиши" kind="shortcuts" trigger={<><Glyph name="keyboard"/>Горячие клавиши</>} disabled={disabled}>
    <dl>{bindings.map(([action,key])=><div key={action}><dt>{action}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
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
