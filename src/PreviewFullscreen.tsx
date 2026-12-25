import {useEffect,useRef,useState} from 'react';
import {Glyph} from './ui/Glyph';
export default function PreviewFullscreen({disabled,target}:{disabled:boolean;target:()=>HTMLElement|null}){
  const[expanded,setExpanded]=useState(false),[error,setError]=useState('');const button=useRef<HTMLButtonElement>(null),owned=useRef(false),currentTarget=useRef(target),currentDisabled=useRef(disabled);currentTarget.current=target;currentDisabled.current=disabled;
  useEffect(()=>{const change=()=>{const active=!!document.fullscreenElement&&document.fullscreenElement===currentTarget.current();setExpanded(active);if(owned.current&&!active){owned.current=false;button.current?.focus({preventScroll:true});}};document.addEventListener('fullscreenchange',change);return()=>document.removeEventListener('fullscreenchange',change);},[]);
  useEffect(()=>{if(disabled&&owned.current&&document.fullscreenElement===currentTarget.current())void document.exitFullscreen().catch(()=>{});},[disabled]);
  if(!document.fullscreenEnabled)return null;
  async function toggle(){
    setError('');try{const stage=target();if(!stage)return;if(document.fullscreenElement===stage)await document.exitFullscreen();else{await stage.requestFullscreen();owned.current=true;setExpanded(true);if(currentDisabled.current)await document.exitFullscreen();}}
    catch{setError('Браузер не разрешил полный экран. Попробуй развернуть окно.');}
  }
  const name=expanded?'Свернуть':'Во весь экран';
  return <><button ref={button} type="button" className="icon-button preview-expand" disabled={disabled} aria-pressed={expanded} aria-label={name} title={name} onClick={()=>void toggle()}><Glyph name={expanded?'corners-in':'corners-out'}/></button>{error&&<span className="stage-hint" role="status">{error}</span>}</>;
}
