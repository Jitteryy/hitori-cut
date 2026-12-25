import test from 'node:test';import assert from 'node:assert/strict';
import {keepSliders} from '../src/slider-touch';

function slider(type='range'){
  const seen:string[]=[],element=Object.assign(new EventTarget(),{type,value:'20'});
  element.addEventListener('input',()=>seen.push(element.value));
  const send=(name:string,pointerId=1,pointerType='touch')=>element.dispatchEvent(Object.assign(new Event(name),{pointerId,pointerType}));
  // As the browser does at the first touch.
  const jump=(value:string)=>{element.value=value;element.dispatchEvent(new Event('input'));};
  const stop=keepSliders(element,(input,value)=>{input.value=value;});
  return {element,seen,send,jump,stop};
}

test('a finger that scrolls the page over a slider leaves its value alone',()=>{
  const {element,seen,send,jump}=slider();
  send('pointerdown');jump('64');send('pointercancel');
  assert.equal(element.value,'20');assert.deepEqual(seen,['64','20'],'the page hears that the old value is back');
  send('pointerdown');send('pointercancel');assert.equal(seen.length,2,'nothing moved, nothing to say');
});
test('a slider dragged by a finger or a mouse stays where it was left',()=>{
  const {element,send,jump}=slider();
  send('pointerdown');jump('64');send('pointerup');send('pointercancel');assert.equal(element.value,'64');
  send('pointerdown',2,'mouse');jump('70');send('pointercancel',2,'mouse');assert.equal(element.value,'70');
  send('pointerdown',3);jump('80');send('pointercancel',4);assert.equal(element.value,'80','another finger scrolls');
});
test('only sliders are watched, and only as long as the page wants it',()=>{
  const field=slider('text');field.send('pointerdown');field.jump('слово');field.send('pointercancel');assert.equal(field.element.value,'слово');
  const gone=slider();gone.stop();gone.send('pointerdown');gone.jump('64');gone.send('pointercancel');assert.equal(gone.element.value,'64');
});
