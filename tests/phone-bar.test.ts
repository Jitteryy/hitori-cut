import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

/** The rules that count on a phone of this width, in the order in which they win. */
const phone=(name:string,width:number)=>{
  const css=readFileSync(`src/ui/${name}.css`,'utf8'),rules:string[]=[];
  for(const head of css.matchAll(/@media([^{]*)\{/g)){
    const limits=[...head[1].matchAll(/\((max|min)-width:(\d+)px\)/g)];
    if(!limits.length||/hover/.test(head[1])||!limits.every(([,side,px])=>side==='max'?width<=+px:width>=+px))continue;
    let at=head.index+head[0].length,depth=1;const from=at;for(;depth;at++)depth+=css[at]==='{'?1:css[at]==='}'?-1:0;
    rules.push(css.slice(from,at-1));
  }
  return rules.join('\n');
};
// Measured in Chrome with a finger: a finished video needs 397 px in the bar, the archive 383, the feed 369.
test('what is downloaded stays in the bar of a phone, the mark steps aside for it',()=>{
  const aside=/\.topbar:has\(\.auto-download,\.film-all\)>\.wordmark\{display:none\}/;
  for(const width of [320,344,360,375,390]){
    assert.match(phone('shell',width),/#bar-right\{flex:none\}/,'nothing on the right is squeezed out of the screen');
    assert.match(phone('shell',width),aside,`${width} px`);
  }
  assert.doesNotMatch(phone('shell',412),aside,'where both fit the mark stays');
});
test('the archive and the feed keep their keys in the bar of a phone apart',()=>{
  const aside=/\.topbar:has\(#bar-left>\.switch\):has\(#bar-right>\*\)>\.wordmark\{display:none\}/;
  for(const width of [320,344,360])assert.match(phone('shell',width),aside,`${width} px`);
  assert.doesNotMatch(phone('shell',390),aside);assert.match(phone('feed',320),/\.feed-pick\{[^}]*min-width:0/,'a long list gives way to the filter beside it');
  // Without the mark 320 px still lack 31 px for a finished video and 17 for the archive.
  assert.match(phone('shell',320),/\.topbar \.switch>button\{padding:0 6px\}/);assert.match(phone('shell',320),/#bar-right>:is\(\.auto-download,\.film-all\)>\.glyph\{display:none\}/);
});
test('the key of the whole screen stays in the row of a player on the narrowest phones',()=>{
  // The time and five keys of 44 px need 350 px, 363 in a film of more than ten minutes.
  for(const width of [320,344,360]){
    const [,part]=/:is\(\.desk,\.feed\) \.transport:not\(\.montage-transport\) \.icon-button\{width:([\d.]+)vw\}/.exec(phone('touch',width))??[];
    assert.ok(part&&126+16+5*width*+part/100<=width,`${width} px`);
  }
  assert.doesNotMatch(phone('touch',375),/\.icon-button\{width:[\d.]+vw\}/,'a wider phone keeps the full 44 px');
});
test('the menu «Ещё» leaves the buttons of the dialog that hangs in it alone',()=>{
  // The dialog of the shortcuts stands inside the menu. As wide as the menu, its cross stood beside the title and squeezed it.
  const css=readFileSync('src/ui/shell.css','utf8')+readFileSync('src/ui/touch.css','utf8');
  assert.match(css,/\.more>button\{[^}]*width:100%/);assert.doesNotMatch(css,/\.more button/);
});
