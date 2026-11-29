import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GAME_AUDIO_MIX, mixGameAudio, normalizeGameAudioMix } from '../src/game-audio-mix.ts';

const RATE = 16000;
const tone = (length: number, frequency: number, amplitude = 0.2, phase = 0) =>
  Float32Array.from({ length }, (_, i) => amplitude * Math.sin(2 * Math.PI * frequency * i / RATE + phase));
const silence = (length: number) => new Float32Array(length);
const add = (...signals: Float32Array[]) => Float32Array.from(signals[0], (_, i) => signals.reduce((sum, signal) => sum + signal[i], 0));
const scale = (signal: Float32Array, gain: number) => Float32Array.from(signal, value => value * gain);
const monoStems = (dialogue: Float32Array, music: Float32Array, effects: Float32Array) => ({ dialogue: [dialogue], music: [music], effects: [effects] });
function component(signal: Float32Array, frequency: number, start: number, end: number) {
  let re = 0, im = 0;
  for (let i = start; i < end; i++) {
    re += signal[i] * Math.cos(2 * Math.PI * frequency * i / RATE);
    im -= signal[i] * Math.sin(2 * Math.PI * frequency * i / RATE);
  }
  return { amplitude: 2 * Math.hypot(re, im) / (end - start), phase: Math.atan2(im, re) };
}
function projection(signal: Float32Array, reference: Float32Array, start = 0, end = signal.length) {
  let dot = 0, energy = 0;
  for (let i = start; i < end; i++) { dot += signal[i] * reference[i]; energy += reference[i] ** 2; }
  return dot / energy;
}
function gameBursts(length: number) {
  let seed = 4701;
  const result = silence(length);
  for (const at of [10400, 22400, 33600]) for (let i = 0; i < 640 && at + i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const noise = seed / 2147483648;
    result[at + i] = 0.48 * Math.exp(-i / 145) * noise;
  }
  return result;
}

test('mix defaults are quiet music, very low commentary, and a retained-original floor', () => {
  assert.deepEqual(DEFAULT_GAME_AUDIO_MIX, { music: 0.12, voice: 0.03, naturalness: 0.08 });
  assert.deepEqual(normalizeGameAudioMix(), DEFAULT_GAME_AUDIO_MIX);
  assert.notEqual(normalizeGameAudioMix(), DEFAULT_GAME_AUDIO_MIX);
  assert.deepEqual(normalizeGameAudioMix({ music: -2, voice: 3, naturalness: 0 }), { music: 0, voice: 1, naturalness: 0 });
  assert.deepEqual(normalizeGameAudioMix({ voice: 0.2 }), { music: 0.12, voice: 0.2, naturalness: 0.08 });
  for (const value of [NaN, Infinity, -Infinity, '0.1', null]) {
    assert.throws(() => normalizeGameAudioMix({ music: value as number }), /gain/);
  }
  assert.throws(() => normalizeGameAudioMix(null as never));
  assert.throws(() => normalizeGameAudioMix([] as never));
});

test('synthetic music and dialogue harmonics get quieter while original transient game noises survive', () => {
  const length = RATE * 3 + 19;
  const music = add(tone(length, 500, 0.14), tone(length, 750, 0.045));
  const dialogue = add(tone(length, 937.5, 0.12), tone(length, 1875, 0.055), tone(length, 2812.5, 0.025));
  const effects = gameBursts(length);
  const original = add(music, dialogue, effects);
  const saved = original.slice();
  const result = mixGameAudio([original], monoStems(dialogue, music, effects), RATE);
  assert.equal(result.channels.length, 1);
  assert.equal(result.channels[0].length, length);
  assert.deepEqual(original, saved, 'never overwrites original PCM');
  assert.ok(result.gain > 0 && result.gain <= 1);
  const output = result.channels[0];
  const from = 40800, to = 47200;
  for (const frequency of [500, 750]) {
    const ratio = component(output, frequency, from, to).amplitude / component(original, frequency, from, to).amplitude;
    assert.ok(ratio < 0.25 && ratio > 0.04, `music ${frequency} retained ${ratio}`);
  }
  for (const frequency of [937.5, 1875, 2812.5]) {
    const ratio = component(output, frequency, from, to).amplitude / component(original, frequency, from, to).amplitude;
    assert.ok(ratio < 0.19 && ratio > 0.025, `dialogue ${frequency} retained ${ratio}; suppression is not perfect removal`);
  }
  for (const start of [10400, 22400, 33600]) {
    const retained = projection(output, effects, start, start + 640);
    assert.ok(retained > 0.78 && retained < 1.15, `original game transient retained ${retained}`);
  }
  assert.ok(output.every(Number.isFinite));
});

