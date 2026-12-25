import 'fake-indexeddb/auto';
import test,{after,before,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {addSetup,addTunes,EMPTY_KIT,joinTunes,kitVolumes,MAX_TUNES,openKit,readable,sortSetupFiles,readKit,tunesAmong,useVoice,withTune,withVoice,wordsFile,writeKit,type Kit,type VoiceKit} from '../src/auto/kit';
import {keepChange,lostNote,shotsNote,soundChange,volumeLabel,wishOf} from '../src/auto/tunes';
import {createVoicePack} from '../src/auto/voice-pack';
import {deleteSound,listSounds,saveSound} from '../src/sound-library';

const KEY='hitori-cut:auto-kit:v1',id=(c:string)=>'sound-'+c.repeat(64),tune=(c:string)=>({soundId:id(c),name:'мелодия '+c}),auto={on:true,volume:1};
const voice=(soundId=id('a')):VoiceKit=>({soundId,name:'voice',duration:18.07,level:-18,words:[{start:.1,end:.5,text:'сегодня'}]});
const store=(value?:unknown)=>{const data=new Map<string,string>(value===undefined?[]:[[KEY,JSON.stringify(value)]]);return {data,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};};
const file=(name:string,text=name)=>new File([text],name,{type:/\.(mp3|m4a|wav)$/.test(name)?'audio/mpeg':''}),hash=(text:string)=>'sound-'+createHash('sha256').update(text).digest('hex');

test('a kit of an earlier version keeps its tune and everything else, both volumes start at the automatic balance',()=>{
  const old={voices:[voice()],music:{soundId:id('b'),name:'night drive.mp3',volume:.07},gameVolume:.2,effects:false,look:1.8,counter:false},kit=readKit(store(old));
  assert.deepEqual(kit.tunes,[{soundId:id('b'),name:'night drive.mp3'}]);assert.deepEqual([kit.music,kit.shots],[auto,auto]);
  assert.deepEqual([kit.voices[0].name,kit.effects,kit.look,kit.counter],['voice',false,1.8,false]);
  assert.ok(!('gameVolume' in kit));
  const silent=readKit(store({voices:[voice()],music:null,gameVolume:'auto'}));
  assert.deepEqual([silent.tunes,silent.music,silent.shots],[[],auto,auto]);
});
test('a new kit comes back as it was saved, broken tunes and volumes are repaired',()=>{
  const disk=store(),kit:Kit={...withVoice(EMPTY_KIT,voice()),tunes:[tune('b'),tune('c')],music:{on:false,volume:.6},shots:{on:true,volume:2}};
  writeKit(kit,disk);assert.deepEqual(readKit(disk),kit);
  writeKit(readKit(disk),disk);assert.deepEqual(readKit(disk),kit,'and a second time');
  const odd=readKit(store({tunes:[tune('b'),{soundId:'x',name:'y'},null,tune('b'),{soundId:id('c'),name:' '},tune('d')],music:{on:true,volume:7},shots:{on:'yes',volume:.5}}));
  assert.deepEqual(odd.tunes,[tune('b'),tune('d')]);assert.deepEqual([odd.music,odd.shots],[auto,auto]);
  assert.equal(readKit(store({tunes:[...'0123456789'].map(tune)})).tunes.length,MAX_TUNES);
  assert.deepEqual(readKit(store({tunes:'no',music:5})).tunes,[]);
});
test('a chosen tune becomes the current one and is heard, tunes from a folder wait behind it',()=>{
  const kit=withTune(withTune({...EMPTY_KIT,music:{on:false,volume:0}},tune('b')),tune('c'));
  assert.deepEqual(kit.tunes,[tune('c'),tune('b')]);assert.deepEqual(kit.music,auto,'a silent slider does not hide the new choice');
  assert.deepEqual(withTune(kit,tune('b')).tunes,[tune('b'),tune('c')],'no doubles');
  assert.equal(withTune({...kit,music:{on:false,volume:.4}},tune('b')).music.volume,.4);
  assert.deepEqual(joinTunes(kit,[tune('d'),tune('b')]).tunes,[tune('c'),tune('b'),tune('d')]);
  assert.equal([...'0123456789'].map(tune).reduce(withTune,EMPTY_KIT).tunes.length,MAX_TUNES);
  assert.deepEqual(kitVolumes({shots:{on:false,volume:1},music:{on:true,volume:1.3}}),{shots:0,music:1.3});
});
test('a lost tune gives way to the next one and never stops the reel',async()=>{
  const sound=new File(['v'],'x.mp3'),load=(...known:string[])=>async(sid:string)=>{if(!known.map(id).includes(sid))throw new Error('gone');return sound;},kit:Kit={...withVoice(EMPTY_KIT,voice()),tunes:[tune('b'),tune('c')]};
  assert.deepEqual(await openKit(kit,load('a','b')),{voice:kit.voices[0],voiceFile:sound,tune:{file:sound,...tune('b')}});
  const next=await openKit(kit,load('a','c'));assert.equal(next.tune?.soundId,id('c'));assert.deepEqual(next.lost,['мелодия b']);
  const none=await openKit(kit,load('a'));assert.equal(none.tune,undefined);assert.deepEqual(none.lost,['мелодия b','мелодия c']);
  const off=await openKit({...kit,music:{on:false,volume:1}},load('a'));assert.deepEqual([off.tune,off.lost],[undefined,undefined],'without music nothing is missed');
  assert.equal(lostNote(next.lost!,next.tune!.name),'Мелодии «мелодия b» больше нет в браузере. Вместо неё играет «мелодия c».');
  assert.match(lostNote(none.lost!,'мелодия d'),/Вместо них играет «мелодия d»\.$/);
  assert.equal(lostNote(none.lost!),'Мелодий «мелодия b», «мелодия c» больше нет в браузере. Ролик выйдет без музыки.');
});

test('from one pile of files come the narrations, their words and the tunes',async()=>{
  const long=(f:File)=>Promise.resolve(/drive|фон/.test(f.name)?114:18),words=file('слова.json',wordsFile(voice(hash('speech'))));
  const pile=await sortSetupFiles([file('night drive.mp3'),file('readme.txt'),file('clip.mp4'),file('запись 7.mp3','speech'),file('запись 8.mp3'),words],long);
  assert.deepEqual(pile.voices.map(v=>[v.file.name,v.sure]),[['запись 7.mp3',true],['запись 8.mp3',false]],'the words know their recording, of the other only the length speaks');
  assert.deepEqual(pile.tunes.map(f=>f.name),['night drive.mp3']);assert.deepEqual(pile.words,[words]);
  const two=await sortSetupFiles([file('voice.mp3'),file('voice старая.mp3'),file('фон.mp3'),file('короткий бит music.mp3')],long);
  assert.deepEqual([two.voices.map(v=>v.file.name),two.tunes.map(f=>f.name)],[['voice старая.mp3','voice.mp3'],['короткий бит music.mp3','фон.mp3']],'another narration is not music');
  assert.deepEqual(await sortSetupFiles([file('readme.txt'),file('clip.mp4')],long),{packs:[],voices:[],words:[],tunes:[],problems:[]});
  const unread=await sortSetupFiles([file('voice.mp3'),file('фон.mp3'),words],long,async()=>{throw new Error('no crypto');});assert.equal(unread.voices[0].sure,true);
  const named=await sortSetupFiles([file('Озвучка минус 5.mp3'),file('voice track 2.mp3'),file('Минус 8.mp3'),file('track фон.mp3'),file('минусовка.mp3')],long);
  assert.deepEqual([named.voices.map(v=>[v.file.name,v.sure]),named.tunes.map(f=>f.name)],[[['Минус 8.mp3',false],['Озвучка минус 5.mp3',true],['voice track 2.mp3',true]],['минусовка.mp3','track фон.mp3']],'a count of kills or a number in the name does not make a tune of a narration');
  assert.equal((await sortSetupFiles([file('фон.mp3')],long)).voices.length,1,'a sound chosen alone is meant to be the narration');
});
test('names are readable and only fitting sounds of the library are offered',()=>{
  assert.equal(readable('night_drive.mp3'),'night drive');assert.equal(readable('Song 2.0.final.WAV'),'Song 2.0.final');assert.equal(readable('.mp3'),'Мелодия');
  const saved=(c:string,duration:number)=>({id:id(c),name:`звук_${c}.mp3`,fileName:'x.mp3',type:'audio/mpeg',size:1,duration,createdAt:1});
  assert.deepEqual(tunesAmong([saved('a',18),saved('b',114),saved('c',9),saved('d',60)],{voices:[voice()],tunes:[tune('b')]}),[{soundId:id('d'),name:'звук d'}]);
});

// The browser reads the length of a sound through an audio element. Here the text of the file says it.
const names=['localStorage','document','OfflineAudioContext'] as const,native=names.map(n=>Object.getOwnPropertyDescriptor(globalThis,n)),make=URL.createObjectURL;
const set=(name:string,value:unknown)=>Object.defineProperty(globalThis,name,{configurable:true,value});
let sizes=new Map<string,string>();
before(()=>{
  URL.createObjectURL=object=>{const url=make(object);sizes.set(url,(object as File).name);return url;};
  set('document',{createElement(){const audio={duration:NaN,onloadedmetadata:null as null|(()=>void),onerror:null as null|(()=>void),removeAttribute(){},load(){},set src(url:string){const n=/([\d.]+)с/.exec(sizes.get(url)??'');queueMicrotask(()=>{if(n){audio.duration=Number(n[1]);audio.onloadedmetadata?.();}else audio.onerror?.();});}};return audio;}});
  // And how loud a new narration is.
  set('OfflineAudioContext',class{async decodeAudioData(){const sound=Float32Array.from({length:48000},(_,i)=>.2*Math.sin(i/9));return {length:sound.length,sampleRate:48000,numberOfChannels:1,getChannelData:()=>sound};}});
});
after(()=>{URL.createObjectURL=make;names.forEach((n,i)=>native[i]?Object.defineProperty(globalThis,n,native[i]!):Reflect.deleteProperty(globalThis,n));});
beforeEach(async()=>{sizes=new Map();set('localStorage',store());for(const s of await listSounds())await deleteSound(s.id);});
const go=new AbortController().signal,quiet=()=>{};

test('the narration and the tunes are taken in one go and remembered',async()=>{
  const speech=file('voice 18с.mp3','speech'),words=file('voice-слова.json',wordsFile(voice(hash('speech'))));
  // The level is measured by the browser, so this recording is known already.
  writeKit(withVoice(EMPTY_KIT,voice(hash('speech'))));
  const {kit,note}=await addSetup([file('night_drive 114с.mp3'),speech,words,file('щелчок 2с.wav'),file('битый.mp3')],go,quiet);
  assert.deepEqual([kit.voices.length,kit.voices[0].soundId],[1,hash('speech')]);
  assert.deepEqual(kit.tunes,[{soundId:hash('night_drive 114с.mp3'),name:'night drive 114с'}]);assert.deepEqual(readKit(),kit);
  assert.match(note!,/«битый» не добавилась/);
  assert.equal((await listSounds()).find(s=>s.id===kit.tunes[0].soundId)?.name,'night drive 114с');
  // The next folder adds its tunes and does not change what is playing.
  const again=await addSetup([speech,words,file('ночь 75с.mp3')],go,quiet);
  assert.deepEqual(again.kit.tunes.map(t=>t.name),['night drive 114с','ночь 75с']);assert.equal(again.note,undefined);
});
const said=(text:string):VoiceKit['words']=>text.split(' ').map((t,i)=>({start:i/2,end:i/2+.4,text:t}));
/** The list as the person sees it: a coloured word stands in brackets. */
const shown=({voices}:Kit)=>voices.map(v=>`${v.name}${v.off?', выключена':''}: ${v.words.map(w=>w.accent?`[${w.text}]`:w.text).join(' ')}`);
const pack=async(kit:Kit)=>new File([await createVoicePack(kit)],'озвучки.hitori-sounds'),forget=async()=>{for(const s of await listSounds())await deleteSound(s.id);};
/** Two narrations in the browser. `mine` is the list after the person has corrected and coloured a word of one and switched the other off. */
async function two(){
  const first=file('voice 18с.mp3','first'),second=file('voice 20с.mp3','second');
  await saveSound(first,18,'Первая');await saveSound(second,20,'Вторая');
  const old:Kit={...EMPTY_KIT,voices:[{...voice(hash('first')),name:'Первая',duration:18,words:said('првет с вами')},{...voice(hash('second')),name:'Вторая',duration:20,words:said('ещё текст')}]};
  const mine:Kit={...old,voices:[{...old.voices[0],words:[{start:0,end:.4,text:'привет',accent:true},...said('првет с вами').slice(1)]},{...old.voices[1],off:true}]};
  writeKit(mine);
  return {first,second,old,mine};
}
test('a narration that comes again keeps the corrected words, its name and its switch, and the note says how to take the words of the file',async()=>{
  const {first,second,old,mine}=await two(),file=await pack(old);
  const again=await addSetup([file],go,quiet);assert.deepEqual(shown(again.kit),['Первая: [привет] с вами','Вторая, выключена: ещё текст']);assert.deepEqual(readKit(),mine);
  assert.equal(again.note,'У озвучки «Первая» оставил прежние слова, в файле они другие. Чтобы взять слова из файла, открой озвучку на вкладке «Звук», нажми «Убрать из списка» и добавь файл ещё раз.');
  // The sounds are gone, and the page itself asks for the file: «Слова и настройки остались».
  for(const files of [[file],[first,second]]){await forget();await addSetup(files,go,quiet);assert.deepEqual([shown(readKit()),(await listSounds()).length],[shown(mine),2]);}
  assert.equal((await addSetup([first,second],go,quiet)).note,undefined,'a recording alone brings no words');
  // Done as the note says.
  writeKit({...mine,voices:mine.voices.slice(1)});const taken=await addSetup([file],go,quiet);
  assert.deepEqual([shown(taken.kit),taken.note],[['Вторая, выключена: ещё текст','Первая: првет с вами'],undefined]);
});
test('another browser takes the words, the names and the switches from the file',async()=>{
  const {mine}=await two(),file=await pack(mine);await forget();writeKit(EMPTY_KIT);
  const {kit,note}=await addSetup([file],go,quiet);assert.deepEqual([shown(kit),note],[shown(mine),undefined]);
});
test('many narrations with other words are counted, only two are named',async()=>{
  const {old}=await two(),more=['3','4','5'],voices=[...old.voices,...more.map(n=>({...voice(hash(n)),name:n}))];for(const n of more)await saveSound(file(`voice 1${n}с.mp3`,n),10,n);
  const five=await pack({...old,voices}),change=(list:VoiceKit[])=>writeKit({...old,voices:list.map(v=>({...v,words:said('моё')}))});
  change(old.voices);assert.match((await addSetup([await pack(old)],go,quiet)).note!,/^У озвучек «Первая», «Вторая» оставил прежние слова.* открой каждую /);
  change(voices);assert.match((await addSetup([five,file('битый.mp3')],go,quiet)).note!,/^«битый» не добавилась\..* У озвучек «Первая», «Вторая» и ещё 3 оставил прежние слова/);
});
test('the only narration cannot be taken off the list, so the note asks for a file with its words',async()=>{
  const {old,mine}=await two(),only=(kit:Kit):Kit=>({...kit,voices:kit.voices.slice(0,1)}),file=await pack(only(old));writeKit(only(mine));
  const {kit,note}=await addSetup([file],go,quiet);assert.deepEqual(kit,only(mine));
  assert.match(note!,/^У озвучки «Первая» оставил прежние слова.* нажми «Слова в файл» .* добавь этот файл сюда\.$/);assert.doesNotMatch(note!,/Убрать из списка/);
});
test('a file with words replaces the words of its narration, with the recording or without it',async()=>{
  const {first,old,mine}=await two(),words=file('Первая-слова.json',wordsFile(old.voices[0])),want=['Первая: првет с вами','Вторая, выключена: ещё текст'];
  for(const files of [[words],[first,words],[await pack(mine),words]]){writeKit(mine);const {kit,note}=await addSetup(files,go,quiet);assert.deepEqual([shown(kit),shown(readKit()),note],[want,want,'Слова озвучки «Первая» взял из файла.']);}
  assert.equal((await addSetup([first,words],go,quiet)).note,undefined,'they were there already');
});
test('a file with words that finds no recording says what is missing and changes nothing',async()=>{
  const {first,old,mine}=await two(),ask=/^Error: Это слова к озвучке\. Выбери их вместе с самой записью\.$/,words=file('Первая-слова.json',wordsFile(old.voices[0]));
  await assert.rejects(addSetup([file('чужая-слова.json',wordsFile(voice(id('c'))))],go,quiet),ask);
  // The narration stands in the list, but its sound is no longer in the browser, and the words do not bring it back.
  await deleteSound(hash('first'));await assert.rejects(addSetup([words],go,quiet),ask);assert.deepEqual(readKit(),mine);
  await addSetup([first,words],go,quiet);assert.deepEqual(shown(readKit())[0],'Первая: првет с вами');
  writeKit(EMPTY_KIT);await assert.rejects(addSetup([words],go,quiet),ask);
});
test('when nobody who speaks is left in the browser, the narration that was just chosen speaks, even if it was switched off',async()=>{
  const {second}=await two();await forget();
  assert.deepEqual(shown((await addSetup([second],go,quiet)).kit),['Первая: [привет] с вами','Вторая: ещё текст']);
});
test('a tune that was added by hand plays at once, a wrong file is explained',async()=>{
  writeKit({...withVoice(EMPTY_KIT,voice(hash('speech'))),tunes:[tune('b')],music:{on:false,volume:1}});
  const {kit}=await addTunes([file('первая 90с.mp3'),file('вторая 40с.mp3')],go,quiet);
  assert.deepEqual(kit.tunes.map(t=>t.name),['первая 90с','вторая 40с','мелодия b']);assert.equal(kit.music.on,true);
  await assert.rejects(addTunes([file('clip.mp4')],go,quiet),/Нужен звуковой файл/);
  await assert.rejects(addTunes([file('щелчок 3с.mp3')],go,quiet),/слишком короткая.*15 секунд/);
  await assert.rejects(addTunes([file('voice 18с.mp3','speech')],go,quiet),/Это озвучка/);
  await assert.rejects(addTunes([file('битый.mp3')],go,quiet),/«битый» не добавилась/);
  assert.deepEqual(readKit(),kit,'nothing of that changed the settings');
  const stop=new AbortController();stop.abort();await assert.rejects(addTunes([file('ещё 90с.mp3')],stop.signal,quiet),{name:'AbortError'});assert.deepEqual(readKit(),kit);
});
test('a tune added for the long video is offered in the reel and does not change what plays there',async()=>{
  writeKit({...EMPTY_KIT,tunes:[tune('b')],music:{on:false,volume:.6}});
  const {kit,tunes,note}=await addTunes([file('долгая 200с.mp3'),file('битый.mp3')],go,quiet,true);
  assert.deepEqual(kit.tunes.map(t=>t.name),['мелодия b','долгая 200с']);assert.deepEqual(kit.music,{on:false,volume:.6});assert.deepEqual(readKit(),kit);
  assert.deepEqual(tunes,[{soundId:hash('долгая 200с.mp3'),name:'долгая 200с'}]);assert.match(note!,/«битый» не добавилась/);
  // The same file once more: it is chosen again, the list stays.
  const again=await addTunes([file('долгая 200с.mp3')],go,quiet,true);assert.deepEqual([again.kit.tunes.length,again.tunes],[2,tunes]);
});
test('a wrong choice of the narration is explained and saves nothing',async()=>{
  await assert.rejects(addSetup([file('night drive 114с.mp3')],go,quiet),/похоже на мелодию.*114 секунд.*Сначала нужна озвучка/);
  await assert.rejects(addSetup([file('voice 4с.mp3')],go,quiet),/от 6 до 60 секунд\. Эта длится 4/);
  await assert.rejects(addSetup([file('one 118с.mp3'),file('two 90с.mp3')],go,quiet),/только музыка.*нужна озвучка/);
  await assert.rejects(addSetup([file('сломан.hitori-sounds')],go,quiet),/«сломан.hitori-sounds» не открылся/);
  await assert.rejects(addSetup([file('clip.mp4'),file('a.json')],go,quiet),/только видео, а нужна озвучка.*Видео перетащи сюда/,'whoever brings a video first learns where it goes');
  await assert.rejects(addSetup([file('a.json')],go,quiet),/Здесь нет озвучки\. Нужен файл/);
  assert.deepEqual([await listSounds(),readKit()],[[],EMPTY_KIT]);
});
test('a narration a little too long is refused with its real length',async()=>{
  for(const [name,said] of [['voice 60.4с.mp3','60,4'],['voice 60.04с.mp3','60,1'],['voice 5.97с.mp3','5,9']])await assert.rejects(addSetup([file(name)],go,quiet),(error:Error)=>error.message.endsWith(`Эта длится ${said}.`),name);
});
test('of many narrations that fail every one is counted, also those that were not tried any more',async()=>{
  writeKit(withVoice(EMPTY_KIT,voice(hash('speech'))));
  const {note}=await addSetup([file('voice 0 18с.mp3','speech'),...[1,2,3,4,5,6].map(n=>file(`voice ${n} 70с.mp3`))],go,quiet);
  assert.match(note!,/«voice 1 70с» не добавилась.*И ещё не добавилось: 5\.$/);
});
test('in a full list a narration whose sound is gone gives its place to a new one, the others stay',async()=>{
  set('OfflineAudioContext',class{decodeAudioData=async()=>({length:4800,numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(4800).fill(.1)});});
  const many=Array.from({length:24},(_,i)=>({...voice(i?'sound-'+String(i).padStart(2,'0').repeat(32):hash('old')),name:'старая '+i})),given=(text:string)=>[file(`voice ${text} 18с.mp3`,text),file('слова.json',wordsFile(voice(hash(text))))];
  await saveSound(file('старая 18с.mp3','old'),18,'старая');writeKit({...EMPTY_KIT,voices:many});
  const {kit,note}=await addSetup(given('new'),go,quiet),ids=kit.voices.map(v=>v.soundId);
  assert.deepEqual([kit.voices.length,ids.includes(hash('new')),ids.includes(hash('old')),ids.includes(many[1].soundId),note],[24,true,true,false,undefined]);
  // A file that does not come in costs nobody the place.
  await assert.rejects(addSetup([file('voice 70с.mp3','long')],go,quiet));assert.equal(readKit().voices.length,24);
  // When all of them can be heard, the list is full.
  for(const v of readKit().voices)if(!(await listSounds()).some(s=>s.id===v.soundId)){const text='звук '+v.name;writeKit({...readKit(),voices:readKit().voices.map(x=>x===v||x.soundId===v.soundId?{...x,soundId:hash(text)}:x)});await saveSound(file(v.name+' 18с.mp3',text),18,v.name);}
  await assert.rejects(addSetup(given('more'),go,quiet),/Помещается 24 озвучки/);
});
const measured=(during:()=>void=()=>{})=>set('OfflineAudioContext',class{decodeAudioData=async()=>{during();return{length:4800,numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(4800).fill(.1)};};});
const spoken=(text:string)=>[file(`voice ${text} 18с.mp3`,text),file('слова.json',wordsFile(voice(hash(text))))];
test('what the person changes while a narration is being added stays changed',async()=>{
  const [a,b]=[voice(hash('one')),voice(hash('two'))],words=[{...a.words[0],text:'исправлено'}];
  writeKit({...EMPTY_KIT,voices:[a,b]});
  measured(()=>writeKit({...readKit(),voices:[{...a,words}],tunes:[tune('c')],shots:{on:true,volume:.5}}));
  const {kit}=await addSetup(spoken('new'),go,quiet);
  assert.deepEqual([kit.voices.map(v=>v.soundId),kit.voices[0].words,kit.tunes,kit.shots.volume],[[a.soundId,hash('new')],words,[tune('c')],.5]);assert.deepEqual(readKit(),kit);
});
test('in a full list the lost narration leaves only when the new one is in',async()=>{
  const many=Array.from({length:24},(_,i)=>({...voice(hash('lost '+i)),name:'старая '+i}));
  // The person switches it off meanwhile: it does not come back in the place of the new one.
  writeKit({...EMPTY_KIT,voices:many});measured(()=>{assert.equal(readKit().voices.length,24,'nothing is taken away before');writeKit({...readKit(),voices:readKit().voices.map((v,i)=>i?v:{...v,off:true as const})});});
  const {kit,voices}=await addSetup(spoken('new'),go,quiet);
  assert.deepEqual([voices,kit.voices.length,kit.voices.some(v=>v.soundId===hash('new'))],[1,24,true]);
  // All the lost files come again with a new one before them: each keeps its place and its corrected words.
  const own=many.map((v,i)=>({...v,words:[{...v.words[0],text:'слово'+i}]}));measured();writeKit({...EMPTY_KIT,voices:own});
  const again=await addSetup([file('voice a 18с.mp3','another'),...many.map((_,i)=>file(`voice b${String(i).padStart(2,'0')} 18с.mp3`,'lost '+i))],go,quiet);
  assert.deepEqual(again.kit.voices.map(v=>[v.soundId,v.words[0].text]),own.map(v=>[v.soundId,v.words[0].text]));assert.deepEqual([again.voices,/^Помещается 24 озвучки/.test(again.note!)],[24,true]);
  // The site's own voice and a sound of the library take such a place too, and a full list says so.
  for(const s of await listSounds())await deleteSound(s.id);
  const sound=await saveSound(file('voice c 18с.mp3','third'),18,'третья');await useVoice(sound,file('voice c 18с.mp3','third'),[],go,quiet,{words:voice(sound.id).words});
  assert.deepEqual([readKit().voices.length,readKit().voices.at(-1)!.soundId],[24,sound.id]);
});
test('the reason why narrations were left out comes first, and of files that all fail every one is counted',async()=>{
  writeKit({...EMPTY_KIT,voices:Array.from({length:23},(_,i)=>voice(hash('kept '+i)))});measured();
  for(let i=0;i<23;i++)await saveSound(file(`voice k${i} 18с.mp3`,'kept '+i),18,'v');
  const given=(text:string)=>spoken(text),{note}=await addSetup([file('voice 1 70с.mp3'),file('voice 2 70с.mp3'),...given('new').slice(0,1),file('слова.json',wordsFile(voice(hash('new')))),file('voice x1 18с.mp3'),file('voice x2 18с.mp3')],go,quiet);
  assert.match(note!,/^Помещается 24 озвучки.*Убери лишние.*И ещё не добавилось: 2.$/);
  writeKit(withVoice(EMPTY_KIT,voice(hash('kept 0'))));
  await assert.rejects(addSetup([1,2,3,4,5,6,7].map(n=>file(`voice ${n} 70с.mp3`)),go,quiet),/«voice 1 70с» не добавилась.*И ещё не добавилось: 6.$/);
});
test('narrations that came in before the person pressed stop are shown at once',async()=>{
  const {useSoundWork}=await import('../src/AutoSound'),heard:string[]=[];let work!:ReturnType<typeof useSoundWork>;
  renderToStaticMarkup(createElement(()=>{work=useSoundWork(kit=>{heard.push('all '+kit.voices.length);},()=>{heard.push('some '+readKit().voices.length);});return null;}));
  const files=['one','two'].flatMap(text=>[file(`voice ${text} 18с.mp3`,text),file(`слова ${text}.json`,wordsFile(voice(hash(text))))]);
  writeKit(EMPTY_KIT);measured(()=>{if(readKit().voices.length)work.stop();});await work.run((signal,report)=>addSetup(files,signal,report));
  assert.deepEqual(heard,['some 1'],'the second one was being measured');
  measured();await work.run((signal,report)=>addSetup(files,signal,report));assert.deepEqual(heard,['some 1','all 2']);
});
test('a sound of the library keeps its own record when the same file comes again',async()=>{
  const old=await saveSound(file('night drive 114с.mp3'),114,'Ночь');
  const {kit}=await addTunes([file('night drive 114с.mp3')],go,quiet);
  assert.deepEqual(kit.tunes,[{soundId:old.id,name:'night drive 114с'}]);assert.equal((await listSounds()).length,1);
});

test('under the reel only the difference is asked for and it stays for the next reels',()=>{
  const sound={tune:tune('b'),volumes:{shots:1,music:1}},now=wishOf(sound);
  assert.equal(soundChange(now,{...now}),null);
  assert.deepEqual(soundChange(now,{...now,shots:.5}),{volumes:{shots:.5}});
  assert.deepEqual(soundChange(now,{tuneId:id('c'),shots:1,music:1.2}),{tuneId:id('c'),volumes:{music:1.2}});
  assert.deepEqual(soundChange(now,{tuneId:null,shots:1,music:1.5}),{tuneId:null},'the loudness of no music means nothing');
  assert.deepEqual(wishOf({tune:null,volumes:{shots:0,music:0}}),{tuneId:null,shots:0,music:0});
  const kit:Kit={...EMPTY_KIT,tunes:[tune('b')],music:{on:true,volume:.8}};
  assert.deepEqual(keepChange(kit,{tuneId:null},[]).music,{on:false,volume:.8});
  assert.deepEqual(keepChange(kit,{volumes:{shots:0}},[]),{...kit,shots:{on:false,volume:0}},'the music is not touched');
  const picked=keepChange(kit,{tuneId:id('c'),volumes:{music:1.3}},[tune('c')]);assert.deepEqual([picked.tunes,picked.music],[[tune('c'),tune('b')],{on:true,volume:1.3}]);
});
test('the words about volumes and shots are short and honest',()=>{
  assert.deepEqual([0,.1,.7,1,1.1,2].map(volumeLabel),['Выключено','10%','70%','Авто','110%','200%']);
  const say=(shots:number,by:'counter'|'flash'|'mixed'|'sound'|'none',volume=1)=>shotsNote({shots,by,volumes:{shots:volume,music:1}});
  assert.equal(say(34,'counter'),'Выстрелы: 34, по счётчику патронов');
  assert.match(say(12,'sound'),/12, найдены по звуку\. Проверь/);assert.match(say(20,'mixed'),/часть по вспышкам/);assert.match(say(9,'flash'),/9, по вспышкам на экране/);
  assert.match(say(0,'none'),/не нашлись/);assert.match(say(0,'counter'),/не нашлись/);assert.equal(say(0,'none',0),'Выстрелы выключены');
});
