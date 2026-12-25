import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { EditSettings, ExportRequest } from '../src/contracts';
import { buildClipCommand, buildConcatManifest, buildFinalCommand, buildNativeClipCommand, validateExportRequest } from '../src/render';

const settings: EditSettings = { keepFullVideo: true, duration: 25, format: 'landscape', fit: 'contain',
  cropX: .5, resolution: 720, fps: 30, musicStart: 0, gameVolume: .4, musicVolume: .7, bpm: null };

test('extra tracks are bounded, resolved without omission, and never extend the edit', () => {
  const file = new File(['data'], 'source');
  const saved = {soundId:'fx', name:'effect', start:300, volume:0};
  const resolved = {...saved, file};
  const request: ExportRequest = {settings:{...settings, soundLayers:[saved]}, soundLayers:[resolved], music:null,
    sources:[{id:'v', file, name:'v', url:'', duration:1, width:100,height:100,candidates:[],analyzed:false,audioAvailable:true}],
    segments:[{id:'clip',sourceId:'v',start:0,duration:1,score:0,reason:'manual'}]};
  assert.equal(validateExportRequest(request).duration, 1);
  assert.throws(() => validateExportRequest({...request, soundLayers:undefined}), /Reconnect/);
  assert.throws(() => validateExportRequest({...request, soundLayers:[{...resolved, soundId:'wrong'}]}), /Reconnect/);
  assert.throws(() => validateExportRequest({...request, soundLayers:[{...resolved,file:new File([], 'empty')}]}), /nonempty/);
  for (const patch of [{start:NaN}, {start:-1}, {start:301}, {volume:1.01}, {volume:-.01}]) {
    assert.throws(() => validateExportRequest({...request, settings, soundLayers:[{...resolved, ...patch}]}), /between/);
  }
  assert.throws(() => validateExportRequest({...request, settings, soundLayers:Array(4).fill(resolved)}), /three/);
});

