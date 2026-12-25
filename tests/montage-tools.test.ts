import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import test from 'node:test';
import type { EditSettings, MusicSource, Segment, VideoSource } from '../src/contracts.ts';
import { PRESETS, applyPreset, inspectMontage, strongOpening } from '../src/montage-tools.ts';
import { planMontage, validateSegments } from '../src/planner.ts';
import {fullVideoSegments} from '../src/full-video';

function settings(patch: Partial<EditSettings> = {}): EditSettings {
  return { duration: 25, format: 'vertical', fit: 'blur', cropX: 0.31, resolution: 720,
    fps: 30, musicStart: 7.25, musicVolume: 0.61, gameVolume: 0.37, bpm: 127, ...patch };
}
function file(name = 'local.mp4'): globalThis.File {
  return new File(['local bytes'], name) as unknown as globalThis.File;
}
function source(patch: Partial<VideoSource> = {}): VideoSource {
  return { id: 'video', file: file(), url: 'blob:local', name: 'local.mp4', duration: 100,
    width: 1920, height: 1080, candidates: [], analyzed: true, audioAvailable: null, ...patch };
}
function segment(patch: Partial<Segment> = {}): Segment {
  return { id: 'cut', sourceId: 'video', start: 0, duration: 25, score: 0.6, reason: 'audio', ...patch };
}
function music(patch: Partial<MusicSource> = {}): MusicSource {
  return { file: file('music.wav'), url: 'blob:music', name: 'music.wav', duration: 100, analysis: null, ...patch };
}
function checks(sourcePatch: Partial<VideoSource> = {}, segmentPatch: Partial<Segment> = {}, musicValue: MusicSource | null = music(), settingsPatch: Partial<EditSettings> = {}) {
  return inspectMontage([source(sourcePatch)], [segment(segmentPatch)], musicValue, settings(settingsPatch));
}

test('presets specify only output choices and preserve audio, BPM, crop position and 20–30 second lengths', () => {
  assert.deepEqual(PRESETS.map(preset => preset.id), ['shorts', 'youtube', 'quick']);
  const expected = [
    { format: 'vertical', resolution: 1080, fps: 60, fit: 'blur' },
    { format: 'landscape', resolution: 1080, fps: 60, fit: 'contain' },
    { format: 'vertical', resolution: 720, fps: 30, fit: 'blur' },
  ];
  PRESETS.forEach((preset, index) => {
    assert.ok(preset.name && preset.description);
    assert.deepEqual(preset.patch, expected[index]);
    for (const [duration, logoOpacity] of [[20, 0], [25.13, .7], [30, .45]]) {
      const original = Object.freeze(settings({ duration, logoOpacity, musicRanges: [{start: 8, duration: 20}] }));
      const result = applyPreset(original, preset.id);
      assert.notEqual(result, original);
      assert.deepEqual(result, { ...original, ...expected[index] });
      for (const key of ['duration', 'musicStart', 'musicVolume', 'gameVolume', 'bpm', 'cropX'] as const) {
        assert.equal(result[key], original[key]);
      }
    }
  });
});

test('opening prefers the highest manual mark, not the highest measured score; other clips stay stable', () => {
  const input = [
    segment({ id: 'loud', score: 1 }),
    segment({ id: 'manual-low', reason: 'manual', score: 0.1 }),
    segment({ id: 'fallback', reason: 'fallback', score: 50 }),
    segment({ id: 'manual-best', reason: 'manual', score: 0.8 }),
    segment({ id: 'manual-tie', reason: 'manual', score: 0.8 }),
    segment({ id: 'motion', reason: 'motion', score: 0.99 }),
  ];
  const before = structuredClone(input);
  input.forEach(Object.freeze);
  Object.freeze(input);
  const result = strongOpening(input);
  assert.deepEqual(result.map(item => item.id), ['manual-best', 'loud', 'manual-low', 'fallback', 'manual-tie', 'motion']);
  assert.deepEqual(input, before);
  for (const item of result) assert.equal(item, input.find(original => original.id === item.id));
  assert.deepEqual(strongOpening(input), result);
});

