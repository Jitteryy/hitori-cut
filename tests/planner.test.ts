import test from 'node:test';
import assert from 'node:assert/strict';
import { planMontage, validateSegments } from '../src/planner.ts';
import type { Candidate, EditSettings, Segment, VideoSource } from '../src/contracts.ts';

const settings: EditSettings = { duration: 25, format: 'vertical', fit: 'blur', cropX: 0.5, resolution: 720, fps: 30, musicStart: 0, musicVolume: 0.7, gameVolume: 0.7, bpm: null };
function source(id: string, duration = 120, candidates?: Candidate[]): VideoSource {
  return { id, duration, file: {} as File, url: '', name: id, width: 1920, height: 1080, analyzed: true, audioAvailable: null, candidates: candidates ?? Array.from({ length: Math.floor(duration / 8) }, (_, i) => ({ time: i * 8 + 4, score: 0.6 + i % 3 / 10, reason: i % 2 ? 'audio' : 'motion' })) };
}
const sum = (segments: Segment[]) => segments.reduce((total, segment) => total + segment.duration, 0);

test('plans 4–8 diverse, non-overlapping action clips and exact requested tail', () => {
  const sources = [source('a'), source('b'), source('c')];
  const segments = planMontage(sources, settings);
  assert.equal(validateSegments(sources, segments, 25), null);
  assert.ok(Math.abs(sum(segments) - 25) < 1e-8);
  assert.ok(segments.length >= 4 && segments.length <= 8);
  assert.ok(segments.every(segment => segment.duration >= 3 && segment.duration <= 5));
  assert.equal(new Set(segments.map(segment => segment.sourceId)).size, 3);
  assert.ok(segments.every(segment => segment.reason !== 'fallback'));
});

test('rerolls are deterministic by variant and actually change selected footage', () => {
  const sources = [source('a'), source('b')];
  const first = planMontage(sources, settings, { variant: 3 });
  assert.deepEqual(first, planMontage(sources, settings, { variant: 3 }));
  assert.notDeepEqual(first.map(({ sourceId, start }) => [sourceId, start]), planMontage(sources, settings, { variant: 4 }).map(({ sourceId, start }) => [sourceId, start]));
});

test('manual action endpoint includes two seconds before and one after', () => {
  const sources = [source('a', 80, [{ time: 23, score: 1, reason: 'manual' }])];
  const segments = planMontage(sources, settings);
  const manual = segments.find(segment => segment.reason === 'manual')!;
  assert.ok(manual);
  assert.ok(manual.start <= 21 + 1e-8);
  assert.ok(manual.start + manual.duration >= 24 - 1e-8);
  assert.equal(segments.filter(segment => segment.reason === 'manual').length, 1);
});

test('manual endpoints near source boundaries stay within actual media', () => {
  const sources = [source('a', 50, [{ time: 0.1, score: 1, reason: 'manual' }, { time: 49.9, score: 1, reason: 'manual' }])];
  const segments = planMontage(sources, { ...settings, duration: 20 });
  assert.equal(validateSegments(sources, segments, 20), null);
  assert.equal(segments.filter(segment => segment.reason === 'manual').length, 2);
});

test('BPM snaps ordinary clip durations but preserves an exact unsnapped tail', () => {
  const sources = [source('a'), source('b')];
  const segments = planMontage(sources, { ...settings, duration: 25.13, bpm: 120 });
  assert.ok(Math.abs(sum(segments) - 25.13) < 1e-8);
  assert.ok(segments.slice(0, -1).every(segment => Math.abs(segment.duration / 0.5 - Math.round(segment.duration / 0.5)) < 1e-8));
});

test('short files may require extra clips, but never silently duplicate footage', () => {
  const sources = Array.from({ length: 10 }, (_, i) => source(String(i), 2, []));
  const segments = planMontage(sources, { ...settings, duration: 20 });
  assert.equal(validateSegments(sources, segments, 20), null);
  assert.ok(Math.abs(sum(segments) - 20) < 1e-8);
  assert.equal(segments.length, 10);
  assert.ok(segments.every(segment => segment.reason === 'fallback'));
});

test('exact source content remains usable without overlap across rerolls', () => {
  for (let variant = 0; variant < 15; variant++) {
    const sources = [source('a', 12), source('b', 8)];
    const segments = planMontage(sources, { ...settings, duration: 20 }, { variant });
    assert.equal(validateSegments(sources, segments, 20), null);
    assert.ok(Math.abs(sum(segments) - 20) < 1e-8);
    assert.equal(segments.length, 5);
    assert.ok(segments.every(segment => segment.duration === 4));
  }
});

test('a millisecond orphan from a manual endpoint is merged into real neighbouring footage', () => {
  const sources = [source('a', 20, [{time:6.001,score:1,reason:'manual'}])];
  const segments = planMontage(sources, {...settings,duration:20});
  assert.ok(segments.every(segment => segment.duration >= 1/settings.fps));
  assert.ok(Math.abs(sum(segments)-20)<1e-8);
  assert.equal(validateSegments(sources,segments,20),null);
});

test('not enough source material, invalid times and duplicate IDs fail explicitly', () => {
  assert.throws(() => planMontage([source('a', 6)], settings), /Not enough unique footage/);
  assert.throws(() => planMontage([], settings), /at least one video/);
  assert.throws(() => planMontage([source('a')], { ...settings, duration: NaN }), /duration/);
  assert.throws(() => planMontage([source('a'), source('a')], settings), /unique/);
});

test('validator rejects missing sources, overlap, invalid numbers and excess total', () => {
  const sources = [source('a', 20)];
  const segment: Segment = { id: 's1', sourceId: 'a', start: 1, duration: 4, score: 0.8, reason: 'audio' };
  assert.equal(validateSegments(sources, [segment], 5), null);
  assert.match(validateSegments(sources, [segment, { ...segment, id: 's2', start: 3 }])!, /overlapping/);
  assert.match(validateSegments(sources, [{ ...segment, sourceId: 'gone' }])!, /missing/);
  assert.match(validateSegments(sources, [{ ...segment, start: NaN }])!, /finite/);
  assert.match(validateSegments(sources, [{ ...segment, start: 18 }])!, /past/);
  assert.match(validateSegments(sources, [segment], 3)!, /exceeds/);
  assert.match(validateSegments(sources, [])!, /no clips/);
});

test('varied capacities preserve invariants over many deterministic plans', () => {
  for (let variant = 0; variant < 60; variant++) {
    const sources = [source('a', 3.2 + variant % 7), source('b', 8.1 + variant % 5), source('c', 15.3)];
    const duration = Math.min(27.13, sources.reduce((total, item) => total + item.duration, 0));
    const segments = planMontage(sources, { ...settings, duration, bpm: variant % 2 ? 127 : null }, { variant });
    assert.equal(validateSegments(sources, segments, duration), null);
    assert.ok(Math.abs(sum(segments) - duration) < 1e-7);
  }
});
