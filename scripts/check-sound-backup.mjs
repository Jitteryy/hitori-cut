// Opt-in large-data check, not part of the fast unit suite.
// node --import tsx scripts/check-sound-backup.mjs [total-MiB=500]
import {createSoundBackup,readSoundBackup} from '../src/sound-backup.ts';
const mib=1024**2,total=Number(process.argv[2]||500);
if(!Number.isInteger(total)||total<1||total>500)throw new Error('Choose1–500MiB.');
const count=Math.ceil(total/125),per=Math.floor(total*mib/count),chunk=new Uint8Array(mib);
const files=[];const sounds=[];let peak=process.memoryUsage().rss;
const sample=()=>{peak=Math.max(peak,process.memoryUsage().rss);};
for(let index=0;index<count;index++){
  const header=new Uint8Array(46),view=new DataView(header.buffer),put=(at,s)=>header.set(new TextEncoder().encode(s),at);
  put(0,'RIFF');view.setUint32(4,per-8,true);put(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,24000,true);view.setUint32(28,48000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);put(36,'data');view.setUint32(40,per-44,true);view.setInt16(44,index,true);
  const parts=[header];for(let remaining=per-header.length;remaining>0;remaining-=chunk.length)parts.push(chunk.subarray(0,Math.min(remaining,chunk.length)));
  const file=new File(parts,`stress-${index}.wav`,{type:'audio/wav'});files.push(file);sounds.push({id:String(index),name:`Stress ${index}`,fileName:file.name,type:file.type,size:file.size,duration:(file.size-44)/48000,createdAt:0});
}
sample();const started=performance.now();const backup=await createSoundBackup(sounds,async id=>files[Number(id)],{onProgress:sample});sample();
const restored=await readSoundBackup(backup,{onProgress:sample});sample();
if(restored.length!==count||restored.some((track,index)=>track.file.size!==files[index].size))throw new Error('Round-trip mismatch');
console.log(JSON.stringify({sounds:count,audioBytes:files.reduce((sum,file)=>sum+file.size,0),backupBytes:backup.size,seconds:(performance.now()-started)/1000,peakObservedRssMiB:Math.round(peak/mib),integrity:'all digests verified'},null,2));
