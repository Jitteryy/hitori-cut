import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEditHistory, noRoom, reorderSources, returnedTrack, withoutSource, type EditSnapshot } from '../src/edit-history';
import {fullVideoSegments,MAX_VIDEO_PIECES,validateEditedVideo,validateFullVideo} from '../src/full-video';
import { DEFAULT_SETTINGS, followGameVolume } from '../src/project';

const snapshot = (start = 0): EditSnapshot => ({
  segments: [{ id: 'clip', sourceId: 'source', start, duration: 5, score: 1, reason: 'manual' }],
  settings: { ...DEFAULT_SETTINGS },
});

test('moving a recording keeps retained fragments, handle positions and history consistent',()=>{
  const sources=['a','b','c'].map(id=>({id,duration:12}));
  const segments=['a','a','b'].map((sourceId,i)=>({...snapshot().segments[0],sourceId,id:`s${i}`,start:i===1?7:0}));
  const moved=reorderSources(sources,segments,0,1)!;
  assert.equal(moved.position,5);
  assert.deepEqual(moved.sources.map(s=>s.id),['b','a','c']);
  assert.deepEqual(moved.segments.map(c=>c.id),['s2','s0','s1']);
  assert.equal(validateEditedVideo(moved.sources,moved.segments),null);
  assert.equal(reorderSources(sources,segments,0,-1),null);
  assert.equal(reorderSources(sources,segments,2,1),null);
  assert.equal(reorderSources(sources.slice(1),segments,0,1),null);
  const order=sources.map(s=>s.id);
  const history=createEditHistory({...snapshot(),segments,sourceOrder:order});
  const next=moved.sources.map(s=>s.id);
  history.push({...snapshot(),segments:moved.segments,sourceOrder:next});next.reverse();
  assert.deepEqual(history.undo()?.sourceOrder,['a','b','c']);
  assert.deepEqual(history.redo()?.sourceOrder,['b','a','c']);
});

test('initial state and undo/redo boundaries are safe', () => {
  const history = createEditHistory(snapshot());
  assert.deepEqual(history.current(), snapshot());
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
  assert.equal(history.undo(), null);
  assert.equal(history.redo(), null);
  assert.equal(history.push(snapshot(1)), true);
  assert.equal(history.push(snapshot(2)), true);
  assert.equal(history.canUndo(), true);
  assert.deepEqual(history.undo(), snapshot(1));
  assert.equal(history.canRedo(), true);
  assert.deepEqual(history.undo(), snapshot());
  assert.equal(history.undo(), null);
  assert.deepEqual(history.redo(), snapshot(1));
  assert.deepEqual(history.redo(), snapshot(2));
  assert.equal(history.redo(), null);
  assert.equal(history.canRedo(), false);
});

test('identical pushes are no-ops regardless of object key order and preserve redo', () => {
  const history = createEditHistory(snapshot());
  history.push(snapshot(1));
  history.undo();
  const same = snapshot();
  same.settings = Object.fromEntries(Object.entries(same.settings).reverse()) as EditSnapshot['settings'];
  assert.equal(history.push(same), false);
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), true);
  assert.deepEqual(history.redo(), snapshot(1));
});

test('a new edit after undo drops only the redo branch', () => {
  const history = createEditHistory(snapshot());
  history.push(snapshot(1));
  history.push(snapshot(2));
  history.undo();
  assert.equal(history.push(snapshot(3)), true);
  assert.equal(history.canRedo(), false);
  assert.equal(history.redo(), null);
  assert.deepEqual(history.undo(), snapshot(1));
  assert.deepEqual(history.undo(), snapshot());
});

test('all input and output boundaries deep-copy decisions', () => {
  const initial = snapshot();
  const history = createEditHistory(initial);
  initial.segments[0].start = 99;
  initial.settings.cropX = 0;
  assert.deepEqual(history.current(), snapshot());
  const next = snapshot(1);
  history.push(next);
  next.segments[0].start = 99;
  next.settings.musicVolume = 0;
  const current = history.current();
  current.segments[0].duration = 99;
  current.settings.musicStart = 99;
  assert.deepEqual(history.current(), snapshot(1));
  const undone = history.undo()!;
  undone.segments.splice(0);
  undone.settings.fps = 30;
  assert.deepEqual(history.current(), snapshot());
  const redone = history.redo()!;
  redone.segments[0].score = 99;
  redone.settings.gameVolume = 0;
  assert.deepEqual(history.current(), snapshot(1));
});

