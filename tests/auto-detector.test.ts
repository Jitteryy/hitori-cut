import test from 'node:test';
import assert from 'node:assert/strict';
import {fightEvents,SAME_NAME,type Sample} from '../src/auto/events';
import {createLoudness,gunshots,loudnessBetween} from '../src/auto/gunfire';
import {EMPTY_READING,NOTICE_AREA,readPlates,sameText,type Crop} from '../src/auto/plates';
import {createLooker,createOverlay,findShots,LOOK} from '../src/auto/shots';

// Everything here is drawn by code. Real recordings never enter the repository.
const random=(seed:number)=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
const W=1280,H=720,left=Math.round(W*NOTICE_AREA.left),top=Math.round(H*NOTICE_AREA.top),width=Math.round(W*(NOTICE_AREA.right-NOTICE_AREA.left)),height=Math.round(H*(NOTICE_AREA.bottom-NOTICE_AREA.top));
type Colour=[number,number,number];
type Drawing={reward?:boolean;killer?:number;victim?:number;badge?:Colour;counter?:boolean;flash?:boolean;red?:boolean;/** Something dark runs in front, from here to there around the middle. */cover?:[number,number]};
const YELLOW:Colour=[232,204,52],BLUE:Colour=[50,110,235];
/** The two rows the game draws in the lower middle of the screen. */
function draw({reward,killer,victim=1,badge=YELLOW,counter,flash,red,cover}:Drawing):Crop{
  const data=new Uint8ClampedArray(width*height*4),noise=random(7),middle=W/2-left,row=170;
  for(let i=0;i<data.length;i+=4){const v=52+noise()*22;data[i]=v;data[i+1]=v+4;data[i+2]=v-6;data[i+3]=255;}
  const box=(x:number,y:number,w:number,h:number,[r,g,b]:Colour)=>{for(let j=Math.round(y);j<y+h;j++)for(let i=Math.round(x);i<x+w;i++){const p=(j*width+i)*4;data[p]=r;data[p+1]=g;data[p+2]=b;}};
  const letters=(x:number,to:number,y:number,h:number,colour:Colour,seed:number)=>{const next=random(seed*977+13);while(x<to){const w=2+Math.floor(next()*3);const low=next()<.3,half=low||next()<.5;if(next()<.8)box(x,y+(low?h/2:0),w,half?h/2:h,colour);x+=w+2+Math.floor(next()*3);}};
  if(reward){box(middle-97,row,36,20,[240,160,44]);box(middle-86,row+4,3,12,[60,40,20]);box(middle-74,row+4,3,12,[60,40,20]);letters(middle-54,middle+70,row+3,14,[244,244,240],5);}
  if(killer!==undefined){const colour:Colour=red?[220,60,70]:[92,196,224];box(middle-158,row+28,14,14,badge);letters(middle-134,middle-50,row+28,14,colour,killer);box(middle-40,row+32,34,6,colour);letters(middle+6,middle+116+victim%3*8,row+28,14,colour,100+victim);}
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
  const fading=readPlates(draw({reward:true})),over=kill(2,{counter:false});
  const samples=timeline(20,[[3,4,knock(2)],[4,4.3,over],[4.3,4.4,fading],[4.4,6,kill(3)],[9,11,kill(4)]]);
  assert.deepEqual(brief(observe(samples)),[['knock',3,true],['elimination',4,true],['elimination',9,true]]);
  // The old line is gone for longer: another line stood there unread. It is kept as a doubtful kill, not as a sure one.
  const unread=observe(timeline(20,[[3,4,knock(2)],[4,4.1,over],[4.1,4.6,fading],[4.6,6,kill(3)],[9,11,kill(4)]]));
  assert.deepEqual(brief(unread),[['knock',3,true],['elimination',4,true],['elimination',4.6,true],['elimination',9,true]]);
  assert.deepEqual(unread.map(e=>e.kind==='elimination'&&e.confidence<.8),[false,true,false,false]);
});
test('somebody running in front of a line does not make another result of it',()=>{
  const hidden=(from:number,to:number)=>kill(2,{cover:[from,to]});
  const samples=timeline(20,[[3,3.4,kill(2)],[3.4,3.6,hidden(-140,-60)],[3.6,3.8,hidden(-100,-20)],[3.8,4.1,hidden(-60,30)],[4.1,4.4,hidden(20,80)],[4.4,5,hidden(70,140)],[9,11,kill(4)]]);
  assert.deepEqual(brief(observe(samples)),[['elimination',3,true],['elimination',9,true]]);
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
function look(plan:(i:number)=>{view:number;map:number;blur?:boolean;light?:number;flash?:boolean},count:number){
  const cache=new Map<number,Uint8Array>(),looker=createLooker();
  const blocks=(seed:number)=>{let b=cache.get(seed);if(!b){const next=random(seed*31+5);b=Uint8Array.from({length:64*64},()=>30+next()*190);cache.set(seed,b);}return b;};
  for(let i=0;i<count;i++){
    const {view,map,blur,light=1,flash}=plan(i),world=blocks(view),corner=blocks(1000),grey=new Uint8Array(LOOK.width*LOOK.height);
    for(let y=0;y<LOOK.height;y++)for(let x=0;x<LOOK.width;x++){
      const onMap=x>=102&&x<158&&y<27,at=y*LOOK.width+x;
      const v=onMap?Math.abs((map===1?0:255)-(corner[(y>>2)*64+((x-101)>>2)]<125?60:195)):blur?120:world[((y>>2)%64)*64+(((x+(i>>1))>>2)%64)];
      grey[at]=Math.min(255,(flash?70+v*.8:v)*light);
    }
    looker.add(i/30,grey);
  }
  return findShots(looker.looks,count/30);
}
test('a cut changes the map too, a scope or a flash does not',()=>{
  const cut=look(i=>({view:i<60?1:2,map:i<60?1:2}),150);
  assert.equal(cut.cuts.length,1);assert.equal(cut.cuts[0].kind,'hard');assert.ok(Math.abs(cut.cuts[0].time-2)<.05);
  assert.equal(cut.shots.length,2);assert.ok(cut.shots[0].end<=2&&cut.shots[1].start>=1.98);
  assert.equal(look(i=>({view:i<60?1:2,map:1}),150).cuts.length,0,'scope');
  assert.equal(look(i=>({view:1,map:1,flash:i===70}),150).cuts.length,0,'flash');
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
