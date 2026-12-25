import test from 'node:test';
import assert from 'node:assert/strict';
import { cutVideoRange, fullVideoSegments, validateEditedVideo, validateFullVideo } from '../src/full-video.ts';
import type { Segment, VideoSource } from '../src/contracts.ts';

function source(id: string, duration = 105): VideoSource {
  return { id, duration, file: {} as File, url: '', name: id, width: 1920, height: 1080, candidates: [], analyzed: false, audioAvailable: null };
}

test('cut across an existing split and an entire source in output time', () => {
  const sources = [source('a', 10), source('b', 5), source('c', 8)];
  const original = fullVideoSegments(sources);
  const split = cutVideoRange(original, 2, 4);
  const result = cutVideoRange(split, 6, 15);
  assert.deepEqual(result.map(s => [s.sourceId,s.start,s.duration]), [['a',0,2],['a',4,4],['c',2,6]]);
  assert.equal(validateEditedVideo(sources,result), null);
  assert.deepEqual(original, fullVideoSegments(sources));
});

test('edited validation enforces unique IDs, disjoint source bounds and budget', () => {
  const sources = [source('a',200), source('b',200)];
  const clips = fullVideoSegments(sources), [a,b] = clips;
  assert.ok(validateEditedVideo(sources,clips));
  assert.equal(validateEditedVideo(sources,[a,{...b,duration:101}]),null);
  assert.equal(validateEditedVideo(sources,[b]),null);
  const first = {...a,duration:2}, second = {...a,id:'next',start:2,duration:.2};
  assert.equal(validateEditedVideo(sources,[first,second]),null);
  for(const seq of [[],[first,{...second,start:2-1e-12}],[{...second,start:1.9},first],[{...first,start:199}],[first,{...second,id:first.id}],[{...first,duration:.2-1e-12}],[{...first,start:NaN}]]) assert.ok(validateEditedVideo(sources,seq));
});

test('pieces may be arranged in any order as long as no footage repeats', () => {
  const sources = [source('a',100), source('b',50)];
  const piece = (id: string, sourceId: string, start: number, duration: number) => ({ id, sourceId, start, duration, score: 1, reason: 'manual' as const });
  const best = piece('best','a',60,3), early = piece('early','a',5,4), other = piece('other','b',1,2);
  assert.equal(validateEditedVideo(sources,[best,other,early]),null);
  assert.equal(validateEditedVideo(sources,[best,early,piece('next','a',9,2)]),null);
  assert.match(validateEditedVideo(sources,[best,other,piece('again','a',62.9,1)])!,/не должны пересекаться/);
  assert.match(validateEditedVideo(sources,[best,piece('lost','c',0,1)])!,/нет в проекте/);
  const cut = cutVideoRange([best,other,early],1,4);
  assert.deepEqual(cut.map(s=>[s.sourceId,s.start,s.duration]),[['a',60,1],['b',2,1],['a',5,4]]);
});

test('decimal selection at a source seam does not leave a microscopic fragment', () => {
  const sources=[source('a',.4),source('b',.8),source('c',1)];
  const kept=cutVideoRange(fullVideoSegments(sources),1.2,1.5);
  assert.equal(validateEditedVideo(sources,kept),null);
  assert.deepEqual(kept.map(s=>s.sourceId),['a','b','c']);
  assert.ok(Math.abs(kept[2].start-.3)<1e-12);
});

test('cut guards whole timeline, invalid boundaries, too-small remainders and piece count', () => {
  const clips = fullVideoSegments([source('a',1)]);
  for(const [start,end] of [[0,1],[-1,.5],[.5,1.1],[NaN,.5],[.5,Infinity],[.4,.4],[.6,.1],[.19,.5],[.2,.81]]) assert.throws(()=>cutVideoRange(clips,start,end));
  assert.equal(cutVideoRange(clips,0,.8)[0].duration,.2);
  assert.equal(cutVideoRange(clips,.2,1)[0].duration,.2);
  const hundred = Array.from({length:100},(_,i)=>({...clips[0],id:`cut-${i+1}`,start:i,duration:1}));
  assert.equal(validateEditedVideo([source('a',100)],hundred),null);
  assert.throws(()=>cutVideoRange(hundred,.25,.75));
  assert.equal(cutVideoRange(hundred.slice(0,99),.25,.75)[1].id,'cut-100');
});

function rejectsSources(sources: VideoSource[]): void {
  assert.equal(typeof validateFullVideo(sources, []), 'string');
  assert.throws(() => fullVideoSegments(sources), Error);
}

test('a 105-second source is preserved exactly from its start to its end', () => {
  const sources = [source('recording')];
  const segments = fullVideoSegments(sources);
  assert.deepEqual(segments, [{ id: 'full-recording', sourceId: 'recording', start: 0, duration: 105, score: 0, reason: 'fallback' }]);
  assert.equal(segments[0].start + segments[0].duration, 105);
  assert.equal(validateFullVideo(sources, segments), null);
});

