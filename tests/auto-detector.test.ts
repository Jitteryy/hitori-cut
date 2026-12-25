import test from 'node:test';
import assert from 'node:assert/strict';
import {fightEvents,openingShot,SAME_NAME,type Sample} from '../src/auto/events';
import {createLoudness,gunshots,loudnessBetween} from '../src/auto/gunfire';
import {createPanels} from '../src/auto/panels';
import {EMPTY_READING,NOTICE_AREA,readPlates,sameText,sameVictim,type Crop} from '../src/auto/plates';
import {covered,createScreen} from '../src/auto/screen';
import type {Scan} from '../src/auto/scan';
import {brightness,createLooker,createOverlay,findShots,LIGHT_STEP,LOOK,without} from '../src/auto/shots';
import {CLOSE_READS,closeWindows,refine} from '../src/youtube/closer';

// Everything here is drawn by code. Real recordings never enter the repository.
const random=(seed:number)=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
const W=1280,H=720,left=Math.round(W*NOTICE_AREA.left),top=Math.round(H*NOTICE_AREA.top),width=Math.round(W*(NOTICE_AREA.right-NOTICE_AREA.left)),height=Math.round(H*(NOTICE_AREA.bottom-NOTICE_AREA.top));
type Colour=[number,number,number];
type Drawing={reward?:boolean;killer?:number;victim?:number;badge?:Colour;counter?:boolean;flash?:boolean;red?:boolean;/** Something dark runs in front, from here to there around the middle. */cover?:[number,number];
  /** What the line says about the victim: a kill when there is a reward, otherwise a knock. */sign?:keyof typeof SIGNS|'none';/** The other enemies of a finished squad die without a weapon in the line. */bare?:boolean;/** Rows below the usual place. */lower?:number;/** What lies behind the line. */ground?:Colour};
/** The signs between the two names, 14 pixels high like the letters. */
const SIGNS={
  dead:['...########...','..##########..','..##########..','..###.##.###..','..##########..','..##########..','..##.####.##..','..##########..','..##########..','..##########..','..##########..','##############','##############','..............'],
  aim:['......##......','......##......','....######....','...##.##.##...','..##..##..##..','..#........#..','####..##..####','####..##..####','..#........#..','..##..##..##..','...##.##.##...','....######....','......##......','......##......'],
  down:['..................','..................','..................','..........########','..........########','......############','......############','....##############','....##############','#############.##..','#############.##..','#########.........','#########.........','..................'],
} as const;
const YELLOW:Colour=[232,204,52],BLUE:Colour=[50,110,235],/** No number at all: the colour of the ground. */NONE:Colour=[60,64,54];
/** The two rows the game draws in the lower middle of the screen. */
function draw({reward,killer,victim=1,badge=YELLOW,counter,flash,red,cover,sign=reward?'dead':'down',bare,lower=0,ground}:Drawing):Crop{
  const data=new Uint8ClampedArray(width*height*4),noise=random(7),middle=W/2-left,row=170+lower;
  for(let i=0;i<data.length;i+=4){const v=52+noise()*22,[r,g,b]=ground?ground.map(c=>c+v-63):[v,v+4,v-6];data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=255;}
  const box=(x:number,y:number,w:number,h:number,[r,g,b]:Colour)=>{for(let j=Math.round(y);j<y+h;j++)for(let i=Math.round(x);i<x+w;i++){const p=(j*width+i)*4;data[p]=r;data[p+1]=g;data[p+2]=b;}};
  const letters=(x:number,to:number,y:number,h:number,colour:Colour,seed:number)=>{const next=random(seed*977+13);while(x<to){const w=2+Math.floor(next()*3);const low=next()<.3,half=low||next()<.5;if(next()<.8)box(x,y+(low?h/2:0),w,half?h/2:h,colour);x+=w+2+Math.floor(next()*3);}};
  if(reward){box(middle-97,row,36,20,[240,160,44]);box(middle-86,row+4,3,12,[60,40,20]);box(middle-74,row+4,3,12,[60,40,20]);letters(middle-54,middle+70,row+3,14,[244,244,240],5);}
  // The game centres every line.
  if(killer!==undefined){const colour:Colour=red?[220,60,70]:[92,196,224],shift=8-victim%3*4+(bare?21:0),from=middle+shift;box(from-158,row+28,14,14,badge);letters(from-134,from-50,row+28,14,colour,killer);if(!bare)box(from-40,row+32,34,6,colour);
    // The victim's name begins right of the sign.
    const at=bare?from-38:from+4;
    if(sign!=='none')SIGNS[sign].forEach((line,y)=>[...line].forEach((c,x)=>{if(c==='#')box(at+x,row+28+y,1,1,colour);}));
    letters(at+28,at+138+victim%3*8,row+28,14,colour,100+victim);}
  if(counter)letters(middle-40,middle+40,row+48,16,[226,54,40],9);
  if(flash)box(middle-90,row-6,70,60,[255,196,90]);
  if(cover)box(middle+cover[0],row+22,cover[1]-cover[0],40,[58,52,44]);
  return {data,width,height,x:left,y:top,frameWidth:W,frameHeight:H};
}
const kill=(victim:number,extra:Drawing={})=>readPlates(draw({reward:true,killer:1,victim,counter:true,...extra})),knock=(victim:number)=>readPlates(draw({killer:1,victim}));

