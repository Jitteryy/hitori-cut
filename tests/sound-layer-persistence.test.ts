import assert from 'node:assert/strict';
import test from 'node:test';
import {createDraftStorage} from '../src/draft';
import {createEditHistory} from '../src/edit-history';
import {DEFAULT_SETTINGS, layerStart, parseProject, serializeProject} from '../src/project';

const id=(digit:string)=>'sound-'+digit.repeat(64);
const layers=()=>[
  {soundId:id('a'),name:'Фон 🎵',start:0,volume:0},
  {soundId:id('b'),name:'FX',start:.75,volume:.5},
  {soundId:id('c'),name:'Outro',start:300,volume:1},
];
const primary={voiceSubtitles:{soundId:id('d'),words:[{start:0,end:1,text:'Привет'}]},musicRanges:[{start:0,duration:2}],musicVolume:.6};
const settings=()=>({...DEFAULT_SETTINGS,...primary,soundLayers:layers()});

test('project round trip retains primary voice and overlapping library layers, not runtime media',()=>{
  const input=settings();
  const text=serializeProject([],[],{...input,soundLayers:input.soundLayers.map(l=>({...l,url:'blob:private',file:{bytes:[1]}}))},'Voice');
  assert.doesNotMatch(text,/blob:private|"file"|"bytes"/);
  const result=parseProject(text);
  assert.deepEqual(result.settings,input);
  assert.equal(result.musicName,'Voice');
  assert.equal('soundLayers' in parseProject(serializeProject([],[],DEFAULT_SETTINGS,null)).settings,false);
  assert.deepEqual(parseProject(serializeProject([],[],{...DEFAULT_SETTINGS,soundLayers:[]},null)).settings.soundLayers,[]);
});

test('invalid layer decisions are rejected on import and export',()=>{
  const base=layers()[0];
  const invalid=[null,{},[null],[base,base],[...layers(),{...base,soundId:id('d')}],
    ...['',id('A'),'blob:foo','sound-abc',id('a')+'\n'].map(soundId=>[{...base,soundId}]),
    ...['','  ','unexpected\ncontrol','x'.repeat(161),null].map(name=>[{...base,name}]),
    ...[-1,300.1,'0',NaN].map(start=>[{...base,start}]),
    ...[-.001,1.01,null,Infinity].map(volume=>[{...base,volume}]),
  ];
  for(const soundLayers of invalid){
    const project=JSON.parse(serializeProject([],[],DEFAULT_SETTINGS,null));
    project.settings.soundLayers=soundLayers;
    assert.throws(()=>parseProject(JSON.stringify(project)),/дорож/);
    assert.throws(()=>serializeProject([],[],project.settings,null),/дорож/);
  }
});

test('draft round trip retains layer decisions and primary selection; malformed update is atomic',()=>{
  let text:string|null=null;
  const storage={getItem:()=>text,setItem:(_key:string,value:string)=>{text=value;},removeItem:()=>{text=null;}};
  const drafts=createDraftStorage(storage);
  const json=serializeProject([],[],settings(),'Voice');
  drafts.writeDraft(json,id('d'));
  const previous=text;
  const corrupt=JSON.parse(json);corrupt.settings.soundLayers[1].volume=-1;
  assert.throws(()=>drafts.writeDraft(JSON.stringify(corrupt),null),/громкость/);
  assert.equal(text,previous);
  const saved=createDraftStorage(storage).readDraft()!;
  assert.deepEqual(saved.project.settings,settings());assert.equal(saved.soundId,id('d'));
});

test('history snapshots copy layer decisions at push, undo and redo boundaries',()=>{
  const original=settings();
  const history=createEditHistory({settings:original,segments:[]});
  original.soundLayers[0].volume=1;
  original.soundLayers.pop();
  assert.equal(history.push({settings:original,segments:[]}),true);
  original.soundLayers[0].name='changed externally';
  const undone=history.undo()!;
  assert.deepEqual(undone.settings,settings());
  undone.settings.soundLayers!.splice(0);
  assert.deepEqual(history.current().settings.soundLayers,layers());
  const redone=history.redo()!;
  assert.deepEqual(redone.settings.soundLayers,[{...layers()[0],volume:1},layers()[1]]);
  redone.settings.soundLayers![1].name='changed externally';
  assert.equal(history.current().settings.soundLayers![1].name,'FX');
});

test('a start typed for a laid-over sound always stays within what the history and a project can keep',()=>{
  for(const [typed,montage,kept] of [[350,400,300],[310,330,300],[20,12,12],[-4,60,0],[7.5,60,7.5]]){
    const start=layerStart(typed,montage),typedLayers=[{...layers()[0],start}],state={segments:[],settings:{...settings(),soundLayers:typedLayers}};
    assert.equal(start,kept);
    assert.deepEqual(createEditHistory(state).current().settings.soundLayers,typedLayers);
    assert.deepEqual(parseProject(serializeProject([],[],state.settings,null)).settings.soundLayers,typedLayers);
  }
});
