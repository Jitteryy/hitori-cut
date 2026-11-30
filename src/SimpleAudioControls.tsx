import {useId} from 'react';
import type {SimpleAudioSettings} from './simple-audio';
import './simple-audio-controls.css';
type Props={value:SimpleAudioSettings;onChange:(value:SimpleAudioSettings)=>void;hasSound:boolean;soundDuration?:number;disabled?:boolean};
export default function SimpleAudioControls({value,onChange,hasSound,soundDuration,disabled=false}:Props){
  const id=useId();
  return <fieldset className="simple-audio-controls" disabled={disabled}><legend>Баланс звука</legend>
    <label htmlFor={id+'-original'}><span><strong>Звук исходного ролика</strong><output htmlFor={id+'-original'}>{Math.round(value.originalVolume*100)}%</output></span><input id={id+'-original'} aria-label="Громкость исходного звука" aria-describedby={id+'-original-note'} type="range" min="0" max="100" step="1" value={Math.round(value.originalVolume*100)} onChange={e=>onChange({...value,originalVolume:Number(e.target.value)/100})}/></label>
    <p id={id+'-original-note'}>Игра, музыка и голос становятся тише вместе. Без разделения дорожек и нейроочистки.</p>
    <label htmlFor={id+'-added'}><span><strong>Добавленный звук</strong><output htmlFor={id+'-added'}>{hasSound?Math.round(value.addedVolume*100)+'%':'Не выбран'}</output></span><input id={id+'-added'} aria-label="Громкость своего звука" type="range" min="0" max="100" step="1" value={Math.round(value.addedVolume*100)} disabled={!hasSound} onChange={e=>onChange({...value,addedVolume:Number(e.target.value)/100})}/></label>
    {!hasSound&&<p>Необязательно: выбери музыку или озвучку в «Твоих звуках».</p>}
    {hasSound&&<label className="simple-audio-start" htmlFor={id+'-start'}><span>Пропустить в начале звука, сек</span><input id={id+'-start'} aria-label="Начало своего звука" aria-describedby={id+'-timing-note'} type="number" min="0" max={soundDuration?Math.max(0,soundDuration-.01):3600} step=".1" value={value.addedStart} onChange={e=>onChange({...value,addedStart:Math.min(soundDuration?Math.max(0,soundDuration-.01):3600,Math.max(0,Number(e.target.value)||0))})}/></label>}
    {hasSound&&<p id={id+'-timing-note'}>Выбранный фрагмент звука начнётся вместе с видео, без зацикливания. После него останется звук ролика. При перегрузе громкость всего микса автоматически снизится.</p>}
  </fieldset>;
}
