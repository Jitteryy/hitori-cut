import type { FFmpeg, LogEvent, ProgressEvent } from '@ffmpeg/ffmpeg';
import { ceilingFrame, fullVideoBitrate, FULL_INTERMEDIATE_LIMIT, isOutputFps } from './edited-timing';
export { fullVideoBitrate, FULL_INTERMEDIATE_LIMIT } from './edited-timing';
import { audioLength, audioRanges } from './audio-timeline';
import { validateEditedVideo, validateFullVideo } from './full-video';
import { nativeEncodeVideo, nativeFrameCount,NATIVE_RENDER_INPUT_LIMIT } from './native-video-quality';
import { prepareOverlayLayer, prepareSubtitleLayer, type StillsLayer } from './subtitle-export';
import { openOverlay, planOverlay, type OverlayPainter } from './overlay';
import { parseKillCounter, parseKills } from './kill-counter';
import { parseOutro } from './outro';
import {brandGeometry,loadBrandBytes,logoOpacity,parseLogoY} from './branding';
import {openClarity,type Clarity} from './clarity';
import {gradeLut,parseGrade} from './grade';
import {activeIntroText,INTRO_TITLE_FADE_SECONDS,INTRO_TITLE_SECONDS,introTitlePng,introTitleStrip,parseIntroTitle} from './intro-title';
import {parseCaptionStyle} from './subtitles';
import {MAX_CUT,parsePan,parsePunch,pictureRatio,PUNCH_SECONDS} from './picture';
import type {
  EditSettings, ExportRequest, ExportResult, ProgressCallback, Punch, Segment, VideoSource, OutputFps,
} from './contracts';

// WORKERFS reads slices of the original Blob in the worker. Never copy a large
// recording into MEMFS when a browser/core does not support that filesystem.
export const MAX_FALLBACK_BYTES = 64 * 1024 * 1024;
const EPSILON = 0.001;
const number = (value: number) => value.toFixed(8).replace(/\.?0+$/, '') || '0';

function bounded(value: number, min: number, max: number, label: string): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
}

export function getOutputDimensions(settings: Pick<EditSettings, 'format' | 'resolution'>) {
  if (settings.format !== 'vertical' && settings.format !== 'landscape') throw new Error('Invalid output format.');
  if (settings.resolution !== 720 && settings.resolution !== 1080) throw new Error('Invalid output resolution.');
  const short = settings.resolution;
  const long = short === 720 ? 1280 : 1920;
  return settings.format === 'vertical' ? { width: short, height: long } : { width: long, height: short };
}

export type PlannedClip = { source: VideoSource; segment: Segment; contentFrames: number; frames: number; duration: number };
export type RenderPlan = { width: number; height: number; duration: number; clips: PlannedClip[] };

/** Validate everything before loading WASM, mounting files, or starting any work. */
export function validateExportRequest(request: ExportRequest): RenderPlan {
  const { settings, sources, segments, music } = request;
  const dimensions = getOutputDimensions(settings);
  logoOpacity(settings.logoOpacity);
  if(settings.logoY!==undefined)parseLogoY(settings.logoY);
  if(settings.introTitle!==undefined)parseIntroTitle(settings.introTitle);
  if(settings.captions!==undefined)parseCaptionStyle(settings.captions);
  if(settings.killCounter!==undefined)parseKillCounter(settings.killCounter);
  if(settings.outro!==undefined)parseOutro(settings.outro);
  if(settings.pictureShape!==undefined)bounded(settings.pictureShape,.4,4,'Picture shape');
  if(settings.cutTop!==undefined)bounded(settings.cutTop,0,MAX_CUT,'Cut top');
  if(settings.cutBottom!==undefined)bounded(settings.cutBottom,0,MAX_CUT,'Cut bottom');
  if (!isOutputFps(settings.fps)) throw new Error('Output FPS must be 30, 48 or 60.');
  if (!['blur', 'contain', 'crop'].includes(settings.fit)) throw new Error('Invalid fit mode.');
  const full = settings.keepFullVideo === true;
  if (full) {
    const error = (settings.videoCuts === true ? validateEditedVideo : validateFullVideo)(sources, segments);
    if (error) throw new Error(error);
  } else bounded(settings.duration, 20, 30, 'Target duration');
  bounded(settings.cropX, 0, 1, 'Crop position');
  bounded(settings.musicStart, 0, Number.MAX_SAFE_INTEGER, 'Music start');
  bounded(settings.musicVolume, 0, 1, 'Music volume');
  bounded(settings.gameVolume, 0, 1, 'Gameplay volume');
  if (settings.bpm !== null) bounded(settings.bpm, 1, 400, 'BPM');
  if (sources.length < 1 || sources.length > 10) throw new Error('Choose 1–10 source recordings.');
  if (segments.length < 1 || segments.length > (full && settings.videoCuts !== true ? 10 : 120)) throw new Error(full ? 'Choose 1–10 full recordings.' : 'Choose 1–120 cuts.');
  const byId = new Map<string, VideoSource>();
  const validateFile = (file: File, label: string) => {
    if (!file || !Number.isSafeInteger(file.size) || file.size <= 0 || typeof file.arrayBuffer !== 'function') {
      throw new Error(`${label} must be a nonempty local file.`);
    }
  };
  const resolved = request.soundLayers ?? [];
  if (!Array.isArray(resolved) || resolved.length > 3) throw new Error('Choose at most three additional audio tracks.');
  if (settings.soundLayers !== undefined && (!Array.isArray(settings.soundLayers) || settings.soundLayers.length !== resolved.length)) {
    throw new Error('Reconnect all additional audio tracks before exporting.');
  }
  for (const [i, layer] of resolved.entries()) {
    const saved = settings.soundLayers?.[i];
    if (!layer || typeof layer.soundId !== 'string' || !layer.soundId.trim() ||
        (settings.soundLayers && (!saved || saved.soundId !== layer.soundId || saved.start !== layer.start || saved.volume !== layer.volume))) {
      throw new Error('Reconnect the requested additional audio track before exporting.');
    }
    validateFile(layer.file, 'Additional audio track');
    bounded(layer.start, 0, 300, 'Additional audio start');
    bounded(layer.volume, 0, 1, 'Additional audio volume');
  }
  for (const source of sources) {
    if (!source.id || byId.has(source.id)) throw new Error('Source IDs must be nonempty and unique.');
    validateFile(source.file, 'Recording');
    if(full&&source.file.size>NATIVE_RENDER_INPUT_LIMIT)throw new Error('Для полной записи нужен исходник не более 1,5 ГиБ. Видео не обрезано.');
    // A one-second metadata/container tolerance matches the import UI.
    bounded(source.duration, 0.001, 301, 'Recording duration (seconds)');
    bounded(source.width, 1, 16384, 'Source width');
    bounded(source.height, 1, 16384, 'Source height');
    byId.set(source.id, source);
  }
  if (full && settings.musicRanges !== undefined && !music) throw new Error('Подключите аудиофайл, чтобы сохранить вырезки звука.');
  if (music) {
    validateFile(music.file, 'Music');
    bounded(music.duration, 0.001, Number.MAX_SAFE_INTEGER, 'Music duration');
    if ((!full || settings.musicRanges === undefined) && settings.musicStart >= music.duration) throw new Error('Music start must be before the end of the music.');
  }
  let elapsed = 0;
  let previousFrame = 0;
  const ids = new Set<string>();
  const clips = segments.map((segment): PlannedClip => {
    if (!segment.id || ids.has(segment.id)) throw new Error('Cut IDs must be nonempty and unique.');
    ids.add(segment.id);
    const source = byId.get(segment.sourceId);
    if (!source) throw new Error(`Unknown recording for cut ${segment.id}.`);
    bounded(segment.start, 0, source.duration, 'Cut start');
    bounded(segment.duration, full ? 0.2 - 1e-9 : 1 / settings.fps, full ? 301 : 30, 'Cut duration');
    bounded(segment.score, 0, Number.MAX_SAFE_INTEGER, 'Cut score');
    if (!['audio', 'motion', 'manual', 'fallback'].includes(segment.reason)) throw new Error('Invalid cut reason.');
    if (segment.start + segment.duration > source.duration + EPSILON) throw new Error('A cut extends beyond its recording.');
    if (segment.punch !== undefined) parsePunch(segment.punch);
    if (segment.pan !== undefined) parsePan(segment.pan);
    if (segment.grade !== undefined) parseGrade(segment.grade);
    if (segment.kills !== undefined) parseKills(segment.kills);
    elapsed += segment.duration;
    // Round cumulative boundaries, not each duration independently: many cuts
    // must not accumulate seconds of drift relative to music/the requested end.
    const endFrame = !full ? Math.round(elapsed * settings.fps) : settings.videoCuts
      ? ceilingFrame(elapsed, settings.fps) : previousFrame + nativeFrameCount(segment.duration, settings.fps);
    const frames = endFrame - previousFrame;
    previousFrame = endFrame;
    return { source, segment, contentFrames: frames, frames, duration: frames / settings.fps };
  });
  if (!full) bounded(elapsed, 20 - EPSILON, 30 + EPSILON, 'Selected duration (seconds)');
  if (full && music) {
    const retained = audioRanges(music.duration, settings.musicStart, settings.musicRanges);
    // Separately rounded input sample boundaries can sum to slightly more than the
    // model's duration. Never discard the last sample to hit a video frame boundary.
    const samples = retained.reduce((n, r) => n + Math.round((r.start + r.duration) * 48000) - Math.round(r.start * 48000), 0);
    const musicFrames = ceilingFrame(Math.max(audioLength(retained), samples / 48000), settings.fps);
    const holdFrames = request.endWithVideo ? 0 : Math.max(0, musicFrames - previousFrame);
    // The final mixer already trims audio to the plan duration. Only a regular export can extend the last image.
    const last = clips[clips.length - 1];
    last.frames += holdFrames;
    last.duration = last.frames / settings.fps;
    fullVideoBitrate((previousFrame + holdFrames) / settings.fps, previousFrame / settings.fps);
    previousFrame += holdFrames;
  }
  return { ...dimensions, duration: full ? previousFrame / settings.fps : Math.min(30, previousFrame / settings.fps), clips };
}

