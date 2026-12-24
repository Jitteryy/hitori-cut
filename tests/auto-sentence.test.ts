import test from 'node:test';
import assert from 'node:assert/strict';
import {fightEvents,type Sample} from '../src/auto/events';
import {createObserver} from '../src/auto/observe';
import {EMPTY_READING,readPlates,type Crop} from '../src/auto/plates';
import {createSentenceReader,readSentence,sentenceLines,type Sentence} from '../src/auto/sentence';

// The sentences are drawn by code from dots, 16 by 16 a letter. Real recordings never enter the repository.
const random=(seed:number)=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
/** Rows of dots as hexadecimal numbers. */
const LETTERS={
  you:'0 980 980 19fe 332e 3206 7220 7060 1124 1324 1326 1326 1226 10e0 10e0 0',
  use:'0 1860 1ffe 1060 3060 33fe 7226 7226 33fe 3260 3240 31c0 31f0 3ffe 160e 0',
  with:'0 1ffc 3ffc 3084 3084 3ffc 39cc 3084 3184 3ffc 318c 3084 6084 609c 1c 0',
  hit:'0 180 180 1ffc 988 0 3d9c 3ffe 1184 118c 318c 118c 19cc 1ffc c 0',
  fall:'0 1fc2 1bc6 320e 320e 36ce 77fe 700e 310e 33de 339e 3106 33e6 3fce 100e 0',
  wash:'0 2300 37fe e06 406 67e6 3486 4c6 7f6 1086 3496 37f6 63e4 601c 403c 0',
  away:'0 3060 3860 60 7fe 7264 3060 70 f0 1898 3198 338c 772e 6e26 6402 0',
  done:'0 1ffc 3ffc 1c 30 e0 c0 c0 80 80 80 80 80 380 780 0',
  just:'0 3ffc 3ffc 180 180 1180 1180 11fc 1180 1180 1180 1180 1180 7ffc 7ffc 0',
  now:'0 200 37fc 7ffe c40 840 1840 33f8 73fc 7040 3040 3040 3040 3ffe 1218 0',
  first:'0 400 fc0 1840 38e8 2018 18 18 8 18 88 2c8c 6c1e 6ff2 7f0 0',
  aid:'0 620 d20 3f7e 2c6e 2044 26c4 1ccc c6c c38 3f18 6738 47c 1ce6 1842 0',
  kit:'0 c00 1ff8 1ffc 300c 3bcc 1fcc 184c 184c 1fcc 1818 1800 1802 1ffe ffc 0',
} as const;
type Letter=keyof typeof LETTERS|number|' '|'['/* the grenade */|'#'/* two letters behind a panel */;
const dots=new Map<Letter,number[]>(Object.entries(LETTERS).map(([name,rows])=>[name as Letter,rows.split(' ').map(row=>parseInt(row,16))]));
/** Some other letter: strokes along and across, two dots wide. */
function other(seed:number):number[]{
  const next=random(seed*977+13),rows=new Array<number>(16).fill(0),put=(x:number,y:number,w:number,h:number)=>{for(let r=y;r<y+h;r++)for(let c=x;c<x+w;c++)rows[r]|=1<<(15-c);};
  for(const x of [1,6,11])put(x+Math.floor(next()*3),1+Math.floor(next()*3),2,12);
  for(const y of [1,7,13])put(1+Math.floor(next()*3),y,9+Math.floor(next()*4),2);
  return rows;
}
const WIDTH:Partial<Record<Letter,number>>={' ':.35,'[':3.65,'#':2};
type Scene={line?:Letter[];/** Letters of a door panel that shine through behind the line, and where they begin, in letters from the middle. */panel?:[Letter[],number];/** The size of a letter as a share of the height. */em?:number;row?:number;height?:number;wide?:number;bright?:boolean;shift?:number;light?:number};
/** The part of the screen that the observer asks for, with one sentence in the middle. */
function draw({line=[],panel,em:size=.0273,row=.675,height=720,wide=16/9,bright,shift=0,light=1}:Scene):Crop{
  const {frame,crop}=createObserver('a',Math.round(height*wide),height),{x:left,y:top,width,height:rows}=crop,data=new Uint8ClampedArray(width*rows*4),noise=random(7),em=size*height,length=line.reduce((sum,l)=>sum+(WIDTH[l]??1)*em,0),begin=frame.width/2-length/2-left+shift,middle=row*height-top;
  for(let i=0,p=0;i<width*rows;i++,p+=4){const x=i%width,y=(i-x)/width,back=bright&&Math.abs(x-width/2)>30?178+noise()*14:46+noise()*26,v=length&&Math.abs(y-middle)<em*.8?back*.8:back;data[p]=v;data[p+1]=v+4;data[p+2]=v+2;data[p+3]=255;}
  const put=(x0:number,y0:number,w:number,h:number,cover:(u:number,v:number)=>number,colour:readonly number[])=>{
    for(let y=Math.floor(y0);y<y0+h;y++)for(let x=Math.floor(x0);x<x0+w;x++){
      let part=0;for(let j=0;j<4;j++)for(let i=0;i<4;i++){const u=(x+(i+.5)/4-x0)/w,v=(y+(j+.5)/4-y0)/h;if(u>=0&&u<1&&v>=0&&v<1)part+=cover(u,v)/16;}
      const p=(y*width+x)*4;for(let c=0;c<3;c++)data[p+c]+=(colour[c]-data[p+c])*part*light;
    }
  };
  const write=(letters:Letter[],x:number,middle:number)=>{for(const letter of letters){
    const w=(WIDTH[letter]??1)*em;
    if(letter==='#')put(x,middle-em*2,w,em*4,()=>1,[120,92,56]);
    else if(letter==='[')put(x+em*.3,middle-em*.7,w-em*.6,em*1.4,(u,v)=>Math.abs(u-1+v)<.35?1:0,[150,132,84]);
    else if(letter!==' '){const bits=typeof letter==='number'?other(letter):dots.get(letter)!;put(x,middle-em/2,w,em,(u,v)=>bits[Math.floor(v*16)]>>(15-Math.floor(u*16))&1,[238,242,240]);}
    x+=w;
  }};
  if(panel)write(panel[0],frame.width/2-left+panel[1]*em,middle-em*.25);
  write(line,begin,middle);
  return {...crop,data,frameWidth:frame.width,frameHeight:frame.height};
}
const YOU:Letter[]=['you','use','with',' '],WEAPON:Letter[]=[1,2,3,4,5,6,7,8,9],HIT:Letter[]=[' ','hit','fall','done',' '],KILLED:Letter[]=[' ','wash','away','done','['],HERO:Letter[]=[201,202,203,204],VICTIM:Letter[]=[205,206,207,208];
const knock=(name:Letter[]=HERO):Letter[]=>[...YOU,...WEAPON,...HIT,...name],kill=(name:Letter[]=HERO):Letter[]=>[...YOU,...WEAPON,...KILLED,...name];
const read=(scene:Scene)=>readSentence(draw(scene)),kinds=(scene:Scene)=>read(scene)?.kind;

