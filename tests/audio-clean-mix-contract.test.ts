import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encodeWav } from '../src/audio-clean-dsp.ts';
import {encodeStemWav} from '../src/audio-stem-cache';
import { decodeMixSource } from '../src/audio-clean.worker.ts';
import { validateMixPair } from '../src/audio-clean.ts';
import type { CleanupMixSource } from '../src/import-contracts.ts';

const wav = (length = 128, rate = 48000, count = 2) => new Blob([
  encodeWav(Array.from({ length: count }, (_, c) => Float32Array.from({ length }, (_, i) => Math.sin(i / 9 + c) * 0.1)), rate),
], { type: 'audio/wav' });
const source = (): CleanupMixSource => ({ original: wav(), dialogue: wav(), music: wav(), effects: wav() });

test('retained sources decode all four PCM16 WAVs at native stereo rate', async () => {
  const result = await decodeMixSource(source());
  assert.deepEqual(Object.keys(result), ['original', 'dialogue', 'music', 'effects']);
  for (const stem of Object.values(result)) {
    assert.equal(stem.sampleRate, 48000);
    assert.equal(stem.channels.length, 2);
    assert.equal(stem.channels[0].length, 128);
    assert.notDeepEqual(stem.channels[0], stem.channels[1]);
  }
});

test('remix retains Float32 model cancellation peaks without PCM16 clipping',async()=>{
  const channels=[Float32Array.of(1.5,-1.25,.35),Float32Array.of(-2,.45,1.1)];
  const blob=new Blob([encodeStemWav(channels,44100)],{type:'audio/wav'});
  const result=await decodeMixSource({original:blob,dialogue:blob,music:blob,effects:blob});
  for(const pcm of Object.values(result))assert.deepEqual(pcm.channels,channels);
});
test('retained sources reject missing/untyped/non-WAV audio and mismatched shape', async () => {
  await assert.rejects(decodeMixSource(null as unknown as CleanupMixSource), /Missing/);
  for (const name of ['original', 'dialogue', 'music', 'effects'] as const) {
    const missing = source(); delete (missing as Partial<CleanupMixSource>)[name];
    await assert.rejects(decodeMixSource(missing), /expected bounded/);
    for (const malformed of [new Blob(['fake'], { type: 'audio/wav' }), new Blob([await wav().arrayBuffer()]), new Blob([await wav().arrayBuffer()], { type: 'audio/mpeg' })]) {
      await assert.rejects(decodeMixSource({ ...source(), [name]: malformed }), /expected bounded/);
    }
  }
  for (const mismatch of [wav(127), wav(128, 44100), wav(128, 48000, 1)]) {
    await assert.rejects(decodeMixSource({ ...source(), music: mismatch }), /identical sample rate, channel count and frame count/);
  }
});

test('retained sources reject malformed PCM metadata, RIFF bounds and extra data chunks', async () => {
  const original = await wav().arrayBuffer();
  for (const [offset, value, bits] of [[4, original.byteLength, 32], [20, 3, 16], [28, 1, 32], [32, 2, 16], [34, 32, 16], [40, 1000000, 32]] as const) {
    const buffer = original.slice(0), view = new DataView(buffer);
    if (bits === 16) view.setUint16(offset, value, true); else view.setUint32(offset, value, true);
    await assert.rejects(decodeMixSource({ ...source(), effects: new Blob([buffer], { type: 'audio/wav' }) }));
  }
  const duplicate = new Uint8Array(original.byteLength + 10);
  duplicate.set(new Uint8Array(original)); duplicate.set(new TextEncoder().encode('data'), original.byteLength);
  const view = new DataView(duplicate.buffer);
  view.setUint32(4, duplicate.length - 8, true); view.setUint32(original.byteLength + 4, 2, true);
  await assert.rejects(decodeMixSource({ ...source(), dialogue: new Blob([duplicate], { type: 'audio/wav' }) }), /retained WAV chunks/);
});

test('mix/video pairing allows only short AAC rounding, never a different duration or layout', () => {
  const pcm = { frames: 48000 * 20, sampleRate: 48000, channelCount: 2 };
  assert.doesNotThrow(() => validateMixPair({ duration: 20.04, channels: 2 }, pcm));
  for (const input of [{ duration: 21, channels: 2 }, { duration: 19, channels: 2 }, { duration: 20, channels: 1 }, { duration: NaN, channels: 2 }, { duration: 301, channels: 2 }]) {
    assert.throws(() => validateMixPair(input, pcm), /not the same clip/);
  }
  assert.throws(() => validateMixPair({ duration: 20, channels: 2 }, { ...pcm, sampleRate: NaN }));
});

test('three-stem inference and fast remix cannot fall back to isolated effects or load NN on remix', () => {
  const worker = readFileSync(new URL('../src/audio-clean.worker.ts', import.meta.url), 'utf8');
  assert.match(worker, /targets: \['dialogue', 'music', 'effects'\]/);
  assert.doesNotMatch(worker, /targets: \['effects'\]|normalizeEffects/);
  const remix = worker.slice(worker.indexOf("if (data.type === 'remix')"), worker.indexOf("if (data.type !== 'separate')"));
  assert.match(remix, /decodeMixSource/);
  assert.match(remix, /mixGameAudio/);
  assert.doesNotMatch(remix, /import\(|fetch\(|InferenceSession|separate\(/);
  assert.ok(worker.indexOf('await session.release(); session = undefined;') < worker.indexOf("send({ type: 'result', wav, original"));
  const pipeline = readFileSync(new URL('../src/audio-clean.ts', import.meta.url), 'utf8');
  assert.match(pipeline, /'-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k'/);
  assert.match(pipeline, /validateRemuxProbe\(verified.join/);
  assert.match(pipeline, /await remux\(job, extra.file, extra.path, extra.input/);
});
