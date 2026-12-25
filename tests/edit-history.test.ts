import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditHistory, reorderSources, type EditSnapshot } from '../src/edit-history';
import {validateEditedVideo} from '../src/full-video';
import { DEFAULT_SETTINGS } from '../src/project';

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

test('typing a title or pulling a slider is one step back, so an earlier cut can still be undone',()=>{
  const whole=snapshot(),cut=snapshot(3);
  for(const change of [(i:number)=>({introTitle:{enabled:true,text:'Б'.repeat(i+1)}}),(i:number)=>({gameVolume:.2+i/100})]){
    const history=createEditHistory(whole);
    history.push(cut,0);
    for(let i=0;i<50;i++)history.push({...cut,settings:{...cut.settings,...change(i)}},5000+i*50);
    assert.deepEqual(history.undo(),cut,'the first step back takes the whole title away');
    assert.deepEqual(history.undo(),whole,'the second one brings the cut piece back');
    assert.equal(history.canUndo(),false);
  }
});

test('separate changes stay separate steps',()=>{
  const at=(settings:Partial<EditSnapshot['settings']>,start=0)=>({...snapshot(start),settings:{...snapshot().settings,...settings}});
  const steps=(...pushes:[EditSnapshot,number][])=>{const history=createEditHistory(snapshot());for(const [next,when] of pushes)history.push(next,when);let count=0;while(history.undo())count++;return count;};
  assert.equal(steps([at({gameVolume:.3}),0],[at({gameVolume:.4}),2000]),2,'a pause');
  assert.equal(steps([at({gameVolume:.3}),0],[at({gameVolume:.3,musicVolume:.5}),50]),2,'another setting');
  assert.equal(steps([at({},1),0],[at({},2),50],[at({},3),100]),3,'cuts are never put together');
  assert.equal(steps([at({resolution:720}),0],[at({resolution:1080,fps:30}),50]),2,'choices are no slider');
  assert.equal(steps([at({gameVolume:.3}),0],[at({}),50]),0,'pulled there and back is nothing to undo');
  const history=createEditHistory(snapshot());
  history.push(at({gameVolume:.3}),0);history.undo();history.push(at({gameVolume:.4}),50);
  assert.equal(history.undo()?.settings.gameVolume,snapshot().settings.gameVolume);
  assert.equal(history.canUndo(),false);
});
