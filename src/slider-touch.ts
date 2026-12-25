type Slider={type?:string;value:string;dispatchEvent(event:Event):boolean};
/** Past the setter of React, or it would not notice that the value has changed. */
const native=(slider:Slider,value:string)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(slider,value);};

/** A finger that scrolls the page may land on a slider, and the browser moves the knob at the first touch already.
 * As soon as the browser takes the finger for scrolling (pointercancel), the slider gets back the value it had. */
export function keepSliders(host:Pick<EventTarget,'addEventListener'|'removeEventListener'>,set=native):()=>void{
  const held=new Map<number,{slider:Slider;value:string}>();
  const down=(event:Event)=>{const {pointerType,pointerId,target}=event as PointerEvent,slider=target as unknown as Slider|null;if(pointerType==='touch'&&slider?.type==='range')held.set(pointerId,{slider,value:slider.value});};
  const up=(event:Event)=>{held.delete((event as PointerEvent).pointerId);};
  const cancel=(event:Event)=>{
    const was=held.get((event as PointerEvent).pointerId);up(event);
    if(!was||was.slider.value===was.value)return;
    set(was.slider,was.value);was.slider.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const all=[['pointerdown',down],['pointerup',up],['pointercancel',cancel]] as const,first={capture:true};
  for(const [name,listener] of all)host.addEventListener(name,listener,first);
  return()=>{for(const [name,listener] of all)host.removeEventListener(name,listener,first);};
}
