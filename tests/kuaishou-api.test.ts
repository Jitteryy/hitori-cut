import test from 'node:test';
import assert from 'node:assert/strict';
import {downloadClip,extractKuaishouLinks,importClip,parseImportJob,validateVideoBlob,importFromKuaishou,readInParts} from '../src/kuaishou-api';

test('extracts genuine public share links from prose, strips punctuation and deduplicates',()=>{
  assert.deepEqual(extractKuaishouLinks('快手：https://v.kuaishou.com/AbCd。 https://v.kuaishou.com/AbCd\nhttps://www.kuaishou.com/short-video/3xyz?x=1.'),['https://v.kuaishou.com/AbCd','https://www.kuaishou.com/short-video/3xyz?x=1']);
});
test('links in a row need no space between them, and a comma inside a link stays',()=>{
  assert.deepEqual(extractKuaishouLinks('https://v.kuaishou.com/a,https://v.kuaishou.com/b;https://v.kuaishou.com/c, https://www.kuaishou.com/short-video/3xyz?ids=1,2'),['https://v.kuaishou.com/a','https://v.kuaishou.com/b','https://v.kuaishou.com/c','https://www.kuaishou.com/short-video/3xyz?ids=1,2']);
});
test('accepts complete mobile long-video share messages and Chinese wrappers',()=>{
  assert.deepEqual(extractKuaishouLinks('https://v.kuaishou.com/LongClip 中文描述 "游戏" This work has been played in Kwai and open 【Kwai】to view!'),['https://v.kuaishou.com/LongClip']);
  for(const host of ['v.m.chenzhongtech.com','m.gifshow.com']){
    const url=`https://${host}/fw/long-video/public-video?shareToken=public-token`;
    assert.deepEqual(extractKuaishouLinks(`分享【${url}】`),[url]);
  }
  for(const [left,right] of [['【','】'],['《','》'],['“','”'],['「','」'],['『','』'],['‘','’']]){
    assert.deepEqual(extractKuaishouLinks(`${left}https://v.kuaishou.com/LongClip${right}`),['https://v.kuaishou.com/LongClip']);
  }
});
test('separates links pasted one right after the other and ends each at the first sign the importer refuses',()=>{
  const a='https://v.kuaishou.com/Qm7Rt2',b='https://v.kuaishou.com/8wLpZk',c='https://www.kuaishou.com/short-video/3xh4j5k6m7n8p9q',d=c+'?authorId=3xr2s3t4u5v6w7x&streamSource=find';
  const mobile='https://v.m.chenzhongtech.com/fw/photo/3xq1w2e3r4t5y6u?fid=1234567890&cc=share_copylink&followRefer=151&shareMethod=TOKEN&shareToken=X-8AbCdEf_gh&et=1_a%2F2000000000000_sl0&timestamp=1700000000000';
  const encoded=c+'?from=https%3A%2F%2Fwww.kuaishou.com%2Fprofile%2F3xabc&cc=1',ten=Array.from({length:10},(_,i)=>'https://v.kuaishou.com/Clip0'+i);
  const cases:[string,string[]][]=[
    // Ctrl+V, Ctrl+V: nothing between the links
    [a+b,[a,b]],[d+a,[d,a]],[a+d,[a,d]],[mobile+d,[mobile,d]],[encoded+b,[encoded,b]],[a+a,[a]],[ten.join(''),ten],[a+'/'+b+'/',[a+'/',b+'/']],[c+'?searchKey='+b,[c+'?searchKey=',b]],
    ['HTTPS://V.KUAISHOU.COM/Qm7Rt2HTTPS://v.kuaishou.com/8wLpZk',[a,b]],['http://v.kuaishou.com/Old111'+a,[a]],['https://t.me/channel/12'+a,[a]],[a+'https://t.me/channel/12',[a]],['https://www.kuaishou.com/'+a,[a]],
    // Only a sign, a word or blanks between them
    ...[',',';','|','.','+','&','*','~','、','，','。','；','：','～','…','—','·','🔥','\u200b','\ufeff','\u3000','\t','    ','\r\n','и','和','(с 1:20)',',clip one\n'].map((sign):[string,string[]]=>[a+sign+b,[a,b]]),
    ...['，','。','…','🔥','\u200b','смотри','复制此消息'].map((sign):[string,string[]]=>[d+sign+a,[d,a]]),
    // Whole messages in several languages, brackets and quotes
    [`看了这么多视频，还是这个最有意思 ${a} 复制此消息，打开【快手】直接观看！${b} 地铁逃生 #PUBG 该作品在快手被播放过 23.5 万次，点击链接，打开【快手】直接观看！`,[a,b]],
    [`看了这么多视频${a}复制此消息，打开【快手】直接观看！`,[a]],[`Вот два ролика: «${a}», а ещё ${b}. Второй лучше!`,[a,b]],[`영상 ${a}보기 を見て${b}を見て`,[a,b]],
    ...['()','[]','{}','<>','（）','〈〉','〔〕','«»','„“','""',"''",'``','**','~~'].map((pair):[string,string[]]=>[pair[0]+a+pair[1],[a]]),[`[clip](${d})`,[d]],[`["${a}","${b}"]`,[a,b]],
    // An address inside an address: encoded it stays, plain it ends the first link and counts only when it is a clip itself
    [encoded,[encoded]],[c+'?from=https://www.kuaishou.com/&cc=1',[c+'?from=']],[`https://www.google.com/url?q=${a}&sa=D`,[a]],[c+'?searchKey=地铁逃生&area=find',[c+'?searchKey=']],
    [a+' v.kuaishou.com/8wLpZk',[a]],
  ];
  for(const [text,links] of cases)assert.deepEqual(extractKuaishouLinks(text),links,text);
  // What the page counts, the importer takes: the patterns of validate_url.
  for(const link of cases.flatMap(([text])=>extractKuaishouLinks(text)))assert.match(link,/^https:\/\/(www\.kuaishou\.com\/(short-video|f)|v\.kuaishou\.com|(m\.gifshow|v\.m\.chenzhongtech)\.com\/fw\/(photo|long-video))\/[A-Za-z0-9_-]+\/?(\?[!-~]*)?$/);
  for(const text of ['v.kuaishou.com/Qm7Rt2','www.kuaishou.com/short-video/3xh4j5k6m7n8p9q','http://v.kuaishou.com/Qm7Rt2'])assert.throws(()=>extractKuaishouLinks(text),/Нужна HTTPS-ссылка/);
  assert.throws(()=>extractKuaishouLinks(ten.join('')+a),/до 10 ссылок/);
});
test('rejects private, deceptive, credentialed and non-HTTPS hosts',()=>{
  for(const link of ['http://v.kuaishou.com/a','https://kuaishou.com.evil.example/a','https://127.0.0.1/a','file:///tmp/test','https://user:pass@kuaishou.com/a','https://v.kuaishou.com:8443/a','https://www.kuaishou.com/'])assert.throws(()=>extractKuaishouLinks(link));
});
test('bounds batch and input text',()=>{assert.throws(()=>extractKuaishouLinks('x'.repeat(20001)));assert.throws(()=>extractKuaishouLinks(Array.from({length:11},(_,i)=>'https://v.kuaishou.com/v'+i).join('\n')));});
test('download validates measured size and MP4 header, not just a nonempty response',async()=>{
  const data=new Uint8Array(24);new DataView(data.buffer).setUint32(0,24,false);data.set(new TextEncoder().encode('ftypisom'),4);
  await validateVideoBlob(new Blob([data]),24);
  await assert.rejects(validateVideoBlob(new Blob([data]),100000),/не полностью/);
  await assert.rejects(validateVideoBlob(new Blob(['<html>restricted</html>'])),/Вместо MP4/);
  await assert.rejects(validateVideoBlob(new Blob([])),/пустое/);
});
test('a stalled initial fetch is stopped by the overall deadline',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});
  const original=globalThis.fetch;
  globalThis.fetch=async(_input,init)=>new Promise((_resolve,reject)=>init?.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
  try{
    const promise=importFromKuaishou('https://v.kuaishou.com/test',new AbortController().signal,()=>{});
    const rejection=assert.rejects(promise,/11 минут/);
    context.mock.timers.tick(660001);await rejection;
  }finally{globalThis.fetch=original;context.mock.timers.reset();}
});
function transferFixture(){
  const data=new Uint8Array(24);new DataView(data.buffer).setUint32(0,24,false);data.set(new TextEncoder().encode('ftypisom'),4);
  const job={id:'d'.repeat(48),state:'ready',progress:1,message:'ready',fileName:'clip.mp4',bytes:data.length};
  return {data,job};
}
// Answers come in, then the clock moves on.
async function pass(timers:{tick(ms:number):void},ms:number,times=1){
  const settle=async()=>{for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));};
  for(let i=0;i<times;i++){await settle();timers.tick(ms);}
  await settle();
}
test('a status question without an answer is asked again, a refusal and a stop end the import at once',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});
  const original=globalThis.fetch,{data,job}=transferFixture(),work={...job,state:'downloading',progress:.3,message:'Загрузка'};
  let answers:(()=>Response)[]=[],posts=0,asked=0,deletes=0,seen:string[]=[];
  const lost=()=>{throw new TypeError('Failed to fetch');},refuse=(status:number)=>()=>Response.json({error:`Отказ ${status}`},{status});
  globalThis.fetch=async(input,init)=>{
    if(init?.method==='DELETE'){deletes++;return new Response(null,{status:204});}
    if(init?.method==='POST'){posts++;return Response.json(work);}
    if(String(input).endsWith('/file'))return new Response(data,{headers:{'Content-Length':'24'}});
    return answers[Math.min(asked++,answers.length-1)]();
  };
  const run=(list:(()=>Response)[],signal=new AbortController().signal)=>{
    answers=list;posts=asked=deletes=0;seen=[];const end={text:''};
    void importFromKuaishou('https://v.kuaishou.com/test',signal,state=>seen.push(state.message),{videoValidation:'caller'}).then(({file})=>{end.text=`${file.size} bytes`;},(error:Error)=>{end.text=error.name==='AbortError'?'stopped':error.message;});
    return end;
  };
  try{
    // The network is away for some seconds, then the proxy stands without its service: the same import goes on.
    const back=run([()=>Response.json(work),lost,lost,lost,refuse(502),()=>Response.json(job)]);await pass(context.mock.timers,1200,6);
    assert.deepEqual([back.text,posts,asked,deletes],['24 bytes',1,6,1]);assert.ok(seen.some(message=>message.includes('Нет связи')));
    // Half a minute of silence is the end.
    const gone=run([lost]);await pass(context.mock.timers,1200,24);assert.equal(gone.text,'');
    await pass(context.mock.timers,1200,3);assert.match(gone.text,/Не удалось связаться с сервером импорта/);assert.equal(asked,25);
    for(const status of [404,403,429]){const end=run([refuse(status)]);await pass(context.mock.timers,1200,3);assert.deepEqual([end.text,asked],[`Отказ ${status}`,1]);}
    const stop=new AbortController(),stopped=run([lost],stop.signal);await pass(context.mock.timers,1200,3);stop.abort();await pass(context.mock.timers,1200,3);
    assert.deepEqual([stopped.text,asked],['stopped',3]);
  }finally{globalThis.fetch=original;context.mock.timers.reset();}
});
test('retries an interrupted file on the same job without resubmitting upstream',async()=>{
  const original=globalThis.fetch,{data,job}=transferFixture();let posts=0,files=0,deletes=0;const statuses:string[]=[];
  globalThis.fetch=async(input,init)=>{
    if(init?.method==='DELETE'){deletes++;return new Response(null,{status:204});}
    if(init?.method==='POST'){posts++;return Response.json(job);}
    assert.ok(String(input).endsWith('/'+job.id+'/file'));files++;
    if(files===1)return new Response(new ReadableStream({pull(controller){controller.error(new TypeError('connection reset'));}}),{headers:{'Content-Length':'24'}});
    return new Response(data,{headers:{'Content-Length':'24'}});
  };
  try{
    const result=await importFromKuaishou('https://v.kuaishou.com/test',new AbortController().signal,status=>statuses.push(status.message),{videoValidation:'caller'});
    assert.equal(result.file.size,24);assert.equal(posts,1);assert.equal(files,2);assert.equal(deletes,1);
    assert.ok(statuses.some(message=>message.includes('Повторяю')));
  }finally{globalThis.fetch=original;}
});
test('retries a cleanly ended but truncated body, never returning partial bytes',async()=>{
  const original=globalThis.fetch,{data,job}=transferFixture();let files=0;
  globalThis.fetch=async(_input,init)=>{
    if(init?.method==='DELETE')return new Response(null,{status:204});
    if(init?.method==='POST')return Response.json(job);
    files++;return new Response(files===1?data.slice(0,12):data,{headers:{'Content-Length':'24'}});
  };
  try{const result=await importFromKuaishou('https://v.kuaishou.com/test',new AbortController().signal,()=>{},{videoValidation:'caller'});assert.equal(result.file.size,24);assert.equal(files,2);}
  finally{globalThis.fetch=original;}
});
test('stops after two file attempts and reports transfer failure, not bad internet',async()=>{
  const original=globalThis.fetch,{job}=transferFixture();let files=0,posts=0;
  globalThis.fetch=async(_input,init)=>{
    if(init?.method==='DELETE')return new Response(null,{status:204});
    if(init?.method==='POST'){posts++;return Response.json(job);}
    files++;return new Response(new ReadableStream({pull(controller){controller.error(new TypeError('connection reset'));}}),{headers:{'Content-Length':'24'}});
  };
  try{await assert.rejects(importFromKuaishou('https://v.kuaishou.com/test',new AbortController().signal,()=>{},{videoValidation:'caller'}),/Сервер получил ролик, но передача файла оборвалась/);assert.equal(posts,1);assert.equal(files,2);}
  finally{globalThis.fetch=original;}
});
test('a file that the service still holds after a break is asked for until it is free',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});
  const original=globalThis.fetch,{data,job}=transferFixture();let between:(()=>Response)[]=[],known=true,files=0,asked=0;
  const held=()=>Response.json({error:'Уже скачивается'},{status:404}),away=()=>{throw new TypeError('Failed to fetch');};
  globalThis.fetch=async(input,init)=>{
    if(init?.method==='DELETE')return new Response(null,{status:204});
    if(init?.method==='POST')return Response.json(job);
    if(!String(input).endsWith('/file')){asked++;return known?Response.json(job):Response.json({error:'Задание не найдено'},{status:404});}
    if(++files===1)return new Response(new ReadableStream({pull(controller){controller.error(new TypeError('network changed'));}}),{headers:{'Content-Length':'24'}});
    const answer=between[files-2];return answer?answer():new Response(data,{headers:{'Content-Length':'24'}});
  };
  const run=(list:(()=>Response)[],still=true,signal=new AbortController().signal)=>{
    between=list;known=still;files=asked=0;const end={text:''};
    void importFromKuaishou('https://v.kuaishou.com/test',signal,()=>{},{videoValidation:'caller'}).then(({file})=>{end.text=`${file.size} bytes`;},(error:Error)=>{end.text=error.name==='AbortError'?'stopped':error.message;});
    return end;
  };
  try{
    // No network for some seconds, then the service needs the rest of its 12 s to notice the break.
    const free=run([away,away,away,held,held]);await pass(context.mock.timers,1000);await pass(context.mock.timers,3000,5);
    assert.deepEqual([free.text,files,asked],['24 bytes',7,2]);
    // The service was restarted and does not know the job any more: nothing to wait for.
    const gone=run([held],false);await pass(context.mock.timers,1000);assert.deepEqual([gone.text,files,asked],['Задание не найдено',2,1]);
    const never=run(Array(20).fill(held));await pass(context.mock.timers,1000);await pass(context.mock.timers,3000,8);assert.deepEqual([never.text,files],['Уже скачивается',10]);
    const stop=new AbortController(),stopped=run([held,held],true,stop.signal);await pass(context.mock.timers,1000);stop.abort();await pass(context.mock.timers,3000,2);
    assert.deepEqual([stopped.text,files],['stopped',2]);
  }finally{globalThis.fetch=original;context.mock.timers.reset();}
});
test('caller cancellation during reconnect prevents the second file request',async()=>{
  const original=globalThis.fetch,{job}=transferFixture(),controller=new AbortController();let files=0;
  globalThis.fetch=async(_input,init)=>{
    if(init?.method==='DELETE')return new Response(null,{status:204});
    if(init?.method==='POST')return Response.json(job);
    files++;throw new TypeError('connection reset');
  };
  try{
    await assert.rejects(importFromKuaishou('https://v.kuaishou.com/test',controller.signal,state=>{if(state.message.includes('Повторяю'))controller.abort();},{videoValidation:'caller'}),{name:'AbortError'});
    assert.equal(files,1);
  }finally{globalThis.fetch=original;}
});
test('file transfer receives its own bounded deadline after server resolution',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});
  const original=globalThis.fetch,{job}=transferFixture();let fileSignal:AbortSignal|undefined;
  let started!:()=>void;const fileStarted=new Promise<void>(resolve=>{started=resolve;});
  globalThis.fetch=async(_input,init)=>{
    if(init?.method==='DELETE')return new Response(null,{status:204});
    if(init?.method==='POST')return Response.json(job);
    fileSignal=init?.signal??undefined;started();
    return new Promise((_resolve,reject)=>fileSignal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
  };
  try{
    const promise=importFromKuaishou('https://v.kuaishou.com/test',new AbortController().signal,()=>{},{videoValidation:'caller'});
    await fileStarted;context.mock.timers.tick(180001);assert.equal(fileSignal?.aborted,false);
    const rejection=assert.rejects(promise,/восьми минут/);context.mock.timers.tick(300000);await rejection;
  }finally{globalThis.fetch=original;context.mock.timers.reset();}
});
test('does not retry an invalid MP4 or a caller cancellation',async()=>{
  const original=globalThis.fetch,{job}=transferFixture();let files=0;
  globalThis.fetch=async(_input,init)=>{
    if(init?.method==='DELETE')return new Response(null,{status:204});
    if(init?.method==='POST')return Response.json(job);
    files++;return new Response(new Uint8Array(24),{headers:{'Content-Length':'24'}});
  };
  try{
    await assert.rejects(importFromKuaishou('https://v.kuaishou.com/test',new AbortController().signal,()=>{},{videoValidation:'caller'}),/Вместо MP4/);assert.equal(files,1);
    const controller=new AbortController();controller.abort();
    await assert.rejects(importFromKuaishou('https://v.kuaishou.com/test',controller.signal,()=>{},{videoValidation:'caller'}),{name:'AbortError'});assert.equal(files,1);
  }finally{globalThis.fetch=original;}
});
test('job response validates opaque ids and display-only fields',()=>{
  const job=parseImportJob({id:'a'.repeat(32),state:'ready',progress:7,message:'ok',fileName:'clip.mp4',bytes:32,watermark:'guaranteed-clean'});
  assert.equal(job.progress,1);assert.equal(job.watermark,'unverified-source');assert.equal(job.fileName,'clip.mp4');
  for(const raw of [null,[],{id:'a'.repeat(32),state:['ready'],progress:1,message:'ok'},{id:'../secret',state:'ready',progress:1,message:'ok'},{id:'x'.repeat(32),state:'ready',progress:NaN,message:'ok'}])assert.throws(()=>parseImportJob(raw));
});
// The feed button: a tiny stand-in for the browser's metadata reader, everything else is real.
function fakeVideoElement(duration:number,width=1280){
  const original=(globalThis as {document?:unknown}).document;
  (globalThis as {document?:unknown}).document={createElement(){
    const handlers=new Map<string,()=>void>();
    return {duration,videoWidth:width,videoHeight:720,preload:'',src:'',pause(){},removeAttribute(){},
      addEventListener(name:string,run:()=>void){handlers.set(name,run);},removeEventListener(name:string){handlers.delete(name);},
      load(){queueMicrotask(()=>handlers.get('loadedmetadata')?.());}};
  }};
  return ()=>{(globalThis as {document?:unknown}).document=original;};
}
const clip={url:'https://www.kuaishou.com/short-video/3xabcdefghijklm',preview:'https://cdn.kwimgs.com/upic/2026/a.mp4'};
test('a clip that this browser cannot show is explained in Russian, and a stop during that check stays a stop',async()=>{
  const original=globalThis.fetch,restore=fakeVideoElement(21,0),{data,job}=transferFixture();let limit=false;
  globalThis.fetch=async(_input,init)=>{
    if(init?.method==='DELETE')return new Response(null,{status:204});
    if(init?.method==='POST')return limit?Response.json({error:'Лимит'},{status:429}):Response.json(job);
    return new Response(data,{headers:{'Content-Length':'24'}});
  };
  try{
    // Without a direct address the importer brings the file. With one the direct copy comes and the importer may refuse.
    for(const item of [{url:clip.url},clip]){
      limit=item===clip;
      await assert.rejects(importClip(item,new AbortController().signal,()=>{}),/Браузер не смог открыть видео этого ролика/);
      const stop=new AbortController(),page=(globalThis as unknown as {document:{createElement():unknown}}).document,create=page.createElement;
      page.createElement=()=>{stop.abort();return create();};
      await assert.rejects(importClip(item,stop.signal,()=>{}),{name:'AbortError'});page.createElement=create;
    }
  }finally{globalThis.fetch=original;restore();}
});
test('the feed button takes the file that is already playing and asks the importer only when that fails',async()=>{
  const original=globalThis.fetch,restore=fakeVideoElement(21),{data,job}=transferFixture();
  try{
    let answer=()=>new Response(data,{headers:{'Content-Length':'24'}}),limited=false;const opened:string[]=[],messages:string[]=[];
    globalThis.fetch=async(input,init)=>{
      const url=String(input);opened.push(url);
      if(init?.method==='DELETE')return new Response(null,{status:204});
      if(url===clip.preview)return answer();
      if(init?.method==='POST')return limited?Response.json({error:'Лимит'},{status:429}):Response.json(job);
      return new Response(data,{headers:{'Content-Length':'24'}});
    };
    const signal=new AbortController().signal,first=await importClip(clip,signal,message=>messages.push(message));
    assert.equal(first.file.name,'kuaishou-3xabcdefghijklm.mp4');assert.equal(first.file.size,24);assert.equal(first.duration,21);
    assert.deepEqual(opened,[clip.preview]);assert.ok(messages.some(message=>message.includes('Загружаю ролик')));
    answer=()=>{throw new TypeError('Failed to fetch');};
    assert.equal((await importClip(clip,signal,()=>{})).file.name,'clip.mp4');
    limited=true;
    await assert.rejects(importClip(clip,signal,()=>{}),/Лимит/);
    await assert.rejects(importClip({url:clip.url},signal,()=>{}),/Лимит/);
  }finally{globalThis.fetch=original;restore();}
});
test('the importer joins a slow download, the first complete file wins and stopping ends both',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});
  const original=globalThis.fetch,restore=fakeVideoElement(21),{data,job}=transferFixture();
  const hang=(signal?:AbortSignal|null)=>new Promise<Response>((_resolve,reject)=>signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
  const settle=async()=>{for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));};
  try{
    let posts=0,direct:AbortSignal|undefined|null,transfer:AbortSignal|undefined|null,stuck=false;
    globalThis.fetch=async(input,init)=>{
      if(init?.method==='DELETE')return new Response(null,{status:204});
      if(String(input)===clip.preview){direct=init?.signal;return hang(direct);}
      if(init?.method==='POST'){posts++;return Response.json(job);}
      transfer=init?.signal;return stuck?hang(transfer):new Response(data);
    };
    const slow=importClip(clip,new AbortController().signal,()=>{});
    await settle();context.mock.timers.tick(19000);await settle();assert.equal(posts,0);
    context.mock.timers.tick(1001);
    assert.equal((await slow).file.name,'clip.mp4');assert.equal(posts,1);assert.equal(direct?.aborted,true);
    stuck=true;
    const stop=new AbortController(),both=importClip(clip,stop.signal,()=>{});
    await settle();context.mock.timers.tick(20001);await settle();
    assert.deepEqual([direct?.aborted,transfer?.aborted],[false,false]);
    const rejection=assert.rejects(both,{name:'AbortError'});stop.abort();await rejection;
    assert.deepEqual([direct?.aborted,transfer?.aborted],[true,true]);
  }finally{globalThis.fetch=original;restore();context.mock.timers.reset();}
});
test('a public file that stands still is given up when the importer refuses, and not a moment earlier',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});
  const original=globalThis.fetch,restore=fakeVideoElement(21),{data}=transferFixture(),pass=async(ms:number)=>{for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));context.mock.timers.tick(ms);for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));};
  const stop=new AbortController();let direct:AbortSignal|undefined|null,body!:ReadableStreamDefaultController<Uint8Array>,posts=0;
  globalThis.fetch=async(input,init)=>{
    if(String(input)!==clip.preview){posts++;return Response.json({error:'Лимит'},{status:429});}
    const signal=direct=init?.signal;
    return new Response(new ReadableStream<Uint8Array>({start(stream){body=stream;stream.enqueue(data.slice(0,8));signal?.addEventListener('abort',()=>stream.error(signal.reason),{once:true});}}),{headers:{'Content-Length':'24'}});
  };
  const press=()=>{const end={text:''};void importClip(clip,stop.signal,()=>{}).then(({file})=>{end.text=`${file.size} bytes`;},error=>{end.text=(error as Error).message;});return end;};
  try{
    // The importer refuses after 20 s. The file goes on 14 s later and is taken.
    const late=press();await pass(20001);await pass(14000);assert.deepEqual([posts,direct?.aborted,late.text],[1,false,'']);
    body.enqueue(data.slice(8));body.close();await pass(0);assert.equal(late.text,'24 bytes');
    // It does not go on: an error with a way out instead of waiting for ever, and the request is closed.
    const stuck=press();await pass(20001);await pass(15001);
    assert.match(stuck.text,/перестал скачиваться.*ещё раз/);assert.equal(direct?.aborted,true);
  }finally{stop.abort();globalThis.fetch=original;restore();context.mock.timers.reset();}
});
test('a crawling file is finished in parts from the end, byte for byte',async()=>{
  const original=globalThis.fetch,total=1003,data=Uint8Array.from({length:total},(_,i)=>i*7%251),pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
  /** The first connection: `step` bytes every `ms`. */
  const first=(step:number,ms:number)=>new Response(new ReadableStream({async start(stream){try{for(let i=0;i<total;i+=step){if(ms)await pause(ms);stream.enqueue(data.slice(i,i+step));}stream.close();}catch{/* cancelled */}}}));
  const ranges:string[]=[],seen:number[]=[],options={part:100,helpers:3,glance:20,patience:.3,rest:20},never=new AbortController().signal;
  const serve=(answer:(from:number,to:number,n:number)=>Response|Promise<Response>)=>{ranges.length=seen.length=0;globalThis.fetch=async(_input,init)=>{
    const range=new Headers(init?.headers).get('range')!;ranges.push(range);init?.signal?.throwIfAborted();
    const [,from,to]=/^bytes=(\d+)-(\d+)$/.exec(range)!.map(Number);return answer(from,to,ranges.length);
  };};
  const read=(response:Response,signal=never)=>readInParts('https://cdn.kwimgs.com/a.mp4',response,total,signal,bytes=>seen.push(bytes),options);
  try{
    const good=(from:number,to:number)=>new Response(data.slice(from,to+1),{status:206});
    serve(good);assert.deepEqual(await read(first(200,0)),data);assert.deepEqual(ranges,[],'a quick file needs one request');assert.equal(seen.at(-1),total);
    serve(good);const t=Date.now();assert.deepEqual(await read(first(5,8)),data);
    assert.ok(ranges[0]==='bytes=1000-1002'&&ranges.length>=5&&ranges.length<=11&&new Set(ranges).size===ranges.length);assert.ok(Date.now()-t<900,'much quicker than 200 steps of 8 ms');assert.ok(seen.every(n=>n<=total));
    // A failed, short or oversized part is asked for again.
    serve((from,to,n)=>{if(n===1)throw new TypeError('network');return n===2?new Response(data.slice(from,to),{status:206}):n===3?new Response(data,{status:206}):good(from,to);});
    assert.deepEqual(await read(first(5,8)),data);assert.ok(ranges.length>new Set(ranges).size);
    // Without parts the first connection does everything, as before.
    serve(()=>new Response(data,{status:200}));assert.deepEqual(await read(first(40,4)),data);assert.ok(ranges.length<=3);
    // A file cut short is an error, and a stop ends every request.
    serve(()=>new Response(null,{status:404}));await assert.rejects(readInParts('https://cdn.kwimgs.com/a.mp4',new Response(data.slice(0,500)),total,never,()=>{},options),/не отдал файл целиком/);
    const stop=new AbortController();let open=0;serve(async()=>{open++;return new Promise<Response>((_,reject)=>stop.signal.addEventListener('abort',()=>{open--;reject(stop.signal.reason);},{once:true}));});
    setTimeout(()=>stop.abort(),120);const body=first(5,8);await assert.rejects(readInParts('https://cdn.kwimgs.com/a.mp4',new Response(body.body!.pipeThrough(new TransformStream(),{signal:stop.signal})),total,stop.signal,()=>{},options));
    assert.equal(open,0);assert.equal(ranges.length,3);
  }finally{globalThis.fetch=original;}
});
test('one broken connection of six does not ruin the file',async()=>{
  const original=globalThis.fetch,total=1003,data=Uint8Array.from({length:total},(_,i)=>i*7%251),pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
  const options={part:100,helpers:3,glance:20,patience:.3,rest:5,silence:60},seen:number[]=[];let asked=0;
  /** The first connection: `step` bytes every `ms`. It breaks after `until` bytes. */
  const first=(until:number,step:number,ms:number)=>new Response(new ReadableStream({async start(stream){try{for(let i=0;i<until;i+=step){if(ms)await pause(ms);stream.enqueue(data.slice(i,Math.min(until,i+step)));}if(until<total)stream.error(new TypeError('network'));else stream.close();}catch{/* cancelled */}}},{highWaterMark:0}));
  const serve=(answer:(from:number,to:number)=>Response|Promise<Response>)=>{asked=seen.length=0;globalThis.fetch=async(_input,init)=>{
    asked++;init?.signal?.throwIfAborted();const [,from,to]=/^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('range')!)!.map(Number);return answer(from,to);
  };};
  const read=(response:Response)=>readInParts('https://cdn.kwimgs.com/a.mp4',response,total,new AbortController().signal,bytes=>seen.push(bytes),options);
  const good=(from:number,to:number)=>new Response(data.slice(from,to+1),{status:206}),broken=()=>{throw new TypeError('network');};
  try{
    // The first one breaks just before the end of a quick file, or while the helpers are at work: they finish it.
    serve(good);assert.deepEqual(await read(first(950,190,1)),data);assert.ok(asked>0&&asked<=11);assert.equal(seen.at(-1),total);
    serve(async(from,to)=>{await pause(15);return good(from,to);});assert.deepEqual(await read(first(60,5,8)),data);assert.ok(seen.every(n=>n<=total));
    // No helper gets one part, and the first connection has met it meanwhile: it brings that part itself.
    serve(async(from,to)=>{if(from!==500)return good(from,to);await pause(30);return broken();});assert.deepEqual(await read(first(total,20,8)),data);
    // A helper that falls silent is asked again: the first connection alone would need seconds to get there.
    let hung=0;const t=Date.now();serve((from,to)=>from===500&&!hung++?new Promise<Response>(()=>{}):good(from,to));
    assert.deepEqual(await read(first(total,2,8)),data);assert.ok(Date.now()-t<1500);
    // One refused part does not send the other helpers away.
    let refused=0;serve((from,to)=>refused++?good(from,to):new Response(null,{status:403}));assert.deepEqual(await read(first(60,5,8)),data);
    // Every part is refused once, and there is no first connection any more.
    const known=new Set<number>();serve((from,to)=>known.has(from)?good(from,to):(known.add(from),new Response(null,{status:403})));assert.deepEqual(await read(first(60,5,8)),data);
    // All helpers have given up long ago, then the way is free again. The first connection alone would need more than four seconds.
    const free=Date.now()+300;serve((from,to)=>Date.now()<free?broken():good(from,to));
    assert.deepEqual(await read(first(total,2,8)),data);assert.ok(Date.now()-free<2000);
    // One odd answer among good parts does not end them.
    for(const odd of [1,3]){let n=0;serve((from,to)=>++n===odd?new Response(data,{status:200}):good(from,to));assert.deepEqual(await read(first(60,5,8)),data);}
    // «Too many requests» is asked again once, not six times.
    serve(()=>new Response(null,{status:429}));await assert.rejects(read(first(300,300,0)),/не отдал файл целиком/);assert.ok(asked<=6);
    // A server that knows no parts is asked for them only once, and its broken connection is the network.
    serve(()=>new Response(data,{status:200}));assert.deepEqual(await read(first(total,10,8)),data);assert.ok(asked<=3);
    serve(()=>new Response(data,{status:200}));await assert.rejects(read(first(300,300,0)),TypeError);
    // The network is away for a moment.
    const back=Date.now()+60;serve((from,to)=>Date.now()<back?broken():good(from,to));assert.deepEqual(await read(first(300,300,0)),data);
    // Nothing answers any more: that is the internet, so nobody may take the clip for a bad one. A refused rest is the clip itself.
    serve(broken);await assert.rejects(read(first(300,300,0)),TypeError);assert.ok(asked<=21);
    serve(()=>new Response(null,{status:404}));await assert.rejects(read(first(300,300,0)),/не отдал файл целиком/);
  }finally{globalThis.fetch=original;}
});
test('the automatic download survives a slow connection and gives up on a silent one',async()=>{
  const original=globalThis.fetch,data=transferFixture().data,bytes=new Uint8Array(await new Response(data).arrayBuffer()),pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
  let silent=false,closed=false;const said:string[]=[];
  try{
    globalThis.fetch=async(_input,init)=>new Response(new ReadableStream({
      async start(stream){
        init?.signal?.addEventListener('abort',()=>{closed=true;try{stream.error(init.signal!.reason);}catch{/* already read to the end */}},{once:true});
        for(let i=0;i<bytes.length;i+=4){if(silent&&i>=8)return;await pause(12);stream.enqueue(bytes.slice(i,i+4));}
        stream.close();
      },
    }),{headers:{'Content-Length':String(bytes.length)}});
    // Six pieces, each quicker than the limit, together slower than it.
    const file=await downloadClip(clip,new AbortController().signal,message=>said.push(message),60);
    assert.equal(file.size,bytes.length);assert.equal(closed,false);assert.ok(said.length>=2);assert.match(said[0],/^Загружаю ролик: \d+ из \d+ МБ$/);
    silent=true;
    await assert.rejects(downloadClip(clip,new AbortController().signal,()=>{},60),/перестал скачиваться/);assert.equal(closed,true);
    const stop=new AbortController();setTimeout(()=>stop.abort(),20);
    await assert.rejects(downloadClip(clip,stop.signal,()=>{},5000),{name:'AbortError'});
  }finally{globalThis.fetch=original;}
});
test('a long file may take more than five minutes as long as it keeps coming',async context=>{
  const original=globalThis.fetch,timeout=AbortSignal.timeout,bytes=new Uint8Array(await new Response(transferFixture().data).arrayBuffer());
  // The clock of the limits runs 2500 times faster: five minutes are 120 ms, and the file needs twice as long.
  context.mock.method(AbortSignal,'timeout',(ms:number)=>timeout.call(AbortSignal,ms/2500));
  try{
    globalThis.fetch=async(_input,init)=>new Response(new ReadableStream({async start(stream){
      init?.signal?.addEventListener('abort',()=>{try{stream.error(init.signal!.reason);}catch{/* already read to the end */}},{once:true});
      try{for(let i=0;i<bytes.length;i+=4){await new Promise(resolve=>setTimeout(resolve,40));stream.enqueue(bytes.slice(i,i+4));}stream.close();}catch{/* stopped */}
    }}),{headers:{'Content-Length':String(bytes.length)}});
    assert.equal((await downloadClip(clip,new AbortController().signal,()=>{})).size,bytes.length);
  }finally{globalThis.fetch=original;}
});
test('the internet that goes away in the middle of a clip is not taken for a clip that stands still',async context=>{
  const original=globalThis.fetch,settle=async()=>{for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));};
  let calls=0,error:unknown;context.mock.timers.enable({apis:['setTimeout','setInterval']});
  try{
    globalThis.fetch=async()=>{
      if(calls++)throw new TypeError('Failed to fetch');
      return new Response(new ReadableStream({start(stream){stream.enqueue(new Uint8Array(8));},pull(stream){stream.error(new TypeError('network error'));}}),{headers:{'Content-Length':'24'}});
    };
    void downloadClip(clip,new AbortController().signal,()=>{}).catch(reason=>{error=reason;});
    for(let ms=0;ms<16_000&&!error;ms+=250){await settle();context.mock.timers.tick(250);}
    await settle();assert.ok(error instanceof TypeError,String(error));assert.ok(calls>5,'it was tried again');
  }finally{globalThis.fetch=original;context.mock.timers.reset();}
});
test('a damaged or missing public copy is reported instead of being imported',async()=>{
  const original=globalThis.fetch,restore=fakeVideoElement(21);
  try{
    for(const answer of [()=>new Response('gone',{status:404}),()=>new Response('<html>captcha page</html>')]){
      globalThis.fetch=async(input,init)=>init?.method==='POST'?Response.json({error:'Лимит'},{status:429}):answer();
      await assert.rejects(importClip(clip,new AbortController().signal,()=>{}),/больше не отдаёт|Вместо MP4/);
    }
  }finally{globalThis.fetch=original;restore();}
});