test('the reward row, the line and the counter are read separately',()=>{
  const both=kill(2);
  assert.ok(both.reward);assert.ok(both.notice);assert.equal(both.badge,'yellow');assert.ok(both.counter>.02);
  assert.ok(Math.abs(both.reward!.x+both.reward!.width/2-(W/2-79))<4);
  const line=knock(2);
  assert.equal(line.reward,null);assert.ok(line.notice);
  assert.equal(readPlates(draw({killer:4,badge:BLUE})).badge,'blue');
});
test('the number in the squad is read over the sky, the sea and the grass as well',()=>{
  const grounds:Record<string,Colour>={'the day sky':[138,176,214],'the evening sky':[84,112,156],'the sea':[58,104,128],'deep water':[30,80,130],grass:[86,128,54],sand:[196,170,110],rust:[150,84,44]};
  const numbers:[string|null,Colour|null][]=[['yellow',YELLOW],['orange',[236,140,40]],['blue',BLUE],['green',[60,190,80]],[null,null]];
  for(const [place,ground] of Object.entries(grounds))for(const [name,badge] of numbers){const p=readPlates(draw({killer:1,victim:2,ground,badge:badge??ground}));assert.ok(p.notice,place);assert.equal(p.badge,name,`${name} over ${place}`);}
  // The player looks up while the line stands there: it is the same kill.
  const line=(ground?:Colour)=>readPlates(draw({reward:true,killer:1,victim:2,ground,...(ground?{}:{counter:true})}));
  assert.deepEqual(brief(observe(timeline(20,[[3,4.5,line()],[4.5,6,line(grounds['the evening sky'])],[10,12,kill(3)]]))),[['elimination',3,true],['elimination',10,true]]);
});
test('an empty screen, muzzle fire, and the red line about a team mate are not results',()=>{
  assert.deepEqual(readPlates(draw({})),EMPTY_READING);
  assert.equal(readPlates(draw({flash:true})).reward,null);
  assert.equal(readPlates(draw({killer:1,red:true})).notice,null);
});
test('the same line is recognised again and another name is not',()=>{
  assert.ok(sameText(kill(2).text,kill(2).text)>.99);
  assert.ok(sameText(kill(2).text,kill(3).text)<.82);
  assert.ok(sameText(kill(2).name,knock(3).name)>=SAME_NAME);
  assert.ok(sameText(kill(2).name,readPlates(draw({killer:4,badge:BLUE})).name)<SAME_NAME);
  assert.equal(sameText(null,kill(2).text),0);
});

/** Ten readings a second; each entry holds its picture from the first to the last second. */
function timeline(seconds:number,entries:[number,number,Sample['plates']][]):Sample[]{
  return Array.from({length:Math.round(seconds*10)},(_,i)=>{const time=i/10;return {time,plates:entries.find(([from,to])=>time>=from-1e-9&&time<to-1e-9)?.[2]??EMPTY_READING};});
}
const observe=(samples:Sample[],extra:Partial<Parameters<typeof fightEvents>[1]>={})=>fightEvents('a',{samples,shots:[{start:0,end:samples.length/10}],cuts:[],gunshots:[],width:W,height:H,...extra});
const brief=(events:ReturnType<typeof observe>)=>events.map(e=>[e.kind,Math.round(e.result*10)/10,e.own]);

