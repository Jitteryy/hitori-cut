import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Escape pressed twice while a project is being saved does not take the window and its message away',()=>{
  // The browser lets a page refuse the first Escape only: the second one closes the dialog whatever the page says.
  const shelf=readFileSync('src/ProjectShelf.tsx','utf8'),closed=shelf.match(/<dialog [^\n]*onClose=\{\(\)=>\{(.*?)\}\}/)?.[1];
  assert.ok(closed,'the window hears that the browser has closed it');
  const run=(mode:string|null,locked:boolean)=>{const done:string[]=[];new Function('mode','locked','ref','onCancel',closed)(mode,locked,{current:{showModal:()=>done.push('open again')}},()=>done.push('closed'));return done;};
  assert.deepEqual(run('save',true),['open again'],'the work goes on, and its result is said here');
  assert.deepEqual(run('open',false),['closed'],'the page knows, and the button opens the window again');
  assert.deepEqual(run(null,false),[],'closed by the page itself');
});
