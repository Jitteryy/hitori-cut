import type { FFmpeg, LogEvent, ProgressEvent } from '@ffmpeg/ffmpeg';
import type { CleanupOptions, CleanupResult } from './import-contracts';
import type { CleanupWorkerRequest, CleanupWorkerResponse } from './audio-clean.worker';
import { CLEAN_SAMPLE_RATE, MAX_AUDIO_SECONDS, MAX_INPUT_BYTES, MAX_PCM_BYTES, decodePcmWav, validatePcm, validateRemuxProbe } from './audio-clean-dsp';

type Job = { controller: AbortController; ff?: FFmpeg; worker?: Worker; context?: AudioContext };
let active: Job | undefined;
const abortError = () => new DOMException('Audio cleanup cancelled.', 'AbortError');
const assetBase = () => new URL(import.meta.env.BASE_URL, location.origin).href;
function check(job: Job): void { if (job.controller.signal.aborted) throw job.controller.signal.reason; }
function stop(job: Job, reason: Error): void {
  if (!job.controller.signal.aborted) job.controller.abort(reason);
  job.worker?.terminate(); job.worker = undefined;
  job.ff?.terminate(); job.ff = undefined;
  void job.context?.close().catch(() => {}); job.context = undefined;
}
/** Independent from render.ts: cancellation never terminates the video editor. */
export function cancelAudioCleanup(): void { if (active) stop(active, abortError()); }

/** Every wait is cancellable; timer/listener is removed on all completion paths. */
function wait<T>(job: Job, promise: Promise<T>, timeoutMs = 180000): Promise<T> {
  if (job.controller.signal.aborted) {
    // A caller may already have started FFmpeg/decode when cancellation arrived.
    // Consume that pending rejection even though this wait is already aborted.
    void promise.catch(() => {});
    return Promise.reject(job.controller.signal.reason);
  }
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
  const ff = job.ff!;
  const logs: string[] = [];
  const log = ({ message }: LogEvent) => { logs.push(message); if (logs.length > 80) logs.shift(); };
  const progress = ({ time }: ProgressEvent) => {
    if (Number.isFinite(time)) onProgress?.(Math.max(0, Math.min(0.99, time / 1000000 / duration)));
  };
  ff.on('log', log); ff.on('progress', progress);
  try {
    const status = await wait(job, ff.exec(args), 300000);
    if (status !== 0) throw new Error(`Cannot process this recording without changing its video. Try a standard H.264 MP4 with AAC audio. ${logs.slice(-4).join(' ')}`);
    return logs;
  } finally { ff.off('log', log); ff.off('progress', progress); }
}

async function mount(job: Job, file: File): Promise<void> {
  const ff = job.ff!;
  await wait(job, ff.createDir('/audio-input'));
  let mounted = false;
  try {
    mounted = await wait(job, ff.mount('WORKERFS' as Parameters<FFmpeg['mount']>[0], { blobs: [{ name: 'source', data: file }] }, '/audio-input'));
  } catch (error) { check(job); if (file.size > 64 * 1024 * 1024) throw new Error('This browser lacks WORKERFS. For memory safety its copy fallback is limited to 64 MiB. Use desktop Chrome or a smaller file.'); }
  check(job);
  if (!mounted) {
    if (file.size > 64 * 1024 * 1024) throw new Error('WORKERFS is unavailable. The memory-copy fallback is limited to 64 MiB.');
    await wait(job, ff.writeFile('/audio-input/source', new Uint8Array(await wait(job, file.arrayBuffer()))));
  }
}

