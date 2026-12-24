import 'fake-indexeddb/auto';
import test,{after,before,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {addSetup,addTunes,EMPTY_KIT,joinTunes,kitVolumes,MAX_TUNES,openKit,pickSetupFiles,readable,readKit,tunesAmong,withTune,withVoice,wordsFile,writeKit,type Kit,type VoiceKit} from '../src/auto/kit';
import {keepChange,lostNote,shotsNote,soundChange,volumeLabel,wishOf} from '../src/auto/tunes';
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
  assert.equal(lostNote(none.lost!),'Мелодий «мелодия b», «мелодия c» больше нет в браузере. Ролик выйдет без музыки.');
});

test('from one pile of files come the narration, its words and the tunes',async()=>{
  const words=file('слова.json',wordsFile(voice(hash('speech')))),pile=[file('night drive.mp3'),file('readme.txt'),file('clip.mp4'),file('запись 7.mp3','speech'),words];
  const picked=await pickSetupFiles(pile);
  assert.equal(picked.voice?.name,'запись 7.mp3','the words know their recording');assert.deepEqual(picked.tunes.map(f=>f.name),['night drive.mp3']);assert.deepEqual(picked.words,[words]);
  // The name decides where the words are missing or belong to something else.
  for(const other of [[],[file('слова.json',wordsFile(voice(hash('другая'))))],[file('x.json','{}')]]){
    const named=await pickSetupFiles([file('night drive.mp3'),file('voice.mp3'),...other]);
    assert.equal(named.voice?.name,'voice.mp3');assert.deepEqual(named.tunes.map(f=>f.name),['night drive.mp3']);
  }
  const two=await pickSetupFiles([file('voice.mp3','speech'),file('voice старая.mp3'),file('фон.mp3'),words]);
  assert.equal(two.voice?.name,'voice.mp3');assert.deepEqual(two.tunes.map(f=>f.name),['фон.mp3'],'another narration is not music');
  assert.deepEqual(await pickSetupFiles([file('readme.txt'),file('clip.mp4')]),{voice:null,words:[],tunes:[]});
  const unread=await pickSetupFiles([file('voice.mp3'),file('фон.mp3'),words],async()=>{throw new Error('no crypto');});
  assert.equal(unread.voice?.name,'voice.mp3');
  // Big songs are not read when the first guess is right.
  let read=0;await pickSetupFiles([file('a.mp3'),file('b.mp3'),file('voice.mp3','speech'),words],async f=>{read++;return hash(await f.text());});assert.equal(read,1);
});
test('names are readable and only fitting sounds of the library are offered',()=>{
  assert.equal(readable('night_drive.mp3'),'night drive');assert.equal(readable('Song 2.0.final.WAV'),'Song 2.0.final');assert.equal(readable('.mp3'),'Мелодия');
  const saved=(c:string,duration:number)=>({id:id(c),name:`звук_${c}.mp3`,fileName:'x.mp3',type:'audio/mpeg',size:1,duration,createdAt:1});
  assert.deepEqual(tunesAmong([saved('a',18),saved('b',114),saved('c',9),saved('d',60)],{voices:[voice()],tunes:[tune('b')]}),[{soundId:id('d'),name:'звук d'}]);
});

// The browser reads the length of a sound through an audio element. Here the text of the file says it.
const names=['localStorage','document'] as const,native=names.map(n=>Object.getOwnPropertyDescriptor(globalThis,n)),make=URL.createObjectURL;
const set=(name:string,value:unknown)=>Object.defineProperty(globalThis,name,{configurable:true,value});
let sizes=new Map<string,string>();
before(()=>{
  URL.createObjectURL=object=>{const url=make(object);sizes.set(url,(object as File).name);return url;};
  set('document',{createElement(){const audio={duration:NaN,onloadedmetadata:null as null|(()=>void),onerror:null as null|(()=>void),removeAttribute(){},load(){},set src(url:string){const n=/(\d+)с/.exec(sizes.get(url)??'');queueMicrotask(()=>{if(n){audio.duration=Number(n[1]);audio.onloadedmetadata?.();}else audio.onerror?.();});}};return audio;}});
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
  const again=await addSetup([speech,words,file('ночь 60с.mp3')],go,quiet);
  assert.deepEqual(again.kit.tunes.map(t=>t.name),['night drive 114с','ночь 60с']);assert.equal(again.note,undefined);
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
  await assert.rejects(addSetup([file('one 18с.mp3'),file('two 90с.mp3')],go,quiet),/Не понимаю, где озвучка/);
  await assert.rejects(addSetup([file('clip.mp4'),file('a.json')],go,quiet),/Здесь нет озвучки/);
  assert.deepEqual([await listSounds(),readKit()],[[],EMPTY_KIT]);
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
