import test from 'node:test';
import assert from 'node:assert/strict';
import {exportRequest,outputFps,reelSeconds,reelSettings,soundPlan,withTracks,type Voice} from '../src/auto/assemble';
import {steadyWords,suggestAccents,tidyWords} from '../src/auto/captions';
import type {FightEvent,FightKind} from '../src/auto/events';
import {STATUS_LINE} from '../src/auto/borders';
import {chooseLook} from '../src/auto/layout';
import {confirmed,DEFAULT_TASTE,differs,DRAFT_TASTES,familiar,findScenes,grounded,planEdits,shortage,type Footage} from '../src/auto/plan';
import type {Scan} from '../src/auto/scan';
import {validateEditedVideo} from '../src/full-video';
import {BUILT_IN_PHRASES,chooseTitle,isBuiltIn,MAX_PHRASES,namesKills,parsePhrases,phraseFits,plural,spread,titleLines,type Observed} from '../src/auto/titles';
import {PUNCH_SECONDS,pictureStyle,pictureWindow,punchScale} from '../src/picture';
import {parseProject,serializeProject,sourceKey} from '../src/project';
import {buildFinalCommand,buildVideoFilter,validateExportRequest} from '../src/render';
import {brandGeometry} from '../src/branding';

const event=(result:number,kind:FightKind='elimination',extra:Partial<FightEvent>={}):FightEvent=>({id:`${kind}-${result}`,sourceId:'a',kind,start:result-1.4,action:result-.3,result,end:result+1.5,confidence:kind==='action'?.4:.9,evidence:['reward','notice'],own:true,area:{left:.4,top:.7,right:.6,bottom:.76},...extra});
const footage=(events:FightEvent[],extra:Partial<Footage>={}):Footage=>({sourceId:'a',duration:60,events,shots:[{start:0,end:60}],...extra});
const LENGTH=18.4667;
const eight=footage([4,10,16,22,28,34,40,46].map(t=>event(t)));

