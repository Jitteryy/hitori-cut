import type { Candidate, EditSettings, Segment, VideoSource } from './contracts';
import {MAX_VIDEO_PIECES, validateEditedVideo, validateFullVideo} from './full-video';
import {cloneAudioRanges} from './audio-timeline';
import {isOutputFps} from './edited-timing';
import {parseCaptionStyle,parseVoiceSubtitles} from './subtitles';
import {DEFAULT_LOGO_OPACITY,parseLogoY} from './branding';
import {parseIntroTitle} from './intro-title';
import {parseKillCounter,parseKills} from './kill-counter';
import {parseOutro} from './outro';
import {MAX_CUT,parsePan,parsePunch} from './picture';
import {parseGrade} from './grade';
/** Without a narration and music a video is as loud as it was recorded. Under them the game is quieter. */
const gameVolumeFor=(ownSound:boolean)=>ownSound?.2:1;
/** The first own sound came or the last one left. Only a volume that nobody has set follows. */
export const followGameVolume=(volume:number,had:boolean,has:boolean)=>had!==has&&volume===gameVolumeFor(had)?gameVolumeFor(has):volume;
export const DEFAULT_SETTINGS: EditSettings = {keepFullVideo:true,logoOpacity:DEFAULT_LOGO_OPACITY,duration:25,format:'vertical',fit:'blur',cropX:.5,resolution:1080,fps:60,musicStart:0,musicVolume:.8,gameVolume:gameVolumeFor(false),bpm:null};
export type SavedSource = {id:string;name:string;size:number;lastModified:number;duration:number;candidates:Candidate[]};
export type Project = {version:1;settings:EditSettings;sources:SavedSource[];segments:Segment[];musicName:string|null};
const finite=(value:unknown,min:number,max:number):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const member=(value:unknown,allowed:readonly string[]):value is string=>typeof value==='string'&&allowed.includes(value);
/** Where a laid-over sound may start: inside the montage and within the five minutes that a project keeps. */
export const layerStart=(seconds:number,montage:number)=>Math.max(0,Math.min(300,montage,seconds));
/** Project, draft and history boundaries store only local library references and mix decisions. */
export function cloneSoundLayers(raw:unknown):NonNullable<EditSettings['soundLayers']> {
  if(!Array.isArray(raw)||raw.length>3)throw new Error('В проекте допустим список не более трёх дополнительных звуковых дорожек.');
  const seen=new Set<string>();
  return Array.from(raw,layer=>{
    if(!object(layer)||typeof layer.soundId!=='string'||!/^sound-[a-f0-9]{64}$/.test(layer.soundId)||seen.has(layer.soundId))throw new Error('Некорректный или повторяющийся идентификатор дополнительной звуковой дорожки.');
    if(typeof layer.name!=='string'||!layer.name.trim()||layer.name.length>160||/[\x00-\x1f\x7f]/.test(layer.name))throw new Error('Некорректное название дополнительной звуковой дорожки.');
    if(!finite(layer.start,0,300)||!finite(layer.volume,0,1))throw new Error('Недопустимое время начала или громкость дополнительной звуковой дорожки.');
    seen.add(layer.soundId);
    return {soundId:layer.soundId,name:layer.name.trim(),start:layer.start,volume:layer.volume};
  });
}
export function sourceKey(file:Pick<File,'name'|'size'|'lastModified'>) {
  const raw=JSON.stringify([file.name,file.size,file.lastModified]);
  let a=2166136261,b=5381;
  for(const char of raw){a=Math.imul(a^char.charCodeAt(0),16777619);b=Math.imul(b,33)^char.charCodeAt(0);}
  return 'v'+(a>>>0).toString(16)+'-'+(b>>>0).toString(16);
}
export function serializeProject(sources:VideoSource[],segments:Segment[],settings:EditSettings,musicName:string|null):string {
  const decisions = {...settings,
    ...(settings.musicRanges===undefined?{}:{musicRanges:cloneAudioRanges(settings.musicRanges)}),
    ...(settings.soundLayers===undefined?{}:{soundLayers:cloneSoundLayers(settings.soundLayers)}),
    ...(settings.introTitle===undefined?{}:{introTitle:parseIntroTitle(settings.introTitle)}),
  };
  return JSON.stringify({version:1,settings:decisions,sources:sources.map(s=>({id:s.id,name:s.name,size:s.file.size,lastModified:s.file.lastModified,duration:s.duration,candidates:s.candidates})),segments,musicName},null,2);
}
export function parseProject(text:string):Project {
  if(text.length>1024*1024)throw new Error('Файл проекта слишком большой. Максимум 1 МБ.');
  let value:unknown;
  try{value=JSON.parse(text);}catch{throw new Error('Это не JSON-проект HITORI CUT.');}
  if(!object(value)||value.version!==1||!object(value.settings)||!Array.isArray(value.sources)||!Array.isArray(value.segments))throw new Error('Неподдерживаемый формат проекта.');
  const s=value.settings;
  if(s.keepFullVideo!==undefined&&typeof s.keepFullVideo!=='boolean')throw new Error('В проекте недопустимый режим длительности.');
  const full=s.keepFullVideo===true;
  if(s.videoCuts!==undefined&&(typeof s.videoCuts!=='boolean'||(s.videoCuts&&!full)))throw new Error('В проекте недопустимый режим вырезки.');
  const edited=full&&s.videoCuts===true;
  if(s.logoOpacity!==undefined&&!finite(s.logoOpacity,0,1))throw new Error('В проекте недопустимая заметность логотипа.');
  if(!finite(s.duration,20,30)||!member(s.format,['vertical','landscape'])||!member(s.fit,['blur','crop','contain'])||!finite(s.cropX,0,1)||(s.resolution!==720&&s.resolution!==1080)||!isOutputFps(s.fps)||!finite(s.musicStart,0,36000)||!finite(s.musicVolume,0,1)||!finite(s.gameVolume,0,1)||(s.bpm!==null&&!finite(s.bpm,40,240)))throw new Error('В проекте недопустимые настройки.');
  if(value.sources.length>10||value.segments.length>(edited?MAX_VIDEO_PIECES:30))throw new Error('Слишком много записей или фрагментов в проекте.');
  const ids=new Set<string>();
  const sources:SavedSource[]=value.sources.map(raw=>{
    if(!object(raw)||typeof raw.id!=='string'||raw.id.length>100||ids.has(raw.id)||typeof raw.name!=='string'||raw.name.length>512||!finite(raw.size,1,2*1024**3)||!finite(raw.lastModified,0,1e15)||!finite(raw.duration,.1,301)||!Array.isArray(raw.candidates)||raw.candidates.length>500)throw new Error('Некорректная запись в проекте.');
    ids.add(raw.id);
    const candidates:Candidate[]=raw.candidates.map(item=>{
      if(!object(item)||!finite(item.time,0,raw.duration as number)||!finite(item.score,0,1e9)||!member(item.reason,['audio','motion','manual','fallback']))throw new Error('Некорректная отметка момента.');
      return {time:item.time,score:item.score,reason:item.reason as Candidate['reason']};
    });
    return {id:raw.id,name:raw.name,size:raw.size,lastModified:raw.lastModified,duration:raw.duration,candidates};
  });
  const segmentIds=new Set<string>();
  const segments:Segment[]=value.segments.map(raw=>{
    if(!object(raw)||typeof raw.id!=='string'||raw.id.length>110||segmentIds.has(raw.id)||typeof raw.sourceId!=='string'||!ids.has(raw.sourceId)||!finite(raw.start,0,301)||!finite(raw.duration,.1,full?301:30)||!finite(raw.score,0,1e9)||!member(raw.reason,['audio','motion','manual','fallback']))throw new Error('Некорректный фрагмент в проекте.');
    const source=sources.find(source=>source.id===raw.sourceId)!;
    if(raw.start+raw.duration>source.duration+.05)throw new Error('Фрагмент выходит за границы записи.');
    segmentIds.add(raw.id);
    return {id:raw.id,sourceId:raw.sourceId,start:raw.start,duration:raw.duration,score:raw.score,reason:raw.reason as Candidate['reason'],...(raw.punch===undefined?{}:{punch:parsePunch(raw.punch)}),...(raw.pan===undefined?{}:{pan:parsePan(raw.pan)}),...(raw.grade===undefined?{}:{grade:parseGrade(raw.grade)}),...(raw.kills===undefined?{}:{kills:parseKills(raw.kills)})};
  });
  if(full){const issue=sources.length?(edited?validateEditedVideo:validateFullVideo)(sources,segments,3010):segments.length?'В проекте нет исходников.':null;if(issue)throw new Error(issue);}
  else if(segments.reduce((sum,item)=>sum+item.duration,0)>30.05)throw new Error('Ролик в проекте длиннее 30 секунд.');
  const retainedMusic = s.musicRanges === undefined ? {} : {musicRanges:cloneAudioRanges(s.musicRanges)};
  const captions=s.voiceSubtitles===undefined?{}:{voiceSubtitles:parseVoiceSubtitles(s.voiceSubtitles)};
  const layers=s.soundLayers===undefined?{}:{soundLayers:cloneSoundLayers(s.soundLayers)};
  const intro=s.introTitle===undefined?{}:{introTitle:parseIntroTitle(s.introTitle)};
  if(s.pictureShape!==undefined&&!finite(s.pictureShape,.4,4))throw new Error('В проекте недопустимая форма кадра.');
  if(s.cutTop!==undefined&&!finite(s.cutTop,0,MAX_CUT))throw new Error('В проекте недопустимый срез сверху.');
  if(s.cutBottom!==undefined&&!finite(s.cutBottom,0,MAX_CUT))throw new Error('В проекте недопустимый срез снизу.');
  const look={...(s.captions===undefined?{}:{captions:parseCaptionStyle(s.captions)}),...(s.pictureShape===undefined?{}:{pictureShape:s.pictureShape}),...(s.cutTop===undefined?{}:{cutTop:s.cutTop}),...(s.cutBottom===undefined?{}:{cutBottom:s.cutBottom}),...(s.logoY===undefined?{}:{logoY:parseLogoY(s.logoY)}),
    ...(s.killCounter===undefined?{}:{killCounter:parseKillCounter(s.killCounter)}),...(s.outro===undefined?{}:{outro:parseOutro(s.outro)})};
  // Old projects can open normally; their removed Douyin finishing pass is ignored.
  const settings:EditSettings={...intro,...look,...layers,...captions,...retainedMusic,keepFullVideo:full,...(s.videoCuts===undefined?{}:{videoCuts:edited}),logoOpacity:s.logoOpacity===undefined?DEFAULT_LOGO_OPACITY:s.logoOpacity,duration:s.duration,format:s.format as EditSettings['format'],fit:s.fit as EditSettings['fit'],cropX:s.cropX,resolution:s.resolution as 720|1080,fps:s.fps as 30|60,musicStart:s.musicStart,musicVolume:s.musicVolume,gameVolume:s.gameVolume,bpm:s.bpm};
  return {version:1,settings,sources,segments,musicName:typeof value.musicName==='string'?value.musicName.slice(0,512):null};
}
export function clock(seconds:number,precise=false) {
  const safe=Math.max(0,Number.isFinite(seconds)?seconds:0);
  const ticks=Math.floor(safe*10+1e-7),display=precise?ticks/10:safe;
  const min=Math.floor(display/60),sec=Math.floor(display%60);
  return `${String(min).padStart(2,'0')}:${String(sec).padStart(2,'0')}${precise?'.'+ticks%10:''}`;
}
export function sizeLabel(bytes:number){return bytes>=1024**3?(bytes/1024**3).toFixed(1)+' ГБ':Math.round(bytes/1024**2)+' МБ';}
