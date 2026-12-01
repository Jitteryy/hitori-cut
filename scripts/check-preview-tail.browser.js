// Run after cutting the end of a picture while a longer, continuous voice track is attached.
// The transport must automatically play through the remaining audio over a decoded frame.
(async()=>{
 const video=document.querySelector('.preview-stage video'),audio=document.querySelector('#edit-panel .preview-panel audio');
 const transport=document.querySelector('.montage-transport input');
 if(!video||!audio||!transport)throw Error('Missing monitor or soundtrack');
 const end=Number(transport.max),remaining=end-Number(transport.value);
 if(remaining<.3||remaining>20)throw Error('Run with a short audible tail');
 const ctx=document.createElement('canvas');ctx.width=ctx.height=1;const pixels=ctx.getContext('2d',{willReadFrequently:true});
 let moving=false,prior=audio.currentTime,firstColor;const deadline=performance.now()+(remaining+5)*1000;
 await new Promise((resolve,reject)=>{const tick=()=>{try{
   if(document.querySelector('.app-recovery,.alert.error'))throw Error('Playback error');
   const bridge=document.querySelector('.monitor-bridge');const frame=bridge&&!bridge.hidden?bridge:video;
   if(video.readyState>=2){pixels.drawImage(frame,0,0,1,1);const [r,g,b]=pixels.getImageData(0,0,1,1).data;if(Math.max(r,g,b)<32)throw Error('Blank tail frame');firstColor??=[r,g,b];}
   if(audio.currentTime>prior+.02)moving=true;
   if(Number(transport.value)>=end-.015&&audio.paused){if(!moving||!firstColor)throw Error('No audible tail or picture');resolve();return;}
   if(performance.now()>deadline)throw Error('Tail stopped before soundtrack end: '+transport.value);requestAnimationFrame(tick);
 }catch(e){reject(e);}};tick();});return {end,firstColor,moving};
})()