test('opening without manual marks uses the highest measured score and keeps ties stable', () => {
  const input = [
    segment({ id: 'fallback', reason: 'fallback', score: 100 }),
    segment({ id: 'audio', score: 0.5 }),
    segment({ id: 'motion-best', reason: 'motion', score: 0.9 }),
    segment({ id: 'audio-tie', score: 0.9 }),
  ];
  assert.deepEqual(strongOpening(input).map(item => item.id), ['motion-best', 'fallback', 'audio', 'audio-tie']);
  const firstBest = [input[2], input[0], input[1]];
  assert.deepEqual(strongOpening(firstBest), firstBest);
  assert.notEqual(strongOpening(firstBest), firstBest);
});

test('fallback-only, empty and malformed-score openings never invent action', () => {
  const input = [segment({ id: 'a', reason: 'fallback', score: 0 }), segment({ id: 'b', reason: 'fallback', score: 10 })];
  assert.deepEqual(strongOpening(input), input);
  assert.notEqual(strongOpening(input), input);
  assert.deepEqual(strongOpening([]), []);
  assert.deepEqual(strongOpening([segment({ score: NaN }), ...input]).map(item => item.id), ['cut', 'a', 'b']);
  assert.equal(strongOpening([segment({ id: 'measured', score: 1 }), segment({ id: 'manual', reason: 'manual', score: NaN })])[0].id, 'manual');
});

test('opening preserves IDs, times, total and validity across deterministic planner variants', () => {
  const sources = [source({ candidates: [
    { time: 18, score: 0.7, reason: 'manual' },
    { time: 48, score: 0.9, reason: 'manual' },
    { time: 74, score: 1, reason: 'motion' },
  ] }), source({ id: 'other', candidates: [{ time: 20, score: 1, reason: 'audio' }] })];
  for (let variant = 0; variant < 12; variant++) {
    const original = planMontage(sources, settings(), { variant });
    const result = strongOpening(original);
    assert.equal(validateSegments(sources, result, 25), null);
    assert.deepEqual([...result].sort((a, b) => a.id.localeCompare(b.id)), [...original].sort((a, b) => a.id.localeCompare(b.id)));
    assert.ok(Math.abs(result.reduce((sum, item) => sum + item.duration, 0) - 25) < 1e-8);
    const manuals = original.filter(item => item.reason === 'manual');
    const bestManual = manuals.reduce((best, item) => item.score > best.score ? item : best);
    assert.equal(result[0], bestManual);
    assert.deepEqual(result.slice(1), original.filter(item => item !== bestManual));
  }
});

test('full-video preflight accepts short/105s whole sources without fake cut or target warnings',()=>{
  for(const duration of [.5,105.19]){
    const inputs=[source({duration,analyzed:false})];const options=settings({keepFullVideo:true});
    const result=inspectMontage(inputs,fullVideoSegments(inputs),null,options);
    assert.equal(result.some(item=>item.kind==='error'),false);
    for(const id of ['fallback-only','target-duration','selected-duration','insufficient-footage'])assert.equal(result.some(item=>item.id===id),false);
    assert.ok(result.some(item=>item.id==='full-video'));
  }
  const inputs=[source({duration:105.19})];
  assert.ok(inspectMontage(inputs,[segment({duration:25})],null,settings({keepFullVideo:true})).some(item=>item.kind==='error'));
});

