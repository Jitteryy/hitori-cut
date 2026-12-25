import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav, decodePcmWav, normalizeEffects, validatePcm, validateRemuxProbe, MAX_AUDIO_SECONDS, MAX_INPUT_BYTES, MAX_PCM_BYTES } from '../src/audio-clean-dsp.ts';

test('cleanup has explicit file, time and decoded-memory ceilings', () => {
  assert.equal(MAX_AUDIO_SECONDS, 300);
  assert.equal(MAX_INPUT_BYTES, 250 * 1024 * 1024);
  assert.equal(MAX_PCM_BYTES, 128 * 1024 * 1024);
  assert.throws(() => validatePcm([], 44100));
  assert.throws(() => validatePcm([new Float32Array(1)], NaN));
  assert.throws(() => validatePcm([new Float32Array(1)], 192000));
  assert.throws(() => validatePcm([new Float32Array(1), new Float32Array(2)], 44100));
  assert.throws(() => validatePcm(Array.from({ length: 3 }, () => new Float32Array(1)), 44100));
  assert.throws(() => validatePcm([new Float32Array(8000 * 300 + 1)], 8000));
  // Shape-only validation must reject oversized PCM before allocation/iteration.
  const tooLarge = { length: 18_000_000 } as Float32Array;
  assert.throws(() => validatePcm([tooLarge, tooLarge], 96000), /128 MiB/);
});

test('WAV writes RIFF PCM metadata and stereo interleave without downmixing', () => {
  const buffer = encodeWav([Float32Array.of(-1, 0.25, 1), Float32Array.of(0.5, -0.75, 0)], 44100);
  const view = new DataView(buffer);
  assert.equal(new TextDecoder().decode(buffer.slice(0, 4)), 'RIFF');
  assert.equal(new TextDecoder().decode(buffer.slice(8, 12)), 'WAVE');
  assert.equal(view.getUint32(4, true), buffer.byteLength - 8);
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint32(28, true), 44100 * 4);
  assert.equal(view.getUint16(32, true), 4);
  assert.equal(view.getUint16(34, true), 16);
  assert.deepEqual(Array.from({ length: 6 }, (_, i) => view.getInt16(44 + i * 2, true)), [-32768, 16384, 8192, -24576, 32767, 0]);
  const restored = decodePcmWav(buffer);
  assert.equal(restored.sampleRate, 44100);
  assert.equal(restored.channels.length, 2);
  assert.equal(restored.channels[0][0], -1);
  assert.equal(restored.channels[1][1], -0.75);
});

test('WAV finite bounds: clamps finite overflow, rejects NaN/Infinity and malformed channels', () => {
  const view = new DataView(encodeWav([Float32Array.of(-10, 10)], 8000));
  assert.equal(view.getInt16(44, true), -32768);
  assert.equal(view.getInt16(46, true), 32767);
  for (const value of [NaN, Infinity, -Infinity]) assert.throws(() => encodeWav([Float32Array.of(value)], 44100), /nonfinite/);
  assert.throws(() => encodeWav([new Float32Array(0)], 44100));
  assert.throws(() => encodeWav([Float32Array.of(1), Float32Array.of(1, 2)], 44100));
});

test('effects normalization attenuates both channels together and never boosts quiet audio', () => {
  const source = [Float32Array.of(2, -1), Float32Array.of(0.5, -0.25)];
  const result = normalizeEffects(source);
  assert.equal(result.gain, 0.49);
  assert.ok(Math.abs(result.channels[0][0] - 0.98) < 1e-6);
  assert.equal(result.channels[0][0] / result.channels[1][0], 4);
  assert.equal(source[0][0], 2, 'does not mutate source');
  assert.equal(normalizeEffects([Float32Array.of(0.01)]).gain, 1);
  assert.equal(normalizeEffects([Float32Array.of(0, 0)]).gain, 1);
  assert.throws(() => normalizeEffects([Float32Array.of(NaN)]), /nonfinite/);
  assert.throws(() => normalizeEffects([Float32Array.of(Infinity)]), /nonfinite/);
});

test('mono remains mono; roundtrip quantization error is bounded', () => {
  const input = Float32Array.from({ length: 1024 }, (_, i) => 0.8 * Math.sin(i * 0.17));
  const { channels } = decodePcmWav(encodeWav([input], 48000));
  assert.equal(channels.length, 1);
  for (let i = 0; i < input.length; i++) assert.ok(Math.abs(input[i] - channels[0][i]) <= 2 / 32768);
});

test('WAV parser rejects malformed headers/data before allocating PCM', () => {
  assert.throws(() => decodePcmWav(new ArrayBuffer(43)));
  const wav = encodeWav([Float32Array.of(0)], 44100);
  const bad = wav.slice(0); new DataView(bad).setUint32(40, 100000000, true);
  assert.throws(() => decodePcmWav(bad), /Truncated/);
  const channels = wav.slice(0); new DataView(channels).setUint16(22, 6, true);
  assert.throws(() => decodePcmWav(channels), /channels/);
});

test('remux null-probe verifies input video, AAC channels and duration, not null output', () => {
  const log = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from '/effects.mp4':
  Duration: 00:00:02.04, start: 0.000000, bitrate: 209 kb/s
  Stream #0:0(und): Video: h264 (High), yuv420p, 320x180, 24 fps
  Stream #0:1(und): Audio: aac (LC), 44100 Hz, stereo, fltp
Output #0, null, to 'pipe:':
  Stream #0:0: Video: wrapped_avframe, yuv420p, 320x180
  Stream #0:1: Audio: pcm_s16le, 44100 Hz, stereo, s16
`;
  const expected = { duration: 2, codec: 'h264', channels: 2 };
  assert.doesNotThrow(() => validateRemuxProbe(log, expected));
  assert.throws(() => validateRemuxProbe(log.replace('Duration: 00:00:02.04', 'Duration: 00:00:03.00'), expected), /verification/);
  assert.throws(() => validateRemuxProbe(log.replace('Video: h264', 'Video: hevc'), expected), /verification/);
  assert.throws(() => validateRemuxProbe(log.replace('Audio: aac', 'Audio: mp3'), expected), /verification/);
  assert.throws(() => validateRemuxProbe(log.replace('44100 Hz, stereo, fltp', '44100 Hz, mono, fltp'), expected), /verification/);
  assert.throws(() => validateRemuxProbe(log.replace(/Duration:[^\n]+/, 'Duration: N/A'), expected), /verification/);
  assert.throws(() => validateRemuxProbe(log.split('Output #0,')[1], expected), /verification/);
});