test('unclassified gunshots/steps remain even when the effects estimate misses them entirely', () => {
  const length = RATE * 3;
  const music = tone(length, 500, 0.15);
  const unknownGame = gameBursts(length);
  const original = add(music, unknownGame);
  const { channels: [output] } = mixGameAudio([original], monoStems(silence(length), music, silence(length)), RATE);
  for (const start of [10400, 22400, 33600]) {
    assert.ok(projection(output, unknownGame, start, start + 640) > 0.85, 'complex residual must protect unknown original game sounds');
  }
  assert.ok(component(output, 500, 40800, 47200).amplitude < 0.04, 'background still gets quieter away from shots');
});

test('naturalness is an audible minimum original-signal retention, not a wet effects blend', () => {
  const length = RATE * 2;
  const original = tone(length, 1000);
  const stems = monoStems(original, silence(length), silence(length));
  const low = mixGameAudio([original], stems, RATE, { music: 0, voice: 0, naturalness: 0.08 }).channels[0];
  const gentle = mixGameAudio([original], stems, RATE, { music: 0, voice: 0, naturalness: 0.4 }).channels[0];
  const lowRatio = projection(low, original, RATE, length - 1000);
  const gentleRatio = projection(gentle, original, RATE, length - 1000);
  assert.ok(lowRatio > 0.079 && lowRatio < 0.09, `low floor ${lowRatio}`);
  assert.ok(gentleRatio > 0.399 && gentleRatio < 0.41, `gentle floor ${gentleRatio}`);
  assert.deepEqual(mixGameAudio([original], stems, RATE, { naturalness: 1 }).channels[0], original);
});

test('coincident voice/game energy deliberately leaks rather than claiming perfect speech removal', () => {
  const length = RATE * 2;
  const voice = tone(length, 1000, 0.15);
  const effects = voice.slice(); // Deliberately indistinguishable time/frequency content.
  const original = add(voice, effects);
  const { channels: [output] } = mixGameAudio([original], monoStems(voice, silence(length), effects), RATE);
  const retained = projection(output, original, RATE, length - 1600);
  assert.ok(retained > 0.48 && retained < 0.56, `shared bins retain voice as well as game energy: ${retained}`);
});

test('one linked mask preserves stereo polarity/balance even for anti-phase audio', () => {
  const length = RATE + 37;
  const music = tone(length, 500, 0.16);
  const effects = add(tone(length, 2500, 0.1), gameBursts(length));
  const left = add(music, effects), right = scale(left, -0.5);
  const paired = (signal: Float32Array) => [signal, scale(signal, -0.5)];
  const { channels, gain } = mixGameAudio([left, right], {
    dialogue: paired(silence(length)), music: paired(music), effects: paired(effects),
  }, RATE);
  assert.equal(channels.length, 2);
  assert.equal(channels[0].length, length);
  assert.equal(gain, 1);
  for (let i = 0; i < length; i++) assert.ok(Math.abs(channels[1][i] + 0.5 * channels[0][i]) < 1e-7);
  assert.ok(projection(channels[0], effects, 10400, 11040) > 0.75, 'anti-phase stereo is not cancelled by mono analysis');
});

test('original inter-channel quadrature phase survives frequency-selective attenuation', () => {
  const length = RATE * 2;
  const music = [tone(length, 500), tone(length, 500, 0.2, Math.PI / 2)];
  const effects = [tone(length, 2500, 0.1), tone(length, 2500, 0.1, -Math.PI / 3)];
  const original = music.map((channel, c) => add(channel, effects[c]));
  const result = mixGameAudio(original, { dialogue: [silence(length), silence(length)], music, effects }, RATE);
  for (const frequency of [500, 2500]) for (let c = 0; c < 2; c++) {
    const before = component(original[c], frequency, RATE, length - 1600);
    const after = component(result.channels[c], frequency, RATE, length - 1600);
    assert.ok(Math.abs(Math.atan2(Math.sin(after.phase - before.phase), Math.cos(after.phase - before.phase))) < 0.002);
    const ratio = after.amplitude / before.amplitude;
    assert.ok(frequency === 500 ? ratio < 0.15 : ratio > 0.98);
  }
});

test('full music/voice gains return exactly the original samples, or one shared peak attenuation', () => {
  const channels = [Float32Array.of(0.25, -0.7, 0, 0.8), Float32Array.of(-0.1, 0.6, 0.3, 0)];
  const stems = { dialogue: channels, music: channels, effects: channels };
  const full = mixGameAudio(channels, stems, RATE, { music: 1, voice: 1 });
  assert.equal(full.gain, 1);
  assert.deepEqual(full.channels, channels);
  assert.notEqual(full.channels[0], channels[0]);
  const loud = [Float32Array.of(2, -1), Float32Array.of(-0.5, 0.25)];
  const result = mixGameAudio(loud, { dialogue: loud, music: loud, effects: loud }, RATE, { music: 1, voice: 1 });
  assert.equal(result.gain, 0.49);
  for (let c = 0; c < 2; c++) for (let i = 0; i < 2; i++) assert.equal(result.channels[c][i], Math.fround(loud[c][i] * result.gain));
});

