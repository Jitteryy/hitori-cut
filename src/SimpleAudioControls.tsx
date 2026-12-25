import {useId} from 'react';
import type {SimpleAudioSettings} from './simple-audio';
import {Slider} from './StudioControls';
type Props={value:SimpleAudioSettings;onChange:(value:SimpleAudioSettings)=>void;hasSound:boolean;soundDuration?:number;disabled?:boolean};
export default function SimpleAudioControls({value,onChange,hasSound,soundDuration,disabled=false}:Props){
  const id=useId(),most=soundDuration?Math.max(0,soundDuration-.01):3600,share=(n:number)=>Math.round(n*100);
  return <fieldset className="simple-audio-controls" disabled={disabled}><legend className="sr-only">Баланс звука</legend>
    <Slider name="Звук ролика" title="Игра, музыка и голос ролика становятся тише вместе" said={share(value.originalVolume)+'%'} min={0} max={100} step={1} value={share(value.originalVolume)} onChange={n=>onChange({...value,originalVolume:n/100})}/>
    <fieldset disabled={!hasSound}><Slider name="Твой звук" title={hasSound?undefined:'Выбери музыку или озвучку в «Твоих звуках»'} said={hasSound?share(value.addedVolume)+'%':'не выбран'} min={0} max={100} step={1} value={share(value.addedVolume)} onChange={n=>onChange({...value,addedVolume:n/100})}/></fieldset>
    {hasSound&&<label className="field simple-audio-start" htmlFor={id} title="Звук начнётся вместе с видео с этого места и не повторится"><span>Начать твой звук с, секунд</span><input id={id} aria-label="Начало своего звука" type="number" min="0" max={most} step=".1" value={value.addedStart} onChange={e=>onChange({...value,addedStart:Math.min(most,Math.max(0,Number(e.target.value)||0))})}/></label>}
  </fieldset>;
}