test('a notice counts once however long it stays, and a new name is a new result',()=>{
  const events=observe(timeline(24,[[3,7.5,kill(2)],[10,12,kill(3)],[12,14,kill(4)],[18,20,knock(5)]]));
  assert.deepEqual(brief(events),[['elimination',3,true],['elimination',10,true],['elimination',12,true],['knock',18,true]]);
});
test('finishing a knocked enemy is one knock and one elimination, never two kills',()=>{
  const events=observe(timeline(20,[[3,4.5,knock(2)],[6,8,kill(2)],[11,13,kill(3)]]));
  assert.deepEqual(brief(events),[['knock',3,true],['elimination',6,true],['elimination',11,true]]);
});
test('a second kill right after the first one is counted, even when the line fades in between',()=>{
  const fading=readPlates(draw({reward:true})),samples=timeline(20,[[3,3.5,kill(2)],[3.5,3.8,fading],[3.8,3.9,kill(3)],[3.9,4,fading],[4,4.2,kill(3)],[9,11,kill(4)]]);
  const expected=[['elimination',3,true],['elimination',3.8,true],['elimination',9,true]];
  assert.deepEqual(brief(observe(samples)),expected);assert.ok(observe(samples).every(e=>e.confidence>=.8));
  // Even if the recording is cut a moment later: the line was read twice, so it is not the first one fading out.
  assert.deepEqual(brief(observe(samples,{shots:[{start:0,end:4.2},{start:4.3,end:20}],cuts:[4.25]})),expected);
});
test('a reward above the line of a knock belongs to the line that follows',()=>{
  const fading=readPlates(draw({reward:true})),over=kill(2,{counter:false,sign:'down'});
  const samples=timeline(20,[[3,4,knock(2)],[4,4.3,over],[4.3,4.4,fading],[4.4,6,kill(3)],[9,11,kill(4)]]);
  assert.deepEqual(brief(observe(samples)),[['knock',3,true],['elimination',4,true],['elimination',9,true]]);
  // The old line is gone for longer. What the game wrote there nobody can tell, so only what was read is counted.
  const unread=observe(timeline(20,[[3,4,knock(2)],[4,4.1,over],[4.1,4.6,fading],[4.6,6,kill(3)],[9,11,kill(4)]]));
  assert.deepEqual(brief(unread),[['knock',3,true],['elimination',4.6,true],['elimination',9,true]]);
});
test('somebody running in front of a line does not make another result of it',()=>{
  const hidden=(from:number,to:number)=>kill(2,{cover:[from,to]});
  const samples=timeline(20,[[3,3.4,kill(2)],[3.4,3.6,hidden(-140,-60)],[3.6,3.8,hidden(-100,-20)],[3.8,4.1,hidden(-60,30)],[4.1,4.4,hidden(20,80)],[4.4,5,hidden(70,140)],[9,11,kill(4)]]);
  assert.deepEqual(brief(observe(samples)),[['elimination',3,true],['elimination',9,true]]);
});
test('the sign in the line decides, with or without a reward, and a few misread ones change nothing',()=>{
  const dead=readPlates(draw({killer:1,victim:2,sign:'dead'})),aim=readPlates(draw({killer:1,victim:5,sign:'aim'}));
  assert.deepEqual([knock(2).sign,dead.sign,aim.sign,kill(2).sign,readPlates(draw({killer:1,sign:'none'})).sign],['down','dead','dead','dead',null]);
  assert.deepEqual(brief(observe(timeline(20,[[3,5,dead],[8,10,aim],[13,15,knock(3)]]))),[['elimination',3,true],['elimination',8,true],['knock',13,true]]);
  assert.deepEqual(brief(observe(timeline(20,[[3,4,knock(2)],[4,4.2,dead],[4.2,5.5,knock(2)]]))),[['knock',3,true]]);
});
test('a reward without a line proves nothing, because loot is paid for too',()=>{
  const loot=readPlates(draw({reward:true})),reds=readPlates(draw({reward:true,counter:true})),expected=[['elimination',3,true],['unclear',9,true]];
  assert.deepEqual(brief(observe(timeline(20,[[3,5,kill(2)],[9,11,loot]]))),expected);
  assert.deepEqual(brief(observe(timeline(20,[[3,5,kill(2)],[9,9.4,loot],[9.4,10.2,reds]]))),expected,'red things in the open bag are no counter');
  assert.ok(observe(timeline(20,[[3,5,kill(2)],[9,11,loot]])).every(e=>e.kind!=='unclear'||e.confidence<.5));
});
test('a line that was out of sight for a moment is one result, the same line much later is another',()=>{
  assert.deepEqual(brief(observe(timeline(20,[[3,4,kill(2)],[4.9,6,kill(2)]]))),[['elimination',3,true]]);
  // A line stays for a little over three seconds, so what stands there for longer was written twice.
  assert.deepEqual(brief(observe(timeline(20,[[3,5.6,kill(2)],[6.8,9,kill(2)]]))),[['elimination',3,true],['elimination',6.8,true]]);
});
test('the rest of a finished squad dies without a weapon in the line, and every one counts',()=>{
  assert.deepEqual(brief(observe(timeline(20,[[3,3.5,kill(2,{bare:true})],[3.5,3.9,kill(3,{bare:true})],[3.9,6.5,kill(4)]]))),[['elimination',3,true],['elimination',3.5,true],['elimination',3.9,true]]);
});
test('the reward tells whose kill it is when the number in the squad was another one',()=>{
  const other=(reward:boolean)=>readPlates(draw({reward,killer:4,victim:6,badge:BLUE,sign:'dead'}));
  assert.deepEqual(brief(observe(timeline(24,[[3,5,kill(2)],[8,10,kill(3)],[13,15,other(true)],[18,20,other(false)]]))),[['elimination',3,true],['elimination',8,true],['elimination',13,true],['elimination',18,false]]);
});
test('a reward for loot that still stands there does not date the kill that comes under it',()=>{
  const loot=readPlates(draw({reward:true}));
  const kills=(entries:[number,number,Sample['plates']][])=>brief(observe(timeline(24,[[3,5,kill(2)],...entries,[16,18,kill(4)]]))).filter(([kind])=>kind!=='unclear').slice(1,-1);
  for(const long of [1,1.5,2.9])assert.deepEqual(kills([[10-long,10,loot],[10,12.5,kill(3)]]),[['elimination',10,true]],`loot ${long} s before`);
  // The red counter is read a moment before the line: still one kill.
  assert.deepEqual(kills([[8.5,9.9,loot],[9.9,10,readPlates(draw({reward:true,counter:true}))],[10,12.5,kill(3)]]),[['elimination',10,true]]);
  // The game writes its line a moment after the reward, and that moment belongs to the kill. In somebody's slow motion it is a longer one.
  for(const moment of [.3,.8])assert.deepEqual(kills([[10-moment,10,loot],[10,12.5,kill(3)]]),[['elimination',10-moment,true]]);
  // Somebody's white flash hid the reward as well: the line may have been there all the time.
  assert.deepEqual(brief(observe(timeline(24,[[3,5,kill(2)],[9.1,9.5,loot],[9.7,10,loot],[10,12.5,kill(3)]]))),[['elimination',3,true],['elimination',9.1,true]]);
});
test('a kill of a squad mate under the reward for loot stays his',()=>{
  const loot=readPlates(draw({reward:true})),his=readPlates(draw({reward:true,killer:4,victim:6,badge:BLUE,sign:'dead'}));
  const owners=(entries:[number,number,Sample['plates']][])=>brief(observe(timeline(24,[[3,5,kill(2)],[8,9,kill(3)],...entries,[14,16,his],[19,21,kill(5)]]))).filter(([kind])=>kind!=='unclear').map(([kind,,own])=>[kind,own]),expected=[['elimination',true],['elimination',true],['elimination',false],['elimination',true]];
  for(const long of [.6,.8,1.5,2.9])assert.deepEqual(owners([[14-long,14,loot]]),expected,`loot ${long} s before`);
  // Letters of the world stood under the reward for a single reading.
  const stray=readPlates(draw({reward:true,killer:9,victim:9,badge:NONE,sign:'none'}));assert.ok(stray.notice);
  assert.deepEqual(owners([[12,13.5,loot],[13.5,13.6,stray],[13.6,14,loot]]),expected);
});
test('a line that cannot be read does not hide a kill and is no doubt of its own beside clear ones',()=>{
  const loot=readPlates(draw({reward:true})),reds=readPlates(draw({reward:true,counter:true})),his=readPlates(draw({reward:true,killer:4,victim:6,badge:BLUE,sign:'dead'})),odd=readPlates(draw({reward:true,killer:9,victim:9,badge:NONE,sign:'none'}));
  // The reward and the red counter stood there for two seconds before the line of a mate came.
  assert.deepEqual(brief(observe(timeline(24,[[3,5,kill(2)],[8,8.5,loot],[8.5,10.5,reds],[10.5,12.5,his]]))),[['elimination',3,true],['elimination',8,true],['elimination',10.5,false]]);
  // Two quick kills with a half drawn line between them.
  assert.deepEqual(brief(observe(timeline(24,[[3,4,kill(2)],[4,4.4,odd],[4.4,6.5,kill(3)]]))),[['elimination',3,true],['elimination',4,true]]);
});
test('a squad mate who finishes the enemies that the player knocked is not the player',()=>{
  const his=(victim:number)=>readPlates(draw({reward:true,killer:4,victim,badge:BLUE,sign:'dead'}));
  // The game pays the player for both, whoever fired the last shot.
  assert.deepEqual(brief(observe(timeline(30,[[2,4,knock(2)],[7,9,knock(5)],[10.5,12.5,his(5)],[15,17,knock(9)],[18.5,20.5,his(9)]]))),[['knock',2,true],['knock',7,true],['elimination',10.5,true],['knock',15,true],['elimination',18.5,true]]);
});
test('a squad mate with more lines than the player is still not the player',()=>{
  const his=(victim:number,sign:'dead'|'down')=>readPlates(draw({killer:4,victim,badge:BLUE,sign})),mates=(sign:'dead'|'down'):[number,number,Sample['plates']][]=>[2,3,4,6,7,8,9].map((victim,i)=>[12+i*4,14+i*4,his(victim,sign)]);
  for(const sign of ['dead','down'] as const)assert.deepEqual(brief(observe(timeline(44,[[3,5,kill(2)],[7,9,kill(3)],...mates(sign)]))),[['elimination',3,true],['elimination',7,true],...mates(sign).map(([at])=>[sign==='dead'?'elimination':'knock',at,false])]);
});
test('shots before a cut say nothing about the kill after it',()=>{
  const event=(gunshots:number[])=>observe(timeline(14,[[10,12,kill(2)]]),{gunshots,cuts:[8.5],shots:[{start:0,end:8.5},{start:8.5,end:14}]})[0],before=event([8,8.2]),after=event([8,8.2,9.4]);
  assert.ok(!before.evidence.includes('shots'));assert.ok(Math.abs(before.action-9.85)<.01,`${before.action}`);
  assert.ok(after.evidence.includes('shots'));assert.ok(Math.abs(after.action-9.4)<.01&&after.confidence>before.confidence);
});
test('letters in another row are not the line of the game',()=>{
  const stray=(lower:number)=>readPlates(draw({killer:7,victim:9,badge:NONE,lower})),events=(lower:number)=>brief(observe(timeline(20,[[3,5,kill(2)],[8,9.5,stray(lower)],[13,15,kill(3)]])));
  assert.ok(stray(34).notice);assert.equal(stray(34).badge,null);
  assert.deepEqual(events(34),[['elimination',3,true],['elimination',13,true]]);
  assert.deepEqual(events(0),[['elimination',3,true],['knock',8,true],['elimination',13,true]],'the same letters where the game writes');
});
test('a line of a squad mate is kept apart',()=>{
  const mate=readPlates(draw({killer:4,victim:6,badge:BLUE}));
  const events=observe(timeline(24,[[3,5,kill(2)],[8,10,kill(3)],[13,15,mate],[18,20,kill(5)]]));
  assert.deepEqual(brief(events),[['elimination',3,true],['elimination',8,true],['knock',13,false],['elimination',18,true]]);
});
test('a result already on screen when a shot begins belongs to footage that was cut off',()=>{
  const samples=timeline(20,[[3,5,kill(2)],[9.1,11,kill(3)],[15,17,kill(4)]]),shots=[{start:0,end:8.95},{start:9,end:20}];
  assert.deepEqual(brief(observe(samples,{shots,cuts:[9]})),[['elimination',3,true],['elimination',15,true]]);
});
test('shots raise the certainty of a notice but prove nothing alone',()=>{
  const samples=timeline(24,[[3,5,kill(2)],[8,10,kill(3)],[13,15,kill(4)]]),burst=[19,19.1,19.2,19.3,19.4,19.5];
  const events=observe(samples,{gunshots:[2.4,2.6,2.8,...burst]}),[first,second]=events,guess=events[events.length-1];
  assert.ok(first.confidence>second.confidence);assert.ok(first.evidence.includes('shots'));assert.ok(Math.abs(first.action-2.8)<.01);
  assert.equal(guess.kind,'action');assert.ok(guess.confidence<=.5);assert.deepEqual(guess.evidence,['shots']);
  // Nothing but noise: no kill and no knock.
  assert.ok(observe(timeline(12,[]),{gunshots:burst.map(t=>t-10)}).every(e=>e.kind==='action'&&e.confidence<=.5));
});

