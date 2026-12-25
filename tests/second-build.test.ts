import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {announce,occupied} from '../src/one-job';

const page=readFileSync('src/main.tsx','utf8').replace(/\r\n/g,'\n'),part=(name:string)=>{const from=page.indexOf(`function ${name}(`);return page.slice(from,page.indexOf('\n  }',from));};
test('a second press on the montage button while a reel is being built gets an answer',()=>{
  const stop=announce('reel',()=>true);assert.match(occupied('editor')!,/Сейчас собирается .*Дождись или останови/);stop();
  const start=part('startAuto'),asked=start.indexOf("const other=autoJob&&occupied('editor');");
  assert.ok(asked>0&&asked<start.indexOf('runner.edit('),'the builder itself drops a second order without a word');
  assert.match(start,/if\(other\)\{setBuildNote\(other\);return;\}/);assert.ok(start.indexOf("changeTab('auto')")<asked,'the reel that is being built is shown');
  assert.match(page,/useEffect\(\(\)=>\{if\(!autoJob\)setBuildNote\(''\);\},\[!!autoJob\]\)/);
  assert.match(page,/\{\(offlineMessage\|\|buildNote\)&&<p className="offline-status" role="status">/);
});
