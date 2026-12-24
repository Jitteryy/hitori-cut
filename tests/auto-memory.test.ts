import test from 'node:test';
import assert from 'node:assert/strict';
import {EMPTY_KIT,KitProblem,openKit,parseWordsFile,pickSetupFiles,readKit,speechLevel,withVoice,wordsFile,writeKit,type VoiceKit} from '../src/auto/kit';
import {addReel,addUnsuitable,addUsed,alreadyUsed,avoidedClips,countRatings,forgetRatings,linkedClips,readMemory,toggleComplaint,usedClips,writeMemory,type Memory,type ReelRecord} from '../src/auto/memory';
import {BATCH,shortlist} from '../src/auto/pick';
import {DEFAULT_TASTE} from '../src/auto/plan';
import {describeRules,rulesFrom} from '../src/auto/ratings';
import {sameFights} from '../src/auto/reposts';
import {BUILT_IN_PHRASES} from '../src/auto/titles';
import type {Feedback} from '../src/discovery';
import type {Clip} from '../src/metro-feed';

const store=(initial:Record<string,string>={})=>{const data=new Map(Object.entries(initial));return {data,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};};
const none={kills:0,gaps:0,quality:0,effects:0};
const empty:Memory={reels:[],unsuitable:[],used:[],forgiven:0};
const reel=(id:string,extra:Partial<ReelRecord>={}):ReelRecord=>({id,at:1000,title:'Т',phrase:'Т',name:'т.mp4',duration:18.5,clips:['clip-'+id],patterns:[[3,8,13,19,26]],signature:'s',opening:'o',complaints:[],...extra});

