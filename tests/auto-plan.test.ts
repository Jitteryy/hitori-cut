import test from 'node:test';
import assert from 'node:assert/strict';
import {exportRequest,gameVolume,outputFps,reelSeconds,reelSettings,type Voice} from '../src/auto/assemble';
import {steadyWords,suggestAccents,tidyWords} from '../src/auto/captions';
import type {FightEvent,FightKind} from '../src/auto/events';
import {chooseLook} from '../src/auto/layout';
import {confirmed,DEFAULT_TASTE,differs,DRAFT_TASTES,findScenes,planEdits,shortage,type Footage} from '../src/auto/plan';
import type {Scan} from '../src/auto/scan';
import {validateEditedVideo} from '../src/full-video';
import {BUILT_IN_PHRASES,chooseTitle,parsePhrases,phraseFits,plural,titleLines,type Observed} from '../src/auto/titles';
import {PUNCH_SECONDS,pictureStyle,pictureWindow,punchScale} from '../src/picture';
import {parseProject,serializeProject,sourceKey} from '../src/project';
import {buildFinalCommand,buildVideoFilter,validateExportRequest} from '../src/render';
import {brandGeometry} from '../src/branding';

const event=(result:number,kind:FightKind='elimination',extra:Partial<FightEvent>={}):FightEvent=>({id:`${kind}-${result}`,sourceId:'a',kind,start:result-1.4,action:result-.3,result,end:result+1.5,confidence:kind==='action'?.4:.9,evidence:['reward','notice'],own:true,area:{left:.4,top:.7,right:.6,bottom:.76},...extra});
const footage=(events:FightEvent[],extra:Partial<Footage>={}):Footage=>({sourceId:'a',duration:60,events,shots:[{start:0,end:60}],...extra});
const LENGTH=18.4667;
const eight=footage([4,10,16,22,28,34,40,46].map(t=>event(t)));