/** The same window and push as pictureWindow()/punchScale(), written for FFmpeg. */
function closeUp(width: number, height: number, ratio: number, cropX: number, push?: Punch & { from: number }): string {
  const w = 2 * Math.round(Math.min(width, height * ratio) / 2), h = 2 * Math.round(Math.min(height, width / ratio) / 2);
  const zoom = push ? `(1+${number(push.scale - 1)}*(1-pow(1-clip((t-${number(push.at - push.from)})/${number(PUNCH_SECONDS)}\\,0\\,1)\\,3)))` : '1';
  return `crop=w=min(iw\\,ih*${number(ratio)}):h=min(ih\\,iw/${number(ratio)}):x=(iw-ow)*${number(cropX)}:y=(ih-oh)/2,` +
    `scale=w=2*trunc(${w}*${zoom}/2):h=2*trunc(${h}*${zoom}/2):eval=frame:flags=lanczos,crop=${w}:${h},setsar=1`;
}

/** Entire sharp image stays visible in blur/contain; only crop, a narrower shape and a push discard pixels. */
export function buildVideoFilter(settings: EditSettings, frames: number, contentFrames = frames,
  close?: { sourceRatio: number; from: number; punch?: Punch }, read?: { from: number; to: number }): string {
  const { width: w, height: h } = getOutputDimensions(settings);
  const duration = number(frames / settings.fps), cut = settings.cutTop ?? 0, below = settings.cutBottom ?? 0, stays = 1 - cut - below;
  // `read` is the piece on the clock of the input. A picture from before it is still standing there when the next one comes later: `fps` holds it until then.
  const head = `[0:v:0]${read ? `trim=end=${number(read.to)},` : ''}scale=trunc(iw*sar/2)*2:ih:flags=lanczos,setsar=1,` +
    // From here on what stays is the whole recording.
    (stays < 1 ? `crop=iw:2*trunc(ih*${number(stays)}/2):0:${below ? `(ih-oh)*${number(cut / (cut + below))}` : 'ih-oh'},` : '') +
    `fps=fps=${settings.fps}:start_time=${number(read?.from ?? 0)},` +
    (contentFrames < frames ? `trim=end_frame=${contentFrames},` : '') + `tpad=stop_mode=clone:stop_duration=${duration},` +
    `trim=end_frame=${frames},setpts=N/(${settings.fps}*TB)`;
  const contain = `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos`;
  const cover = `scale=${w}:${h}:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos`;
  const shaped = close && (close.punch || (settings.fit === 'blur' && settings.pictureShape !== undefined));
  if (shaped) {
    const push = close.punch && { ...close.punch, from: close.from };
    const ratio = settings.fit === 'crop' ? w / h : pictureRatio(w, h, close.sourceRatio / stays, 1, settings.fit === 'blur' ? settings.pictureShape : undefined);
    const picture = closeUp(w, h, ratio, settings.cropX, push);
    if (settings.fit === 'crop') return `${head},${picture},format=yuv420p,setsar=1[v]`;
    if (settings.fit === 'contain') return `${head},${picture},pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p,setsar=1[v]`;
    return `${head},split=2[bg][fg];[bg]${cover},crop=${w}:${h},gblur=sigma=24:steps=2[fill];` +
      `[fg]${picture}[sharp];[fill][sharp]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p,setsar=1[v]`;
  }
  if (settings.fit === 'blur') {
    return `${head},split=2[bg][fg];[bg]${cover},crop=${w}:${h},gblur=sigma=24:steps=2[fill];` +
      `[fg]${contain}[sharp];[fill][sharp]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p,setsar=1[v]`;
  }
  if (settings.fit === 'crop') {
    return `${head},${cover},crop=${w}:${h}:(iw-ow)*${number(settings.cropX)}:(ih-oh)/2,format=yuv420p,setsar=1[v]`;
  }
  return `${head},${contain},pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p,setsar=1[v]`;
}

type IntroLayer = {path:string;firstFrame:number};

