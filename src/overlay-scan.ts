import type {Candidate} from './discovery';

// Cheap preselection for local sampling. Captions never establish a match.
export function scanCandidate(c:Candidate){
  const text=c.title+' '+(c.author??'');
  return !!c.preview&&!c.review&&!!c.duration&&c.duration>5&&c.duration<=300&&
    /地铁逃生|和平精英|pubg|metro royale/i.test(text)&&
    /透视|骨骼|绘制|上色|染色|[黄红绿蓝白]体|方框|射线|追踪|外挂|科技|esp\b|wallhack/i.test(text)&&
    !/教程|技巧|下载|安装|开箱|灵敏度|bug|招募|设置|滤镜|讲解|巡查|举报|反外挂|封禁|猎鹰系统/i.test(text);
}

// Look for separated, vertically elongated groups of unusually saturated
// pixels in the play area. Reject border HUD, captions and solid UI rectangles.
const width=640,height=360;
export function hasSilhouettes(rgba:Uint8ClampedArray){
  const mask=new Uint8Array(width*height);
  for(let y=66;y<270;y++)for(let x=64;x<576;x++){
    const i=y*width+x,p=i*4,r=rgba[p],g=rgba[p+1],b=rgba[p+2];
    if((g>204&&r>187&&b<110)||(g>205&&b<117&&r<113)||(r>193&&g<70&&b<80))mask[i]=1;
  }
  const stack=new Int32Array(mask.length),centers:number[]=[];
  const offsets=[-641,-640,-639,-1,1,639,640,641];
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    let left=width,right=0,top=height,bottom=0,n=0,size=1;
    stack[0]=i;mask[i]=0;
    while(size){
      const pos=stack[--size],x=pos%width,y=Math.floor(pos/width);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);n++;
      for(const d of offsets)if(mask[pos+d]){mask[pos+d]=0;stack[size++]=pos+d;}
    }
    const w=right-left+1,h=bottom-top+1,fill=n/(w*h);
    if(w<5||w>70||h<13||h>122||h<1.3*w||h>5*w||fill<.31||fill>.85)continue;
    const center=(left+right)/2;
    if(centers.some(x=>Math.abs(x-center)>32))return true;
    centers.push(center);
  }
  return false;
}

function waitVideo(player:HTMLVideoElement,event:string,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const cleanup=()=>{
      player.removeEventListener(event,ready);player.removeEventListener('error',failed);
      signal.removeEventListener('abort',failed);
    };
    function ready(){cleanup();resolve();}
    function failed(){cleanup();reject(new Error('Preview unavailable'));}
    player.addEventListener(event,ready);player.addEventListener('error',failed);
    signal.addEventListener('abort',failed,{once:true});
  });
}

// Decode only a bounded public preview prefix; never use the import service,
// persist media, or trust a timestamp supplied by the search result.
export async function scanPreview(c:Candidate,signal:AbortSignal){
  if(!c.preview||!scanCandidate(c))return;
  const limit=4*1024*1024;
  const res=await fetch(c.preview,{signal,headers:{Range:`bytes=0-${limit-1}`},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  const bytes=Number(res.headers.get('Content-Length'));
  if(!res.ok||!(bytes>0&&bytes<=limit)||res.headers.has('content-encoding')){await res.body?.cancel();return;}
  const blob=await res.blob();signal.throwIfAborted();
  const player=document.createElement('video'),canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return;
  const url=URL.createObjectURL(blob);
  try{
    player.muted=true;player.preload='auto';player.src=url;
    await waitVideo(player,'loadedmetadata',signal);
    if(player.videoWidth<player.videoHeight)return;
    let match:number|undefined;
    for(const at of [2,3,5,7,8,10,12,14,16,18]){
      if(at>=player.duration||at>=c.duration!)break;
      player.currentTime=at;
      await waitVideo(player,'seeked',signal);
      if(player.readyState<2||Math.abs(player.currentTime-at)>.25)break;
      ctx.drawImage(player,0,0,width,height);
      if(!hasSilhouettes(ctx.getImageData(0,0,width,height).data))continue;
      if(match!==undefined)return match;
      match=at;
    }
  }finally{player.removeAttribute('src');player.load();URL.revokeObjectURL(url);}
}