test('another edit takes the kills nobody has seen before it repeats the old ones',()=>{
  const many=footage(Array.from({length:16},(_,i)=>event(3+i*3.5))),events=(e:{scenes:{events:FightEvent[]}[]})=>e.scenes.flatMap(s=>s.events),first=planEdits([many],LENGTH,30)[0];
  const shown=events(first).map(e=>({at:e.result+.2})),second=planEdits([many],LENGTH,30,DEFAULT_TASTE,24,shown).find(e=>differs(first.scenes,e.scenes))!;
  assert.equal(familiar(events(first),shown),1);assert.ok(familiar(events(second),shown)<=.3,`${familiar(events(second),shown)}`);assert.ok(second.eliminations>=4);
  // The same time in another recording is another kill.
  assert.equal(familiar(events(first),shown.map(s=>({...s,sourceId:'b'}))),0);
  // With nothing new left the old kills still make a video.
  assert.ok(planEdits([many],LENGTH,30,DEFAULT_TASTE,24,many.events.map(e=>({at:e.result}))).length);
});
test('the edit fills the voice to the frame, pays off at once and shows no moment twice',()=>{
  for(const fps of [30,48,60] as const){
    const edits=planEdits([eight],LENGTH,fps);
    assert.ok(edits.length);
    for(const edit of edits){
      const frames=edit.segments.map(s=>s.duration*fps);
      assert.ok(frames.every(n=>Math.abs(n-Math.round(n))<1e-6));
      assert.equal(Math.round(frames.reduce((a,b)=>a+b,0)),Math.round(LENGTH*fps));
      assert.ok(edit.payoff<=2.8&&edit.payoff>=.6);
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
  let made=0,close=0,glitches=0,wide=0,wideBefore=0,before=0;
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
    const scraps=(edit:{segments:{sourceId:string;start:number;duration:number}[]},least=.26)=>edit.segments.reduce((sum,s)=>sum+files.find(f=>f.sourceId===s.sourceId)!.jumps!.filter(j=>j>s.start+.002&&j<s.start+least||j<s.start+s.duration-.002&&j>s.start+s.duration-least).length,0);
    for(const edit of planEdits(files.map(f=>({...f,jumps:[]})),LENGTH,fps,DEFAULT_TASTE,1)){before+=scraps(edit);wideBefore+=scraps(edit,.46);}
    for(const edit of planEdits(files,LENGTH,fps,DEFAULT_TASTE,1)){glitches+=scraps(edit);wide+=scraps(edit,.46);}
    for(const taste of [DEFAULT_TASTE,...DRAFT_TASTES])for(const edit of planEdits(files,LENGTH,fps,taste,3)){
      made++;
      assert.equal(validateEditedVideo(sources,edit.segments),null,`round ${round}`);
      assert.equal(Math.round(edit.segments.reduce((sum,s)=>sum+s.duration*fps,0)),Math.round(LENGTH*fps));
      for(const f of files)for(const e of f.events){const seen=edit.segments.filter(s=>s.sourceId===f.sourceId&&e.result>s.start&&e.result<s.start+s.duration).length;assert.ok(seen<=1);if(seen)close++;}
      edit.scenes.forEach((scene,i)=>{const s=edit.segments[i];assert.ok(scene.events.every(e=>e.result>s.start+.5&&e.result<s.start+s.duration-.25),`round ${round}: a result at the very edge`);});
    }
  }
  assert.ok(made>1000&&close>made);assert.ok(before>150&&glitches<before*.3,`${glitches} of ${before} scraps are left`);assert.ok(wide<wideBefore*.4,`${wide} of ${wideBefore} pieces under half a second are left`);
});
test('a scope or a cut right at the edge of a piece moves the edge, and the length stays the same',()=>{
  const plain=planEdits([eight],LENGTH,60)[0],ends=plain.segments.map(s=>s.start+s.duration);
  // The whole picture changes 0.1 s before the end of the second piece and 0.15 s after the beginning of the third.
  const jumps=[ends[1]-.1,plain.segments[2].start+.15],edit=planEdits([{...eight,jumps}],LENGTH,60)[0];
  assert.deepEqual(edit.scenes.map(s=>s.key),plain.scenes.map(s=>s.key));
  for(const s of edit.segments)for(const j of jumps)assert.ok(!(j>s.start&&j<s.start+.28||j<s.start+s.duration&&j>s.start+s.duration-.28),`${j} in ${s.start}-${s.start+s.duration}`);
  assert.equal(Math.round(edit.segments.reduce((sum,s)=>sum+s.duration*60,0)),Math.round(LENGTH*60));
  assert.ok(edit.payoff<=2.8);
  edit.segments.forEach((s,i)=>assert.ok(Math.abs(s.start-plain.segments[i].start)<.6,'a small move'));
});
test('the enemy is seen before the first shot, and no earlier shooting comes into the scene',()=>{
  // Every fight: the first shot 0.9 s before the kill, two quiet seconds before it.
  const calm=footage([6,13,20,27,34,41,48].map(t=>event(t,'elimination',{start:t-.9,calm:2}))),looks=(edit:ReturnType<typeof planEdits>[0])=>edit.segments.map((s,i)=>edit.scenes[i].events[0].start-s.start);
  const usual=planEdits([calm],LENGTH,30)[0];assert.ok(looks(usual).every(v=>v>=.5&&v<=1.3),looks(usual).join());
  const longer=planEdits([calm],LENGTH,30,{...DEFAULT_TASTE,look:2,maxLook:2.9,maxLead:5.5,maxOpening:3.5})[0];assert.ok(looks(longer).every(v=>v>=1.3&&v<=1.95),looks(longer).join());
  // Half a second of silence: the scene still lasts long enough to understand it.
  const busy=footage([6,13,20,27,34,41,48,55].map(t=>event(t,'elimination',{start:t-.4,calm:.5})));
  for(const [i,s] of planEdits([busy],LENGTH,30)[0].segments.entries())assert.ok(planEdits([busy],LENGTH,30)[0].scenes[i].first-s.start>=1.05);
  // Of two equal kills the one with time to look is worth more.
  const [ready,sudden]=findScenes(footage([event(10,'elimination',{start:8.6,calm:2}),event(30,'elimination',{start:28.6,calm:0})]));assert.ok(ready.strength>sudden.strength*1.3);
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
test('a scene does not begin with the line of the kill before, or it follows that kill directly',()=>{
  // The first line is on screen until 8.3, so the second scene waits for it to go.
  const [,later]=findScenes(footage([event(5,'elimination',{end:8.3}),event(12)]));
  assert.ok(12-later.lead>=8.3);assert.equal(later.follows,undefined);
  // Here the wait would leave no time to see the aiming: the old line is allowed, and the scene says whose it is.
  const [first,close]=findScenes(footage([event(5,'elimination',{end:8.3}),event(8.6)]));
  assert.equal(close.follows,first.key);assert.ok(8.6-close.lead<8.3);
  const kills=[5,8.6,14,17.6,24,30,36,42,48].map((t,i,all)=>event(t,'elimination',{end:Math.min(t+3.3,(all[i+1]??60)-.1)})),list=footage(kills);
  const direct=(edit:ReturnType<typeof planEdits>[number])=>edit.scenes.every((s,i)=>!s.follows||!edit.scenes.some(o=>o.key===s.follows)||edit.scenes[i-1]?.key===s.follows);
  assert.ok(planEdits([list],LENGTH,30,DEFAULT_TASTE,3).every(direct),'one kill is not shown twice');
});
test('a fight in the dark gives way to the same fight in the light',()=>{
  const light=Array.from({length:120},(_,i)=>i<60?20:110),scenes=findScenes({...eight,light}),plain=findScenes(eight);
  assert.ok(scenes[0].strength<plain[0].strength*.6&&scenes[0].strength>plain[0].strength*.45);assert.ok(Math.abs(scenes[7].strength-plain[7].strength)<1e-9);
  const twelve=footage([3,8,13,18,23,28,33,38,43,48,53,57].map(t=>event(t)),{light}),share=(list:Footage)=>{const {scenes}=planEdits([list],LENGTH,30)[0];return scenes.filter(s=>s.first<30).length/scenes.length;};
  assert.ok(share(twelve)<=.25&&share({...twelve,light:undefined})>.4,`${share(twelve)}`);
  assert.ok(planEdits([{...twelve,light:Array(120).fill(20)}],LENGTH,30).length>0,'a dark recording can still be used');
});
test('of two equal fights the one without somebody\'s subtitles is taken',()=>{
  const words=[{start:0,end:30}],twelve=footage([3,8,13,18,23,28,33,38,43,48,53,57].map(t=>event(t)),{words}),early=(list:Footage)=>{const {scenes}=planEdits([list],LENGTH,30)[0];return scenes.filter(s=>s.first<30).length/scenes.length;};
  assert.ok(early(twelve)<=.25&&early({...twelve,words:[]})>.4,`${early(twelve)}`);
  assert.ok(planEdits([{...twelve,words:[{start:0,end:60}]}],LENGTH,30).length>0,'a recording with subtitles everywhere can still be used');
});
test('an unclear reward is never shown as a highlight, but it ends the scene before it',()=>{
  const scenes=findScenes(footage([event(5),event(6.2,'unclear',{confidence:.3}),event(12)]));
  assert.deepEqual(scenes.map(s=>s.events.map(e=>e.kind)),[['elimination'],['elimination']]);
});
test('a draft needs at least two results and no more guesses than scenes with a result',()=>{
  const draft=(events:FightEvent[])=>planEdits([footage(events)],LENGTH,30,DRAFT_TASTES[3])[0];
  assert.equal(grounded(draft([6,14,22,30,38,46].map(t=>event(t,'action')))),false);
  assert.equal(grounded(draft([event(6),event(20),event(34)])),true);
});
test('knocks alone make no reel, one kill among them does',()=>{
  const knocks=[4,10,16,22,28,34,40,46].map(t=>event(t,'knock'));
  assert.deepEqual(planEdits([footage(knocks)],LENGTH,30),[]);assert.deepEqual(DRAFT_TASTES.flatMap(taste=>planEdits([footage(knocks)],LENGTH,30,taste,24).filter(grounded)),[]);
  const edits=planEdits([footage([...knocks.slice(0,7),event(46)])],LENGTH,30,DEFAULT_TASTE,24);assert.ok(edits.length&&edits.every(e=>e.eliminations===1));
});
test('a scene begins before the first shot, and one that is cut in the middle of the shooting only fills what the others cannot',()=>{
  // Two kills right after a cut: their first shots are not in the recording any more.
  const times=[4,10,16,22,28,34,40,46],late=[16,34],shots=[{start:0,end:15.1},{start:15.1,end:33.1},{start:33.1,end:60}],early=(e:ReturnType<typeof planEdits>[number])=>e.segments.every((s,i)=>s.start<e.scenes[i].events[0].start-.05);
  const edits=planEdits([footage(times.map(t=>event(t,'elimination',{confidence:late.includes(t)?1:.9})),{shots})],LENGTH,30);
  assert.ok(edits.length&&early(edits[0]),JSON.stringify(edits[0]?.scenes.map(s=>s.first)));
  const few=planEdits([footage([4,10,16,34,40].map(t=>event(t)),{shots})],LENGTH,30,{...DEFAULT_TASTE,look:2.2,maxTail:1.3});assert.ok(few.length&&!early(few[0]),'better than no reel');
  // A scope that opens where the piece would begin: the edge moves away from it, but not behind the first shot.
  for(let jump=13.4;jump<14.8;jump+=.05){const scope=footage([event(16,'elimination',{start:14.6,calm:2.21}),...[4,26,34,42,50].map(t=>event(t))],{jumps:[jump]});for(const e of planEdits([scope],LENGTH,30))e.scenes.forEach((s,i)=>{if(s.first===16&&i)assert.ok(e.segments[i].start<14.6,`${jump}: ${e.segments[i].start}`);});}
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
test('the picture comes much closer before somebody falls, in every piece, and stays so to its end',()=>{
  const list=[event(5),event(11,'knock'),event(17),event(23),event(24.5),event(26),event(32),event(38,'knock'),event(44)],edit=planEdits([footage(list)],LENGTH,60)[0];
  edit.segments.forEach((s,i)=>{
    const {punch}=s,before=edit.scenes[i].first-punch!.at;
    // An enemy fifty metres away is a twentieth of the width of a phone.
    assert.ok(punch!.scale>=1.3&&punch!.scale<=1.5,`${punch!.scale}`);assert.ok(before>PUNCH_SECONDS+.2&&before<.8,`${before}`);assert.ok(punch!.at>s.start);
  });
  // The sound alone says nothing about who falls and when.
  const noise=planEdits([footage([event(5,'action'),event(17,'action'),event(24)])],8,60,{...DEFAULT_TASTE,minConfidence:.25,maxLook:4,maxLead:6})[0];assert.deepEqual(noise.scenes.map(s=>s.events[0].kind==='action'),noise.segments.map(s=>!s.punch));
  assert.ok(planEdits([footage(list)],LENGTH,60,{...DEFAULT_TASTE,punch:false})[0].segments.every(s=>!s.punch));
  assert.ok(planEdits([footage(list)],LENGTH,60,{...DEFAULT_TASTE,knocks:false}).every(e=>e.knocks===0));
});
test('the strongest remaining scene closes the video, and with a card over the end it comes before that',()=>{
  const list=[event(5),event(11,'knock'),event(17),event(23),event(24.5),event(26),event(32),event(38,'knock'),event(44)],strengths=(card:boolean)=>planEdits([footage(list)],LENGTH,60,{...DEFAULT_TASTE,card})[0].scenes.map(s=>s.strength);
  const plain=strengths(false),rest=plain.slice(1);assert.equal(plain.at(-1),Math.max(...rest));
  // The last seconds go on under the card: whoever falls there is seen by nobody.
  const under=strengths(true);assert.equal(under.at(-1),Math.min(...under.slice(1)));assert.equal(under.at(-2),Math.max(...under.slice(1)));
  // With three pieces every one is needed for the voice, there the best stays last.
  const three=planEdits([footage([event(5),event(17,'knock'),event(29)])],8,60,{...DEFAULT_TASTE,card:true})[0].scenes;assert.equal(three.length,3);assert.equal(three[2].strength,Math.max(...three.slice(1).map(s=>s.strength)));
});
test('somebody falls about every two seconds, and nobody waits long for the first one',()=>{
  // Fourteen kills in two minutes, each after a second and a half of shooting: enough to leave out everything between them.
  const many=footage(Array.from({length:14},(_,i)=>event(5+i*8)),{duration:120,shots:[{start:0,end:120}]}),edit=planEdits([many],LENGTH,30)[0];
  assert.ok(edit.scenes.length>=8,`${edit.scenes.length} scenes`);assert.ok(edit.payoff<=1.75,`${edit.payoff}`);
  edit.segments.forEach((s,i)=>{const {first,last}=edit.scenes[i];assert.ok(first-s.start<=2,`${first-s.start} before`);assert.ok(s.start+s.duration-last<=.85,`${s.start+s.duration-last} after`);});
  // Four seconds of shooting at a wall are not shown whole either.
  const long=planEdits([footage(Array.from({length:14},(_,i)=>event(5+i*8,'elimination',{start:1+i*8,action:4.7+i*8})),{duration:120,shots:[{start:0,end:120}]})],LENGTH,30)[0];
  assert.ok(long.payoff<=1.75);long.segments.forEach((s,i)=>assert.ok(long.scenes[i].first-s.start<=2.1,`${long.scenes[i].first-s.start}`));
});
test('where the marks tell when he comes near the aim, the scene begins just before that',()=>{
  // Everybody is seen from far for three seconds, and only at the end the aim comes to him.
  const far=(near?:number)=>planEdits([footage(Array.from({length:14},(_,i)=>event(5+i*8,'elimination',{start:2.5+i*8,calm:2,seen:3,...(near===undefined?{}:{near})})),{duration:120,shots:[{start:0,end:120}]})],LENGTH,30)[0],leads=(e:ReturnType<typeof far>)=>e.segments.map((s,i)=>e.scenes[i].first-s.start);
  assert.ok(leads(far(.4)).every(v=>v>=.9&&v<=1.45),leads(far(.4)).join());assert.ok(far(.4).scenes.length>far().scenes.length);
  assert.ok(leads(far(1.2)).slice(1).every(v=>v>=1.4&&v<=1.95),leads(far(1.2)).join());
  // Too few of them for the voice: then a scene begins earlier, as if nothing was known.
  const few=[4,13,22,31,40].map(t=>event(t,'elimination',{start:t-2.5,calm:2,seen:3,near:.2}));assert.equal(planEdits([footage(few)],LENGTH,30).length>0,planEdits([footage(few.map(({near:_,seen:__,...e})=>e))],LENGTH,30).length>0);
});
test('a fall that the viewer cannot see is no part of another scene, and counts for little by itself',()=>{
  const sizes=(gap:number,visible:number)=>findScenes(footage([event(10,'elimination',{visible:.9}),event(10+gap,'elimination',{visible})])).map(s=>s.events.length);
  assert.deepEqual([sizes(1.4,.9),sizes(1.4,.3),sizes(.3,.3)],[[2],[1,1],[2]],'two at once stay together');
  const [clear,hidden]=findScenes(footage([event(10,'elimination',{visible:.95}),event(30,'elimination',{visible:.1})]));assert.ok(clear.strength>hidden.strength*2.5);
});
test('only what the game confirmed is counted aloud',()=>{
  assert.equal(confirmed(event(1)),true);
  assert.equal(confirmed(event(1,'elimination',{confidence:.74})),false);
  assert.equal(confirmed(event(1,'knock')),false);
});

const seen=(extra:Partial<Observed>={}):Observed=>({eliminations:5,exact:true,double:false,triple:false,quick:false,ending:false,knocks:0,seconds:18.47,metro:true,overlay:true,...extra});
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
test('a claim about the first, the last or three in a row is checked against the edit',()=>{
  for(const [text,key] of [['Трое подряд, не моргай','triple'],['Начинаю сразу с килла','quick'],['Досмотри до последнего килла','ending'],['Двое в одном прицеле','double']] as const)assert.deepEqual([phraseFits(text,seen()),phraseFits(text,seen({[key]:true}))],[false,true],text);
  assert.equal(phraseFits('Раз, два, кто третий?',seen({double:true,triple:true})),false,'the third one is right there');
});
/** The titles that only an edit with this in it may have. */
const only=(key:keyof Observed)=>BUILT_IN_PHRASES.filter(p=>!phraseFits(p,seen())&&phraseFits(p,seen({[key]:true})));
test('a title that gives a number of kills, also in words, needs every kill to be sure, because the counter comes with it',()=>{
  const all={double:true,triple:true,quick:true,ending:true,knocks:3};
  for(const text of BUILT_IN_PHRASES)if(namesKills(text))assert.deepEqual([phraseFits(text,seen(all)),phraseFits(text,seen({...all,exact:false}))],[true,false],text);
  assert.ok(namesKills('Два килла подряд, засекай')&&namesKills('Минус {число} за {секунды}'));
  // No other title counts kills: «килл» with a word for a number would be read as one.
  for(const text of BUILT_IN_PHRASES)if(/килл(?:а|ов)/i.test(text)&&!namesKills(text))assert.match(text,/с килла|последнего килла/,text);
});
test('the title says what is most special about the edit',()=>{
  const first=(extra:Partial<Observed>,seed=0,used:string[]=[])=>chooseTitle(BUILT_IN_PHRASES,seen(extra),used,seed).phrase,many={eliminations:8,double:true,quick:true,ending:true,knocks:2};
  for(let seed=0;seed<60;seed+=7){
    assert.match(first(many,seed),/\{/,'eight kills are named');
    assert.ok(only('triple').includes(first({...many,exact:false,triple:true},seed)),'three in a row when the number is in doubt');
    assert.ok(!only('double').includes(first({...many,exact:false},seed)),'two in a row are nothing next to eight');
    const four=first({eliminations:4,double:true},seed);assert.ok(/\{/.test(four)||only('double').includes(four),four);
    assert.doesNotMatch(first({eliminations:2,exact:false,overlay:false,quick:true},seed),/метро/i);
  }
  const used:string[]=[];for(let i=0;i<20;i++)used.push(first(many,i,used));
  assert.equal(new Set(used).size,20);assert.equal(used.slice(0,3).filter(p=>p.includes('{')).length,3);
});
test('reels one after another are never called the same, even when each comes out of a browser that knows no other',()=>{
  const bare={overlay:false,metro:false},title=(extra:Partial<Observed>,turn:number)=>chooseTitle(BUILT_IN_PHRASES,seen(extra),[],turn).phrase;
  const edits:Partial<Observed>[]=[{eliminations:8,double:true,knocks:1},{eliminations:5,double:true,knocks:4},{eliminations:5,double:true,triple:true},{eliminations:3},{eliminations:2,exact:false,double:true},{eliminations:2,exact:false,double:true,triple:true},
    ...[{quick:true},{ending:true},{knocks:2},{overlay:true},{metro:true},{}].map(extra=>({...bare,eliminations:1,...extra}))];
  for(const edit of edits)for(const from of [0,20,74])assert.equal(new Set(Array.from({length:12},(_,i)=>title(edit,from+i))).size,12,JSON.stringify(edit));
  // Many kills are the usual case: there the stock lasts four times as long.
  assert.equal(new Set(Array.from({length:48},(_,i)=>title({eliminations:8},i))).size,48);
  const row=Array.from({length:200},(_,i)=>title(edits[i*7%5],i));
  row.forEach((phrase,i)=>assert.ok(!row.slice(Math.max(0,i-11),i).includes(phrase),`${i}: ${phrase}`));
  // One browser goes through all that fit before one comes again, wherever it begins.
  const used:string[]=[];for(let i=0;i<48;i++)used.push(chooseTitle(BUILT_IN_PHRASES,seen({eliminations:8}),used,spread('3x:1.20|3x:9.41')+i).phrase);assert.equal(new Set(used).size,48);
  assert.ok(new Set(['a:1.20|a:9.41','a:2.55|a:7.30','b:1.20|b:9.41','b:4.02|b:8.88'].map(s=>title({eliminations:5,double:true},spread(s)))).size>2,'a new browser begins where the edit says');
});
test('the list of titles from the first version gives way to the present one, an edited list stays',()=>{
  assert.equal(isBuiltIn(BUILT_IN_PHRASES),true);assert.equal(isBuiltIn(BUILT_IN_PHRASES.slice(0,22)),true);assert.equal(isBuiltIn(BUILT_IN_PHRASES.slice(-78)),true,'the list before this one');
  assert.equal(isBuiltIn(BUILT_IN_PHRASES.slice(0,9)),false,'the person removed some lines');assert.equal(isBuiltIn([...BUILT_IN_PHRASES.slice(0,21),'Моя строка тут']),false);
  assert.equal(isBuiltIn(['Конечная, всем выйти из метро',...BUILT_IN_PHRASES.slice(0,55)]),true,'the list of the version before');
  assert.ok(BUILT_IN_PHRASES.length>=150&&BUILT_IN_PHRASES.length<=MAX_PHRASES);assert.equal(new Set(BUILT_IN_PHRASES).size,BUILT_IN_PHRASES.length);
});
test('the person\'s own list is cleaned, and an empty one returns the original',()=>{
  assert.deepEqual(parsePhrases('  Раз два три \n\nраз два три\nДругая   строка '),['Раз два три','Другая строка']);
  assert.deepEqual(parsePhrases(' \n '),[...BUILT_IN_PHRASES]);
});
test('a long title breaks into even lines and never after a short word',()=>{
  assert.equal(titleLines('Считай вместе со мной: 5 киллов'),'Считай вместе\nсо мной: 5 киллов');
  assert.equal(titleLines('Как тут вообще выжить?'),'Как тут\nвообще выжить?');
  assert.equal(titleLines('Кто бы тут выжил?'),'Кто бы тут\nвыжил?');assert.equal(titleLines('Вижу всех вас'),'Вижу всех вас');
  assert.equal(titleLines('Минус 9 за 18 секунд'),'Минус 9\nза 18 секунд','a number stays with what it counts');
  assert.equal(titleLines('Крысы, я вас вижу'),'Крысы,\nя вас вижу');assert.equal(titleLines('Играем в прятки, я вожу'),'Играем в прятки,\nя вожу');
  for(const text of BUILT_IN_PHRASES){
    const lines=titleLines(text).split('\n');assert.ok(lines.length<=3,text);
    for(const line of lines.slice(0,-1))assert.ok(line.split(' ').pop()!.replace(/\W+$/,'').length!==1&&!/ (?:в|с|за|не|на|и)$/i.test(line),text);
  }
});

const words=[{start:.1,end:.4,text:'сегодня'},{start:.45,end:.7,text:'вечером'},{start:1.4,end:1.6,text:'во'},{start:1.62,end:1.9,text:'вторых'},{start:2,end:2.6,text:'торжественныйторжественный'},{start:4,end:4.3,text:'показ'}];
test('recognised words are tidied without touching corrected ones',()=>{
  const tidy=tidyWords(words);
  assert.deepEqual(tidy.map(w=>w.text),['сегодня','вечером','во-вторых','торжественный','показ']);
  assert.deepEqual([tidy[2].start,tidy[2].end],[1.4,1.9]);
  assert.equal(tidyWords([{start:0,end:1,text:'торжественныйторжественный',recognizedText:'x',manual:true}])[0].text,'торжественныйторжественный');
});
test('words that the model always hears wrong are put right: the link in the description, and a cheat is no shield',()=>{
  const heard=(...texts:string[])=>tidyWords(texts.map((text,i)=>({start:i,end:i+.5,text}))).map(w=>w.text).join(' ');
  assert.equal(heard('ссылка','в','описанинии'),'ссылка в описании');assert.equal(heard('с','щитом','и','с','щитами'),'с читом и с читами');
  assert.equal(heard('со','щитом','под','щитом','линии','щит'),'со щитом под щитом линии щит');
  assert.equal(tidyWords([{start:0,end:1,text:'с'},{start:1,end:2,text:'щитом',manual:true}])[1].text,'щитом','the person wrote it');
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
  // Without the lowest strip everything stands a little lower.
  const y=tall.captions!.y,low=(v:number)=>v/(1-STATUS_LINE);
  for(const [top,bottom] of [[low(.74),low(.8)],[logo.y/1920,(logo.y+logo.height)/1920]])assert.ok(y<top||y-.04>bottom,`${y}`);
  const small=chooseLook([{width:960,height:430}],[]);
  assert.equal(small.fit,'blur');assert.ok(small.pictureShape!>.5625&&small.pictureShape!<=1);assert.ok(small.titleY<.2);
  assert.equal(chooseLook([{width:1556,height:720}],[],'whole').pictureShape,undefined);
  assert.equal(chooseLook([{width:720,height:1280}],[]).fit,'crop');
});
test('somebody\'s subtitles that stay in the picture are not covered by ours',()=>{
  const source=[{width:1556,height:720}],free=chooseLook(source,[]).captions!.y,moved=chooseLook(source,[],'auto',[{top:.72,bottom:.79}]).captions!.y;
  assert.ok(free>.7&&free<.8);assert.ok(moved<.72/(1-STATUS_LINE)||moved-.04>.79/(1-STATUS_LINE),`${moved}`);
});
test('the words never go over the crosshair, even when everything below it is taken',()=>{
  for(const top of [.5,.54,.56,.58,.6,.62])for(const [cut,bars] of [[0,{top:0,bottom:0}],[.15,{top:0,bottom:0}],[0,{top:.1,bottom:.1}],[0,{top:0,bottom:.1}]] as const){
    const look=chooseLook([{width:1556,height:720}],[{left:.42,top,right:.58,bottom:.9}],'auto',[],false,cut,bars),from=look.cutTop??0,aim=((bars.top+1-bars.bottom)/2-from)/(1-from-look.cutBottom!);
    assert.ok(look.fit==='crop'||bars.bottom);if(look.fit==='crop')assert.ok(look.captions!.y-.042>aim+.015,`${top} ${cut}: ${look.captions!.y} over ${aim}`);
  }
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

const file=new File(['recording'],'fight.mp4',{lastModified:5,type:'video/mp4'}),id=sourceKey(file),mix=new File(['mix'],'mix.wav',{type:'audio/wav'}),soundId='sound-'+'a'.repeat(64);
const source={id,file,url:'',name:file.name,duration:60,width:1556,height:720,candidates:[],analyzed:true,audioAvailable:true};
const scan=(fps=30):Scan=>({duration:60,width:1556,height:720,fps,clutter:0,words:{times:[],top:0,bottom:0},light:[],sound:{rate:100,all:new Float32Array(6000).fill(-20),sharp:new Float32Array(6000).fill(-20)},shots:[{start:0,end:60}],cuts:[],jumps:[],events:[]});
const voice:Voice={soundId,name:'voice',duration:18.2,level:-18,words:[{start:.1,end:.5,text:'сегодня'},{start:.5,end:1,text:'вечером',accent:true}]};
const reel=(fps:30|48|60=30,style:Partial<Parameters<typeof reelSettings>[3]>={})=>{
  const edit=planEdits([{...eight,sourceId:id,events:eight.events.map(e=>({...e,sourceId:id}))}],reelSeconds(voice.duration,fps),fps)[0];
  return {edit,settings:reelSettings(edit,new Map([[id,scan(fps)]]),voice,{logoOpacity:.45,frame:'auto',...style},'Считай вместе со мной: 5 киллов',fps)};
};
test('length and frame rate follow the voice and the recording',()=>{
  assert.ok(reelSeconds(18.2,30)>=18.3&&reelSeconds(18.2,60)<=18.7);
  assert.equal(outputFps([{fps:59.8}]),60);assert.equal(outputFps([{fps:59.8},{fps:30}]),30);for(const fps of [39,41,46.68,48])assert.equal(outputFps([{fps},{fps:60}]),48,'the motion of the recording stays');assert.equal(outputFps([{fps:25}]),30);
});
test('the reel passes the renderer\'s own checks with one finished sound and nothing of the recording\'s own',()=>{
  for(const fps of [30,48,60] as const){
    const {edit,settings}=reel(fps),seconds=reelSeconds(voice.duration,fps),id=(c:string)=>'sound-'+c.repeat(64),track=(c:string)=>({file:mix,soundId:id(c)});
    // The project has three tracks, the video gets the ready mix all the same.
    const project=withTracks(settings,soundId,{tracks:{voice:track('b'),shots:track('c'),music:track('d')},voiceVolume:.9},'Урал');
    const request={...exportRequest(edit,[source],project,voice,mix,seconds),signal:undefined,onProgress:undefined},used=request.settings;
    const plan=validateExportRequest(request);
    assert.deepEqual([plan.width,plan.height],[1080,1920]);
    assert.ok(plan.duration>=18.3&&plan.duration<=18.7);
    assert.equal(plan.clips.reduce((n,c)=>n+c.frames-c.contentFrames,0),0,'no frozen frame at the end');
    const command=buildFinalCommand({listPath:'list',outputPath:'out.mp4',musicPath:'mix',settings:used,duration:plan.duration}),line=command.join(' ');
    assert.deepEqual([request.music!.file,used.musicStart,used.musicVolume,used.gameVolume,used.soundLayers,request.soundLayers],[mix,0,1,0,undefined,[]]);
    assert.equal(command.filter(a=>a==='-i').length,2);assert.match(line,/\[0:a:0\]volume=0,/);
    assert.match(line,/-ss 0 -t 18\.\d+ -i mix/);assert.doesNotMatch(line,/atempo|aloop|stream_loop/);
    assert.match(line,/alimiter=limit=0\.95/);assert.match(line,/-b:a 256k -ar 48000/);
  }
});
test('the sound knows every piece at its place in the reel, the kills and the real cuts',()=>{
  const {edit}=reel(48),plan=soundPlan(edit,[source],new Map([[id,{cuts:[7.5]}]]),48),{segments}=edit;
  assert.equal(plan.pieces.length,segments.length);let passed=0;
  for(const [i,p] of plan.pieces.entries()){assert.deepEqual([p.file,p.start,p.duration,p.joints],[file,segments[i].start,segments[i].duration,[7.5]]);assert.ok(Math.abs(p.at-passed)<1/48&&Math.abs(p.at*48-Math.round(p.at*48))<1e-6);passed+=p.duration;}
  assert.equal(plan.kills.length,edit.scenes.flatMap(s=>s.events).length);assert.ok(plan.kills.every((t,i)=>t>=(plan.kills[i-1]??0)&&t<passed));assert.ok(Math.abs(plan.kills[0]-edit.payoff)<.05);
  assert.deepEqual(plan.cuts,plan.pieces.slice(1).map(p=>p.at));
  // One long moment that was only split has no cut in it.
  const [first]=segments,half={...edit,segments:[{...first,duration:1},{...first,id:'x',start:first.start+1,duration:first.duration-1}],scenes:[edit.scenes[0],{...edit.scenes[0],events:[]}]};
  assert.deepEqual(soundPlan(half,[source],new Map(),48).cuts,[]);
});
test('for the editor the narration stays the main sound, the shots and the tune lie over it',()=>{
  const {settings}=reel(),id=(c:string)=>'sound-'+c.repeat(64),track=(c:string)=>({file:mix,soundId:id(c)}),tracks={voice:track('b'),shots:track('c'),music:track('d')};
  const usual=withTracks(settings,soundId,{tracks,voiceVolume:.9},'Урал Монтайшн');
  assert.deepEqual([usual.gameVolume,usual.musicVolume,usual.voiceSubtitles!.soundId],[0,.9,soundId]);
  assert.deepEqual(usual.soundLayers,[{soundId:id('c'),name:'Выстрелы',start:0,volume:1},{soundId:id('d'),name:'Урал Монтайшн',start:0,volume:1}]);
  // A narration that must be louder than its file comes as a ready track, and its words go with it.
  const louder=withTracks(usual,soundId,{tracks:{...tracks,music:null},voiceVolume:null},null);
  assert.deepEqual([louder.musicVolume,louder.voiceSubtitles!.soundId,louder.soundLayers!.map(l=>l.name)],[1,id('b'),['Выстрелы']]);
  assert.equal('soundLayers' in withTracks(usual,soundId,{tracks:{voice:track('b'),shots:null,music:null},voiceVolume:1},null),false);
});
test('captions make room only for subtitles that are really in the chosen pieces',()=>{
  const {edit}=reel(),place=(times:{start:number;end:number}[])=>reelSettings(edit,new Map([[id,{...scan(),words:{times,top:.64,bottom:.7}}]]),voice,{logoOpacity:.45,frame:'auto'},'Кто тут ещё живой?',30).captions!.y;
  const {start,duration}=edit.segments[1],none=place([]);
  assert.equal(place([{start:58,end:60}]),none);assert.notEqual(place([{start,end:start+duration}]),none);
});
test('a title of two or of three lines ends above the first target',()=>{
  const {edit}=reel(),title=(text:string,cut=0)=>reelSettings(edit,new Map([[id,scan()]]),voice,{logoOpacity:.45,frame:'auto',cut},text,30).introTitle!;
  const three=title('Первый, второй, третий, кто дальше?'),two=title('Без разминки, сразу в бой');
  assert.deepEqual([three.text.split('\n').length,two.text.split('\n').length],[3,2]);assert.deepEqual([three.y,two.y],[.19,.19]);
  assert.deepEqual([title('Первый, второй, третий, кто дальше?',.15).y,title('Без разминки, сразу в бой',.15).y],[.19,.19]);
});
test('the voice and its words do not depend on the chosen moments',()=>{
  const edits=planEdits([{...eight,sourceId:id,events:eight.events.map(e=>({...e,sourceId:id}))}],reelSeconds(voice.duration,30),30,DEFAULT_TASTE,4);
  const [a,b]=edits.slice(0,2).map(edit=>reelSettings(edit,new Map([[id,scan()]]),voice,{logoOpacity:.45,frame:'auto'},'Один и тот же',30));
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