test('bundled WASM: MP4 preserves game and narration under staggered overlapping tones at the requested gains', async () => {
  const require = createRequire(import.meta.url);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let logs: string[] = [];
    ff.setLogger(({ message }: { message: string }) => logs.push(message));
    function run(...args: string[]) {
      logs = []; ff.reset(); assert.equal(ff.exec(...args), 0, logs.slice(-14).join('\n'));
    }
    function tone(hz: number) {
      const ch = `0.1*sin(2*PI*t*${hz})`;
      return ['-f', 'lavfi', '-i', `aevalsrc=${ch}|${ch}:s=48000`];
    }
    const piece = /file '(.+)'/.exec(buildConcatManifest(1))![1];
    run('-f', 'lavfi', '-i', 'color=s=128x72:r=30', ...tone(200), '-t', '1', '-c:v', 'libx264', '-c:a', 'pcm_s16le', piece);
    for (const hz of [500, 800, 1200]) run(...tone(hz), '-t', '2', `${hz}.wav`);
    ff.FS.writeFile('cuts.txt', buildConcatManifest(1, [1]));
    run(...buildFinalCommand({ listPath: 'cuts.txt', musicPath: '500.wav', outputPath: 'out.mp4', duration: 1, settings,
      soundLayers: [{path:'800.wav',start:.25,volume:.25}, {path:'1200.wav',start:.5,volume:.6}] }));
    // A piece with a clock in whole milliseconds gives frames of 33 and 34 ms by turns.
    const film = Buffer.from(ff.FS.readFile('out.mp4'));
    assert.equal(film.readUInt32BE(film.indexOf('stts') + 8), 1, 'all frames last the same');
    run('-i','out.mp4','-map','0:a:0','-af','pan=mono|c0=c0','-f','f32le','left.pcm');
    const bytes: Uint8Array = ff.FS.readFile('left.pcm');
    const samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    assert.ok(samples.length >= 48000 && samples.length < 49024, 'no extension for either extra track');
    for (const start of [.1, .35, .65, .89]) {
      for (const [hz, amp] of [[200,.04],[500,.07],[800,start > .25 ? .025 : 0],[1200,start > .5 ? .06 : 0]]) {
        let x=0, y=0;
        for (let i=0; i<4800; ++i) {
          const v=samples[Math.round(start*48000)+i], angle=2*Math.PI*i*hz/48000;
          x+=v*Math.sin(angle); y+=v*Math.cos(angle);
        }
        const actual=Math.hypot(x,y)/2400;
        assert.ok(Math.abs(actual-amp)<.004, `at ${start}s, ${hz}Hz amplitude ${actual} vs ${amp}`);
      }
    }
  } finally {
    if (old) Object.defineProperty(globalThis, 'self', old); else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('bundled WASM: a mono recording, song and extra track are as loud in the file as in the editor, on both sides', async () => {
  const require = createRequire(import.meta.url);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let logs: string[] = [];
    ff.setLogger(({ message }: { message: string }) => logs.push(message));
    function run(...args: string[]) {
      logs = []; ff.reset(); assert.equal(ff.exec(...args), 0, logs.slice(-14).join('\n'));
    }
    const mono = (hz: number) => ['-f', 'lavfi', '-i', `aevalsrc=0.1*sin(2*PI*t*${hz}):s=48000`];
    const loud = { ...settings, gameVolume: 1, musicVolume: 1 };
    run('-f', 'lavfi', '-i', 'color=s=128x72:r=30', ...mono(200), '-t', '0.5', '-c:v', 'libx264', '-c:a', 'pcm_s16le', 'game.mkv');
    for (const hz of [500, 800]) run(...mono(hz), '-t', '1', `${hz}.wav`);
    const piece = { inputPath: 'game.mkv', settings: loud, frames: 15, contentFrames: 15, hasAudio: true,
      segment: { id: 'clip', sourceId: 'v', start: 0, duration: .5, score: 0, reason: 'manual' as const } };
    run(...buildClipCommand({ ...piece, outputPath: 'software.mkv' }));
    run(...buildNativeClipCommand({ ...piece, outputPath: 'clip-0.mov' }));
    ff.FS.writeFile('cuts.txt', buildConcatManifest(1, [.5]));
    run(...buildFinalCommand({ listPath: 'cuts.txt', musicPath: '500.wav', outputPath: 'out.mp4', duration: .5, settings: loud,
      soundLayers: [{ path: '800.wav', start: 0, volume: 1 }] }));
    for (const [file, tones] of [['software.mkv', [200]], ['clip-0.mov', [200]], ['out.mp4', [200, 500, 800]]] as const) {
      run('-i', file, '-map', '0:a:0', '-f', 'f32le', '-y', 'both.pcm');
      const bytes: Uint8Array = ff.FS.readFile('both.pcm');
      const samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      for (const hz of tones) for (const side of [0, 1]) {
        let x = 0, y = 0;
        for (let i = 0; i < 14400; ++i) {
          const v = samples[(4800 + i) * 2 + side], angle = 2 * Math.PI * i * hz / 48000;
          x += v * Math.sin(angle); y += v * Math.cos(angle);
        }
        const actual = Math.hypot(x, y) / 7200;
        assert.ok(Math.abs(actual - .1) < .004, `${file}, side ${side}, ${hz}Hz amplitude ${actual} vs .1`);
      }
    }
  } finally {
    if (old) Object.defineProperty(globalThis, 'self', old); else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('bundled WASM: loud shots, alone and under a song, stay below the top of the scale in the finished file', async () => {
  const require = createRequire(import.meta.url);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let logs: string[] = [];
    ff.setLogger(({ message }: { message: string }) => logs.push(message));
    const run = (...args: string[]) => { logs = []; ff.reset(); assert.equal(ff.exec(...args), 0, logs.slice(-14).join('\n')); };
    // Shots over a quiet bed as a recorder saves them, and a mastered song with drums, bass and a chord.
    const shots = (side: number) => `1.6*(random(${side})-0.5)*exp(-18*mod(t+${side}*0.003,0.31))+0.06*(random(${side + 2})-0.5)+0.05*sin(2*PI*180*t)`;
    const song = (side: number) => `0.7*sin(2*PI*55*t)*exp(-7*mod(t,0.5))+0.2*sin(2*PI*${220 + side}*t)+0.2*sin(2*PI*${277 + side}*t)+0.2*sin(2*PI*${330 + side}*t)+0.5*(random(${side})-0.5)*exp(-30*mod(t+0.25,0.5))`;
    run('-f', 'lavfi', '-i', `aevalsrc='${shots(0)}|${shots(1)}':s=48000:d=6`, '-af', 'lowpass=f=9000,volume=1.9,aformat=sample_fmts=s16', '-c:a', 'aac', '-b:a', '128k', 'shots.m4a');
    run('-f', 'lavfi', '-i', `aevalsrc='${song(0)}|${song(1)}':s=48000:d=6`, '-af', 'volume=1.6,alimiter=limit=0.98:level=0', 'song.wav');
    run('-f', 'lavfi', '-i', 'color=s=128x72:r=30', '-i', 'shots.m4a', '-t', '6', '-c:v', 'libx264', '-c:a', 'pcm_f32le', 'clip-0.mov');
    ff.FS.writeFile('cuts.txt', buildConcatManifest(1, [6]));
    const measured = (path: string) => {
      run('-i', path, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-');
      const text = logs.slice(logs.findLastIndex(line => /Summary/.test(line))).join('\n');
      return { peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(text)![1]), loud: Number(/I:\s+(-?[\d.]+) LUFS/.exec(text)![1]) };
    };
    const recorded = measured('clip-0.mov');
    assert.ok(recorded.peak > 3, `the recording itself is too loud: ${recorded.peak} dBTP`);
    for (const [name, musicPath, game] of [['alone', null, 1], ['under a song', 'song.wav', .5]] as const) {
      run(...buildFinalCommand({ listPath: 'cuts.txt', musicPath, outputPath: 'out.mp4', duration: 6, settings: { ...settings, gameVolume: game, musicVolume: .8 } }));
      const { peak, loud } = measured('out.mp4');
      assert.ok(peak < .6, `${name}: ${peak} dBTP`);
      if (!musicPath) assert.ok(loud > recorded.loud - 2.5, `${name}: ${loud} LUFS after ${recorded.loud}`);
    }
  } finally {
    if (old) Object.defineProperty(globalThis, 'self', old); else Reflect.deleteProperty(globalThis, 'self');
  }
});
