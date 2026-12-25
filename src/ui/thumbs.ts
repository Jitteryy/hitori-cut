/** Small pictures of a video for its track. One hidden player, one picture after another. */
export async function thumbsOf(url:string,times:readonly number[],height:number,signal:AbortSignal,publish:(index:number,image:string)=>void):Promise<void>{
  const video=document.createElement('video');
  video.muted=true;video.playsInline=true;video.preload='auto';
  const next=(event:'loadeddata'|'seeked')=>new Promise<boolean>(resolve=>{
    const done=(ok:boolean)=>()=>{clearTimeout(timer);video.removeEventListener(event,fine);video.removeEventListener('error',bad);signal.removeEventListener('abort',bad);resolve(ok);};
    const fine=done(true),bad=done(false),timer=setTimeout(bad,8000);
    video.addEventListener(event,fine);video.addEventListener('error',bad);signal.addEventListener('abort',bad);
  });
  try{
    const loaded=next('loadeddata');video.src=url;
    if(!await loaded||!video.videoWidth)return;
    const canvas=document.createElement('canvas'),density=Math.min(2,devicePixelRatio||1);
    canvas.height=Math.round(height*density);canvas.width=Math.round(canvas.height*video.videoWidth/video.videoHeight);
    const ctx=canvas.getContext('2d');if(!ctx)return;
    for(let i=0;i<times.length;i++){
      const sought=next('seeked');video.currentTime=Math.min(times[i],Math.max(0,video.duration-.05));
      if(!await sought||signal.aborted)return;
      ctx.drawImage(video,0,0,canvas.width,canvas.height);publish(i,canvas.toDataURL('image/jpeg',.7));
    }
  }finally{video.removeAttribute('src');video.load();}
}
