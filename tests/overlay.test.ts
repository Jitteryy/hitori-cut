import test from 'node:test';
import assert from 'node:assert/strict';
import {createEditHistory} from '../src/edit-history';
import {isLivePreviewPatch} from '../src/editor-ui';
import {titleAccent} from '../src/intro-title';
import {counterAt,DEFAULT_KILL_COUNTER,killTimes,parseKillCounter,parseKills} from '../src/kill-counter';
import {DEFAULT_OUTRO,OUTRO_STILL,outroPlace,parseOutro,splitHeading} from '../src/outro';
import {overlayAt,overlayKey,overlayStrip,overlayVisible,planOverlay,type Overlay} from '../src/overlay';
import {DEFAULT_SETTINGS,parseProject,serializeProject,sourceKey} from '../src/project';
import {buildClipCommand,validateExportRequest} from '../src/render';
import {overlayRuns} from '../src/subtitle-export';
import {pairWords,parseCaptionStyle,subtitlePoseAt,type SubtitleWord} from '../src/subtitles';

const piece=(start:number,duration:number,kills?:number[])=>({start,duration,...(kills?{kills}:{})});
const heavy={enabled:true,text:'Минус 9\nза 18 секунд',y:.27,look:'heavy' as const};

test('kills are counted on the clock of the finished video, each of them once',()=>{
  assert.deepEqual(killTimes([piece(10,2,[11]),piece(30,3,[30.5,32]),piece(5,2)]),[1,2.5,4]);
  assert.deepEqual(killTimes([piece(10,2,[9.9,12,12.4])]),[],'cut away together with the picture');
  // The person splits a piece: both halves carry the same marks.
  const whole=killTimes([piece(10,4,[11,12,13.5])]);
  assert.deepEqual(killTimes([piece(10,2,[11,12,13.5]),piece(12,2,[11,12,13.5])]),whole);
  assert.deepEqual(killTimes([piece(12,2,[11,12,13.5]),piece(10,2,[11,12,13.5])]),[0,1.5,3],'moved pieces keep their order on the screen');
});
test('the counter appears with the first kill, jumps at every next one and then stands still',()=>{
  const times=[1.4,4,4.1];
  assert.equal(counterAt(times,1.39).count,0);assert.equal(counterAt([],5).count,0);
  assert.deepEqual([1.4,3.99,4,4.1,18].map(t=>counterAt(times,t).count),[1,1,2,3,3]);
  assert.ok(counterAt(times,1.4).alpha<1&&counterAt(times,1.4).alpha>0);assert.equal(counterAt(times,1.7).alpha,1);assert.equal(counterAt(times,4).alpha,1);
  assert.ok(counterAt(times,4.15).phase>0);assert.equal(counterAt(times,3).phase,0);
  // Every frame of the last second is the same picture for the encoder.
  assert.equal(new Set(Array.from({length:60},(_,i)=>JSON.stringify(counterAt(times,17+i/60)))).size,1);
});
test('damaged marks, counter and invitation never enter a project',()=>{
  assert.deepEqual(parseKills([1,2.5]),[1,2.5]);
  for(const bad of [null,'1',[-1],[NaN],['1'],[302],Array(41).fill(1)])assert.throws(()=>parseKills(bad));
  assert.deepEqual(parseKillCounter({y:.1,extra:1}),{y:.1});for(const bad of [null,{},{y:'1'},{y:.01},{y:1}])assert.throws(()=>parseKillCounter(bad));
  assert.deepEqual(parseOutro({...DEFAULT_OUTRO,extra:1}),DEFAULT_OUTRO);assert.equal(parseOutro({...DEFAULT_OUTRO,note:''}).note,'');
  for(const bad of [null,5,{},{...DEFAULT_OUTRO,seconds:.5},{...DEFAULT_OUTRO,seconds:60},{...DEFAULT_OUTRO,seconds:NaN},{...DEFAULT_OUTRO,heading:'х'.repeat(41)},{...DEFAULT_OUTRO,name:'a\nb'},{...DEFAULT_OUTRO,button:1},{...DEFAULT_OUTRO,link:undefined}])assert.throws(()=>parseOutro(bad),/призыв/);
});

