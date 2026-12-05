import type { FFmpeg, LogEvent, ProgressEvent } from '@ffmpeg/ffmpeg';
import {createProfileProgress} from './profile-progress';
import { ceilingFrame, fullVideoBitrate, FULL_INTERMEDIATE_LIMIT } from './edited-timing';
export { fullVideoBitrate, FULL_INTERMEDIATE_LIMIT } from './edited-timing';
import {detectOpeningTrim} from './opening-trim';
import { DOUYIN_SPEED, withDouyinBrand } from './douyin-profile';
import { audioLength, audioRanges } from './audio-timeline';
import { validateEditedVideo, validateFullVideo } from './full-video';
import { nativeEncodeVideo, nativeFrameCount,NATIVE_RENDER_INPUT_LIMIT } from './native-video-quality';
import { prepareSubtitleLayer, type SubtitleLayer } from './subtitle-export';
import {brandGeometry,loadBrandBytes,logoOpacity} from './branding';
import {activeIntroText,INTRO_TITLE_FADE_SECONDS,INTRO_TITLE_SECONDS,introTitlePng,introTitleStrip,parseIntroTitle} from './intro-title';
import type {
  EditSettings, ExportRequest, ExportResult, ProgressCallback, Segment, VideoSource,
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
  if(settings.introTitle!==undefined)parseIntroTitle(settings.introTitle);
  if (settings.fps !== 30 && settings.fps !== 60) throw new Error('Output FPS must be 30 or 60.');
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
    const holdFrames = Math.max(0, musicFrames - previousFrame);
    // Keep one continuous music input in the final mix. Extend only the last image.
    const last = clips[clips.length - 1];
    last.frames += holdFrames;
    last.duration = last.frames / settings.fps;
    fullVideoBitrate((previousFrame + holdFrames) / settings.fps, previousFrame / settings.fps);
    previousFrame += holdFrames;
  }
  return { ...dimensions, duration: full ? previousFrame / settings.fps : Math.min(30, previousFrame / settings.fps), clips };
}

/** Entire sharp image stays visible in blur/contain; only crop discards pixels. */
export function buildVideoFilter(settings: EditSettings, frames: number, contentFrames = frames): string {
  const { width: w, height: h } = getOutputDimensions(settings);
  const duration = number(frames / settings.fps);
  const head = `[0:v:0]setpts=PTS-STARTPTS,scale=trunc(iw*sar/2)*2:ih:flags=lanczos,setsar=1,` +
    `fps=fps=${settings.fps}:start_time=0,` +
    (contentFrames < frames ? `trim=end_frame=${contentFrames},` : '') + `tpad=stop_mode=clone:stop_duration=${duration},` +
    `trim=end_frame=${frames},setpts=N/(${settings.fps}*TB)`;
  const contain = `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos`;
  const cover = `scale=${w}:${h}:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos`;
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
  const {fps}=settings,{height}=getOutputDimensions(settings),{y}=introTitleStrip(height);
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
  subtitleLayer?: SubtitleLayer;
  introLayer?: IntroLayer;
};