/** Fade on the global clock first, then take the portion belonging to this clip. */
function addIntroLayer(args:string[],video:string,layer:IntroLayer,settings:EditSettings,index:number):string {
  const {fps}=settings,{height}=getOutputDimensions(settings),{y}=introTitleStrip(height,settings.introTitle?.y);
  const end=INTRO_TITLE_SECONDS*fps,fade=INTRO_TITLE_FADE_SECONDS*fps;
  args.push('-loop','1','-framerate',String(fps),'-i',layer.path);
  return video.replace(/\[v\]$/,'[beforeIntro]')+`;[${index}:v:0]format=rgba,`+
    `fade=t=out:s=${end-fade}:n=${fade}:alpha=1,trim=start_frame=${layer.firstFrame}:end_frame=${end},setpts=PTS-STARTPTS[intro];`+
    `[beforeIntro][intro]overlay=0:${y}:eof_action=pass:repeatlast=0:format=auto,format=yuv420p,setsar=1[v]`;
}

export type ClipCommandOptions = {
  inputPath: string; outputPath: string; segment: Segment;
  settings: EditSettings; frames: number; contentFrames?: number; hasAudio: boolean; videoBitrate?: number; logoPath?:string;
  originalAudioPath?: string;
  subtitleLayer?: StillsLayer;
  /** Title, counter and invitation. They lie under the captions. */
  overlayLayer?: StillsLayer;
  introLayer?: IntroLayer;
  /** Width / height of the recording, needed only for a shaped or pushed picture. */
  sourceRatio?: number;
  /** Milliseconds of fade that keep a hard cut in the game sound from clicking. */
  edges?: { start: boolean; end: boolean };
  /** The browser says that its picture has the full range of brightness, though it was put into the usual one. */
  narrowed?: boolean;
  /** The part of the recording heard here, when it is not that of the picture: see soundSpans(). */
  sound?: { start: number; duration: number };
};

/** Sound that begins later than its picture waits in silence for its own time instead of moving to the start. */
const ON_TIME = 'aresample=48000:async=1:first_pts=0';

/** A player puts a mono sound on both sides as loud as it is, FFmpeg's own conversion makes it 3 dB quieter. The mono sound is copied here; stereo stays as it is, more channels are mixed down as before. */
const STEREO = 'channel_layouts=stereo|mono,pan=stereo|FL=FL+FC|FR=FR+FC';

const EDGE_SECONDS = .01;
/** `seconds` is where the sound itself ends: the last picture may last a little longer, in silence. */
function edgeFades(edges: ClipCommandOptions['edges'], seconds: number): string {
  if (!edges || seconds < EDGE_SECONDS * 4) return '';
  return (edges.start ? `,afade=t=in:st=0:d=${EDGE_SECONDS}` : '') + (edges.end ? `,afade=t=out:st=${number(seconds - EDGE_SECONDS)}:d=${EDGE_SECONDS}` : '');
}

export function buildClipCommand(options: ClipCommandOptions): string[] {
  const { inputPath, outputPath, segment, settings, frames, hasAudio } = options;
  const duration = number(frames / settings.fps);
  const sound = options.sound ?? segment, zero = Math.min(segment.start, sound.start), picture = segment.start - zero, heard = sound.start - zero;
  // Read from the key picture before the piece, with the pictures and the sound in between; the filters begin and end the piece.
  const args = ['-noaccurate_seek', '-ss', number(zero), '-threads', '1', '-i', inputPath];
  if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  const opacity=logoOpacity(settings.logoOpacity);
  if(opacity>0&&!options.logoPath)throw new Error('Не найден логотип для сохранения видео.');
  if(opacity>0)args.push('-loop','1','-framerate',String(settings.fps),'-i',options.logoPath!);
  const full = settings.keepFullVideo === true;
  const pcmEnd = number((options.contentFrames ?? frames) / settings.fps);
  const audio = `[${hasAudio ? `0:a:0]atrim=start=${number(heard)}:end=${number(heard + sound.duration)},${heard > 0 ? `asetpts=PTS-${number(heard)}/TB,` : ''}` : '1:a:0]'}${ON_TIME},` +
    `aformat=sample_fmts=${full ? 'flt' : 's16'}:${STEREO},apad,atrim=duration=${pcmEnd}${edgeFades(options.edges, Math.min(Number(pcmEnd), sound.duration))}[a]`;
  let video=buildVideoFilter(settings,frames,options.contentFrames,options.sourceRatio===undefined?undefined:{sourceRatio:options.sourceRatio,from:segment.start,punch:segment.punch},{from:picture,to:picture+segment.duration});
  // Without the graphics card the light of the scene is still corrected.
  if(segment.grade)video=video.replace(/format=yuv420p,setsar=1\[v\]$/,`format=yuv420p,${gradeLut(segment.grade)},setsar=1[v]`);
  if(opacity>0){
    const {width,height}=getOutputDimensions(settings),box=brandGeometry(width,height,settings.logoY);
    const index=hasAudio?1:2;
    video=video.replace(/\[v\]$/,'[basevideo]')+`;[${index}:v:0]format=rgba,scale=${box.width}:${box.height}:flags=lanczos,colorchannelmixer=aa=${number(opacity)}[brand];[basevideo][brand]overlay=${box.x}:${box.y}:shortest=1:format=auto,format=yuv420p,setsar=1[v]`;
  }
  let next=1+Number(!hasAudio)+Number(opacity>0);
  if(options.introLayer)video=addIntroLayer(args,video,options.introLayer,settings,next++);
  for (const [name, stills] of [['Top', options.overlayLayer], ['Subs', options.subtitleLayer]] as const) {
    if (!stills) continue;
    // These manifests are generated internally, never derived from user paths or subtitle text.
    const index = next++, before = `[before${name}]`, scaled = `[${name.toLowerCase()}]`, {y,upscale}=stills;
    args.push('-f', 'concat', '-safe', '0', '-i', stills.path);
    const layer=upscale?`;[${index}:v:0]scale=${upscale.width}:${upscale.height}:flags=bicubic${scaled}`:'';
    video = video.replace(/\[v\]$/, before) + `${layer};${before}${upscale?scaled:`[${index}:v:0]`}overlay=0:${y}:eof_action=repeat,format=yuv420p,setsar=1[v]`;
  }
  args.push('-filter_complex_threads', '1', '-filter_complex', `${video};${audio}`,
    '-map', '[v]', '-map', '[a]', '-t', duration,
    '-c:v', 'libx264', '-preset', settings.keepFullVideo === true ? 'superfast' : 'veryfast',
    ...(settings.keepFullVideo === true
      ? ['-b:v', String(options.videoBitrate ?? fullVideoBitrate(frames / settings.fps)),
        '-maxrate', String(options.videoBitrate ?? fullVideoBitrate(frames / settings.fps)),
        '-bufsize', String(2 * (options.videoBitrate ?? fullVideoBitrate(frames / settings.fps)))]
      : ['-crf', '18']), '-threads', '1',
    '-pix_fmt', 'yuv420p', '-r', String(settings.fps), '-fps_mode', 'cfr',
    // Float PCM in full mode retains AAC overshoots until the final volume mix.
    // Legacy PCM stays unchanged; both avoid AAC priming at every cut.
    '-c:a', full ? 'pcm_f32le' : 'pcm_s16le', '-ar', '48000', '-ac', '2', '-map_metadata', '-1', outputPath);
  return args;
}