test('history survives a restart, a damaged note starts over, and a full disk does not break the edit',()=>{
  const disk=store(),memory=addUnsuitable(addReel(empty,reel('1',{video:'video-1',draft:true,complaints:['gaps']})),{id:'x',at:5,why:'fights'});
  assert.equal(writeMemory(memory,disk),true);assert.deepEqual(readMemory(disk),memory);
  assert.deepEqual(readMemory(store({'hitori-cut:auto-memory:v1':'{"reels":[{"id":5}],"unsuitable":"no"}'})),empty);
  assert.deepEqual(readMemory(store({'hitori-cut:auto-memory:v1':'broken'})),empty);
  assert.equal(writeMemory(memory,{getItem:()=>null,setItem:()=>{throw new Error('full');}}),false);
});
test('clips refused for their fights by older rules get another chance, the others stay refused',()=>{
  const disk=store({'hitori-cut:auto-memory:v1':JSON.stringify({unsuitable:[{id:'mistaken',at:5,why:'fights'},{id:'unreadable',at:6,why:'codec'}]})}),memory=readMemory(disk);
  assert.deepEqual(memory.unsuitable,[{id:'unreadable',at:6,why:'codec'}]);
  const later=addUnsuitable(memory,{id:'calm',at:7,why:'fights'});writeMemory(later,disk);assert.deepEqual(readMemory(disk),later);
});
test('used clips never come back, a failed download only waits',()=>{
  let memory=addReel(empty,reel('1'));
  memory=addUnsuitable(addUnsuitable(addUnsuitable(memory,{id:'boring',at:0,why:'fights'}),{id:'broken',at:0,why:'file'}),{id:'down',at:0,why:'busy'});
  const at=(minutes:number)=>[...avoidedClips(memory,minutes*60_000)].sort();
  assert.deepEqual(at(5),['boring','broken','clip-1','down']);
  assert.deepEqual(at(11),['boring','broken','clip-1']);
  assert.deepEqual(at(25*60),['boring','clip-1']);
});
test('links from a list of finished videos are remembered as used clips',()=>{
  const a='3x'+'a'.repeat(13),b='3x'+'b'.repeat(13),text=`24.12.2026 | https://www.kuaishou.com/short-video/${a} | Готовые видео/Автомонтаж 24.12.2026 03-18-58 Парой пришли.mp4\r\n24.12.2026 | https://www.kuaishou.com/short-video/${b}?share=1 | x.mp4\r\n${a} short-video/${a}`;
  assert.deepEqual(linkedClips(text),[a,b]);
  assert.deepEqual(linkedClips(`https://www.kuaishou.com/short-video/${a}zz https://www.kuaishou.com/short-video/3xSHORT ничего`),[]);
  const disk=store(),memory=addUsed(addUsed(addReel(empty,reel('1',{clips:[a],shown:[3.21,8.1]})),[a]),[b,b]);
  writeMemory(memory,disk);assert.deepEqual(readMemory(disk),memory);assert.deepEqual(readMemory(disk).used,[a,b]);
  assert.deepEqual([...usedClips(memory)],[[a,2],[b,1]]);assert.deepEqual([...avoidedClips(memory,9e9)].sort(),[a,b]);
  // A strange note does not get in.
  assert.deepEqual(readMemory(store({'hitori-cut:auto-memory:v1':JSON.stringify({used:[a,5,null,'x','3x../../etc'],reels:[{...reel('1'),shown:[1,'2',null,3]}]})})),{...empty,used:[a],reels:[reel('1',{shown:[1,3]})]});
});
test('the same fights under another ID are recognised, other fights are not',()=>{
  const fights=[3.2,8.1,13.4,19,26.6],same=(a:number[],b:number[])=>sameFights({times:a},{times:b});
  assert.ok(same(fights,fights.map(t=>t-2.7)),'trimmed at the start');
  assert.ok(!same(fights,[2,9.4,12,21.7,25.1]));
  assert.ok(!same([1,2,3],[1,2,3]),'too few to be sure');
  assert.ok(!same(fights,[1,...fights.slice(1)]),'four in step may be chance');
  assert.ok(alreadyUsed(addReel(empty,reel('1',{patterns:[fights]})),{times:fights.map(t=>t+.05)},()=>undefined));
});
test('kills that fall into step by chance are no repost: the picture has to agree',()=>{
  // Two real recordings of the feed. Five of the seven moments meet, and one of the best clips was never offered because of that.
  const short=[5.3,12.5,16.7,18.5,29,35.3,35.6],long=[1.9,4.3,8.2,15.7,30.1,37.5,41.2,42.1,43,44,54.4,60.8,61.2,81.7,98.1,105,121.3,128.7,131.6,139.8];
  assert.ok(!sameFights({times:short},{times:long}));
  // The brightness decides when both are known: a darker, trimmed copy is found by four kills, another picture is not.
  const light=Array.from({length:80},(_,i)=>90+50*Math.sin(i*i/40)),fights=[3.2,8.1,13.4,19,26.6],copy={times:fights.slice(1).map(t=>t-4),light:light.slice(8).map(v=>v*.8+6)};
  assert.ok(sameFights({times:fights,light},copy));assert.ok(sameFights(copy,{times:fights,light}));
  assert.ok(!sameFights({times:fights,light},{...copy,light:[...copy.light].reverse()}));
  assert.ok(!sameFights({times:fights,light},{times:fights.map(t=>t-2),light:light.map((_,i)=>90+50*Math.cos(i/3))}),'all five in step, another picture');
  // A video made here keeps only the moments; the picture comes from the numbers of its clip.
  const memory=addReel(empty,reel('1',{clips:['one'],patterns:[fights]})),asked:string[]=[],about=(id:string)=>{asked.push(id);return {times:fights,light};};
  assert.ok(alreadyUsed(memory,copy,about));assert.deepEqual(asked,['one']);
  assert.ok(!alreadyUsed(memory,{...copy,light:[...copy.light].reverse()},about));
  assert.ok(alreadyUsed({...empty,used:['3x'+'a'.repeat(13)]},copy,about));assert.ok(!alreadyUsed({...empty,used:['3x'+'a'.repeat(13)]},copy,()=>undefined));
});
test('complaints move plain numbers, are explained in words and can be put back',()=>{
  let memory=addReel(addReel(empty,reel('1')),reel('2',{at:2000}));
  assert.deepEqual(rulesFrom(countRatings(memory)).maxLead,DEFAULT_TASTE.maxLead);assert.deepEqual(describeRules(none),[]);
  memory=toggleComplaint(toggleComplaint(toggleComplaint(memory,'1','gaps'),'2','kills'),'2','quality');
  const rules=rulesFrom(countRatings(memory));
  assert.ok(rules.maxLead<DEFAULT_TASTE.maxLead);assert.ok(rules.minConfidence>DEFAULT_TASTE.minConfidence);assert.ok(rules.minClarity>rulesFrom(none).minClarity);
  assert.equal(describeRules(countRatings(memory)).length,3);
  assert.equal(countRatings(toggleComplaint(memory,'1','gaps')).gaps,0,'pressed again');
  assert.equal(rulesFrom({...none,kills:2}).knocks,false);
  // The person's own wish for the look before the shot, and pauses shorten it.
  assert.equal(rulesFrom(none).look,DEFAULT_TASTE.look);assert.equal(rulesFrom(none,true,2).look,2);assert.equal(rulesFrom({...none,gaps:1},true,2).look,.9);assert.equal(rulesFrom({...none,gaps:1},true,.6).look,.6);
  assert.equal(readKit({getItem:()=>JSON.stringify({look:1.8}),setItem(){}}).look,1.8);assert.equal(readKit({getItem:()=>JSON.stringify({look:9}),setItem(){}}).look,DEFAULT_TASTE.look);
  assert.equal(rulesFrom({...none,effects:1}).punch,false);assert.equal(rulesFrom({...none,effects:2}).accents,false);assert.equal(rulesFrom(none,false).punch,false);
  assert.deepEqual(countRatings(forgetRatings(memory,3000)),none);
});