test('both words are read at every size of the picture and of the letters, on dark and on bright ground',()=>{
  for(const height of [480,600,720])for(const em of [.0194,.0218,.0273])for(const bright of [false,true]){
    const scene={height,em,bright,row:em<.02?.8:.675},down=read({...scene,line:knock()}),dead=read({...scene,line:kill()}),where=JSON.stringify(scene);
    assert.equal(down?.kind,'knock',where);assert.equal(dead?.kind,'elimination',where);
    const length=(3+.35+9+.35+3+.35+4)*em*height,middle=Math.round(height*16/9)/2;
    assert.ok(Math.abs(down!.start-(middle-length/2))<em*height*.2,where);assert.ok(Math.abs(down!.em/height-em)<em*.06,where);
    assert.ok(Math.abs(down!.box.y+down!.box.height/2-scene.row*height)<em*height*.2&&Math.abs(down!.box.x+down!.box.width/2-middle)<1,where);
  }
});
/** What three readings of the same picture give: one line or nothing. */
const said=(scene:Scene)=>{const sentence=read(scene);return sentenceLines([0,.1,.2].map(time=>({time,sentence}))).length;};
test('other sentences in the same place are refused',()=>{
  assert.equal(said({line:knock()}),1);assert.equal(said({}),0,'nothing');
  assert.equal(said({line:['just','now','use','with','first','aid','kit']}),0,'using a first-aid kit');
  assert.equal(said({line:[...HERO,' ','use','with',' ',...WEAPON,...HIT,'you']}),0,'somebody knocked the player');
  assert.equal(said({line:['you',61,62,63,' ',...HERO,' ','use','with',' ',...WEAPON,...HIT,...VICTIM]}),0,'a mate of the player knocked somebody');
  assert.equal(said({line:['you',61,62,63,' ',...VICTIM,' ',64,'use','with',' ',...WEAPON,...KILLED,...HERO]}),0,'a mate was eliminated');
  assert.equal(said({line:['[',...HERO,65,66,64,'wash','away','done']}),0,'somebody was eliminated in the end');
  assert.equal(said({line:[...YOU,...WEAPON,' ',41,42,'done',' ',...HERO]}),0,'another word at the end');
  assert.equal(said({line:[...WEAPON,...HERO,...VICTIM]}),0,'only letters');
});
test('somebody\'s own words that begin with "you" and hold the verb are refused, whatever stands between',()=>{
  for(let n=0;n<24;n++){
    const some=(k:number):Letter[]=>Array.from({length:k},(_,i)=>300+n*20+i),verb:Letter[]=n%2?['hit','fall','done']:['wash','away','done'],line:Letter[]=['you',300+n,...(n%4?['with' as const]:[]),...some(3+n%7),...verb,...some(n%5)];
    assert.equal(said({line,em:n%3?.0273:.0218}),0,`${n}`);
  }
});
test('something in front of the weapon or of the name does not matter, in front of the word it does',()=>{
  const behind=(at:number,line=kill())=>[...line.slice(0,at),'#',...line.slice(at+2)] as Letter[];
  assert.equal(kinds({line:behind(6)}),'elimination');assert.equal(kinds({line:behind(9,knock())}),'knock');assert.equal(kinds({line:behind(19)}),'elimination');
  assert.equal(said({line:behind(14)}),0);
});
test('a long sentence in a narrow picture still has its beginning',()=>{
  const line=[...YOU,...WEAPON,51,52,53,54,55,...KILLED,...HERO,56,57,58,59,60,61] as Letter[];
  assert.equal(kinds({line,wide:1016/720,em:.0218,row:.773}),'elimination');
  // The reader of the other lines still gets its own part of the picture.
  const {crop}=createObserver('a',1016,720),wide=createObserver('a',1600,720).crop;
  assert.ok(crop.x<Math.round(1016*.22));assert.deepEqual([wide.x,wide.width],[352,896]);
});

