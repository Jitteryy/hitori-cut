import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeWav} from '../src/audio-clean-dsp';
import {audioRanges, cutAudioRange} from '../src/audio-timeline';
import {loadWaveform, MAX_COLUMNS, MAX_WAVEFORM_BYTES, waveformColumns} from '../src/music-waveform';
import {decodeMusicPeaks} from '../src/music-waveform.worker';

test('decodes actual PCM on both channels, including opposite phases, silence and late transients', async () => {
  const left = new Float32Array(16000), right = new Float32Array(16000);
  left[8] = 0.5;
  right[8] = -0.5;
  right[15999] = -1;
  const peaks = await decodeMusicPeaks(new Blob([encodeWav([left, right], 8000)]));
  assert.ok(peaks);
  assert.equal(peaks.length, 2000);
  assert.deepEqual([...peaks.slice(0, 3)], [0, 128, 0]);
  assert.equal(peaks[1999], 255);
  assert.equal(peaks.filter(Boolean).length, 2);
});

test('musicStart, explicit cuts, and output tail all use the same half-open timeline', () => {
  const peaks = Uint8Array.of(255, 10, 30, 250, 255, 40, 20);
  const uncut = audioRanges(0.007, 0.001);
  const retained = cutAudioRange(uncut, 0.002, 0.004);
  const explicit = audioRanges(0.007, 0.005, retained);
  const {high, mean, end, max} = waveformColumns(peaks, explicit, 0.008, 4);
  assert.deepEqual([...high], [30, 40, 0, 0]);
  assert.deepEqual([...mean], [20, 30, 0, 0]);
  assert.equal(end, 2);
  assert.equal(max, 40);
  assert.deepEqual([...waveformColumns(peaks, uncut, 0.002, 4).high], [10, 10, 30, 30]);
});

test('preserves the last transient at fractional pixels without drawing the first cut sample', () => {
  const peaks = new Uint8Array(1001);
  peaks[999] = 125;
  peaks[1000] = 255;
  const {high} = waveformColumns(peaks, [{start: 0, duration: 1}], 1, 19);
  assert.equal(high[18], 125);
});

test('caps canvas work and never invents amplitude for silence or absent data', () => {
  const peaks = new Uint8Array(100);
  const ranges = [{start: 0, duration: 1}];
  const silent = waveformColumns(peaks, ranges, 1, 10 ** 9);
  assert.equal(silent.max, 0);
  assert.equal(silent.end, MAX_COLUMNS);
  assert.equal(waveformColumns(peaks, ranges, NaN, 10).end, 0);
  assert.equal(waveformColumns(peaks, [], 1, 100).end, 0);
});

test('aborting stops decoding and ignores queued responses; cache is by File identity', () => {
  const source = new File(['one'], 'track.wav');
  let starts = 0, stops = 0;
  const jobs: Worker[] = [];
  function start() {
    starts++;
    const job = {postMessage() {}, terminate() { stops++; }} as unknown as Worker;
    jobs.push(job);
    return job;
  }
  const publish = (peaks: Uint8Array) => results.push(peaks[0]);
  const results: number[] = [];
  const cancel = loadWaveform(source, start, publish);
  cancel?.();
  jobs[0].onmessage?.(new MessageEvent('message', {data: Uint8Array.of(99)}));
  loadWaveform(source, start, publish);
  jobs[1].onmessage?.(new MessageEvent('message', {data: Uint8Array.of(47)}));
  loadWaveform(source, start, publish);
  loadWaveform(new File(['two'], source.name), start, publish);
  jobs[2].onmessage?.(new MessageEvent('message', {data: null}));
  assert.deepEqual(results, [47, 47]);
  assert.equal(starts, 3);
  assert.equal(stops, starts);
});

test('skips empty and oversized inputs before dispatch; unsupported workers do not affect the editor', () => {
  let started = 0;
  const unavailable = () => { started++; throw new Error('Unsupported'); };
  loadWaveform(new File([], 'empty'), unavailable, assert.fail);
  loadWaveform({size: MAX_WAVEFORM_BYTES + 1} as File, unavailable, assert.fail);
  assert.equal(started, 0);
  loadWaveform(new File(['audio'], 'track'), unavailable, assert.fail);
  assert.equal(started, 1);
});