test('the edit fills the voice to the frame, pays off at once and shows no moment twice',()=>{
  for(const fps of [30,60] as const){
    const edits=planEdits([eight],LENGTH,fps);
    assert.ok(edits.length);
    for(const edit of edits){
      const frames=edit.segments.map(s=>s.duration*fps);
      assert.ok(frames.every(n=>Math.abs(n-Math.round(n))<1e-6));
      assert.equal(Math.round(frames.reduce((a,b)=>a+b,0)),Math.round(LENGTH*fps));
      assert.ok(edit.payoff<=1.5&&edit.payoff>=.6);
      const order=[...edit.segments].sort((a,b)=>a.start-b.start);
      order.forEach((s,i)=>assert.ok(!i||s.start>=order[i-1].start+order[i-1].duration-1e-6,'overlap'));
      // Every piece contains its own result with something before and after it.
      edit.segments.forEach((s,i)=>{const {first,last}=edit.scenes[i];assert.ok(first-s.start>=.55&&s.start+s.duration-last>=.28);});
    }
    assert.ok(edits[0].segments.length>=4&&edits[0].segments.length<=9);
  }
});
test('whatever the pauses between the fights are, the timeline accepts every edit and no result is seen twice',()=>{
  // A small repeatable generator: crowded and empty recordings, squad results, transitions, one or two files, both frame rates.
  let seed=20261224;const random=()=>{seed=Math.imul(seed^seed>>>15,1|seed)+0x6d2b79f5|0;return ((seed^seed>>>14)>>>0)/4294967296;};
  let made=0,close=0,glitches=0,before=0;
  for(let round=0;round<700;round++){
    const files=Array.from({length:random()<.8?1:2},(_,n):Footage=>{
      const duration=12+random()*50,busy=.5+random()*6,events:FightEvent[]=[];
      for(let t=random()*3;t<duration;t+=.35+random()*busy)events.push(event(t,(['elimination','elimination','knock','action'] as const)[Math.floor(random()*4)],{sourceId:`file${n}`,own:random()<.85,confidence:.3+random()*.7,start:t-random()*3,action:t-random()*.8}));
      const cut=random()<.4?duration*random():0,jumps:number[]=[];
      for(let t=random()*2;t<duration;t+=.6+random()*5)jumps.push(t);
      return {sourceId:`file${n}`,duration,events,jumps,shots:cut>1&&cut<duration-1?[{start:0,end:cut},{start:cut+.2,end:duration}]:[{start:0,end:duration}]};
    });
    const sources=files.map(f=>({id:f.sourceId,duration:f.duration})),fps=random()<.5?30:60 as const;
    // The first or the last picture of a piece must not be a scrap of another one.
    const scraps=(edit:{segments:{sourceId:string;start:number;duration:number}[]})=>edit.segments.reduce((sum,s)=>sum+files.find(f=>f.sourceId===s.sourceId)!.jumps!.filter(j=>j>s.start+.002&&j<s.start+.26||j<s.start+s.duration-.002&&j>s.start+s.duration-.26).length,0);
    for(const edit of planEdits(files.map(f=>({...f,jumps:[]})),LENGTH,fps,DEFAULT_TASTE,1))before+=scraps(edit);
    for(const edit of planEdits(files,LENGTH,fps,DEFAULT_TASTE,1))glitches+=scraps(edit);
    for(const taste of [DEFAULT_TASTE,...DRAFT_TASTES])for(const edit of planEdits(files,LENGTH,fps,taste,3)){
      made++;
      assert.equal(validateEditedVideo(sources,edit.segments),null,`round ${round}`);
      assert.equal(Math.round(edit.segments.reduce((sum,s)=>sum+s.duration*fps,0)),Math.round(LENGTH*fps));
      for(const f of files)for(const e of f.events){const seen=edit.segments.filter(s=>s.sourceId===f.sourceId&&e.result>s.start&&e.result<s.start+s.duration).length;assert.ok(seen<=1);if(seen)close++;}
      edit.scenes.forEach((scene,i)=>{const s=edit.segments[i];assert.ok(scene.events.every(e=>e.result>s.start+.5&&e.result<s.start+s.duration-.25),`round ${round}: a result at the very edge`);});
    }
  }
  assert.ok(made>1000&&close>made);assert.ok(before>150&&glitches<before*.3,`${glitches} of ${before} scraps are left`);
});
test('a scope or a cut right at the edge of a piece moves the edge, and the length stays the same',()=>{
  const plain=planEdits([eight],LENGTH,60)[0],ends=plain.segments.map(s=>s.start+s.duration);
  // The whole picture changes 0.1 s before the end of the second piece and 0.15 s after the beginning of the third.
  const jumps=[ends[1]-.1,plain.segments[2].start+.15],edit=planEdits([{...eight,jumps}],LENGTH,60)[0];
  assert.deepEqual(edit.scenes.map(s=>s.key),plain.scenes.map(s=>s.key));
  for(const s of edit.segments)for(const j of jumps)assert.ok(!(j>s.start&&j<s.start+.28||j<s.start+s.duration&&j>s.start+s.duration-.28),`${j} in ${s.start}-${s.start+s.duration}`);
  assert.equal(Math.round(edit.segments.reduce((sum,s)=>sum+s.duration*60,0)),Math.round(LENGTH*60));
  assert.ok(edit.payoff<=1.5);
  edit.segments.forEach((s,i)=>assert.ok(Math.abs(s.start-plain.segments[i].start)<.6,'a small move'));
});
test('two kills in a row stay one scene, the result before it is not shown again',()=>{
  const scenes=findScenes(footage([event(5),event(6.5),event(8.2),event(20)]));
  assert.deepEqual(scenes.map(s=>s.events.length),[3,1]);
  const close=findScenes(footage([event(5),event(9)]));
  assert.ok(9-close[1].lead>=5.4);
  // A kill of a squad mate in between splits the scene and ends the first one.
  const split=findScenes(footage([event(5),event(6,'knock',{own:false}),event(7.2)]));
  assert.deepEqual(split.map(s=>s.events.length),[1,1]);assert.ok(5+split[0].tail<6);
});
test('squad results, cut-off results and foreign transitions never enter an edit',()=>{
  const shots=[{start:0,end:9.8},{start:10,end:24},{start:24.3,end:60}];
  const scenes=findScenes(footage([event(5,'elimination',{own:false}),event(10.2),event(15),event(24.05),event(30)],{shots}));
  assert.deepEqual(scenes.map(s=>s.first),[15,30]);
  for(const s of scenes){const shot=shots.find(r=>s.first>r.start&&s.first<r.end)!;assert.ok(s.first-s.lead>=shot.start&&s.last+s.tail<=shot.end);}
});
test('noise without a notice gives nothing by itself and is counted as a guess in a draft',()=>{
  const noise=footage([6,14,22,30,38,46].map(t=>event(t,'action')));
  assert.deepEqual(planEdits([noise],LENGTH,30),[]);
  assert.deepEqual(DRAFT_TASTES.slice(0,2).flatMap(taste=>planEdits([noise],LENGTH,30,taste)),[]);
  const draft=planEdits([noise],LENGTH,30,DRAFT_TASTES[2])[0];
  assert.equal(draft.eliminations,0);assert.equal(draft.guesses,draft.segments.length);assert.ok(draft.segments.every(s=>!s.punch));
});
test('too little footage is refused with numbers instead of being stretched',()=>{
  const little=footage([event(5),event(12)]);
  assert.deepEqual(planEdits([little],LENGTH,30),[]);
  const {events,seconds}=shortage([little],DRAFT_TASTES[1]);
  assert.equal(events,2);assert.ok(seconds>5&&seconds<LENGTH+1);
  assert.deepEqual(planEdits([footage([])],LENGTH,30,DRAFT_TASTES[3]),[]);
  // Three far apart kills are a slow draft, not a normal edit.
  const slow=footage([event(8),event(24),event(40)]);
  assert.deepEqual(planEdits([slow],LENGTH,30),[]);
  assert.equal(planEdits([slow],LENGTH,30,DRAFT_TASTES[0]).length+planEdits([slow],LENGTH,30,DRAFT_TASTES[1]).length>0,true);
});
test('another version opens differently and changes the selection, otherwise there is none',()=>{
  const edits=planEdits([eight],LENGTH,30,DEFAULT_TASTE,24);
  assert.ok(edits.length>=3);
  for(const [i,a] of edits.entries())for(const b of edits.slice(i+1)){
    assert.notEqual(a.scenes[0].key,b.scenes[0].key);
    const known=new Set(a.scenes.map(s=>s.key)),shared=b.scenes.filter(s=>known.has(s.key)).length;
    assert.ok(shared<=.75*(a.scenes.length+b.scenes.length-shared));
  }
  const scene=(key:string)=>({key});
  assert.equal(differs(['1','2','3','4'].map(scene),['2','1','3','4'].map(scene)),false,'only the order changed');
  assert.equal(differs(['1','2','3','4'].map(scene),['1','5','6','7'].map(scene)),false,'the same opening');
  assert.equal(differs(['1','2','3','4'].map(scene),['2','5','3','6'].map(scene)),true);
  // Six kills are just enough for the voice: every other set would be too short.
  assert.equal(planEdits([footage([4,8,12,16,20,24].map(t=>event(t)),{duration:26,shots:[{start:0,end:26}]})],LENGTH,30,DEFAULT_TASTE,24).length,1);
});
test('the strongest remaining scene closes the video with one small push',()=>{
  const list=[event(5),event(11,'knock'),event(17),event(23),event(24.5),event(26),event(32),event(38,'knock'),event(44)];
  const edit=planEdits([footage(list)],LENGTH,60)[0],last=edit.scenes[edit.scenes.length-1],middle=edit.scenes.slice(1,-1);
  assert.ok(middle.every(s=>s.strength<=last.strength+1e-9));
  const pushed=edit.segments.filter(s=>s.punch);
  assert.equal(pushed.length,1);assert.equal(pushed[0],edit.segments[edit.segments.length-1]);
  assert.ok(pushed[0].punch!.at>pushed[0].start&&pushed[0].punch!.at<pushed[0].start+pushed[0].duration);
  assert.ok(planEdits([footage(list)],LENGTH,60,{...DEFAULT_TASTE,punch:false})[0].segments.every(s=>!s.punch));
  assert.ok(planEdits([footage(list)],LENGTH,60,{...DEFAULT_TASTE,knocks:false}).every(e=>e.knocks===0));
});
test('only what the game confirmed is counted aloud',()=>{
  assert.equal(confirmed(event(1)),true);
  assert.equal(confirmed(event(1,'elimination',{confidence:.74})),false);
  assert.equal(confirmed(event(1,'knock')),false);
});

