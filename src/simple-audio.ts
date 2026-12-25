import type { FFmpeg, LogEvent, ProgressEvent } from '@ffmpeg/ffmpeg';

export interface SimpleAudioSettings { originalVolume: number; addedVolume: number; addedStart: number }
export const DEFAULT_SIMPLE_AUDIO: SimpleAudioSettings = { originalVolume: 0.2, addedVolume: 0.8, addedStart: 0 };
export interface SimpleAudioOptions {
  signal?: AbortSignal;
  onProgress?: (value: { progress: number; message: string }) => void;
  settings?: Partial<SimpleAudioSettings>;
  sound?: File;
  extraFile?: File;
}
export interface SimpleAudioResult {
  file: File; extraFile?: File; duration: number; settings: SimpleAudioSettings; warning: string;
}
export interface SimpleAudioProbe {
  duration: number; codec: string; width: number; height: number;
  channels: number; sampleRate: number; audioCodec: string;
}
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
const MAX_SOUND_BYTES = 150 * 1024 * 1024;
const COPY_LIMIT = 64 * 1024 * 1024;
const MAX_SECONDS = 300;
const AAC_HEADROOM = 10 ** (-2 / 20);
const warning = 'All original audio, including game effects, is lowered together. No voice/music removal, separation, AI, or added sound effects. Video is copied without re-encoding. A shared linear attenuation is applied only when needed for safe audio peaks.';
type Job = { controller: AbortController; ff?: FFmpeg };
let active: Job | undefined;
const abortError = () => new DOMException('Audio mixing cancelled.', 'AbortError');
function check(job: Job): void { if (job.controller.signal.aborted) throw job.controller.signal.reason; }
function stop(job: Job, reason: Error): void {
  if (!job.controller.signal.aborted) job.controller.abort(reason);
  job.ff?.terminate(); job.ff = undefined;
}
/** This actor is independent of rendering and the retired audio-clean actor. */
export function cancelSimpleAudio(): void { if (active) stop(active, abortError()); }

export function normalizeSimpleAudioSettings(value: Partial<SimpleAudioSettings> = {}): SimpleAudioSettings {
  const result = { ...DEFAULT_SIMPLE_AUDIO, ...value };
  for (const key of ['originalVolume', 'addedVolume'] as const) {
    if (!Number.isFinite(result[key]) || result[key] < 0 || result[key] > 1) throw new Error('Audio volumes must be between 0 and 1; boosts are not supported.');
  }
  if (!Number.isFinite(result.addedStart) || result.addedStart < 0) throw new Error('The added audio offset must be a finite, nonnegative number of seconds.');
  return result;
}

