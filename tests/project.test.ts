import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SETTINGS as FULL_DEFAULT_SETTINGS,followGameVolume,parseProject,serializeProject,sourceKey,clock,sizeLabel} from '../src/project';
import {fullVideoSegments,validateFullVideo} from '../src/full-video';
const DEFAULT_SETTINGS={...FULL_DEFAULT_SETTINGS,keepFullVideo:false};
const file=new File(['demo'],'clip.mp4',{lastModified:123});
const source={id:sourceKey(file),file,url:'blob:private',name:file.name,duration:60,width:1920,height:1080,candidates:[{time:10,score:1,reason:'audio' as const}],analyzed:true,audioAvailable:true};
const segment={id:'clip1',sourceId:source.id,start:5,duration:25,score:1,reason:'audio' as const};
const sample=()=>JSON.parse(serializeProject([source],[segment],DEFAULT_SETTINGS,'music.mp3'));
test('project stores decisions, not media bytes or object URLs',()=>{const text=serializeProject([source],[segment],DEFAULT_SETTINGS,'music.mp3');assert.ok(!text.includes('blob:private'));assert.ok(!text.includes('base64'));const result=parseProject(text);assert.equal(result.sources[0].id,source.id);assert.equal(result.segments[0].duration,25);assert.equal(result.settings.resolution,1080);});
test('source ids stable across selection and distinct metadata',()=>{assert.equal(sourceKey(file),sourceKey(file));assert.notEqual(sourceKey(file),sourceKey({name:'x.mp4',size:4,lastModified:123}));});
test('invalid project inputs rejected',()=>{for(const value of ['{}','null','[]','<script>','x'.repeat(1024*1024+1)])assert.throws(()=>parseProject(value));});
test('unsupported versions and dangerous ranges rejected',()=>{for(const mutate of [(x:any)=>x.version=2,(x:any)=>x.settings.duration=60,(x:any)=>x.settings.musicVolume=100,(x:any)=>x.settings.format=['vertical'],(x:any)=>x.settings.fps='60',(x:any)=>x.settings.fps=47,(x:any)=>x.settings.resolution='1080',(x:any)=>x.sources.push(x.sources[0]),(x:any)=>x.segments[0].sourceId='missing',(x:any)=>x.segments[0].start=50,(x:any)=>x.segments[0].duration=31,(x:any)=>x.sources[0].candidates[0].time=1000,(x:any)=>x.sources[0].candidates[0].reason=['manual']]){const value=sample();mutate(value);assert.throws(()=>parseProject(JSON.stringify(value)));}});
test('a reel at the 48 frames of its recording opens again',()=>{assert.equal(parseProject(serializeProject([source],[segment],{...DEFAULT_SETTINGS,fps:48},'music.mp3')).settings.fps,48);});
test('edited full projects round-trip repeated source subranges up to the new limit',()=>{
  const settings={...FULL_DEFAULT_SETTINGS,videoCuts:true};
  const clips=Array.from({length:100},(_,i)=>({...segment,id:String(i),start:i*.5,duration:.25}));
  const text=serializeProject([source],clips,settings,null);
  const project=parseProject(text);
  assert.deepEqual(project.segments,clips);assert.deepEqual(project.settings,settings);
  for(const mutate of [(p:any)=>delete p.settings.videoCuts,(p:any)=>p.settings.videoCuts='yes',(p:any)=>p.settings.keepFullVideo=false,(p:any)=>p.segments[1].start=.1,(p:any)=>p.segments.push({...p.segments[99],start:50,id:'extra'})]){
    const copy=JSON.parse(text);mutate(copy);assert.throws(()=>parseProject(JSON.stringify(copy)));
  }
});
test('explicit retained music is serialized as decisions only; invalid lists are rejected',()=>{
  const ranges=[{start:1,duration:2},{start:4,duration:1}];
  const settings={...DEFAULT_SETTINGS,musicRanges:ranges.map(r=>({...r,url:'blob:private'}))};
  const text=serializeProject([source],[segment],settings,'music.mp3');
  assert.ok(!text.includes('blob:private'));
  assert.deepEqual(parseProject(text).settings.musicRanges,ranges);
  for(const invalid of [null,[],{},[null],[{start:1,duration:'2'}],ranges.slice().reverse(),Array.from({length:101},(_,i)=>({start:i,duration:1}))]){
    const p=sample();p.settings.musicRanges=invalid;assert.throws(()=>parseProject(JSON.stringify(p)));
  }
  assert.equal(parseProject(JSON.stringify(sample())).settings.musicRanges,undefined);
});
test('empty project allowed',()=>{const result=parseProject(serializeProject([],[],FULL_DEFAULT_SETTINGS,null));assert.deepEqual(result.segments,[]);});
test('new projects preserve the entire recording and selected sound settings',()=>{
  assert.equal(FULL_DEFAULT_SETTINGS.keepFullVideo,true);
  const settings={...FULL_DEFAULT_SETTINGS,musicVolume:.6,gameVolume:.2,musicStart:4};
  const result=parseProject(serializeProject([source],fullVideoSegments([source]),settings,'own.wav'));
  assert.equal(result.settings.keepFullVideo,true);assert.equal(result.segments[0].start,0);assert.equal(result.segments[0].duration,60);
  assert.equal(result.musicName,'own.wav');assert.deepEqual(result.settings,settings);
});
test('full project rejects cropped time ranges, absent sources and nonboolean flags',()=>{
  const value=JSON.parse(serializeProject([source],fullVideoSegments([source]),FULL_DEFAULT_SETTINGS,null));
  for(const change of [(p:any)=>p.segments[0].start=1,(p:any)=>p.segments[0].duration=25,(p:any)=>p.segments=[],(p:any)=>p.settings.keepFullVideo='true']){
    const copy=structuredClone(value);change(copy);assert.throws(()=>parseProject(JSON.stringify(copy)));
  }
});
test('legacy projects remain readable; larger full drafts retain all footage even when export is blocked',()=>{
  const old=sample();delete old.settings.keepFullVideo;assert.equal(parseProject(JSON.stringify(old)).settings.keepFullVideo,false);
  const sources=[{...source,duration:200},{...source,id:'second',duration:200}];const clips=fullVideoSegments(sources);
  const project=parseProject(serializeProject(sources,clips,FULL_DEFAULT_SETTINGS,null));
  assert.equal(project.segments.reduce((sum,s)=>sum+s.duration,0),400);assert.ok(validateFullVideo(sources,clips));
});
test('old effects flag is dropped while manual cuts, sound and logo setting are preserved',()=>{
  const settings={...FULL_DEFAULT_SETTINGS,videoCuts:true,logoOpacity:.7,musicRanges:[{start:1,duration:25}],introTitle:{enabled:true,text:'Replay'}};
  const old=JSON.parse(serializeProject([source],[segment],settings,'music.mp3'));
  old.settings.douyinExport=true;
  const restored=parseProject(JSON.stringify(old));
  assert.deepEqual(restored.settings,settings);
  assert.deepEqual(restored.segments,[segment]);
  assert.equal(restored.musicName,'music.mp3');
});
test('time and size labels bounded',()=>{assert.equal(clock(65.3),'01:05');assert.equal(clock(105.1,true),'01:45.1');assert.equal(clock(59.999,true),'00:59.9');assert.equal(clock(-5),'00:00');assert.equal(clock(NaN),'00:00');assert.equal(sizeLabel(1024**3),'1.0 ГБ');});
test('the game is as loud as it was recorded until a narration or music comes, and nobody\'s own volume moves',()=>{
  assert.equal(FULL_DEFAULT_SETTINGS.gameVolume,1);
  const under=followGameVolume(FULL_DEFAULT_SETTINGS.gameVolume,false,true);
  assert.equal(under,.2);assert.equal(followGameVolume(under,true,false),1);
  // A second sound, or one of two that leaves, changes nothing. Nor does a volume set by hand.
  for(const has of [true,false])assert.equal(followGameVolume(.2,has,has),.2);
  for(const volume of [0,.5,.8])for(const had of [true,false])assert.equal(followGameVolume(volume,had,!had),volume);
  // Projects saved before this keep the volume they were saved with, with a sound and without one.
  for(const music of [null,'own.wav'])assert.equal(parseProject(serializeProject([source],fullVideoSegments([source]),{...FULL_DEFAULT_SETTINGS,gameVolume:.2},music)).settings.gameVolume,.2);
});
