import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory,IDBObjectStore} from 'fake-indexeddb';
import {deleteLocalProject,listLocalProjects,readLocalProject,relinkDraft,saveLocalProject,PROJECT_LIMIT} from '../src/local-projects';
import {DEFAULT_SETTINGS,parseProject,sourceKey} from '../src/project';
import {fullVideoSegments} from '../src/full-video';
import {createDraftStorage} from '../src/draft';

const id='sound-'+'a'.repeat(64);
function fixture(){
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:new IDBFactory()});
  const videos=['blue','green'].map((v,i)=>new File([v],v+'.mp4',{lastModified:1234+i,type:'video/mp4'}));
  const sources=videos.map(file=>({name:file.name,id:sourceKey(file),size:file.size,lastModified:file.lastModified,duration:2,candidates:[]}));
  const settings={...DEFAULT_SETTINGS,videoCuts:true,musicRanges:[{start:1,duration:2}],soundLayers:[{soundId:id,name:'layer',volume:.7,start:.6}]};
  const json=JSON.stringify({version:1,sources,segments:fullVideoSegments(sources).map(s=>({...s,start:.25,duration:1.5})),musicName:'main.wav',settings});
  const music={id:'main',file:new File(['beat'],'main.wav'),duration:3};
  const layers={[id]:new File(['voice'],'voice.wav')};
  return {name:'  Project 1 ',json,videos,music,layers,position:2.25};
}

test('local project restores cuts, media order, source IDs, audio, playhead and independent copies',async t=>{
  const input=fixture(),a=await saveLocalProject(input),b=await saveLocalProject(input);
  assert.equal(a.name,'Project 1');assert.equal(a.duration,3);assert.equal(a.bytes,18);
  assert.notEqual(a.id,b.id);
  const getAll=IDBObjectStore.prototype.getAll;
  t.mock.method(IDBObjectStore.prototype,'getAll',function(this:IDBObjectStore){assert.equal(this.name,'index');return getAll.call(this);});
  assert.equal((await listLocalProjects()).length,2);
  const saved=await readLocalProject(a.id);
  assert.equal(saved.position,2.25);assert.deepEqual(saved.project,parseProject(input.json));
  assert.deepEqual(saved.videos.map(sourceKey),saved.project.sources.map(s=>s.id));
  assert.equal(await saved.music!.file.text(),'beat');assert.equal(await saved.layers[id].text(),'voice');
  await deleteLocalProject(a);
  await assert.rejects(readLocalProject(a.id),/не найден/);
  assert.equal(await (await readLocalProject(b.id)).videos[1].text(),'green');
});

test('a failed replacement preserves previous media, name and revision atomically',async t=>{
  const input=fixture(),replace=await saveLocalProject(input);
  const put=IDBObjectStore.prototype.put;
  const mock=t.mock.method(IDBObjectStore.prototype,'put',function(this:IDBObjectStore,value:unknown,key?:IDBValidKey){
    if(this.name==='media')throw new DOMException('quota','QuotaExceededError');
    return put.call(this,value,key);
  });
  await assert.rejects(saveLocalProject({...input,replace,name:'Other name'}),/недостаточно места/);
  mock.mock.restore();assert.deepEqual(await listLocalProjects(),[replace]);
  assert.equal(await (await readLocalProject(replace.id)).videos[0].text(),'blue');
});

test('simultaneous updates use revision checks, stale delete and stale resurrection fail',async()=>{
  const input=fixture(),replace=await saveLocalProject(input);
  const changes=await Promise.allSettled(['A','B'].map(name=>saveLocalProject({...input,replace,name})));
  assert.equal(changes.filter(r=>r.status==='fulfilled').length,1);
  await assert.rejects(deleteLocalProject(replace),/другой вкладке/);
  const [updated]=await listLocalProjects();assert.equal(updated.id,replace.id);assert.notEqual(updated.revision,replace.revision);
  await deleteLocalProject(updated);
  await assert.rejects(saveLocalProject({...input,replace:updated}),/другой вкладке/);
  assert.deepEqual(await listLocalProjects(),[]);
});

test('rejects detached originals, bad titles, missing layers, broken music and invalid time',async()=>{
  const input=fixture();
  for(const patch of [{name:' '},{name:'x'.repeat(81)},{music:null},{videos:[]},{videos:input.videos.slice().reverse()},{position:NaN},{layers:{}},{music:{...input.music,duration:1.5}}]){
    await assert.rejects(saveLocalProject({...input,...patch}));
  }
  assert.deepEqual(await listLocalProjects(),[]);
});

test('same-sized source substitutions cannot be mistaken for a saved recording',async()=>{
  const input=fixture();
  input.videos[0]=new File(['other'.slice(0,4)],'other.mp4',{lastModified:1234});
  await assert.rejects(saveLocalProject(input),/видео изменилось/);
  assert.deepEqual(await listLocalProjects(),[]);
});

test('project limit is serialized across tabs; replacing at capacity does not evict siblings',async()=>{
  const input=fixture();
  const attempts=await Promise.allSettled(Array.from({length:PROJECT_LIMIT+1},()=>saveLocalProject(input)));
  assert.equal(attempts.filter(a=>a.status==='rejected').length,1);
  const [replace]=await listLocalProjects();await saveLocalProject({...input,replace,name:'Renamed'});
  assert.equal((await listLocalProjects()).length,PROJECT_LIMIT);
});

test('linked draft is metadata-only, accepts reordered footage, rejects stale revisions or changed originals',async()=>{
  const input=fixture(),entry=await saveLocalProject(input),saved=await readLocalProject(entry.id);
  let data:string|null=null;
  const store=createDraftStorage({getItem:()=>data,setItem:(_,value)=>{data=value;},removeItem:()=>{data=null;}});
  const project=parseProject(input.json);project.sources.reverse();project.segments.reverse();
  store.writeDraft(JSON.stringify(project),input.music.id,{id:entry.id,revision:entry.revision,unchanged:false,position:.5});
  const draft=store.readDraft()!;
  assert.equal(draft.linked!.unchanged,false);assert.equal(relinkDraft(saved,draft)?.position,.5);
  assert.equal(await relinkDraft(saved,draft)!.videos[0].text(),'green');
  // Another sound by now costs nobody the videos, only the sound itself has to be found elsewhere.
  const named=(musicName:string|null)=>({...draft.project,musicName});
  const other=relinkDraft(saved,{...draft,soundId:'another',project:named('other.wav')})!;
  assert.deepEqual(other.videos.map(file=>file.name),['green.mp4','blue.mp4']);assert.equal(other.music,null);assert.equal(other.project.musicName,'other.wav');
  assert.equal(relinkDraft(saved,{...draft,project:named('renamed.wav')})!.music,saved.music,'a new name in the library leaves it the same sound');
  assert.equal(relinkDraft(saved,{...draft,soundId:null,project:named(null)})!.music,null);
  const bare={...saved,music:{...saved.music!,id:null}};
  assert.equal(relinkDraft(bare,{...draft,soundId:null})!.music,bare.music);assert.equal(relinkDraft(bare,{...draft,soundId:null,project:named('other.wav')})!.music,null,'without an id only the name tells sounds apart');
  assert.equal(relinkDraft(saved,{...draft,linked:{...draft.linked!,revision:crypto.randomUUID()}}),null);
  draft.project.sources[0].size++;assert.equal(relinkDraft(saved,draft),null);
  store.writeDraft(input.json,null,{id:'file:///private.mp4',revision:entry.revision,unchanged:true,position:0});
  assert.equal(store.readDraft()!.linked,undefined);
});
