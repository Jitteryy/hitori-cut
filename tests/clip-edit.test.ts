import assert from 'node:assert/strict';
import test from 'node:test';
import {clipAt,clipSpans,continuousFootage,removeClip,snapPosition,splitClip,splitIssue,trimClip,trimIssue,trimLimits} from '../src/clip-edit';
import {cutVideoRange,fullVideoSegments,validateEditedVideo} from '../src/full-video';
import {DEFAULT_SETTINGS,parseProject} from '../src/project';
import {keepVideoRange} from '../src/keep-video-range';

const sources=[{id:'a',duration:8},{id:'b',duration:6}];
const original=fullVideoSegments(sources);
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} ≠ ${b}`);

test('split twice then ripple delete preserves exact source offsets, order and duration',()=>{
  const first=splitClip(sources,original,2),second=splitClip(sources,first.segments,6);
  assert.equal(second.segments.length,4);assert.equal(second.selected,second.segments[2].id);
  const removed=removeClip(sources,second.segments,first.selected!);
  assert.equal(removed.position,2);assert.equal(removed.selected,null);
  assert.deepEqual(removed.segments.map(c=>[c.sourceId,c.start,c.duration]),[['a',0,2],['a',6,2],['b',0,6]]);
  assert.deepEqual(original,fullVideoSegments(sources));assert.equal(validateEditedVideo(sources,removed.segments),null);
  assert.equal(clipAt(removed.segments,2)?.clip.start,6);
});

test('preview and export ignore untouched splits but preserve removed footage gaps',()=>{
  const split=splitClip(sources,original,5).segments;
  const again=splitClip(sources,split,6).segments;
  assert.deepEqual(continuousFootage(again),original);
  assert.equal(again.length,4);
  const trimmed=removeClip(sources,again,again[1].id).segments;
  assert.deepEqual(continuousFootage(trimmed),trimmed);
  assert.equal(continuousFootage(trimmed).length,3);
});

test('clip selection uses half-open boundaries, accepts the final frame and ignores an audio-only tail',()=>{
  assert.equal(clipAt(original,7.9)?.index,0);assert.equal(clipAt(original,8)?.index,1);
  assert.equal(clipAt(original,14)?.index,1);
  for(const time of [-1,14.2,NaN,Infinity])assert.equal(clipAt(original,time),undefined);
  assert.equal(clipAt([],0),undefined);
});

test('pointer scrubbing lands on frames or the exact nearest cut and never spills outside the timeline',()=>{
  const clips=splitClip(sources,original,2.018).segments;
  close(snapPosition(clips,2.024,30,.002,14),2.018);
  close(snapPosition(clips,2.036,30,.002,14),2+1/30);
  close(snapPosition(clips,7.961,60,.25,14),8);
  assert.equal(snapPosition(clips,-.9,60,.002,14),0);
  assert.equal(snapPosition(clips,25,60,.002,14),14);
});

test('minimum length applies on both sides; cannot split on an existing seam or outside video',()=>{
  for(const t of [0,.19999,8,8.05,13.99999,14,15,NaN,Infinity])assert.throws(()=>splitClip(sources,original,t));
  for(const t of [.2,7.8,8.2,13.8])assert.equal(validateEditedVideo(sources,splitClip(sources,original,t).segments),null);
  const only=original.slice(0,1);
  assert.throws(()=>removeClip(sources,only,only[0].id),/последний/);
  assert.throws(()=>removeClip(sources,original,'missing'),/Выбери/);
});

test('split IDs do not collide with retained IDs, metadata stays serializable',()=>{
  const clips=original.map((clip,i)=>({...clip,id:`split-${i+1}`}));
  const {segments,selected}=splitClip(sources,clips,10.5);
  assert.equal(selected,'split-3');assert.equal(segments[2].start,2.5);assert.equal(segments[2].duration,3.5);
  const project=parseProject(JSON.stringify({version:1,settings:{...DEFAULT_SETTINGS,videoCuts:true},musicName:null,
    sources:sources.map(s=>({...s,name:s.id,size:100,lastModified:100,candidates:[]})),segments}));
  assert.deepEqual(project.segments,segments);
});

test('trim in output seconds never crosses a retained neighbor or source edge',()=>{
  const cut=cutVideoRange(original,2,5),id=cut[1].id;
  const bounds=trimLimits(sources,cut,id);
  assert.deepEqual([bounds.start,bounds.end,bounds.left,bounds.right],[2,5,-1,5]);
  const trimmed=trimClip(sources,cut,id,'left',3);
  assert.deepEqual([trimmed.position,trimmed.segments[1].start,trimmed.segments[1].duration],[2,6,2]);
  const extend=trimClip(sources,trimmed.segments,id,'left',-2);
  assert.deepEqual([extend.segments[1].start,extend.segments[1].duration],[2,6]);
  for(const at of [-3,4.9,Infinity,NaN])assert.throws(()=>trimClip(sources,cut,id,'left',at));
  for(const at of [2.1,5.1,Infinity,NaN])assert.throws(()=>trimClip(sources,cut,id,'right',at));
  assert.equal(validateEditedVideo(sources,trimClip(sources,cut,id,'right',2.2).segments),null);
});

test('Q/W can discard just one frame, but never retain an undersized piece',()=>{
  const frame=1/60;
  assert.equal(trimIssue(original,frame,'left'),'');
  assert.equal(trimIssue(original,8-frame,'right'),'');
  assert.ok(trimIssue(original,frame,'right'));
  assert.ok(trimIssue(original,8-frame,'left'));
  assert.ok(trimIssue(original,8,'left'));
  assert.ok(splitIssue(original,frame));
  close(trimClip(sources,original,original[0].id,'left',frame).segments[0].start,frame);
});

test('Q/W on the second source trim only the current piece, keeping other recordings intact',()=>{
  const a=trimClip(sources,original,original[1].id,'left',9.5);
  const b=trimClip(sources,a.segments,a.selected!,'right',10.5);
  assert.equal(a.position,8);assert.equal(b.position,10.5);assert.deepEqual(b.segments[0],original[0]);
  assert.deepEqual([b.segments[1].start,b.segments[1].duration],[1.5,2.5]);
  assert.deepEqual(clipSpans(b.segments).map(p=>p.start),[0,8]);
});

test('a range across manual splits survives trimming, keeping and deletion',()=>{
  const a=splitClip(sources,original,4);
  const b=keepVideoRange(a.segments,3,10);
  const c=removeClip(sources,b,a.selected!);
  assert.deepEqual(c.segments.map(s=>[s.sourceId,s.start,s.duration]),[['a',3,1],['b',0,2]]);
  const d=removeClip(sources,c.segments,c.segments[1].id);assert.equal(d.position,1);
});

test('100 pieces is the shared cap, repeated splits do not accumulate drift',()=>{
  const source=[{id:'a',duration:100}];let clips=fullVideoSegments(source);
  for(let i=1;i<=99;i++)clips=splitClip(source,clips,i*.35).segments;
  close(clips.reduce((sum,c)=>sum+c.duration,0),100);
  assert.equal(clips.length,100);assert.match(splitIssue(clips,78),/100/);
  assert.throws(()=>splitClip(source,clips,78),/100/);
  assert.equal(trimIssue(clips,78),'');
  assert.equal(validateEditedVideo(source,clips),null);
});
test('pieces that are played in one go keep the kills of all of them',()=>{
  const piece=(id:string,start:number,kills?:number[])=>({id,sourceId:'a',start,duration:4,score:1,reason:'manual' as const,...(kills?{kills}:{})});
  assert.deepEqual(continuousFootage([piece('1',10,[12]),piece('2',14,[15,17]),piece('3',18),piece('4',22,[12,23])]).map(clip=>[clip.duration,clip.kills]),[[16,[12,15,17,23]]]);
  assert.equal('kills' in continuousFootage([piece('1',10),piece('2',14)])[0],false);assert.deepEqual(continuousFootage([piece('1',10),piece('2',14,[15])])[0].kills,[15]);
});
