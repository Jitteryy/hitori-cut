import type { FFmpeg, LogEvent, ProgressEvent } from '@ffmpeg/ffmpeg';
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

export type PlannedClip = { source: VideoSource; segment: Segment; frames: number; duration: number };
export type RenderPlan = { width: number; height: number; duration: number; clips: PlannedClip[] };

/** Validate everything before loading WASM, mounting files, or starting any work. */
export function validateExportRequest(request: ExportRequest): RenderPlan {
  const { settings, sources, segments, music } = request;
  const dimensions = getOutputDimensions(settings);
  if (settings.fps !== 30 && settings.fps !== 60) throw new Error('Output FPS must be 30 or 60.');
  if (!['blur', 'contain', 'crop'].includes(settings.fit)) throw new Error('Invalid fit mode.');
  bounded(settings.duration, 20, 30, 'Target duration');
  bounded(settings.cropX, 0, 1, 'Crop position');
  bounded(settings.musicStart, 0, Number.MAX_SAFE_INTEGER, 'Music start');
  bounded(settings.musicVolume, 0, 1, 'Music volume');
  bounded(settings.gameVolume, 0, 1, 'Gameplay volume');
  if (settings.bpm !== null) bounded(settings.bpm, 1, 400, 'BPM');
  if (sources.length < 1 || sources.length > 10) throw new Error('Choose 1–10 source recordings.');
  if (segments.length < 1 || segments.length > 120) throw new Error('Choose 1–120 cuts.');
  const byId = new Map<string, VideoSource>();
  const validateFile = (file: File, label: string) => {
    if (!file || !Number.isSafeInteger(file.size) || file.size <= 0 || typeof file.arrayBuffer !== 'function') {
      throw new Error(`${label} must be a nonempty local file.`);
    }
  };
  for (const source of sources) {
    if (!source.id || byId.has(source.id)) throw new Error('Source IDs must be nonempty and unique.');
    validateFile(source.file, 'Recording');
    // A one-second metadata/container tolerance matches the import UI.
    bounded(source.duration, 0.001, 301, 'Recording duration (seconds)');
    bounded(source.width, 1, 16384, 'Source width');
    bounded(source.height, 1, 16384, 'Source height');
    byId.set(source.id, source);
  }
  if (music) {
    validateFile(music.file, 'Music');
    bounded(music.duration, 0.001, Number.MAX_SAFE_INTEGER, 'Music duration');
    if (settings.musicStart >= music.duration) throw new Error('Music start must be before the end of the music.');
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
    bounded(segment.duration, 1 / settings.fps, 30, 'Cut duration');
    bounded(segment.score, 0, Number.MAX_SAFE_INTEGER, 'Cut score');
    if (!['audio', 'motion', 'manual', 'fallback'].includes(segment.reason)) throw new Error('Invalid cut reason.');
    if (segment.start + segment.duration > source.duration + EPSILON) throw new Error('A cut extends beyond its recording.');
    elapsed += segment.duration;
    // Round cumulative boundaries, not each duration independently: many cuts
    // must not accumulate seconds of drift relative to music/the requested end.
    const endFrame = Math.round(elapsed * settings.fps);
    const frames = endFrame - previousFrame;
    previousFrame = endFrame;
    return { source, segment, frames, duration: frames / settings.fps };
  });
  bounded(elapsed, 20 - EPSILON, 30 + EPSILON, 'Selected duration (seconds)');
  return { ...dimensions, duration: Math.min(30, previousFrame / settings.fps), clips };
}

