// A build without the models, and which modules weigh how much in which chunk.
import {build} from 'vite';import {gzipSync} from 'node:zlib';import {writeFileSync,mkdirSync} from 'node:fs';
const r=await build({logLevel:'warn'}),out=(Array.isArray(r)?r:[r]).flatMap(x=>x.output),rows=[];
for(const c of out){const text=c.type==='chunk'?c.code:c.source;rows.push({file:c.fileName,raw:text.length,gzip:gzipSync(text).length,entry:!!c.isEntry,imports:c.imports,dynamic:c.dynamicImports,
  modules:c.modules&&Object.entries(c.modules).map(([id,m])=>[id.replace(/^.*?\/(before|after)\//,''),m.renderedLength]).filter(m=>m[1]>1500).sort((a,b)=>b[1]-a[1])});}
rows.sort((a,b)=>b.gzip-a.gzip);console.log(process.cwd().split('/').pop());
for(const r of rows.slice(0,30))console.log(String(r.gzip).padStart(8),String(r.raw).padStart(8),r.file,r.entry?'ENTRY':'');
mkdirSync('../out',{recursive:true});writeFileSync('../out/modules-'+process.cwd().split('/').pop()+'.json',JSON.stringify(rows));
