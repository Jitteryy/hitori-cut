import test from 'node:test';import assert from 'node:assert/strict';
import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import SimpleAudioControls from '../src/SimpleAudioControls';
const attribute=(tag:string,name:string)=>new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];
test('a slider is read out by its caption and by what it shows, and a press on the caption reaches that very slider',()=>{
  const html=renderToStaticMarkup(createElement(SimpleAudioControls,{value:{originalVolume:.5,addedVolume:.8,addedStart:0},hasSound:false,onChange:()=>{}}));
  const captions=html.match(/<label[^>]*>/g)!,sliders=html.match(/<input[^>]*type="range"[^>]*>/g)!;
  assert.deepEqual(sliders.map(slider=>[attribute(slider,'aria-label'),attribute(slider,'aria-valuetext')]),[['Звук ролика','50%'],['Твой звук','не выбран']]);
  const ids=sliders.map(slider=>attribute(slider,'id'));
  assert.ok(ids.every(Boolean)&&new Set(ids).size===2);assert.deepEqual(captions.map(caption=>attribute(caption,'for')),ids);
});