test('default history holds at most 40 snapshots', () => {
  const history = createEditHistory(snapshot());
  for (let start = 1; start <= 80; start++) history.push(snapshot(start));
  let undos = 0;
  while (history.canUndo()) { history.undo(); undos++; }
  assert.equal(undos, 39);
  assert.equal(history.current().segments[0].start, 41);
  let redos = 0;
  while (history.canRedo()) { history.redo(); redos++; }
  assert.equal(redos, 39);
  assert.equal(history.current().segments[0].start, 80);
});

test('custom limits, including one snapshot, are respected', () => {
  const history = createEditHistory(snapshot(), 2);
  history.push(snapshot(1));
  history.push(snapshot(2));
  assert.deepEqual(history.undo(), snapshot(1));
  assert.equal(history.undo(), null);
  const single = createEditHistory(snapshot(), 1);
  assert.equal(single.push(snapshot(1)), true);
  assert.deepEqual(single.current(), snapshot(1));
  assert.equal(single.canUndo(), false);
  assert.equal(single.undo(), null);
  assert.equal(single.redo(), null);
  for (const limit of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => createEditHistory(snapshot(), limit), /положительным целым/);
  }
});

test('reset clones a new baseline and clears both branches', () => {
  const history = createEditHistory(snapshot());
  history.push(snapshot(1));
  history.push(snapshot(2));
  history.undo();
  const baseline = snapshot(3);
  history.reset(baseline);
  baseline.segments[0].start = 99;
  baseline.settings.musicVolume = 0;
  assert.deepEqual(history.current(), snapshot(3));
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
});

test('history stores only segment/settings fields, never accidental media properties', () => {
  const input = Object.assign(snapshot(), { file: { bytes: 'private' }, url: 'blob:private' });
  Object.assign(input.segments[0], { file: { bytes: 'private' }, url: 'blob:private' });
  Object.assign(input.settings, { source: { file: 'private' } });
  const history = createEditHistory(input);
  assert.deepEqual(history.current(), snapshot());
  assert.equal(history.push(input), false);
});

test('whole-video mode survives undo/redo instead of silently reverting to cuts',()=>{
  const initial=snapshot();initial.settings.keepFullVideo=true;
  const history=createEditHistory(initial);const changed=snapshot();changed.settings.keepFullVideo=true;changed.settings.gameVolume=.1;
  history.push(changed);assert.equal(history.undo()!.settings.keepFullVideo,true);assert.equal(history.redo()!.settings.keepFullVideo,true);
  assert.equal(history.current().settings.keepFullVideo,true);
});

test('redo restores the edited-video mode together with its kept ranges', () => {
  const original=snapshot(); original.settings.keepFullVideo=true;
  const history=createEditHistory(original); const edited=snapshot(1);
  edited.settings.keepFullVideo=true; edited.settings.videoCuts=true;
  history.push(edited); assert.deepEqual(history.undo(),original); assert.deepEqual(history.redo(),edited);
});

test('music-only cuts survive undo/redo and cannot be mutated through callers', () => {
  const history = createEditHistory(snapshot());
  const changed = snapshot();
  changed.settings.musicRanges = [{start:2,duration:1},{start:8,duration:2}];
  assert.ok(history.push(changed));
  changed.settings.musicRanges[0].duration = 10;
  assert.equal(history.undo()!.settings.musicRanges, undefined);
  const redone = history.redo()!;
  assert.deepEqual(redone.settings.musicRanges, [{start:2,duration:1},{start:8,duration:2}]);
  redone.settings.musicRanges!.pop();
  assert.equal(history.current().settings.musicRanges!.length, 2);
  assert.throws(() => history.push(changed));
});

