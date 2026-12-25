import test from 'node:test';import assert from 'node:assert/strict';
import {keepSliders} from '../src/slider-touch';

function slider(type='range'){
  const seen:string[]=[],element=Object.assign(new EventTarget(),{type,value:'20'});
  const stop=keepSliders(element,(input,value)=>{input.value=value;});
  element.addEventListener('input',()=>seen.push(element.value));
  const send=(name:string,pointerId=1,pointerType='touch',clientX=100,clientY=100)=>element.dispatchEvent(Object.assign(new Event(name),{pointerId,pointerType,clientX,clientY}));
  // As the browser does at the first touch.
  const jump=(value:string)=>{element.value=value;element.dispatchEvent(new Event('input'));};
  return {element,seen,send,jump,stop};
}

test('a finger that scrolls the page over a slider leaves its value alone, and the page never hears of it',()=>{
  const {element,seen,send,jump}=slider();
  send('pointerdown');jump('64');send('pointermove',1,'touch',103,112);send('pointercancel');
  assert.equal(element.value,'20');assert.deepEqual(seen,[],'no step to undo, no finished video dropped');
  send('pointerdown');send('pointercancel');assert.deepEqual(seen,[]);
});
test('a slider dragged by a finger or a mouse stays where it was left',()=>{
  const {element,seen,send,jump}=slider();
  send('pointerdown');jump('64');assert.deepEqual(seen,[]);
  send('pointermove',1,'touch',112,103);assert.deepEqual(seen,['64'],'it goes sideways: the page hears of it at once');
  jump('70');send('pointerup');send('pointercancel');assert.equal(element.value,'70');assert.deepEqual(seen,['64','70']);
  send('pointerdown',2,'mouse');jump('75');send('pointercancel',2,'mouse');assert.equal(element.value,'75');
  send('pointerdown',3);jump('80');send('pointermove',3,'touch',90,100);send('pointercancel',4);assert.equal(element.value,'80','another finger scrolls');
  assert.deepEqual(seen,['64','70','75','80']);
});
test('a tap sets the slider when the finger is lifted, also when the page has drawn the old value meanwhile',()=>{
  const {element,seen,send,jump}=slider();
  send('pointerdown');jump('64');element.value='20';send('pointerup');
  assert.equal(element.value,'64');assert.deepEqual(seen,['64']);
  send('pointerdown');send('pointerup');assert.deepEqual(seen,['64'],'nothing moved, nothing to say');
});
test('a drag that the browser takes back gives the old value back',()=>{
  const {element,seen,send,jump}=slider();
  send('pointerdown');jump('64');send('pointermove',1,'touch',120,100);send('pointercancel');
  assert.equal(element.value,'20');assert.deepEqual(seen,['64','20']);
});
test('only sliders are watched, and only as long as the page wants it',()=>{
  const field=slider('text');field.send('pointerdown');field.jump('слово');field.send('pointercancel');assert.equal(field.element.value,'слово');
  const gone=slider();gone.stop();gone.send('pointerdown');gone.jump('64');gone.send('pointercancel');assert.equal(gone.element.value,'64');
});
