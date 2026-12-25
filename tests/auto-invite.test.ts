import test from 'node:test';
import assert from 'node:assert/strict';
import {accentInvitation} from '../src/auto/captions';
import {BUILT_IN_PHRASES} from '../src/auto/titles';
import {BUILT_IN_HEADINGS,chooseHeading,DEFAULT_INVITE,DEFAULT_POST,FIRST_POST,inviteSeconds,MAX_HEADINGS,parseHeadings,postText,readInvite} from '../src/auto/invite';
import {EMPTY_KIT,readKit,withVoice,writeKit} from '../src/auto/kit';
import {readMemory,writeMemory} from '../src/auto/memory';
import {describeRules,rulesFrom} from '../src/auto/ratings';
import {MAX_OUTRO,MIN_OUTRO,OUTRO_LIMITS,parseOutro} from '../src/outro';

const CHEATS=/(?<![а-яё])(?:чит(?!а[йлюет]|ат)|вх(?![а-яё]))/i;
const store=(initial:Record<string,string>={})=>{const data=new Map(Object.entries(initial));return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};};

test('every video asks another question, and none returns before all were asked',()=>{
  const asked:string[]=[];for(let i=0;i<BUILT_IN_HEADINGS.length*2;i++)asked.push(chooseHeading(BUILT_IN_HEADINGS,asked));
  const n=BUILT_IN_HEADINGS.length;assert.equal(new Set(asked.slice(0,n)).size,n);assert.deepEqual(asked.slice(n),asked.slice(0,n));
  assert.equal(new Set(BUILT_IN_HEADINGS.map((_,i)=>chooseHeading(BUILT_IN_HEADINGS,[],40+i))).size,BUILT_IN_HEADINGS.length,'every new browser asks something else');assert.equal(chooseHeading(['Мой вопрос'],[],7),'Мой вопрос');
  assert.equal(chooseHeading(['Мой вопрос'],['Мой вопрос']),'Мой вопрос');assert.equal(chooseHeading([],[]),BUILT_IN_HEADINGS[0]);
  for(const heading of BUILT_IN_HEADINGS){assert.ok(heading.length<=OUTRO_LIMITS.heading);assert.doesNotMatch(heading,/бан|бесплатн|гарант|топ|лучш|\d/i,'no promises');}
});
test('the invitation starts with the last phrase of the voice',()=>{
  const words=[{start:.1,end:1},{start:1.05,end:14},{start:14.4,end:15.8},{start:16.2,end:16.6},{start:16.62,end:18}];
  assert.ok(Math.abs(inviteSeconds(words,18.47)-(18.47-16.2+.1))<1e-6);
  assert.equal(inviteSeconds([{start:0,end:18}],18.47),2.4,'one long phrase');assert.equal(inviteSeconds([],18.47),2.4);
  const late=[{start:0,end:17.5},{start:17.9,end:18.2}];assert.equal(inviteSeconds(late,18.47),2.4,'too late to be read');
  const tight=[{start:0,end:15.99},{start:16.05,end:18}];assert.equal(inviteSeconds(tight,18.47),2.4,'no pause');
  for(let i=0;i<200;i++){const at=12+i*.03,seconds=inviteSeconds([{start:0,end:at},{start:at+.3,end:18}],18.47);assert.ok(seconds>=MIN_OUTRO&&seconds<=MAX_OUTRO);}
});
test('the word that says where to go is coloured while the card is on the screen',()=>{
  const words=['сегодня','играем','читами','дальше','преодолеешь','потом','забанят','ссылка','в','профиле'].map((text,i)=>({start:i,end:i+.8,text,...([2,4,6].includes(i)?{accent:true as const}:{})}));
  const marked=(list:typeof words)=>list.filter(v=>v.accent).map(v=>v.text);
  assert.deepEqual(marked(accentInvitation(words,8) as typeof words),['читами','забанят','профиле'],'three at most: the middle one gives way');
  assert.deepEqual(marked(accentInvitation(words.map(v=>v.text==='профиле'?{...v,accent:true as const}:v),8) as typeof words),['читами','преодолеешь','забанят','профиле'],'the person has already chosen');
  assert.deepEqual(accentInvitation(words,30),words);assert.equal(words[4].accent,true,'the stored words do not change');
  assert.deepEqual(marked(accentInvitation(words.filter(v=>v.text!=='забанят'),8) as typeof words),['читами','преодолеешь','профиле']);
});
test('the text for publishing takes the title and the question from the video',()=>{
  assert.equal(postText(FIRST_POST,'Кто последний в метро?','Хочешь так же?').split('\n')[0],'Кто последний в метро? Хочешь так же? Ссылка в профиле 🔗');
  const posts=BUILT_IN_PHRASES.filter(p=>!CHEATS.test(p)).map((phrase,i)=>postText(DEFAULT_POST,phrase,BUILT_IN_HEADINGS[i%BUILT_IN_HEADINGS.length]));
  for(const post of posts){const [first,second,tags]=post.split('\n');assert.ok(first.length>4);assert.ok(second.length>5&&tags.startsWith('#'));assert.doesNotMatch(post.replace(/\{(?:число|киллы|секунды)\}/g,'7'),/[{}]|бан[^и]|бесплатн|гарант/i);}
  assert.ok(new Set(posts.map(p=>p.split('\n')[1])).size>=6,'another question under every reel');assert.equal(postText(DEFAULT_POST,'Раз','Два'),postText(DEFAULT_POST,'Раз','Два'),'the page and the folder say the same');
  assert.equal(postText('{надпись} {призыв} Дальше','Самое вкусное в конце','Теперь твоя очередь'),'Самое вкусное в конце. Теперь твоя очередь. Дальше');
  assert.equal(postText('{надпись} {призыв} Дальше','Самое вкусное в конце'),'Самое вкусное в конце. Дальше','no question, no gap');
  assert.equal(postText('Просто текст\n#тег','Т','В'),'Просто текст\n#тег');assert.equal(postText('{надпись}','$& $1'),'$& $1.','nothing in a title is a command');
});
test('no text below a reel speaks of cheats or leads to their channel',()=>{
  const before='{надпись} {призыв} {ссылка}\n{вопрос}\n#метророяль #metroroyale #pubgmobile #пабгмобайл';
  for(const template of [DEFAULT_POST,before,'{вопрос} {ссылка} {призыв} {надпись}'])for(const phrase of [...BUILT_IN_PHRASES,'Мой Telegram: t.me/name'])for(const heading of [...BUILT_IN_HEADINGS,'']){
    const post=postText(template,phrase,heading);assert.doesNotMatch(post,CHEATS,post);assert.doesNotMatch(post.replace(/\{(?:число|киллы|секунды)\}/g,'7'),/telegram|телеграм|t\.me|профил|ссылк|[{}]/i,post);assert.ok(post.split('\n').some(row=>row.length>5&&!row.startsWith('#')),post);assert.doesNotMatch(post,/^\s|\s$| {2}|\n\n/,JSON.stringify(post));
  }
  assert.match(postText(DEFAULT_POST,'Считай вместе со мной: 5 киллов'),/^Считай вместе со мной: 5 киллов\./,'other words with these letters stay');
  for(const typed of ['С вх всё видно','ВХ включён','Играю с софтом','Ты читишь?','Мой тг в шапке','Заходи в телегу','Включил WH','Норма для аимбота'])assert.equal(postText('{надпись}',typed),'',typed);
  for(const typed of ['Вход закрыт','Вхожу первым','Читаю карту','Вот это аим','Который тут White'])assert.equal(postText('{надпись}',typed),typed+'.');
  // What earlier versions stored untouched gives way to the present text, and what a person has typed stays theirs.
  const kept=(post:string)=>readKit(store({'hitori-cut:auto-kit:v1':JSON.stringify({voices:[],post})})).post;assert.deepEqual([kept(FIRST_POST),kept(before),kept('Моё')],[DEFAULT_POST,DEFAULT_POST,'Моё']);
});
test('the settings of the invitation survive, and damaged ones return to the original',()=>{
  const old=store({'hitori-cut:auto-kit:v1':JSON.stringify({voices:[],effects:true})});
  assert.deepEqual([readKit(old).counter,readKit(old).invite,readKit(old).post],[true,DEFAULT_INVITE,DEFAULT_POST],'a kit saved by an earlier version');
  const disk=store(),mine={...EMPTY_KIT,counter:false,post:'Моя подпись',invite:{...DEFAULT_INVITE,on:false,headings:['Свой вопрос?'],name:'@mychannel',note:''}};
  writeKit(mine,disk);assert.deepEqual(readKit(disk),mine);assert.deepEqual(readKit(disk).invite.note,'','an emptied line stays empty');
  assert.deepEqual(withVoice(mine,{soundId:'sound-'+'a'.repeat(64),name:'v',duration:18,level:-18,words:[]}).invite,mine.invite);
  const damaged=readInvite({on:'no',headings:[5,'  Раз  два ','раз два','х'.repeat(99)],name:'',note:7,button:'x'.repeat(99),link:'a\nb'});
  assert.deepEqual(damaged.headings,['Раз два','х'.repeat(40)]);assert.deepEqual([damaged.on,damaged.name,damaged.note,damaged.button.length,damaged.link],[true,DEFAULT_INVITE.name,DEFAULT_INVITE.note,OUTRO_LIMITS.button,'a b']);
  const {on:_on,headings,...texts}=damaged;assert.doesNotThrow(()=>parseOutro({seconds:2.4,heading:headings[0],...texts}));
  assert.equal(parseHeadings(Array.from({length:99},(_,i)=>'Вопрос '+i).join('\n')).length,MAX_HEADINGS);assert.deepEqual(parseHeadings(' \n'),[...BUILT_IN_HEADINGS]);
});
test('the history knows the question, and two complaints about effects also remove the counter',()=>{
  const disk=store(),reel={id:'1',at:1,title:'Т',phrase:'Т',invite:'Хочешь так же?',name:'т.mp4',duration:18.5,clips:[],patterns:[],signature:'s',opening:'o',complaints:[]};
  writeMemory({reels:[reel],unsuitable:[],used:[],forgiven:0},disk);assert.equal(readMemory(disk).reels[0].invite,'Хочешь так же?');
  const none={kills:0,gaps:0,quality:0,effects:0};
  assert.deepEqual([0,1,2].map(effects=>rulesFrom({...none,effects}).counter),[true,true,false]);assert.match(describeRules({...none,effects:2})[0],/счётчика/);
});