const id=(c:string)=>'sound-'+c.repeat(64),voice=(c:string,extra:Partial<VoiceKit>={}):VoiceKit=>({soundId:id(c),name:'voice',duration:18.2,level:-18,words:[{start:.1,end:.5,text:'сегодня',accent:true}],...extra});
test('the setup is kept, bad parts are dropped and a new voice does not erase the corrected words of the old one',()=>{
  const disk=store();
  assert.deepEqual(readKit(disk),EMPTY_KIT);
  const kit=withVoice(withVoice(EMPTY_KIT,voice('a')),voice('b'));
  writeKit({...kit,effects:false,frame:'whole',gameVolume:.2,phrases:['Своя фраза']},disk);
  const again=readKit(disk);
  assert.deepEqual(again.voices.map(v=>v.soundId),[id('b'),id('a')]);assert.equal(again.voices[1].words[0].accent,true);
  assert.deepEqual([again.effects,again.frame,again.gameVolume,again.phrases],[false,'whole',.2,['Своя фраза']]);
  assert.equal(withVoice(again,voice('a')).voices[0].soundId,id('a'));
  const damaged=readKit(store({'hitori-cut:auto-kit:v1':JSON.stringify({voices:[{soundId:'../x'},voice('c')],music:{soundId:'no'},logoOpacity:7,phrases:[1,'']})}));
  assert.deepEqual([damaged.voices.length,damaged.music,damaged.logoOpacity],[1,null,EMPTY_KIT.logoOpacity]);assert.ok(damaged.phrases.length>5);
});
test('an untouched list of titles grows with the site, a changed one stays as it was typed',()=>{
  const read=(phrases:string[])=>readKit(store({'hitori-cut:auto-kit:v1':JSON.stringify({voices:[voice('a')],phrases})})).phrases;
  assert.deepEqual(read(BUILT_IN_PHRASES.slice(0,22)),[...BUILT_IN_PHRASES]);
  assert.deepEqual(read([...BUILT_IN_PHRASES.slice(0,21),'Моя строка тут']),[...BUILT_IN_PHRASES.slice(0,21),'Моя строка тут']);
});
test('a lost file is named, so the person knows what to connect again',async()=>{
  const file=new File(['v'],'voice.mp3'),load=async(sound:string)=>{if(sound!==id('a'))throw new Error('gone');return file;};
  await assert.rejects(openKit(EMPTY_KIT,load),KitProblem);
  await assert.rejects(openKit(withVoice(EMPTY_KIT,voice('b')),load),/«voice».*ещё раз.*Слова и настройки остались/s);
  await assert.rejects(openKit({...withVoice(EMPTY_KIT,voice('a')),music:{soundId:id('d'),name:'фон',volume:.07}},load),/«фон»/);
  assert.equal((await openKit(withVoice(EMPTY_KIT,voice('a')),load)).voiceFile,file);
});
test('from a folder only the narration and its words are taken',()=>{
  const file=(name:string,type='')=>new File(['x'],name,{type}),folder=[file('reference.mp4','video/mp4'),file('hsoftt.png','image/png'),file('voice.mp3','audio/mpeg'),file('voice-слова.json','application/json'),file('CLAUDE.txt','text/plain')];
  const picked=pickSetupFiles(folder);
  assert.equal(picked.voice?.name,'voice.mp3');assert.deepEqual(picked.words.map(f=>f.name),['voice-слова.json']);
  assert.equal(pickSetupFiles([file('a.mp3','audio/mpeg'),file('b.wav','audio/wav')]).voice,null,'two unknown sounds are not guessed');
  assert.equal(pickSetupFiles([file('моя озвучка.m4a'),file('b.wav','audio/wav')]).voice?.name,'моя озвучка.m4a');
  assert.deepEqual(parseWordsFile(wordsFile(voice('a'))),{sound:id('a'),words:voice('a').words});
  assert.equal(parseWordsFile('{"format":"other"}'),null);assert.equal(parseWordsFile('not json'),null);
});
test('the level of speech ignores its pauses',()=>{
  const rate=48000,samples=new Float32Array(rate*2);for(let i=0;i<rate;i++)samples[i]=.2*Math.sin(i*.1);
  assert.ok(Math.abs(speechLevel(samples,rate)-20*Math.log10(.2/Math.SQRT2))<.5);
});