async function decode(job: Job, file: File): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  // decodeAudioData handles AAC in MP4 on Chrome, but not all video containers.
  // A dedicated 44.1k context bounds output PCM even for high-rate input.
  let decoded: AudioBuffer | undefined;
  try {
    const context = new AudioContext({ sampleRate: CLEAN_SAMPLE_RATE });
    job.context = context;
    decoded = await wait(job, context.decodeAudioData(await wait(job, file.arrayBuffer())), 90000);
  } catch (error) { check(job); /* unsupported container: extract with our own FFmpeg */ }
  finally {
    const context = job.context; job.context = undefined;
    if (context && context.state !== 'closed') await wait(job, context.close(), 10000);
  }
  if (decoded) {
    if (decoded.numberOfChannels < 1 || decoded.numberOfChannels > 2) throw new Error('Only mono/stereo recordings are supported; multichannel audio is not silently downmixed.');
    if (decoded.duration > MAX_AUDIO_SECONDS || decoded.length * decoded.numberOfChannels * 4 > MAX_PCM_BYTES) throw new Error('Decoded audio exceeds five minutes or the 128 MiB PCM limit.');
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded!.getChannelData(c));
    validatePcm(channels, decoded.sampleRate);
    return { channels, sampleRate: decoded.sampleRate };
  }
  // -t 301 is a safety cap, not silent truncation: validation rejects >300 s.
  // No -ac: preserve original mono/stereo, reject >2 channels before this call.
  await exec(job, ['-threads', '1', '-i', '/audio-input/source', '-map', '0:a:0', '-vn', '-t', '301', '-ar', String(CLEAN_SAMPLE_RATE), '-c:a', 'pcm_s16le', '/original.wav']);
  const value = await wait(job, job.ff!.readFile('/original.wav'));
  if (!(value instanceof Uint8Array)) throw new Error('Could not extract PCM audio.');
  if (value.byteLength > MAX_PCM_BYTES / 2 + 65536) throw new Error('Extracted audio exceeds the PCM memory limit.');
  const pcm = decodePcmWav(Uint8Array.from(value).buffer);
  await wait(job, job.ff!.deleteFile('/original.wav'));
  return pcm;
}

function infer(job: Job, channels: Float32Array[], sampleRate: number, model: 'mrx' | 'tiger', report: (value: number, message: string) => void): Promise<{ wav: ArrayBuffer; original: ArrayBuffer }> {
  const worker = new Worker(new URL('./audio-clean.worker.ts', import.meta.url), { type: 'module' });
  job.worker = worker;
  const promise = new Promise<{ wav: ArrayBuffer; original: ArrayBuffer }>((resolve, reject) => {
    worker.onerror = event => { event.preventDefault(); reject(new Error(`Audio model worker failed. Your browser may not have enough memory (roughly 3 GB is needed). ${event.message}`)); };
    worker.onmessageerror = () => reject(new Error('Could not read audio model results.'));
    worker.onmessage = ({ data }: MessageEvent<CleanupWorkerResponse>) => {
      if (data.type === 'progress') report(0.15 + 0.68 * data.progress, data.message);
      else if (data.type === 'error') reject(new Error(data.message));
      else resolve(data);
    };
    const request: CleanupWorkerRequest = { channels, sampleRate, model, assetBase: assetBase() };
    worker.postMessage(request, channels.map(c => c.buffer as ArrayBuffer));
  });
  return wait(job, promise, model === 'mrx' ? 30 * 60 * 1000 : 60 * 60 * 1000).finally(() => {
    worker.onmessage = null; worker.onerror = null; worker.onmessageerror = null;
    worker.terminate(); if (job.worker === worker) job.worker = undefined;
  });
}

/** Local ML soundtrack separation, followed by a video stream-copy remux.
 * No uploads, language detector, GPU requirement, or CDN fallback. */
