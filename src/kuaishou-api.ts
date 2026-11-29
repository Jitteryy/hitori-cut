import {IMPORT_API} from './import-contracts';
import type {ImportJob} from './import-contracts';
import {getVideoMetadata} from './analyze';
const SHARE_HOSTS=new Set(['www.kuaishou.com','kuaishou.com','v.kuaishou.com','m.gifshow.com','v.m.chenzhongtech.com']);
export const MAX_IMPORT_BYTES=250*1024**2;
export function extractKuaishouLinks(text:string):string[]{
  if(text.length>20000)throw new Error('Слишком длинный текст. Вставь до 10 ссылок.');
  const candidates=text.match(/https?:\/\/[^\s<>"'，。！？；）)\]}【】《》「」『』“”‘’]+/gi)||[];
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
export async function importFromKuaishou(url:string,signal:AbortSignal,onProgress:(job:ImportJob)=>void,options:{videoValidation?:'browser'|'encoder'}={}):Promise<{file:File;job:ImportJob;metadata?:{duration:number;width:number;height:number}}>{
  if(signal.aborted)throw new DOMException('Отменено','AbortError');
  const controller=new AbortController();let expired=false;
  const cancel=()=>controller.abort();signal.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(()=>{expired=true;controller.abort();},180000);
  const requestSignal=controller.signal;
  let job:ImportJob|null=null;
  try{
    const created=await fetch(IMPORT_API+'/v1/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url}),signal:requestSignal,credentials:'omit'});
    if(!created.ok)throw await responseError(created);
    job=parseImportJob(await created.json());onProgress(job);
    while(job.state!=='ready'&&job.state!=='error'){
      await delay(1200,requestSignal);
      const response=await fetch(IMPORT_API+'/v1/jobs/'+encodeURIComponent(job.id),{signal:requestSignal,credentials:'omit',cache:'no-store'});
      if(!response.ok)throw await responseError(response);
      job=parseImportJob(await response.json());onProgress(job);
    }
    if(job.state==='error')throw new Error(job.error||job.message||'Не удалось получить видео.');
    const response=await fetch(IMPORT_API+'/v1/jobs/'+encodeURIComponent(job.id)+'/file',{signal:requestSignal,credentials:'omit',cache:'no-store'});
    if(!response.ok)throw await responseError(response);
    const announced=Number(response.headers.get('content-length'))||job.bytes||0;
    if(announced>MAX_IMPORT_BYTES)throw new Error('Видео больше 250 МБ. Выбери короткий ролик.');
    const reader=response.body?.getReader();let blob:Blob;
    if(reader){
      const chunks:Uint8Array<ArrayBuffer>[]=[];let bytes=0;
      while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_IMPORT_BYTES){await reader.cancel();throw new Error('Видео больше 250 МБ. Выбери короткий ролик.');}chunks.push(value as Uint8Array<ArrayBuffer>);onProgress({...job,progress:announced?Math.min(1,bytes/announced):0,message:`Переношу видео на устройство: ${Math.round(bytes/1024**2)} МБ`});}
      blob=new Blob(chunks,{type:'video/mp4'});
    }else blob=await response.blob();
    await validateVideoBlob(blob,announced);
    const name=(job.fileName||'kuaishou-video.mp4').replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,120);
    const file=new File([blob],name,{type:'video/mp4'});
    // HEVC/AV1 originals may be valid but not playable by this browser. In HD mode
    // the caller's FFmpeg probe must validate and convert them before reporting success.
    const metadata=options.videoValidation==='encoder'?undefined:await getVideoMetadata(file,requestSignal);
    return {file,job,metadata};
  }catch(error){
    if(signal.aborted)throw new DOMException('Отменено','AbortError');
    if(expired)throw new Error('Загрузка заняла больше трёх минут. Попробуй повторить позже.');
    if(error instanceof TypeError)throw new Error('Нет соединения с обработчиком ссылок. Проверь интернет; сам монтажёр продолжает работать локально.');
    throw error;
  }finally{
    clearTimeout(timer);signal.removeEventListener('abort',cancel);controller.abort();
    if(job)void fetch(IMPORT_API+'/v1/jobs/'+encodeURIComponent(job.id),{method:'DELETE',credentials:'omit',keepalive:true,signal:AbortSignal.timeout(10000)}).catch(()=>{});
  }
}
