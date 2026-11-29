import type { FFmpeg, LogEvent, ProgressEvent } from '@ffmpeg/ffmpeg';
import type { CleanupMixSource, CleanupOptions, CleanupResult } from './import-contracts';
import type { CleanupWorkerRequest, CleanupWorkerResponse, CleanupWorkerResult } from './audio-clean.worker';
import { MAX_AUDIO_SECONDS, MAX_INPUT_BYTES, MAX_PCM_BYTES, decodePcmWav, validatePcm, validateRemuxProbe } from './audio-clean-dsp';
import { normalizeGameAudioMix } from './game-audio-mix';

type Job = { controller: AbortController; ff?: FFmpeg; worker?: Worker; context?: AudioContext };
type Probe = { duration: number; codec: string; channels: number; sampleRate: number };
let active: Job | undefined;
const abortError = () => new DOMException('Audio cleanup cancelled.', 'AbortError');
const assetBase = () => new URL(import.meta.env.BASE_URL, location.origin).href;
const warning = 'A gentle local three-stem mix, not perfect source isolation. Quiet music/speech and some original sound are retained to protect natural game effects. Models were not trained specifically for PUBG; compare previews. Single-thread CPU inference can need roughly 3 GB RAM. Retained PCM stems allow later changes without inference.';
function check(job: Job): void { if (job.controller.signal.aborted) throw job.controller.signal.reason; }
function stop(job: Job, reason: Error): void {
  if (!job.controller.signal.aborted) job.controller.abort(reason);
  job.worker?.terminate(); job.worker = undefined;
  job.ff?.terminate(); job.ff = undefined;
  void job.context?.close().catch(() => {}); job.context = undefined;
}
/** Independent from render.ts: cancellation never terminates the video editor. */
export function cancelAudioCleanup(): void { if (active) stop(active, abortError()); }

function wait<T>(job: Job, promise: Promise<T>, timeoutMs = 180000): Promise<T> {
  if (job.controller.signal.aborted) { void promise.catch(() => {}); return Promise.reject(job.controller.signal.reason); }
  return new Promise<T>((resolve, reject) => {
    const signal = job.controller.signal;
    const abort = () => { clean(); reject(signal.reason); };
    const timer = setTimeout(() => stop(job, new Error('Audio cleanup timed out. Try a shorter recording on a desktop browser.')), timeoutMs);
    const clean = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
    signal.addEventListener('abort', abort, { once: true });
    promise.then(value => { clean(); if (signal.aborted) reject(signal.reason); else resolve(value); }, error => { clean(); reject(signal.aborted ? signal.reason : error); });
  });
}

async function exec(job: Job, args: string[], onProgress?: (fraction: number) => void, duration = 1): Promise<string[]> {
  check(job);
  const ff = job.ff!, logs: string[] = [];
  const log = ({ message }: LogEvent) => { logs.push(message); if (logs.length > 100) logs.shift(); };
  const progress = ({ time }: ProgressEvent) => { if (Number.isFinite(time)) onProgress?.(Math.max(0, Math.min(0.99, time / 1000000 / duration))); };
  ff.on('log', log); ff.on('progress', progress);
  try {
    const status = await wait(job, ff.exec(args), 300000);
    if (status !== 0) throw new Error(`Cannot process this recording without changing its video. Try a standard H.264 MP4 with AAC audio. ${logs.slice(-4).join(' ')}`);
    return logs;
  } finally { ff.off('log', log); ff.off('progress', progress); }
}

function validateFile(file: File): void {
  if (!(file instanceof File) || !file.size || file.size > MAX_INPUT_BYTES) throw new Error('Choose a nonempty recording no larger than 250 MiB.');
}
async function mount(job: Job, file: File, directory = '/audio-input'): Promise<string> {
  const ff = job.ff!, path = `${directory}/source`;
  await wait(job, ff.createDir(directory));
  let mounted = false;
  try { mounted = await wait(job, ff.mount('WORKERFS' as Parameters<FFmpeg['mount']>[0], { blobs: [{ name: 'source', data: file }] }, directory)); }
  catch { check(job); if (file.size > 64 * 1024 * 1024) throw new Error('This browser lacks WORKERFS. Its copy fallback is limited to 64 MiB. Use desktop Chrome or a smaller file.'); }
  check(job);
  if (!mounted) {
    if (file.size > 64 * 1024 * 1024) throw new Error('WORKERFS is unavailable. The memory-copy fallback is limited to 64 MiB.');
    await wait(job, ff.writeFile(path, new Uint8Array(await wait(job, file.arrayBuffer()))));
  }
  return path;
}