/** Grey frames with a moving world and a mini-map that keeps still. */
function look(plan:(i:number)=>{view:number;map:number;blur?:boolean;light?:number;flash?:boolean;bag?:boolean},count:number,at=(i:number)=>i/30){
  const cache=new Map<number,Uint8Array>(),looker=createLooker();
  const blocks=(seed:number)=>{let b=cache.get(seed);if(!b){const next=random(seed*31+5);b=Uint8Array.from({length:64*64},()=>30+next()*190);cache.set(seed,b);}return b;};
  for(let i=0;i<count;i++){
    const {view,map,blur,light=1,flash,bag}=plan(i),world=blocks(view),corner=blocks(1000),grey=new Uint8Array(LOOK.width*LOOK.height);
    for(let y=0;y<LOOK.height;y++)for(let x=0;x<LOOK.width;x++){
      const onMap=x>=102&&x<158&&y<27,at=y*LOOK.width+x;
      const v=onMap?Math.abs((map===1?0:255)-(corner[(y>>2)*64+((x-101)>>2)]<125?60:195)):blur?120:world[((y>>2)%64)*64+(((x+(i>>1))>>2)%64)];
      grey[at]=bag&&x>=50&&x<110&&y>=40&&y<56?200:Math.min(255,(flash?70+v*.8:v)*light);
    }
    looker.add(at(i),grey);
  }
  return findShots(looker.looks,at(count));
}
test('a cut changes the map too, a scope or a flash does not',()=>{
  const cut=look(i=>({view:i<60?1:2,map:i<60?1:2}),150);
  assert.equal(cut.cuts.length,1);assert.equal(cut.cuts[0].kind,'hard');assert.ok(Math.abs(cut.cuts[0].time-2)<.05);
  assert.equal(cut.shots.length,2);assert.ok(cut.shots[0].end<=2&&cut.shots[1].start>=1.98);
  assert.equal(look(i=>({view:i<60?1:2,map:1}),150).cuts.length,0,'scope');
  assert.equal(look(i=>({view:1,map:1,flash:i===70}),150).cuts.length,0,'flash');
});
test('in a dark place even a small blink is known, but it is never a cut',()=>{
  const night=look(i=>({view:1,map:1,light:.16,bag:i>=70&&i<76}),150),day=look(i=>({view:1,map:1,bag:i>=70&&i<76}),150);
  assert.equal(night.cuts.length,0);assert.equal(night.shots.length,1);assert.deepEqual(night.jumps.map(t=>Math.round(t*30)),[70,76]);
  assert.deepEqual(day.jumps,[],'the same bag is hardly noticed by day');
});
test('the map is found among buttons that react to every scope and under a picture that never reacts',()=>{
  // Only a part of the corner is the map; it moves on a little all the time, like in the game.
  const noise=(seed:number)=>{const next=random(seed);return Uint8Array.from({length:64*64},()=>next()*255);},world=[1,2,3,4,5,6,7].map(noise),maps=[11,12,13].map(noise),button=noise(21),glued=noise(22);
  const scopes=[40,75,140,175],cuts=[100,200],view=(i:number)=>[...scopes,...cuts].filter(t=>i>=t).length,place=(i:number)=>cuts.filter(t=>i>=t).length;
  const video=(picture:boolean)=>{
    const looker=createLooker();
    for(let i=0;i<240;i++){
      const grey=new Uint8Array(LOOK.width*LOOK.height),sky=60+world[view(i)][0]*.5;
      for(let y=0;y<LOOK.height;y++)for(let x=0;x<LOOK.width;x++){
        let v=world[view(i)][((y>>2)%64)*64+(((x+(i>>1))>>2)%64)];
        if(x>=102&&x<158&&y<27){
          v=sky+(button[((y>>1)%64)*64+((x>>1)%64)]-128)*.3;
          if(x>=110&&x<126&&y>=3&&y<21)v=maps[place(i)][((y>>1)%64)*64+(((x+(i>>5))>>1)%64)];
          if(picture&&x>=134&&x<150&&y>=3&&y<18)v=glued[((y>>1)%64)*64+((x>>1)%64)];
        }
        grey[y*LOOK.width+x]=v;
      }
      looker.add(i/30,grey);
    }
    return findShots(looker.looks,8);
  };
  for(const picture of [false,true]){
    const {cuts:found,jumps,shots}=video(picture);
    assert.deepEqual(found.map(c=>Math.round(c.time*30)),cuts,'only the places where the map changed');
    assert.deepEqual(jumps.map(t=>Math.round(t*30)),[...scopes,...cuts].sort((a,b)=>a-b),'a scope is known too');
    assert.equal(shots.length,3);
  }
});
test('a blurred transition and black frames stay outside of every shot',()=>{
  const blur=look(i=>({view:i<60?1:2,map:i<60?1:2,blur:i>=57&&i<63}),150);
  assert.deepEqual(blur.cuts.map(c=>c.kind),['blur']);
  assert.ok(blur.shots.every(s=>s.end<=57/30||s.start>=62/30),JSON.stringify(blur.shots));
  const dark=look(i=>({view:1,map:1,light:i<9?.02:1}),150);
  assert.equal(dark.cuts[0].kind,'dark');assert.ok(dark.shots[0].start>=.28);
});

