import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const page=readFileSync('src/main.tsx','utf8').replace(/\r\n/g,'\n'),part=(name:string)=>{const from=page.indexOf(`function ${name}(`);return page.slice(from,page.indexOf('\n  }',from));};
test('a project file whose pieces do not fit the recordings changes nothing on the desk',()=>{
  const before=part('connectProject').split('throw new Error(issue)');
  assert.equal(before.length,2);
  assert.doesNotMatch(before[0],/\bset[A-Z]\w*\(|\.clear\(|commandPreview\(|\.current=/,'undo steps, both offers to take back and the place in the preview stay');
});
test('the kept copy of a draft goes only when its sound is read as well',()=>{
  const restore=part('restoreDraft'),answered=restore.indexOf('answerDraft()');
  assert.ok(answered>restore.indexOf('attachSound('),'closed or failed on the way it is offered once more');
  assert.ok(answered<restore.indexOf('catch(error){setError'),'a success answers the card');
  assert.match(restore,/await loadSound\(sound\.id\);if\(controller\.signal\.aborted\)return;/,'stopped while the sound is read');
});
