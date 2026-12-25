import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,stat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
const root=fileURLToPath(new URL('./dist/',import.meta.url)),prefix='/hitori-cut/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8'};
const server=http.createServer(async(req,res)=>{
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end();return;}
  try{
    const route=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(route==='/'){res.writeHead(302,{Location:prefix});res.end();return;}
    if(!route.startsWith(prefix)){res.writeHead(404);res.end();return;}
    const relative=route.slice(prefix.length)||'index.html';
    const file=path.resolve(root,relative);
    if(!file.startsWith(root)||!(await stat(file)).isFile()){res.writeHead(404);res.end();return;}
    const data=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:data);
  }catch{res.writeHead(404);res.end();}
});
server.listen(8789,'127.0.0.1',()=>{const url='http://127.0.0.1:8789/hitori-cut/';console.log('HITORI CUT: '+url+'\nKeep this terminal open. Ctrl+C to stop.');if(process.platform==='win32'&&!process.argv.includes('--no-open'))spawn('cmd.exe',['/c','start','',url],{windowsHide:true});});