/** The usual colours of a video, written into the stream and beside it. The pictures themselves are copied. */
const USUAL_COLOURS = ['-bsf:v', 'h264_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1',
  '-color_range', 'tv', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'];

/** Native video is already framed/encoded. Only decode audio to priming-free PCM. */
export function buildNativeClipCommand(options: Omit<ClipCommandOptions, 'videoBitrate'>): string[] {
  const { inputPath, outputPath, frames, settings, hasAudio } = options;
  const full = settings.keepFullVideo === true, sound = options.sound ?? options.segment;
  const duration = number(frames / settings.fps);
  const args = ['-threads', '1', '-i', inputPath];
  // The picture was read by the clock of the file. FFmpeg would count from the first packet, and a recording that does not begin at zero would sound too early.
  if (hasAudio && options.originalAudioPath) args.push('-seek_timestamp', '1', '-ss', number(sound.start), '-t', number(sound.duration), '-i', options.originalAudioPath);
  const pcmEnd = number((options.contentFrames ?? frames) / settings.fps);
  if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  args.push('-filter_complex_threads', '1', '-filter_complex',
    `[${hasAudio && !options.originalAudioPath ? '0:a:0' : '1:a:0'}]${ON_TIME},aformat=sample_fmts=${full ? 'flt' : 's16'}:${STEREO},` +
    `apad,atrim=duration=${pcmEnd}${edgeFades(options.edges, Math.min(Number(pcmEnd), sound.duration))}[a]`,
    '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', ...(options.narrowed ? USUAL_COLOURS : []), '-c:a', full ? 'pcm_f32le' : 'pcm_s16le', '-ar', '48000', '-ac', '2',
    '-t', duration, '-map_metadata', '-1', outputPath);
  return args;
}

export function buildConcatManifest(clipCount: number, durations?: readonly number[]): string {
  if (!Number.isInteger(clipCount) || clipCount < 1 || clipCount > 120) throw new Error('Invalid clip count.');
  if (durations && (durations.length !== clipCount || durations.some(value => !Number.isFinite(value) || value <= 0))) {
    throw new Error('Invalid concat durations.');
  }
  // QuickTime pieces keep the exact clock of a frame. Matroska rounds it to whole milliseconds,
  // and frames of the finished file lasted 16 or 17 ms by turns.
  // Explicit frame-derived durations keep the joints exact across many cuts.
  // Only generated names, never names or paths from a user file.
  return Array.from({ length: clipCount }, (_, i) => `file 'clip-${i}.mov'` +
    (durations ? `\nduration ${number(durations[i])}` : '')).join('\n') + '\n';
}

export type FinalCommandOptions = {
  listPath: string; outputPath: string; musicPath: string | null;
  soundLayers?: { path: string; start: number; volume: number }[];
  settings: EditSettings; duration: number;
};

/** The waves between the samples rise higher than the samples, and the encoder adds to them: loud shots came out 5 dB over the top and crackled.
 * The limiter sees them at four times the rate and leaves them room. */
const CEILING = 'aresample=192000,alimiter=limit=0.84:level=0:latency=1,aresample=48000';

export function buildFinalCommand({ listPath, outputPath, musicPath, soundLayers = [], settings, duration }: FinalCommandOptions): string[] {
  // Defense in depth: manual trim/container tolerances must never allow a
  // requested output longer than the product's hard thirty-second ceiling.
  if (settings.keepFullVideo === true) bounded(duration, 0.2, 3600, 'Full output duration');
  const outputDuration = settings.keepFullVideo === true ? duration : Math.min(duration, 30);
  const end = number(outputDuration);
  const args = ['-f', 'concat', '-safe', '1', '-i', listPath];
  const ranges = settings.keepFullVideo ? settings.musicRanges : undefined;
  if (musicPath) {
    // Explicit ranges are absolute; an input seek/limit would shift or lose later excerpts.
    if (!ranges) args.push('-ss', number(settings.musicStart), '-t', end);
    args.push('-i', musicPath);
  }
  const mixInputs = ['[game]'];
  let audio = `[0:a:0]volume=${number(settings.gameVolume)},${settings.keepFullVideo ? 'apad,' : ''}atrim=duration=${end},asetpts=PTS-STARTPTS[game]`;
  if (musicPath) {
    audio += `;[1:a:0]aresample=48000,aformat=${STEREO},asetpts=PTS-STARTPTS,`;
    if (ranges?.length) {
      const labels = ranges.map((_, i) => `[r${i}]`);
      if (ranges.length > 1) audio += `asplit=${ranges.length}${labels.join('')};`;
      audio += ranges.map((range, i) => (ranges.length > 1 ? labels[i] : '') +
        `atrim=start_sample=${Math.round(range.start * 48000)}:end_sample=${Math.round((range.start + range.duration) * 48000)},asetpts=N/SR/TB[p${i}];`
      ).join('');
      audio += ranges.map((_, i) => `[p${i}]`).join('') + `concat=n=${ranges.length}:v=0:a=1,`;
    }
    audio += `apad,atrim=duration=${end},volume=${number(settings.musicVolume)}` +
      (settings.keepFullVideo ? '' : `,afade=t=in:st=0:d=0.18,afade=t=out:st=${number(Math.max(0, outputDuration - 0.25))}:d=0.25`) + '[music]';
    mixInputs.push('[music]');
  }
  const activeLayers = soundLayers.filter(layer => layer.start < outputDuration && layer.volume > 0);
  for (const [i, layer] of activeLayers.entries()) {
    const delay = Math.round(layer.start * 48000);
    const length = Math.round(outputDuration * 48000) - delay;
    args.push('-t', end, '-i', layer.path);
    audio += `;[${1 + Number(!!musicPath) + i}:a:0]aresample=48000,aformat=sample_fmts=flt:${STEREO},` +
      `atrim=end_sample=${length},asetpts=N/SR/TB,volume=${number(layer.volume)}[tone${i}]`;
    // Stream silence instead of buffering up to five minutes of samples in adelay.
    if (delay) audio += `;anullsrc=r=48000:cl=stereo,atrim=end_sample=${delay},aformat=sample_fmts=flt[gap${i}];` +
      `[gap${i}][tone${i}]concat=n=2:v=0:a=1[layer${i}]`;
    mixInputs.push(delay ? `[layer${i}]` : `[tone${i}]`);
  }
  // A finished track that plays alone, like the mix of an automatic reel, stays as it was made, sample for sample.
  const finished = !settings.gameVolume && !activeLayers.length;
  if (mixInputs.length > 1) {
    audio += `;${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,${finished ? 'alimiter=limit=0.95:level=0:latency=1' : CEILING}[a]`;
  } else {
    audio += `;[game]${finished ? 'anull' : CEILING}[a]`;
  }
  args.push('-filter_complex_threads', '1', '-filter_complex', audio, '-map', '0:v:0', '-map', '[a]',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', settings.keepFullVideo === true && outputDuration <= 60 ? '256k' : '192k', '-ar', '48000', '-ac', '2',
    '-t', end, '-movflags', '+faststart', '-use_editlist', '1', '-map_metadata', '-1', outputPath);
  return args;
}

/** The picture is copied packet by packet; only the sound is encoded, like in the export above. */
export function buildSoundCommand({ videoPath, soundPath, outputPath, duration }: { videoPath: string; soundPath: string; outputPath: string; duration: number }): string[] {
  bounded(duration, 0.2, 3600, 'Full output duration');
  const end = number(duration);
  return ['-i', videoPath, '-i', soundPath, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-af', `aresample=48000,apad,atrim=duration=${end}`,
    '-c:a', 'aac', '-b:a', duration <= 60 ? '256k' : '192k', '-ar', '48000', '-ac', '2', '-t', end, '-movflags', '+faststart', '-use_editlist', '1', '-map_metadata', '-1', outputPath];
}

/** core 0.12.10 exposes a wrapper ffprobe API but cannot execute it.
 * Nothing is decoded: this core has no AV1 decoder, and the cover of a song may be damaged. A file without
 * sound leaves the map empty, FFmpeg then takes the picture by itself; -c copy keeps it from decoding that. */
export function buildAudioProbeCommand(path: string): string[] {
  return ['-hide_banner', '-loglevel', 'info', '-threads', '1', '-i', path, '-map', '0:a:0?', '-c', 'copy', '-t', '0', '-f', 'null', '-'];
}

export function isAudioStreamLog(message: string): boolean {
  return /^\s*Stream #0:\d+[^:\r\n]*:\s*Audio:/m.test(message);
}

export function parseProbeDuration(message: string): number | null {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null;
}

export function validateFullOutputDuration(actual: number, planned: number, sources: readonly Pick<VideoSource, 'duration'>[], fps: OutputFps): void {
  const original = sources.reduce((sum, source) => sum + source.duration, 0);
  // FFmpeg metadata is rounded to 10ms; AAC may extend the container by one packet.
  // Video itself is CFR and verified natively per packet / via the software frame filter.
  if (!Number.isFinite(actual) || actual < original - 0.011 || Math.abs(actual - planned) > 0.035
    || actual - original > sources.length / fps + 0.035) {
    throw new Error(`Full video duration verification failed (${actual}s; expected ${planned}s). No partial video will be returned.`);
  }
}

type Job = { cancelled: boolean; controller: AbortController };
let encoder: FFmpeg | null = null;
let active: Job | null = null;
const abortError = () => new DOMException('Encoding cancelled.', 'AbortError');
function checkJob(job: Job): void { if (job.cancelled) throw abortError(); }

/** Hard stop, including load/mount/exec; the next operation creates a fresh worker. */
export function cancelEncoder(): void {
  if (active) { active.cancelled = true; active.controller.abort(); }
  const old = encoder;
  encoder = null;
  old?.terminate();
}

function progressReporter(callback?: ProgressCallback): (progress: number, message: string) => void {
  let last = 0;
  return (progress, message) => {
    last = Math.max(last, Math.min(1, Math.max(0, progress)));
    // Consumer UI callbacks must not throw inside the worker's message handler.
    try { callback?.({ progress: last, message }); } catch { /* UI owns its errors. */ }
  };
}

async function exclusive<T>(signal: AbortSignal | undefined, work: (job: Job) => Promise<T>): Promise<T> {
  if (signal?.aborted) throw abortError();
  if (active) throw new Error('The encoder is busy. Wait for the current task or cancel it first.');
  const job: Job = { cancelled: false, controller: new AbortController() };
  active = job;
  const abort = () => cancelEncoder();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    checkJob(job);
    const result = await work(job);
    checkJob(job);
    return result;
  } catch (error) {
    if (job.cancelled) throw abortError();
    // Recover from failed loads, corrupt inputs, and partial FS operations too.
    const old = encoder;
    encoder = null;
    old?.terminate();
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    signal?.removeEventListener('abort', abort);
    if (active === job) active = null;
  }
}

