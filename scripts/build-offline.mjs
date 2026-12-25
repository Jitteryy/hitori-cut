import {readdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=path.resolve('dist');
async function walk(dir){const out=[];for(const entry of await readdir(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())out.push(...await walk(file));else if(entry.name!=='sw.js')out.push(file);}return out;}
const files=(await walk(root)).sort();
const hash=createHash('sha256'),sums=new Map(),parts=new Map();
for(const file of files){
  const bytes=await readFile(file),url=path.relative(root,file).split(path.sep).map(encodeURIComponent).join('/');hash.update(bytes);sums.set(url,createHash('sha256').update(bytes).digest('base64'));
  // The scripts and styles that a page asks for. Their names change with their content.
  if(url.endsWith('.html'))parts.set(url,[...new Set(bytes.toString('utf8').match(/assets\/[\w.-]+/g))]);
}
const version='hitori-cut-'+hash.digest('hex').slice(0,14);
const base='/hitori-cut/';
// The recorded narrator, the free music and the network of the covers are over twenty megabytes and serve only the long video: they are kept when they are used for the first time.
const LATER=['narrator/','music/','models/cutout-'];
const list=[[base,sums.get('index.html'),parts.get('index.html')],...[...sums].filter(([url])=>!LATER.some(folder=>url.startsWith(folder))).map(([url,sum])=>[base+url,sum,parts.get(url)])];
const sw=`const CACHE=${JSON.stringify(version)}, LATER='hitori-cut-later', FOLDERS=${JSON.stringify(LATER.map(folder=>base+folder))}, FILES=${JSON.stringify(list)}, PAGE=${JSON.stringify([base,base+'index.html'])};
const others=async()=>(await caches.keys()).filter(key=>/^hitori-cut-[0-9a-f]{14}$/.test(key)&&key!==CACHE);
// A file that the disk cannot read any more is not the same: it is loaded again.
const same=async(file,sum)=>{try{return !!file&&btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))))===sum;}catch{return false;}};
// The site may get its next build while this one is being saved, and a copy of two builds opens as an empty page without a connection. A page only has to ask for the parts of this build: some antivirus programs write into every page.
const whole=async(file,sum,parts)=>{if(await same(file.clone(),sum))return true;if(!parts)return false;const page=await file.clone().text();return parts.every(part=>page.includes(part));};
// The worker answers from its own copy first, so an earlier copy is only asked for files that the own one does not have.
// These stay as long as a tab is open that was open when the copy was replaced; the rest goes. Never take a file from an open editing session here.
async function tidy(){
  // A copy that is being saved right now looks like an earlier one. Its own turn follows.
  if(self.registration.installing)return;
  const files=await (await caches.open(CACHE)).keys(),open=(await self.clients.matchAll({type:'window',includeUncontrolled:true})).map(tab=>tab.id);
  for(const key of await others()){
    const copy=await caches.open(key),note=await copy.match('tabs'),tabs=note?await note.json():open;
    if(!tabs.some(id=>open.includes(id))){await caches.delete(key);continue;}
    if(!note)await copy.put('tabs',new Response(JSON.stringify(tabs)));
    await Promise.all(files.map(file=>copy.delete(file)));
  }
}
// A file that is saved already is not loaded again, neither after an installation that broke off (the browser ends every one after five minutes) nor after an update: but only with exactly the content of this build, so two builds never mix.
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE),earlier=await Promise.all((await others()).reverse().map(key=>caches.open(key)));let done=0;await cache.delete('tabs');
  // Every build once left a whole copy behind, and a full disk took no further file. What several copies have under a name with a version in it is needed once: the worker of the open tabs looks for it in all of them.
  const seen=new Set();for(const copy of earlier)for(const {url} of await copy.keys())if(url.includes('/hitori-cut/assets/')||url.includes('/hitori-cut/models/')){if(seen.has(url))await copy.delete(url);else seen.add(url);}
  for(const [url,sum,parts] of FILES){
    if(!await same(await cache.match(url),sum)){
      let file,from;for(const copy of earlier)if(await same(await copy.match(url),sum)){file=await copy.match(url);from=copy;break;}
      if(!file){file=await fetch(new Request(url,{cache:'reload'}));if(!file.ok||!await whole(file,sum,parts))throw new Error('Offline asset failed');}await cache.put(url,file);
      // The file moves instead of being doubled: a nearly full disk has no room for a second copy, and then no update would ever go through. The worker of the open tabs looks for files in all copies, only for the page itself in its own.
      if(from&&!PAGE.includes(url))await from.delete(url);
    }
    done++;const clients=await self.clients.matchAll({includeUncontrolled:true});clients.forEach(client=>client.postMessage({type:'offline-progress',done,total:FILES.length}));
  }
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{await self.clients.claim();await tidy();})()));
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==location.origin||!url.pathname.startsWith('/hitori-cut/'))return;event.respondWith((async()=>{const cache=await caches.open(CACHE);if(event.request.mode==='navigate'){try{const response=await fetch(event.request);if(response.ok)return response;}catch{}return await cache.match('/hitori-cut/index.html')||Response.error();}const current=await cache.match(event.request,{ignoreSearch:true});if(current)return current;for(const key of await caches.keys()){if(key.startsWith('hitori-cut-')&&key!==CACHE){const old=await (await caches.open(key)).match(event.request,{ignoreSearch:true});if(old)return old;}}if(!FOLDERS.some(folder=>url.pathname.startsWith(folder)))return fetch(event.request);const response=await fetch(event.request);if(response.status===200){const later=await caches.open(LATER),kept=response.clone();event.waitUntil(later.put(url.pathname,kept).catch(()=>{}));}return response;})());});
self.addEventListener('message',event=>{if(event.data?.type==='offline-status')event.ports[0]?.postMessage({ready:true,version:CACHE});});
`;
await writeFile(path.join(root,'sw.js'),sw);
console.log(`Offline bundle: ${list.length} files, ${version}`);
