import test from 'node:test';import assert from 'node:assert/strict';
import {coversPieces,findSavedSound,findSavedSource,reconcileProjectSources} from '../src/relink';
import {DEFAULT_SETTINGS} from '../src/project';
import {fullVideoSegments} from '../src/full-video';
import type {VideoSource} from '../src/contracts';
const a={id:'saved-a',name:'video.mp4',size:1000,lastModified:123,duration:25,candidates:[]};
function source(id:string):VideoSource{return{id,name:id+'.mp4',file:new File(['video'],id+'.mp4'),url:'blob:'+id,duration:25,width:320,height:240,candidates:[],analyzed:false,audioAvailable:true};}
test('undo-remove can complete a pending project in saved order, not its stale removal index',()=>{
  const A=source('A'),B=source('B'),saved=[{...a,id:'A',name:A.name},{...a,id:'B',name:B.name}],project={sources:saved,segments:fullVideoSegments(saved),settings:DEFAULT_SETTINGS};
  assert.equal(reconcileProjectSources([B],project).complete,false);
  const result=reconcileProjectSources([B,A],project);
  assert.equal(result.complete,true);assert.equal(result.issue,null);assert.deepEqual(result.sources.map(s=>s.id),['A','B']);
});
test('reconnection does not mutate sources, and extras keep their relative order after project originals',()=>{
  const inputs=[source('X'),source('B'),source('Y'),source('A')],saved=[{...a,id:'A'},{...a,id:'B'}],project={sources:saved,segments:fullVideoSegments(saved),settings:DEFAULT_SETTINGS};
  const result=reconcileProjectSources(inputs,project);assert.deepEqual(inputs.map(s=>s.id),['X','B','Y','A']);assert.deepEqual(result.sources.map(s=>s.id),['A','B','X','Y']);assert.equal(result.complete,true);
});
test('relinks a unique original despite a changed filesystem timestamp',()=>{assert.equal(findSavedSource([a],{name:a.name,size:a.size},'new-key',25,new Set())?.id,a.id);});
test('ambiguous or different files are never guessed',()=>{assert.equal(findSavedSource([a,{...a,id:'second'}],a,'new',25,new Set()),undefined);for(const file of [{name:'other.mp4',size:1000},{name:a.name,size:999}])assert.equal(findSavedSource([a],file,'new',25,new Set()),undefined);assert.equal(findSavedSource([a],a,'new',30,new Set()),undefined);});
test('a saved recording opens when its sound outlasts the picture, and not when a piece lies behind its end',()=>{
  const piece=(sourceId:string,start:number,duration:number)=>({id:`${sourceId}-${start}`,sourceId,start,duration,score:1,reason:'manual' as const});
  const pieces=[piece('a',2,5),piece('b',0,30),piece('a',20,5)];
  // The browser counts the longer of the two tracks, the project knows the picture.
  for(const measured of [25,25.05,25.4,31])assert.equal(coversPieces('a',pieces,measured),true,String(measured));
  assert.equal(coversPieces('a',pieces,24.96),true,'the last frame may be stated a little shorter');assert.equal(coversPieces('a',pieces,24.8),false);
  assert.equal(coversPieces('a',pieces.slice(0,2),8),true,'only what the montage shows has to be there');assert.equal(coversPieces('gone',pieces,1),true);
});
test('the sound of a draft is found by its id, else by a name that only one sound has',()=>{
  const sounds=[{id:'1',name:'Голос',fileName:'voice.wav'},{id:'2',name:'Бит',fileName:'beat.mp3'},{id:'3',name:'Бит',fileName:'other.mp3'}];
  assert.equal(findSavedSound(sounds,'2','Новое имя')?.id,'2');assert.equal(findSavedSound(sounds,'gone','voice.wav')?.id,'1');assert.equal(findSavedSound(sounds,null,'Голос')?.id,'1');
  assert.equal(findSavedSound(sounds,'gone','Бит'),undefined);assert.equal(findSavedSound(sounds,null,'Чужой'),undefined);assert.equal(findSavedSound([],'1','Голос'),undefined);
});
test('an exact compatible ID wins, and already attached files are not reused',()=>{const b={...a,id:'saved-b'};assert.equal(findSavedSource([a,b],a,a.id,25,new Set())?.id,a.id);assert.equal(findSavedSource([a],a,a.id,25,new Set([a.id])),undefined);assert.equal(findSavedSource([a],a,a.id,NaN,new Set()),undefined);});