test('nothing is drawn unless it was asked for, and an empty counter is no counter',()=>{
  const none={introTitle:{enabled:true,text:'Простая надпись'}};
  assert.equal(planOverlay(none,[piece(0,5,[1])],5),null,'the plain title has its own layer, marks alone show nothing');
  assert.equal(planOverlay({killCounter:DEFAULT_KILL_COUNTER},[piece(0,5)],5),null);
  assert.equal(planOverlay({introTitle:{...heavy,enabled:false}},[],5),null);
  const all=planOverlay({introTitle:heavy,killCounter:DEFAULT_KILL_COUNTER,outro:DEFAULT_OUTRO},[piece(0,5,[1]),piece(9,5,[10])],10)!;
  assert.deepEqual([all.title?.text,all.counter?.times,all.outro?.from],[heavy.text,[1,6],10-DEFAULT_OUTRO.seconds]);
  assert.equal(planOverlay({outro:DEFAULT_OUTRO},[],1)?.outro?.from,0,'a video shorter than the invitation');
});
test('the title is on the very first frame, the invitation comes at the end and never with the title',()=>{
  const plan:Overlay={title:{text:'Т',y:.27},counter:{times:[1,6],y:.1},outro:{from:16,look:DEFAULT_OUTRO}};
  assert.equal(overlayAt(plan,0).title,1);assert.ok(overlayAt(plan,0).scale<1);assert.equal(overlayAt(plan,.5).scale,1);
  assert.equal(overlayAt(plan,2).title,0);assert.equal(overlayAt(plan,2.5).title,0);
  assert.equal(overlayAt(plan,15.98).outro,-1);assert.ok(Math.abs(overlayAt(plan,16.5).outro-.5)<1e-6);assert.equal(overlayAt(plan,18.4).outro,OUTRO_STILL);
  assert.equal(overlayAt(plan,17).counter.count,2,'the count stays above the invitation');
  assert.equal(overlayVisible(overlayAt(plan,10)),true);assert.equal(overlayVisible(overlayAt({title:plan.title},10)),false);
  const short:Overlay={title:{text:'Т'},outro:{from:.6,look:DEFAULT_OUTRO}};
  assert.ok(overlayAt(short,.5).title>0);assert.equal(overlayAt(short,.7).title,0);
});
test('equal frames become one picture, and the pictures cover every frame of every piece without a gap',()=>{
  const plan:Overlay={title:{text:'Т',y:.27},counter:{times:[1,6,6.4],y:.1},outro:{from:16.06,look:DEFAULT_OUTRO}},painter={at:(t:number)=>overlayAt(plan,t)};
  for(const fps of [30,48,60]){
    const total=Math.round(18.47*fps),cut=Math.round(7.3*fps),runs=overlayRuns(painter,0,total,fps);
    runs.forEach((run,i)=>{assert.equal(run.start,i?runs[i-1].end:0);assert.ok(run.end>run.start);if(i)assert.notEqual(overlayKey(run.pose),overlayKey(runs[i-1].pose));});
    assert.equal(runs.at(-1)!.end,total);
    // The clock of the whole video goes on across a cut.
    const joined=[...overlayRuns(painter,0,cut,fps).map(r=>r.start),...overlayRuns(painter,cut,total-cut,fps).map(r=>r.start+cut)];
    for(const run of runs)assert.ok(joined.includes(run.start));
    assert.ok(new Set(runs.map(r=>overlayKey(r.pose))).size<fps*4,'few enough pictures for the slower exporter');
  }
});
test('the layer has every part inside its rows and leaves the middle of an upright picture free',()=>{
  const all:Overlay={title:{text:'Т',y:.27},counter:{times:[1],y:.1},outro:{from:16,look:DEFAULT_OUTRO}};
  for(const [w,h] of [[1080,1920],[720,1280],[1920,1080],[1280,720]]){
    const {y,height}=overlayStrip(all,w,h),{bottom}=outroPlace(w,h);
    assert.ok(y>=0&&y%2===0&&height%2===0&&y+height<=h);assert.ok(y+height>=Math.min(h,bottom)-1);
    if(h>w)assert.ok(bottom/h<.475,'the crosshair is in the middle');
  }
  const counter=overlayStrip({counter:all.counter},1080,1920);assert.ok(counter.y<=192-60&&counter.y+counter.height>=192+60&&counter.height<200);
});