/** A server may never answer. The waiting ends when the work is stopped, or after three minutes. */
export async function answered<T>(work: Promise<T>, signal: AbortSignal, limitMs = 180_000): Promise<T> {
  let limit: ReturnType<typeof setTimeout> | undefined, stop = () => {};
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      stop = () => reject(abortError());
      signal.addEventListener('abort', stop, { once: true });
      if (signal.aborted) stop();
      limit = setTimeout(() => reject(new Error('no answer in 3 minutes')), limitMs);
    })]);
  } finally { clearTimeout(limit); signal.removeEventListener('abort', stop); }
}

/** FFmpeg ends a command by leaving the core from the middle of its work, and what the command had on the stack stays there
 * for good. The whole stack is 64 KB, so after a hundred pieces, or forty without the encoder of the browser, the next command
 * wrote past its end ("memory access out of bounds"). Here every command gives its place back. */
export function mendCore(code: string): string {
  if ((globalThis as any).LAB_OLD) return code;
  return code.replace('function exec(..._args){', 'function exec(..._args){const place=stackSave();try{return execOnce(..._args)}finally{stackRestore(place)}}function execOnce(..._args){');
}

async function loadEncoder(job: Job): Promise<FFmpeg> {
  checkJob(job);
  if (encoder?.loaded) return encoder;
  const { signal } = job.controller;
  const unavailable = (error: unknown) => { checkJob(job); return new Error(`Could not load the local video encoder. Check that ffmpeg assets are cached/available. ${String(error)}`); };
  const { FFmpeg } = await answered(import('@ffmpeg/ffmpeg'), signal).catch(error => { throw unavailable(error); });
  checkJob(job);
  const ff = new FFmpeg();
  encoder = ff;
  const asset = (path: string) => new URL(`${import.meta.env.BASE_URL}ffmpeg/${path}`, location.origin).href;
  try {
    // A worker whose file is missing never answers, so the files are asked for first.
    let core = '';
    for (const path of ['ffmpeg/worker.js', 'core/ffmpeg-core.js']) {
      const answer = await answered(fetch(asset(path), { signal }), signal);
      if (!answer.ok || /text\/html/i.test(answer.headers.get('content-type') ?? '')) throw new Error(`${path}: ${answer.status}`);
      core = await answered(answer.text(), signal);
    }
    checkJob(job);
    const coreURL = URL.createObjectURL(new Blob([mendCore(core)], { type: 'text/javascript' }));
    try {
      await answered(ff.load({
        classWorkerURL: asset('ffmpeg/worker.js'),
        coreURL,
        wasmURL: asset('core/ffmpeg-core.wasm'),
      }), signal);
    } finally { URL.revokeObjectURL(coreURL); }
  } catch (error) {
    if (encoder === ff) encoder = null;
    try { ff.terminate(); } catch { /* it never started */ }
    throw unavailable(error);
  }
  checkJob(job);
  return ff;
}

