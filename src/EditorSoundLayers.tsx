import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react';
import type {RefObject} from 'react';
import type {SoundLayer} from './contracts';
import {layerStart} from './project';
import {loadSound,type SavedSound} from './sound-library';
import {Glyph,type GlyphName} from './ui/Glyph';

const EMPTY:readonly SoundLayer[]=[];
const bound=(n:number,max:number)=>Math.max(0,Math.min(n,max));
type Options={
  projectFiles?:Record<string,File>;
  layers?:readonly SoundLayer[]; onChange:(layers:SoundLayer[])=>void;
  duration:number; playing:boolean; serial?:number; positionRef?:RefObject<number>; position?:number;
};
type Player={audio:HTMLAudioElement; url?:string; pending:boolean; blocked:boolean};
type Info={length?:number; error?:string};
function pause(player:Player){if(!player.audio.paused||player.pending)player.audio.pause();}
function release(player:Player){
  pause(player);player.audio.onloadedmetadata=null;player.audio.onplaying=null;player.audio.onerror=null;
  player.audio.removeAttribute('src');player.audio.load();
  if(player.url)URL.revokeObjectURL(player.url);
}
export function useEditorSoundLayers(options:Options){
  const {layers=EMPTY,onChange,duration,playing,serial,projectFiles}=options;
  const latest=useRef(options),players=useRef(new Map<string,Player>());
  const [info,setInfo]=useState<Record<string,Info>>({});
  useLayoutEffect(()=>{latest.current=options;});
  useEffect(()=>()=>{for(const entry of players.current.values())release(entry);players.current.clear();},[projectFiles]);
  // Resource ownership is per selected library ID, not per transport tick/edit.
  useEffect(()=>{
    const bank=players.current;
    for(const [id,entry] of bank)if(!layers.some(l=>l.soundId===id)){bank.delete(id);release(entry);}
    for(const {soundId:id} of layers){
      if(bank.has(id))continue;
      const audio=new Audio(),entry:Player={audio,pending:false,blocked:false};
      bank.set(id,entry);audio.preload='auto';
      const live=()=>bank.get(id)===entry;
      const status=(value:Info)=>{if(live())setInfo(old=>({...old,[id]:value}));};
      status({});
      audio.onloadedmetadata=()=>status({length:audio.duration});
      audio.onplaying=()=>{if(live())setInfo(old=>old[id]?.error?{...old,[id]:{length:audio.duration}}:old);};
      audio.onerror=()=>status({error:'Не удалось воспроизвести файл. Проверь звук в библиотеке.'});
      void (projectFiles?.[id]?Promise.resolve(projectFiles[id]):loadSound(id)).then(file=>{
        if(!live())return;
        entry.url=URL.createObjectURL(file);audio.src=entry.url;
      }).catch(()=>status({error:'Файл недоступен. Верни его в библиотеку и наложи заново.'}));
    }
  },[layers,projectFiles]);
  const hasLayers=layers.length>0;
  useLayoutEffect(()=>{
    if(!playing||!hasLayers)return;
    const bank=players.current;
    for(const p of bank.values())p.blocked=false;
    let frame=0,lastTime:number|undefined,movedAt=-Infinity;
    const tick=(now:number)=>{
      const state=latest.current,pos=state.positionRef?.current??state.position??0;
      if(lastTime!==undefined&&pos!==lastTime)movedAt=now;
      lastTime=pos;
      // A frozen master (loading a cut, stalled decoder, or still preparing)
      // must not turn into independent wall-clock playback on the extra tracks.
      const advancing=now-movedAt<120;
      for(const layer of state.layers??EMPTY){
        const p=bank.get(layer.soundId);if(!p)continue;
        const a=p.audio,t=pos-layer.start;
        if(!advancing||pos>=state.duration||t<0||!p.url||a.readyState<1||a.error||t>=a.duration||p.blocked){pause(p);continue;}
        a.volume=bound(layer.volume,1);
        if(!a.seeking&&Math.abs(a.currentTime-t)>(a.paused ? .025 : .11))a.currentTime=t;
        if(a.paused&&!p.pending){
          p.pending=true;
          void a.play().catch((error:unknown)=>{
            if((error instanceof DOMException&&error.name==='AbortError')||bank.get(layer.soundId)!==p)return;
            p.blocked=true;setInfo(old=>({...old,[layer.soundId]:{...old[layer.soundId],error:'Браузер не включил дорожку. Запусти предпросмотр ещё раз.'}}));
          }).finally(()=>{p.pending=false;});
        }
      }
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return()=>{cancelAnimationFrame(frame);for(const p of bank.values())pause(p);};
  },[playing,serial,hasLayers]);
  const ids=layers.map(l=>l.soundId);
  return {layers,ids,duration,info,
    align:(id:string)=>{
      const time=latest.current.positionRef?.current??latest.current.position??0;
      if(!Number.isFinite(time)||duration<=0)return;
      const start=layerStart(Math.floor(time*1000)/1000,duration-.001);
      onChange(layers.map(l=>l.soundId===id?{...l,start}:l));
    },
    add:(sound:SavedSound)=>{if(layers.length<3&&!ids.includes(sound.id))onChange([...layers,{soundId:sound.id,name:sound.name,start:0,volume:.5}]);},
    remove:(id:string)=>onChange(layers.filter(l=>l.soundId!==id)),
    edit:(id:string,patch:Partial<Pick<SoundLayer,'volume'|'start'>>)=>onChange(layers.map(l=>l.soundId===id?{...l,...patch}:l)),
  };
}
function VolumeSlider({label,name,kind,glyph,value,disabled,onChange}:{label:string;name?:string;kind?:'voice'|'music';glyph:GlyphName;value:number;disabled?:boolean;onChange:(volume:number)=>void}){
  const percent=Math.round(value*100),previous=useRef(.5);
  useLayoutEffect(()=>{if(value>0)previous.current=value;},[value]);
  const action=(value>0?'Выключить':'Включить')+' звук: '+(name??label);
  return <div className="fader track-volume" data-kind={kind}>
    <button type="button" className="mix-mute" disabled={disabled} title={value>0?'Выключить':'Включить'} aria-label={action} data-muted={!value||undefined} onClick={()=>onChange(value>0?0:previous.current)}><Glyph name={value>0?glyph:'speaker-slash'}/></button>
    <span title={name??label}>{label}</span>
    <input type="range" min="0" max="100" step="1" value={percent} disabled={disabled} aria-label={name??label} aria-valuetext={percent+'%'} style={{'--v':percent+'%'} as CSSProperties} onChange={e=>onChange(e.currentTarget.valueAsNumber/100)}/><output>{percent}%</output>
  </div>;
}

type Model=ReturnType<typeof useEditorSoundLayers>;
export function EditorSoundLayers({model,disabled=false}:{model:Model;disabled?:boolean}){
  const {layers,info,duration}=model;
  return <section className="editor-sound-layers">
    <h3 className="counted">Звуки поверх<span>{layers.length} из 3</span></h3>
    {!layers.length?<p>Нажми на три точки у звука слева и выбери «Наложить», чтобы он лёг отдельной дорожкой.</p>:<ul>{layers.map(l=><li key={l.soundId}>
      <div className="layer-name"><strong title={l.name}>{l.name}</strong><button type="button" className="icon-button" disabled={disabled} title="Убрать слой" aria-label={'Убрать слой: '+l.name} onClick={()=>model.remove(l.soundId)}><Glyph name="trash" size={16}/></button></div>
      <VolumeSlider label="Громкость" kind="music" glyph="music-notes" name={'Громкость слоя: '+l.name} value={l.volume} disabled={disabled} onChange={volume=>model.edit(l.soundId,{volume})}/>
      <div className="layer-start"><label><span>Начало, с</span><input type="number" min="0" max={layerStart(Infinity,duration)||0} step="0.1" disabled={disabled||!duration} value={l.start} aria-label={'Начало слоя в секундах: '+l.name} onChange={e=>{const n=e.currentTarget.valueAsNumber;if(Number.isFinite(n)||!e.currentTarget.value)model.edit(l.soundId,{start:layerStart(Number.isFinite(n)?n:0,duration)});}}/></label>
        <button type="button" className="btn mix-align" disabled={disabled||!duration} aria-label={'Начать от курсора: '+l.name} title="Начать там, где сейчас курсор" onClick={()=>model.align(l.soundId)}>От курсора</button></div>
      {info[l.soundId]?.error&&<p className="warn-line" role="status">{info[l.soundId].error}</p>}
      {duration>0&&l.start>=duration&&<p className="warn-line">Слой начинается после конца ролика. Уменьши начало.</p>}
    </li>)}</ul>}
  </section>;
}
type MixerOptions=Options&{
  disabled?:boolean; gameVolume:number; onGameVolume:(volume:number)=>void;
  musicName?:string; musicVolume:number; onMusicVolume:(volume:number)=>void;
  /** How long every layer is, for its track. */ onLengths?:(lengths:Record<string,number|undefined>)=>void;
};
export default function EditorSoundMixer({disabled,gameVolume,onGameVolume,musicName,musicVolume,onMusicVolume,onLengths,...options}:MixerOptions){
  const model=useEditorSoundLayers(options),tell=useRef(onLengths);tell.current=onLengths;
  useEffect(()=>tell.current?.(Object.fromEntries(Object.entries(model.info).map(([id,{length}])=>[id,length&&Number.isFinite(length)?length:undefined]))),[model.info]);
  return <>
    <section className="editor-sound-mixer" aria-labelledby="sound-mixer-title">
      <h3 id="sound-mixer-title">Громкость</h3>
      <div>
        <VolumeSlider label="Игра" name="Звук видео" glyph="speaker-high" value={gameVolume} disabled={disabled} onChange={onGameVolume}/>
        {musicName&&<VolumeSlider key={musicName} label="Твой звук" name={'Озвучка или музыка: '+musicName} kind="voice" glyph="waveform" value={musicVolume} disabled={disabled} onChange={onMusicVolume}/>}
      </div>
    </section>
    <EditorSoundLayers model={model} disabled={disabled}/>
  </>;
}
