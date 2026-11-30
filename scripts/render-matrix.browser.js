// Development-only browser regression matrix. Not imported by the app/build.
// On the Vite origin, set window.__fixture to a local 0.5s 320x240 H.264/AAC File,
// then import('/hitori-cut/scripts/render-matrix.browser.js'). Results: window.__matrix.
// This makes actual local exports; software cases intentionally hide VideoEncoder.
const root=import.meta.env.BASE_URL;
const state=document.getElementById('state');
const Original=window.VideoEncoder;
let encoders=0,stop=false,controller;
const Observed=Original?new Proxy(Original,{construct(target,args){encoders++;return Reflect.construct(target,args);}}):undefined;
window.__matrix={running:true,cases:[],started:performance.now(),stop(){stop=true;controller?.abort();}};
const label=text=>{if(state)state.textContent=text;};
try{
  if(!window.__fixture)throw new Error('Set window.__fixture to the documented local fixture first.');
  const {exportVideo}=await import('../src/render.ts');
  const source={id:'qa',file:window.__fixture,url:'',name:'fixture.mp4',duration:.5,width:320,height:240,candidates:[],analyzed:false,audioAvailable:true};
  matrix:for(const mode of ['native','software'])for(const resolution of [720,1080])for(const fps of [30,60])for(const format of ['vertical','landscape'])for(const fit of ['blur','contain','crop'])for(const logoOpacity of [0,.55]){
    if(stop)break matrix;
    window.VideoEncoder=mode==='software'?undefined:Observed;controller=new AbortController();
    const c={mode,resolution,fps,format,fit,logoOpacity},started=performance.now(),before=encoders;
    try{
      label('RUNNING '+JSON.stringify(c));
      const result=await exportVideo({sources:[source],segments:[{id:'full-qa',sourceId:'qa',start:0,duration:.5,score:0,reason:'fallback'}],music:null,
        settings:{keepFullVideo:true,duration:25,format,fit,cropX:.63,resolution,fps,musicStart:0,musicVolume:.8,gameVolume:.2,bpm:null,logoOpacity},signal:controller.signal});
      c.bytes=result.blob.size;c.duration=result.duration;c.nativeEncoders=encoders-before;
      if(Math.abs(c.duration-.5)>.03)throw new Error('Wrong duration');
    }catch(error){c.error=error instanceof Error?error.message:String(error);}
    c.seconds=(performance.now()-started)/1000;window.__matrix.cases.push(c);label(`Completed ${window.__matrix.cases.length}/96`);
  }
}catch(error){window.__matrix.fatal=error instanceof Error?error.message:String(error);}
finally{
  window.VideoEncoder=Original;window.__matrix.running=false;window.__matrix.seconds=(performance.now()-window.__matrix.started)/1000;
  window.__matrix.failures=window.__matrix.cases.filter(c=>c.error);label('MATRIX DONE');
}
void root;