test('streaming overlap-add covers short/unaligned clips and edges without delay or truncation', () => {
  for (const length of [1, 17, 511, 512, 513, 2047, 2048, 2049, 7777]) {
    const original = Float32Array.from({ length }, (_, i) => 0.25 * Math.sin(i * 0.17));
    original[0] = 0.5; original[length - 1] = -0.45;
    const { channels: [output], gain } = mixGameAudio([original], monoStems(silence(length), silence(length), original), RATE);
    assert.equal(output.length, length);
    assert.equal(gain, 1);
    for (let i = 0; i < length; i++) assert.ok(Math.abs(output[i] - original[i]) < 1e-6, `length ${length}, sample ${i}`);
  }
});

test('no stem waveform can create game audio where the original is silent; finite extreme PCM stays safe', () => {
  const length = 4097;
  const zero = silence(length), estimated = tone(length, 500);
  const result = mixGameAudio([zero], monoStems(estimated, estimated, estimated), RATE);
  assert.ok(result.channels[0].every(value => value === 0));
  assert.equal(result.gain, 1);
  const huge = Float32Array.of(3e38, -3e38, 1e38);
  const safe = mixGameAudio([huge], monoStems(silence(3), silence(3), huge), RATE);
  assert.ok(safe.gain > 0 && safe.gain <= 1);
  assert.ok(safe.channels[0].every(value => Number.isFinite(value) && Math.abs(value) <= 0.980001));
});

test('stationary music attenuation settles smoothly without gating/pumping or loudness boosts', () => {
  const length = RATE * 3;
  const music = tone(length, 500, 0.2);
  const zero = silence(length);
  const result = mixGameAudio([music], monoStems(zero, music, zero), RATE);
  const quiet = scale(music, 0.125);
  const quietResult = mixGameAudio([quiet], monoStems(zero, quiet, zero), RATE);
  assert.equal(result.gain, 1);
  assert.equal(quietResult.gain, 1, 'quiet audio is not automatically made louder');
  let previous = 1;
  for (let start = 4096; start + 1024 < length - 2048; start += 1024) {
    const retained = projection(result.channels[0], music, start, start + 1024);
    assert.ok(retained <= previous + 0.002, 'stationary suppression must not repeatedly pump open');
    assert.ok(retained >= 0.119, 'no gate holes below the requested music gain');
    previous = retained;
  }
  assert.ok(previous < 0.121);
  for (let i = 0; i < length; i++) {
    assert.ok(Math.abs(quietResult.channels[0][i] - result.channels[0][i] * 0.125) < 1e-7, 'no level-dependent compression or fake transients');
  }
});

test('rejects nonfinite samples, malformed stems and unsafe PCM sizes before processing', () => {
  const valid = Float32Array.of(0.1, 0.2);
  const stems = monoStems(valid, valid, valid);
  for (const sampleRate of [NaN, Infinity, 0, 7999, 96001, 16000.5]) assert.throws(() => mixGameAudio([valid], stems, sampleRate));
  for (const value of [NaN, Infinity, -Infinity]) {
    assert.throws(() => mixGameAudio([Float32Array.of(value, 0)], stems, RATE), /nonfinite/);
    for (const source of ['dialogue', 'music', 'effects'] as const) {
      assert.throws(() => mixGameAudio([valid], { ...stems, [source]: [Float32Array.of(value, 0)] }, RATE, { music: 1, voice: 1 }), /nonfinite/);
    }
  }
  assert.throws(() => mixGameAudio([], stems, RATE));
  assert.throws(() => mixGameAudio([silence(0)], monoStems(silence(0), silence(0), silence(0)), RATE));
  assert.throws(() => mixGameAudio([valid, valid, valid], stems, RATE));
  assert.throws(() => mixGameAudio([valid, silence(3)], stems, RATE));
  assert.throws(() => mixGameAudio([valid], { ...stems, music: [silence(3)] }, RATE));
  assert.throws(() => mixGameAudio([valid], { ...stems, effects: [] }, RATE));
  assert.throws(() => mixGameAudio([valid], undefined as never, RATE));
  assert.throws(() => mixGameAudio([[0.1, 0.2] as never], stems, RATE), /Float32Array/);
  assert.throws(() => mixGameAudio([{ length: 40_000_000 } as Float32Array], stems, 96000), /128 MiB/);
  assert.throws(() => mixGameAudio([{ length: RATE * 301 } as Float32Array], stems, RATE), /five minutes/);
});