test('the colour goes to the number or to the point of the phrase',()=>{
  const told=(text:string)=>{const lines=text.split('\n');return titleAccent(lines).map(p=>lines[p.line].slice(p.from,p.to)).join('|');};
  assert.equal(told('Минус 9\nза 18 секунд'),'9');assert.equal(told('Считай вместе\nсо мной: 5 киллов'),'5 киллов');
  assert.equal(told('Прятаться уже\nпоздно, ребята'),'поздно');assert.equal(told('Стены тут\nничего не решают'),'не решают');
  assert.equal(told('Играем в прятки,\nя вожу'),'я вожу');assert.equal(told('Кто последний\nв метро?'),'метро');assert.equal(told('Метро'),'');assert.equal(told(''),'');
  assert.deepEqual(['Хочешь так же?','Надоело умирать?','Теперь твоя очередь','Попробуешь?'].map(splitHeading),[['Хочешь','так же?'],['Надоело','умирать?'],['Теперь твоя','очередь'],['','Попробуешь?']]);
});

const w=(text:string,start:number,end:number,accent?:true):SubtitleWord=>({text,start,end,...(accent?{accent}:{})});
test('a short word shares the screen with the next one, but only when nothing gets lost',()=>{
  const words=[w('с',0,.1),w('читами',.1,.6,true),w('и',.6,.7),w('преодолеешь',.7,1.2),w('на',1.2,1.3),w('самоубийственном',1.3,2),w('в',3,3.1),w('метро',3.3,3.7),w('чем',4,4.4),w('крыс',4.4,4.8)];
  const shown=pairWords(words);
  assert.deepEqual(shown.map(v=>v.text),['с читами','и преодолеешь','на','самоубийственном','в','метро','чем','крыс'],'too long, a pause, and a word that is not short');
  assert.deepEqual(shown[0],{start:0,end:.6,text:'с читами',accent:true});assert.equal(words[0].text,'с','the stored words do not change');assert.equal(pairWords(words),shown);
  assert.equal(subtitlePoseAt(words,.05,{y:.75}).text,'с');assert.equal(subtitlePoseAt(words,.05,{y:.75,pairs:true}).text,'с читами');assert.equal(subtitlePoseAt(words,.05).text,'с');
  for(const v of shown)assert.ok(words.some(x=>x.start===v.start)&&words.some(x=>x.end===v.end));
  assert.deepEqual(parseCaptionStyle({y:.7}),{y:.7});assert.deepEqual(parseCaptionStyle({y:.7,pairs:true}),{y:.7,pairs:true});assert.throws(()=>parseCaptionStyle({y:.7,pairs:'yes'}));
});
test('no pair is made of the end of one phrase and the beginning of the next',()=>{
  const row=(...said:[text:string,seconds:number][])=>{let at=0;return pairWords(said.map(([text,seconds])=>w(text,at,at+=seconds))).map(v=>v.text);};
  assert.deepEqual(row(['снял',.3],['бы',.12],['балл',.4]),['снял бы','балл']);assert.deepEqual(row(['хочешь',.3],['так',.2],['же',.14],['ссылка',.4],['в',.08],['описании',.5]),['хочешь','так же','ссылка','в описании']);
  assert.deepEqual(row(['хочешь',.3],['так',.17],['же?',.3],['телеграм',.4]),['хочешь','так же?','телеграм']);
  // The pause after the last word of a phrase is a part of it by now.
  assert.deepEqual(row(['играть',.4],['как',.2],['я',.34],['заходи',.4]),['играть','как я','заходи']);assert.deepEqual(row(['сюрприз',.4],['это',.3],['я',.3],['спорим',.4]),['сюрприз','это я','спорим']);
  assert.deepEqual(row(['когда',.3],['я',.1],['вижу',.3]),['когда','я вижу'],'without a pause it begins what comes');assert.deepEqual(row(['вижу',.3],['и',.35],['забираю',.4]),['вижу','и забираю'],'nobody ends with «и»');
  assert.deepEqual(row(['самоубийственном',.6],['же',.2],['метро',.4]),['самоубийственном','же','метро'],'too long for one line');
});

