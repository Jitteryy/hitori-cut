// A page that is open while a new version comes out goes on for hours and still asks for the scripts and voice files it was built with: their names
// change with every version, and GitHub would throw the old ones away. So a new version takes those of the last days along. Never breaks a build.
import {mkdir,readdir,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const FOLDERS=['assets','narrator'],NAME=/^(?:assets|narrator)\/[\w.-]+$/,DAY=86_400_000,LIST='files.json';
/** `files.json` says until when every file was part of the site. The first time there is none, but the offline copy has a list. */
async function earlier(site,get,now){
  const list=await get(site+LIST,{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
  if(list?.files)return Object.entries(list.files).filter(([name,at])=>NAME.test(name)&&Number.isFinite(at));
  const text=await get(site+'sw.js',{cache:'no-store'}).then(r=>r.ok?r.text():'').catch(()=>''),base=new URL(site).pathname;
  return [...new Set([...text.matchAll(/"([^"]+)"/g)].map(m=>m[1]).filter(url=>url.startsWith(base)).map(url=>url.slice(base.length)))].filter(name=>NAME.test(name)).map(name=>[name,now]);
}
export async function keepOldFiles({root,site,now=Date.now(),days=3,most=150*1024**2,get=fetch}){
  const own=new Set();
  for(const folder of FOLDERS)for(const name of await readdir(path.join(root,folder)).catch(()=>[]))if((await stat(path.join(root,folder,name))).isFile())own.add(`${folder}/${name}`);
  const files=Object.fromEntries([...own].map(name=>[name,now])),queue=(await earlier(site,get,now)).filter(([name,at])=>!own.has(name)&&now-at<days*DAY).sort((a,b)=>b[1]-a[1]);
  let bytes=0,kept=0;
  const work=async()=>{for(let next=queue.shift();next&&bytes<most;next=queue.shift()){
    const [name,at]=next;
    try{
      const answer=await get(site+name,{signal:AbortSignal.timeout(30_000)});if(!answer.ok)continue;
      const data=new Uint8Array(await answer.arrayBuffer());if(bytes+data.length>most)continue;
      bytes+=data.length;await mkdir(path.join(root,path.dirname(name)),{recursive:true});await writeFile(path.join(root,name),data);files[name]=at;kept++;
    }catch{/* One file less. */}
  }};
  await Promise.all(Array.from({length:8},work));
  await writeFile(path.join(root,LIST),JSON.stringify({files}));
  return {kept,bytes};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {kept,bytes}=await keepOldFiles({root:path.resolve('dist'),site:process.argv[2]??'https://jitteryy.github.io/hitori-cut/'});
  console.log(`Files of earlier versions: ${kept}, ${(bytes/1024**2).toFixed(1)} MB`);
}