async function probe(job: Job, path: string): Promise<Probe> {
  const logs = await exec(job, ['-hide_banner', '-threads', '1', '-i', path, '-t', '0', '-f', 'null', '-']);
  const text = logs.join('\n').split(/Output #0,/)[0];
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  const duration = match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : NaN;
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_AUDIO_SECONDS) throw new Error('Recording duration must be known and no longer than five minutes.');
  const codec = /Stream #0:\d+[^\r\n]*?: Video:\s*(\w+)/.exec(text)?.[1];
  if (!codec || !['h264', 'hevc', 'av1', 'mpeg4'].includes(codec)) throw new Error('This video codec cannot be safely copied into MP4 here. Use H.264 MP4; cleanup never re-encodes or upscales video.');
  const audio = /Stream #0:\d+[^\r\n]*?: Audio:[^\r\n]*/.exec(text)?.[0];
  if (!audio) throw new Error('The recording has no readable audio stream.');
  const channels = /\b(mono|1 channels)\b/.test(audio) ? 1 : /\b(stereo|2 channels)\b/.test(audio) ? 2 : 0;
  if (!channels) throw new Error('Only mono or stereo audio is supported, without downmixing.');
  const sampleRate = Number(/\b(\d+) Hz\b/.exec(audio)?.[1]);
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000) throw new Error('Unsupported source audio sample rate.');
  return { duration, codec, channels, sampleRate };
}

async function decode(job: Job, file: File, input: Probe): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  if (Math.ceil(input.duration * input.sampleRate) * input.channels * 4 > MAX_PCM_BYTES) throw new Error('Native-rate audio exceeds the 128 MiB PCM limit. Choose a shorter clip.');
  let decoded: AudioBuffer | undefined;
  try {
    // Preserve native sample rate/channel layout. Unsupported browsers use FFmpeg.
    const context = new AudioContext({ sampleRate: input.sampleRate });
    job.context = context;
    decoded = await wait(job, context.decodeAudioData(await wait(job, file.arrayBuffer())), 90000);
  } catch { check(job); }
  finally {
    const context = job.context; job.context = undefined;
    if (context && context.state !== 'closed') await wait(job, context.close(), 10000);
  }
  if (decoded) {
    if (decoded.numberOfChannels !== input.channels || decoded.sampleRate !== input.sampleRate) throw new Error('Browser decoding changed the native audio format.');
    if (decoded.duration > MAX_AUDIO_SECONDS || decoded.length * decoded.numberOfChannels * 4 > MAX_PCM_BYTES) throw new Error('Decoded audio exceeds five minutes or the 128 MiB PCM limit.');
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded!.getChannelData(c));
    validatePcm(channels, decoded.sampleRate);
    return { channels, sampleRate: decoded.sampleRate };
  }
  // Safety cap, not silent truncation: PCM validation rejects >300 seconds.
  await exec(job, ['-threads', '1', '-i', '/audio-input/source', '-map', '0:a:0', '-vn', '-t', '301', '-c:a', 'pcm_s16le', '/original.wav']);
  const value = await wait(job, job.ff!.readFile('/original.wav'));
  if (!(value instanceof Uint8Array) || value.byteLength > MAX_PCM_BYTES / 2 + 65536) throw new Error('Extracted audio exceeds the PCM memory limit.');
  const pcm = decodePcmWav(Uint8Array.from(value).buffer);
  await wait(job, job.ff!.deleteFile('/original.wav'));
  if (pcm.channels.length !== input.channels || pcm.sampleRate !== input.sampleRate) throw new Error('Extracted audio changed the native channel layout or sample rate.');
  return pcm;
}

