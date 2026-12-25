import assert from 'node:assert/strict';
import test from 'node:test';
import {CURRENT_SUBTITLE_MODEL,mapSubtitleWords,parseVoiceSubtitles,subtitleAt} from '../src/subtitles';
import {DEFAULT_SETTINGS,parseProject,serializeProject} from '../src/project';
import {createEditHistory} from '../src/edit-history';
const words=[{start:0,end:.5,text:'раз'},{start:1,end:1.5,text:'два'},{start:2,end:3,text:'три'}];
const track={soundId:'sound-'+'a'.repeat(64),words};

test('offset, silence and a cut through a word use the same half-open audio clock',()=>{
  const out=mapSubtitleWords(words,[{start:.25,duration:.5},{start:2.5,duration:.5}]);
  assert.deepEqual(out,[{start:0,end:.25,text:'раз'},{start:.5,end:1,text:'три'}]);
  assert.deepEqual([-.1,0,.249,.25,.499,.5,1,10].map(t=>subtitleAt(out,t)),['','раз','раз','','','три','','']);
  assert.deepEqual(mapSubtitleWords(words,[]),[]);
});
test('captioned projects and undo retain original word times and exact sound identity',()=>{
  const settings={...DEFAULT_SETTINGS,voiceSubtitles:track};
  assert.deepEqual(parseProject(serializeProject([],[],settings,'voice')).settings.voiceSubtitles,track);
  const history=createEditHistory({settings,segments:[]});history.push({settings:DEFAULT_SETTINGS,segments:[]});
  const restored=history.undo()!.settings.voiceSubtitles!;
  assert.deepEqual(restored,track);assert.notEqual(restored.words[0],words[0]);
});
test('legacy captions stay editable and regenerated captions keep their model across restore and undo',()=>{
  assert.equal(parseVoiceSubtitles(track).model,undefined);
  const current={...track,model:CURRENT_SUBTITLE_MODEL}, settings={...DEFAULT_SETTINGS,voiceSubtitles:current};
  const restored=parseProject(serializeProject([],[],settings,'voice')).settings;
  assert.deepEqual(restored.voiceSubtitles,current);
  const history=createEditHistory({settings:restored,segments:[]});history.push({settings:DEFAULT_SETTINGS,segments:[]});
  assert.deepEqual(history.undo()?.settings.voiceSubtitles,current);
});
test('project import rejects malformed timings and multiline text',()=>{
  for(const bad of [{...track,soundId:'other'}, {...track,words:[]},...[[1,1,'раз'],[-1,2,'раз'],[0,1,'два\nслова'],[0,Infinity,'раз']].map(([start,end,text])=>({...track,words:[{start,end,text}]})),{...track,words:[words[1],words[0]]}])assert.throws(()=>parseVoiceSubtitles(bad));
});
