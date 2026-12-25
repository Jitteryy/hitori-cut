import {useEffect} from 'react';
import {endurance,openPage,useEndurance} from './endurance';
import type {Wish} from './wish';

/** After a crash or a restart: what happened, and one press to go on. Without a press it goes on by itself where the browser allows that. */
export default function Resume({blocked,onGo}:{blocked:boolean;onGo:(kind:Wish['kind'],pressed:boolean)=>void}){
  const {offer,doing}=useEndurance();
  useEffect(openPage,[]);
  // It may have begun by itself: then the page of this kind of video shows it.
  useEffect(()=>{if(doing)onGo(doing,false);},[doing]);
  if(!offer||blocked)return null;
  return <section className="resume" role="status" aria-label="Незаконченная работа"><p>{offer.text}{offer.next&&<> <span>{offer.next}</span></>}</p>
    <div><button type="button" className="btn solid" onClick={()=>{const {kind}=offer.wish;void endurance.resume();onGo(kind,true);}}>{offer.button}</button><button type="button" className="btn plain" onClick={endurance.refuse}>Не продолжать</button></div></section>;
}