test('one black frame that stands for seconds stays outside of every shot',()=>{
  // Without a steady frame rate nothing is written until the picture changes again.
  const held=look(i=>({view:1,map:1,light:i===60?.02:1}),150,i=>i/30+(i>60?1.5:0));
  assert.equal(held.shots.length,2,JSON.stringify(held.shots));assert.ok(held.shots[0].end<=2&&held.shots[1].start>=61/30+1.5,JSON.stringify(held.shots));
});

test('words that stay over a moving picture are noticed, a moving picture alone is not',()=>{
  const covered=(ratio:number,letters:(x:number,y:number)=>boolean)=>{
    const overlay=createOverlay(ratio),next=random(11),world=Uint8Array.from({length:97*61},()=>40+next()*170);
    for(let i=0;i<300;i++){
      const grey=new Uint8Array(LOOK.width*LOOK.height);
      for(let y=0;y<LOOK.height;y++)for(let x=0;x<LOOK.width;x++)grey[y*LOOK.width+x]=letters(x,y)?240:world[(((y+(i>>1))>>1)%61)*97+(((x+i*3)>>1)%97)];
      overlay.add(grey);
    }
    return overlay.share();
  };
  const words=(x:number,y:number)=>y>12&&y<36&&y%6<4&&(x*7+y*3)%11<5;
  assert.ok(covered(16/9,()=>false)<.02,'only the game');
  assert.ok(covered(16/9,words)>.3,'a wall of words');
  assert.ok(covered(16/9,(x,y)=>y>19&&y<23&&x>70&&x<90&&x%4<2)<.18,'one short line leaves room');
  assert.ok(covered(16/9,(x,y)=>x<40&&words(x,y))<.02,'words outside of the visible middle do not matter');
  assert.ok(covered(9/16,(x,y)=>x<80&&words(x,y))>.12,'a vertical recording is seen in its whole width');
});