const clip=(name:string,extra:Partial<Clip>={}):Clip=>({id:name,url:'https://www.kuaishou.com/short-video/'+name,title:name,author:name,duration:60,preview:'https://a.kwimgs.com/upic/a.mp4',added:1_700_000_000,clarity:.9,size:.8,coverage:.8,fight:.9,likeness:.8,ratio:16/9,moments:[2,8,14,20,26,32,38,44],style:[],...extra});
const feedback:Feedback={approved:[],rejected:[]};
test('previews are ranked before anything is downloaded, without copies, used and skipped clips',()=>{
  const pick=(clips:Clip[],avoid:string[]=[],votes:Feedback=feedback,ratings=none)=>shortlist(clips,votes,new Set(avoid),rulesFrom(ratings),18.5).map(c=>c.id);
  assert.deepEqual(pick([clip('weak',{moments:[1,2,3],fight:.3,coverage:.3}),clip('best'),clip('used')],['used']),['best','weak']);
  assert.deepEqual(pick([clip('skipped1'),clip('kept')],[],{approved:[],rejected:['skipped1']}),['kept']);
  assert.deepEqual(pick([clip('short',{duration:9}),clip('long',{duration:400}),clip('calm',{moments:[1]}),clip('blurred',{clarity:.2})]),[]);
  assert.equal(pick([clip('a',{author:'x',title:'t'}),clip('b',{author:'x',title:'t'})]).length,1,'posted twice');
  assert.equal(pick(Array.from({length:8},(_,i)=>clip('s'+i,{author:'one'}))).length,3,'one author does not fill the list');
  assert.equal(pick(Array.from({length:30},(_,i)=>clip('m'+i))).length,BATCH);
  assert.deepEqual(pick([clip('soft',{clarity:.7}),clip('sharp',{clarity:.96})],[],feedback,{...none,quality:3}),['sharp']);
});