function runWorker(job: Job, request: CleanupWorkerRequest, report: (value: number, message: string) => void): Promise<CleanupWorkerResult> {
  const worker = new Worker(new URL('./audio-clean.worker.ts', import.meta.url), { type: 'module' });
  job.worker = worker;
  const promise = new Promise<CleanupWorkerResult>((resolve, reject) => {
    worker.onerror = event => { event.preventDefault(); reject(new Error(`Audio worker failed. Inference may need roughly 3 GB RAM. ${event.message}`)); };
    worker.onmessageerror = () => reject(new Error('Could not read audio worker results.'));
    worker.onmessage = ({ data }: MessageEvent<CleanupWorkerResponse>) => {
      if (data.type === 'progress') report(0.15 + 0.68 * data.progress, data.message);
      else if (data.type === 'error') reject(new Error(data.message));
      else resolve(data);
    };
    worker.postMessage(request, request.type === 'separate' ? request.channels.map(c => c.buffer as ArrayBuffer) : []);
  });
  const timeout = request.type === 'remix' ? 180000 : request.model === 'mrx' ? 30 * 60 * 1000 : 60 * 60 * 1000;
  return wait(job, promise, timeout).finally(() => {
    worker.onmessage = null; worker.onerror = null; worker.onmessageerror = null;
    worker.terminate(); if (job.worker === worker) job.worker = undefined;
  });
}

/** Permit only AAC/container rounding, never an arbitrary shorter stem set. */
export function validateMixPair(input: Pick<Probe, 'duration' | 'channels'>, pcm: { frames: number; sampleRate: number; channelCount: number }): void {
  const duration = pcm.frames / pcm.sampleRate;
  if (!Number.isInteger(pcm.frames) || pcm.frames <= 0 || !Number.isInteger(pcm.sampleRate) || pcm.sampleRate < 8000 || pcm.sampleRate > 96000 ||
      !Number.isFinite(input.duration) || input.duration <= 0 || input.duration > MAX_AUDIO_SECONDS || duration > MAX_AUDIO_SECONDS ||
      input.channels !== pcm.channelCount || ![1, 2].includes(pcm.channelCount) || Math.abs(input.duration - duration) > 0.25) {
    throw new Error('Video and retained stems are not the same clip duration/channel layout. Select the matching original clip; audio is never silently truncated or downmixed.');
  }
}

async function remux(job: Job, file: File, path: string, input: Probe, suffix: string, report: (value: number, message: string) => void, from: number, span: number): Promise<File> {
  const outputPath = `/${suffix}.mp4`;
  await exec(job, ['-threads', '1', '-i', path, '-i', '/mix.wav',
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
    '-af', 'apad', '-t', input.duration.toFixed(6), '-movflags', '+faststart', '-map_metadata', '0', outputPath],
  p => report(from + span * p, 'Copying original video; encoding only the gentle audio mix…'), input.duration);
  const verified = await exec(job, ['-hide_banner', '-threads', '1', '-i', outputPath, '-map', '0:v:0', '-map', '0:a:0', '-t', '0', '-f', 'null', '-']);
  validateRemuxProbe(verified.join('\n'), input);
  const output = await wait(job, job.ff!.readFile(outputPath));
  if (!(output instanceof Uint8Array) || !output.byteLength) throw new Error('Audio cleanup produced an empty video.');
  const result = new File([Uint8Array.from(output).buffer], `${file.name.replace(/\.[^.]+$/, '').replace(/-effects$/, '') || 'recording'}-effects.mp4`, { type: 'video/mp4' });
  await wait(job, job.ff!.deleteFile(outputPath));
  return result;
}

async function run<T>(options: CleanupOptions, work: (job: Job, report: (value: number, message: string) => void) => Promise<T>): Promise<T> {
  if (options.signal?.aborted) throw abortError();
  if (active) throw new Error('Audio cleanup is already running. Wait or cancel it first.');
  const job: Job = { controller: new AbortController() }; active = job;
  const abort = () => stop(job, abortError());
  options.signal?.addEventListener('abort', abort, { once: true });
  let last = 0;
  const report = (progress: number, message: string) => {
    if (job.controller.signal.aborted) return;
    last = Math.max(last, Math.min(1, Math.max(0, progress)));
    try { options.onProgress?.({ progress: last, message }); } catch { /* UI callbacks must not interrupt cleanup. */ }
  };
  try {
    const result = await work(job, report); check(job); return result;
  } catch (error) {
    if (job.controller.signal.aborted) throw job.controller.signal.reason;
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    options.signal?.removeEventListener('abort', abort);
    job.worker?.terminate(); job.ff?.terminate();
    void job.context?.close().catch(() => {});
    if (active === job) active = undefined;
  }
}
async function loadTools(job: Job): Promise<void> {
  const { FFmpeg } = await wait(job, import('@ffmpeg/ffmpeg'));
  check(job);
  const ff = new FFmpeg(); job.ff = ff;
  const base = assetBase();
  await wait(job, ff.load({
    classWorkerURL: new URL('ffmpeg/ffmpeg/worker.js', base).href,
    coreURL: new URL('ffmpeg/core/ffmpeg-core.js', base).href,
    wasmURL: new URL('ffmpeg/core/ffmpeg-core.wasm', base).href,
  }), 90000);
}
const wavBlob = (buffer: ArrayBuffer) => new Blob([buffer], { type: 'audio/wav' });

