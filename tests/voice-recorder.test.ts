import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {VoicePcmBuffer,VoiceCapture,VOICE_MAX_PCM_BYTES,VOICE_MAX_SECONDS,validateVoiceSampleRate,voiceErrorMessage} from '../src/voice-recorder.ts';
import type {VoiceCaptureEnvironment,VoiceRecording} from '../src/voice-recorder.ts';

test('mono WAV is real little-endian PCM16, with correct duration and RIFF sizes',()=>{
  const pcm=new VoicePcmBuffer(44100);
  pcm.append(Float32Array.of(-1,-0.5,0,0.5,1,2,-2));
  const wav=pcm.encodeWav(),view=new DataView(wav);
  const text=(start:number,end:number)=>new TextDecoder().decode(wav.slice(start,end));
  assert.equal(text(0,4),'RIFF');assert.equal(text(8,12),'WAVE');assert.equal(text(12,16),'fmt ');assert.equal(text(36,40),'data');
  assert.equal(view.getUint32(4,true),wav.byteLength-8);assert.equal(view.getUint32(16,true),16);
  assert.equal(view.getUint16(20,true),1);assert.equal(view.getUint16(22,true),1);
  assert.equal(view.getUint32(24,true),44100);assert.equal(view.getUint32(28,true),88200);
  assert.equal(view.getUint16(32,true),2);assert.equal(view.getUint16(34,true),16);assert.equal(view.getUint32(40,true),14);
  assert.deepEqual(Array.from({length:7},(_,i)=>view.getInt16(44+i*2,true)),[-32768,-16384,0,16384,32767,32767,-32768]);
  assert.equal(pcm.duration,7/44100);
});

test('sample rates, empty and non-finite PCM are validated',()=>{
  for(const rate of [0,7999,48001,96000,NaN,Infinity,44100.5])assert.throws(()=>validateVoiceSampleRate(rate));
  for(const rate of [8000,44100,48000])assert.doesNotThrow(()=>validateVoiceSampleRate(rate));
  const pcm=new VoicePcmBuffer(48000);assert.throws(()=>pcm.encodeWav(),/пустая/);
  for(const value of [NaN,Infinity,-Infinity])assert.throws(()=>pcm.append(Float32Array.of(0,value)),/некорректный/);
  assert.equal(pcm.frames,0,'invalid chunks are not partially retained');
  assert.throws(()=>pcm.append([0] as unknown as Float32Array));
});

test('PCM memory and duration have a hard 60s ceiling at 44.1 and 48 kHz',()=>{
  assert.equal(VOICE_MAX_SECONDS,60);assert.equal(VOICE_MAX_PCM_BYTES,11_520_000);
  for(const rate of [44100,48000]){
    const pcm=new VoicePcmBuffer(rate),oversize=new Float32Array(rate*60+2000);
    assert.equal(pcm.append(oversize),0);assert.equal(pcm.frames,rate*60);assert.equal(pcm.duration,60);assert.equal(pcm.full,true);
    assert.ok(pcm.byteLength<=VOICE_MAX_PCM_BYTES);
    assert.equal(pcm.append(Float32Array.of(1)),0);assert.equal(pcm.frames,rate*60);
    assert.equal(pcm.encodeWav().byteLength,44+rate*60*2);
    pcm.clear();assert.equal(pcm.frames,0);assert.equal(pcm.byteLength,0);
  }
});

test('retained PCM owns its accepted samples, and peak is bounded',()=>{
  const pcm=new VoicePcmBuffer(48000),chunk=Float32Array.of(0.25,2);
  assert.equal(pcm.append(chunk),1);chunk[0]=1;
  assert.equal(new DataView(pcm.encodeWav()).getInt16(44,true),8192);
});