export async function warmEncoder(onProgress?: ProgressCallback, signal?: AbortSignal): Promise<void> {
  return exclusive(signal, async (job) => {
    const report = progressReporter(onProgress);
    report(0, 'Loading local encoder…');
    await loadEncoder(job);
    report(1, 'Encoder ready');
  });
}

/** Without the encoder of the browser a second of video takes up to twenty seconds of work, so a long recording gets all the time
 * it needs. Only an encoder that has said nothing at all for this long is taken for a stuck one. */
const SILENT_MS = 8 * 60 * 1000;

export async function execChecked(ff: Pick<FFmpeg, 'on' | 'off' | 'exec' | 'terminate'>, args: string[], job: Job, duration: number,
  onProgress: (fraction: number) => void): Promise<number | null> {
  checkJob(job);
  const logs: string[] = [];
  let size: number | null = null, timer: ReturnType<typeof setTimeout> | undefined;
  let stuck: (error: Error) => void = () => {};
  const silence = new Promise<never>((_, reject) => { stuck = reject; });
  // The worker is stopped too: it would not answer the cleaning up either, and the reason would never be shown.
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => { stuck(new Error('Локальный кодировщик не отвечает более 8 минут.')); ff.terminate(); }, SILENT_MS); };
  const log = ({ message }: LogEvent) => {
    alive();
    const match = /Lsize=\s*(\d+)\s*(kB|KiB)/.exec(message);
    if (match) size = Number(match[1]) * 1024;
    logs.push(message); if (logs.length > 12) logs.shift();
  };
  const progress = ({ time }: ProgressEvent) => {
    alive();
    if (Number.isFinite(time)) onProgress(Math.min(0.99, Math.max(0, time / 1_000_000 / duration)));
  };
  ff.on('log', log);
  ff.on('progress', progress);
  alive();
  try {
    const status = await Promise.race([ff.exec(args), silence]);
    checkJob(job);
    if (status !== 0) throw new Error(`Video encoder failed (exit ${status}). ${logs.slice(-6).join('\n')}`);
    return size;
  } finally {
    clearTimeout(timer);
    ff.off('log', log);
    ff.off('progress', progress);
  }
}

export function validateFullVideoTrackMetadata(duration: number, width: number, height: number,
  packetCount: number, plan: RenderPlan): void {
  const original = plan.clips.reduce((sum, clip) => sum + clip.segment.duration, 0);
  const expectedPackets = plan.clips.reduce((sum, clip) => sum + clip.frames, 0);
  // Matroska's millisecond timebase can shift the last packet boundary by 1ms.
  // Permit that mux-only rounding, but never a missing frame: count every final MP4 packet.
  const muxTolerance = 0.002 + 1e-9;
  if (!Number.isFinite(duration) || Math.abs(duration - plan.duration) > muxTolerance
    || duration < original - muxTolerance || packetCount !== expectedPackets
    || width !== plan.width || height !== plan.height) {
    throw new Error(`Full output video track verification failed (${duration}s, ${width}×${height}, ${packetCount}/${expectedPackets} frames); no partial result will be returned.`);
  }
}

type PictureFacts = { duration: number; width: number; height: number; packetCount: number };
async function pictureFacts(blob: Blob): Promise<PictureFacts> {
  const { Input, BlobSource, MP4 } = await import('mediabunny');
  const input = new Input({ formats: [MP4], source: new BlobSource(blob, { maxCacheSize: 4 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('Full output has no video track.');
    return { duration: await input.computeDuration([video]), width: await video.getDisplayWidth(), height: await video.getDisplayHeight(), packetCount: (await video.computePacketStats()).packetCount };
  } finally { input.dispose(); }
}

/** Another sound for a finished video. The picture stays the same to the last packet. */
export async function replaceSound(video: Blob, sound: File, duration: number, { signal, onProgress }: { signal?: AbortSignal; onProgress?: ProgressCallback } = {}): Promise<Blob> {
  return exclusive(signal, async (job) => {
    const report = progressReporter(onProgress);
    report(0, 'Loading local encoder…');
    const before = await pictureFacts(video), ff = await loadEncoder(job), folder = '/sound', output = '/resound.mp4';
    try {
      await ff.createDir(folder);
      const blobs = [{ name: 'video', data: new File([video], 'video') }, { name: 'sound', data: sound }];
      let mounted = false;
      try { mounted = await ff.mount('WORKERFS' as Parameters<FFmpeg['mount']>[0], { blobs }, folder); } catch { checkJob(job); }
      if (!mounted) for (const { name, data } of blobs) await ff.writeFile(`${folder}/${name}`, new Uint8Array(await data.arrayBuffer()));
      checkJob(job);
      await execChecked(ff, buildSoundCommand({ videoPath: `${folder}/video`, soundPath: `${folder}/sound`, outputPath: output, duration }), job, duration, fraction => report(.1 + fraction * .8, 'Mixing music and packaging MP4…'));
      const data = await ff.readFile(output);
      checkJob(job);
      if (!(data instanceof Uint8Array) || !data.byteLength) throw new Error('The encoder produced an empty MP4.');
      const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: 'video/mp4' }), after = await pictureFacts(blob);
      if (after.packetCount !== before.packetCount || after.width !== before.width || after.height !== before.height || Math.abs(after.duration - before.duration) > .002 + 1e-9) throw new Error('Картинка изменилась при замене звука. Прошлый ролик остаётся.');
      report(1, 'MP4 ready');
      return blob;
    } finally {
      // The next job starts with a fresh heap, as after an export.
      if (encoder === ff) { encoder = null; ff.terminate(); }
    }
  });
}

/** Inspect the actual video track, not just the audio/container duration or requested plan. */
async function verifyFullVideoTrack(blob: Blob, plan: RenderPlan, job: Job): Promise<void> {
  const { Input, BlobSource, MP4 } = await import('mediabunny');
  const input = new Input({ formats: [MP4], source: new BlobSource(blob, { maxCacheSize: 4 * 1024 * 1024 }) });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const abort = () => input.dispose();
  job.controller.signal.addEventListener('abort', abort, { once: true });
  try {
    await Promise.race([
      (async () => {
        checkJob(job);
        const video = await input.getPrimaryVideoTrack();
        if (!video) throw new Error('Full output has no video track.');
        const duration = await input.computeDuration([video]);
        const width = await video.getDisplayWidth(), height = await video.getDisplayHeight();
        const stats = await video.computePacketStats(); // Metadata-only scan: no decoding or full-file byte copy.
        validateFullVideoTrackMetadata(duration, width, height, stats.packetCount, plan);
        checkJob(job);
      })(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => {
        input.dispose(); reject(new Error('Full output video-track verification exceeded 30 seconds.'));
      }, 30_000); }),
    ]);
  } finally {
    clearTimeout(timer);
    job.controller.signal.removeEventListener('abort', abort);
    input.dispose();
  }
}

