import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {existsSync,writeFileSync,mkdirSync} from 'node:fs';import path from 'node:path';import {gzipSync} from 'node:zlib';import {execFileSync} from 'node:child_process';
import {chromium,devices} from 'playwright-core';
mkdirSync('out',{recursive:true});
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.ogg':'audio/ogg','.webp':'image/webp','.png':'image/png'};
// Like GitHub Pages: gzip for text, ten minutes of cache.
const serve=(root,port)=>new Promise(done=>{const s=createServer(async(q,a)=>{let p=decodeURIComponent(new URL(q.url,'http://x').pathname);if(!p.startsWith('/hitori-cut/')){a.writeHead(404).end();return;}p=p.slice(12)||'index.html';
  try{let b=await readFile(path.join(root,'dist',p));const type=types[path.extname(p)]??'application/octet-stream',h={'content-type':type,'cache-control':'max-age=600','access-control-allow-origin':'*'};if(/text|json|svg|javascript|wasm/.test(type)){b=gzipSync(b);h['content-encoding']='gzip';}h['content-length']=b.length;a.writeHead(200,h).end(b);}catch{a.writeHead(404,{'content-type':'text/html'}).end('404');}});s.listen(port,()=>done(s));});
const targets=[];
for(const [i,name] of ['before','after'].entries())if(existsSync(name)){await serve(name,4101+i);targets.push([name,`http://127.0.0.1:${4101+i}/hitori-cut/`]);}
if(process.argv[2])targets.push(['live',process.argv[2]]);
const profiles={mobile:{ctx:{...devices['Pixel 7'],locale:'ru-RU'},net:{latency:150,down:1.6e6/8,up:.75e6/8}},laptop:{ctx:{viewport:{width:1366,height:768},locale:'ru-RU'},net:{latency:40,down:10e6/8,up:5e6/8}}};
const observer=()=>{const w=window;w.__p={long:[],shifts:[],events:[],lcp:null,fcp:null};
  const see=(type,fn,more={})=>{try{new PerformanceObserver(l=>l.getEntries().forEach(fn)).observe({type,buffered:true,...more});}catch{}};
  see('longtask',e=>w.__p.long.push([Math.round(e.startTime),Math.round(e.duration)]));
  see('layout-shift',e=>{if(!e.hadRecentInput)w.__p.shifts.push([Math.round(e.startTime),+e.value.toFixed(4),(e.sources||[]).slice(0,3).map(s=>s.node&&(s.node.className||s.node.nodeName)).join('|')]);});
  see('largest-contentful-paint',e=>{w.__p.lcp=[Math.round(e.startTime),e.element&&(e.element.className||e.element.tagName),(e.element?.textContent||'').slice(0,40)];});
  see('paint',e=>{if(e.name==='first-contentful-paint')w.__p.fcp=Math.round(e.startTime);});
  see('event',e=>w.__p.events.push([e.name,Math.round(e.duration),Math.round(e.processingStart-e.startTime),Math.round(e.processingEnd-e.processingStart)]),{durationThreshold:16});};
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),median=a=>[...a].sort((x,y)=>x-y)[a.length>>1],all={};
const browser=await chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required']});
const isOwn=u=>u.includes('/hitori-cut/')&&!u.includes('raw.githubusercontent');
async function open(profile,url,extra={}){
  const context=await browser.newContext({...profile.ctx,...extra}),page=await context.newPage(),cdp=await context.newCDPSession(page),requests=new Map(),errors=[];
  page.on('pageerror',e=>errors.push(String(e).slice(0,200)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200));});
  await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:profile.net.latency,downloadThroughput:profile.net.down,uploadThroughput:profile.net.up});await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  let zero=0;cdp.on('Network.requestWillBeSent',e=>{zero||=e.timestamp;if(!e.request.url.startsWith('data:')&&!e.request.url.startsWith('blob:'))requests.set(e.requestId,{url:e.request.url,at:Math.round((e.timestamp-zero)*1000),bytes:0,type:e.type,priority:e.request.initialPriority});});
  cdp.on('Network.dataReceived',e=>{const r=requests.get(e.requestId);if(r)r.got=(r.got??0)+(e.encodedDataLength||0);});
  cdp.on('Network.loadingFinished',e=>{const r=requests.get(e.requestId);if(r){r.bytes=e.encodedDataLength;r.end=Math.round((e.timestamp-zero)*1000);}});
  await page.addInitScript(observer);await page.goto(url,{waitUntil:'commit'});return {context,page,cdp,requests,errors};
}
/** Time from the click until the picture after it, and how long the main thread was taken. */
const press=(page,id)=>page.evaluate(id=>new Promise(done=>{const el=document.getElementById(id),t=performance.now();el.click();const sync=performance.now()-t;requestAnimationFrame(()=>{const c=new MessageChannel();c.port1.onmessage=()=>done([Math.round(sync),Math.round(performance.now()-t)]);c.port2.postMessage(0);});}),id);
const frames=(page,ms)=>page.evaluate(ms=>new Promise(done=>{const d=[];let last=performance.now(),end=last+ms;const run=t=>{const n=performance.now();d.push(n-last);last=n;n<end?requestAnimationFrame(run):done({frames:d.length,over34:d.filter(x=>x>34).length,over50:d.filter(x=>x>50).length,worst:Math.round(Math.max(...d))});};requestAnimationFrame(run);}),ms);
const moving=page=>page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').map(a=>{const k=a.effect.getKeyframes().flatMap(f=>Object.keys(f)).filter(p=>!['offset','computedOffset','easing','composite','transform','opacity','translate','scale','rotate','filter'].includes(p));return `${a.animationName??a.transitionProperty}@${a.effect.target?.className??''}${a.effect.pseudoElement??''}${k.length?' MAIN:'+[...new Set(k)]:''}`;}));
const only=process.env.ONLY;
for(const [name,url] of targets){all[name]={};
  for(const [kind,profile] of Object.entries(profiles)){const runs=[];
    for(let i=0;i<(name==='live'?3:5);i++){
      const {context,page,requests,errors}=await open(profile,url);
      const useful=await page.evaluate(()=>new Promise(done=>{const look=()=>{const el=document.querySelector('#auto-panel:not([hidden]) :is(button,h1,h2)');if(el&&el.getBoundingClientRect().height)requestAnimationFrame(()=>setTimeout(()=>done(Math.round(performance.now()))));else setTimeout(look,10);};look();}));
      const atUseful=[...requests.values()];const bytesUseful=atUseful.reduce((n,r)=>n+(r.got??0),0);
      await sleep(4500);const p=await page.evaluate(()=>window.__p),list=[...requests.values()];
      runs.push({useful,bytesUseful,fcp:p.fcp,lcp:p.lcp?.[0],lcpWhat:p.lcp,cls:+p.shifts.reduce((n,s)=>n+s[1],0).toFixed(4),shifts:p.shifts,long:p.long,tbt:p.long.reduce((n,l)=>n+Math.max(0,l[1]-50),0),total:list.reduce((n,r)=>n+(r.bytes||r.got||0),0),requests:list.map(r=>[r.at,r.end,r.bytes,r.type,r.priority,r.url.replace(/^https?:\/\/[^/]+/,m=>/127|jitteryy\.github/.test(m)?'':m).slice(0,120)]),errors});
      if(!i){await page.screenshot({path:`out/${name}-${kind}.png`});writeFileSync(`out/${name}-${kind}.html`,await page.content());}
      await context.close();
    }
    const m=k=>median(runs.map(r=>r[k]));
    all[name][kind]={useful:m('useful'),bytesUseful:m('bytesUseful'),fcp:m('fcp'),lcp:m('lcp'),cls:m('cls'),tbt:m('tbt'),longest:median(runs.map(r=>Math.max(0,...r.long.map(l=>l[1])))),total:m('total'),first:runs[0]};
    console.log(name,kind,JSON.stringify({...all[name][kind],first:undefined}));
    if(process.env.WATERFALL!=='0')for(const r of runs[0].requests)console.log('   ',r.join(' '));
    console.log('    lcp',JSON.stringify(runs[0].lcpWhat),'shifts',JSON.stringify(runs[0].shifts),'long',JSON.stringify(runs[0].long),'errors',JSON.stringify(runs[0].errors));
  }
  // Tabs, feed, movement.
  for(const [kind,profile] of Object.entries(profiles)){
    const {context,page,requests,errors}=await open(profile,url,{});await page.waitForSelector('#tab-import');await sleep(3500);
    const tabs={};for(const round of [1,2])for(const id of ['tab-import','tab-edit','tab-videos','tab-auto']){const before=requests.size;await page.evaluate(()=>{window.__p.long.length=0;});const [sync,paint]=await press(page,id);await sleep(round===1?2500:900);const long=await page.evaluate(()=>window.__p.long.map(l=>l[1]));
      const own=[...requests.values()].slice(before).filter(r=>isOwn(r.url)||r.url.startsWith('http://127'));(tabs[id]??=[]).push({sync,paint,long,own:own.map(r=>r.url.split('/').pop()+':'+r.bytes)});}
    console.log(name,kind,'tabs',JSON.stringify(tabs));
    await press(page,'tab-import');await sleep(4000);const seen=await moving(page);
    const reel=page.locator('.feed-reel');let scroll=null;if(await reel.count()){const box=await reel.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);const going=frames(page,5000);for(let i=0;i<5;i++){await page.mouse.wheel(0,box.height);await sleep(850);}scroll=await going;}
    const idle=await frames(page,2000);await page.screenshot({path:`out/${name}-${kind}-feed.png`});
    const slides=await page.evaluate(()=>({videos:document.querySelectorAll('video').length,nodes:document.querySelectorAll('*').length,strip:document.querySelectorAll('.feed-strip li').length}));
    console.log(name,kind,'feed',JSON.stringify({scroll,idle,slides,moving:seen}));all[name][kind].tabs=tabs;all[name][kind].feed={scroll,idle,slides,seen};console.log('    errors',JSON.stringify([...new Set(errors)].slice(0,8)));
    const media=[...requests.values()].filter(r=>!isOwn(r.url)&&!r.url.startsWith('http://127'));console.log('    foreign requests',media.length,JSON.stringify(media.slice(0,14).map(r=>[r.at,r.type,r.bytes,r.url.slice(0,70)])));
    await context.close();
  }
  // Screen readers, contrast, keyboard, calm mode.
  const axe=await readFile('node_modules/axe-core/axe.min.js','utf8');all[name].a11y={};
  for(const theme of ['night','day']){const {context,page}=await open({...profiles.laptop,net:{latency:0,down:-1,up:-1}},url,{reducedMotion:'reduce'});await page.evaluate(t=>localStorage.setItem('hitori-cut:theme',t),theme);await page.reload();await page.waitForSelector('#tab-import');await page.evaluate(axe);
    for(const id of ['tab-auto','film','tab-import','tab-edit','tab-videos']){if(id==='film')await page.locator('.montage-kinds button').nth(1).click();else await press(page,id);await sleep(2500);
      const r=await page.evaluate(()=>axe.run(document,{resultTypes:['violations','incomplete']}).then(r=>({bad:r.violations.map(v=>[v.id,v.impact,v.nodes.length,v.nodes.slice(0,4).map(n=>n.target.join(' ')+' :: '+(n.any[0]?.message??n.all[0]?.message??n.none[0]?.message??'').slice(0,150))]),unsure:r.incomplete.map(v=>v.id+':'+v.nodes.length)})));
      const calm=await moving(page);all[name].a11y[theme+' '+id]=r;console.log(name,'axe',theme,id,JSON.stringify(r),'moving in calm mode',JSON.stringify(calm));
      if(theme==='night'){await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});const stops=[];for(let i=0;i<30;i++){await page.keyboard.press('Tab');stops.push(await page.evaluate(()=>{const e=document.activeElement;if(!e||e===document.body)return 'body';const s=getComputedStyle(e),a=getComputedStyle(e,'::after'),b=e.getBoundingClientRect(),label=e.labels?.[0]&&getComputedStyle(e.labels[0]),ring=s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0||s.boxShadow!=='none'||a.boxShadow!=='none'||label&&label.outlineStyle!=='none';return `${(e.getAttribute('aria-label')||e.textContent||e.id||e.tagName).trim().slice(0,28)}${ring?'':' NO-RING'}${b.width&&b.height&&b.bottom>0&&b.top<innerHeight?'':' OUT-OF-SIGHT'}`;}));}console.log(name,'keyboard',id,JSON.stringify([...new Set(stops)]));}
    }await context.close();}
}
await browser.close();
for(const [name,url] of targets)for(const kind of ['mobile','laptop']){
  const scores=[];for(let i=0;i<3;i++)try{execFileSync('npx',['lighthouse',url,'--quiet','--output=json',`--output-path=out/lh-${name}-${kind}.json`,'--chrome-flags=--headless=new --no-sandbox',...(kind==='laptop'?['--preset=desktop','--throttling.cpuSlowdownMultiplier=4']:[])],{env:{...process.env,CHROME_PATH:'/usr/bin/google-chrome'},stdio:'pipe',timeout:150000});
    const r=JSON.parse(await readFile(`out/lh-${name}-${kind}.json`,'utf8')),n=k=>Math.round(r.audits[k]?.numericValue??-1);scores.push({perf:Math.round(r.categories.performance.score*100),a11y:Math.round(r.categories.accessibility.score*100),best:Math.round(r.categories['best-practices'].score*100),seo:Math.round(r.categories.seo.score*100),fcp:n('first-contentful-paint'),lcp:n('largest-contentful-paint'),tbt:n('total-blocking-time'),si:n('speed-index'),cls:r.audits['cumulative-layout-shift'].numericValue,bytes:n('total-byte-weight'),failed:Object.values(r.audits).filter(a=>a.score!==null&&a.score<.9).map(a=>a.id+(a.displayValue?`(${a.displayValue})`:''))});}catch(e){console.log('lighthouse',name,kind,String(e.stderr??e).slice(-300));}
  scores.sort((a,b)=>a.perf-b.perf);const s=scores[scores.length>>1];(all[name].lighthouse??={})[kind]=s;console.log('LIGHTHOUSE',name,kind,JSON.stringify(s));
}
writeFileSync('out/all.json',JSON.stringify(all));process.exit(0);
