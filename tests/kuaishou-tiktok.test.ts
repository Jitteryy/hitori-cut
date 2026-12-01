import assert from 'node:assert/strict';
import test from 'node:test';
import {File} from 'node:buffer';
import {importTikTokRequest} from '../src/kuaishou-tiktok';
import {validateExportRequest} from '../src/render';

const mixed=new File(['test bytes'],'linked-with-voice.mp4',{type:'video/mp4'}) as globalThis.File;
const source={duration:12,width:1920,height:1080};
test('direct import finishes the entire mixed clip once, vertically, with no duplicate audio mix',()=>{
  const signal=new AbortController().signal;
  const request=importTikTokRequest(mixed,source,signal,()=>{});
  assert.equal(request.signal,signal);assert.equal(request.sources[0].file,mixed);assert.equal(request.music,null);
  assert.equal(request.settings.gameVolume,1);assert.equal(request.settings.musicVolume,0);
  assert.equal(request.trimBlankOpening,true);assert.equal(request.settings.douyinExport,true);assert.equal(request.settings.fps,60);
  const plan=validateExportRequest(request);assert.equal(plan.width,1080);assert.equal(plan.height,1920);
  assert.equal(plan.clips.length,1);assert.equal(plan.clips[0].segment.start,0);assert.equal(plan.clips[0].segment.duration,12);
});
test('cancel before export starts; reject a bad source without a partial render',()=>{
  assert.throws(()=>importTikTokRequest(mixed,source,AbortSignal.abort(),()=>{}),/abort/i);
  assert.throws(()=>importTikTokRequest(mixed,{...source,duration:302},new AbortController().signal,()=>{}));
});