const file=new File(['demo'],'clip.mp4',{lastModified:123}),id=sourceKey(file);
const source={id,file,url:'blob:x',name:file.name,duration:60,width:1920,height:1080,candidates:[],analyzed:true,audioAvailable:true};
const segments=[{id:'a',sourceId:id,start:5,duration:6,score:1,reason:'manual' as const,kills:[6.2,9]},{id:'b',sourceId:id,start:20,duration:6,score:1,reason:'manual' as const}];
const settings={...DEFAULT_SETTINGS,videoCuts:true,introTitle:heavy,captions:{y:.75,pairs:true as const},killCounter:{y:.1},outro:{...DEFAULT_OUTRO,heading:'Надоело умирать?'}};
test('the look is kept in the project and in every step back, and old projects stay as they were',()=>{
  const saved=serializeProject([source],segments,settings,null),again=parseProject(saved);
  assert.deepEqual(again.segments,segments);assert.deepEqual(again.settings,settings);
  for(const mutate of [(p:any)=>p.segments[0].kills=['6'],(p:any)=>p.settings.killCounter={},(p:any)=>p.settings.outro={seconds:2},(p:any)=>p.settings.introTitle.look='neon',(p:any)=>p.settings.captions.pairs=1]){const p=JSON.parse(saved);mutate(p);assert.throws(()=>parseProject(JSON.stringify(p)));}
  const old=JSON.parse(saved);for(const key of ['killCounter','outro'])delete old.settings[key];delete old.settings.introTitle.look;delete old.settings.captions.pairs;delete old.segments[0].kills;
  const plain=parseProject(JSON.stringify(old));assert.equal(planOverlay(plain.settings,plain.segments,12),null);assert.deepEqual(plain.settings.captions,{y:.75});
  const history=createEditHistory({segments,settings});
  history.push({segments:[{...segments[0],kills:[9]},segments[1]],settings:{...settings,outro:undefined,killCounter:undefined}});
  const back=history.undo()!;assert.deepEqual(back.segments,segments);assert.deepEqual(back.settings,settings);assert.notEqual(back.segments[0].kills,segments[0].kills);
  assert.equal(history.redo()!.settings.outro,undefined);
  assert.equal(isLivePreviewPatch({outro:DEFAULT_OUTRO}),true);assert.equal(isLivePreviewPatch({killCounter:undefined}),true);
});
test('the exporter refuses a damaged look before any work starts',()=>{
  const request={sources:[source],segments,music:null,settings};
  assert.equal(validateExportRequest(request as never).duration,12);
  for(const change of [{killCounter:{y:5}},{outro:{...DEFAULT_OUTRO,seconds:99}},{introTitle:{...heavy,look:'neon'}}])assert.throws(()=>validateExportRequest({...request,settings:{...settings,...change}} as never));
  assert.throws(()=>validateExportRequest({...request,segments:[{...segments[0],kills:[-5]},segments[1]]} as never));
});
test('in the slower exporter the invitation lies over the logo and under the captions',()=>{
  const base={inputPath:'in',outputPath:'out.mkv',segment:segments[0],settings:{...DEFAULT_SETTINGS,fps:30 as const,logoOpacity:.45},frames:60,logoPath:'logo.png'};
  const graph=(extra:object)=>{const args=buildClipCommand({hasAudio:true,...base,...extra});return {text:args[args.indexOf('-filter_complex')+1],inputs:args.flatMap((a,i)=>a==='-i'?[args[i+1]]:[])};};
  const both=graph({overlayLayer:{path:'overlay.txt',y:100,upscale:{width:1080,height:800}},subtitleLayer:{path:'subs.txt',y:1300}});
  assert.deepEqual(both.inputs,['in','logo.png','overlay.txt','subs.txt']);
  assert.match(both.text,/\[2:v:0\]scale=1080:800:flags=bicubic\[top\];\[beforeTop\]\[top\]overlay=0:100/);assert.match(both.text,/\[beforeSubs\]\[3:v:0\]overlay=0:1300/);
  assert.ok(both.text.indexOf('[brand]overlay')<both.text.indexOf('[beforeTop][top]')&&both.text.indexOf('[beforeTop][top]')<both.text.indexOf('[beforeSubs][3'));
  const silent=graph({hasAudio:false,introLayer:{firstFrame:0,path:'intro.png'},overlayLayer:{path:'overlay.txt',y:0},subtitleLayer:{path:'subs.txt',y:1300}});
  assert.match(silent.text,/\[beforeTop\]\[4:v:0\]overlay=0:0/);assert.match(silent.text,/\[beforeSubs\]\[5:v:0\]overlay=0:1300/);
  const alone=graph({subtitleLayer:{path:'subs.txt',y:1300}});assert.match(alone.text,/\[beforeSubs\]\[2:v:0\]overlay=0:1300/);assert.doesNotMatch(alone.text,/\[beforeTop\]|\[top\]/);
});
