import {mkdir,cp,copyFile,writeFile,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
await mkdir(root+'public/ffmpeg/core',{recursive:true});
await mkdir(root+'public/ffmpeg/ffmpeg',{recursive:true});
await cp(root+'node_modules/@ffmpeg/ffmpeg/dist/esm',root+'public/ffmpeg/ffmpeg',{recursive:true,filter:source=>!source.endsWith('.map')&&!source.endsWith('.d.ts')});
for(const file of ['ffmpeg-core.js','ffmpeg-core.wasm'])await copyFile(root+'node_modules/@ffmpeg/core/dist/esm/'+file,root+'public/ffmpeg/core/'+file);
await mkdir(root+'public/licenses',{recursive:true});
for(const [pkg,target] of [['react','react-MIT.txt'],['react-dom','react-dom-MIT.txt'],['scheduler','scheduler-MIT.txt']])await copyFile(root+'node_modules/'+pkg+'/LICENSE',root+'public/licenses/'+target);
for(const [file,url] of [
  ['ffmpeg-wrapper-MIT.txt','https://raw.githubusercontent.com/ffmpegwasm/ffmpeg.wasm/v12.15/LICENSE'],
  ['ffmpeg-core-GPL-2.0.txt','https://raw.githubusercontent.com/FFmpeg/FFmpeg/n5.1.4/COPYING.GPLv2'],
]){
  try{await access(root+'public/licenses/'+file);}catch{
    const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new Error('Could not vendor required license: '+file);
    await writeFile(root+'public/licenses/'+file,await response.text());
  }
}
console.log('Vendored single-thread FFmpeg and third-party licenses. Runtime needs no CDN or API key.');