/** Ten readings a second; each entry holds its picture from the first to the last second. */
function timeline(seconds:number,entries:[number,number,Scene][]):Sample[]{
  const seen=entries.map(([from,to,scene])=>({from,to,sentence:readSentence(draw(scene))}));
  return Array.from({length:Math.round(seconds*10)},(_,i)=>{const time=i/10;return {time,plates:EMPTY_READING,sentence:seen.find(e=>time>=e.from-1e-9&&time<e.to-1e-9)?.sentence??null};});
}
const observe=(samples:Sample[],extra:Partial<Parameters<typeof fightEvents>[1]>={})=>fightEvents('a',{samples,shots:[{start:0,end:samples.length/10}],cuts:[],gunshots:[],width:1280,height:720,...extra});
const brief=(events:ReturnType<typeof observe>)=>events.map(e=>[e.kind,Math.round(e.result*10)/10,e.own]);

test('a sentence is a sure event of the player with its place, its first shot and the calm before it',()=>{
  const [down,dead,...rest]=observe(timeline(14,[[3,5,{line:knock()}],[8,10,{line:kill()}]]),{gunshots:[2.2,2.4,2.8,7.1,7.3,7.7]});
  assert.deepEqual(brief([down,dead]),[['knock',3,true],['elimination',8,true]]);assert.equal(rest.length,0);
  assert.ok(down.confidence>=.8&&dead.confidence>=.8);assert.ok(dead.evidence.includes('notice')&&dead.evidence.includes('shots'));
  assert.equal(dead.start,7.1);assert.equal(dead.action,7.7);assert.ok(Math.abs(dead.calm!-4.3)<.01);
  assert.ok(dead.area!.top>.65&&dead.area!.top<.675&&dead.area!.bottom>.73&&dead.area!.bottom<.76&&dead.area!.left<.4&&dead.area!.right>.6);
});
test('two victims in a row are two events, with a longer name or with one of the same length',()=>{
  assert.deepEqual(brief(observe(timeline(12,[[3,4.5,{line:kill()}],[4.5,6,{line:kill([205,206,207])}]]))),[['elimination',3,true],['elimination',4.5,true]]);
  assert.deepEqual(brief(observe(timeline(12,[[3,4.5,{line:knock()}],[4.5,6,{line:knock(VICTIM)}]]))),[['knock',3,true],['knock',4.5,true]]);
  assert.deepEqual(brief(observe(timeline(12,[[3,4.5,{line:knock()}],[4.6,6,{line:knock(VICTIM)}],[6,8,{line:kill(VICTIM)}]]))),[['knock',3,true],['knock',4.6,true],['elimination',6,true]]);
});
test('names of the same length keep both words in their place, and the letters alone tell the victims apart',()=>{
  const names=Array.from({length:8},(_,n)=>Array.from({length:4},(_,i)=>400+n*10+i) as Letter[]);
  for(const make of [knock,kill])for(let n=1;n<names.length;n++)
    assert.equal(sentenceLines(timeline(4,[[1,2,{line:make(names[n-1])}],[2,3,{line:make(names[n])}]])).length,2,`${n}`);
});
test('a door panel behind the name, a panel over it and a name that shows up late are one victim',()=>{
  const line=kill(),door:Letter[]=[501,502,503,504],once=(...entries:[number,number,Scene][])=>assert.equal(sentenceLines(timeline(8,entries)).length,1);
  // The name begins 8.7 letters right of the middle.
  for(const at of [7.9,8.6,9.4]){once([1,2,{line}],[2,3,{line,panel:[door,at]}],[3,4,{line}]);once([1,2,{line,panel:[door,at]}],[2,3,{line}]);}
  // Other letters stand in the place of the name for a second, and then it is there again.
  once([1,2,{line}],[2,3,{line:kill(VICTIM)}],[3,4,{line}]);
  once([1,1.5,{line:[...line.slice(0,-4),'#','#']}],[1.5,3,{line}]);
});
test('the same words that come again after the game had to take them away are a second result',()=>{
  const line=knock(),two=timeline(12,[[1,4,{line}],[6,9,{line}]]),hidden=timeline(12,[[1,2.5,{line}],[4,5.5,{line}]]);
  assert.deepEqual(sentenceLines(two).map(l=>l.from),[1,6]);assert.deepEqual(sentenceLines(hidden).map(l=>[l.from,l.until]),[[1,5.4]]);
});
test('a line is dated from the first picture where its words can be made out',()=>{
  const line=kill(),faint=draw({line,light:.2}),clear=draw({line}),none=draw({}),other=draw({line:knock(),light:.2}),reader=createSentenceReader();
  assert.equal(readSentence(faint),null);
  const seen=(crops:Crop[])=>{const next=createSentenceReader();return sentenceLines(crops.map((crop,i)=>({time:i/10,sentence:next(crop)}))).map(l=>l.from);};
  assert.deepEqual(seen([none,none,none,faint,faint,clear,clear,clear]),[.3]);
  assert.deepEqual(seen([none,none,other,other,none,clear,clear,clear]),[.5]);assert.deepEqual(seen([none,none,other,clear,clear]),[.3]);
  // The caller fills the same memory with the next picture.
  const data=new Uint8ClampedArray(none.data.length),dates:(Sentence|null)[]=[none,faint,clear].map(crop=>{data.set(crop.data);return reader({...crop,data});});
  assert.deepEqual(dates.map(d=>d&&d.since),[null,null,1]);
});
test('the same line half hidden, faded, out of sight for a moment or once drawn aside is one event',()=>{
  const line=kill(),hidden=[...line.slice(0,6),'#',...line.slice(8)] as Letter[],name=[...line.slice(0,18),'#','#'] as Letter[],end=[...line.slice(0,20),'#'] as Letter[],lost=[...line.slice(0,14),'#',...line.slice(16)] as Letter[];
  assert.deepEqual(brief(observe(timeline(12,[[3,3.2,{line,light:.65}],[3.2,4,{line}],[4,4.6,{line:hidden}],[4.6,5,{line:end}],[5,5.4,{line:name}],[5.4,6,{line:lost}],[6,7,{line}]]))),[['elimination',3,true]]);
  assert.deepEqual(brief(observe(timeline(12,[[3,3.1,{line,shift:60}],[3.1,5,{line}]]))),[['elimination',3,true]]);
  assert.deepEqual(brief(observe(timeline(12,[[3,3.1,{line}]]))),[],'one reading proves nothing');
  assert.equal(sentenceLines(timeline(16,[[3,5,{line}],[9,11,{line}]])).length,2,'the same words much later are written anew');
});
test('a sentence that stands there when a shot begins belongs to footage that was cut off',()=>{
  const samples=timeline(12,[[3.1,5,{line:kill()}],[8,10,{line:kill(VICTIM)}]]);
  assert.deepEqual(brief(observe(samples,{shots:[{start:0,end:2.95},{start:3,end:12}],cuts:[3]})),[['elimination',8,true]]);
});
test('what the other reader makes of the place of a sentence is not a second event',()=>{
  const box={x:400,y:478,width:480,height:20},plates={...EMPTY_READING,notice:box,reward:{...box,y:440,width:120},text:new Uint8Array(64).map((_,i)=>i*37%200),sign:'dead' as const};
  const mixed=timeline(12,[[3,5,{line:kill()}]]).map(s=>s.time>=3.2&&s.time<4.4?{...s,plates}:s);
  assert.equal(observe(mixed.map(s=>({...s,sentence:null}))).length,1);
  // Also when the sentence itself is left out, because it came with the cut.
  assert.deepEqual(brief(observe(mixed,{shots:[{start:0,end:2.75},{start:2.8,end:12}],cuts:[2.8]})),[]);
  assert.deepEqual(brief(observe(mixed)),[['elimination',3,true]]);
});
test('the reader of the light blue lines sees nothing in a white one',()=>{
  const crop=draw({line:kill(),height:720});
  assert.equal(readPlates(crop).notice,null);
});