/** One local forward pass per chunk extracts all three stems, then a gentle mix. */
export async function cleanupAudio(file: File, options: CleanupOptions = {}): Promise<CleanupResult> {
  return run(options, async (job, report) => {
    validateFile(file);
    const model = options.model ?? 'mrx';
    if (model !== 'mrx' && model !== 'tiger') throw new Error('Choose MRX or TIGER.');
    const mix = normalizeGameAudioMix(options.mix);
    report(0, 'Loading local audio tools…');
    await loadTools(job);
    const path = await mount(job, file), input = await probe(job, path);
    report(0.06, 'Decoding native source audio locally…');
    const pcm = await decode(job, file, input);
    validateMixPair(input, { frames: pcm.channels[0].length, sampleRate: pcm.sampleRate, channelCount: pcm.channels.length });
    report(0.15, 'Starting local three-stem separation…');
    const result = await runWorker(job, { type: 'separate', channels: pcm.channels, sampleRate: pcm.sampleRate, model, assetBase: assetBase(), mix }, report);
    validateMixPair(input, result);
    if (!result.original || !result.dialogue || !result.music || !result.effects) throw new Error('The worker did not return all retained audio stems.');
    const mixSource: CleanupMixSource = { original: wavBlob(result.original), dialogue: wavBlob(result.dialogue), music: wavBlob(result.music), effects: wavBlob(result.effects) };
    await wait(job, job.ff!.writeFile('/mix.wav', new Uint8Array(result.wav)));
    const output = await remux(job, file, path, input, 'effects', report, 0.84, 0.15);
    report(1, 'Natural game-audio mix ready. Compare before use; sliders can remix without running the model again.');
    return { file: output, originalWav: mixSource.original, effectsWav: wavBlob(result.wav), mixSource, mixSettings: result.mixSettings, duration: input.duration, model: model.toUpperCase(), warning };
  });
}

/** Fast local remix: a fresh worker reads retained PCM only, with no neural imports.
 * Both editor/native and optional HD files get the same mix via video stream copy. */
export async function remixAudio(file: File, mixSource: CleanupMixSource, options: CleanupOptions & { extraFile?: File } = {}): Promise<CleanupResult & { extraFile?: File }> {
  return run(options, async (job, report) => {
    validateFile(file); if (options.extraFile) validateFile(options.extraFile);
    const mix = normalizeGameAudioMix(options.mix);
    report(0, 'Preparing a local remix from retained stems (no inference)…');
    const result = await runWorker(job, { type: 'remix', source: mixSource, mix }, report);
    await loadTools(job);
    const path = await mount(job, file), input = await probe(job, path);
    validateMixPair(input, result);
    let extra: { file: File; path: string; input: Probe } | undefined;
    if (options.extraFile) {
      const extraPath = await mount(job, options.extraFile, '/audio-extra');
      const extraInput = await probe(job, extraPath);
      validateMixPair(extraInput, result);
      if (Math.abs(extraInput.duration - input.duration) > 0.25 || extraInput.channels !== input.channels) throw new Error('The native and HD inputs must be matching versions of the same clip.');
      extra = { file: options.extraFile, path: extraPath, input: extraInput };
    }
    await wait(job, job.ff!.writeFile('/mix.wav', new Uint8Array(result.wav)));
    const output = await remux(job, file, path, input, 'effects', report, 0.84, extra ? 0.07 : 0.15);
    const extraFile = extra ? await remux(job, extra.file, extra.path, extra.input, 'effects-hd', report, 0.92, 0.07) : undefined;
    report(1, 'Remix ready; native and HD video streams were copied unchanged.');
    return { file: output, extraFile, originalWav: mixSource.original, effectsWav: wavBlob(result.wav), mixSource,
      mixSettings: result.mixSettings, duration: input.duration, model: (options.model ?? 'mrx').toUpperCase(), warning };
  });
}
