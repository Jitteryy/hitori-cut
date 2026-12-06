import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {KUAISHOU_AUDIO_DEFAULTS,prepareKuaishouAudio,probeKuaishouVideo,sourceVideoLabel} from '../src/kuaishou-media';

const file=new File(['original'],'sample.mp4');
const sound={file:new File(['voice'],'voice.wav'),name:'Voice',id:'sound-1',duration:3};

test('default import and a zero-volume overlay return the exact original without starting the mixer',async()=>{
  const unexpected=async()=>{throw new Error('Mixer must not run');};
  assert.equal((await prepareKuaishouAudio(file,KUAISHOU_AUDIO_DEFAULTS,null,{},unexpected)).file,file);
  const muted=await prepareKuaishouAudio(file,{...KUAISHOU_AUDIO_DEFAULTS,addedVolume:0},sound,{},unexpected);
  assert.equal(muted.file,file);assert.equal(muted.sound,null);
});

test('audio edits pass the original and requested audio settings to the stream-copy mixer',async()=>{
  const mixed=new File(['mixed'],'mixed.mp4'),settings={...KUAISHOU_AUDIO_DEFAULTS,originalVolume:.2,addedStart:.5};
  const signal=new AbortController().signal;
  const output=await prepareKuaishouAudio(file,settings,sound,{signal},async(source,options)=>{
    assert.equal(source,file);assert.equal(options.sound,sound.file);assert.equal(options.signal,signal);
    assert.deepEqual(options.settings,settings);
    return {file:mixed,duration:3,settings,warning:''};
  });
  assert.deepEqual(output,{file:mixed,settings,sound});
});

test('reads verified dimensions, full duration and actual source packet rate without a video element',async()=>{
  const require=createRequire(import.meta.url),previous=Object.getOwnPropertyDescriptor(globalThis,'self');
  Object.defineProperty(globalThis,'self',{configurable:true,value:{location:{href:'file:///worker.js'}}});
  try{
    const ff=await require('@ffmpeg/core')({wasmBinary:readFileSync(require.resolve('@ffmpeg/core/wasm'))});
    assert.equal(ff.exec('-f','lavfi','-i','color=blue:s=192x108:r=24','-t','0.5','-c:v','libx264','sample.mp4'),0);
    const mp4=new File([ff.FS.readFile('sample.mp4')],'sample.mp4');
    const meta=await probeKuaishouVideo(mp4,new AbortController().signal);
    assert.deepEqual(meta,{width:192,height:108,duration:.5,fps:24});
    assert.equal(sourceVideoLabel(meta),'192×108 · ≈24 fps');
  }finally{if(previous)Object.defineProperty(globalThis,'self',previous);else Reflect.deleteProperty(globalThis,'self');}
});

test('invalid video is rejected and cancellation is preserved',async()=>{
  const abort=new AbortController();
  await assert.rejects(probeKuaishouVideo(file,abort.signal),/Не удалось прочитать видеодорожку/);
  abort.abort();
  await assert.rejects(probeKuaishouVideo(file,abort.signal),{name:'AbortError'});
  await assert.rejects(prepareKuaishouAudio(file,KUAISHOU_AUDIO_DEFAULTS,null,{signal:abort.signal}),{name:'AbortError'});
});