const seen=(extra:Partial<Observed>={}):Observed=>({eliminations:5,exact:true,double:false,knocks:0,seconds:18.47,metro:true,overlay:true,...extra});
test('titles say only what the edit shows and do not repeat',()=>{
  assert.equal(phraseFits('Парой пришли, парой легли',seen()),false);
  assert.equal(phraseFits('Минус {число} за {секунды}',seen({eliminations:3})),false);
  assert.equal(phraseFits('Сначала нок, потом вопросы',seen()),false);
  assert.equal(phraseFits('Стены тут ничего не решают',seen({overlay:false})),false);
  const used:string[]=[];
  for(let i=0;i<12;i++){const {phrase,title}=chooseTitle(BUILT_IN_PHRASES,seen(),used,i);assert.ok(!used.includes(phrase));assert.ok(!/[{}]/.test(title));used.push(phrase);}
  assert.equal(chooseTitle(['Минус {число} за {секунды}'],seen(),[]).title,'Минус 5 за 18 секунд');
  assert.equal(chooseTitle(['Считай: {киллы}'],seen({eliminations:3}),[]).title,'Считай: 3 килла');
  // Viewers count along: with a doubtful kill in the video no number is named, not even in the person's own line.
  for(const text of ['Минус {число} за {секунды}','Считай вместе со мной: {киллы}','Моих тут {число}'])assert.deepEqual([phraseFits(text,seen()),phraseFits(text,seen({exact:false}))],[true,false]);
  // Nothing fits: a neutral question instead of an untrue claim.
  assert.ok(!/\d/.test(chooseTitle(['Минус {число} за {секунды}'],seen({eliminations:0}),[]).title));
  assert.deepEqual([1,2,5,11,21].map(n=>plural(n,'килл','килла','киллов')),['килл','килла','киллов','киллов','килл']);
  for(const text of BUILT_IN_PHRASES){const n=text.replace(/\{\S+?\}/g,'7 киллов').split(/\s+/).length;assert.ok(n>=3&&n<=6,text);}
});
test('the person\'s own list is cleaned, and an empty one returns the original',()=>{
  assert.deepEqual(parsePhrases('  Раз два три \n\nраз два три\nДругая   строка '),['Раз два три','Другая строка']);
  assert.deepEqual(parsePhrases(' \n '),[...BUILT_IN_PHRASES]);
});
test('a long title breaks into even lines and never after a short word',()=>{
  assert.equal(titleLines('Считай вместе со мной: 5 киллов'),'Считай вместе\nсо мной: 5 киллов');
  assert.equal(titleLines('Как тут вообще выжить?'),'Как тут вообще выжить?');
  for(const text of BUILT_IN_PHRASES)for(const line of titleLines(text).split('\n').slice(0,-1))assert.ok(line.split(' ').pop()!.length>2,text);
});

