import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMusic, analyzeVideo, energyEnvelope, estimateBpm, findAudioCandidates, getVideoMetadata, waveformFromEnvelope } from '../src/analyze.ts';
import type { VideoSource } from '../src/contracts.ts';

test('RMS windows handle partial windows, negative samples and silence', () => {
  assert.deepEqual([...energyEnvelope([1, -1, 0, 0, 0.5], 4, 0.5)], [1, 0, 0.5]);
  assert.deepEqual([...energyEnvelope([], 100)], []);
  assert.throws(() => energyEnvelope([1], 0));
});

test('transient candidates are measured peaks, bounded and temporally diverse', () => {
  const envelope = new Float32Array(400);
  envelope[40] = 1;
  envelope[43] = 0.6;
  envelope[160] = 0.8;
  envelope[300] = 0.5;
  const candidates = findAudioCandidates(envelope, 0.025);
  assert.equal(candidates.length, 3);
  assert.ok(candidates.some(candidate => Math.abs(candidate.time - 1) < 0.01));
  assert.ok(candidates.every(candidate => candidate.reason === 'audio' && candidate.score > 0 && candidate.score <= 1));
  assert.deepEqual(findAudioCandidates(new Float32Array(400), 0.025), []);
});

test('tempo finds regular 120 BPM onsets with nonzero phase', () => {
  const envelope = new Float32Array(1600);
  for (let i = 7; i < envelope.length; i += 20) envelope[i] = 1;
  const result = estimateBpm(envelope, 0.025);
  assert.ok(result.bpm && Math.abs(result.bpm - 120) < 2, JSON.stringify(result));
  assert.ok(result.confidence > 0.5);
  assert.ok(Math.abs(result.beats[0] - 0.175) < 0.03);
  assert.ok(result.beats.at(-1)! < 40);
});

test('tempo rejects silence, short signals and weak unstructured noise', () => {
  assert.equal(estimateBpm(new Float32Array(1000)).bpm, null);
  assert.equal(estimateBpm(new Float32Array(30).fill(1)).bpm, null);
  assert.equal(estimateBpm(new Float32Array(1000).fill(0.1)).bpm, null);
  let seed = 73;
  const noise = Float32Array.from({ length: 2400 }, () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; });
  assert.equal(estimateBpm(noise).bpm, null);
});

test('waveform is compact and normalized without inventing audio', () => {
  const values = waveformFromEnvelope(Float32Array.from({ length: 400 }, (_, i) => i / 400));
  assert.equal(values.length, 144);
  assert.equal(Math.max(...values), 1);
  assert.ok(values.every(value => value >= 0 && value <= 1));
  assert.deepEqual(waveformFromEnvelope([]), []);
  assert.deepEqual(waveformFromEnvelope([0, 0]), [0, 0]);
});

test('aborted metadata and analysis reject before accessing browser globals', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(getVideoMetadata({} as File, controller.signal), { name: 'AbortError' });
  await assert.rejects(analyzeVideo({ duration: 300 } as VideoSource, { signal: controller.signal }), { name: 'AbortError' });
});

test('long videos skip full audio decode and degrade to explicit fallback outside a browser', async () => {
  const source = { duration: 300, file: { size: 5_000_000 } } as VideoSource;
  const result = await analyzeVideo(source);
  assert.equal(result.audioAvailable, null);
  assert.ok(result.candidates.length >= 30);
  assert.ok(result.candidates.every(candidate => candidate.reason === 'fallback' && candidate.score === 0));
});

// DOM/media doubles exercise caps and cleanup without launching a browser.
function fakeMedia(duration: number, { width = 640, answer = 'loadedmetadata', first = '' } = {}) {
  const savedDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const createUrl = URL.createObjectURL;
  const revokeUrl = URL.revokeObjectURL;
  const counts = { seeks: 0, created: 0, revoked: 0, paused: 0 };
  class Media extends EventTarget {
    src = ''; preload = ''; muted = false; playsInline = false;
    duration = duration; videoWidth = width; videoHeight = width && 360;
    readyState = first ? 1 : 4;
    private time = 0;
    /** `first` is what comes on the way to the first picture, after the length and the size. Like Chrome, it only looks at that picture when asked to load by itself. */
    load() { if (this.src) queueMicrotask(() => { this.dispatchEvent(new Event(answer)); if (first) setImmediate(() => this.dispatchEvent(new Event(this.preload === 'auto' ? first : 'loadeddata'))); }); }
    pause() { counts.paused++; }
    removeAttribute() { this.src = ''; }
    set currentTime(value: number) { this.time = value; counts.seeks++; queueMicrotask(() => this.dispatchEvent(new Event('seeked'))); }
    get currentTime() { return this.time; }
  }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: (kind: string) => kind !== 'canvas' ? new Media() : {
      width: 80, height: 45,
      getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(80 * 45 * 4).fill(counts.seeks % 2 ? 255 : 0) }) }),
    },
  } });
  URL.createObjectURL = () => { counts.created++; return 'blob:test'; };
  URL.revokeObjectURL = () => { counts.revoked++; };
  return { counts, restore() {
    if (savedDocument) Object.defineProperty(globalThis, 'document', savedDocument); else Reflect.deleteProperty(globalThis, 'document');
    URL.createObjectURL = createUrl; URL.revokeObjectURL = revokeUrl;
  } };
}

