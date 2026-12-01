import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BlobSource, Input, MP4 } from 'mediabunny';
import type { EditSettings } from '../src/contracts';
import { buildConcatManifest, buildFinalCommand, finalTiming, validateFullVideoTrackMetadata } from '../src/render';

const settings: EditSettings = { keepFullVideo: true, douyinExport: true, duration: 25, format: 'landscape', fit: 'contain',
  cropX: .5, resolution: 720, fps: 30, musicStart: 0, gameVolume: .4, musicVolume: .2, bpm: null };

test('profile verifies a single rounded output clock, not original per-clip frame counts', () => {
  for (const fps of [30, 60] as const) {
    const profile = { ...settings, fps };
    const plan = { width: 1280, height: 720, duration: 100 / fps,
      clips: [{ segment: { duration: 80 / fps }, frames: 100 }] } as Parameters<typeof validateFullVideoTrackMetadata>[4];
    const timing = finalTiming(plan.duration, profile);
    assert.equal(timing.frames, 98);
    validateFullVideoTrackMetadata(98 / fps, 1280, 720, 98, plan, profile);
    assert.throws(() => validateFullVideoTrackMetadata(98 / fps, 1280, 720, 97, plan, profile));
    assert.throws(() => validateFullVideoTrackMetadata(100 / fps, 1280, 720, 100, plan, profile));
  }
});

test('bundled WASM: concatenated profile fades only at the opening, retimes both tracks and omits optional tags', async () => {
  const require = createRequire(import.meta.url);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let logs: string[] = [];
    ff.setLogger(({ message }: { message: string }) => logs.push(message));
    function run(...args: string[]) {
      logs = []; ff.reset();
      assert.equal(ff.exec(...args), 0, logs.slice(-14).join('\n'));
    }
    run('-f', 'lavfi', '-i', 'color=c=white:s=160x90:r=30', '-f', 'lavfi', '-i', 'sine=frequency=512:sample_rate=48000',
      '-t', '1.36666667', '-c:v', 'libx264', '-c:a', 'pcm_s16le', '-metadata', 'title=private-input-tag', 'clip-0.mkv');
    ff.FS.writeFile('clip-1.mkv', ff.FS.readFile('clip-0.mkv'));
    ff.FS.writeFile('cuts.txt', buildConcatManifest(2, [41 / 30, 41 / 30]));
    run(...buildFinalCommand({ listPath: 'cuts.txt', outputPath: 'out.mp4', musicPath: 'clip-0.mkv', settings, duration: 82 / 30 }));
    const bytes = ff.FS.readFile('out.mp4');
    const tag = Buffer.from(bytes).toString('latin1').match(/private-input-tag|Lavf[\w.]*|Lavc[\w.]*|x264 - core/);
    assert.equal(tag?.[0], undefined);
    const input = new Input({ formats: [MP4], source: new BlobSource(new Blob([bytes])) });
    try {
      const video = (await input.getPrimaryVideoTrack())!, audio = (await input.getPrimaryAudioTrack())!;
      assert.equal(video.codec, 'avc'); assert.equal(audio.codec, 'aac');
      assert.equal((await video.computePacketStats()).packetCount, 80);
      assert.ok(Math.abs(await input.computeDuration([video]) - 80 / 30) < .002);
      assert.ok(Math.abs(await input.computeDuration([audio]) - 80 / 30) < .022);
    } finally { input.dispose(); }
    run('-i', 'out.mp4', '-vf', 'scale=1:1,format=gray', '-an', '-f', 'rawvideo', 'luma');
    const luma: Uint8Array = ff.FS.readFile('luma');
    assert.equal(luma.length, 80); assert.ok(luma[0] <= 2 && luma[4] > 70 && luma[4] < 160);
    assert.ok(luma.slice(10).every(y => y > 230), 'no repeated fade at the second cut');
  } finally {
    if (old) Object.defineProperty(globalThis, 'self', old); else Reflect.deleteProperty(globalThis, 'self');
  }
});
