import test from 'node:test';
import assert from 'node:assert/strict';
import {changedKit,changedWord,EMPTY_KIT,KitProblem,openKit,parseWordsFile,readKit,sortSetupFiles,speechLevel,voiceName,voiceTurns,withVoice,wordsFile,writeKit,type Kit,type VoiceKit} from '../src/auto/kit';
import {addReel,addUnsuitable,addUsed,alreadyUsed,avoidedClips,countRatings,failedClips,forgetRatings,joinMemory,lastUses,linkedClips,namedClips,poorClips,readMemory,toggleComplaint,usedClips,writeMemory,type Memory,type ReelRecord} from '../src/auto/memory';
import {BATCH,shortlist} from '../src/auto/pick';
import {DEFAULT_TASTE,findScenes} from '../src/auto/plan';
import {describeRules,rulesFrom} from '../src/auto/ratings';
import {sameFights} from '../src/auto/reposts';
import {BUILT_IN_PHRASES,parsePhrases} from '../src/auto/titles';
import type {Feedback} from '../src/discovery';
import {readPast,readStock} from '../src/youtube/keep';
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
  // The number of the first reel, for browsers that share one work.
  const mine={...memory,turn:41,elsewhere:{['3x'+'a'.repeat(13)]:2}},notes=store();writeMemory(mine,notes);assert.deepEqual(readMemory(notes),mine);assert.equal(joinMemory(mine,memory).turn,41);
  for(const turn of [-1,1.5,'7',null])assert.ok(!('turn' in readMemory(store({'hitori-cut:auto-memory:v1':JSON.stringify({turn})}))));
  assert.deepEqual(readMemory(store({'hitori-cut:auto-memory:v1':JSON.stringify({elsewhere:{['3x'+'b'.repeat(13)]:1,['3x'+'c'.repeat(13)]:0,['3x'+'d'.repeat(13)]:'2',other:1}})})).elsewhere,{['3x'+'b'.repeat(13)]:1});
  assert.equal(writeMemory(memory,{getItem:()=>null,setItem:()=>{throw new Error('full');}}),false);
});
test('two tabs share one history: nothing of either is lost, and of a reel that both know the first one counts',()=>{
  const a=addUnsuitable(addReel(addReel(empty,reel('1',{at:1,complaints:['gaps']})),reel('3',{at:3})),{id:'x',at:5,why:'busy'}),b=addUsed(addUnsuitable(addReel(addReel(empty,reel('1',{at:1})),reel('2',{at:2})),{id:'x',at:9,why:'file'}),['used']);
  const both=joinMemory(a,b);
  assert.deepEqual(both.reels.map(r=>[r.id,r.complaints]),[['1',['gaps']],['2',[]],['3',[]]],'in the order in which they were made');assert.deepEqual(both.unsuitable,[{id:'x',at:9,why:'file'}],'the later word about a clip');assert.deepEqual(both.used,['used']);
  assert.deepEqual(joinMemory(b,a).reels[0].complaints,[]);assert.deepEqual(joinMemory(a,a),a);
  // The oldest records give way as always, and their clips stay used.
  const many=(from:number)=>Array.from({length:100},(_,i)=>reel('r'+(from+i),{at:from+i})).reduce(addReel,empty),full=joinMemory(many(100),many(1));
  assert.equal(full.reels.length,150);assert.equal(usedClips(full).size,199);assert.equal(full.reels.at(-1)!.id,'r199');
});
test('clips refused for their fights by older rules get another chance, the others stay refused',()=>{
  const disk=store({'hitori-cut:auto-memory:v1':JSON.stringify({unsuitable:[{id:'mistaken',at:5,why:'fights'},{id:'unreadable',at:6,why:'codec'}]})}),memory=readMemory(disk);
  assert.deepEqual(memory.unsuitable,[{id:'unreadable',at:6,why:'codec'}]);
  const later=addUnsuitable(memory,{id:'calm',at:7,why:'fights'});writeMemory(later,disk);assert.deepEqual(readMemory(disk),later);
});
test('a clip with a foreign name is only for the person, until names are judged by other rules',()=>{
  const disk=store(),memory=addUnsuitable(addUnsuitable(addUnsuitable(empty,{id:'sticker',at:5,why:'name'}),{id:'half',at:6,why:'name',length:20}),{id:'soft',at:7,why:'poor'});
  writeMemory(memory,disk);assert.deepEqual(readMemory(disk),memory);
  assert.deepEqual([[...avoidedClips(memory,8)],[...namedClips(memory,20)],[...namedClips(memory,12)],[...poorClips(memory)]],[[],['sticker','half'],['sticker'],['sticker','half','soft']]);
  const older=JSON.parse(disk.getItem('hitori-cut:auto-memory:v1')!);disk.setItem('hitori-cut:auto-memory:v1',JSON.stringify({...older,refusals:older.refusals-1}));
  assert.deepEqual(readMemory(disk).unsuitable.map(u=>u.id),['soft']);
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
  assert.equal(rulesFrom(none).look,DEFAULT_TASTE.look);assert.equal(rulesFrom(none,true,2).look,2);assert.equal(rulesFrom({...none,gaps:1},true,2).look,.65);assert.equal(rulesFrom({...none,gaps:1},true,.6).look,.6);
  const stored=(value:object)=>readKit({getItem:()=>JSON.stringify(value),setItem(){}}).look;assert.equal(stored({look:1.8}),1.8);assert.equal(stored({look:9}),DEFAULT_TASTE.look);
  // Every kit of the versions before holds the usual look of that time. Whoever moves the slider there now keeps it.
  let kept='';writeKit({...EMPTY_KIT,look:1.3},{getItem:()=>null,setItem:(_,value)=>{kept=value;}});assert.deepEqual([stored({look:1.3}),stored(JSON.parse(kept))],[DEFAULT_TASTE.look,1.3]);assert.ok(DEFAULT_TASTE.look<1);
  assert.equal(rulesFrom({...none,effects:1}).punch,false);assert.equal(rulesFrom({...none,effects:2}).accents,false);assert.equal(rulesFrom(none,false).punch,false);
  assert.deepEqual(countRatings(forgetRatings(memory)),none);
});