test('subtitle replacement rules are isolated across undo and redo', () => {
  const history = createEditHistory(snapshot());
  const edited = snapshot();
  const replacements = [{from:'патов',to:'паков'}];
  edited.settings.voiceSubtitles = {soundId:'sound-'+'0'.repeat(64),words:[{start:0,end:1,text:'паков'}],replacements};
  assert.equal(history.push(edited), true);
  replacements[0].to = 'неверно';
  replacements.pop();
  assert.equal(history.undo()!.settings.voiceSubtitles, undefined);
  const redone = history.redo()!.settings.voiceSubtitles!.replacements;
  assert.deepEqual(redone, [{from:'патов',to:'паков'}]);
  Object.assign(redone![0], {to:'другое'});
  assert.deepEqual(history.current().settings.voiceSubtitles!.replacements, [{from:'патов',to:'паков'}]);
});

test('settings and segment order are undoable changes', () => {
  const history = createEditHistory(snapshot());
  const settingsEdit = snapshot();
  settingsEdit.settings.fit = 'crop';
  assert.equal(history.push(settingsEdit), true);
  const reordered = snapshot();
  reordered.segments.push({ ...reordered.segments[0], id: 'second', start: 5 });
  history.push(reordered);
  const reversed = { ...reordered, segments: [...reordered.segments].reverse() };
  assert.equal(history.push(reversed), true);
  assert.deepEqual(history.undo(), reordered);
  assert.deepEqual(history.undo(), settingsEdit);
});

const footage = [{ id: 'a', duration: 20 }, { id: 'b', duration: 12 }, { id: 'c', duration: 8 }];
const piece = (sourceId: string, start: number, duration: number, id = `${sourceId}-${start}`): EditSnapshot['segments'][number] => ({ id, sourceId, start, duration, score: 0, reason: 'fallback' });
const montage = (segments: EditSnapshot['segments'], order: string[], patch: Partial<EditSnapshot['settings']> = {}): EditSnapshot =>
  ({ segments, sourceOrder: order, settings: { ...DEFAULT_SETTINGS, videoCuts: true, ...patch } });
const seen = (snapshot: EditSnapshot | null) => snapshot && snapshot.segments.map(clip => `${clip.sourceId}:${clip.start}+${clip.duration}`).join(' ');
const on = (count: number, sound: string | null = null) => ({ recordings: footage.slice(0, count), sound });

test('cuts made before another recording came can still be taken back, with the new recording in place', () => {
  const history = createEditHistory(montage([], []));
  const whole = { ...montage([], ['a']), settings: { ...DEFAULT_SETTINGS } };
  history.move(whole, on(1));
  assert.equal(history.canUndo(), false, 'the first recording begins the montage');
  history.push(montage([piece('a', 0, 5), piece('a', 9, 11)], ['a']));
  history.push(montage([piece('a', 0, 5), piece('a', 9, 4)], ['a']));
  history.move(montage([piece('a', 0, 5), piece('a', 9, 4), piece('b', 0, 12, 'full-b')], ['a', 'b']), on(2));
  assert.equal(history.canUndo(), true);assert.equal(history.canRedo(), false);
  const back = history.undo()!;
  assert.equal(seen(back), 'a:0+5 a:9+11 b:0+12');assert.deepEqual(back.sourceOrder, ['a', 'b']);
  assert.equal(validateEditedVideo(footage.slice(0, 2), back.segments), null);
  const first = history.undo()!;
  assert.equal(first.settings.videoCuts, undefined, 'the uncut montage shows every recording whole');assert.deepEqual(first.sourceOrder, ['a', 'b']);
  assert.equal(history.undo(), null);
  assert.equal(seen(history.redo()), 'a:0+5 a:9+11 b:0+12');assert.equal(seen(history.redo()), 'a:0+5 a:9+4 b:0+12');assert.equal(history.redo(), null);
});