/** Ten looks a second at a moving world with buttons that never change. `over` draws on top of it. */
function film(count:number,over:(x:number,y:number,i:number)=>number|null){
  const screen=createScreen(16/9),next=random(11),world=Uint8Array.from({length:97*61},()=>70+next()*90);
  for(let i=0;i<count;i++){
    const grey=new Uint8Array(LOOK.width*LOOK.height);
    for(let y=0;y<LOOK.height;y++)for(let x=0;x<LOOK.width;x++)grey[y*LOOK.width+x]=over(x,y,i)??(y<56&&x%4===1&&y%4===2?250:world[(((y+(i>>1))>>2)%61)*97+(((x+i*3)>>2)%97)]);
    screen.add(i/10,grey);
  }
  return screen;
}
/** Letters of one line of subtitles: another text every two seconds. */
const text=(x:number,y:number,line:number)=>Math.imul(Math.imul((x>>1)*73856093^(y>>1)*19349663^line*83492791,0x5bd1e995)>>>13^line,0x5bd1e995)&0x4000?245:20;
test('a menu or a picture over the game is taken out of the shots, and a flash is not',()=>{
  const menu=film(150,(x,y,i)=>i>=60&&i<90?90+(x+y)%3:null).hidden();
  assert.equal(menu.length,1);assert.ok(Math.abs(menu[0].start-6)<.2&&Math.abs(menu[0].end-9)<.2,JSON.stringify(menu));
  assert.deepEqual(film(150,(_x,_y,i)=>i===70?255:null).hidden(),[]);
  const left=without([{start:0,end:5},{start:5.2,end:12},{start:12.1,end:15}],menu);
  assert.deepEqual(left.map(s=>[Math.round(s.start*10)/10,Math.round(s.end*10)/10]),[[0,5],[5.2,5.9],[9,12],[12.1,15]]);
  assert.deepEqual(without([{start:1,end:3}],[{start:.9,end:2.9}]),[],'a scrap is not a shot');
});
test('somebody\'s subtitles are found with their rows and times, the game\'s own line is not taken for them',()=>{
  const said=film(200,(x,y,i)=>y>=72&&y<78&&i>=40&&i<140?text(x,y,Math.floor(i/20)):null),words=said.words();
  assert.ok(words.times.length>=1&&Math.abs(words.times[0].start-4)<.5&&Math.abs(words.times[words.times.length-1].end-14)<.5,JSON.stringify(words));
  assert.ok(words.top>.74&&words.top<=.8&&words.bottom>=.866&&words.bottom<.92,JSON.stringify(words));
  assert.ok(covered(words,[{start:0,end:20}])>.4&&covered(words,[{start:0,end:20}])<.6);assert.ok(covered(words,[{start:5,end:7},{start:9,end:10}])>.9);assert.equal(covered(words,[{start:15,end:18}]),0);
  assert.deepEqual(said.words([{top:.7,bottom:.93}]).times,[],'the row of the game itself');
  assert.deepEqual(film(200,()=>null).words(),{times:[],top:0,bottom:0});
});
test('brightness is kept for every half second',()=>{
  const looker=createLooker();
  for(let i=0;i<60;i++)looker.add(i/30,new Uint8Array(LOOK.width*LOOK.height).fill(i<30?40:120));
  assert.deepEqual(brightness(looker.looks,2.4),[40,40,120,120,120]);assert.equal(LIGHT_STEP,.5);
});

