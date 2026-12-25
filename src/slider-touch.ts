type Slider={type?:string;value:string;dispatchEvent(event:Event):boolean};
type Touch={slider:Slider;was:string;next?:string;x:number;y:number;free?:boolean};
/** Past the setter of React, or it would not notice that the value has changed. */
const native=(slider:Slider,value:string)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(slider,value);};

/** A finger that scrolls the page may land on a slider, and the browser moves the knob at the first touch already.
 * The page hears of it only when the finger goes sideways or is lifted. When the browser takes the finger for scrolling
 * (pointercancel), the slider gets its value back: nothing to undo appears, and a finished video stays on the screen. */
export function keepSliders(host:Pick<EventTarget,'addEventListener'|'removeEventListener'>,set=native):()=>void{
  const held=new Map<number,Touch>();
  const say=(slider:Slider,value:string)=>{if(slider.value!==value)set(slider,value);slider.dispatchEvent(new Event('input',{bubbles:true}));};
  const release=(touch:Touch)=>{touch.free=true;if(touch.next!==undefined)say(touch.slider,touch.next);};
  const take=(event:Event)=>{const id=(event as PointerEvent).pointerId,touch=held.get(id);held.delete(id);return touch;};
  const down=(event:Event)=>{
    const {pointerType,pointerId,target,clientX:x,clientY:y}=event as PointerEvent,slider=target as unknown as Slider|null;
    if(pointerType==='touch'&&slider?.type==='range')held.set(pointerId,{slider,was:slider.value,x,y});
  };
  const input=(event:Event)=>{
    const touch=[...held.values()].find(item=>!item.free&&item.slider===event.target as unknown);
    if(touch){touch.next=touch.slider.value;event.stopImmediatePropagation();}
  };
  const move=(event:Event)=>{
    const {pointerId,clientX,clientY}=event as PointerEvent,touch=held.get(pointerId);if(!touch||touch.free)return;
    const aside=Math.abs(clientX-touch.x);if(aside>=6&&aside>Math.abs(clientY-touch.y))release(touch);
  };
  const up=(event:Event)=>{const touch=take(event);if(touch&&!touch.free)release(touch);};
  const cancel=(event:Event)=>{
    const touch=take(event);if(!touch||touch.slider.value===touch.was)return;
    if(touch.free)say(touch.slider,touch.was);else set(touch.slider,touch.was);
  };
  const all=[['pointerdown',down],['input',input],['pointermove',move],['pointerup',up],['pointercancel',cancel]] as const,first={capture:true};
  for(const [name,listener] of all)host.addEventListener(name,listener,first);
  return()=>{for(const [name,listener] of all)host.removeEventListener(name,listener,first);};
}