test('a removed recording leaves the cuts in the others to take back, and brings its own back when it returns', () => {
  const both = ['a', 'b'], steps = [[piece('a', 0, 20), piece('b', 0, 12)], [piece('a', 0, 9), piece('b', 0, 12)], [piece('a', 0, 9), piece('b', 0, 6)], [piece('a', 0, 9), piece('b', 2, 4)]];
  const history = createEditHistory(montage(steps[0], both));
  history.reset(montage(steps[0], both), on(2));
  for (const step of steps.slice(1)) history.push(montage(step, both));
  history.move(montage([piece('a', 0, 9)], ['a']), on(1));
  assert.equal(seen(history.undo()), 'a:0+20', 'steps that only cut the removed recording are no dead presses');
  assert.equal(history.canUndo(), false);
  assert.equal(seen(history.redo()), 'a:0+9');assert.equal(history.canRedo(), false);
  history.push(montage([piece('a', 1, 8)], ['a']));
  history.returning('b', [piece('b', 2, 4)]);
  history.move(montage([piece('a', 1, 8), piece('b', 2, 4)], both), on(2));
  assert.equal(seen(history.undo()), 'a:0+9 b:2+4', 'nobody put the whole recording back');
  // Its own cuts are here again, each a step.
  for (const step of steps.slice(0, -1).reverse()) assert.equal(seen(history.undo()), seen(montage(step, both)));
  assert.equal(history.undo(), null);
});

test('removing the only recording with pieces does not leave an empty track, which cannot be saved', () => {
  const both = footage.slice(0, 2), cut = [piece('b', 0, 5), piece('b', 7, 2)], left = withoutSource(both, cut, 'b', true);
  assert.deepEqual([left.segments, left.videoCuts], [[], false]);
  assert.notEqual(validateEditedVideo([footage[0]], left.segments), null, 'as cuts nobody could edit it');
  assert.equal(validateFullVideo([footage[0]], fullVideoSegments([footage[0]])), null, 'whole it can be edited and saved');
  const rest = withoutSource(both, [piece('a', 0, 9), ...cut], 'b', true), whole = withoutSource(both, [], 'b', false);
  assert.deepEqual([rest.segments, rest.videoCuts, whole.segments, whole.videoCuts], [[piece('a', 0, 9)], true, [], false]);
});

test('a recording added while the only cut one was away stays in the montage when that one is back', () => {
  const [a, b, c] = footage, kept = [piece('b', 0, 5), piece('b', 7, 2)];
  /** b is taken out of the desk and comes back to another one, where everything showed whole. */
  const back = (desk: typeof footage, next: typeof footage, pieces = kept) =>
    returnedTrack(next, { source: b, kept, ...withoutSource(desk, pieces, 'b', true) }, source => fullVideoSegments([source]));
  const track = back([b], [b, a]);
  assert.equal(seen(montage(track, ['b', 'a'])), 'b:0+5 b:7+2 a:0+20', 'the new one is on the track, not only in the list');
  assert.equal(validateEditedVideo([b, a], track), null);
  assert.equal(seen(montage(back([a, b], [a, b]), ['a', 'b'])), 'b:0+5 b:7+2', 'one that stood there without a piece stays so');
  assert.equal(seen(montage(back([a, b], [a, b, c]), ['a', 'b', 'c'])), 'b:0+5 b:7+2 c:0+8');
  // Cuts were left behind and somebody showed the videos whole again.
  assert.equal(seen(montage(back([a, b], [a, b], [piece('a', 0, 9), ...kept]), ['a', 'b'])), 'a:0+20 b:0+5 b:7+2');
});

test('a recording that no longer fits on the track is refused: with it nothing could be edited or saved', () => {
  const long = [{ id: 'a', duration: 200 }, { id: 'b', duration: 12 }], full = Array.from({ length: MAX_VIDEO_PIECES }, (_, i) => piece('a', i * 2, 1));
  assert.equal(validateEditedVideo(long, full), null);assert.notEqual(validateEditedVideo(long, [...full, piece('b', 0, 12)]), null, 'one more is a dead end');
  assert.match(noRoom(full.length, 1)!, /до 100 фрагментов/);assert.equal(noRoom(full.length - 1, 1), null);
  const page = readFileSync('src/main.tsx', 'utf8'), part = (name: string) => { const from = page.indexOf(`function ${name}(`); return page.slice(from, page.indexOf('\n  }', from)); };
  for (const [way, before] of [['addFiles', 'getVideoMetadata('], ['restoreRemovedSource', 'sourceUrls.create('], ['useArchiveVideo', 'addFiles(']]) {
    const asked = part(way).indexOf('noRoom(');
    assert.ok(asked > 0 && asked < part(way).indexOf(before), way);
  }
});

