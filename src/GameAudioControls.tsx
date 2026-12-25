import {DEFAULT_GAME_AUDIO_MIX} from './game-audio-mix';
import type {GameAudioMixSettings} from './game-audio-mix';
import {Slider} from './StudioControls';

type Props={value:GameAudioMixSettings;onChange:(value:GameAudioMixSettings)=>void;disabled?:boolean};
const presets=[
  {name:'Мягко',value:DEFAULT_GAME_AUDIO_MIX},
  {name:'Голос тише',value:{music:.08,voice:0,naturalness:.02}},
  {name:'Больше естественности',value:{music:.18,voice:.05,naturalness:.18}},
];
export default function GameAudioControls({value,onChange,disabled=false}:Props){
  const slider=(key:keyof GameAudioMixSettings,label:string,max=100,title?:string)=><Slider name={label} title={title} said={Math.round(value[key]*100)+'%'} min={0} max={max} step={1} value={Math.round(value[key]*100)} onChange={n=>onChange({...value,[key]:n/100})}/>;
  return <fieldset className="simple-audio-controls" disabled={disabled}><legend className="sr-only">Баланс звука</legend>
    <div className="chips">{presets.map(preset=><button className="chip" key={preset.name} type="button" aria-pressed={Object.keys(value).every(key=>Math.abs(value[key as keyof GameAudioMixSettings]-preset.value[key as keyof GameAudioMixSettings])<.001)} onClick={()=>onChange({...preset.value})}>{preset.name}</button>)}</div>
    {slider('music','Фоновая музыка')}{slider('voice','Комментарий')}{slider('naturalness','Мягкость обработки',35,'Меньше резких провалов, но голос и музыка просачиваются сильнее')}
  </fieldset>;
}
