import {endurance,useEndurance} from './endurance';
import type {Wish} from './wish';

/** The other kind was asked for while this device was still making one: it waits for its turn, and one click takes it back. */
export const useQueued=(kind:Wish['kind'])=>useEndurance().after?.kind===kind;
export function Queued({kind}:{kind:Wish['kind']}){
  return <div className="stage-note" role="status"><p className="auto-note">{kind==='film'?'В очереди. Начну сразу, как закончу для ТикТока.':'В очереди. Начну сразу, как закончу видео для YouTube.'}</p><div><button type="button" className="text-button" onClick={endurance.leave}>Убрать из очереди</button></div></div>;
}