test('motion uses at most 60 seeks and releases owned media URLs', async () => {
  const mock = fakeMedia(300);
  try {
    const result = await analyzeVideo({ duration: 300, file: { size: 1 } } as VideoSource);
    assert.equal(mock.counts.seeks, 60);
    assert.equal(mock.counts.created, mock.counts.revoked);
    assert.equal(mock.counts.paused, 1);
    assert.ok(result.candidates.some(candidate => candidate.reason === 'motion'));
    assert.equal(result.audioAvailable, null);
    const info = await getVideoMetadata({} as File);
    assert.deepEqual(info, { duration: 300, width: 640, height: 360 });
    assert.equal(mock.counts.created, mock.counts.revoked);
  } finally { mock.restore(); }
});

test('a file the browser cannot show is refused in Russian, with what to do about it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const refused: [string, Parameters<typeof fakeMedia>, RegExp][] = [
    ['only sound, or a picture in HEVC', [8, { width: 0 }], /картинки.*MP4 с H\.264/],
    ['a browser recorder and a broken off OBS write no length', [Infinity], /длин.*MP4 с H\.264/],
    ['no video at all, or half of one', [8, { answer: 'error' }], /не смог открыть.*ещё раз.*MP4 с H\.264/],
    ['no answer in time', [8, { answer: 'waiting' }], /не дождался.*ещё раз/],
    ['the head of a file that was never copied to the end', [8, { first: 'error' }], /не смог открыть.*ещё раз/],
  ];
  for (const [what, media, words] of refused) {
    const mock = fakeMedia(...media);
    try {
      const work = assert.rejects(getVideoMetadata({} as File), (error: Error) => {
        assert.match(error.message, words, what);
        // It is shown after the name of the file, after another sentence and alone.
        assert.match(error.message, /^[А-ЯЁ].*\.$/, what);
        assert.doesNotMatch(error.message, /[a-z]{4,}/i, what);
        return true;
      });
      if (media[1]?.answer === 'waiting') t.mock.timers.tick(12_000);
      await work;
      assert.equal(mock.counts.created, mock.counts.revoked);
    } finally { mock.restore(); }
  }
});

test('a recording whose first picture takes its time is still added', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const first of ['loadeddata', 'waiting']) {
    const mock = fakeMedia(8, { first });
    try {
      const work = getVideoMetadata({} as File);
      await new Promise(resolve => setImmediate(() => setImmediate(resolve)));
      if (first === 'waiting') t.mock.timers.tick(2_000);
      assert.deepEqual(await work, { duration: 8, width: 640, height: 360 });
      assert.equal(mock.counts.created, mock.counts.revoked);
    } finally { mock.restore(); }
  }
});

test('aborting motion releases media rather than returning fallback success', async () => {
  const mock = fakeMedia(300);
  const controller = new AbortController();
  try {
    await assert.rejects(analyzeVideo({ duration: 300, file: { size: 1 } } as VideoSource, {
      signal: controller.signal,
      onProgress: state => { if (state.progress > 0.35) controller.abort(); },
    }), { name: 'AbortError' });
    assert.equal(mock.counts.created, mock.counts.revoked);
    assert.equal(mock.counts.seeks, 1);
  } finally { mock.restore(); }
});

test('concurrent music requests serialize low-rate decode and close all contexts', async () => {
  const mock = fakeMedia(10);
  const savedAudio = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  let active = 0, maximum = 0, closed = 0;
  class Context {
    constructor(options: AudioContextOptions) { assert.equal(options.sampleRate, 16000); active++; maximum = Math.max(maximum, active); }
    async decodeAudioData() {
      const samples = new Float32Array(160_000);
      for (let i = 4000; i < samples.length; i += 8000) samples.fill(0.8, i, i + 400);
      return { duration: 10, length: samples.length, numberOfChannels: 1, sampleRate: 16000, getChannelData: () => samples };
    }
    async close() { active--; closed++; }
  }
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: Context });
  try {
    const file = { size: 1000, arrayBuffer: async () => new ArrayBuffer(1000) } as File;
    const results = await Promise.all([analyzeMusic(file), analyzeMusic(file)]);
    assert.equal(maximum, 1);
    assert.equal(closed, 2);
    assert.ok(results.every(result => result.bpm === 120 && result.waveform.length === 144 && result.duration === 10));
    assert.equal(mock.counts.created, mock.counts.revoked);
  } finally {
    if (savedAudio) Object.defineProperty(globalThis, 'AudioContext', savedAudio); else Reflect.deleteProperty(globalThis, 'AudioContext');
    mock.restore();
  }
});
