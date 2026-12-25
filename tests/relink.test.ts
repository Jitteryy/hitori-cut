import test from 'node:test';import assert from 'node:assert/strict';
import {coversPieces,findSavedSound,findSavedSource,projectSources,reconcileProjectSources} from '../src/relink';
import {DEFAULT_SETTINGS} from '../src/project';
import {fullVideoSegments,validateEditedVideo} from '../src/full-video';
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
test('a cut project comes back whole when this browser measures its recordings a little shorter',()=>{
  const saved=[{...a,id:'A',name:'A.mp4',size:5},{...a,id:'B',name:'B.mp4',size:5,duration:12}];
  const cut=(id:string,sourceId:string,start:number,duration:number)=>({id,sourceId,start,duration,score:1,reason:'manual' as const});
  const project={sources:saved,segments:[cut('1','B',4,8),cut('2','A',0,3),cut('3','A',10,15)],settings:{...DEFAULT_SETTINGS,videoCuts:true}};
  for(const less of [.001,.05,.149]){
    const measured=[{...source('A'),duration:25-less},{...source('B'),duration:12-less}],result=reconcileProjectSources(measured,project);
    assert.equal(result.issue,null);assert.equal(result.complete,true,String(less));
    assert.deepEqual(result.sources.map(s=>s.duration),[25,12],'the pieces were cut by the length in the project');
    assert.equal(validateEditedVideo(result.sources,project.segments),null);
    assert.deepEqual(projectSources(measured.reverse(),project.sources).map(s=>[s.id,s.duration]),[['A',25],['B',12]],'the same when they are on the desk already');
  }
  assert.equal(reconcileProjectSources([{...source('A'),duration:24},source('B')],project).complete,false,'a recording that is really shorter stays an issue');
});
test('recordings on the desk that belong to an opened project take its order, names and marks, others stay out',()=>{
  const file=(name:string,size=5)=>new File(['x'.repeat(size)],name,{lastModified:1}),desk=['B.mp4','other.mp4','A.mp4','A.mp4'].map((name,i)=>({...source('desk-'+i),name,file:file(name)}));
  const marks=[{time:1,score:1,reason:'manual' as const}],saved=[{...a,id:'A',name:'A.mp4',size:5,candidates:marks},{...a,id:'B',name:'B.mp4',size:5}];
  const kept=projectSources(desk,saved);
  assert.deepEqual(kept.map(s=>[s.id,s.name,s.analyzed]),[['A','A.mp4',true],['B','B.mp4',false]]);assert.deepEqual(kept[0].candidates,marks);
  assert.deepEqual(desk.map(s=>s.id),['desk-0','desk-1','desk-2','desk-3'],'the desk itself is not touched');
});
test('a saved recording opens when its sound outlasts the picture, and not when a piece lies behind its end',()=>{
  const piece=(sourceId:string,start:number,duration:number)=>({id:`${sourceId}-${start}`,sourceId,start,duration,score:1,reason:'manual' as const});
  const pieces=[piece('a',2,5),piece('b',0,30),piece('a',20,5)];
  // The browser counts the longer of the two tracks, the project knows the picture.
  for(const measured of [25,25.05,25.4,31])assert.equal(coversPieces('a',pieces,measured),true,String(measured));
  assert.equal(coversPieces('a',pieces,24.96),true,'the last frame may be stated a little shorter');assert.equal(coversPieces('a',pieces,24.8),false);
  assert.equal(coversPieces('a',pieces.slice(0,2),8),true,'only what the montage shows has to be there');assert.equal(coversPieces('gone',pieces,1),true);
});
test('a recording taken although it was measured shorter opens from the saved project as well',()=>{
  const saved=[{...a,id:'A'}],project={sources:saved,segments:fullVideoSegments(saved),settings:DEFAULT_SETTINGS};
  for(const measured of [24.85,24.9,24.96]){
    const {sources,complete}=reconcileProjectSources([{...source('A'),duration:measured}],project);assert.equal(complete,true);
    assert.equal(coversPieces('A',fullVideoSegments(sources),measured),true,String(measured));
  }
});
test('the sound of a draft is found by its id, else by a name that only one sound has',()=>{
  const sounds=[{id:'1',name:'Голос',fileName:'voice.wav'},{id:'2',name:'Бит',fileName:'beat.mp3'},{id:'3',name:'Бит',fileName:'other.mp3'}];
  assert.equal(findSavedSound(sounds,'2','Новое имя')?.id,'2');assert.equal(findSavedSound(sounds,'gone','voice.wav')?.id,'1');assert.equal(findSavedSound(sounds,null,'Голос')?.id,'1');
  assert.equal(findSavedSound(sounds,'gone','Бит'),undefined);assert.equal(findSavedSound(sounds,null,'Чужой'),undefined);assert.equal(findSavedSound([],'1','Голос'),undefined);
});
test('an exact compatible ID wins, and already attached files are not reused',()=>{const b={...a,id:'saved-b'};assert.equal(findSavedSource([a,b],a,a.id,25,new Set())?.id,a.id);assert.equal(findSavedSource([a],a,a.id,25,new Set([a.id])),undefined);assert.equal(findSavedSource([a],a,a.id,NaN,new Set()),undefined);});