function sound(seconds:number,level:(t:number)=>number){
  const rate=48000,next=random(3),meter=createLoudness(rate),samples=new Float32Array(rate*seconds);
  for(let i=0;i<samples.length;i++)samples[i]=(next()*2-1)*level(i/rate);
  for(let i=0;i<samples.length;i+=1000)meter.add(samples.subarray(i,i+1000));
  return meter.finish();
}
test('shots are short hard sounds over their surroundings; a loud steady noise is not a shot',()=>{
  const times=[2,2.12,2.24,5,7.5],shots=gunshots(sound(10,t=>.004+times.reduce((sum,at)=>sum+(t>=at?.8*Math.exp(-(t-at)*45):0),0)));
  assert.equal(shots.length,times.length);shots.forEach((t,i)=>assert.ok(Math.abs(t-times[i])<.03,`${t} ${times[i]}`));
  assert.deepEqual(gunshots(sound(6,()=>.7)),[]);
  assert.deepEqual(gunshots(null),[]);
});
test('loudness is measured without drift and silence counts as silence',()=>{
  const noise=sound(4,t=>t<2?.5:.05);
  assert.equal(noise.all.length,400);
  assert.ok(Math.abs(loudnessBetween(noise,0,1.9)-loudnessBetween(noise,2.1,4)-20)<.6);
  assert.equal(loudnessBetween(null,0,1),-100);
  const meter=createLoudness(44100);meter.skip(1);meter.add(new Float32Array(44100));assert.equal(meter.finish().all.length,200);
});
test('a fight begins with the first shot after a pause, and nothing before a cut belongs to it',()=>{
  assert.equal(openingShot([],10),null);assert.equal(openingShot([5,6],10),null);
  // One burst after three quiet seconds.
  const burst=openingShot([6,9.2,9.3,9.4,9.8],10)!;assert.equal(burst.from,9.2);assert.ok(Math.abs(burst.calm-3.2)<1e-9);
  // A long pause a little earlier is better than a short one right before the kill.
  assert.equal(openingShot([5,7.6,7.9,8.2,8.8,9.6,9.9],10)!.from,7.6);
  // The shooting never stops: the last second and a half of it.
  const steady=openingShot(Array.from({length:60},(_,i)=>4+i*.1),9.9)!;assert.equal(steady.calm,0);assert.ok(steady.from>8.2&&steady.from<8.6);
  // The recording was cut at 8.5: shots before it are another fight, and the time to look begins there.
  const cut=openingShot([7,8,9.4,9.6],10,8.5)!;assert.equal(cut.from,9.4);assert.ok(Math.abs(cut.calm-.9)<1e-9);
});

/* The closer look of the long video: the same line read at nearly every frame. */
const frames=(seconds:number,entries:[number,number,Sample['plates']][]):Sample[]=>Array.from({length:Math.round(seconds*CLOSE_READS)},(_,i)=>{const time=i/CLOSE_READS;return {time,plates:entries.find(([from,to])=>time>=from-1e-9&&time<to-1e-9)?.[2]??EMPTY_READING};});
const first=(at:number,end:number,extra:Partial<Scan['events'][number]>={}):Scan['events'][number]=>({id:`a-${at}`,sourceId:'a',kind:'elimination',start:at-1,action:at-.3,result:at,end,confidence:.9,evidence:['reward','notice'],own:true,area:null,...extra});
const looked=(events:Scan['events'],extra:Partial<Scan>={}):Scan=>({duration:20,width:W,height:H,fps:60,sound:null,clutter:0,words:{times:[],top:0,bottom:0} as Scan['words'],shots:[{start:0,end:20}],cuts:[],jumps:[],light:Array(40).fill(90),events,...extra});
const again=(scan:Scan,entries:[number,number,Sample['plates']][])=>refine(scan,frames(20,entries),{width:W,height:H}),dated=(scan:Scan)=>scan.events.map(e=>[e.kind,Math.round(e.result*10)/10,e.own]);