/** Pieces that continue each other must not get a dip; only real jumps are softened. */
export function soundEdges(clips: readonly Pick<PlannedClip, 'segment'>[], index: number) {
  const joined = (a?: Segment, b?: Segment) => !!a && !!b && a.sourceId === b.sourceId && Math.abs(a.start + a.duration - b.start) < 1e-6;
  const own = clips[index].segment;
  return { start: !joined(clips[index - 1]?.segment, own), end: !joined(own, clips[index + 1]?.segment) };
}

/**
 * A piece lasts whole pictures, up to one more or less than its part of the recording. Where the next piece goes on with the same
 * recording, its sound begins exactly where this one stopped, so that nothing is missing or silent between them.
 */
export function soundSpans(clips: readonly Pick<PlannedClip, 'segment' | 'contentFrames'>[], fps: number): { start: number; duration: number }[] {
  let next = 0;
  return clips.map(({ segment, contentFrames }, i) => {
    const edges = soundEdges(clips, i), seconds = contentFrames / fps, start = edges.start ? segment.start : next;
    next = start + seconds;
    return { start, duration: edges.end ? Math.min(seconds, segment.start + segment.duration - start) : seconds };
  });
}

export async function exportVideo(request: ExportRequest): Promise<ExportResult> {
  const plan = validateExportRequest(request);
  return exclusive(request.signal, async (job) => {
    const report = progressReporter(request.onProgress);
    report(0, 'Loading local encoder…');
    const ff = await loadEncoder(job);
    const root = '/render';
    const inputDir = `${root}/input`;
    const files = new Set<string>();
    let mounted = false;
    let workerFS: boolean | undefined;
    let rootCreated = false;
    let inputCreated = false;
    let overlay: OverlayPainter | undefined;
    let clarity: Clarity | null | undefined;
    const remove = async (path: string) => { await ff.deleteFile(path); files.delete(path); };
    const releaseInput = async () => {
      checkJob(job);
      if (mounted) { await ff.unmount(inputDir); mounted = false; }
      for (const path of files) if (path.startsWith(`${inputDir}/`)) await remove(path);
    };
    const mountFiles = async (blobs: {name: string; data: File}[]): Promise<void> => {
      checkJob(job);
      if (workerFS !== false) {
        try {
          // Named Blob entry supports even hostile/duplicate original filenames;
          // File is still structured-cloned lazily, never arrayBuffer()'d here.
          mounted = await ff.mount('WORKERFS' as Parameters<FFmpeg['mount']>[0], {
            blobs,
          }, inputDir);
          workerFS = mounted;
        } catch {
          checkJob(job);
          workerFS = false;
        }
      }
      checkJob(job);
      if (!mounted) {
        if (blobs.reduce((sum, blob) => sum + blob.data.size, 0) > MAX_FALLBACK_BYTES) {
          throw new Error('WORKERFS is unavailable in this browser/encoder. The memory-copy fallback is limited to 64 MiB total per mount. Use a desktop browser with WORKERFS support, or make a smaller local recording first.');
        }
        for (const {name, data: blob} of blobs) {
          const data = new Uint8Array(await blob.arrayBuffer());
          checkJob(job);
          files.add(`${inputDir}/${name}`);
          await ff.writeFile(`${inputDir}/${name}`, data);
        }
      }
    };
    const mountInput = async (file: File, original?: File): Promise<string> => {
      await mountFiles([{name:'input',data:file}, ...(original ? [{name:'original',data:original}] : [])]);
      return `${inputDir}/input`;
    };
    const probeAudio = async (path: string): Promise<boolean> => {
      checkJob(job);
      let hasAudio = false;
      const logs: string[] = [];
      const log = ({ message }: LogEvent) => {
        if (isAudioStreamLog(message)) hasAudio = true;
        logs.push(message);
        if (logs.length > 6) logs.shift();
      };
      ff.on('log', log);
      try {
        // A zero-duration null transcode prints stream metadata without reading
        // the full recording or relying on this core's nonfunctional ffprobe.
        const status = await ff.exec(buildAudioProbeCommand(path), 30_000);
        checkJob(job);
        if (status !== 0) {
          throw new Error(`Could not inspect the recording's audio (exit ${status}). Try a standard MP4, MOV, or WebM file. ${logs.join('\n')}`);
        }
        return hasAudio;
      } finally {
        ff.off('log', log);
      }
    };
    try {
      await ff.createDir(root); rootCreated = true;
      await ff.createDir(inputDir); inputCreated = true;
      const audioBySource = new Map<string, boolean>();
      const full = request.settings.keepFullVideo === true;
      const edited = full && request.settings.videoCuts === true;
      const videoBitrate = full ? fullVideoBitrate(plan.duration, plan.clips.reduce((sum, clip) =>
        sum + clip.contentFrames / request.settings.fps, 0)) : undefined;
      const introText=request.settings.introTitle?.look==='heavy'?'':activeIntroText(request.settings.introTitle);
      const over=planOverlay(request.settings,request.segments,plan.duration);
      if(over){overlay=await answered(openOverlay(over,plan.width,plan.height,job.controller.signal),job.controller.signal);checkJob(job);}
      const introPath=`${root}/intro-title.png`;
      async function prepareIntroLayer(firstFrame:number):Promise<IntroLayer>{
        if(!files.has(introPath)){
          const png=await introTitlePng(introText,plan.width,plan.height,request.settings.introTitle?.y);
          checkJob(job);files.add(introPath);await ff.writeFile(introPath,png);
        }
        return {path:introPath,firstFrame};
      }
      const clipWeight=.78;
      let intermediateBytes = 0;
      let completed = 0;
      let outputFrame = 0;
      const spans = edited ? soundSpans(plan.clips, request.settings.fps) : undefined;
      for (let i = 0; i < plan.clips.length; i++) {
        checkJob(job);
        const clip = plan.clips[i];
        let input = await mountInput(clip.source.file);
        let hasAudio = false;
        if (request.settings.gameVolume > 0) {
          if (!audioBySource.has(clip.source.id)) audioBySource.set(clip.source.id, await probeAudio(input));
          hasAudio = audioBySource.get(clip.source.id)!;
        }
        const output = `${root}/clip-${i}.mov`;
        files.add(output);
        const message = edited ? `Обрабатываю фрагмент ${i + 1}/${plan.clips.length}…` : full ? `Обрабатываю запись целиком ${i + 1}/${plan.clips.length}…`
          : `Rendering cut ${i + 1}/${plan.clips.length}…`;
        report(0.05 + clipWeight * completed / plan.duration, message);
        const onClipProgress = (fraction: number) => report(0.05 + clipWeight *
          (completed + clip.duration * fraction) / plan.duration, message);
        let native: File | null = null, narrowed = false;
        if (full && clip.source.file.size <= NATIVE_RENDER_INPUT_LIMIT) {
          if (clarity === undefined) clarity = openClarity(); // One answer for the whole video: null means that this browser has none.
          // Null alone permits software fallback. Codec/data/timeout failures must
          // remain visible rather than silently restarting an expensive encode.
          native = await nativeEncodeVideo(clip.source.file, {
            width: plan.width, height: plan.height, duration: clip.segment.duration, fps: request.settings.fps,
            framing: { fit: request.settings.fit, cropX: request.settings.cropX, shape: request.settings.pictureShape, cutTop: request.settings.cutTop, cutBottom: request.settings.cutBottom }, videoBitrate, punch: clip.segment.punch, pan: clip.segment.pan, clarity, grade: clip.segment.grade,
            cut: { start: clip.segment.start, sourceDuration: clip.source.duration, contentFrames: clip.contentFrames, outputFrames: clip.frames },
            logoOpacity:request.settings.logoOpacity, logoY:request.settings.logoY, subtitles: request.subtitles, firstOutputFrame: outputFrame,
            introText, introY: request.settings.introTitle?.y, captions: request.settings.captions, overlay,
            signal: job.controller.signal, onProgress: fraction => onClipProgress(fraction * 0.9), onNarrowed: () => { narrowed = true; },
          });
          checkJob(job);
        }
        if (native) {
          await releaseInput();
          input = await mountInput(native, hasAudio ? clip.source.file : undefined);
        }
        const logoPath=`${root}/hsoftt.png`;
        if(!native&&logoOpacity(request.settings.logoOpacity)>0&&!files.has(logoPath)){
          const bytes=await loadBrandBytes(job.controller.signal);checkJob(job);files.add(logoPath);await ff.writeFile(logoPath,bytes);
        }
        const clipAssets: string[] = [];
        const keep = async (path: string, data: string | Uint8Array<ArrayBuffer>) => {
          checkJob(job);
          files.add(path); clipAssets.push(path);
          await ff.writeFile(path, data);
        };
        const {fps} = request.settings, {signal} = job.controller;
        const subtitleLayer = native ? undefined : await prepareSubtitleLayer(request.subtitles, outputFrame, clip.frames,
          fps, plan.width, plan.height, root, keep, signal, request.settings.captions);
        const overlayLayer = native ? undefined : await prepareOverlayLayer(overlay, outputFrame, clip.frames, fps, plan.width, plan.height, root, keep, signal);
        const introLayer=!native&&introText&&outputFrame<INTRO_TITLE_SECONDS*request.settings.fps
          ?await prepareIntroLayer(outputFrame):undefined;
        const options = { subtitleLayer, overlayLayer, introLayer, inputPath: input, outputPath: output, segment: clip.segment,
          settings: request.settings, frames: clip.frames, contentFrames: clip.contentFrames, hasAudio, videoBitrate,logoPath,
          sourceRatio: clip.source.width / clip.source.height, edges: edited ? soundEdges(plan.clips, i) : undefined, sound: spans?.[i], narrowed,
          originalAudioPath: native && hasAudio ? `${inputDir}/original` : undefined };
        const bytes = await execChecked(ff, native ? buildNativeClipCommand(options) : buildClipCommand(options),
          job, clip.duration, fraction => onClipProgress(native ? 0.9 + fraction * 0.1 : fraction));
        await releaseInput();
        if (full) {
          // The encode summary reports the actual muxed size (rounded up here).
          // Older cores without that summary are checked via a bounded readback.
          intermediateBytes += bytes === null ? (await ff.readFile(output)).length : bytes + 1024;
          if (intermediateBytes > FULL_INTERMEDIATE_LIMIT) throw new Error('Full video intermediates exceed 250 MiB. No partial video will be returned.');
        }
        for (const path of clipAssets) await remove(path);
        outputFrame += clip.frames;
        completed += clip.duration;
      }
      const output=`${root}/hitori-cut.mp4`, finalDuration=plan.duration;
      const music = request.settings.musicVolume > 0 ? request.music : null;
      const musicPath = music ? `${inputDir}/input` : null;
      const layers = request.soundLayers ?? [];
      const blobs = [...(music ? [{name:'input', data:music.file}] : []),
        ...layers.map((layer, i) => ({name:`layer-${i}`, data:layer.file}))];
      if (blobs.length) await mountFiles(blobs);
      if (musicPath && !await probeAudio(musicPath)) throw new Error('The chosen music file has no audio track.');
      const soundLayers = layers.map(({start, volume}, i) => ({path:`${inputDir}/layer-${i}`, start, volume}));
      for (const layer of soundLayers) if (!await probeAudio(layer.path)) throw new Error('An additional track has no audio.');
      const list = `${root}/cuts.txt`;
      files.add(list);
      await ff.writeFile(list, buildConcatManifest(plan.clips.length, plan.clips.map(clip => clip.duration)));
      files.add(output);
      const cmd=buildFinalCommand({listPath:list,outputPath:output,musicPath,soundLayers,settings:request.settings,duration:plan.duration});
      report(0.84, 'Mixing music and packaging MP4…');
      await execChecked(ff,cmd,job,finalDuration,fraction=>report(0.84+fraction*.15,'Mixing music and packaging MP4…'));
      checkJob(job);
      let actualDuration = finalDuration;
      if (full) {
        let probed: number | null = null;
        const log = ({ message }: LogEvent) => { probed = parseProbeDuration(message) ?? probed; };
        ff.on('log', log);
        try {
          const status = await ff.exec(buildAudioProbeCommand(output), 30_000);
          checkJob(job);
          if (status !== 0 || probed === null) throw new Error('Could not verify the full output duration. No partial video will be returned.');
          validateFullOutputDuration(probed, finalDuration, edited || plan.clips.some(c => c.frames > c.contentFrames)
            ? [{ duration: finalDuration }] : request.sources, request.settings.fps);
          actualDuration = probed;
        } finally { ff.off('log', log); }
      }
      // Delete intermediates before transferring final bytes out of WASM.
      await releaseInput();
      for (let i = 0; i < plan.clips.length; i++) await remove(`${root}/clip-${i}.mov`);
      const data = await ff.readFile(output);
      checkJob(job);
      if (!(data instanceof Uint8Array) || data.byteLength === 0) throw new Error('The encoder produced an empty MP4.');
      if (full && data.byteLength > FULL_INTERMEDIATE_LIMIT) throw new Error('Full output exceeds 250 MiB. No partial video will be returned.');
      const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: 'video/mp4' });
      if (full) await verifyFullVideoTrack(blob, plan, job);
      report(1, 'MP4 ready');
      return { blob, fileName: 'hitori-cut.mp4', width: plan.width, height: plan.height, duration: actualDuration };
    } finally {
      overlay?.dispose();clarity?.dispose();
      // Terminated workers already lost their entire FS. Do not send cleanup
      // messages to them, and never leave a retained source mount on success.
      if (!job.cancelled && encoder === ff && ff.loaded) {
        try {
          if (mounted) await ff.unmount(inputDir);
          for (const path of files) await ff.deleteFile(path);
          if (inputCreated) await ff.deleteDir(inputDir);
          if (rootCreated) await ff.deleteDir(root);
        } catch {
          if (encoder === ff) { encoder = null; ff.terminate(); }
        }
      }
      // A full export may grow/fragment the WASM heap substantially even after
      // deleting MEMFS files. Release it at the job boundary; the finished Blob
      // owns its transferred bytes and remains valid. Do not accumulate heaps
      // across repeated exports or native/software capability switches.
      if(request.settings.keepFullVideo===true&&encoder===ff){encoder=null;ff.terminate();}
    }
  });
}