test('a montage left without a piece by a removed recording shows the others whole, not an empty track', () => {
  const both = ['a', 'b'], history = createEditHistory(montage([], []));
  history.reset(montage([piece('a', 0, 20), piece('b', 0, 12)], both), on(2));
  history.push(montage([piece('a', 0, 9), piece('b', 0, 12)], both));
  history.push(montage([piece('b', 0, 12)], both));
  history.push(montage([piece('b', 0, 5)], both));
  history.move({ ...montage([], ['a']), settings: { ...DEFAULT_SETTINGS, videoCuts: false } }, on(1));
  const back = history.undo()!;
  assert.equal(seen(back), 'a:0+9');assert.equal(seen(history.undo()), 'a:0+20');assert.equal(history.undo(), null);history.redo();
  assert.equal(history.redo()!.settings.videoCuts, false);
});

test('another main sound keeps the cuts of the picture to take back and never gets the cuts of the sound before it', () => {
  const words = { soundId: 'sound-' + '1'.repeat(64), words: [{ start: 0, end: 1, text: 'раз' }] }, one = 'sound-' + '1'.repeat(64), two = 'sound-' + '2'.repeat(64);
  const picture = [[piece('a', 0, 20)], [piece('a', 0, 10)]], cut = [{ start: 3, duration: 4 }], layer = { soundId: two, name: 'Бит', start: 1, volume: .3 };
  const history = createEditHistory(montage([], []));
  history.reset(montage(picture[0], ['a'], { voiceSubtitles: words }), on(1, one));
  history.push(montage(picture[0], ['a'], { voiceSubtitles: words, musicRanges: cut }));
  history.push(montage(picture[0], ['a'], { voiceSubtitles: words, musicRanges: cut, soundLayers: [layer] }));
  history.push(montage(picture[1], ['a'], { voiceSubtitles: words, musicRanges: cut, soundLayers: [layer] }));
  // The layer becomes the main sound.
  history.move(montage(picture[1], ['a'], { musicStart: 2, soundLayers: [] }), on(1, two));
  const back = history.undo()!;
  assert.equal(seen(back), 'a:0+20');assert.deepEqual([back.settings.musicStart, back.settings.musicRanges, back.settings.voiceSubtitles, back.settings.soundLayers], [2, undefined, undefined, []]);
  const first = history.undo();
  assert.equal(first?.settings.soundLayers, undefined, 'the step before the layer');assert.equal(first?.settings.musicRanges, undefined);
  assert.equal(history.undo(), null, 'a cut of the other sound is no dead press');
  history.redo();history.redo();
  history.move(montage(picture[1], ['a'], { voiceSubtitles: words, musicRanges: cut, soundLayers: [] }), on(1, one));
  const steps = [];for (let step = history.undo(); step; step = history.undo()) steps.push([seen(step), step.settings.musicRanges?.length ?? 0, step.settings.soundLayers?.length ?? 0]);
  assert.deepEqual(steps, [['a:0+10', 1, 1], ['a:0+20', 1, 1], ['a:0+20', 1, 0], ['a:0+20', 0, 0]], 'the sound that is back has its cuts to take back too');
});