test('a closer look dates a kill by its line and not by the fire before it',()=>{
  const near=again(looked([first(5.2,9.2)]),[[5.2,5.28,kill(2,{lower:-60})],[5.9,9.2,kill(2)]]);
  assert.deepEqual(dated(near),[['elimination',5.9,true]]);
  // Nothing to read there: the first date stays, and so does everything about the others.
  const others=[first(5.2,9.2),first(12,14,{own:false}),first(15,16,{kind:'unclear'})]; assert.deepEqual(again(looked(others),[]).events,others);
  assert.deepEqual(closeWindows(looked(others)).map(w=>[w.start,w.end].map(v=>Math.round(v*10)/10)),[[3.9,10.7]],'only the player\'s own results are read again');
});
test('kills whose lines replace each other at once are all found, a trembling line stays one',()=>{
  const quick:[number,number,Sample['plates']][]=[[5,5.9,kill(2)],[6,6.9,kill(3)],[7,10.2,kill(4)]];
  assert.deepEqual(dated(again(looked([first(5,10.2)]),quick)),[['elimination',5,true],['elimination',6,true],['elimination',7,true]]);
  // Leaves behind the letters change them for a moment, without a hole between the lines.
  assert.equal(again(looked([first(5,9)]),[[5,6.5,kill(2)],[6.5,6.9,kill(2,{cover:[110,150]})],[6.9,9,kill(2)]]).events.length,1);
  // The first look gave one line two dates.
  assert.deepEqual(dated(again(looked([first(5,5.4),first(5.5,8.6)]),[[5.3,8.6,kill(2)]])),[['elimination',5.3,true]]);
});
test('two names of one length are two kills when the line went away between them',()=>{
  // As alike as two real lines of one match, read in the browser: the usual comparison takes them for one.
  const one=kill(2),other=kill(5),twin=Array.from({length:one.text!.length},(_,from)=>({...other,name:one.name,text:one.text!.map((v,i)=>i<from?v:other.text![i])})).find(p=>sameText(p.text,one.text)>.86)!,gone=readPlates(draw({reward:true}));
  assert.ok(sameText(twin.text,one.text)<.91);
  const near=(line:Sample['plates'],from=6.27)=>dated(again(looked([first(5,9.6)]),[[5,6,kill(2)],[6,from,gone],[from,9.6,line]]));
  assert.deepEqual(near(twin),[['elimination',5,true],['elimination',6.3,true]]);
  assert.deepEqual(near(kill(2)),[['elimination',5,true]],'the same line comes back'); assert.deepEqual(near(twin,6.1),[['elimination',5,true]],'a flash is shorter');
});
test('two quick kills of one length are parted in a recording with few frames as well',()=>{
  const one=kill(2),other=kill(5),twin=Array.from({length:one.text!.length},(_,from)=>({...other,name:one.name,text:one.text!.map((v,i)=>i<from?v:other.text![i])})).find(p=>sameText(p.text,one.text)>.86)!,gone=readPlates(draw({reward:true}));
  for(const fps of [15,20,23.976,25,30]){
    const lines=(hole:number)=>Array.from({length:Math.round(20*fps)},(_,i)=>{const time=i/fps;return {time,plates:time<5?EMPTY_READING:time<6?one:time<6+hole?gone:time<9.6?twin:EMPTY_READING};});
    assert.equal(refine(looked([first(5,9.6)]),lines(.27),{width:W,height:H}).events.length,2,`${fps} frames`);
    assert.equal(refine(looked([first(5,9.6)]),lines(.1),{width:W,height:H}).events.length,1,`a flash at ${fps} frames`);
  }
});
test('a line whose end is covered at first is the same kill when it stands there whole',()=>{
  // The weapon behind the line hides the sign and the victim, a few readings show all but the sign, and one odd reading comes before the clear ones.
  const line=kill(2),gone=readPlates(draw({reward:true})),half=kill(2,{cover:[-30,170]}),pale={...line,sign:null,victim:null},odd=kill(9,{bare:true,sign:'none'});
  assert.ok(sameText(half.text,line.text)<.8&&!half.sign);
  const near=(late:Sample['plates'])=>dated(again(looked([first(5,8.6)]),[[5,5.1,gone],[5.1,5.2,half],[5.2,5.27,pale],[5.27,5.4,half],[5.4,5.44,odd],[5.44,8.6,late]]));
  assert.deepEqual(near(line),[['elimination',5,true]]);
  assert.deepEqual(near(kill(3)),[['elimination',5,true],['elimination',5.4,true]],'another victim is another kill');
});
test('a jump of the picture under a reward that stays is no cut',()=>{
  const scan=looked([first(5,6)],{cuts:[7],shots:[{start:0,end:6.97},{start:7,end:20}]}),near=again(scan,[[5,5.9,kill(2)],[6,6.9,kill(3)],[6.9,10.2,kill(4)]]);
  assert.deepEqual([near.cuts,near.shots],[[],[{start:0,end:20}]]); assert.equal(near.events.length,3);
  const real=again(scan,[[5,6.9,kill(2)]]); assert.deepEqual([real.cuts,real.shots.length],[[7],2]);
});

/** The world in the small grey look, and a dark see-through sheet with light tiles on it. */
function world(time:number,sheet?:{x:number;y:number;width:number;height:number;/** Its first row is as light as the world. */top?:boolean}):Uint8Array{
  const g=new Uint8Array(LOOK.width*LOOK.height),grain=random(Math.round(time*10)+1);
  for(let y=0;y<LOOK.height;y++)for(let x=0;x<LOOK.width;x++){
    const v=125+45*Math.sin((x+time*31)/40)+25*Math.cos((y+time*17)/25)+grain()*6,inside=sheet&&x>=sheet.x&&x<sheet.x+sheet.width&&y>=sheet.y&&y<sheet.y+sheet.height;
    g[y*LOOK.width+x]=!inside?v:sheet!.top&&y<sheet!.y+6?v+12:v*.45+((x-sheet!.x)%9>2&&(y-sheet!.y)%9>2&&x<sheet!.x+30?25:0);
  }
  return g;
}
const opened=(sheet:(time:number)=>Parameters<typeof world>[1])=>{const panels=createPanels(2.23);for(let i=0;i<200;i++)panels.add(i/10,world(i/10,sheet(i/10)));return panels.open();};
test('the window with things to take is found where it opens again and again, a wall that passes is not',()=>{
  const box:NonNullable<Parameters<typeof world>[1]>={x:62,y:36,width:64,height:28},found=opened(t=>t>=5&&t<7||t>=12&&t<13.5?box:undefined);
  assert.equal(found.length,2);
  // From the ring that opens it until it is closed.
  for(const [i,[from,to]] of [[4,7],[11,13.5]].entries()){assert.ok(Math.abs(found[i].start-from)<.35,`${found[i].start}`);assert.ok(found[i].end>=to-.1&&found[i].end<to+.6,`${found[i].end}`);}
  // While the list is moved light tiles lie over its upper border.
  const moved=opened(t=>t>=5&&t<7?box:t>=7&&t<10?{...box,top:true}:undefined); assert.equal(moved.length,1); assert.ok(moved[0].end>=9.9&&moved[0].end<10.6,`${moved[0].end}`);
  assert.deepEqual(opened(()=>undefined),[]);
  assert.deepEqual(opened(t=>({...box,x:30+Math.round(t*12)})),[],'a wall moves when somebody turns');
  assert.deepEqual(opened(t=>t>5&&t<5.4?box:undefined),[],'a moment says nothing');
});
