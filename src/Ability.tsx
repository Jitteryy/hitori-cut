import {useEffect,useState} from 'react';

/** What this browser lacks for making videos, asked when the page opens: nobody should press the button and wait to hear it. */
export function useLack(ask:()=>Promise<string|null>|string|null,about?:unknown){
  const [lack,setLack]=useState<string|null>(null);
  useEffect(()=>{let live=true;void Promise.resolve().then(ask).then(said=>{if(live)setLack(said);},()=>{});return()=>{live=false;};},[about]);
  return lack;
}
/** Stands over the button. Only a phone is told the second thing: it stops every page that is not on its screen. */
export const Ability=({lack}:{lack:string|null})=>lack?<p className="warn-line lack" role="alert">{lack}</p>:<p className="on-phone">С телефона тоже можно, только не сворачивай браузер: в фоне телефон его останавливает.</p>;