/** Parse only the input section: an output decoder must never mask source metadata. */
export function parseSimpleAudioProbe(log: string): SimpleAudioProbe {
  const input = log.split(/Output #0,/)[0];
  const time = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(input);
  const duration = time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : NaN;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('The media must have a known, positive duration.');
  const video = /Stream #0:\d+[^\r\n]*?: Video:\s*([^\r\n]+)/.exec(input)?.[1];
  const dimensions = video && /\b(\d{2,6})x(\d{2,6})\b/.exec(video);
  const audio = /Stream #0:\d+[^\r\n]*?: Audio:\s*([^\r\n]+)/.exec(input)?.[1];
  let channels = 0, sampleRate = 0;
  if (audio) {
    channels = /\bmono\b|\b1 channels?\b/.test(audio) ? 1 : /\bstereo\b|\b2 channels?\b/.test(audio) ? 2 : 0;
    if (!channels) throw new Error('Only mono or stereo audio is supported; multichannel audio is never silently downmixed.');
    sampleRate = Number(/\b(\d+) Hz\b/.exec(audio)?.[1]);
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000) throw new Error('Unsupported audio sample rate.');
  }
  return { duration, codec: video?.match(/^([\w]+)/)?.[1] ?? '', width: dimensions ? Number(dimensions[1]) : 0,
    height: dimensions ? Number(dimensions[2]) : 0, channels, sampleRate, audioCodec: audio?.match(/^([\w]+)/)?.[1] ?? '' };
}
export function validateSimpleAudioVideo(input: SimpleAudioProbe): void {
  if (!Number.isFinite(input.duration) || input.duration <= 0 || input.duration > MAX_SECONDS) throw new Error('Choose a source recording with a known positive duration no longer than five minutes (300 seconds).');
  if (!['h264', 'hevc', 'av1', 'mpeg4', 'vp9'].includes(input.codec) || !Number.isInteger(input.width) || input.width <= 0 || !Number.isInteger(input.height) || input.height <= 0) {
    throw new Error('This video cannot be safely stream-copied into MP4. Use H.264 MP4; video is never re-encoded or upscaled.');
  }
}
export function validateSimpleAudioPair(input: SimpleAudioProbe, extra: SimpleAudioProbe): void {
  validateSimpleAudioVideo(input); validateSimpleAudioVideo(extra);
  // HD may already contain a previous stereo overlay, while raw audio is mono.
  if (Math.abs(extra.duration - input.duration) > 0.25) throw new Error('Native and HD files must be matching versions of the same clip (duration).');
}
export function validateSimpleAudioRemux(input: SimpleAudioProbe, output: SimpleAudioProbe, channels: number): void {
  validateSimpleAudioVideo(input);
  if (!Number.isFinite(output.duration) || output.duration <= 0 || ![0, 1, 2].includes(channels) ||
      output.codec !== input.codec || output.width !== input.width || output.height !== input.height ||
      output.audioCodec !== (channels ? 'aac' : '') || output.channels !== channels || Math.abs(output.duration - input.duration) > 0.25) {
    throw new Error('Verification failed: copied video codec/dimensions, audio channels, or duration changed.');
  }
}

/** Explicit float mixing: amix normalization is OFF; only one shared safety gain follows the sum.
 * soundSeeked is used internally with input -ss, avoiding decoding a long unused prefix. */
export function buildSimpleAudioFilter(input: { duration: number; originalChannels: number; addedChannels?: number;
  sampleRate: number; settings?: Partial<SimpleAudioSettings>; gain?: number; soundSeeked?: boolean }): string {
  const settings = normalizeSimpleAudioSettings(input.settings), gain = input.gain ?? 1;
  const addedChannels = input.addedChannels ?? 0;
  if (!Number.isFinite(input.duration) || input.duration <= 0 || input.duration > MAX_SECONDS ||
      ![0, 1, 2].includes(input.originalChannels) || ![0, 1, 2].includes(addedChannels) ||
      !(input.originalChannels || addedChannels) || !Number.isInteger(input.sampleRate) || input.sampleRate < 8000 || input.sampleRate > 96000 ||
      !Number.isFinite(gain) || gain < 0 || gain > 1) throw new Error('Invalid bounded mono/stereo mix format or safety gain.');
  const channels = Math.max(input.originalChannels, addedChannels), duration = input.duration.toFixed(6);
  const filters: string[] = [], labels: string[] = [];
  const add = (index: number, count: number, volume: number, start: number, label: string) => {
    const upmix = count === 1 && channels === 2 ? ',pan=stereo|c0=c0|c1=c0' : '';
    // Sound that begins later than its picture waits in silence for its own time instead of moving to the start.
    filters.push(`[${index}:a:0]atrim=start=${start.toFixed(6)}:duration=${duration},asetpts=PTS-${start.toFixed(6)}/TB,` +
      `aresample=${input.sampleRate}:async=1:first_pts=0,aformat=sample_fmts=fltp:sample_rates=${input.sampleRate}${upmix},volume=${volume}:precision=float,` +
      `apad,atrim=duration=${duration}[${label}]`);
    labels.push(`[${label}]`);
  };
  if (input.originalChannels) add(0, input.originalChannels, settings.originalVolume, 0, 'original');
  if (addedChannels) add(1, addedChannels, settings.addedVolume, input.soundSeeked ? 0 : settings.addedStart, 'added');
  const sum = labels.length === 2 ? `${labels.join('')}amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,` : labels[0];
  filters.push(`${sum}volume=${gain}:precision=float,aformat=sample_fmts=fltp,atrim=duration=${duration}[mixed]`);
  return filters.join(';');
}