const words=[{start:.1,end:.4,text:'сегодня'},{start:.45,end:.7,text:'вечером'},{start:1.4,end:1.6,text:'во'},{start:1.62,end:1.9,text:'вторых'},{start:2,end:2.6,text:'торжественныйторжественный'},{start:4,end:4.3,text:'показ'}];
test('recognised words are tidied without touching corrected ones',()=>{
  const tidy=tidyWords(words);
  assert.deepEqual(tidy.map(w=>w.text),['сегодня','вечером','во-вторых','торжественный','показ']);
  assert.deepEqual([tidy[2].start,tidy[2].end],[1.4,1.9]);
  assert.equal(tidyWords([{start:0,end:1,text:'торжественныйторжественный',recognizedText:'x',manual:true}])[0].text,'торжественныйторжественный');
});
test('captions never overlap, do not blink between words and stay inside the voice',()=>{
  const steady=steadyWords(tidyWords(words),4.35);
  steady.forEach((w,i)=>{assert.ok(w.end>w.start);if(i)assert.ok(w.start>=steady[i-1].end);assert.ok(w.end<=4.35);});
  assert.equal(steady[0].end,steady[1].start);
  assert.ok(steady[1].end<1.4,'a real pause stays empty');
  const long=Array.from({length:36},(_,i)=>({start:i*.4,end:i*.4+.3,text:i%4?'слово'+i:'и'})),marked=suggestAccents(long).flatMap((w,i)=>w.accent?[i]:[]);
  assert.equal(marked.length,3);marked.forEach((v,i)=>assert.ok(!i||v-marked[i-1]>3));
});