export async function cleanupAudio(file: File, options: CleanupOptions = {}): Promise<CleanupResult> {
  if (options.signal?.aborted) throw abortError();
  if (active) throw new Error('Audio cleanup is already running. Wait or cancel it first.');
  if (!file || !file.size || file.size > MAX_INPUT_BYTES) throw new Error('Choose a nonempty recording no larger than 250 MiB.');
  const model = options.model ?? 'mrx';
  if (model !== 'mrx' && model !== 'tiger') throw new Error('Choose MRX or TIGER.');
  const job: Job = { controller: new AbortController() };
  active = job;
  const abort = () => stop(job, abortError());
  options.signal?.addEventListener('abort', abort, { once: true });
  let last = 0;
  const report = (progress: number, message: string) => {
    if (job.controller.signal.aborted) return;
    last = Math.max(last, Math.min(1, Math.max(0, progress)));
    try { options.onProgress?.({ progress: last, message }); } catch { /* UI callback must not interrupt cleanup */ }
  };
  try {
    report(0, 'Loading local audio tools…');
    const { FFmpeg } = await wait(job, import('@ffmpeg/ffmpeg'));
    check(job);
    const ff = new FFmpeg(); job.ff = ff;
    const base = assetBase();
    await wait(job, ff.load({
      classWorkerURL: new URL('ffmpeg/ffmpeg/worker.js', base).href,
      coreURL: new URL('ffmpeg/core/ffmpeg-core.js', base).href,
      wasmURL: new URL('ffmpeg/core/ffmpeg-core.wasm', base).href,
    }), 90000);
    await mount(job, file);
    const logs = await exec(job, ['-hide_banner', '-threads', '1', '-i', '/audio-input/source', '-t', '0', '-f', 'null', '-']);
    const text = logs.join('\n');
    const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
    const duration = durationMatch ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3]) : NaN;
    if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_AUDIO_SECONDS) throw new Error('Recording duration must be known and no longer than five minutes.');
    const video = /Stream #0:\d+[^\r\n]*?: Video:\s*(\w+)/.exec(text);
    if (!video || !['h264', 'hevc', 'av1', 'mpeg4'].includes(video[1])) throw new Error('This video codec cannot be safely copied into MP4 here. Use H.264 MP4; cleanup never re-encodes or upscales video.');
    const audio = /Stream #0:\d+[^\r\n]*?: Audio:[^\r\n]*/.exec(text)?.[0];
    if (!audio) throw new Error('The recording has no readable audio stream.');
    if (!/\b(mono|stereo|[12] channels)\b/.test(audio)) throw new Error('Only mono or stereo audio is supported, without downmixing.');
    report(0.06, 'Decoding source audio locally…');
    const pcm = await decode(job, file);
    report(0.15, 'Starting real ML effects separation…');
    const { wav, original } = await infer(job, pcm.channels, pcm.sampleRate, model, report);
    const effectsWav = new Blob([wav], { type: 'audio/wav' });
    const originalWav = new Blob([original], { type: 'audio/wav' });
    report(0.84, 'Copying original video; encoding only the effects audio…');
    await wait(job, ff.writeFile('/effects.wav', new Uint8Array(wav)));
    await exec(job, ['-threads', '1', '-i', '/audio-input/source', '-i', '/effects.wav',
      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
      '-af', 'apad', '-t', duration.toFixed(6), '-movflags', '+faststart', '-map_metadata', '0', '/effects.mp4'],
    p => report(0.85 + 0.14 * p, 'Remuxing original-quality video with effects audio…'), duration);
    report(0.99, 'Verifying the cleaned MP4 audio, video and duration…');
    const verified = await exec(job, ['-hide_banner', '-threads', '1', '-i', '/effects.mp4', '-map', '0:v:0', '-map', '0:a:0', '-t', '0', '-f', 'null', '-']);
    validateRemuxProbe(verified.join('\n'), { duration, codec: video[1], channels: pcm.channels.length });
    const output = await wait(job, ff.readFile('/effects.mp4'));
    if (!(output instanceof Uint8Array) || !output.byteLength) throw new Error('Audio cleanup produced an empty video.');
    const result = new File([Uint8Array.from(output).buffer], `${file.name.replace(/\.[^.]+$/, '') || 'recording'}-effects.mp4`, { type: 'video/mp4' });
    check(job);
    report(1, 'Effects-only video ready. Compare the original and cleaned audio before use.');
    check(job);
    return { file: result, originalWav, effectsWav, duration, model: model.toUpperCase(),
      warning: 'ML estimates effects, not a perfect game-audio track. Speech/music may leak; footsteps, shots and other effects can be damaged. Chinese and other dialogue is treated as speech, not translated. These soundtrack models were not trained specifically for PUBG. Compare both previews. Runs locally on single-thread CPU; roughly 3 GB RAM may be needed and low-memory devices can fail.' };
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
