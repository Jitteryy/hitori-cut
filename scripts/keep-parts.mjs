// node scripts/keep-parts.mjs <address of the site>: after the build, puts the scripts of the builds before it beside the new ones.
// A tab that is open while the site gets its next build loads some of its parts only when it needs them, a long video after an hour. Their names change with
// every build, and the old ones were gone at once: the video broke off. Now they stay for two days. They are not in the list of the offline copy, which is written before.
// Whatever goes wrong here costs only an old part, never the new build.
import {readdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
const site=process.argv[2],now=Number(process.env.KEEP_NOW)||Date.now(),STAY=48*3600_000,MOST=120e6,LIST='earlier-parts.json';
const PART=/^[\w.-]+\.(?:js|css|wasm|json|woff2|png|webp|svg|ogg)$/;
const ask=async file=>{
  for(let left=3;;left--)try{
    const answer=await fetch(new URL(file,site),{cache:'no-store',signal:AbortSignal.timeout(20_000)});
    // A server may answer with its front page instead of saying that a file is gone.
    if(answer.status===404||answer.ok&&!file.endsWith('.html')&&/text\/html/.test(answer.headers.get('content-type')??''))return null;
    if(answer.ok)return Buffer.from(await answer.arrayBuffer());
    throw new Error(String(answer.status));
  }catch(error){if(left<=1)throw error;await new Promise(done=>setTimeout(done,2000));}
};
const own=(await readdir('dist/assets')).sort(),here=new Set(own),wanted=files=>[...new Set(files)].filter(file=>typeof file==='string'&&PART.test(file));
let builds=[];
try{
  const read=text=>{try{return JSON.parse(text);}catch{return [];}};
  const [list,worker]=await Promise.all([ask(LIST+'?at='+now),ask('sw.js?at='+now)]),known=read(list?.toString('utf8')??'[]');
  // The build that is on the site now is replaced now. Its worker names all its files.
  const live=wanted([...(worker?.toString('utf8')??'').matchAll(/assets\/([\w.-]+)/g)].map(found=>found[1]));
  builds=[{until:now+STAY,files:live},...(Array.isArray(known)?known:[]).filter(build=>build?.until>now&&Array.isArray(build.files)).map(build=>({until:Math.min(build.until,now+STAY),files:wanted(build.files)}))];
}catch(error){console.log('The builds before this one are not known:',String(error));}
let bytes=0,kept=0;const later=[];
// The newest first: when there are too many, the oldest go.
for(const {until,files} of builds){
  const mine=[],missing=files.filter(file=>!here.has(file));
  const got=await Promise.all(missing.map(file=>ask('assets/'+file).catch(()=>null)));
  if(bytes+got.reduce((sum,body)=>sum+(body?.length??0),0)>MOST)break;
  for(const [i,body] of got.entries())if(body){await writeFile(path.join('dist/assets',missing[i]),body);here.add(missing[i]);mine.push(missing[i]);bytes+=body.length;kept++;}
  if(mine.length)later.push({until,files:mine});
}
await writeFile(path.join('dist',LIST),JSON.stringify(later));
console.log(`Parts of earlier builds: ${kept} files of ${later.length} builds, ${(bytes/1e6).toFixed(1)} MB, beside ${own.length} new ones`);
