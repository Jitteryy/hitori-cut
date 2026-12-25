import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

/** The rules of a style sheet that count on a phone, after everything written for wide windows. */
const phone=(name:string)=>{const css=readFileSync(`src/ui/${name}.css`,'utf8');return css.slice(css.indexOf('@media(max-width:860px)'));};
test('the full screen of a phone belongs to the picture, not to the room that the page leaves it',()=>{
  // On the page the picture is lower than the screen, so everything under it can be reached.
  assert.match(phone('desk'),/\.monitor-view video\{height:auto;max-height:62dvh\}/);assert.match(phone('editor'),/\.preview-stage\{height:min\(48dvh,440px\)/);
  assert.match(phone('desk'),/\.monitor:fullscreen\{grid-template-rows:minmax\(0,1fr\) 52px\}\.monitor:fullscreen \.monitor-view video\{height:100%;max-height:100%\}/);
  assert.match(phone('editor'),/\.edit-desk \.preview-panel:fullscreen \.preview-stage\{height:auto\}/);
  const narrow=phone('editor');assert.match(narrow.slice(narrow.indexOf('@media(max-width:430px)')),/\.edit-desk \.preview-panel:fullscreen\{grid-template-rows:minmax\(0,1fr\) auto\}/,'the row of keys stays as low as its keys');
  // The finished file lies under the montage on a phone. In the full screen it would be a third row, as high as the screen itself.
  assert.match(phone('editor'),/\.output-panel\{position:relative/);assert.match(phone('editor'),/\.edit-desk \.preview-panel:fullscreen>\.output-panel\{display:none\}/);
});
