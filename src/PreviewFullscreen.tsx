import {useEffect,useRef,useState} from 'react';
export default function PreviewFullscreen({disabled,target}:{disabled:boolean;target:()=>HTMLElement|null}){
  const[expanded,setExpanded]=useState(false),[error,setError]=useState('');const button=useRef<HTMLButtonElement>(null),owned=useRef(false),currentTarget=useRef(target),currentDisabled=useRef(disabled);currentTarget.current=target;currentDisabled.current=disabled;
  useEffect(()=>{const change=()=>{const active=document.fullscreenElement===currentTarget.current();setExpanded(active);if(owned.current&&!active){owned.current=false;button.current?.focus({preventScroll:true});}};document.addEventListener('fullscreenchange',change);return()=>document.removeEventListener('fullscreenchange',change);},[]);
  useEffect(()=>{if(disabled&&owned.current&&document.fullscreenElement===currentTarget.current())void document.exitFullscreen().catch(()=>{});},[disabled]);
  if(!document.fullscreenEnabled)return null;
  async function toggle(){
    setError('');try{const stage=target();if(!stage)return;if(document.fullscreenElement===stage)await document.exitFullscreen();else{await stage.requestFullscreen();owned.current=true;setExpanded(true);if(currentDisabled.current)await document.exitFullscreen();}}
    catch{setError('Браузер не разрешил полный экран. Попробуй развернуть окно.');}
  }
  return <div className="preview-expand-control"><button ref={button} type="button" className="quiet preview-expand" disabled={disabled} aria-pressed={expanded} onClick={()=>void toggle()}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>{expanded?'Свернуть':'Во весь экран'}</button>{error&&<span role="status">{error}</span>}</div>;
}