test('the words cover neither the result nor the logo, and a small recording is not blown up',()=>{
  const logo=brandGeometry(1080,1920),areas=[{left:.4,top:.74,right:.6,bottom:.8}];
  const tall=chooseLook([{width:1556,height:720}],areas);
  assert.equal(tall.fit,'crop');
  const y=tall.captions!.y;
  for(const [top,bottom] of [[.74,.8],[logo.y/1920,(logo.y+logo.height)/1920]])assert.ok(y<top||y-.04>bottom,`${y}`);
  const small=chooseLook([{width:960,height:430}],[]);
  assert.equal(small.fit,'blur');assert.ok(small.pictureShape!>.5625&&small.pictureShape!<=1);assert.ok(small.titleY<.2);
  assert.equal(chooseLook([{width:1556,height:720}],[],'whole').pictureShape,undefined);
  assert.equal(chooseLook([{width:720,height:1280}],[]).fit,'crop');
});
test('the preview, the canvas and FFmpeg share one picture',()=>{
  const box=pictureWindow(1080,1920,960,430,'blur',.75);
  assert.ok(Math.abs(box.width/box.height-.75)<1e-9&&box.y>0&&box.x===0);
  const style=pictureStyle(1080,1920,960,430,'blur',.5,.75);
  assert.equal(style.top,`${box.y/1920*100}%`);
  assert.deepEqual(pictureWindow(1080,1920,1920,1080,'crop'),{x:0,y:0,width:1080,height:1920});
  const punch={at:12,scale:1.07};
  assert.equal(punchScale(punch,11.99),1);assert.equal(punchScale(undefined,5),1);
  assert.ok(Math.abs(punchScale(punch,12+PUNCH_SECONDS)-1.07)<1e-9);
  assert.ok(punchScale(punch,12.05)>1&&punchScale(punch,12.05)<1.07);
  assert.match(buildVideoFilter({format:'vertical',resolution:1080,fps:30,fit:'crop',cropX:.5} as never,60,60,{sourceRatio:2,from:11,punch}),/pow\(1-clip\(\(t-1\)/);
});

const file=new File(['recording'],'fight.mp4',{lastModified:5,type:'video/mp4'}),id=sourceKey(file),voiceFile=new File(['voice'],'voice.mp3',{type:'audio/mpeg'}),soundId='sound-'+'a'.repeat(64);
const source={id,file,url:'',name:file.name,duration:60,width:1556,height:720,candidates:[],analyzed:true,audioAvailable:true};
const scan=(fps=30,level=-20):Scan=>({duration:60,width:1556,height:720,fps,clutter:0,sound:{rate:100,all:new Float32Array(6000).fill(level),sharp:new Float32Array(6000).fill(level)},shots:[{start:0,end:60}],cuts:[],jumps:[],events:[]});
const voice:Voice={soundId,name:'voice',duration:18.2,level:-18,words:[{start:.1,end:.5,text:'сегодня'},{start:.5,end:1,text:'вечером',accent:true}]};
const reel=(fps:30|60=30,style:Partial<Parameters<typeof reelSettings>[3]>={})=>{
  const edit=planEdits([{...eight,sourceId:id,events:eight.events.map(e=>({...e,sourceId:id}))}],reelSeconds(voice.duration,fps),fps)[0];
  return {edit,settings:reelSettings(edit,new Map([[id,scan(fps)]]),voice,{logoOpacity:.45,frame:'auto',volume:'auto',music:null,...style},'Считай вместе со мной: 5 киллов',fps)};
};
test('length, frame rate and game sound follow the voice and the recording',()=>{
  assert.ok(reelSeconds(18.2,30)>=18.3&&reelSeconds(18.2,60)<=18.7);
  assert.equal(outputFps([{fps:59.8}]),60);assert.equal(outputFps([{fps:59.8},{fps:30}]),30);assert.equal(outputFps([{fps:47}]),30);
  const {edit}=reel();
  const volume=(level:number)=>gameVolume(edit,new Map([[id,scan(30,level)]]),-18);
  assert.equal(volume(-8),.12);assert.equal(volume(-45),.3);assert.ok(volume(-20)>.12&&volume(-20)<.3);
  assert.equal(gameVolume(edit,new Map([[id,{...scan(),sound:null}]]),-18),.2);
});
test('the reel passes the renderer\'s own checks and the voice is added once, whole and unchanged',()=>{
  for(const fps of [30,60] as const){
    const {edit,settings}=reel(fps),request={...exportRequest(edit,[source],settings,voice,{voice:voiceFile}),signal:undefined,onProgress:undefined} as never;
    const plan=validateExportRequest(request);
    assert.deepEqual([plan.width,plan.height],[1080,1920]);
    assert.ok(plan.duration>=18.3&&plan.duration<=18.7);
    assert.equal(plan.clips.reduce((n,c)=>n+c.frames-c.contentFrames,0),0,'no frozen frame at the end');
    const command=buildFinalCommand({listPath:'list',outputPath:'out.mp4',musicPath:'voice',settings,duration:plan.duration}),line=command.join(' ');
    assert.equal(settings.musicStart,0);assert.equal(settings.musicVolume,1);
    assert.equal(command.filter(a=>a==='voice').length,1);
    assert.match(line,/-ss 0 -t 18\.\d+ -i voice/);assert.doesNotMatch(line,/atempo|aloop|stream_loop/);
    assert.match(line,/alimiter=limit=0\.95/);assert.match(line,/-b:a 256k -ar 48000/);
  }
});
test('the voice and its words do not depend on the chosen moments',()=>{
  const edits=planEdits([{...eight,sourceId:id,events:eight.events.map(e=>({...e,sourceId:id}))}],reelSeconds(voice.duration,30),30,DEFAULT_TASTE,4);
  const [a,b]=edits.slice(0,2).map(edit=>reelSettings(edit,new Map([[id,scan()]]),voice,{logoOpacity:.45,frame:'auto',volume:.2,music:null},'Один и тот же',30));
  assert.notDeepEqual(edits[0].segments,edits[1].segments);
  for(const key of ['voiceSubtitles','musicStart','musicVolume','introTitle'] as const)assert.deepEqual(a[key],b[key]);
});
test('the saved project opens with the same cuts, push, words, frame and title',()=>{
  const {edit,settings}=reel(30,{frame:'whole'}),again=parseProject(serializeProject([source],edit.segments,settings,'voice'));
  assert.deepEqual(again.segments,edit.segments);assert.deepEqual(again.settings,settings);
  assert.ok(again.segments[again.segments.length-1].punch);
  assert.equal(again.settings.voiceSubtitles?.words[1].accent,true);assert.equal(again.settings.introTitle?.text,'Считай вместе\nсо мной: 5 киллов');
  for(const mutate of [(p:any)=>p.segments[0].punch={at:1,scale:3},(p:any)=>p.settings.captions={y:2},(p:any)=>p.settings.pictureShape=0,(p:any)=>p.settings.introTitle.y=5,(p:any)=>p.segments[1].start=p.segments[0].start]){
    const copy=JSON.parse(serializeProject([source],edit.segments,settings,'voice'));mutate(copy);assert.throws(()=>parseProject(JSON.stringify(copy)));
  }
});
