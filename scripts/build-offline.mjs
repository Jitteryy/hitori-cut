import {readdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=path.resolve('dist');
async function walk(dir){const out=[];for(const entry of await readdir(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())out.push(...await walk(file));else if(entry.name!=='sw.js')out.push(file);}return out;}
const files=(await walk(root)).sort();
const hash=createHash('sha256');for(const file of files)hash.update(await readFile(file));
const version='hitori-cut-'+hash.digest('hex').slice(0,14);
const base='/hitori-cut/';
// The recorded narrator, the free music and the network of the covers are over twenty megabytes and serve only the long video: they are kept when they are used for the first time. A film asks for parts of the narrator's files; here it gets the whole file, so that the next film finds it.
const LATER=['narrator/','music/','models/cutout-'];
const urls=[base,...files.map(file=>path.relative(root,file).split(path.sep).map(encodeURIComponent).join('/')).filter(url=>!LATER.some(folder=>url.startsWith(folder))).map(url=>base+url)];
const sw=`const CACHE=${JSON.stringify(version)}, LATER='hitori-cut-later', FOLDERS=${JSON.stringify(LATER.map(folder=>base+folder))}, URLS=${JSON.stringify(urls)};
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);let done=0;for(const url of URLS){const response=await fetch(new Request(url,{cache:'reload'}));if(!response.ok)throw new Error('Offline asset failed');await cache.put(url,response);done++;const clients=await self.clients.matchAll({includeUncontrolled:true});clients.forEach(client=>client.postMessage({type:'offline-progress',done,total:URLS.length}));}await self.skipWaiting();})()));
// Keep older app assets for tabs still running an earlier build. Browser/site-data
// cleanup can evict these copies; never invalidate an open editing session here.
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==location.origin||!url.pathname.startsWith('/hitori-cut/'))return;event.respondWith((async()=>{const cache=await caches.open(CACHE);if(event.request.mode==='navigate'){try{const response=await fetch(event.request);if(response.ok)return response;}catch{}return await cache.match('/hitori-cut/index.html')||Response.error();}const current=await cache.match(event.request,{ignoreSearch:true});if(current)return current;for(const key of await caches.keys()){if(key.startsWith('hitori-cut-')&&key!==CACHE){const old=await (await caches.open(key)).match(event.request,{ignoreSearch:true});if(old)return old;}}if(!FOLDERS.some(folder=>url.pathname.startsWith(folder)))return fetch(event.request);const response=await fetch(event.request.headers?.get('range')?url.href:event.request);if(response.status===200){const later=await caches.open(LATER),kept=response.clone();event.waitUntil(later.put(url.pathname,kept).catch(()=>{}));}return response;})());});
self.addEventListener('message',event=>{if(event.data?.type==='offline-status')event.ports[0]?.postMessage({ready:true,version:CACHE});});
`;
await writeFile(path.join(root,'sw.js'),sw);
console.log(`Offline bundle: ${urls.length} files, ${version}`);
