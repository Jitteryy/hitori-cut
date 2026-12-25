import {useId,useRef,type CSSProperties,type ReactNode} from 'react';
import type {EditSettings} from './contracts';
import {PRESETS,type PresetId} from './montage-tools';
import {Glyph,type GlyphName} from './ui/Glyph';

const names={edit:'scissors',auto:'lightning',videos:'film-strip',import:'cards',backup:'archive-box',offline:'cloud-arrow-down',check:'check',close:'x',cut:'scissors',sound:'waveform',adjust:'sliders-horizontal',exports:'upload-simple',arrow:'arrow-right',fold:'caret-down',keys:'keyboard',shield:'shield-check'} satisfies Record<string,GlyphName>;
export const ToolIcon=({name,size=18}:{name:keyof typeof names;size?:number})=><Glyph name={names[name]} size={size}/>;

/** The number stands before the slider and may be labelled as well: without the id it would take the caption for itself. */
export function Slider({name,said,value,min,max,step,title,onChange}:{name:string;said:string;value:number;min:number;max:number;step:number;title?:string;onChange:(value:number)=>void}){
  const id=useId();
  return <label className="field" htmlFor={id} title={title}><span>{name}<output>{said}</output></span><input id={id} type="range" min={min} max={max} step={step} value={value} aria-label={name} aria-valuetext={said} style={{'--v':`${max>min?(value-min)/(max-min)*100:0}%`} as CSSProperties} onChange={e=>onChange(Number(e.target.value))}/></label>;
}
export const Toggle=({name,note,on,disabled,onChange}:{name:string;note?:string;on:boolean;disabled?:boolean;onChange:(on:boolean)=>void})=><label className="toggle"><span>{name}{note&&<small>{note}</small>}</span><input type="checkbox" checked={on} disabled={disabled} onChange={e=>onChange(e.target.checked)}/></label>;

const formats:Record<PresetId,string>={shorts:'ТикТок',youtube:'YouTube',quick:'Быстрый'};
/** Output size in one press. Music, volumes and cuts stay as they are. */
export function FormatPicker({settings,disabled,onPick}:{settings:EditSettings;disabled:boolean;onPick:(id:PresetId)=>void}){
  return <div className="switch wide format-picker" role="group" aria-label="Формат ролика">{PRESETS.map(p=><button type="button" key={p.id} title={`${p.patch.format==='vertical'?'9:16':'16:9'}, ${p.patch.resolution}p, ${p.patch.fps} кадров в секунду`} disabled={disabled}
    aria-pressed={Object.entries(p.patch).every(([key,value])=>settings[key as keyof EditSettings]===value)} onClick={()=>onPick(p.id)}>{formats[p.id]}</button>)}</div>;
}

function StudioDialog({title,trigger,disabled,children,kind,bare}:{title:string;trigger:ReactNode;disabled:boolean;children:ReactNode;kind:string;/** Only the icon: the words are in the title. */bare?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className={bare?'icon-button':kind+'-trigger'} title={bare?title:undefined} aria-label={bare?title:undefined} aria-haspopup="dialog" disabled={disabled} onClick={()=>ref.current?.showModal()}>{trigger}</button>
    <dialog className={'studio-dialog '+kind+'-dialog'} ref={ref} aria-label={title} onKeyDown={e=>e.stopPropagation()} onClick={e=>{if(e.target===e.currentTarget)ref.current?.close();}}>
      <div><header><h2>{title}</h2><button type="button" className="dismiss-tool" aria-label="Закрыть" onClick={()=>ref.current?.close()}><ToolIcon name="close"/></button></header>
        {children}
      </div>
    </dialog>
  </>;
}
export function Shortcuts({disabled,bare}:{disabled:boolean;bare?:boolean}){
  const cmd=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl';
  // Keys of one press stand together, another way to do the same comes after them.
  const groups:[string,[string,...string[][]][]][]=[
    ['Просмотр',[['Пуск и пауза',['Пробел']],['На 5 секунд',['←'],['→']],['На один кадр',['Shift','←'],['Shift','→']],['Соседний стык',['↑'],['↓']],['Посмотреть выделение',['P']],['Масштаб дорожек',['+'],['−'],['0']],['Выйти из фокуса',['Esc']]]],
    ['Монтаж',[['Разделить',[cmd,'B'],['S']],['Удалить фрагмент или интервал',['Delete']],['Обрезать слева, справа',['Q'],['W']],['Выделить интервал мышью',['Shift']],['Начало и конец интервала',['I'],['O']],['Снять выделение',['Esc']],['Отменить',[cmd,'Z']],['Вернуть',[cmd,'Shift','Z']]]],
    ['Файлы',[['Добавить видео',[cmd,'O']],['Сохранить проект',[cmd,'S']],['Скачать MP4',[cmd,'Enter']]]],
  ];
  return <StudioDialog title="Горячие клавиши" kind="shortcuts" bare={bare} trigger={bare?<Glyph name="keyboard"/>:<><Glyph name="keyboard"/>Горячие клавиши</>} disabled={disabled}>
    <div className="shortcuts-groups">{groups.map(([group,rows])=><section key={group}><h3>{group}</h3><dl>{rows.map(([action,...ways])=><div key={action}><dt>{action}</dt><dd>{ways.map((keys,i)=><span key={i}>{keys.map(k=><kbd key={k}>{k}</kbd>)}</span>)}</dd></div>)}</dl></section>)}</div>
  </StudioDialog>;
}