test('the return of a cut recording is no step to undo, also when the others show whole by then', () => {
  const kept = [piece('a', 0, 2), piece('a', 3, 2)], b = { recordings: [footage[1]], sound: null }, history = createEditHistory(montage([], []));
  // The only recording leaves, another one comes, the first one is back.
  history.move(montage([piece('a', 0, 20)], ['a']), on(1));history.push(montage(kept, ['a']));
  history.move(montage([], [], { videoCuts: false }), on(0));history.move(montage([], ['b'], { videoCuts: false }), b);
  history.returning('a', kept);history.move(montage([...kept, piece('b', 0, 12)], ['a', 'b']), on(2));
  assert.equal(history.canUndo(), false, 'nobody has ever seen the first one whole beside the second');
  history.push(montage([kept[0], piece('b', 0, 12)], ['a', 'b']));
  const back = history.undo()!;assert.equal(seen(back), 'a:0+2 a:3+2 b:0+12');assert.equal(back.settings.videoCuts, true);assert.equal(history.undo(), null);
  // The others were shown whole by the person: that press stays a step.
  history.reset(montage([...kept, piece('b', 0, 5)], ['a', 'b']), on(2));
  history.move(montage([piece('b', 0, 5)], ['b']), b);history.push(montage([], ['b'], { videoCuts: false }));
  history.returning('a', kept);history.move(montage([...kept, piece('b', 0, 12)], ['a', 'b']), on(2));
  assert.equal(seen(history.undo()), 'a:0+2 a:3+2 b:0+5');assert.equal(history.undo(), null);assert.equal(seen(history.redo()), 'a:0+2 a:3+2 b:0+12');
});

test('a montage begun on a cleared desk is told from one whose recording was replaced or came back', () => {
  const sound = 'sound-' + '1'.repeat(64), history = createEditHistory(montage([], [])), none = montage([], []);
  const show = (id: string, main: string | null = null) => {
    if (id === 'back a') history.returning('a', [piece('a', 0, 9)]);
    const name = id.slice(-1), here = footage.filter(source => source.id === name);
    return !!history.move(here.length ? montage([piece(name, 0, 9)], [name]) : none, { recordings: here, sound: main });
  };
  assert.equal(show('a'), false, 'there was none before the first one');
  show('a', sound);show('-', sound);
  assert.equal(show('b', sound), false, 'the narration is still here, only the recording is another one');
  show('b');show('-');assert.equal(show('a'), true, 'nothing of the one before was left');
  show('-');assert.equal(show('back a'), false, 'it goes on with its own recording');
});

test('a cut undone while a recording was away can be redone when it is back', () => {
  const both = ['a', 'b'], whole = [piece('a', 0, 20), piece('b', 0, 12)], history = createEditHistory(montage([], []));
  history.reset(montage(whole, both), on(2));
  history.push(montage([piece('a', 0, 9), piece('b', 0, 12)], both));
  history.move(montage([piece('a', 0, 9)], ['a']), on(1));
  assert.equal(seen(history.undo()), 'a:0+20', 'the removal is no step, the press takes the cut');
  history.returning('b', [piece('b', 0, 12)]);history.move(montage(whole, both), on(2));
  assert.equal(seen(history.redo()), 'a:0+9 b:0+12');assert.equal(history.redo(), null);
  // Volumes that came together with a recording are a step of their own, before the undone cut.
  history.undo();history.move(montage([...whole, piece('c', 0, 8)], ['a', 'b', 'c'], { gameVolume: .5 }), on(3));
  assert.equal(history.undo()!.settings.gameVolume, DEFAULT_SETTINGS.gameVolume);assert.equal(history.redo()!.settings.gameVolume, .5);
  assert.equal(seen(history.redo()), 'a:0+9 b:0+12 c:0+8');
});

test('a recording that comes back to pieces with its names leaves every step to undo', () => {
  const both = ['a', 'b'], halves = (id: string) => [piece(id, 0, 4, 'cut-1'), piece(id, 9, 3, 'cut-2')], history = createEditHistory(montage([], []));
  history.reset(montage([piece('a', 0, 20), piece('b', 0, 12)], both), on(2));
  history.push(montage([piece('a', 0, 20), ...halves('b')], both));
  history.move(montage([piece('a', 0, 20)], ['a']), on(1));
  history.push(montage(halves('a'), ['a']));history.push(montage([halves('a')[0]], ['a']));
  history.returning('b', halves('b'));
  history.move(montage([halves('a')[0], piece('b', 0, 4, 'cut-1-2'), piece('b', 9, 3, 'cut-2')], both), on(2));
  const back = history.undo()!;
  assert.equal(seen(back), 'a:0+4 a:9+3 b:0+4 b:9+3');assert.equal(validateEditedVideo(footage.slice(0, 2), back.segments), null);
  assert.equal(seen(history.undo()), 'a:0+20 b:0+4 b:9+3');assert.equal(seen(history.undo()), 'a:0+20 b:0+12');
});