test('a complaint counts from the first one, also about a reel made before the ratings were reset',()=>{
  // A doubtful kill has .74, a confirmed one at least .8.
  assert.ok(rulesFrom({...none,kills:1}).minConfidence>.74);assert.ok(rulesFrom({...none,kills:1}).minConfidence<=.8);assert.equal(rulesFrom({...none,kills:1}).knocks,true);
  const disk=store(),before=toggleComplaint(addReel(empty,reel('1')),'1','gaps'),reset=forgetRatings(before);
  assert.deepEqual(countRatings(reset),none);const again=toggleComplaint(reset,'1','kills');assert.deepEqual(countRatings(again),{...none,kills:1});
  writeMemory(again,disk);assert.deepEqual(countRatings(readMemory(disk)),{...none,kills:1});
  // What an earlier version had reset stays reset.
  const old=readMemory(store({'hitori-cut:auto-memory:v1':JSON.stringify({reels:[reel('1',{complaints:['gaps']}),reel('2',{at:5000,complaints:['kills']})],forgiven:3000})}));assert.deepEqual(countRatings(old),{...none,kills:1});
});
test('the first complaint about weak kills takes only the doubtful moments away, the second one the knocks too',()=>{
  const moment=(result:number,kind:'elimination'|'knock',confidence:number)=>({id:kind+result,sourceId:'a',kind,start:result-1.4,action:result-.3,result,end:result+1.5,confidence,evidence:['notice' as const],own:true,area:null});
  // A line of the game gives a knock .66 to .86, and .74 is a moment that was not read for sure.
  const events=[moment(5,'knock',.66),moment(12,'knock',.7),moment(19,'knock',.76),moment(26,'knock',.74),moment(33,'elimination',.74),moment(40,'elimination',.84),moment(47,'knock',.82)];
  const taken=(kills:number)=>findScenes({sourceId:'a',duration:60,events,shots:[{start:0,end:60}]},rulesFrom({...none,kills})).flatMap(s=>s.events).map(e=>e.kind[0]+e.confidence);
  assert.deepEqual(taken(0),['k0.66','k0.7','k0.76','k0.74','e0.74','e0.84','k0.82']);
  assert.deepEqual(taken(1),['k0.66','k0.7','k0.76','e0.84','k0.82']);
  assert.deepEqual(taken(2),['e0.84']);
});
test('long titles are cut before a mark in braces, never inside it',()=>{
  const long='Очень длинная надпись для начала ролика, которая кончается {киллы}',kept=parsePhrases(long)[0];
  assert.ok(kept.length<=60);assert.doesNotMatch(kept,/[{}]/);assert.equal(kept,'Очень длинная надпись для начала ролика, которая кончается');
  assert.equal(parsePhrases('{киллы} и ещё сорок знаков после них, чтобы строка стала длинной')[0].startsWith('{киллы} и ещё'),true);
  assert.equal(readKit(store({'hitori-cut:auto-kit:v1':JSON.stringify({phrases:[long]})})).phrases[0],kept);
});
const id=(c:string)=>'sound-'+c.repeat(64),voice=(c:string,extra:Partial<VoiceKit>={}):VoiceKit=>({soundId:id(c),name:'voice',duration:18.2,level:-18,words:[{start:.1,end:.5,text:'сегодня',accent:true}],...extra});
test('the setup is kept, bad parts are dropped and a new voice does not erase the corrected words of the old one',()=>{
  const disk=store();
  assert.deepEqual(readKit(disk),EMPTY_KIT);
  const kit=withVoice(withVoice(EMPTY_KIT,voice('a')),voice('b'));
  writeKit({...kit,effects:false,frame:'whole',shots:{on:true,volume:1.4},phrases:['Своя фраза']},disk);
  const again=readKit(disk);
  assert.deepEqual(again.voices.map(v=>v.soundId),[id('a'),id('b')]);assert.equal(again.voices[0].words[0].accent,true);
  assert.deepEqual([again.effects,again.frame,again.shots,again.phrases],[false,'whole',{on:true,volume:1.4},['Своя фраза']]);
  const renamed=withVoice(again,voice('a',{name:'новое имя',off:true}));assert.deepEqual(renamed.voices.map(v=>v.name),['новое имя','voice'],'it keeps its place');
  writeKit(renamed,disk);assert.deepEqual(readKit(disk).voices.map(v=>v.off),[true,undefined]);
  const damaged=readKit(store({'hitori-cut:auto-kit:v1':JSON.stringify({voices:[{soundId:'../x'},voice('c')],music:{soundId:'no'},logoOpacity:7,phrases:[1,'']})}));
  assert.deepEqual([damaged.voices.length,damaged.tunes,damaged.music,damaged.logoOpacity],[1,[],{on:true,volume:1},EMPTY_KIT.logoOpacity]);assert.ok(damaged.phrases.length>5);
});
test('a setting changes only itself: narrations and tunes that came in meanwhile stay',()=>{
  const before:Kit={...EMPTY_KIT,voices:[voice('a'),voice('b')],tunes:[{soundId:id('1'),name:'Первая'}]},now:Kit={...before,voices:[voice('a',{words:[{start:.1,end:.5,text:'исправлено'}]}),voice('b'),voice('c')],tunes:[...before.tunes,{soundId:id('2'),name:'Вторая'}],look:2};
  const louder=changedKit(before,{...before,music:{on:true,volume:1.5}},now);
  assert.deepEqual(louder,{...now,music:{on:true,volume:1.5}});
  // One narration is switched off, one is taken off the list, one is new on the page.
  const edited=changedKit(before,{...before,voices:[voice('a',{off:true}),voice('d')],tunes:[{soundId:id('3'),name:'Третья'},...before.tunes]},now);
  assert.deepEqual(edited.voices.map(v=>[v.soundId.at(-1),v.off]),[['a',true],['d',undefined],['c',undefined]]);assert.deepEqual(edited.tunes.map(t=>t.soundId.at(-1)),['3','1','2'],'the chosen tune is the current one');assert.equal(edited.look,2);assert.equal(edited.voices[0].words[0].text,'исправлено');
  assert.deepEqual(changedKit(before,before,now),now);
});
test('a word that is moved never runs into its neighbours, and a narration saved with such words comes back',()=>{
  const words=[{start:1,end:1.5,text:'раз'},{start:1.5,end:1.52,text:'и'},{start:1.52,end:2,text:'два'}],whole=(list:typeof words)=>list.every((w,i)=>w.end>w.start&&w.start>=(list[i-1]?.end??0));
  for(const patch of [{text:'но'},{start:1.2},{start:9},{end:1.4},{end:5},{start:0,end:0}])for(const at of [0,1,2])assert.ok(whole(changedWord(words,at,patch,2.1) as typeof words),JSON.stringify([at,patch]));
  assert.deepEqual(changedWord(words,1,{text:'но'},2.1)[1],{start:1.5,end:1.52,text:'но'},'another text does not move it');assert.deepEqual(changedWord(words,0,{end:1.3},2.1)[0],{start:1,end:1.3,text:'раз'});assert.ok(!('accent' in changedWord(words,0,{accent:undefined},2.1)[0]));
  // An earlier version could save this, and then the whole narration was gone after a restart.
  const [back]=readKit(store({'hitori-cut:auto-kit:v1':JSON.stringify({turns:true,voices:[voice('a',{words:[{start:1,end:1.5,text:'раз'},{start:1.48,end:1.52,text:'и'},{start:1.52,end:2,text:'два'}]})]})})).voices;
  assert.deepEqual(back?.words.map(w=>[w.start,w.end,w.text]),[[1,1.5,'раз'],[1.5,1.52,'и'],[1.52,2,'два']]);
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
  assert.equal((await openKit(withVoice(EMPTY_KIT,voice('a')),load)).voiceFile,file);
});
const file=(name:string,type='',path='')=>{const f=new File([name],name,{type});return path?Object.defineProperty(f,'webkitRelativePath',{value:path}):f;};
const sort=(files:File[],long:Record<string,number>={})=>sortSetupFiles(files,async f=>{if(long[f.name]===-1)throw new Error('не читается');return long[f.name]??18;});
test('from a folder the narrations, their words and the tunes are taken, pictures and videos are not read',async()=>{
  const folder=[file('reference.mp4','video/mp4'),file('hsoftt.png','image/png'),file('voice.mp3','audio/mpeg'),file('voice-слова.json','application/json'),file('CLAUDE.txt','text/plain'),file('ural mountains.mp3'),file('Всё сразу.hitori-sounds'),file('сломан.mp3')];
  const pile=await sort(folder,{'ural mountains.mp3':114,'сломан.mp3':-1});
  assert.deepEqual([pile.voices.map(v=>[v.file.name,v.sure]),pile.words.map(f=>f.name),pile.tunes.map(f=>f.name),pile.packs.map(f=>f.name)],[[['voice.mp3',true]],['voice-слова.json'],['ural mountains.mp3'],['Всё сразу.hitori-sounds']]);
  assert.match(pile.problems[0],/«сломан» не добавилась. не читается/);
  assert.deepEqual(parseWordsFile(wordsFile(voice('a'))),{sound:id('a'),words:voice('a').words});
  assert.equal(parseWordsFile('{"format":"other"}'),null);assert.equal(parseWordsFile('not json'),null);
});
test('a folder of folders gives every narration its own name and leaves out what was put aside',async()=>{
  const way=(path:string)=>file(path.split('/').at(-1)!,'audio/mpeg',path),list=[2,1].flatMap(n=>[10,2].map(t=>way(`Озвучка чита/Энергичный ${n}/Текст ${t}.mp3`)));
  const pile=await sort([...list,way('Озвучка чита/старое/Озвучка 1.mp3'),way('Озвучка чита/Голос 5.mp3'),way('Озвучка чита/фон.mp3')],{'фон.mp3':140});
  assert.deepEqual(pile.voices.map(v=>voiceName(v.file)),['Озвучка чита / Голос 5','Энергичный 1 / Текст 2','Энергичный 1 / Текст 10','Энергичный 2 / Текст 2','Энергичный 2 / Текст 10']);
  assert.deepEqual(pile.tunes.map(f=>f.name),['фон.mp3']);
  assert.equal(voiceName(way('Hitori-AI-Edit/voice.mp3')),'voice');assert.equal(voiceName(file('моя_озвучка.m4a')),'моя озвучка');
});
test('narrations take turns: the one that was silent longest speaks, and the next one is known beforehand',()=>{
  const names=['Энергичный 1 / Текст 1','Энергичный 1 / Текст 2','Энергичный 2 / Текст 1','Энергичный 2 / Текст 2'],voices=[...'cadb'].map((c,i)=>voice(c,{name:names[i]}));
  const told:{voice?:string}[]=[{}];for(let i=0;i<12;i++)told.push({voice:voiceTurns(voices,told)[0].soundId});
  const heard=told.slice(1).map(r=>r.voice);
  for(const round of [0,4,8])assert.equal(new Set(heard.slice(round,round+4)).size,4,'all of them before one returns');
  assert.ok(heard.every((v,i)=>v!==heard[i-1]));
  const name=(i:number)=>voices.find(v=>v.soundId===heard[i])!.name.split(' / ');assert.ok(name(1).every((part,i)=>part!==name(0)[i]),'another speaker with another text follows');
  // Three speakers with the same five texts: nobody hears a text or a speaker twice in a row.
  const many=[1,2,3].flatMap(s=>[1,2,3,4,5].map(t=>voice(`${s*7%10}${t*3%10}`,{name:`Энергичный ${s} / Текст ${t}`}))),said:{voice?:string}[]=[];
  for(let i=0;i<45;i++)said.push({voice:voiceTurns(many,said)[0].soundId});
  const spoken=said.map(r=>many.find(v=>v.soundId===r.voice)!.name.split(' / '));
  for(const part of [0,1])assert.deepEqual(spoken.flatMap((s,i)=>i&&s[part]===spoken[i-1][part]?[i]:[]),[],`part ${part}`);
  assert.equal(new Set(spoken.slice(0,15).map(String)).size,15);
  assert.equal(voiceTurns(voices,told,new Set([heard[8]!]))[0].soundId,heard[9],'one that fits nothing waits');
  assert.deepEqual(voiceTurns([voice('a',{off:true}),voice('b')],[{voice:id('b')}]).map(v=>v.soundId),[id('b')]);
  assert.equal(voiceTurns([voice('a',{off:true})],[]).length,1,'there is always one');assert.deepEqual(voiceTurns([],[]),[]);
});
test('after the update only the narration that was in use speaks, the former ones wait switched off',()=>{
  const old=readKit(store({'hitori-cut:auto-kit:v1':JSON.stringify({voices:[voice('a'),voice('b')]})}));
  assert.deepEqual(old.voices.map(v=>!!v.off),[false,true]);
  const disk=store();writeKit({...old,voices:old.voices.map(({off:_off,...v})=>v)},disk);assert.deepEqual(readKit(disk).voices.map(v=>!!v.off),[false,false]);
});
test('a lost narration gives its turn to the next one',async()=>{
  const sound=new File(['v'],'v.mp3'),kit=withVoice(withVoice(EMPTY_KIT,voice('a')),voice('b',{name:'вторая'})),load=async(x:string)=>{if(x===id('b'))return sound;throw new Error('gone');};
  const open=await openKit(kit,load);assert.deepEqual([open.voice.name,open.gone],['вторая',['voice']]);
  await assert.rejects(openKit(kit,async()=>{throw new Error('gone');}),/Озвучек больше нет в браузере: 2/);
});
test('old records give way, but their clips stay used, and the last use of a clip is known',()=>{
  let memory=addUsed(empty,['elsewhere']);for(let i=0;i<160;i++)memory=addReel(memory,reel(String(i)));
  assert.equal(memory.reels.length,150);assert.ok(memory.used.includes('clip-0'));assert.ok(avoidedClips(memory).has('clip-9'));
  const last=lastUses(memory);assert.equal(last.get('elsewhere'),-1);assert.ok(last.get('clip-3')!<last.get('clip-20')!&&last.get('clip-20')!<last.get('clip-159')!);
  const failed=addUnsuitable(addUnsuitable(empty,{id:'x',at:1000,why:'busy'}),{id:'y',at:1000,why:'fights'});assert.deepEqual([...failedClips(failed,2000)],['x']);assert.equal(failedClips(failed,900_000).size,0);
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

test('only complete notes are read',()=>{
  const odd={toString:1},store=(value:unknown)=>({getItem:()=>JSON.stringify(value),setItem:()=>{}}),film={id:'f1',at:5,title:'Фильм',name:'f.mp4',seconds:600,description:'',chapters:'',subtitles:''};
  assert.deepEqual(readMemory(store({unsuitable:[{id:'a',at:1,why:odd},{id:'b',at:1,why:'codec'}]})).unsuitable.map(u=>u.id),['b']);
  assert.deepEqual(readPast(store([{...film,at:odd},{...film,seconds:odd},film])).map(f=>f.at),[5]);
  const stock=readStock(store({clips:[['a',odd],['b',3]],pace:odd}));assert.deepEqual([[...stock.clips],stock.voice.pace],[[['b',3]],1]);
});
