import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {previewProblem} from '../src/editor-ui';

const {transformSync}=createRequire(import.meta.url)('esbuild') as {transformSync:(text:string,options:{loader:'ts'})=>{code:string}};
const page=readFileSync('src/main.tsx','utf8').replace(/\r\n/g,'\n'),cut=(from:string,to:string)=>{const at=page.indexOf(from),end=page.indexOf(to,at);assert.ok(at>=0&&end>0,from);return page.slice(at,end+to.length);};
/** The page's own way to start the preview, with a player that breaks when it is told to. */
function desk(){
  const said:string[]=[],video=Object.assign(new EventTarget(),{readyState:4,seeking:false,volume:1,error:null as null|{code:number},stopped:false,pause(){},async play(){}});
  Object.defineProperty(video,'currentTime',{get:()=>0,set:()=>{video.seeking=true;}});
  // The page listens for errors from the moment the player is there, so its words come first.
  video.addEventListener('error',()=>said.push(previewProblem(video.error?.code,'1:23')));
  const code=transformSync(cut('async function waitForMedia(','\n}\n')+cut('    async function prepare(){','\n    }\n'),{loader:'ts'}).code;
  const prepare=new Function('video','signal','live','target','captureMonitor','revealMonitor','previewing','point','settingsRef','tick','setError','stopPreview',`${code};return prepare;`)
    (video,new AbortController().signal,()=>true,()=>({sourceTime:83}),()=>{},()=>{},true,{hold:false},{current:{gameVolume:1}},()=>{},(text:string)=>said.push(text),()=>{video.stopped=true;}) as ()=>Promise<void>;
  return {said,video,prepare};
}
test('a recording that breaks while the preview gets ready keeps the words that say where and what to do',async()=>{
  const {said,video,prepare}=desk(),done=prepare();
  await new Promise(resolve=>setImmediate(resolve));video.error={code:3};video.dispatchEvent(new Event('error'));await done;
  assert.deepEqual(said,[previewProblem(3,'1:23')]);assert.match(said[0],/повреждена около 1:23.*Вырежи/);assert.equal(video.stopped,true);
});
test('a preview that does not start for another reason still says so',async()=>{
  const {said,video,prepare}=desk();video.play=()=>Promise.reject(new Error('NotAllowedError'));
  const done=prepare();await new Promise(resolve=>setImmediate(resolve));video.seeking=false;video.dispatchEvent(new Event('seeked'));await done;
  assert.equal(said.length,1);assert.match(said[0],/Предпросмотр не запустился/);
});
