// Run on an exported synthetic fixture: a 6s blue/red/green video with red [2,4) removed,
// and four 2s tones, either uncut or with its second tone removed. Verify decoded MP4, not editor state.
(async()=>{
 const v=document.querySelector('#montage-output video');const blob=await(await fetch(v.src)).arrayBuffer();const ac=new AudioContext();
 const audio=await ac.decodeAudioData(blob);await ac.close();const x=audio.getChannelData(0),fs=audio.sampleRate;
 const expected=audio.duration>7?[400,650,900,1200]:[400,900,1200];if(Math.abs(v.duration-expected.length*2)>.1)throw Error('Wrong length: '+v.duration);
 const tones=expected.map((_,i)=>{const p=Math.floor((i*2+.7)*fs),n=Math.round(.12*fs);return [400,650,900,1200].map(f=>{let re=0,im=0;for(let j=0;j<n;j++){const t=j*2*Math.PI*f/fs;re+=x[p+j]*Math.cos(t);im+=x[p+j]*Math.sin(t)}return [f,Math.hypot(re,im)/n]}).sort((a,b)=>b[1]-a[1])[0]});
 if(tones.some(([f,amp],i)=>f!==expected[i]||amp<.005))throw Error('Unexpected soundtrack '+JSON.stringify(tones));
 const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d',{willReadFrequently:true});const colors=[];
 for(const t of [.6,2.6,v.duration-.3]){await new Promise(r=>{v.addEventListener('seeked',r,{once:true});v.currentTime=t});ctx.drawImage(v,0,0,1,1);const [r,g,b]=ctx.getImageData(0,0,1,1).data;colors.push(r>g&&r>b?'red':g>b?'green':'blue')}
 if(colors.join()!=='blue,green,green')throw Error('Unexpected picture '+colors);
 return {seconds:v.duration,tones:tones.map(t=>t[0]),colors};
})()