test('without a main sound neither its cuts nor its volume come back, and it finds both again', () => {
  const one = 'sound-' + '1'.repeat(64), cut = [{ start: 3, duration: 4 }], whole = [piece('a', 0, 20)], short = [piece('a', 0, 9)], history = createEditHistory(montage([], []));
  // A project opened before its sound keeps the cuts for it.
  history.reset(montage(whole, ['a'], { musicRanges: cut }), on(1));
  history.move(montage(whole, ['a'], { musicRanges: cut }), on(1, one));
  history.push(montage(whole, ['a'], { musicRanges: cut, musicVolume: .5 }));history.push(montage(short, ['a'], { musicRanges: cut, musicVolume: .5 }));
  history.move(montage(short, ['a'], { musicVolume: .5 }), on(1));
  const back = history.undo()!;
  assert.equal(seen(back), 'a:0+20');assert.equal(back.settings.musicRanges, undefined);assert.equal(history.undo(), null, 'the volume of a sound that is not there is a dead press');
  history.move(montage(whole, ['a'], { musicRanges: cut, musicVolume: .5 }), on(1, one));
  assert.equal(seen(history.redo()), 'a:0+9');history.undo();
  const first = history.undo()!;assert.equal(first.settings.musicVolume, DEFAULT_SETTINGS.musicVolume);assert.deepEqual(first.settings.musicRanges, cut);
});

test('the game is as loud in every step as the narration that is here or gone asks for', () => {
  // As the page does it: under the first own sound the game gets quieter, without the last one it is loud again.
  const voice = 'sound-' + '1'.repeat(64), whole = [piece('a', 0, 20)], short = [piece('a', 0, 9)], loud = DEFAULT_SETTINGS.gameVolume, quiet = followGameVolume(loud, false, true);
  const layer = { soundId: 'sound-' + '2'.repeat(64), name: 'Бит', start: 0, volume: .3 }, history = createEditHistory(montage([], []));
  const steps = () => { const all = []; for (let step = history.undo(); step; step = history.undo()) all.push([seen(step), step.settings.gameVolume]); while (history.redo()); return all; };
  history.reset(montage(whole, ['a']), on(1)); history.push(montage(short, ['a']));
  history.move(montage(short, ['a'], { gameVolume: quiet }), on(1, voice));
  assert.deepEqual(steps(), [['a:0+20', quiet]], 'the press takes the cut back and leaves the game under the narration');
  history.move(montage(short, ['a']), on(1));
  assert.deepEqual(steps(), [['a:0+20', loud]], 'nothing lies over the game any more');
  history.move(montage(short, ['a'], { gameVolume: quiet }), on(1, voice));
  assert.deepEqual(steps(), [['a:0+20', quiet]], 'the narration is back');
  // Another sound still lies on the track: without the narration the game stays quiet, but not in the step before that sound.
  history.push(montage(short, ['a'], { gameVolume: quiet, soundLayers: [layer] }));
  history.move(montage(short, ['a'], { gameVolume: quiet, soundLayers: [layer] }), on(1));
  assert.deepEqual(steps(), [['a:0+9', loud], ['a:0+20', loud]]);
  // A volume set by hand belongs to its step.
  history.reset(montage(whole, ['a']), on(1)); history.push(montage(whole, ['a'], { gameVolume: .5 })); history.push(montage(short, ['a'], { gameVolume: .5 }));
  history.move(montage(short, ['a'], { gameVolume: .5 }), on(1, voice));
  assert.deepEqual(steps(), [['a:0+20', .5], ['a:0+20', quiet]]);
  // So does a loud game in a project whose narration was still to be added.
  history.reset(montage(whole, ['a'], { gameVolume: loud }), { ...on(1), awaited: true }); history.push(montage(short, ['a'], { gameVolume: loud }));
  history.move(montage(short, ['a'], { gameVolume: loud }), on(1, voice));
  assert.deepEqual(steps(), [['a:0+20', loud]]);
  assert.match(readFileSync('src/main.tsx', 'utf8'), /sound:mainSound,awaited:!!restoredMusicName\.current\}/);
});

