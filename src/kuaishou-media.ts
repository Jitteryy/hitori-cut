import {DEFAULT_SIMPLE_AUDIO,mixSimpleAudio,type SimpleAudioOptions,type SimpleAudioSettings} from './simple-audio';
import type {AppliedSound} from './kuaishou-handoff';

export const KUAISHOU_AUDIO_DEFAULTS={...DEFAULT_SIMPLE_AUDIO,originalVolume:1};
export type SourceVideoInfo={width:number;height:number;duration:number;fps:number|null};

/** Read the selected MP4 without starting a browser video decoder or changing its bytes. */
export async function probeKuaishouVideo(file:File,signal:AbortSignal):Promise<SourceVideoInfo>{
  signal.throwIfAborted();
  const {Input,MP4,BlobSource}=await import('mediabunny');signal.throwIfAborted();
  const input=new Input({formats:[MP4],source:new BlobSource(file,{maxCacheSize:4*1024**2})});
  const close=()=>input.dispose();signal.addEventListener('abort',close,{once:true});
  try{
    const track=await input.getPrimaryVideoTrack();
    if(!track)throw new Error('Missing video track');
    const [width,height,duration,stats]=await Promise.all([
      track.getDisplayWidth(),track.getDisplayHeight(),input.computeDuration(),track.computePacketStats(120),
    ]);
    signal.throwIfAborted();
    if(![width,height,duration].every(n=>Number.isFinite(n)&&n>0)||!stats.packetCount)throw new Error('Invalid video track');
    const rate=stats.averagePacketRate;
    return {width,height,duration,fps:Number.isFinite(rate)&&rate>0?rate:null};
  }catch{
    signal.throwIfAborted();
    throw new Error('Не удалось прочитать видеодорожку MP4. Попробуй загрузить ролик ещё раз.');
  }finally{signal.removeEventListener('abort',close);input.dispose();}
}

export function sourceVideoLabel({width,height,fps}:SourceVideoInfo){
  return `${width}×${height}${fps===null?'':` · ≈${Number(fps.toFixed(2)).toLocaleString('ru-RU')} fps`}`;
}

/** Leave the entire file untouched unless the user requested an audible edit. */
export async function prepareKuaishouAudio(file:File,settings:SimpleAudioSettings,selected:AppliedSound|null,
  options:Pick<SimpleAudioOptions,'signal'|'onProgress'>,mix=mixSimpleAudio){
  options.signal?.throwIfAborted();
  const sound=settings.addedVolume>0?selected:null;
  if(settings.originalVolume===1&&!sound)return {file,settings,sound:null};
  const output=await mix(file,{...options,settings,sound:sound?.file});
  return {file:output.file,settings:output.settings,sound};
}
