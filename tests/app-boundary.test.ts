import test from 'node:test';import assert from 'node:assert/strict';
import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import AppBoundary from '../src/AppBoundary';
test('normal editor content passes through unchanged',()=>{const child=createElement('span',null,'Editor');const boundary=new AppBoundary({children:child});assert.equal(boundary.render(),child);});
test('render failure shows a local recovery screen without unsafe HTML or storage-reset actions',()=>{
  const boundary=new AppBoundary({children:null});boundary.state=AppBoundary.getDerivedStateFromError(new Error('<script>private failure</script>'));
  const html=renderToStaticMarkup(boundary.render());assert.match(html,/Перезагрузить редактор/);assert.match(html,/не очищались/);assert.ok(!html.includes('<script>private'));assert.ok(html.includes('&lt;script&gt;'));
});