/** astats sees float PCM BEFORE any integer conversion; silence is reported as -inf. */
export function parseSimpleAudioPeak(log: string): number {
  const values = [...log.matchAll(/Peak level dB:\s*(-?inf|[-+]?\d+(?:\.\d+)?)/gi)].map(m => m[1].toLowerCase() === '-inf' ? 0 : 10 ** (Number(m[1]) / 20));
  if (!values.length || values.some(value => !Number.isFinite(value))) throw new Error('Could not verify the floating-point audio peak.');
  return Math.max(...values);
}
export function simpleAudioSafetyGain(peak: number): number {
  if (!Number.isFinite(peak) || peak < 0) throw new Error('Invalid floating-point audio peak.');
  return peak > AAC_HEADROOM ? AAC_HEADROOM / peak : 1;
}

function wait<T>(job: Job, promise: Promise<T>, timeoutMs = 180000): Promise<T> {
  if (job.controller.signal.aborted) { void promise.catch(() => {}); return Promise.reject(job.controller.signal.reason); }
  return new Promise<T>((resolve, reject) => {
    const signal = job.controller.signal;
    const abort = () => { clean(); reject(signal.reason); };
    const timer = setTimeout(() => stop(job, new Error('Audio mixing timed out. Try a shorter recording on a desktop browser.')), timeoutMs);
    const clean = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
    signal.addEventListener('abort', abort, { once: true });
    promise.then(value => { clean(); if (signal.aborted) reject(signal.reason); else resolve(value); }, error => { clean(); reject(signal.aborted ? signal.reason : error); });
  });
}
async function exec(job: Job, args: string[], progress?: (value: number) => void, duration = 1): Promise<string> {
  check(job);
  const ff = job.ff!, logs: string[] = [];
  const log = ({ message }: LogEvent) => { logs.push(message); if (logs.length > 300) logs.shift(); };
  const update = ({ time }: ProgressEvent) => { if (Number.isFinite(time)) progress?.(Math.max(0, Math.min(0.99, time / 1000000 / duration))); };
  ff.on('log', log); ff.on('progress', update);
  try {
    const status = await wait(job, ff.exec(['-hide_banner', '-nostdin', '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1', ...args]), 300000);
    if (status !== 0) throw new Error(`Cannot mix this media without changing its video. ${logs.slice(-5).join(' ')}`);
    return logs.join('\n');
  } finally { ff.off('log', log); ff.off('progress', update); }
}
function validateFile(file: File, sound = false): void {
  if (!(file instanceof File) || !file.size || file.size > (sound ? MAX_SOUND_BYTES : MAX_VIDEO_BYTES)) {
    throw new Error(`Choose a nonempty ${sound ? 'own audio file no larger than 150' : 'video no larger than 250'} MiB.`);
  }
}
async function mount(job: Job, file: File, directory: string): Promise<string> {
  const ff = job.ff!, path = `${directory}/source`;
  await wait(job, ff.createDir(directory));
  let mounted = false;
  try { mounted = await wait(job, ff.mount('WORKERFS' as Parameters<FFmpeg['mount']>[0], { blobs: [{ name: 'source', data: file }] }, directory)); }
  catch { check(job); if (file.size > COPY_LIMIT) throw new Error('This browser lacks WORKERFS. Its memory-copy fallback is limited to 64 MiB. Use desktop Chrome or a smaller file.'); }
  check(job);
  if (!mounted) {
    if (file.size > COPY_LIMIT) throw new Error('WORKERFS is unavailable. The memory-copy fallback is limited to 64 MiB.');
    await wait(job, ff.writeFile(path, new Uint8Array(await wait(job, file.arrayBuffer()))));
  }
  return path;
}
async function probe(job: Job, path: string): Promise<SimpleAudioProbe> {
  return parseSimpleAudioProbe(await exec(job, ['-i', path, '-t', '0', '-f', 'null', '-']));
}
async function load(job: Job): Promise<void> {
  const { FFmpeg } = await wait(job, import('@ffmpeg/ffmpeg'));
  check(job);
  const ff = new FFmpeg(); job.ff = ff;
  const base = new URL(import.meta.env.BASE_URL, location.origin);
  await wait(job, ff.load({ classWorkerURL: new URL('ffmpeg/ffmpeg/worker.js', base).href,
    coreURL: new URL('ffmpeg/core/ffmpeg-core.js', base).href, wasmURL: new URL('ffmpeg/core/ffmpeg-core.wasm', base).href }), 90000);
}
/** Zero channels explicitly removes a stale overlay; no AAC input is needed. */
export function buildSimpleAudioRemuxArgs(path: string, outputPath: string, channels: number): string[] {
  if (![0, 1, 2].includes(channels)) throw new Error('Invalid remux audio channel count.');
  const streams = channels ? ['-i', path, '-i', '/simple-mix.m4a', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'copy'] :
    ['-i', path, '-map', '0:v:0', '-c:v', 'copy', '-an'];
  return [...streams, '-map_metadata', '0', '-movflags', '+faststart', outputPath];
}
async function remux(job: Job, file: File, path: string, input: SimpleAudioProbe, channels: number,
  outputPath: string, progress: (value: number) => void): Promise<File> {
  // The very same encoded AAC packets accompany both native and HD video packets.
  await exec(job, buildSimpleAudioRemuxArgs(path, outputPath, channels), progress, input.duration);
  validateSimpleAudioRemux(input, await probe(job, outputPath), channels);
  const data = await wait(job, job.ff!.readFile(outputPath));
  if (!(data instanceof Uint8Array) || !data.byteLength || data.byteLength > file.size + 16 * 1024 * 1024) throw new Error('The remuxed video is empty or exceeds the bounded output size.');
  const output = new File([Uint8Array.from(data).buffer], `${file.name.replace(/\.[^.]+$/, '') || 'recording'}-quiet.mp4`, { type: 'video/mp4' });
  await wait(job, job.ff!.deleteFile(outputPath));
  return output;
}

