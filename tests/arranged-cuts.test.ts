import assert from 'node:assert/strict';
import test from 'node:test';
import {continuousFootage,removeClip,splitClip,trimClip,trimLimits} from '../src/clip-edit';
import type {Segment} from '../src/contracts';
import {joinSources,reorderSources} from '../src/edit-history';
import {cutVideoRange,fullVideoSegments,validateEditedVideo} from '../src/full-video';
import {introTitleStrip} from '../src/intro-title';
import {DEFAULT_SETTINGS,parseProject} from '../src/project';
import {subtitlePoseAt,subtitleStrip} from '../src/subtitles';

const piece=(id:string,sourceId:string,start:number,duration:number,extra:Partial<Segment>={}):Segment=>({id,sourceId,start,duration,score:1,reason:'motion',...extra});
const sources=[{id:'a',duration:60,width:1280,height:720},{id:'b',duration:30,width:1280,height:720}];
/** An automatic edit: the best moment first, recordings alternate. */
const arranged=[piece('1','a',40,3,{punch:{at:41,scale:1.07}}),piece('2','b',5,2),piece('3','a',10,4),piece('4','b',20,3)];

test('pieces may stand in any order, but no footage is shown twice',()=>{
  assert.equal(validateEditedVideo(sources,arranged),null);
  assert.match(validateEditedVideo(sources,[...arranged,piece('5','a',12,3)])!,/не должны пересекаться/);
  assert.match(validateEditedVideo(sources,[...arranged,piece('5','c',1,3)])!,/нет в проекте/);
});
test('an edge moves freely until it meets footage of the same recording used elsewhere',()=>{
  // Positions on the track: piece 3 plays from 5 to 9 and shows 10-14 of the recording, piece 1 shows 40-43.
  const middle=trimLimits(sources,arranged,'3'),first=trimLimits(sources,arranged,'1');
  assert.deepEqual([middle.left,middle.right],[5-10,9+(40-14)]);
  assert.deepEqual([first.left,first.right],[0-(40-14),3+(60-43)]);
  const longer=trimClip(sources,arranged,'3','right',12);
  assert.throws(()=>trimClip(sources,arranged,'3','right',36));
  assert.ok(longer.segments.every((s,i)=>s.sourceId===arranged[i].sourceId));assert.equal(validateEditedVideo(sources,longer.segments),null);
});
test('splitting or deleting an arranged piece keeps the order, the push and the rest',()=>{
  const split=splitClip(sources,arranged,1.5);
  assert.deepEqual(split.segments.map(s=>s.sourceId),['a','a','b','a','b']);
  assert.ok(split.segments.slice(0,2).every(s=>s.punch?.at===41));
  assert.deepEqual(continuousFootage(split.segments).map(s=>[s.start,s.duration]),arranged.map(s=>[s.start,s.duration]));
  assert.deepEqual(removeClip(sources,arranged,'2').segments.map(s=>s.id),['1','3','4']);
});
test('touching pieces with a different push are not merged',()=>{
  const pieces=[piece('1','a',10,2),piece('2','a',12,2,{punch:{at:12.5,scale:1.07}})];
  assert.equal(continuousFootage(pieces).length,2);
  assert.equal(continuousFootage([pieces[0],{...pieces[1],punch:undefined}]).length,1);
});
test('adding or removing a recording does not shuffle an arranged edit',()=>{
  const [a,b]=sources,c={...a,id:'c'},fresh=(s:{id:string})=>[piece('new-'+s.id,s.id,0,5)];
  assert.deepEqual(joinSources([a,b],[a,b,c],arranged,fresh).map(s=>s.id),['1','2','3','4','new-c']);
  assert.deepEqual(joinSources([a,b],[a],arranged,fresh).map(s=>s.id),['1','3']);
  // Whole recordings one after another still follow the order of the list.
  const plain=[piece('a','a',0,60),piece('b','b',0,30)];
  assert.deepEqual(joinSources([a,b],[b,a,c],plain,fresh).map(s=>s.id),['b','a','new-c']);
  assert.deepEqual(reorderSources([a,b],arranged,0,1)?.segments.map(s=>s.id),['1','2','3','4']);
  assert.deepEqual(reorderSources([a,b],plain,0,1)?.segments.map(s=>s.id),['b','a']);
});
test('a recording that comes back takes free ids when cuts made meanwhile have taken its own',()=>{
  const [a,b]=sources,save=(segments:Segment[])=>parseProject(JSON.stringify({version:1,settings:{...DEFAULT_SETTINGS,videoCuts:true},musicName:null,sources:sources.map(s=>({...s,name:s.id,size:100,lastModified:100,candidates:[]})),segments}));
  const split=(s:Segment[],at:number)=>splitClip(sources,s,at).segments,cut=(s:Segment[],at:number)=>cutVideoRange(s,at,at+1);
  for(const edit of [split,cut]){
    // «Убрать» a, one more cut in b, «Вернуть» a.
    const track=edit(fullVideoSegments(sources),20),kept=track.filter(s=>s.sourceId==='a'),left=edit(track.filter(s=>s.sourceId==='b'),10);
    assert.equal(kept[1].id,left[1].id,'both count from one');
    const back=joinSources([b],[a,b],left,()=>kept);
    assert.equal(validateEditedVideo(sources,back),null);assert.deepEqual(save(back).segments,back);
    assert.deepEqual(back.slice(2),left,'what is on the track keeps its ids');
    assert.deepEqual(back.slice(0,2).map(s=>[s.sourceId,s.start,s.duration]),kept.map(s=>[s.sourceId,s.start,s.duration]));
    // The same again: a goes and comes a second time.
    const again=edit(left,4),twice=joinSources([b],[a,b],again,()=>back.slice(0,2));
    assert.equal(validateEditedVideo(sources,twice),null);assert.equal(twice.length,5);
  }
});
test('a recording taken out of an arranged edit comes back to where its pieces stood',()=>{
  const back=(id:string,work=(left:Segment[])=>left)=>{const [gone,left]=[true,false].map(mine=>arranged.filter(s=>(s.sourceId===id)===mine));return joinSources(sources.filter(s=>s.id!==id),sources,work(left),()=>gone,arranged);};
  for(const id of ['a','b'])assert.deepEqual(back(id),arranged);
  // Behind the last piece of the footage it followed, whatever happened to that meanwhile.
  assert.deepEqual(back('b',left=>splitClip(sources,left,1.5).segments).map(s=>[s.sourceId,s.start]),[['a',40],['a',41.5],['b',5],['a',10],['b',20]]);
  assert.deepEqual(back('b',left=>trimClip(sources,left,'1','right',1).segments).map(s=>s.id),['1','2','3','4']);
  assert.deepEqual(back('b',left=>left.slice(1)).map(s=>s.id),['2','3','4']);
  assert.deepEqual(back('b',left=>left.slice(0,1)).map(s=>s.id),['1','2','4']);
  assert.deepEqual(back('b',left=>[...left,piece('full-c','c',0,9)]).map(s=>s.id),['1','2','3','4','full-c']);
});
test('a settling caption grows a little, comes to rest and keeps its colour; the old look is untouched',()=>{
  const words=[{start:1,end:1.5,text:'раз',accent:true as const},{start:1.5,end:2,text:'два'}],style={y:.75};
  const poses=Array.from({length:30},(_,i)=>subtitlePoseAt(words,1+i/60,style));
  assert.equal(poses[0].phase,1);assert.equal(poses[29].phase,0);assert.ok(poses.every(p=>p.settle&&p.accent&&p.text==='раз'));
  assert.equal(poses.findIndex(p=>p.phase===0),9,'at rest after .15 s');
  assert.equal(subtitlePoseAt(words,1.6).settle,undefined);assert.equal(subtitlePoseAt(words,1.6).accent,undefined);
});
test('raised captions and titles stay inside the picture',()=>{
  for(const y of [.3,.63,.75,.89]){const s=subtitleStrip(1080,1920,{y});assert.ok(s.y>=0&&s.y+s.height<=1920,`${y}`);}
  for(const y of [.1,.27,.5,.9]){const s=introTitleStrip(1920,y);assert.ok(s.y>=0&&s.y+s.height<=1920&&s.y%2===0&&s.height%2===0,`${y}`);}
});
test('a recording that comes back gets free names for its pieces',()=>{
  const piece=(id:string,sourceId:string,start:number)=>({id,sourceId,start,duration:2,score:1,reason:'manual' as const}),a={id:'a'},b={id:'b'};
  const back=joinSources([b],[a,b],[piece('split-1','b',0),piece('split-2','b',4)],()=>[piece('split-1','a',0),piece('own','a',3),piece('split-1','a',6)]);
  assert.equal(new Set(back.map(clip=>clip.id)).size,5);assert.deepEqual(back.filter(clip=>clip.sourceId==='b').map(clip=>clip.id),['split-1','split-2']);
  assert.deepEqual(back.filter(clip=>clip.sourceId==='a').map(clip=>[clip.start,clip.id==='own']),[[0,false],[3,true],[6,false]]);
});
