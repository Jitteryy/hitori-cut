import assert from 'node:assert/strict';
import test from 'node:test';
import {activeIntroText,introTitleOpacity,introTitleStrip,MAX_INTRO_TITLE_LENGTH,wrapIntroTitle} from '../src/intro-title';
import {DEFAULT_SETTINGS,parseProject,serializeProject} from '../src/project';
import {createEditHistory} from '../src/edit-history';
import {buildClipCommand,buildFinalCommand} from '../src/render';

test('intro is optional and fades out in the last half second on the output clock',()=>{
  assert.equal(activeIntroText(), '');
  assert.equal(activeIntroText({enabled:false,text:'Сохранённый текст'}),'');
  assert.equal(activeIntroText({enabled:true,text:'  \n '}),'');
  assert.equal(introTitleOpacity(-.1),0);
  assert.equal(introTitleOpacity(0),1);
  assert.equal(introTitleOpacity(1.5),1);
  assert.equal(introTitleOpacity(1.75),.5);
  assert.equal(introTitleOpacity(2),0);
  assert.equal(introTitleOpacity(5),0);
});

test('multiline titles wrap without splitting emoji graphemes',()=>{
  const emoji='👩‍💻';
  assert.deepEqual(wrapIntroTitle(`А Б В\r\n\r${emoji}${emoji}`,5,line=>line.length),['А Б В','',emoji,emoji]);
  for(const height of [720,1080,1280,1920]){
    const strip=introTitleStrip(height);
    assert.equal(strip.y%2,0);
    assert.equal(strip.y+strip.height/2,height/2);
  }
});

test('project and history retain text even while turned off',()=>{
  const title={enabled:true,text:'  Старт!\nВторая строка 🎮 & 100%  '};
  const settings={...DEFAULT_SETTINGS,introTitle:title};
  const history=createEditHistory({segments:[],settings});
  history.push({segments:[],settings:{...settings,introTitle:{...title,enabled:false}}});
  assert.deepEqual(history.undo()?.settings.introTitle,title);
  const disabled=history.redo()!.settings;
  assert.deepEqual(parseProject(serializeProject([],[],disabled,null)).settings.introTitle,{...title,enabled:false});
  assert.equal(activeIntroText(title),'Старт!\nВторая строка 🎮 & 100%');
  for(const invalid of [null,{enabled:1,text:'Hi'},{enabled:false,text:'x'.repeat(MAX_INTRO_TITLE_LENGTH+1)}]){
    const project=JSON.parse(serializeProject([],[],DEFAULT_SETTINGS,null));
    project.settings.introTitle=invalid;
    assert.throws(()=>parseProject(JSON.stringify(project)),/надпись/);
  }
});

test('software intro layer continues the fade across cuts and does not displace subtitles',()=>{
  const args=buildClipCommand({inputPath:'source',outputPath:'clip.mkv',segment:{id:'s',sourceId:'v',start:7,duration:2,score:0,reason:'manual'},
    settings:{...DEFAULT_SETTINGS,fps:30,logoOpacity:.45},frames:60,hasAudio:false,logoPath:'logo.png',
    introLayer:{firstFrame:52,path:'intro.png'},subtitleLayer:{path:'subs.txt',y:800}});
  const graph=args[args.indexOf('-filter_complex')+1];
  assert.match(graph,/\[3:v:0\]format=rgba,fade=t=out:s=45:n=15:alpha=1,trim=start_frame=52:end_frame=60/);
  assert.match(graph,/\[beforeSubs\]\[4:v:0\]overlay=0:800/);
});

test('the Douyin profile applies intro after speed, crop and fade-in to preserve two final seconds',()=>{
  const args=buildFinalCommand({listPath:'cuts',outputPath:'final.mp4',musicPath:'music',soundLayers:[{path:'fx',start:0,volume:.5}],duration:3,
    settings:{...DEFAULT_SETTINGS,douyinExport:true},introLayer:{firstFrame:0,path:'intro.png'}});
  const graph=args[args.indexOf('-filter_complex')+1];
  assert.match(graph,/fade=t=in:st=0:d=0\.3\[beforeIntro\];\[3:v:0\]format=rgba,fade=t=out:s=90:n=30:alpha=1,trim=start_frame=0:end_frame=120/);
});
