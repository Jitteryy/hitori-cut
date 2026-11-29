import {useId} from 'react';
import type {SimpleAudioSettings} from './simple-audio';
import './simple-audio-controls.css';
type Props={value:SimpleAudioSettings;onChange:(value:SimpleAudioSettings)=>void;hasSound:boolean;soundDuration?:number;disabled?:boolean};
export default function SimpleAudioControls({value,onChange,hasSound,soundDuration,disabled=false}:Props){
  const id=useId();
  return <fieldset className="simple-audio-controls" disabled={disabled}><legend>Громкость без нейрообработки</legend>
    <label htmlFor={id+'-original'}><span><strong>Исходный звук ролика</strong><output>{Math.round(value.originalVolume*100)}%</output></span><input id={id+'-original'} aria-label="Громкость исходного звука" type="range" min="0" max="100" step="1" value={Math.round(value.originalVolume*100)} onChange={e=>onChange({...value,originalVolume:Number(e.target.value)/100})}/></label>
    <p>Просто тише весь исходник: игра, музыка и голос вместе. Ничего не вырезается и не разделяется.</p>
    <label htmlFor={id+'-added'}><span><strong>Твой звук</strong><output>{Math.round(value.addedVolume*100)}%</output></span><input id={id+'-added'} aria-label="Громкость своего звука" type="range" min="0" max="100" step="1" value={Math.round(value.addedVolume*100)} disabled={!hasSound} onChange={e=>onChange({...value,addedVolume:Number(e.target.value)/100})}/></label>
    {hasSound&&<label className="simple-audio-start" htmlFor={id+'-start'}><span>Начать свой звук с секунды</span><input id={id+'-start'} aria-label="Начало своего звука" type="number" min="0" max={soundDuration?Math.max(0,soundDuration-.01):3600} step=".1" value={value.addedStart} onChange={e=>onChange({...value,addedStart:Math.min(soundDuration?Math.max(0,soundDuration-.01):3600,Math.max(0,Number(e.target.value)||0))})}/></label>}
    {hasSound&&<p>Твой звук начинается вместе с видео и не зацикливается. Если он закончится раньше, дальше останется тихий исходник. При слишком громкой сумме весь микс немного уменьшается для защиты от перегруза.</p>}
  </fieldset>;
}