test('full preflight budgets only retained sound and rejects unlinked or out-of-file ranges', () => {
  const options = { keepFullVideo: true, musicStart: 2 };
  const track = music({ duration: 5000 });
  const inspect = (patch: Partial<EditSettings>, sound: MusicSource | null = track) =>
    checks({ duration: 25 }, {}, sound, { ...options, ...patch });
  assert.ok(inspect({}).some(c => c.id === 'edited-output-budget'));
  const checkPublish = (settingsPatch: Partial<EditSettings>) => inspectMontage([source({duration: 25})], [segment()], track, settings({...options,...settingsPatch}), {endWithVideo: true});
  assert.ok(!checkPublish({}).some(c => c.kind === 'error'));
  assert.ok(checkPublish({musicStart: 5001}).some(c => c.id === 'music-offset' && c.kind === 'error'));
  const kept = { musicRanges: [{ start: 4998, duration: 1 }] };
  assert.ok(inspect(kept).some(c => c.id === 'music-short'));
  assert.ok(!inspect(kept).some(c => c.kind === 'error'));
  assert.ok(inspect(kept, null).some(c => c.kind === 'error'));
  assert.ok(inspect({ musicRanges: [{ start: 4998, duration: 3 }] }).some(c => c.id === 'music-ranges'));
});

test('preflight accepts 20 and 30 second boundaries and exact remaining music', () => {
  for (const duration of [20, 30]) {
    const result = checks({}, { duration }, music({ duration: duration + 7.25 }), { duration });
    assert.equal(result.some(item => item.kind === 'error'), false);
    assert.equal(result.some(item => item.id === 'music-short'), false);
  }
  for (const duration of [19.99, 30.01]) {
    assert.equal(checks({}, { duration }).find(item => item.id === 'selected-duration')?.kind, 'error');
    assert.equal(checks({}, {}, music(), { duration }).find(item => item.id === 'target-duration')?.kind, 'error');
  }
});

test('preflight delegates missing sources, overlapping clips and invalid timing to segment validation', () => {
  const sources = [source()];
  const examples = [
    [segment({ sourceId: 'gone' })],
    [segment(), segment({ id: 'second', start: 10 })],
    [segment({ start: 99 })],
    [segment({ duration: -1 })],
    [segment({ score: NaN })],
  ];
  for (const segments of examples) {
    assert.ok(validateSegments(sources, segments));
    const result = inspectMontage(sources, segments, music(), settings());
    const issue = result.find(item => item.id === 'segments');
    assert.equal(issue?.kind, 'error');
    assert.match(issue!.message, /[А-Яа-яЁё]/);
  }
});

test('preflight detects unavailable local media without reading Blob contents', () => {
  let reads = 0;
  const metadataOnly = { size: 20, arrayBuffer: () => { reads++; throw new Error('must not read'); } } as unknown as globalThis.File;
  assert.equal(checks({ file: metadataOnly }, {}, music({ file: metadataOnly })).some(item => item.kind === 'error'), false);
  assert.equal(reads, 0);
  assert.equal(checks({ file: undefined as unknown as globalThis.File }).find(item => item.id === 'video-files')?.kind, 'error');
  assert.equal(checks({}, {}, music({ file: new File([], 'empty.wav') as unknown as globalThis.File })).find(item => item.id === 'music-file')?.kind, 'error');
  assert.equal(checks({}, {}, null).find(item => item.id === 'missing-music')?.kind, 'info');
  const empty = inspectMontage([], [], null, settings());
  assert.equal(empty.find(item => item.id === 'missing-video')?.kind, 'error');
  assert.equal(empty.find(item => item.id === 'segments')?.kind, 'error');
});

test('preflight reports insufficient unique footage, fallback-only selection and short music honestly', () => {
  const planning = inspectMontage([source({ duration: 20 })], [], music(), settings({ duration: 25 }));
  assert.equal(planning.find(item => item.id === 'insufficient-footage')?.kind, 'error');
  const manualSelection = checks({ duration: 20 }, { duration: 20, reason: 'manual' }, music(), { duration: 25 });
  assert.equal(manualSelection.some(item => item.kind === 'error'), false);
  assert.equal(manualSelection.some(item => item.id === 'insufficient-footage'), false);
  assert.equal(inspectMontage([source({ duration: 25 })], [], music(), settings()).some(item => item.id === 'insufficient-footage'), false);
  assert.equal(checks({}, { reason: 'fallback' }).find(item => item.id === 'fallback-only')?.kind, 'warning');
  assert.equal(checks().some(item => item.id === 'fallback-only'), false);
  assert.equal(checks({}, {}, music({ duration: 32 })).find(item => item.id === 'music-short')?.kind, 'warning');
  assert.equal(checks({}, {}, music({ duration: 7.25 })).find(item => item.id === 'music-offset')?.kind, 'error');
  assert.equal(checks({}, {}, music(), { musicStart: -1 }).find(item => item.id === 'music-offset')?.kind, 'error');
});