/** Entire sharp image stays visible in blur/contain; only crop discards pixels. */
export function buildVideoFilter(settings: EditSettings, frames: number): string {
  const { width: w, height: h } = getOutputDimensions(settings);
  const duration = number(frames / settings.fps);
  const head = `[0:v:0]setpts=PTS-STARTPTS,scale=trunc(iw*sar/2)*2:ih:flags=lanczos,setsar=1,` +
    `fps=fps=${settings.fps}:start_time=0,tpad=stop_mode=clone:stop_duration=${duration},` +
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

export type ClipCommandOptions = {
  inputPath: string; outputPath: string; segment: Segment;
  settings: EditSettings; frames: number; hasAudio: boolean;
};

export function buildClipCommand(options: ClipCommandOptions): string[] {
  const { inputPath, outputPath, segment, settings, frames, hasAudio } = options;
  const duration = number(frames / settings.fps);
  const args = ['-ss', number(segment.start), '-t', number(segment.duration), '-threads', '1', '-i', inputPath];
  if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  const audio = `[${hasAudio ? '0:a:0' : '1:a:0'}]aresample=48000,` +
    `aformat=sample_fmts=s16:channel_layouts=stereo,asetpts=PTS-STARTPTS,apad,atrim=duration=${duration}[a]`;
  args.push('-filter_complex_threads', '1', '-filter_complex', `${buildVideoFilter(settings, frames)};${audio}`,
    '-map', '[v]', '-map', '[a]', '-t', duration,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-threads', '1',
    '-pix_fmt', 'yuv420p', '-r', String(settings.fps), '-fps_mode', 'cfr',
    // PCM intermediates avoid a fresh AAC encoder's priming at every cut.
    '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-map_metadata', '-1', outputPath);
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
  settings: EditSettings; duration: number;
};

export function buildFinalCommand({ listPath, outputPath, musicPath, settings, duration }: FinalCommandOptions): string[] {
  // Defense in depth: manual trim/container tolerances must never allow a
  // requested output longer than the product's hard thirty-second ceiling.
  const outputDuration = Math.min(duration, 30);
  const end = number(outputDuration);
  const args = ['-f', 'concat', '-safe', '1', '-i', listPath];
  if (musicPath) args.push('-ss', number(settings.musicStart), '-t', end, '-i', musicPath);
  let audio = `[0:a:0]volume=${number(settings.gameVolume)},atrim=duration=${end},asetpts=PTS-STARTPTS[game]`;
  if (musicPath) {
    audio += `;[1:a:0]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,` +
      `apad,atrim=duration=${end},volume=${number(settings.musicVolume)},` +
      `afade=t=in:st=0:d=0.18,afade=t=out:st=${number(Math.max(0, outputDuration - 0.25))}:d=0.25[music];` +
      '[game][music]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,' +
      'alimiter=limit=0.95:level=0:latency=1[a]';
  } else {
    audio += ';[game]anull[a]';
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

type Job = { cancelled: boolean };
let encoder: FFmpeg | null = null;
let active: Job | null = null;
const abortError = () => new DOMException('Encoding cancelled.', 'AbortError');
function checkJob(job: Job): void { if (job.cancelled) throw abortError(); }

/** Hard stop, including load/mount/exec; the next operation creates a fresh worker. */
export function cancelEncoder(): void {
  if (active) active.cancelled = true;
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
  const job: Job = { cancelled: false };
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
  onProgress: (fraction: number) => void): Promise<void> {
  checkJob(job);
  const logs: string[] = [];
  const log = ({ message }: LogEvent) => { logs.push(message); if (logs.length > 12) logs.shift(); };
  const progress = ({ time }: ProgressEvent) => {
    if (Number.isFinite(time)) onProgress(Math.min(0.99, Math.max(0, time / 1_000_000 / duration)));
  };
  ff.on('log', log);
  ff.on('progress', progress);
  try {
    const status = await ff.exec(args);
    checkJob(job);
    if (status !== 0) throw new Error(`Video encoder failed (exit ${status}). ${logs.slice(-6).join('\n')}`);
  } finally {
    ff.off('log', log);
    ff.off('progress', progress);
  }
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
    const remove = async (path: string) => { await ff.deleteFile(path); files.delete(path); };
    const releaseInput = async () => {
      checkJob(job);
      if (mounted) { await ff.unmount(inputDir); mounted = false; }
      if (files.has(`${inputDir}/input`)) await remove(`${inputDir}/input`);
    };
    const mountInput = async (file: File): Promise<string> => {
      checkJob(job);
      if (workerFS !== false) {
        try {
          // Named Blob entry supports even hostile/duplicate original filenames;
          // File is still structured-cloned lazily, never arrayBuffer()'d here.
          mounted = await ff.mount('WORKERFS' as Parameters<FFmpeg['mount']>[0], {
            blobs: [{ name: 'input', data: file }],
          }, inputDir);
          workerFS = mounted;
        } catch {
          checkJob(job);
          workerFS = false;
        }
      }
      checkJob(job);
      const path = `${inputDir}/input`;
      if (!mounted) {
        if (file.size > MAX_FALLBACK_BYTES) {
          throw new Error('WORKERFS is unavailable in this browser/encoder. The memory-copy fallback is limited to 64 MiB per file. Use a desktop browser with WORKERFS support, or make a smaller local recording first.');
        }
        const data = new Uint8Array(await file.arrayBuffer());
        checkJob(job);
        files.add(path);
        await ff.writeFile(path, data);
      }
      return path;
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
        const status = await ff.exec(buildAudioProbeCommand(path));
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
      let completed = 0;
      for (let i = 0; i < plan.clips.length; i++) {
        checkJob(job);
        const clip = plan.clips[i];
        const input = await mountInput(clip.source.file);
        let hasAudio = false;
        if (request.settings.gameVolume > 0) {
          if (!audioBySource.has(clip.source.id)) audioBySource.set(clip.source.id, await probeAudio(input));
          hasAudio = audioBySource.get(clip.source.id)!;
        }
        const output = `${root}/clip-${i}.mkv`;
        files.add(output);
        const message = `Rendering cut ${i + 1}/${plan.clips.length}…`;
        report(0.05 + 0.78 * completed / plan.duration, message);
        await execChecked(ff, buildClipCommand({ inputPath: input, outputPath: output,
          segment: clip.segment, settings: request.settings, frames: clip.frames, hasAudio }), job, clip.duration,
        (fraction) => report(0.05 + 0.78 * (completed + clip.duration * fraction) / plan.duration, message));
        await releaseInput();
        completed += clip.duration;
      }
      let musicPath: string | null = null;
      if (request.music && request.settings.musicVolume > 0) {
        musicPath = await mountInput(request.music.file);
        if (!await probeAudio(musicPath)) throw new Error('The chosen music file has no audio track.');
      }
      const list = `${root}/cuts.txt`;
      files.add(list);
      await ff.writeFile(list, buildConcatManifest(plan.clips.length, plan.clips.map(clip => clip.duration)));
      const output = `${root}/hitori-cut.mp4`;
      files.add(output);
      report(0.84, 'Mixing music and packaging MP4…');
      await execChecked(ff, buildFinalCommand({ listPath: list, outputPath: output, musicPath,
        settings: request.settings, duration: plan.duration }), job, plan.duration,
      (fraction) => report(0.84 + fraction * 0.15, 'Mixing music and packaging MP4…'));
      checkJob(job);
      // Delete intermediates before transferring final bytes out of WASM.
      await releaseInput();
      for (let i = 0; i < plan.clips.length; i++) await remove(`${root}/clip-${i}.mkv`);
      const data = await ff.readFile(output);
      checkJob(job);
      if (!(data instanceof Uint8Array) || data.byteLength === 0) throw new Error('The encoder produced an empty MP4.');
      const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: 'video/mp4' });
      report(1, 'MP4 ready');
      return { blob, fileName: 'hitori-cut.mp4', width: plan.width, height: plan.height, duration: plan.duration };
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
    }
  });
}
