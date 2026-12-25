import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_OUTRO,parseOutro,plainLine,switchOutro} from '../src/outro';

test('a line pasted with a tab in it does not keep the montage from being saved',()=>{
  const line=plainLine('Канал\tв шапке\r\n');
  assert.equal(line,'Канал в шапке ');assert.doesNotThrow(()=>parseOutro({...DEFAULT_OUTRO,name:line}));
  for(const {length,text} of [{length:0,text:''},{length:23,text:'Читы для метро · 7 000+'}]){assert.equal(plainLine(text),text);assert.equal(text.length,length);}
  assert.match(readFileSync('src/OverlayControls.tsx','utf8'),/\[key\]:plainLine\(event\.target\.value\)/);
});
test('the invitation switched off and on again says what the person wrote',()=>{
  assert.deepEqual(switchOutro(true),DEFAULT_OUTRO,'the example at first');
  const own={...DEFAULT_OUTRO,name:'@channel',seconds:4};
  assert.equal(switchOutro(false,own),undefined);
  const again=switchOutro(true)!;assert.deepEqual(again,own);
  again.name='@other';assert.deepEqual(switchOutro(true),own,'every montage gets a copy');
  assert.match(readFileSync('src/OverlayControls.tsx','utf8'),/outro:switchOutro\(on,outro\)/);
});