function deferred<T>(){let resolve!:(value:T)=>void;let reject!:(error:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
function fixture({permission,module}:{permission?:Promise<MediaStream>;module?:Promise<void>}={}){
  const calls={stop:0,close:0,disconnect:0,node:0,started:0};
  const track={onended:null as null|(()=>void),stop(){calls.stop++;}};
  const stream={getTracks:()=>[track]} as unknown as MediaStream;
  const port={onmessage:null as null|((event:{data:unknown})=>void),postMessage(_message:unknown){},close(){}};
  const disconnect=()=>{calls.disconnect++;};
  const node={port,onprocessorerror:null,connect(){},disconnect};
  const context={sampleRate:48000,state:'running',resume:async()=>{},close:async()=>{calls.close++;context.state='closed';},
    audioWorklet:{addModule:()=>module??Promise.resolve()},destination:{},
    createMediaStreamSource:()=>({connect(){},disconnect}),createGain:()=>({gain:{value:1},connect(){},disconnect})};
  const recordings:VoiceRecording[]=[],errors:Error[]=[],progress:number[]=[];
  const environment={getUserMedia:()=>permission??Promise.resolve(stream),createContext:()=>context,createNode:()=>{calls.node++;return node;}} as unknown as VoiceCaptureEnvironment;
  const capture=new VoiceCapture({workletUrl:'/base/voice-capture.worklet.js',environment,onStarted:()=>{calls.started++;},onProgress:seconds=>progress.push(seconds),onComplete:value=>recordings.push(value),onError:value=>errors.push(value)});
  const emit=(data:unknown)=>port.onmessage?.({data});
  return {capture,calls,stream,track,context,node,emit,recordings,errors,progress};
}

test('permission is requested only by start, late permission after cancel releases tracks without capture',async()=>{
  const permission=deferred<MediaStream>(),f=fixture({permission:permission.promise});
  assert.equal(f.calls.close,0);assert.equal(f.calls.node,0);
  const start=f.capture.start();f.capture.cancel();assert.equal(f.calls.close,1);
  permission.resolve(f.stream);await start;
  assert.equal(f.calls.stop,1);assert.equal(f.calls.node,0);assert.equal(f.calls.started,0);
  assert.equal(f.recordings.length,0);assert.equal(f.errors.length,0);
});

test('cancel while loading worklet never connects nodes and closes the acquired microphone',async()=>{
  const module=deferred<void>(),f=fixture({module:module.promise});
  const start=f.capture.start();await Promise.resolve();await Promise.resolve();
  f.capture.cancel();module.resolve();await start;
  assert.equal(f.calls.stop,1);assert.equal(f.calls.close,1);assert.equal(f.calls.node,0);
});

test('stop flushes PCM, releases tracks immediately, completes once and closes graph',async()=>{
  const f=fixture();await f.capture.start();assert.equal(f.calls.started,1);
  f.emit({type:'chunk',samples:new Float32Array(48000)});assert.deepEqual(f.progress,[1]);
  f.capture.stop();assert.ok(f.calls.stop>=1);assert.equal(f.recordings.length,0);
  f.emit({type:'chunk',samples:Float32Array.of(0.5)});f.emit({type:'done'});f.emit({type:'done'});
  assert.equal(f.recordings.length,1);assert.equal(f.recordings[0].duration,48001/48000);
  assert.equal(f.calls.close,1);assert.ok(f.calls.disconnect>=3);assert.equal(f.node.port.onmessage,null);
  f.capture.cancel();assert.equal(f.calls.close,1);
});

test('oversize chunks auto-finish at exactly 60s; no indefinite PCM growth',async()=>{
  const f=fixture();await f.capture.start();f.emit({type:'chunk',samples:new Float32Array(48000*60+128)});
  assert.equal(f.recordings[0].duration,60);assert.equal(f.recordings[0].wav.byteLength,44+48000*60*2);
  assert.equal(f.calls.close,1);assert.ok(f.calls.stop>=1);
});

test('what was said before the microphone broke off is handed out once and marked as cut short',async()=>{
  const lost=fixture();await lost.capture.start();
  lost.emit({type:'chunk',samples:new Float32Array(96000)});lost.track.onended?.();
  assert.equal(lost.errors.length,0);assert.equal(lost.recordings.length,0,'the last block is still on its way');
  lost.emit({type:'chunk',samples:new Float32Array(48000)});lost.emit({type:'done'});lost.emit({type:'done'});
  assert.equal(lost.recordings.length,1);assert.equal(lost.recordings[0].duration,3);assert.equal(lost.recordings[0].cut,true);
  assert.equal(lost.recordings[0].wav.byteLength,44+48000*3*2);assert.equal(lost.calls.close,1);assert.equal(lost.errors.length,0);
  const damaged=fixture();await damaged.capture.start();
  damaged.emit({type:'chunk',samples:new Float32Array(48000)});damaged.emit({type:'chunk',samples:Float32Array.of(NaN)});damaged.emit({type:'done'});
  assert.equal(damaged.recordings[0]?.duration,1,'one damaged block does not cost the blocks before it');assert.equal(damaged.errors.length,0);
  const broken=fixture();await broken.capture.start();
  broken.emit({type:'chunk',samples:new Float32Array(48000)});(broken.node.onprocessorerror as unknown as ()=>void)();broken.emit({type:'done'});
  assert.equal(broken.recordings[0]?.cut,true);assert.equal(broken.errors.length,0);
  const stopped=fixture();await stopped.capture.start();
  stopped.emit({type:'chunk',samples:new Float32Array(48000)});stopped.capture.stop();stopped.emit({type:'done'});
  assert.equal(stopped.recordings[0].cut,undefined,'a stop by hand is no break');
});

test('permission errors, empty recordings, invalid chunks and microphone loss clean up',async()=>{
  const denied=fixture({permission:Promise.reject(Object.assign(new Error('denied'),{name:'NotAllowedError'}))});
  await denied.capture.start();assert.match(denied.errors[0].message,/Разреши/);assert.equal(denied.calls.close,1);
  const empty=fixture();await empty.capture.start();empty.emit({type:'done'});assert.match(empty.errors[0].message,/пустая/);assert.equal(empty.calls.close,1);
  const invalid=fixture();await invalid.capture.start();invalid.emit({type:'chunk',samples:Float32Array.of(NaN)});assert.equal(invalid.errors.length,1);assert.equal(invalid.calls.close,1);
  const ended=fixture();await ended.capture.start();ended.track.onended?.();assert.match(ended.errors[0].message,/отключён/);assert.equal(ended.calls.close,1);
  assert.match(voiceErrorMessage(Object.assign(new Error(),{name:'NotFoundError'})),/не найден/);
});

test('actual worklet downmixes stereo, sends silent output, flushes and caps its own memory',async()=>{
  let Processor:any;
  const packets:any[]=[];
  class Base {port={onmessage:null as any,postMessage:(message:any)=>packets.push(message)};}
  const code=await readFile(new URL('../public/voice-capture.worklet.js',import.meta.url),'utf8');
  runInNewContext(code,{AudioWorkletProcessor:Base,sampleRate:48000,Float32Array,registerProcessor:(_name:string,processor:unknown)=>{Processor=processor;}});
  const worklet=new Processor(),output=[Float32Array.of(1,1)];
  assert.equal(worklet.process([[Float32Array.of(1,0.5),Float32Array.of(-1,0.5)]],[output]),true);
  assert.deepEqual(Array.from(output[0]),[0,0]);
  worklet.port.onmessage({data:{type:'stop'}});
  assert.deepEqual(Array.from(packets[0].samples),[0,0.5]);assert.equal(packets[1].type,'done');
  assert.equal(worklet.process([],[]),false);
  packets.length=0;const capped=new Processor(),block=new Float32Array(4096);
  while(capped.process([[block]],[]))assert.ok(capped.block.length<=4096);
  assert.equal(packets.filter(p=>p.type==='chunk').reduce((sum,p)=>sum+p.samples.length,0),48000*60);
  assert.equal(packets.filter(p=>p.type==='done').length,1);
});
