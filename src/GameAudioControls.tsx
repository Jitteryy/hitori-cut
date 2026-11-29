import {useId} from 'react';
import {DEFAULT_GAME_AUDIO_MIX} from './game-audio-mix';
import type {GameAudioMixSettings} from './game-audio-mix';
import './game-audio-controls.css';

type Props={value:GameAudioMixSettings;onChange:(value:GameAudioMixSettings)=>void;disabled?:boolean};
const presets=[
  {name:'Мягко',value:DEFAULT_GAME_AUDIO_MIX},
  {name:'Голос тише',value:{music:.08,voice:0,naturalness:.02}},
  {name:'Больше естественности',value:{music:.18,voice:.05,naturalness:.18}},
];
export default function GameAudioControls({value,onChange,disabled=false}:Props){
  const id=useId();
  const slider=(key:keyof GameAudioMixSettings,label:string,max=100)=><label className="game-mix-slider" htmlFor={`${id}-${key}`}><span><strong>{label}</strong><output>{Math.round(value[key]*100)}%</output></span><input id={`${id}-${key}`} aria-label={label} type="range" min="0" max={max} step="1" value={Math.round(value[key]*100)} onChange={event=>onChange({...value,[key]:Number(event.target.value)/100})}/></label>;
  return <fieldset className="game-audio-controls" disabled={disabled}><legend>Баланс звука</legend>
    <div className="game-mix-presets">{presets.map(preset=><button key={preset.name} type="button" aria-pressed={Object.keys(value).every(key=>Math.abs(value[key as keyof GameAudioMixSettings]-preset.value[key as keyof GameAudioMixSettings])<.001)} onClick={()=>onChange({...preset.value})}>{preset.name}</button>)}</div>
    {slider('music','Фоновая музыка')}{slider('voice','Комментарий')}
    <details className="game-mix-softness"><summary>Естественность игры</summary>{slider('naturalness','Мягкость обработки',35)}<p>Больше мягкости — меньше резких провалов, но голос и музыка могут просачиваться сильнее.</p></details>
    <p className="game-mix-note">Игра в приоритете. Уровни применяются к оценке модели: голос не всегда удаётся убрать без потерь.</p>
  </fieldset>;
}