test('generation is deterministic, preserves order and does not mutate sources', () => {
  const sources = [source('second', 50.125), source('first', 54.875)];
  const original = structuredClone(sources);
  const first = fullVideoSegments(sources);
  assert.deepEqual(first, fullVideoSegments(sources));
  assert.deepEqual(first.map(segment => segment.id), ['full-second', 'full-first']);
  assert.deepEqual(first.map(segment => segment.duration), [50.125, 54.875]);
  assert.equal(first.reduce((sum, segment) => sum + segment.duration, 0), 105);
  assert.equal(validateFullVideo(sources, first), null);
  assert.deepEqual(sources, original);
});

test('accepts duration bounds and exactly 301 seconds combined', () => {
  for (const sources of [[source('min', 0.2)], [source('max', 301)], [source('a', 150), source('b', 151)]]) {
    assert.equal(validateFullVideo(sources, fullVideoSegments(sources)), null);
  }
});

test('rejects out-of-range and nonfinite source durations without truncation', () => {
  for (const duration of [0, -1, 0.2 - Number.EPSILON, 301 + 1e-10, NaN, Infinity, -Infinity]) {
    rejectsSources([source('a', duration)]);
  }
});

test('combined duration has no epsilon allowance, even when each source fits', () => {
  const sources = [source('a', 150), source('b', 151 + 1e-10)];
  const segments: Segment[] = sources.map(item => ({ id: item.id, sourceId: item.id, start: 0, duration: item.duration, score: 0, reason: 'fallback' }));
  assert.match(validateFullVideo(sources, segments)!, /301/);
  assert.equal(fullVideoSegments(sources).length, 2, 'over-budget drafts retain all footage');
  assert.equal(validateFullVideo(sources, fullVideoSegments(sources), 3010), null);
});

test('readonly saved source metadata can reconstruct every over-budget draft source', () => {
  const sources: readonly Pick<VideoSource, 'id' | 'duration'>[] = Array.from({ length: 10 }, (_, i) => ({ id: String(i), duration: 301 }));
  const segments = fullVideoSegments(sources);
  assert.equal(segments.length, 10);
  assert.match(validateFullVideo(sources, segments)!, /301/);
  assert.equal(validateFullVideo(sources, segments, 3010), null);
  for (const max of [0, -1, NaN, Infinity, 3010.1]) assert.ok(validateFullVideo(sources, segments, max));
});

test('requires between one and ten sources, including exactly ten', () => {
  assert.deepEqual(fullVideoSegments([]), []);
  assert.equal(typeof validateFullVideo([], []), 'string');
  const ten = Array.from({ length: 10 }, (_, index) => source(String(index), 0.2));
  assert.equal(fullVideoSegments(ten).length, 10);
  assert.equal(validateFullVideo(ten, fullVideoSegments(ten)), null);
  rejectsSources([...ten, source('eleventh', 0.2)]);
});

test('requires nonempty unique source IDs', () => {
  for (const sources of [[source('')], [source('  ')], [source('a'), source('a')]]) rejectsSources(sources);
});

test('rejects missing, extra, reordered, repeated and unknown sources', () => {
  const sources = [source('a', 20), source('b', 30)];
  const segments = fullVideoSegments(sources);
  const invalid = [
    [],
    segments.slice(0, 1),
    [...segments, { ...segments[0], id: 'extra' }],
    [segments[1], segments[0]],
    [segments[0], { ...segments[0], id: 'repeat' }],
    [segments[0], { ...segments[1], sourceId: 'unknown' }],
  ];
  for (const cuts of invalid) assert.equal(typeof validateFullVideo(sources, cuts), 'string');
});

test('rejects any trimming, extension or offset, including tiny differences', () => {
  const sources = [source('a')];
  const [segment] = fullVideoSegments(sources);
  const changes: Partial<Segment>[] = [
    { start: 1 }, { start: Number.MIN_VALUE }, { start: -Number.MIN_VALUE },
    { start: NaN }, { start: Infinity },
    { duration: 104 }, { duration: 106 },
    { duration: 105 - 1e-12 }, { duration: 105 + 1e-12 },
    { duration: NaN }, { duration: Infinity },
    { start: 1, duration: 104 },
  ];
  for (const change of changes) {
    assert.equal(typeof validateFullVideo(sources, [{ ...segment, ...change }]), 'string');
  }
});

test('accepts arbitrary cut IDs but requires nonempty unique ones', () => {
  const sources = [source('a', 20), source('b', 30)];
  const segments = fullVideoSegments(sources).map((segment, index) => ({ ...segment, id: `custom-${index}` }));
  assert.equal(validateFullVideo(sources, segments), null);
  for (const id of ['', '  ', segments[0].id]) {
    assert.equal(typeof validateFullVideo(sources, [segments[0], { ...segments[1], id }]), 'string');
  }
});

test('full-video validation leaves score and reason metadata to the generic renderer', () => {
  const sources = [source('a')];
  const segments = fullVideoSegments(sources).map(segment => ({ ...segment, score: 0.75, reason: 'manual' as const }));
  assert.equal(validateFullVideo(sources, segments), null);
});