test('a new recording stands last in the steps before a swap as well', () => {
  const history = createEditHistory(montage([], [])), [a, b, c] = footage;
  history.reset(montage([piece('a', 0, 20), piece('b', 0, 12)], ['a', 'b']), on(2));
  history.push(montage([piece('b', 0, 12), piece('a', 0, 20)], ['b', 'a']));
  history.move(montage([piece('b', 0, 12), piece('a', 0, 20), piece('c', 0, 8)], ['b', 'a', 'c']), { recordings: [b, a, c], sound: null });
  const back = history.undo()!;
  assert.deepEqual(back.sourceOrder, ['a', 'b', 'c']);assert.equal(seen(back), 'a:0+20 b:0+12 c:0+8');
});

test('a step that cannot stand beside the new recording is passed over', () => {
  const many = Array.from({ length: 100 }, (_, i) => piece('a', i / 5, .2, 'p' + i)), history = createEditHistory(montage([], []));
  history.reset(montage([piece('a', 0, 20)], ['a']), on(1));
  history.push(montage(many, ['a']));history.push(montage(many.slice(0, 50), ['a']));
  history.move(montage([...many.slice(0, 50), piece('b', 0, 12, 'full-b')], ['a', 'b']), on(2));
  const back = history.undo()!;
  assert.equal(seen(back), 'a:0+20 b:0+12');assert.equal(history.redo()!.segments.length, 51);
});

test('one drag of a slider is one undo step and never pushes earlier cuts out of the history', () => {
  const history = createEditHistory(snapshot());
  history.push(snapshot(1), 1); // the cut
  const volume = (value: number, press: number) => { const next = snapshot(1); next.settings.gameVolume = value; history.push(next, press); };
  for (let percent = 21; percent <= 90; percent++) volume(percent / 100, 2);
  volume(.5, 3); volume(.6, 3); // the same slider taken once more
  assert.equal(history.undo()!.settings.gameVolume, .9);
  volume(.7, 3); volume(.8, 3); // Ctrl+Z with the button still held, then the hand goes on
  assert.equal(history.undo()!.settings.gameVolume, .9);
  assert.deepEqual(history.undo(), snapshot(1)); // before the drag, not somewhere in it
  assert.equal(history.redo()!.settings.gameVolume, .9);
  history.undo();
  volume(.4, 4); volume(DEFAULT_SETTINGS.gameVolume, 4); // there and back leaves no step that does nothing
  assert.deepEqual(history.undo(), snapshot());
  assert.equal(history.canUndo(), false);
});

test('only one number or text joins a step: cuts, switches, presets and another field stay apart', () => {
  const history = createEditHistory(snapshot());
  // Everything within one press, as with the keyboard alone.
  const set = (patch: Partial<EditSnapshot['settings']>) => { const now = history.current(); history.push({ ...now, settings: { ...now.settings, ...patch } }, 1); };
  const title = (text: string, enabled = true) => set({ introTitle: { enabled, text } });
  const states = [history.current()], step = () => states.push(history.current());
  title(''); step();
  title('Р'); title('Ра'); title('Раз'); step();
  title('Раз', false); step();
  set({ musicVolume: .5 }); set({ musicVolume: .4 }); step();
  set({ gameVolume: .5 }); set({ gameVolume: .4 }); step();
  set({ format: 'landscape', fit: 'contain' }); step();
  for (const duration of [30, 20, 10]) { set({ musicRanges: [{ start: 0, duration }] }); step(); }
  for (const start of [3, 4]) { const now = history.current(); now.segments[0].start = start; history.push(now, 1); step(); }
  for (const state of states.slice(0, -1).reverse()) assert.deepEqual(history.undo(), state);
  assert.equal(history.undo(), null);
  for (const state of states.slice(1)) assert.deepEqual(history.redo(), state);
});
