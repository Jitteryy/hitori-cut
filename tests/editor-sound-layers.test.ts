import test from 'node:test';
import assert from 'node:assert/strict';
import type {ReactElement} from 'react';
import {cloneSoundLayers} from '../src/project';
import {EditorSoundLayers} from '../src/EditorSoundLayers';

type Props=Record<string,unknown>&{children?:unknown};
const elements=(node:unknown):ReactElement<Props>[]=>Array.isArray(node)?node.flatMap(elements):node&&typeof node==='object'&&'props' in node?[node as ReactElement<Props>,...elements((node as ReactElement<Props>).props.children)]:[];

test('the start of a sound laid over a long montage stays where the project accepts it',()=>{
  const layer={soundId:'sound-'+'a'.repeat(64),name:'фон',start:0,volume:.5},starts:number[]=[];
  const model={layers:[layer],ids:[layer.soundId],duration:600,info:{},align(){},add(){},remove(){},edit(_id:string,patch:{start?:number}){starts.push(patch.start!);}};
  const field=elements(EditorSoundLayers({model})).find(e=>String(e.props['aria-label']).startsWith('Начало слоя'))!,type=(value:string)=>(field.props.onChange as (e:unknown)=>void)({currentTarget:{value,valueAsNumber:value?Number(value):NaN}});
  for(const value of ['12.5','320','9999','-3',''])type(value);
  assert.deepEqual(starts,[12.5,300,300,0,0]);assert.equal(field.props.max,300);
  // The project and the undo history refuse anything later, and an error there closes the whole editor.
  assert.doesNotThrow(()=>cloneSoundLayers([{...layer,start:300}]));assert.throws(()=>cloneSoundLayers([{...layer,start:300.1}]),/время начала/);
});
