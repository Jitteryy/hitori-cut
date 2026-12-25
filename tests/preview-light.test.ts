import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const page=readFileSync('src/main.tsx','utf8').replace(/\r\n/g,'\n'),part=(name:string)=>{const from=page.indexOf(`function ${name}(`);return page.slice(from,page.indexOf('\n  }',from));};
test('the preview shows a piece in the light that the finished video gets',()=>{
  assert.match(page,/const light=\(full\|\|previewing\)&&!pending\?gradeFilter\(playback\[previewIndex\]\?\.grade\):'';/);
  assert.match(page,/<video ref=\{videoRef\}.{0,200}style=\{light\?\{\.\.\.picture,filter:light\}:picture\}/);
  // The last picture of a piece covers the change to the next one, so it keeps the light it was shown in.
  assert.match(part('captureMonitor'),/bridge\.style\.filter=video\.style\.filter;/);
  assert.match(part('drawBackdrop'),/ctx\.filter=`blur\(16px\) \$\{video\.style\.filter\}`\.trim\(\);/);
});
