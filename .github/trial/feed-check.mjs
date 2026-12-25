// node feed-check.mjs <base url> <out.json> [steps] [dwell ms] [phone]: scrolls the feed like a person and measures every clip. Prints numbers only, never a picture.
import {writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {chromium} from 'playwright-core';
const [base,out,steps='60',dwell='2500',mode='desk']=process.argv.slice(2),phone=mode==='phone',N=Number(steps),D=Number(dwell),shots=process.env.SHOTS;
let launch={channel:'chrome',headless:true,args:['--mute-audio']};
if(process.env.GPU)launch=(await import(process.env.GPU)).gpu;
const profile=join(process.env.PROFILE??tmpdir(),'feed-check-'+mode+process.pid);
const context=await chromium.launchPersistentContext(profile,{...launch,locale:'ru-RU',viewport:phone?{width:390,height:844}:{width:1440,height:900},...(phone?{isMobile:true,hasTouch:true,deviceScaleFactor:3}:{})});
const page=context.pages()[0]??await context.newPage(),res={base,mode,errors:[],bad:[]};page.setDefaultTimeout(20000);
page.on('pageerror',e=>res.errors.push(String(e).slice(0,200)));
const z0=Date.now();page.on('requestfailed',r=>{const u=r.url(),e=r.failure()?.errorText;if(e!=='net::ERR_ABORTED')(res.failed??=[]).push([Math.round((Date.now()-z0)/1000),e,u.split('/').pop().slice(0,24)]);});page.on('crash',()=>{console.log('PAGE CRASHED',Math.round((Date.now()-z0)/1000),'s');});let bytes=0;page.on('response',r=>{if(/\.mp4/.test(r.url())&&r.status()>=400)res.bad.push([r.status(),r.url().split('/').pop().slice(0,30)]);});page.on('requestfinished',r=>{if(/\.mp4/.test(r.url()))void r.sizes().then(s=>{bytes+=s.responseBodySize;}).catch(()=>{});});
const say=(...a)=>console.log(...a),pct=(v,p)=>{const s=[...v].sort((a,b)=>a-b);return s.length?Math.round(s[Math.min(s.length-1,Math.floor(p*s.length))]):null;};
await page.addInitScript(()=>{
  const now=()=>document.querySelector('.feed-slide:not([inert]) video'),name=v=>v?.src?.split('/').pop()??'';
  window.fd={
    state(){const v=now(),r=v?.getBoundingClientRect(),place=document.querySelector('.feed-slide:not([inert])')?.getAttribute('aria-label')??'';
      return {place,src:name(v),ready:v?.readyState,at:v?.currentTime,paused:v?.paused,muted:v?.muted,w:v?.videoWidth,h:v?.videoHeight,shown:r&&Math.round(r.width*devicePixelRatio)+'x'+Math.round(r.height*devicePixelRatio),mid:r&&Math.round(r.left+r.width/2-innerWidth/2),top:r&&Math.round(r.top),
        audio:v?.webkitAudioDecodedByteCount,again:/Повтор/.test(document.querySelector('.inspector')?.textContent??''),error:v?.error?.code};},
    // From the moment of the gesture: when the next clip has a picture, and when it moves.
    arm(){const old=document.querySelector('.feed-slide:not([inert])')?.getAttribute('aria-label')??'',t0=performance.now(),m={picture:null,moving:null,ready:null,stalls:0,poster:false};this.m=m;const id=this.id=(this.id??0)+1;
      const look=()=>{if(this.id!==id)return;const slide=document.querySelector('.feed-slide:not([inert])'),v=slide?.querySelector('video');
        if(!v||slide.getAttribute('aria-label')===old){requestAnimationFrame(look);return;}
        m.ready=v.readyState;m.poster=!!v.poster;m.index=performance.now()-t0;v.addEventListener('waiting',()=>{if(this.id===id&&m.moving!==null)m.stalls++;});
        const seen=()=>{if(this.id!==id)return;if(v.readyState>=2&&!v.seeking){m.picture=performance.now()-t0;return;}requestAnimationFrame(seen);};seen();
        let from=null;const frame=(_,meta)=>{if(this.id!==id)return;if(from===null)from=meta.mediaTime;else if(meta.mediaTime!==from&&!v.paused){m.moving=performance.now()-t0;return;}v.requestVideoFrameCallback(frame);};v.requestVideoFrameCallback(frame);
      };look();},
  };
});
// One server that takes the request and never answers, for chosen clips; `dead` is all of them.
const hung=new Set(),both=new Set();let dead=false,rows=[];
if(mode==='hang'){
  rows=(await (await fetch('https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-index/library.json')).json()).items.map(i=>i.p);
  const file=u=>new URL(u).pathname.split('/').pop(),host=new Map(rows.map(p=>[file(p),new URL(p).hostname]));
  await context.route(/kwimgs\.com/,r=>{const u=r.request().url(),f=file(u);if(dead||both.has(f)||hung.has(f)&&new URL(u).hostname===host.get(f))return;return r.continue();});
  for(const [i,p] of rows.entries())if(i%3===0)hung.add(file(p));both.add(file(rows[1]));both.add(file(rows[7]));
}
const t0=Date.now();await page.goto(base+'#kuaishou',{waitUntil:'commit'});
await page.waitForFunction(()=>{const v=document.querySelector('.feed-slide:not([inert]) video');return v&&v.readyState>=2&&!v.seeking;},null,{timeout:60000,polling:50});res.firstPicture=Date.now()-t0;
await page.waitForFunction(()=>{const v=document.querySelector('.feed-slide:not([inert]) video');return v&&!v.paused&&v.readyState>=3&&v.currentTime>0;},null,{timeout:60000,polling:50}).catch(()=>res.errors.push('first clip did not move'));res.firstMoves=Date.now()-t0;
await page.waitForTimeout(D);res.first=await page.evaluate(()=>fd.state());res.found=await page.evaluate(()=>document.querySelector('.feed-search')?.textContent);
res.start=await page.evaluate(()=>{const n=performance.getEntriesByType('navigation')[0],r=performance.getEntriesByType('resource').filter(e=>/library\.json|fights\.json|\.mp4|index-.*\.(js|css)|woff2/.test(e.name)).slice(0,14);return {html:Math.round(n.responseEnd),dom:Math.round(n.domContentLoadedEventEnd),res:r.map(e=>[e.name.split('/').pop().slice(0,24),Math.round(e.startTime),Math.round(e.responseEnd),e.transferSize])};});say('start',JSON.stringify(res.start));
if(shots)await page.screenshot({path:`${shots}/${mode}-1.png`});say(mode,'first picture',res.firstPicture,'ms, moves',res.firstMoves,'ms');
if(mode==='hang'){
  // Every third clip hangs on its own server, two on both. How long does a person look at nothing?
  const seen=[];for(let i=1;i<22;i++){const at=Date.now(),was=await page.evaluate(()=>fd.state().src);await page.keyboard.press('ArrowDown');
    await page.waitForFunction(old=>{const v=document.querySelector('.feed-slide:not([inert]) video');return v&&v.src.split('/').pop()!==old&&v.readyState>=3&&!v.seeking&&!v.paused&&v.currentTime>0;},was,{timeout:40000,polling:40}).catch(()=>{});
    const f=(await page.evaluate(()=>fd.state()));seen.push([f.src.slice(16,30),hung.has(f.src)?'hung':both.has(f.src)?'both':'',Date.now()-at,f.ready]);await page.waitForTimeout(1500);}
  for(const row of seen)say(JSON.stringify(row));
  dead=true;await page.reload({waitUntil:'commit'});const from=Date.now();const note=await page.waitForSelector('.feed-note',{timeout:120000}).then(()=>true,()=>false);say('nothing answers: note after',note?Date.now()-from:'never','ms |',await page.locator('.feed-note').textContent().catch(()=>''));
  dead=false;const back=Date.now();const ok=await page.waitForFunction(()=>{const v=document.querySelector('.feed-slide:not([inert]) video');return v&&!v.paused&&v.readyState>=3&&v.currentTime>0;},null,{timeout:60000,polling:100}).then(()=>true,()=>false);say('servers are back: plays by itself after',ok?Date.now()-back:'never','ms');
  await context.close();process.exit(0);
}
// The sound button counts as the click that a browser wants before it plays sound.
await page.getByRole('button',{name:'Звук'}).click();await page.waitForTimeout(400);res.sound=await page.evaluate(()=>({...fd.state(),pressed:document.querySelector('[aria-label=Звук]')?.getAttribute('aria-pressed')}));
const cdp=phone?await context.newCDPSession(page):null;
async function swipe(way=1){const touch=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:195,y}]});const from=way>0?420:180;await touch('touchStart',from);for(let i=1;i<=8;i++){await touch('touchMove',from-way*i*30);await page.waitForTimeout(12);}await touch('touchEnd');}
const next=way=>phone?swipe(way):page.keyboard.press(way>0?'ArrowDown':'ArrowUp');
async function measure(way,wait=D){
  await page.evaluate(()=>fd.arm());await next(way);const limit=Date.now()+Math.max(wait,15000),from=Date.now();
  while(Date.now()<limit&&!await page.evaluate(()=>fd.m.moving!==null))await page.waitForTimeout(60);
  await page.waitForTimeout(Math.max(0,wait-(Date.now()-from)));return page.evaluate(()=>({...fd.m,...fd.state(),readyThen:fd.m.ready}));
}
res.clips=[{...res.first}];
for(let i=1;i<N;i++){const c=await measure(1);res.clips.push(c);if(c.moving===null||c.moving>1500)say(i+1,c.src.slice(0,24),'slow or dead',JSON.stringify({picture:c.picture,moving:c.moving,ready:c.readyThen,error:c.error,place:c.place}));if(shots&&i===5)await page.screenshot({path:`${shots}/${mode}-6.png`});}
const c=res.clips,order=c.map(x=>x.src),gaps=[],last=new Map();order.forEach((s,i)=>{if(last.has(s))gaps.push(i-last.get(s));last.set(s,i);});
const pic=c.slice(1).map(x=>x.picture??15000),mov=c.slice(1).map(x=>x.moving??15000);
res.sum={clips:c.length,different:new Set(order).size,firstRepeatAt:order.findIndex((s,i)=>order.indexOf(s)<i)+1||null,smallestGap:gaps.length?Math.min(...gaps):null,saysRepeat:c.findIndex(x=>x.again)+1||null,dead:c.filter((x,i)=>i&&x.moving===null).length,
  picture:[pct(pic,.5),pct(pic,.9),Math.round(Math.max(...pic))],moving:[pct(mov,.5),pct(mov,.9),Math.round(Math.max(...mov))],over1s:mov.filter(x=>x>1000).length,stalls:c.reduce((n,x)=>n+(x.stalls??0),0),silent:c.filter(x=>!x.audio).length,muted:c.slice(1).filter(x=>x.muted).length,
  lines:Object.fromEntries([...c.reduce((m,x)=>m.set(Math.min(x.w,x.h),(m.get(Math.min(x.w,x.h))??0)+1),new Map())]),shown:c[Math.min(3,c.length-1)].shown,middle:[...new Set(c.map(x=>x.mid))],MB:Math.round(bytes/1e6)};
