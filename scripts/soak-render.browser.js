// Development-only bounded longevity test. Not loaded by the product.
// Set __fixture (0.5s MP4), optionally __silent (13s MP4), __long (105.1s MP4),
// and __soakMinutes (1..110, default 95) on the Vite origin before importing.
const started=performance.now(),minutes=Math.min(110,Math.max(1,Number(window.__soakMinutes)||95));
const state=document.getElementById('state'),Original=window.VideoEncoder;
let stop=false,active;
window.__soak={running:true,minutes,records:[],started,stop(){stop=true;active?.abort();}};
const status=text=>{if(state)state.textContent=text;};
try{
  if(!window.__fixture)throw new Error('Missing documented local fixture.');
  const{exportVideo}=await import('../src/render.ts');
  for(let index=0;index<2500&&!stop&&performance.now()-started<minutes*60000;index++){
    const long=index%100===0&&window.__long,silent=!long&&index%13===0&&window.__silent;
    const file=long?window.__long:silent?window.__silent:window.__fixture,duration=long?105.1:silent?13:.5;
    const mode=!long&&index%4===3?'software':'native',resolution=index%3===0?1080:720,fps=index%2?30:60;
    const format=index%5<2?'landscape':'vertical',fit=['blur','contain','crop'][index%3],logoOpacity=long?.55:[0,.35,.55,.8][index%4];
    const cancelRequested=!long&&index%11===10;
    window.VideoEncoder=mode==='software'?undefined:Original;
    active=new AbortController();let cancelTimer;
    const deadline=setTimeout(()=>active.abort(new Error('QA per-case deadline')),long?360000:silent?240000:90000);
    if(cancelRequested)cancelTimer=setTimeout(()=>active.abort(),100);
    const record={index,mode,resolution,fps,format,fit,logoOpacity,inputDuration:duration,cancelRequested},at=performance.now();
    try{
      status(`SOAK RUNNING ${index+1} / elapsed ${Math.floor((performance.now()-started)/60000)}min`);
      const source={id:'qa',file,url:'',name:file.name,duration,width:silent?640:long?1152:320,height:silent?360:long?720:240,candidates:[],analyzed:false,audioAvailable:!silent};
      const result=await exportVideo({sources:[source],segments:[{id:'full',sourceId:'qa',start:0,duration,score:0,reason:'fallback'}],music:null,
        settings:{keepFullVideo:true,duration:25,format,fit,cropX:.37,resolution,fps,musicStart:0,musicVolume:.8,gameVolume:.2,bpm:null,logoOpacity},signal:active.signal});
      record.bytes=result.blob.size;record.duration=result.duration;
      if(cancelRequested)throw new Error('Cancellation unexpectedly returned a result');
      if(result.duration+0.011<duration||result.duration-duration>.04)throw new Error('Output duration mismatch');
    }catch(error){
      if(cancelRequested&&error?.name==='AbortError')record.cancelled=true;
      else{record.error=error instanceof Error?error.message:String(error);stop=true;}
    }finally{clearTimeout(deadline);clearTimeout(cancelTimer);}
    record.seconds=(performance.now()-at)/1000;record.jsHeapBytes=performance.memory?.usedJSHeapSize;
    window.__soak.records.push(record);
  }
}catch(error){window.__soak.fatal=error instanceof Error?error.message:String(error);}
finally{
  window.VideoEncoder=Original;window.__soak.running=false;window.__soak.seconds=(performance.now()-started)/1000;
  window.__soak.failures=window.__soak.records.filter(record=>record.error);status('SOAK DONE');
}
