import type {Candidate} from './discovery';

// Cheap preselection for local sampling. Captions never establish a match.
export function scanCandidate(c:Candidate,expanded=false){
  const text=c.title.normalize('NFKC').replace(/@[^\s]+/g,' ');
  const combat=/实战|打架|打图|击杀|灭队|反杀|一穿四|乱杀|清图|1v[234]|gameplay|kills?|геймплей|килл/i.test(text);
  const overlay=/透视|透視|骨骼|绘制|方框|射线|子弹追踪|\besp\b|wallhack|подсветк/i.test(text);
  return !!c.preview&&!c.review&&!!c.duration&&c.duration>5&&c.duration<=300&&
    /地铁逃生|地鐵逃生|metro\s*royale|метро\s*роял/i.test(text)&&
    (expanded?overlay||combat||/改文件|上色|染色|内核|免越狱|追踪|直装|科技/.test(text):overlay&&combat)&&
    !/训练|靶场|特训|练枪|教程|教学|技巧|下载|安装|开箱|灵敏度|bug|招募|设置|滤镜|讲解|巡查|举报|反外挂|封禁|猎鹰系统|后期|剪辑|演示|回放|观战|热成像|射击场|创游世界|解说|training|replay|spectat|tutorial|edited|полигон|повтор|монтаж/i.test(text+' '+(c.author??''));
}

export function scanBatch(cards:Candidate[],scanned:ReadonlySet<string>,matches?:ReadonlyMap<string,Candidate>){
  return cards.filter(c=>!scanned.has(c.id)&&!matches?.has(c.id)&&scanCandidate(c,true))
    .sort((a,b)=>Number(scanCandidate(b))-Number(scanCandidate(a))).slice(0,5);
}

// Bright silhouettes alone also occur on training dummies. Require a hollow
// player-sized rectangle with a thin tracer coming from the upper centre.
const width=640,height=360;
export function tracedBox(rgba:Uint8ClampedArray){
  const mask=new Uint8Array(width*height);
  for(let i=0;i<mask.length;i++){
    const p=i*4,r=rgba[p],g=rgba[p+1],b=rgba[p+2];
    if(Math.max(r,g,b)>145&&Math.max(r,g,b)-Math.min(r,g,b)>87)mask[i]=1;
  }
  function line(start:number,stride:number,count:number){
    let hits=0;
    for(let j=0;j<count;j++)hits+=mask[start+j*stride];
    return hits/count;
  }
  for(let y=80;y<246;y++)for(let x=72;x<536;x++){
    const i=y*width+x;
    if(!mask[i]||mask[i-1]||mask[i-width])continue;
    let w=1,h=1;
    while(w<=54&&mask[i+w])w++;
    if(w<8||w>54)continue;
    while(h<=104&&mask[i+h*width])h++;
    if(h<1.35*w||h>Math.min(104,3.7*w)||y+h>290)continue;
    if(line(i+w-1,width,h)<.8||line(i+(h-1)*width,1,w)<.8)continue;
    if(line(i+2*width+2,1,w-4)>.35||line(i+2*width+2,width,h-4)>.35)continue;
    const center=x+Math.floor(w/2);
    let hits=0;
    for(let row=24;row<y-4;row++){
      const pos=row*width+Math.round(width/2+(center-width/2)*row/y);
      if((mask[pos]||mask[pos-1]||mask[pos+1])&&!mask[pos-4]&&!mask[pos+4])hits++;
    }
    if(hits>.68*(y-28))return {x:center,y};
  }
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
  if(!c.preview||!scanCandidate(c,true))return;
  const limit=4*1024*1024;
  const res=await fetch(c.preview,{signal,headers:{Range:`bytes=0-${limit-1}`},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  const bytes=Number(res.headers.get('Content-Length'));
  if(!res.ok||!(bytes>0&&bytes<=limit)||res.headers.has('content-encoding')){await res.body?.cancel();throw new Error('Preview unavailable');}
  const blob=await res.blob();signal.throwIfAborted();
  const player=document.createElement('video'),canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return;
  const url=URL.createObjectURL(blob);
  try{
    player.muted=true;player.preload='auto';player.src=url;
    await waitVideo(player,'loadedmetadata',signal);
    const w=player.videoWidth,h=player.videoHeight;
    const pictureHeight=w<h?w*9/16:h;
    let match:{x:number;y:number;at:number}|undefined;
    for(const at of [2,3,5,7,8,10,12,14,16,18]){
      if(at>=player.duration||at>=c.duration!)break;
      player.currentTime=at;
      await waitVideo(player,'seeked',signal);
      if(player.readyState<2||Math.abs(player.currentTime-at)>.25)break;
      ctx.drawImage(player,0,(h-pictureHeight)/2,w,pictureHeight,0,0,width,height);
      const box=tracedBox(ctx.getImageData(0,0,width,height).data);
      if(!box)continue;
      if(match&&Math.hypot(box.x-match.x,box.y-match.y)>12)return match.at;
      match={...box,at};
    }
  }finally{player.removeAttribute('src');player.load();URL.revokeObjectURL(url);}
}
