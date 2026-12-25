import {IMPORT_API} from './import-contracts';
import type {ImportJob} from './import-contracts';
import {getVideoMetadata as readVideoMetadata} from './analyze';
const SHARE_HOSTS=new Set(['www.kuaishou.com','kuaishou.com','v.kuaishou.com','m.gifshow.com','v.m.chenzhongtech.com']);
export const MAX_IMPORT_BYTES=250*1024**2;
export function extractKuaishouLinks(text:string):string[]{
  if(text.length>20000)throw new Error('Слишком длинный текст. Вставь до 10 ссылок.');
  // A link ends where the next one begins, its path at the first sign that the importer refuses (validate_url in backend/kuaishou_service.py).
  const candidates=text.match(/https?:\/\/[\w.-]+(?:\/(?:(?!https?:\/\/)[\w-])+)+\/?(?:\?(?:(?!https?:\/\/)[\w\-.~:\/?@!$&*+,;=%])*)?/gi)||[];
  const urls:string[]=[];
  for(const raw of candidates){
    let url:URL;try{url=new URL(raw.replace(/[.,;!?]+$/,''));}catch{continue;}
    if(url.protocol!=='https:'||url.username||url.password||url.port||!SHARE_HOSTS.has(url.hostname.toLowerCase()))continue;
    if(!url.pathname||url.pathname==='/')continue;
    if(url.hostname==='kuaishou.com')url.hostname='www.kuaishou.com';
    url.hash='';if(!urls.includes(url.href))urls.push(url.href);
  }
  if(urls.length>10)throw new Error('За один раз можно обработать до 10 ссылок.');
  if(!urls.length)throw new Error('Нужна HTTPS-ссылка на ролик Kuaishou, например v.kuaishou.com или kuaishou.com/short-video/…');
  return urls;
}
export function parseImportJob(raw:unknown):ImportJob{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Обработчик вернул неверный ответ.');
  const item=raw as Record<string,unknown>;
  if(typeof item.id!=='string'||!/^[a-zA-Z0-9_-]{20,100}$/.test(item.id)||typeof item.state!=='string'||!['queued','resolving','downloading','ready','error'].includes(item.state)||typeof item.progress!=='number'||!Number.isFinite(item.progress)||typeof item.message!=='string')throw new Error('Обработчик вернул неверный статус.');
  const job:ImportJob={id:item.id,state:item.state as ImportJob['state'],progress:Math.max(0,Math.min(1,item.progress)),message:item.message.slice(0,1000),watermark:'unverified-source'};
  for(const key of ['title','fileName','quality','error'] as const)if(typeof item[key]==='string')job[key]=(item[key] as string).slice(0,1000);
  if(typeof item.bytes==='number'&&Number.isFinite(item.bytes)&&item.bytes>=0)job.bytes=item.bytes;
  if(typeof item.expiresAt==='number'&&Number.isFinite(item.expiresAt))job.expiresAt=item.expiresAt;
  return job;
}
export async function validateVideoBlob(blob:Blob,expected=0):Promise<void>{
  if(blob.size<16||blob.size>MAX_IMPORT_BYTES)throw new Error('Видео пустое, повреждено или больше 250 МБ.');
  if(expected>0&&blob.size!==expected)throw new Error('Видео передано не полностью. Повтори импорт.');
  const bytes=new Uint8Array(await blob.slice(0,32).arrayBuffer());
  const four=(offset:number)=>String.fromCharCode(...bytes.slice(offset,offset+4));
  const box=new DataView(bytes.buffer).getUint32(0,false);
  if(four(4)!=='ftyp'||box<16||box>4096||!['isom','iso2','iso4','iso5','iso6','mp41','mp42','avc1','M4V ','dash'].includes(four(8)))throw new Error('Вместо MP4 получен неподдерживаемый файл. Результат не сохранён.');
}
async function responseError(response:Response):Promise<Error>{
  try{const data=await response.json();if(typeof data.error==='string')return new Error(data.error.slice(0,1000));if(typeof data.message==='string')return new Error(data.message.slice(0,1000));}catch{}
  return new Error(response.status===429?'Сработало ограничение нагрузки. Попробуй позже.':`Обработчик недоступен (${response.status}). Попробуй позже.`);
}
function delay(ms:number,signal:AbortSignal):Promise<void>{return new Promise((resolve,reject)=>{if(signal.aborted){reject(new DOMException('Отменено','AbortError'));return;}const abort=()=>{clearTimeout(timer);reject(new DOMException('Отменено','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);signal.addEventListener('abort',abort,{once:true});});}
/** How the import is getting on, or null when no answer came: another network, the proxy without its service, a computer that has just woken up. */
async function askJob(id:string,signal:AbortSignal):Promise<ImportJob|null>{
  let response:Response,answer:unknown;
  try{
    response=await fetch(IMPORT_API+'/v1/jobs/'+encodeURIComponent(id),{signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),credentials:'omit',cache:'no-store'});
    if(response.ok)answer=await response.json();
  }catch{signal.throwIfAborted();return null;}
  if(response.status>=500)return null;
  if(!response.ok)throw await responseError(response);
  return parseImportJob(answer);
}
/**
 * The answer with the file. After a break `more` requests may follow: the network can be away for some seconds, and the service does not
 * hear of the break and holds the file until its own write has timed out (12 s). It counts only transfers that begin, so asking costs nothing.
 */
async function openJobFile(id:string,signal:AbortSignal,more:number):Promise<Response>{
  for(;;more--){
    const response=await fetch(IMPORT_API+'/v1/jobs/'+encodeURIComponent(id)+'/file',{signal,credentials:'omit',cache:'no-store'}).catch((error:unknown)=>{if(signal.aborted||!more)throw error;return null;});
    if(response?.ok)return response;
    if(response&&(response.status!==404||!more))throw await responseError(response);
    // "Still held" and "gone" are the same 404 here. The question about the job ends with an error when the service no longer knows it.
    if(response)await askJob(id,signal);
    await delay(3000,signal);
  }
}
class IncompleteDownload extends Error {}
async function downloadJobFile(job:ImportJob,signal:AbortSignal,onProgress:(job:ImportJob)=>void):Promise<Blob>{
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await openJobFile(job.id,signal,attempt?8:0);
      const announced=Number(response.headers.get('content-length'))||job.bytes||0;
      if(announced>MAX_IMPORT_BYTES){await response.body?.cancel();throw new Error('Видео больше 250 МБ. Выбери короткий ролик.');}
      const reader=response.body?.getReader();let blob:Blob;
      if(reader){
        const chunks:Uint8Array<ArrayBuffer>[]=[];let bytes=0,complete=false,lastReport=-Infinity;
        try{
          while(true){
            const {value,done}=await reader.read();if(done){complete=true;break;}
            bytes+=value.byteLength;
            if(bytes>MAX_IMPORT_BYTES)throw new Error('Видео больше 250 МБ. Выбери короткий ролик.');
            chunks.push(value as Uint8Array<ArrayBuffer>);
            const now=performance.now();
            if(now-lastReport>=100||bytes===announced){
              lastReport=now;
              onProgress({...job,progress:announced>0 ? .55+.45*Math.min(1,bytes/announced) : .55,message:`Переношу видео на устройство: ${Math.round(bytes/1024**2)} МБ`});
            }
          }
          blob=new Blob(chunks,{type:'video/mp4'});
        }finally{
          if(!complete)await reader.cancel().catch(()=>{});
          reader.releaseLock();
        }
      }else blob=await response.blob();
      if(announced>0&&blob.size!==announced)throw new IncompleteDownload('Видео передано не полностью.');
      await validateVideoBlob(blob,announced);
      return blob;
    }catch(error){
      if(signal.aborted||attempt===1||!(error instanceof TypeError||error instanceof IncompleteDownload))throw error;
      onProgress({...job,progress:.55,message:'Передача видео прервалась. Повторяю получение готового файла…'});
      await delay(1000,signal);
    }
  }
  throw new Error('Не удалось получить файл видео.');
}
/** The clip has arrived, but this browser cannot show it (often HEVC). A stop stays a stop. */
async function getVideoMetadata(file:File,signal:AbortSignal){
  try{return await readVideoMetadata(file,signal);}
  catch{signal.throwIfAborted();throw new Error('Браузер не смог открыть видео этого ролика. Возьми другой ролик или открой сайт в свежем Chrome или Edge на компьютере.');}
}
/** Kuaishou answers the importer without a page both for a wrong link and when it lets no server in. A person can do something about either. */
const plainRefusal=(text:string)=>text==='Ссылка не ведёт на публичную страницу видео.'?'Kuaishou не отдал этот ролик. Проверь ссылку. Если она верная, скачай ролик сам и открой его в редакторе.':text;
export async function importFromKuaishou(url:string,signal:AbortSignal,onProgress:(job:ImportJob)=>void,options:{videoValidation?:'browser'|'caller'}={}):Promise<{file:File;job:ImportJob;metadata?:{duration:number;width:number;height:number}}>{
  if(signal.aborted)throw new DOMException('Отменено','AbortError');
  const controller=new AbortController();let expired=false;
  const cancel=()=>controller.abort();signal.addEventListener('abort',cancel,{once:true});
  let phase:'resolve'|'file'|'verify'='resolve';
  const timeout=()=>{expired=true;controller.abort();};
  let timer=setTimeout(timeout,660000);
  const requestSignal=controller.signal;
  const reportServer=(state:ImportJob)=>onProgress({...state,progress:state.progress*.55});
  let job:ImportJob|null=null;
  try{
    const created=await fetch(IMPORT_API+'/v1/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url}),signal:requestSignal,credentials:'omit'});
    if(!created.ok)throw await responseError(created);
    job=parseImportJob(await created.json());reportServer(job);
    for(let lost=0;job.state!=='ready'&&job.state!=='error';){
      await delay(1200,requestSignal);
      const answer:ImportJob|null=await askJob(job.id,requestSignal);
      // The service works on without the page, so only half a minute of silence ends the import. Questions are counted, not seconds: a computer that sleeps asks none.
      if(answer){job=answer;lost=0;reportServer(job);}
      else if(++lost>=25)throw new TypeError('No answer');
      else if(lost>1)reportServer({...job,message:'Нет связи с сервером импорта. Спрашиваю ещё раз…'});
    }
    if(job.state==='error')throw new Error(plainRefusal(job.error||job.message||'Не удалось получить видео.'));
    phase='file';clearTimeout(timer);timer=setTimeout(timeout,480000);
    const blob=await downloadJobFile(job,requestSignal,onProgress);
    phase='verify';
    const name=(job.fileName||'kuaishou-video.mp4').replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,120);
    const file=new File([blob],name,{type:'video/mp4'});
    // The importer can verify a HEVC/AV1 container without requiring a browser decoder.
    const metadata=options.videoValidation==='caller'?undefined:await getVideoMetadata(file,requestSignal);
    return {file,job,metadata};
  }catch(error){
    if(signal.aborted)throw new DOMException('Отменено','AbortError');
    if(expired)throw new Error(phase==='resolve'?'Источник не передал ролик серверу за 11 минут. Запрос остановлен; можно попробовать позже.':'Передача видео заняла больше восьми минут и остановлена. Неполный файл не сохранён.');
    if(error instanceof TypeError||error instanceof IncompleteDownload)throw new Error(phase==='file'?'Сервер получил ролик, но передача файла оборвалась даже после повторного подключения. Неполный файл не сохранён.':phase==='verify'?'Файл получен, но браузер не смог проверить видео. Попробуй открыть его в другом браузере.':'Не удалось связаться с сервером импорта. Попробуй повторить запрос; монтажёр работает локально.');
    throw error;
  }finally{
    clearTimeout(timer);signal.removeEventListener('abort',cancel);controller.abort();
    if(job)void fetch(IMPORT_API+'/v1/jobs/'+encodeURIComponent(job.id),{method:'DELETE',credentials:'omit',keepalive:true,signal:AbortSignal.timeout(10000)}).catch(()=>{});
  }
}

/**
 * Reads a file of known size. The network gives some of these files at a few dozen kilobytes a second per connection
 * and others at full speed. When the rest would take long, helpers fetch it in parts from the end. The first connection
 * reads on to the end all the same: a part that no helper gets still comes with it. When it breaks itself, the helpers
 * finish the file. If parts are not supported, the first connection simply goes on alone.
 */
export async function readInParts(url:string,response:Response,total:number,signal:AbortSignal,grown:(bytes:number)=>void,{part=1024**2,helpers=5,glance=1500,/** Bytes a second. */slow=1024**2,/** Seconds. */patience=8,/** Ms before a failed part is asked for again, longer every time. */rest=500,/** Ms without a byte after which a helper counts as broken. */silence=8000}={}):Promise<Uint8Array<ArrayBuffer>>{
  const data=new Uint8Array(total),FREE=0,TAKEN=1,READY=2,parts=new Uint8Array(Math.ceil(total/part)),filled=new Uint32Array(parts.length);
  const over=new AbortController(),running=AbortSignal.any([signal,over.signal]),reader=response.body!.getReader();
  let have=0,came=0,seen=0,busy=0,idle=0,wait=10,alone=true,first=true,able=true,parted=false,cause:unknown,finish=()=>{},fail=(_reason:unknown)=>{};
  const complete=new Promise<void>((resolve,reject)=>{finish=resolve;fail=reject;});
  // A part may come twice, from a helper and from the first connection, but it counts once.
  const write=(at:number,bytes:Uint8Array)=>{
    data.set(bytes,at);came+=bytes.length;
    for(let i=Math.floor(at/part);i*part<at+bytes.length;i++){const more=Math.min((i+1)*part,at+bytes.length)-i*part-filled[i];if(more>0){filled[i]+=more;have+=more;}}
    grown(have);
  };
  const ready=(i:number)=>{parts[i]=READY;if(parts.every(state=>state===READY))finish();};
  // A TypeError means the network: whoever asked for the clip must not take it for a bad one.
  const settle=()=>{if(!first&&!busy)fail(cause instanceof TypeError?cause:new Error('Kuaishou не отдал файл целиком. Попробуй ещё раз.'));};
  async function help(){
    // With the default pauses 11.5 seconds of trying: `downloadClip` takes 15 seconds of silence for a bad clip, a lost network must be told before.
    for(let faults=0;faults<6&&able&&!running.aborted;){
      const i=parts.lastIndexOf(FREE),from=i*part,to=Math.min(total,from+part),still=new AbortController();let at=from,timer:ReturnType<typeof setTimeout>|undefined;
      if(i<0)return;
      parts[i]=TAKEN;
      // Without this a helper that hangs would hold its part until the slow first connection comes there.
      const silent=new Promise<never>((_,reject)=>still.signal.addEventListener('abort',()=>reject(still.signal.reason),{once:true}));silent.catch(()=>{});
      const next=<T,>(answer:Promise<T>)=>{clearTimeout(timer);timer=setTimeout(()=>still.abort(new Error('Часть молчит.')),silence);return Promise.race([answer,silent]);};
      try{
        const piece=await next(fetch(url,{headers:{Range:`bytes=${from}-${to-1}`},signal:AbortSignal.any([running,still.signal]),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'}));
        if(piece.status!==206||!piece.body){
          void piece.body?.cancel().catch(()=>{});
          // The whole file instead of a part: this server knows no parts, unless it has given one. A refusal is asked again only once.
          if(piece.ok&&!parted)able=false;else if(piece.status<500)faults+=2;
          throw new Error('Без частей.');
        }
        able=parted=true;
        const stream=piece.body.getReader();
        for(let step=await next(stream.read());!step.done;step=await next(stream.read())){
          // The first connection was quicker.
          if(parts[i]===READY){void stream.cancel().catch(()=>{});break;}
          if(at+step.value.length>to)throw new Error('Лишние данные.');
          write(at,step.value);at+=step.value.length;
        }
        if(at<to&&parts[i]!==READY)throw new Error('Часть не дошла.');
        ready(i);faults=0;wait=10;
      }catch(error){
        if(able)cause=error;
        if(parts[i]===TAKEN)parts[i]=FREE;
        still.abort(new Error('Часть не дошла.'));
        if(++faults<6&&able)await delay(rest*Math.min(8,2**(faults-1)),running).catch(()=>{});
      }finally{clearTimeout(timer);}
    }
  }
  const hire=()=>{while(able&&busy<helpers&&!running.aborted&&parts.includes(FREE)){busy++;void help().finally(()=>{busy--;settle();});}};
  const watch=setInterval(()=>{
    const speed=(came-seen)/glance*1000;seen=came;
    if(alone){if(speed<slow&&(total-have)/Math.max(1,speed)>patience){alone=false;hire();}}
    // All helpers have given up and the first connection crawls on alone. Others are asked for again, more and more seldom.
    else if(!busy&&++idle>=wait){idle=0;wait*=2;hire();}
  },glance);
  async function lead(){
    let front=0;const here=()=>Math.floor(front/part);
    try{
      for(let step=await reader.read();!step.done&&front<total;step=await reader.read()){
        const before=here(),bytes=step.value.subarray(0,total-front);
        write(front,bytes);front+=bytes.length;
        for(let i=before;i<(front===total?parts.length:here());i++)ready(i);
      }
    }catch(error){cause=error;/* The helpers bring the rest. */}
    first=false;hire();settle();
  }
  signal.addEventListener('abort',()=>fail(signal.reason),{once:true,signal:over.signal});
  try{
    signal.throwIfAborted();void lead();await complete;
    signal.throwIfAborted();
    return data;
  }finally{clearInterval(watch);over.abort();await reader.cancel().catch(()=>{});}
}
async function downloadPreview(url:string,name:string,signal:AbortSignal,report:(message:string,progress?:number)=>void):Promise<File>{
  const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
  const announced=Number(response.headers.get('content-length'))||0;
  if(!response.ok||!response.body||announced>MAX_IMPORT_BYTES){await response.body?.cancel();throw new Error('Kuaishou больше не отдаёт этот ролик. Выбери следующий.');}
  const chunks:Uint8Array<ArrayBuffer>[]=[],size=(bytes:number)=>Math.round(bytes/1024**2);
  if(announced)chunks.push(await readInParts(url,response,announced,signal,bytes=>report(`Загружаю ролик: ${size(bytes)} из ${Math.max(1,size(announced))} МБ`,bytes/announced)));
  else{
    const reader=response.body.getReader();let bytes=0;
    try{
      for(let part=await reader.read();!part.done;part=await reader.read()){
        chunks.push(part.value as Uint8Array<ArrayBuffer>);bytes+=part.value.byteLength;
        if(bytes>MAX_IMPORT_BYTES)throw new Error('Видео больше 250 МБ. Выбери короткий ролик.');
        report(`Загружаю ролик: ${size(bytes)} МБ`);
      }
    }finally{await reader.cancel().catch(()=>{});}
  }
  const blob=new Blob(chunks,{type:'video/mp4'});
  await validateVideoBlob(blob,announced);
  return new File([blob],name,{type:'video/mp4'});
}
const clipFileName=(url:string)=>`kuaishou-${/3x[a-z0-9]{13}/.exec(url)?.[0]??Date.now().toString(36)}.mp4`;
/**
 * The automatic edit takes the public file only: when it fails, the next clip is a better use of time than the importer's queue.
 * A slow connection may take its time while the file keeps coming; one that stands still for `quiet` ms is dropped.
 * An hour is enough for the largest file at 70 KB a second, so a trickle cannot hold the whole night.
 */
export function downloadClip(item:{url:string;preview:string},signal:AbortSignal,report:(message:string,progress?:number)=>void,quiet=15_000):Promise<File>{
  const still=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  const wait=()=>{clearTimeout(timer);timer=setTimeout(()=>still.abort(new Error('Ролик перестал скачиваться.')),quiet);};
  wait();
  return downloadPreview(item.preview,clipFileName(item.url),AbortSignal.any([signal,still.signal,AbortSignal.timeout(3_600_000)]),(message,progress)=>{wait();report(message,progress);}).finally(()=>clearTimeout(timer));
}
const HEAD_START=20_000,QUIET=15_000;
/**
 * One button of the feed. The importer fetches the same public file the feed is playing, only later and
 * a dozen times an hour at most. So the browser goes first: what was already watched comes from its cache
 * at once. The importer joins when that fails or takes long, and the first complete file wins.
 */
export async function importClip(item:{url:string;preview?:string},signal:AbortSignal,report:(message:string,canStop:boolean,progress?:number)=>void):Promise<{file:File;duration:number}>{
  const race=new AbortController(),running=AbortSignal.any([signal,race.signal]),still=new AbortController();
  let ahead=0,alone=false,timer:ReturnType<typeof setTimeout>|undefined,silence:ReturnType<typeof setTimeout>|undefined;
  // A public file that stands still leaves the screen to the importer. It may go on at any time, so it is given up only after the importer has refused.
  const wait=()=>{clearTimeout(silence);silence=setTimeout(()=>{ahead=0;if(alone)still.abort(new Error('Ролик перестал скачиваться. Попробуй ещё раз.'));},QUIET);};
  const show=(message:string,progress?:number)=>{if(!running.aborted&&(progress??0)>=ahead){ahead=progress??0;report(message,true,progress);}};
  const server=async()=>{
    const {file,metadata}=await importFromKuaishou(item.url,running,job=>show(`${job.message} · ${Math.round(job.progress*100)}%`,job.progress));
    return {file,duration:metadata!.duration};
  };
  const copy=async(preview:string)=>{
    wait();
    const file=await downloadPreview(preview,clipFileName(item.url),AbortSignal.any([running,still.signal]),(message,progress)=>{wait();show(message,progress);});
    return {file,duration:(await getVideoMetadata(file,running)).duration};
  };
  try{
    if(!item.preview)return await server();
    const first=copy(item.preview),late=new Promise<void>(resolve=>{
      timer=setTimeout(resolve,HEAD_START);
      first.catch(()=>{ahead=0;resolve();});
    });
    return await Promise.any([first,late.then(()=>{running.throwIfAborted();return server();}).catch(error=>{alone=true;wait();throw error;})]);
  }catch(error){
    if(signal.aborted)throw new DOMException('Отменено','AbortError');
    if(!(error instanceof AggregateError))throw error;
    // A plain network failure says less than the answer of the importer.
    const [direct,importer]=error.errors;
    throw direct instanceof TypeError?importer:direct;
  }finally{clearTimeout(timer);clearTimeout(silence);race.abort();}
}
