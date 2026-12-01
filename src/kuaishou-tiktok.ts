import type {EditSettings,ExportRequest,ProgressCallback,VideoSource} from './contracts';
import {getVideoMetadata} from './analyze';
import {fullVideoSegments} from './full-video';
import {DEFAULT_SETTINGS} from './project';
import {exportFileName,progressLabel} from './editor-ui';
import {exportVideo} from './render';

type Geometry=Pick<VideoSource,'duration'|'width'|'height'>;

/** The input already contains exactly the mix chosen on this import card. */
export function importTikTokRequest(file:File,geometry:Geometry,signal:AbortSignal,onProgress:ProgressCallback):ExportRequest {
  signal.throwIfAborted();
  const source:VideoSource={id:'import',file,name:file.name,url:'',...geometry,candidates:[],analyzed:false,audioAvailable:null};
  const settings:EditSettings={...DEFAULT_SETTINGS,keepFullVideo:true,format:'vertical',fit:'blur',resolution:1080,fps:60,
    douyinExport:true,gameVolume:1,musicVolume:0};
  return {sources:[source],segments:fullVideoSegments([source]),music:null,settings,trimBlankOpening:true,signal,onProgress};
}

// Kuaishou can supply a valid HEVC MP4 even on browsers without an HEVC decoder.
// Read the MP4 container in that case so the renderer can use its software path.
async function readGeometry(file:File,signal:AbortSignal):Promise<Geometry>{
  try{return await getVideoMetadata(file,signal);}catch{signal.throwIfAborted();}
  const {Input,MP4,BlobSource}=await import('mediabunny');signal.throwIfAborted();
  const input=new Input({formats:[MP4],source:new BlobSource(file,{maxCacheSize:4*1024**2})});
  const close=()=>input.dispose();signal.addEventListener('abort',close,{once:true});
  try{
    const track=await input.getPrimaryVideoTrack();
    if(!track)throw new Error('В файле нет видеодорожки.');
    const [width,height,duration]=await Promise.all([track.getDisplayWidth(),track.getDisplayHeight(),input.computeDuration()]);
    return {width,height,duration};
  }finally{signal.removeEventListener('abort',close);input.dispose();}
}

export async function prepareTikTokDownload(file:File,signal:AbortSignal,onProgress:ProgressCallback){
  signal.throwIfAborted();
  onProgress({progress:0,message:'Проверяю видео перед экспортом…'});
  const meta=await readGeometry(file,signal);
  const request=importTikTokRequest(file,meta,signal,step=>onProgress({...step,message:progressLabel(step.message)}));
  const output=await exportVideo(request);
  signal.throwIfAborted();
  const name=exportFileName([file.name],request.settings);
  return {file:new File([output.blob],name,{type:'video/mp4'}),name,editFile:file,duration:output.duration,
    delivery:'tiktok' as const,quality:`${output.width}×${output.height} · ${request.settings.fps} fps`,sourceQuality:`${meta.width}×${meta.height}`,
    qualityNote:(output.trimmedOpening?`Пропущена пустая пауза в начале: ${output.trimmedOpening.toLocaleString('ru-RU',{maximumFractionDigits:2})} с. `:'')+'Вертикальный MP4 · скорость +2,5% · водяной знак hsoftt. Исходник доступен отдельно.'};
}
