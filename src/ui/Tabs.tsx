import type {KeyboardEvent} from 'react';

/** The pages at the side of a desk. The page itself has role="tabpanel" and is named by 'side-' and the chosen key. */
export function Tabs<Key extends string>({label,value,tabs,onChange}:{label:string;value:Key;tabs:Partial<Record<Key,string>>;onChange:(key:Key)=>void}){
  const keys=Object.keys(tabs) as Key[];
  function move(e:KeyboardEvent){
    const at=keys.indexOf(value),next=e.key==='ArrowRight'?(at+1)%keys.length:e.key==='ArrowLeft'?(at+keys.length-1)%keys.length:-1;
    if(next<0)return;
    e.preventDefault();onChange(keys[next]);document.getElementById('side-'+keys[next])?.focus();
  }
  return <div className="inspector-tabs" role="tablist" aria-label={label} onKeyDown={move}>{keys.map(key=><button type="button" key={key} id={'side-'+key} role="tab" aria-selected={key===value} tabIndex={key===value?0:-1} onClick={()=>onChange(key)}>{tabs[key]}</button>)}</div>;
}