export function buildClipCommand(options: ClipCommandOptions): string[] {
  const { inputPath, outputPath, segment, settings, frames, hasAudio } = options;
  const duration = number(frames / settings.fps);
  const args = ['-ss', number(segment.start), '-t', number(segment.duration), '-threads', '1', '-i', inputPath];
  if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  const opacity=logoOpacity(settings.logoOpacity);
  if(opacity>0&&!options.logoPath)throw new Error('Не найден логотип для сохранения видео.');
  if(opacity>0)args.push('-loop','1','-framerate',String(settings.fps),'-i',options.logoPath!);
  const full = settings.keepFullVideo === true;
  const pcmEnd = number((options.contentFrames ?? frames) / settings.fps);
  const audio = `[${hasAudio ? '0:a:0' : '1:a:0'}]aresample=48000,` +
    `aformat=sample_fmts=${full ? 'flt' : 's16'}:channel_layouts=stereo,asetpts=PTS-STARTPTS,apad,atrim=duration=${pcmEnd}[a]`;
  let video=buildVideoFilter(settings,frames,options.contentFrames);
  if(opacity>0){
    const {width,height}=getOutputDimensions(settings),box=brandGeometry(width,height);
    const index=hasAudio?1:2;
    video=video.replace(/\[v\]$/,'[basevideo]')+`;[${index}:v:0]format=rgba,scale=${box.width}:${box.height}:flags=lanczos,colorchannelmixer=aa=${number(opacity)}[brand];[basevideo][brand]overlay=${box.x}:${box.y}:shortest=1:format=auto,format=yuv420p,setsar=1[v]`;
  }
  const overlayIndex=1+Number(!hasAudio)+Number(opacity>0);
  if(options.introLayer)video=addIntroLayer(args,video,options.introLayer,settings,overlayIndex);
  if (options.subtitleLayer) {
    // This manifest is generated internally, never derived from user paths or subtitle text.
    const index = overlayIndex + Number(!!options.introLayer);
    args.push('-f', 'concat', '-safe', '0', '-i', options.subtitleLayer.path);
    const {y,upscale}=options.subtitleLayer;
    const layer=upscale?`;[${index}:v:0]scale=${upscale.width}:${upscale.height}:flags=bicubic[subs]`:'';
    video = video.replace(/\[v\]$/, '[beforeSubs]') + `${layer};[beforeSubs]${upscale?'[subs]':`[${index}:v:0]`}overlay=0:${y}:eof_action=repeat,format=yuv420p,setsar=1[v]`;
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

/** Native video is already framed/encoded. Only decode audio to priming-free PCM. */
export function buildNativeClipCommand(options: Omit<ClipCommandOptions, 'videoBitrate'>): string[] {
  const { inputPath, outputPath, frames, settings, hasAudio } = options;
  const full = settings.keepFullVideo === true;
  const duration = number(frames / settings.fps);
  const args = ['-threads', '1', '-i', inputPath];
  if (hasAudio && options.originalAudioPath) args.push('-ss', number(options.segment.start), '-t', number(options.segment.duration), '-i', options.originalAudioPath);
  const pcmEnd = number((options.contentFrames ?? frames) / settings.fps);
  if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  args.push('-filter_complex_threads', '1', '-filter_complex',
    `[${hasAudio && !options.originalAudioPath ? '0:a:0' : '1:a:0'}]aresample=48000,aformat=sample_fmts=${full ? 'flt' : 's16'}:channel_layouts=stereo,` +
    `asetpts=PTS-STARTPTS,apad,atrim=duration=${pcmEnd}[a]`,
    '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', full ? 'pcm_f32le' : 'pcm_s16le', '-ar', '48000', '-ac', '2',
    '-t', duration, '-map_metadata', '-1', outputPath);
  return args;
}

export function buildConcatManifest(clipCount: number, durations?: readonly number[]): string {
  if (!Number.isInteger(clipCount) || clipCount < 1 || clipCount > 120) throw new Error('Invalid clip count.');
  if (durations && (durations.length !== clipCount || durations.some(value => !Number.isFinite(value) || value <= 0))) {
    throw new Error('Invalid concat durations.');
  }
  // Explicit frame-derived durations avoid accumulating the Matroska muxer's
  // millisecond-rounded duration estimates across many cuts.
  // Only generated names, never names or paths from a user file.
  return Array.from({ length: clipCount }, (_, i) => `file 'clip-${i}.mkv'` +
    (durations ? `\nduration ${number(durations[i])}` : '')).join('\n') + '\n';
}

export type FinalCommandOptions = {
  listPath: string; outputPath: string; musicPath: string | null;
  soundLayers?: { path: string; start: number; volume: number }[];
  settings: EditSettings; duration: number;
  introLayer?: IntroLayer;
};

// All cut, overlay, music and hold decisions use the edit timeline. Only the
// completed composition changes clocks. Round up once, to the next CFR frame.
export function finalTiming(duration: number, settings: Pick<EditSettings, 'douyinExport' | 'fps'>) {
  const frames = Math.round(duration * settings.fps);
  const finalFrames = settings.douyinExport ? Math.ceil(frames / DOUYIN_SPEED - 1e-9) : frames;
  return { frames: finalFrames, duration: finalFrames / settings.fps };
}

export function buildFinalCommand({ listPath, outputPath, musicPath, soundLayers = [], settings, duration, introLayer }: FinalCommandOptions): string[] {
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
    audio += ';[1:a:0]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,';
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
    audio += `;[${1 + Number(!!musicPath) + i}:a:0]aresample=48000,aformat=sample_fmts=flt:channel_layouts=stereo,` +
      `atrim=end_sample=${length},asetpts=N/SR/TB,volume=${number(layer.volume)}[tone${i}]`;
    // Stream silence instead of buffering up to five minutes of samples in adelay.
    if (delay) audio += `;anullsrc=r=48000:cl=stereo,atrim=end_sample=${delay},aformat=sample_fmts=flt[gap${i}];` +
      `[gap${i}][tone${i}]concat=n=2:v=0:a=1[layer${i}]`;
    mixInputs.push(delay ? `[layer${i}]` : `[tone${i}]`);
  }
  if (mixInputs.length > 1) {
    audio += `;${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,` +
      'alimiter=limit=0.95:level=0:latency=1[a]';
  } else {
    audio += ';[game]anull[a]';
  }
  if (settings.douyinExport) {
    const { width, height } = getOutputDimensions(settings);
    const final = finalTiming(outputDuration, settings);
    const cap = Math.min(12_000_000, Math.floor(0.85 * FULL_INTERMEDIATE_LIMIT * 8 / final.duration - 192_000));
    // Pad one input frame before CFR resampling so the final fractional frame
    // is present even at demux EOF. The trim is on the *output* frame clock.
    let video = `[0:v:0]crop=trunc(iw/1.04/2)*2:trunc(ih/1.04/2)*2,` +
      `scale=${width}:${height}:flags=bicubic,setsar=1,eq=contrast=1.03:saturation=1.04,noise=alls=2:allf=t,` +
      `tpad=stop_mode=clone:stop=1,settb=AVTB,setpts=(PTS-STARTPTS)/${DOUYIN_SPEED},` +
      `fps=${settings.fps}:start_time=0:round=up,trim=end_frame=${final.frames},fade=t=in:st=0:d=0.3[v]`;
    if(introLayer)video=addIntroLayer(args,video,introLayer,settings,1+Number(!!musicPath)+activeLayers.length);
    // Silence past the edit end lets atempo flush its analysis window without
    // cutting off a final transient. Bound both the filter and the mux output.
    const mix = `${audio};[a]apad=pad_dur=0.1,atempo=${DOUYIN_SPEED},apad,atrim=duration=${number(outputDuration / DOUYIN_SPEED)}[sped]`;
    args.push('-filter_complex_threads', '1', '-filter_complex', `${video};${mix}`, '-map', '[v]', '-map', '[sped]',
      '-c:v', 'libx264', '-preset', 'superfast', '-threads:v', '1', '-crf', '19', '-maxrate', String(cap), '-bufsize', String(2 * cap),
      '-pix_fmt', 'yuv420p', '-r', String(settings.fps), '-fps_mode', 'cfr', '-bsf:v', 'filter_units=remove_types=6',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', number(final.duration),
      '-movflags', '+faststart', '-use_editlist', '1', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1',
      '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', // Empty metadata values are deleted by FFmpeg, which then writes a new
      // Lavc compressor name. A blank field suppresses that automatic fallback.
      '-metadata:s:v', 'encoder= ', '-metadata:s:a', 'encoder= ', outputPath);
    return args;
  }
  args.push('-filter_complex_threads', '1', '-filter_complex', audio, '-map', '0:v:0', '-map', '[a]',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-t', end, '-movflags', '+faststart', '-use_editlist', '1', '-map_metadata', '-1', outputPath);
  return args;
}

/** core 0.12.10 exposes a wrapper ffprobe API but cannot execute it. */
export function buildAudioProbeCommand(path: string): string[] {
  return ['-hide_banner', '-loglevel', 'info', '-threads', '1', '-i', path, '-t', '0', '-f', 'null', '-'];
}

export function isAudioStreamLog(message: string): boolean {
  return /^\s*Stream #0:\d+[^:\r\n]*:\s*Audio:/m.test(message);
}

export function parseProbeDuration(message: string): number | null {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null;
}

export function validateFullOutputDuration(actual: number, planned: number, sources: readonly Pick<VideoSource, 'duration'>[], fps: 30 | 60): void {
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

async function loadEncoder(job: Job): Promise<FFmpeg> {
  checkJob(job);
  if (encoder?.loaded) return encoder;
  const { FFmpeg } = await import('@ffmpeg/ffmpeg');
  checkJob(job);
  const ff = new FFmpeg();
  encoder = ff;
  const asset = (path: string) => new URL(`${import.meta.env.BASE_URL}ffmpeg/${path}`, location.origin).href;
  try {
    await ff.load({
      classWorkerURL: asset('ffmpeg/worker.js'),
      coreURL: asset('core/ffmpeg-core.js'),
      wasmURL: asset('core/ffmpeg-core.wasm'),
    });
  } catch (error) {
    checkJob(job);
    throw new Error(`Could not load the local video encoder. Check that ffmpeg assets are cached/available. ${String(error)}`);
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

async function execChecked(ff: FFmpeg, args: string[], job: Job, duration: number,
  onProgress: (fraction: number) => void, timeoutMs = 8 * 60 * 1000): Promise<number | null> {
  checkJob(job);
  const logs: string[] = [];
  let size: number | null = null;
  const log = ({ message }: LogEvent) => {
    const match = /Lsize=\s*(\d+)\s*(kB|KiB)/.exec(message);
    if (match) size = Number(match[1]) * 1024;
    logs.push(message); if (logs.length > 12) logs.shift();
  };
  const progress = ({ time }: ProgressEvent) => {
    if (Number.isFinite(time)) onProgress(Math.min(0.99, Math.max(0, time / 1_000_000 / duration)));
  };
  ff.on('log', log);
  ff.on('progress', progress);
  try {
    const status = await ff.exec(args, timeoutMs);
    checkJob(job);
    if (status !== 0) throw new Error(`Video encoder failed (exit ${status}, possibly the encoding deadline). ${logs.slice(-6).join('\n')}`);
    return size;
  } finally {
    ff.off('log', log);
    ff.off('progress', progress);
  }
}

// The TikTok profile is a full video encode, not just an audio mux. Track its own
// output clock and hard-stop a silent worker without disguising it as user cancellation.
async function encodeProfile(ff: FFmpeg, command: string[], job: Job, frames: number, fps: number,
  pixels: number, onFrame: (frame:number)=>void) {
  checkJob(job);
  const logs:string[]=[];
  let rejectStall!: (reason:Error)=>void;
  const stalled=new Promise<never>((_,reject)=>{rejectStall=reject;});
  const monitor=createProfileProgress({frames,fps,onFrame,onStall:()=>{
    if (encoder!==ff || job.cancelled) return;
    rejectStall(new Error('Видеокодер перестал сообщать о ходе работы. Можно повторить экспорт из карточки или скачать исходник.'));
    encoder=null;ff.terminate();
  }});
  const log=({message}:LogEvent)=>{monitor.log(message);logs.push(message);if(logs.length>6)logs.shift();};
  const progress=({time}:ProgressEvent)=>monitor.progress(time);
  ff.on('log',log);ff.on('progress',progress);
  try {
    const timeout=Math.max(480_000,Math.min(3_600_000,120_000+frames*pixels/4_000));
    const status=await Promise.race([ff.exec(['-stats','-stats_period','1',...command],timeout),stalled]);
    checkJob(job);
    if(status!==0)throw new Error(`Не удалось завершить кодирование MP4 (код ${status}). ${logs.join('\n')}`);
  } finally {monitor.dispose();ff.off('log',log);ff.off('progress',progress);}
}

export function validateFullVideoTrackMetadata(duration: number, width: number, height: number,
  packetCount: number, plan: RenderPlan, profile?: Pick<EditSettings, 'douyinExport' | 'fps'>): void {
  const original = plan.clips.reduce((sum, clip) => sum + clip.segment.duration, 0);
  const expected = profile?.douyinExport ? finalTiming(plan.duration, profile) : {
    frames: plan.clips.reduce((sum, clip) => sum + clip.frames, 0), duration: plan.duration,
  };
  const expectedPackets = expected.frames;
  // Matroska's millisecond timebase can shift the last packet boundary by 1ms.
  // Permit that mux-only rounding, but never a missing frame: count every final MP4 packet.
  const muxTolerance = 0.002 + 1e-9;
  if (!Number.isFinite(duration) || Math.abs(duration - expected.duration) > muxTolerance
    || duration < original / (profile?.douyinExport ? DOUYIN_SPEED : 1) - muxTolerance || packetCount !== expectedPackets
    || width !== plan.width || height !== plan.height) {
    throw new Error(`Full output video track verification failed (${duration}s, ${width}×${height}, ${packetCount}/${expectedPackets} frames); no partial result will be returned.`);
  }
}

/** Inspect the actual video track, not just the audio/container duration or requested plan. */
async function verifyFullVideoTrack(blob: Blob, plan: RenderPlan, job: Job, settings: EditSettings): Promise<void> {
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
        validateFullVideoTrackMetadata(duration, width, height, stats.packetCount, plan, settings);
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

export async function exportVideo(request: ExportRequest): Promise<ExportResult> {
  request = { ...request, settings: withDouyinBrand(request.settings) };
  let plan = validateExportRequest(request);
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
      let preparedInput:string|undefined,trimmedOpening=0;
      if(request.trimBlankOpening && request.settings.douyinExport && request.settings.keepFullVideo && !request.settings.videoCuts &&
          !request.music && !request.soundLayers?.length && !request.subtitles?.length && plan.clips.length===1 && plan.duration>1.3){
        const {source,segment}=plan.clips[0];
        report(.02,'Проверяю, начинается ли ролик с пустой паузы…');
        preparedInput=await mountInput(source.file);
        const hasAudio=await probeAudio(preparedInput);audioBySource.set(source.id,hasAudio);
        trimmedOpening=await detectOpeningTrim(ff,preparedInput,hasAudio,source.duration,request.settings.fps,job.controller.signal);
        checkJob(job);
        if(trimmedOpening>0){
          // Cut picture and the already mixed audio together in source time. Both
          // native and WASM rendering now see the same ordinary edited segment.
          request={...request,segments:[{...segment,start:trimmedOpening,duration:segment.duration-trimmedOpening}],
            settings:{...request.settings,videoCuts:true}};
          plan=validateExportRequest(request);
        }
      }
      const full = request.settings.keepFullVideo === true;
      const edited = full && request.settings.videoCuts === true;
      const videoBitrate = full ? fullVideoBitrate(plan.duration, plan.clips.reduce((sum, clip) =>
        sum + clip.contentFrames / request.settings.fps, 0)) : undefined;
      const profile=!!request.settings.douyinExport;
      const introText=activeIntroText(request.settings.introTitle);
      const introPath=`${root}/intro-title.png`;
      async function prepareIntroLayer(firstFrame:number):Promise<IntroLayer>{
        if(!files.has(introPath)){
          const png=await introTitlePng(introText,plan.width,plan.height);
          checkJob(job);files.add(introPath);await ff.writeFile(introPath,png);
        }
        return {path:introPath,firstFrame};
      }
      const clipWeight=profile ? .29 : .78;
      const final=finalTiming(plan.duration,request.settings);
      const outputPath=`${root}/hitori-cut.mp4`;
      let direct=false;
      const runProfile=async(command:string[],start:number)=>{
        const tick=(frame:number)=>report(start+(.975-start)*Math.min(1,frame/final.frames),
          `Кодирую видео для TikTok · ${frame} из ${final.frames} кадров`);
        tick(0);
        await encodeProfile(ff,command,job,final.frames,request.settings.fps,plan.width*plan.height,tick);
      };
      let intermediateBytes = 0;
      let completed = 0;
      let outputFrame = 0;
      for (let i = 0; i < plan.clips.length; i++) {
        checkJob(job);
        const clip = plan.clips[i];
        const nativeCut = edited || clip.frames > clip.contentFrames;
        let input = preparedInput ?? await mountInput(clip.source.file);
        preparedInput=undefined;
        let hasAudio = false;
        if (request.settings.gameVolume > 0) {
          if (!audioBySource.has(clip.source.id)) audioBySource.set(clip.source.id, await probeAudio(input));
          hasAudio = audioBySource.get(clip.source.id)!;
        }
        const output = `${root}/clip-${i}.mkv`;
        files.add(output);
        const message = edited ? `Обрабатываю фрагмент ${i + 1}/${plan.clips.length}…` : full ? `Обрабатываю запись целиком ${i + 1}/${plan.clips.length}…`
          : `Rendering cut ${i + 1}/${plan.clips.length}…`;
        report(0.05 + clipWeight * completed / plan.duration, message);
        const onClipProgress = (fraction: number) => report(0.05 + clipWeight *
          (completed + clip.duration * fraction) / plan.duration, message);
        let native: File | null = null;
        if (full && clip.source.file.size <= NATIVE_RENDER_INPUT_LIMIT) {
          // Null alone permits software fallback. Codec/data/timeout failures must
          // remain visible rather than silently restarting an expensive encode.
          native = await nativeEncodeVideo(clip.source.file, {
            width: plan.width, height: plan.height, duration: clip.segment.duration, fps: request.settings.fps,
            framing: { fit: request.settings.fit, cropX: request.settings.cropX }, videoBitrate,
            cut: nativeCut ? { start: clip.segment.start, sourceDuration: clip.source.duration, contentFrames: clip.contentFrames, outputFrames: clip.frames } : undefined,
            logoOpacity:request.settings.logoOpacity, subtitles: request.subtitles, firstOutputFrame: outputFrame,
            introText:profile?undefined:introText,
            signal: job.controller.signal, onProgress: fraction => onClipProgress(fraction * 0.9),
          });
          checkJob(job);
        }
        if (native) {
          await releaseInput();
          input = await mountInput(native, nativeCut && hasAudio ? clip.source.file : undefined);
        }
        const logoPath=`${root}/hsoftt.png`;
        if(!native&&logoOpacity(request.settings.logoOpacity)>0&&!files.has(logoPath)){
          const bytes=await loadBrandBytes(job.controller.signal);checkJob(job);files.add(logoPath);await ff.writeFile(logoPath,bytes);
        }
        const clipAssets: string[] = [];
        const subtitleLayer = native ? undefined : await prepareSubtitleLayer(request.subtitles, outputFrame, clip.frames,
          request.settings.fps, plan.width, plan.height, root, async (path, data) => {
            checkJob(job);
            files.add(path); clipAssets.push(path);
            await ff.writeFile(path, data);
          }, job.controller.signal);
        const introLayer=!native&&!profile&&introText&&outputFrame<INTRO_TITLE_SECONDS*request.settings.fps
          ?await prepareIntroLayer(outputFrame):undefined;
        const options = { subtitleLayer, introLayer, inputPath: input, outputPath: output, segment: clip.segment,
          settings: request.settings, frames: clip.frames, contentFrames: clip.contentFrames, hasAudio, videoBitrate,logoPath,
          originalAudioPath: nativeCut && native && hasAudio ? `${inputDir}/original` : undefined };
        if(!native && profile && full && !introText && request.trimBlankOpening && plan.clips.length===1 && !request.music && !request.soundLayers?.length && !request.subtitles?.length){
          const {buildImportSinglePassCommand}=await import('./import-single-pass');
          files.add(outputPath);
          await runProfile(buildImportSinglePassCommand({...options,outputPath},plan.duration),.05);
          files.delete(output); // No intermediate was written.
          direct=true;
          break;
        }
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
      const output=outputPath, finalDuration=final.duration;
      if (!direct) {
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
        const introLayer=profile&&introText?await prepareIntroLayer(0):undefined;
        const cmd=buildFinalCommand({listPath:list,outputPath:output,musicPath,soundLayers,introLayer,settings:request.settings,duration:plan.duration});
        if(profile) await runProfile(cmd,.35);
        else {
          report(0.84, 'Mixing music and packaging MP4…');
          await execChecked(ff,cmd,job,finalDuration,fraction=>report(0.84+fraction*.15,'Mixing music and packaging MP4…'));
        }
      }
      checkJob(job);
      if(profile)report(.98,'Проверяю длительность и кадры готового MP4…');
      let actualDuration = finalDuration;
      if (full) {
        let probed: number | null = null;
        const log = ({ message }: LogEvent) => { probed = parseProbeDuration(message) ?? probed; };
        ff.on('log', log);
        try {
          const status = await ff.exec(buildAudioProbeCommand(output), 30_000);
          checkJob(job);
          if (status !== 0 || probed === null) throw new Error('Could not verify the full output duration. No partial video will be returned.');
          validateFullOutputDuration(probed, finalDuration, request.settings.douyinExport || edited || plan.clips.some(c => c.frames > c.contentFrames)
            ? [{ duration: finalDuration }] : request.sources, request.settings.fps);
          actualDuration = probed;
        } finally { ff.off('log', log); }
      }
      // Delete intermediates before transferring final bytes out of WASM.
      await releaseInput();
      if(!direct)for (let i = 0; i < plan.clips.length; i++) await remove(`${root}/clip-${i}.mkv`);
      const data = await ff.readFile(output);
      checkJob(job);
      if (!(data instanceof Uint8Array) || data.byteLength === 0) throw new Error('The encoder produced an empty MP4.');
      if (full && data.byteLength > FULL_INTERMEDIATE_LIMIT) throw new Error('Full output exceeds 250 MiB. No partial video will be returned.');
      const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: 'video/mp4' });
      if (full) await verifyFullVideoTrack(blob, plan, job, request.settings);
      report(1, 'MP4 ready');
      return { blob, fileName: 'hitori-cut.mp4', width: plan.width, height: plan.height, duration: actualDuration, ...(trimmedOpening>0?{trimmedOpening}:{}) };
    } finally {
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
