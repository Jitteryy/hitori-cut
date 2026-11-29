import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeStemWav,decodeStemWav} from '../src/audio-stem-cache';
import {encodeWav} from '../src/audio-clean-dsp';

test('Float32 retained stems preserve cancellation peaks beyond full scale without clipping',()=>{
  const channels=[Float32Array.of(-2.25,1.5,.0123456),Float32Array.of(.8,-1.75,-.0000123)];
  const wav=encodeStemWav(channels,44100),v=new DataView(wav);
  assert.equal(v.getUint16(20,true),3);assert.equal(v.getUint16(34,true),32);
  const decoded=decodeStemWav(wav);assert.equal(decoded.sampleRate,44100);
  assert.deepEqual(decoded.channels,channels);
});
test('retained reader accepts legacy PCM16 and checks shape before allocating',()=>{
  assert.equal(decodeStemWav(encodeWav([Float32Array.of(.5,-.25)],48000)).channels[0][0],.5);
  const wav=encodeStemWav([Float32Array.of(.25)],44100);
  for(const mutate of [(v:DataView)=>v.setUint32(40,0xffffffff,true),(v:DataView)=>v.setUint16(32,2,true),(v:DataView)=>v.setUint16(22,3,true),(v:DataView)=>v.setUint32(24,0,true),(v:DataView)=>v.setFloat32(44,NaN,true)]){
    const bad=wav.slice(0);mutate(new DataView(bad));assert.throws(()=>decodeStemWav(bad));
  }
});
test('retained encoding rejects empty, nonfinite or misaligned PCM',()=>{
  assert.throws(()=>encodeStemWav([],44100));
  assert.throws(()=>encodeStemWav([Float32Array.of(Infinity)],44100));
  assert.throws(()=>encodeStemWav([Float32Array.of(1),Float32Array.of(1,2)],44100));
});