/** Linear reduction of ALL source audio, optionally mixed with the user's own file.
 * No main-thread audio decoding, neural imports, separation, compression, gating or limiting. */
export async function mixSimpleAudio(file: File, options: SimpleAudioOptions = {}): Promise<SimpleAudioResult> {
  if (options.signal?.aborted) throw abortError();
  if (active) throw new Error('Audio mixing is already running. Wait or cancel it first.');
  const settings = normalizeSimpleAudioSettings(options.settings);
  validateFile(file); if (options.extraFile) validateFile(options.extraFile); if (options.sound) validateFile(options.sound, true);
  const job: Job = { controller: new AbortController() }; active = job;
  const abort = () => stop(job, abortError());
  options.signal?.addEventListener('abort', abort, { once: true });
  let last = 0;
  const report = (progress: number, message: string) => {
    if (job.controller.signal.aborted) return;
    last = Math.max(last, Math.min(1, Math.max(0, progress)));
    try { options.onProgress?.({ progress: last, message }); } catch { /* A UI callback cannot interrupt processing. */ }
  };
  try {
    report(0, 'Loading local audio tools (no AI)…');
    await load(job);
    const path = await mount(job, file, '/simple-input'), input = await probe(job, path);
    validateSimpleAudioVideo(input);
    let extra: { file: File; path: string; input: SimpleAudioProbe } | undefined;
    if (options.extraFile) {
      const extraPath = await mount(job, options.extraFile, '/simple-extra'), extraInput = await probe(job, extraPath);
      validateSimpleAudioPair(input, extraInput);
      extra = { file: options.extraFile, path: extraPath, input: extraInput };
    }
    let soundPath: string | undefined, sound: SimpleAudioProbe | undefined;
    if (options.sound) {
      soundPath = await mount(job, options.sound, '/simple-sound'); sound = await probe(job, soundPath);
      if (!sound.channels) throw new Error('The added file has no readable audio track.');
      if (settings.addedStart >= sound.duration) throw new Error('The added audio offset is at or past the end of your audio file.');
    }
    if (!input.channels && !sound) {
      // Raw footage may be silent while HD retains an overlay from the previous mix.
      // Clearing the selection must remove that overlay, not return the stale HD audio.
      const extraFile = extra?.input.channels ? await remux(job, extra.file, extra.path, extra.input, 0, '/simple-silent-hd.mp4',
        p => report(0.1 + p * 0.88, 'Removing the previous added sound; copying HD video unchanged…')) : options.extraFile;
      report(1, extra?.input.channels ? 'Added sound removed; silent raw video kept unchanged and HD video copied without audio.' :
        'No original audio and no added sound: original video files kept unchanged.');
      check(job);
      return { file, extraFile, duration: input.duration, settings, warning: extra?.input.channels ?
        'No original audio or added sound. The previous HD audio was removed; video packets were copied unchanged.' :
        'No audio track or added sound; original files were returned unchanged.' };
    }
    const channels = Math.max(input.channels, sound?.channels ?? 0), sampleRate = input.sampleRate || sound!.sampleRate;
    const inputs = ['-i', path, ...(soundPath ? ['-ss', settings.addedStart.toFixed(6), '-i', soundPath] : [])];
    const filter = (gain: number) => buildSimpleAudioFilter({ duration: input.duration, originalChannels: input.channels,
      addedChannels: sound?.channels, sampleRate, settings, gain, soundSeeked: true });
    report(0.08, 'Measuring the floating-point audio sum…');
    const measured = await exec(job, [...inputs, '-filter_complex', `${filter(1)};[mixed]astats=metadata=0:reset=0[measured]`,
      '-map', '[measured]', '-vn', '-c:a', 'pcm_f32le', '-f', 'null', '-'], p => report(0.08 + 0.25 * p, 'Checking safe audio peaks…'), input.duration);
    let gain = simpleAudioSafetyGain(parseSimpleAudioPeak(measured));
    let safe = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      await exec(job, ['-y', ...inputs, '-filter_complex', filter(gain), '-map', '[mixed]', '-vn', '-c:a', 'aac', '-b:a', '256k',
        '-ar', String(sampleRate), '-ac', String(channels), '/simple-mix.m4a'], p => report(0.34 + p * 0.24, 'Encoding only your linear audio mix…'), input.duration);
      // AAC can overshoot its input. Re-measure its decoded float output, never clipped s16.
      const decoded = await exec(job, ['-i', '/simple-mix.m4a', '-map', '0:a:0', '-af', 'aformat=sample_fmts=fltp,astats=metadata=0:reset=0',
        '-c:a', 'pcm_f32le', '-f', 'null', '-']);
      const peak = parseSimpleAudioPeak(decoded);
      if (peak <= 0.98) { safe = true; break; }
      gain *= simpleAudioSafetyGain(peak);
    }
    if (!safe) throw new Error('AAC peaks could not be verified safely. No output was returned.');
    report(0.64, 'Copying original video packets unchanged…');
    const output = await remux(job, file, path, input, channels, '/simple-output.mp4', p => report(0.64 + p * (extra ? 0.16 : 0.34), 'Copying native video; no video encoding…'));
    const extraFile = extra ? await remux(job, extra.file, extra.path, extra.input, channels, '/simple-hd.mp4', p => report(0.81 + p * 0.17, 'Copying HD video with exactly the same audio…')) : undefined;
    check(job);
    report(1, 'Ready: original audio lowered, your optional sound mixed, video unchanged.');
    return { file: output, extraFile, duration: input.duration, settings,
      warning: warning + (gain < 1 ? ` Shared peak-safety gain: ${gain.toFixed(6)} (${(20 * Math.log10(gain)).toFixed(2)} dB).` : '') };
  } catch (error) {
    if (job.controller.signal.aborted) throw job.controller.signal.reason;
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    options.signal?.removeEventListener('abort', abort);
    job.ff?.terminate(); if (active === job) active = undefined;
  }
}
