import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('the menu names the version that is in the package',()=>{
  const shown=/export const VERSION='([^']+)'/.exec(read('src/ui/Shell.tsx'))?.[1],packed=JSON.parse(read('package.json')).version as string;
  assert.equal(shown,packed.split('.').slice(0,2).join('.'));
  assert.equal(JSON.parse(read('package-lock.json')).version,packed);
});