test('upscale warnings use visible sharp-image scaling, not the blurred background or unused sources', () => {
  assert.equal(checks({}, {}, music(), { resolution: 1080 }).some(item => item.id === 'upscale'), false);
  assert.equal(checks({}, {}, music(), { resolution: 1080, fit: 'crop' }).find(item => item.id === 'upscale')?.kind, 'warning');
  assert.equal(checks({ width: 640, height: 360 }).find(item => item.id === 'upscale')?.kind, 'warning');
  assert.equal(checks({ width: 1280, height: 720 }, {}, music(), { format: 'landscape', resolution: 1080 }).find(item => item.id === 'upscale')?.kind, 'warning');
  const result = inspectMontage([source(), source({ id: 'unused', width: 100, height: 50 })], [segment()], music(), settings());
  assert.equal(result.some(item => item.id === 'upscale'), false);
  for (const fit of ['blur', 'contain'] as const) assert.equal(checks({}, {}, music(), { fit }).find(item => item.id === 'framing')?.kind, 'info');
  assert.equal(checks({}, {}, music(), { fit: 'crop' }).find(item => item.id === 'framing')?.kind, 'warning');
  assert.match(checks({}, {}, music(), { fps: 60 }).find(item => item.id === 'output-fps')!.message, /не измеряется/);
});

test('portrait preflight flags a small sharp picture without cropping automatically', () => {
  const id = 'small-vertical-picture';
  for (const fit of ['blur', 'contain'] as const) {
    assert.equal(checks({}, {}, null, {fit}).find(c => c.id === id)?.kind, 'warning');
  }
  for (const patch of [{format: 'landscape'}, {fit: 'crop'}] as const) {
    assert.ok(!checks({}, {}, null, patch).some(c => c.id === id));
  }
  for (const metadata of [{width: 1080, height: 1920}, {width: 1080, height: 1080}, {width: 9, height: 8}, {width: 0}]) {
    assert.ok(!checks(metadata, {}, null).some(c => c.id === id));
  }
  assert.ok(!inspectMontage([source({width: 1080, height: 1920}), source({id: 'unused'})], [segment()], null, settings()).some(c => c.id === id));
});

test('nonfinite metadata and boundary values yield actionable checks without exceptions', () => {
  for (const value of [NaN, Infinity, -Infinity]) {
    for (const args of [
      [[source({ duration: value })], [segment()], music(), settings()],
      [[source()], [segment({ start: value })], music(), settings()],
      [[source()], [segment({ duration: value })], music(), settings()],
      [[source()], [segment()], music({ duration: value }), settings()],
      [[source()], [segment()], music(), settings({ duration: value })],
      [[source()], [segment()], music(), settings({ musicStart: value })],
    ] as const) {
      let result: ReturnType<typeof inspectMontage> = [];
      assert.doesNotThrow(() => { result = inspectMontage(...args); });
      assert.ok(result.some(item => item.kind === 'error'));
      assert.equal(new Set(result.map(item => item.id)).size, result.length);
    }
    assert.equal(checks({ width: value }).find(item => item.id === 'source-resolution')?.kind, 'warning');
  }
});

test('preflight preserves all input objects and deterministic result order', () => {
  const sources = [source()];
  const segments = [segment()];
  const track = music();
  const options = settings();
  const originalSegments = structuredClone(segments);
  sources.forEach(Object.freeze);
  segments.forEach(Object.freeze);
  Object.freeze(sources);
  Object.freeze(segments);
  Object.freeze(track);
  Object.freeze(options);
  assert.deepEqual(inspectMontage(sources, segments, track, options), inspectMontage(sources, segments, track, options));
  assert.deepEqual(segments, originalSegments);
});