say(JSON.stringify(res.sum));
// Repeats: does the clip open somewhere else than before?
{const opened=new Map();let other=0,all=0;for(const x of c){if(opened.has(x.src)){all++;if(Math.abs(opened.get(x.src).at(-1)-x.at)>5)other++;}opened.set(x.src,[...(opened.get(x.src)??[]),x.at]);}say('repeats '+all+', opened elsewhere '+other);}
// Back: the same clips in the same order.
res.back=[];for(let i=1;i<=6;i++){const b=await measure(-1,900);res.back.push({same:b.src===order[N-1-i],picture:b.picture&&Math.round(b.picture),moving:b.moving&&Math.round(b.moving)});}say('back',JSON.stringify(res.back));
// Impatient: ten in a row without looking.
const at=(await page.evaluate(()=>fd.state())).place;for(let i=0;i<10;i++){await next(1);await page.waitForTimeout(phone?450:220);}await page.evaluate(()=>{fd.t=performance.now();});
const quick=Date.now();await page.waitForFunction(()=>{const v=document.querySelector('.feed-slide:not([inert]) video');return v&&!v.paused&&v.readyState>=3&&!v.seeking;},null,{timeout:20000,polling:40}).catch(()=>{});res.quick={from:at,to:(await page.evaluate(()=>fd.state())).place,plays:Date.now()-quick};say('ten quick',JSON.stringify(res.quick));
// Votes: the next clip has to come at once.
const votes=[];for(const name of ['Не то','На потом']){const before=await page.evaluate(()=>fd.state());const t=Date.now();await page.locator('.feed-do button',{hasText:name}).click();await page.waitForFunction(old=>{const v=document.querySelector('.feed-slide:not([inert]) video');return v&&v.src.split('/').pop()!==old&&v.readyState>=2&&!v.seeking&&!v.paused;},before.src,{timeout:20000,polling:30}).catch(()=>{});const after=await page.evaluate(()=>fd.state());votes.push({name,other:after.src!==before.src,ms:Date.now()-t,gone:before.src,toast:await page.locator('.feed-toast').textContent().catch(()=>null)});await page.waitForTimeout(1200);}
res.votes=votes;say('votes',JSON.stringify(votes.map(({gone,...v})=>v)));
await page.locator('.feed-toast button').click().catch(()=>{});await page.waitForTimeout(700);res.undone=(await page.evaluate(()=>fd.state())).src===votes[1].gone;say('undo brings it back',res.undone);
// The end of the stock, a reload.
res.endText=await page.evaluate(()=>document.querySelector('.feed-search')?.textContent);
const t1=Date.now();await page.reload({waitUntil:'commit'});await page.waitForFunction(()=>{const v=document.querySelector('.feed-slide:not([inert]) video');return v&&v.readyState>=2&&!v.seeking;},null,{timeout:60000,polling:50});const again=Date.now()-t1;await page.waitForTimeout(1500);
const s=await page.evaluate(()=>({...fd.state(),pressed:document.querySelector('[aria-label=Звук]')?.getAttribute('aria-pressed'),votes:JSON.parse(localStorage.getItem('hitori-cut:discovery:v1')??'{}'),seen:JSON.parse(localStorage.getItem('hitori-cut:feed-seen:v1')??'[]').length,strip:document.querySelector('.strip-name')?.textContent}));
res.reload={ms:again,src:s.src,wasJustWatched:order.slice(-8).includes(s.src),again:s.again,soundWanted:s.pressed,paused:s.paused,muted:s.muted,rejected:s.votes.rejected?.length,later:s.votes.later?.length,seen:s.seen,strip:s.strip};
const reloaded=[];for(let i=0;i<5;i++)reloaded.push((await measure(1,700)).src);res.reload.next5recent=reloaded.filter(x=>order.slice(-15).includes(x)).length;res.reload.refusedBack=[s.src,...reloaded].includes(votes[0].gone);say('reload',JSON.stringify(res.reload));
if(shots)await page.screenshot({path:`${shots}/${mode}-end.png`});
if(!phone){await page.getByRole('button',{name:/Топ-10/}).click();await page.waitForTimeout(2500);res.top=await page.evaluate(()=>({...fd.state(),name:document.querySelector('.strip-name')?.textContent,cards:document.querySelectorAll('.feed-strip li').length}));say('top',JSON.stringify(res.top));if(shots)await page.screenshot({path:`${shots}/${mode}-top.png`});}
say('page errors',JSON.stringify(res.errors),'bad answers',JSON.stringify(res.bad));say('end text',res.endText);
say('failed requests',JSON.stringify(res.failed??[]).slice(0,1500));writeFileSync(out,JSON.stringify(res,null,1));await context.close();rmSync(profile,{recursive:true,force:true});
