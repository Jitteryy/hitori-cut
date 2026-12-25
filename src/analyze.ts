import type { AnalyzeOptions, Candidate, MusicAnalysis, VideoSource } from './contracts';

const HOP = 0.025;
const SAMPLE_RATE = 16_000;
const MAX_FILE_BYTES = 24 * 1024 * 1024;
const VIDEO_AUDIO_LIMIT = 90;
const MUSIC_AUDIO_LIMIT = 180;
const METADATA_TIMEOUT = 12_000;
const SEEK_TIMEOUT = 4_000;
const PICTURE_TIMEOUT = 2_000;
const DECODE_TIMEOUT = 20_000;
/** Shown to the person as they are: after the name of the file, after another sentence, or alone. */
const NO_ANSWER = 'Браузер не дождался этого файла. Закрой тяжёлые вкладки и попробуй ещё раз.';

function aborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Analysis cancelled', 'AbortError');
}

function bounded<T>(promise: Promise<T>, timeout: number, signal?: AbortSignal): Promise<T> {
  aborted(signal);
  return new Promise((resolve, reject) => {
    const finish = (callback: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      callback();
    };
    const cancel = () => finish(() => reject(new DOMException('Analysis cancelled', 'AbortError')));
    const timer = setTimeout(() => finish(() => reject(new Error(NO_ANSWER))), timeout);
    signal?.addEventListener('abort', cancel, { once: true });
    promise.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
  });
}

function waitMedia(media: HTMLMediaElement, event: string, timeout: number, signal?: AbortSignal, start?: () => void): Promise<void> {
  aborted(signal);
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      media.removeEventListener(event, ready);
      media.removeEventListener('error', error);
      signal?.removeEventListener('abort', cancel);
    };
    const ready = () => { cleanup(); resolve(); };
    const error = () => { cleanup(); reject(new Error('Браузер не смог открыть этот файл. Скопируй его ещё раз или пересохрани в MP4 с H.264.')); };
    const cancel = () => { cleanup(); reject(new DOMException('Analysis cancelled', 'AbortError')); };
    const timer = setTimeout(() => { cleanup(); reject(new Error(NO_ANSWER)); }, timeout);
    media.addEventListener(event, ready, { once: true });
    media.addEventListener('error', error, { once: true });
    signal?.addEventListener('abort', cancel, { once: true });
    try { start?.(); } catch (reason) { cleanup(); reject(reason); }
  });
}

function release(media: HTMLMediaElement, url: string): void {
  media.pause();
  media.removeAttribute('src');
  media.load();
  URL.revokeObjectURL(url);
}

async function metadata(file: File, kind: 'audio' | 'video', signal?: AbortSignal) {
  aborted(signal);
  const media = document.createElement(kind);
  const url = URL.createObjectURL(file);
  try {
    // Asked for the length alone, the browser reports the first picture as ready without having looked at it.
    media.preload = kind === 'video' ? 'auto' : 'metadata';
    await waitMedia(media, 'loadedmetadata', METADATA_TIMEOUT, signal, () => { media.src = url; media.load(); });
    if (!Number.isFinite(media.duration) || media.duration <= 0) throw new Error('В этом файле не записана длина видео. Пересохрани его в MP4 с H.264.');
    // The head of a file that was never copied to the end promises a picture that is not there, and the editor stayed black.
    // The browser says so at once, on the way to the first picture. A slow one is no reason to refuse a recording.
    if (kind === 'video' && (media as HTMLVideoElement).videoWidth && media.readyState < 2) {
      await waitMedia(media, 'loadeddata', PICTURE_TIMEOUT, signal).catch(error => { if (error.message !== NO_ANSWER) throw error; });
    }
    return { duration: media.duration, width: kind === 'video' ? (media as HTMLVideoElement).videoWidth : 0, height: kind === 'video' ? (media as HTMLVideoElement).videoHeight : 0 };
  } finally { release(media, url); }
}

export async function getVideoMetadata(file: File, signal?: AbortSignal): Promise<{ duration: number; width: number; height: number }> {
  const result = await metadata(file, 'video', signal);
  if (!result.width || !result.height) throw new Error('Браузер не видит в этом файле картинки. Если это видео, пересохрани его в MP4 с H.264.');
  return result;
}

/** RMS windows, not event probabilities. Exported separately for deterministic tests. */
export function energyEnvelope(samples: ArrayLike<number>, sampleRate: number, windowSeconds = HOP): Float32Array {
  if (!(sampleRate > 0) || !(windowSeconds > 0) || !Number.isFinite(sampleRate * windowSeconds)) throw new Error('Invalid envelope rate');
  const size = Math.max(1, Math.round(sampleRate * windowSeconds));
  const result = new Float32Array(Math.ceil(samples.length / size));
  for (let i = 0; i < result.length; i++) {
    let sum = 0;
    const end = Math.min(samples.length, (i + 1) * size);
    for (let j = i * size; j < end; j++) { const value = Number.isFinite(samples[j]) ? samples[j] : 0; sum += value * value; }
    result[i] = Math.sqrt(sum / (end - i * size));
  }
  return result;
}

function onsets(envelope: ArrayLike<number>): Float32Array {
  const result = new Float32Array(envelope.length);
  let previous = 0;
  for (let i = 0; i < envelope.length; i++) {
    const value = Math.max(0, Number.isFinite(envelope[i]) ? envelope[i] : 0);
    result[i] = Math.max(0, value - previous);
    previous = previous * 0.75 + value * 0.25;
  }
  return result;
}

export function findAudioCandidates(envelope: ArrayLike<number>, hopSeconds: number, duration = envelope.length * hopSeconds): Candidate[] {
  if (!(hopSeconds > 0) || !Number.isFinite(duration) || duration <= 0) return [];
  const onset = onsets(envelope);
  let sum = 0, squares = 0, peak = 0;
  for (const value of onset) { sum += value; squares += value * value; peak = Math.max(peak, value); }
  if (peak < 0.0001) return [];
  const mean = sum / Math.max(1, onset.length);
  const threshold = mean + Math.sqrt(Math.max(0, squares / Math.max(1, onset.length) - mean * mean)) * 0.7;
  const candidates: Candidate[] = [];
  for (let i = 1; i < onset.length - 1; i++) {
    if (onset[i] >= threshold && onset[i] > onset[i - 1] && onset[i] >= onset[i + 1] && i * hopSeconds < duration) {
      candidates.push({ time: i * hopSeconds, score: onset[i] / peak, reason: 'audio' });
    }
  }
  return diverseCandidates(candidates, 80, 1.2);
}

function diverseCandidates(candidates: Candidate[], limit: number, spacing: number): Candidate[] {
  const selected: Candidate[] = [];
  for (const candidate of [...candidates].sort((a, b) => b.score - a.score || a.time - b.time)) {
    if (selected.every(other => Math.abs(candidate.time - other.time) >= spacing)) selected.push(candidate);
    if (selected.length >= limit) break;
  }
  return selected.sort((a, b) => a.time - b.time);
}

export function waveformFromEnvelope(envelope: ArrayLike<number>, points = 144): number[] {
  if (!envelope.length || points <= 0) return [];
  const count = Math.min(envelope.length, Math.floor(points));
  const waveform = Array.from({ length: count }, (_, i) => {
    let max = 0;
    for (let j = Math.floor(i * envelope.length / count); j < Math.floor((i + 1) * envelope.length / count); j++) max = Math.max(max, Number.isFinite(envelope[j]) ? envelope[j] : 0);
    return max;
  });
  const peak = Math.max(...waveform);
  return waveform.map(value => peak > 0 ? value / peak : 0);
}

/** Onset autocorrelation estimates tempo only; silence/weak periodicity returns null. */
export function estimateBpm(envelope: ArrayLike<number>, hopSeconds = HOP): Pick<MusicAnalysis, 'bpm' | 'confidence' | 'beats'> {
  const empty = { bpm: null, confidence: 0, beats: [] };
  if (!(hopSeconds > 0) || !Number.isFinite(hopSeconds) || envelope.length * hopSeconds < 6) return empty;
  const onset = onsets(envelope);
  const minLag = Math.max(2, Math.floor(60 / (200 * hopSeconds)));
  const maxLag = Math.min(Math.ceil(60 / (60 * hopSeconds)), Math.floor(onset.length / 3));
  const correlations: number[] = [];
  let bestLag = 0, bestWeighted = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let cross = 0, left = 0, right = 0;
    for (let i = lag; i < onset.length; i++) { cross += onset[i] * onset[i - lag]; left += onset[i] ** 2; right += onset[i - lag] ** 2; }
    const correlation = left && right ? cross / Math.sqrt(left * right) : 0;
    correlations[lag] = correlation;
    const tempo = 60 / (lag * hopSeconds);
    const weighted = correlation * (0.94 + 0.06 * Math.exp(-(((tempo - 120) / 45) ** 2)));
    if (weighted > bestWeighted) { bestWeighted = weighted; bestLag = lag; }
  }
  if (!bestLag) return empty;
  const correlation = correlations[bestLag];
  const ordered = correlations.slice(minLag).sort((a, b) => a - b);
  const background = ordered[Math.floor(ordered.length / 2)] ?? 0;
  const confidence = Math.max(0, Math.min(1, correlation * (correlation - background) / Math.max(0.01, 1 - background)));
  if (correlation < 0.35 || confidence < 0.18) return empty;
  // Estimate beat phase from measured onsets, rather than assuming a beat at t=0.
  let phase = 0, phaseEnergy = 0, active = 0;
  let peak = 0;
  for (const value of onset) peak = Math.max(peak, value);
  for (let i = 1; i < onset.length - 1; i++) if (onset[i] > peak * 0.2 && onset[i] > onset[i - 1] && onset[i] >= onset[i + 1]) active++;
  if (active < 6 || peak < 0.0001) return empty;
  for (let offset = 0; offset < bestLag; offset++) {
    let sum = 0;
    for (let i = offset; i < onset.length; i += bestLag) sum += onset[i];
    if (sum > phaseEnergy) { phaseEnergy = sum; phase = offset; }
  }
  const beats: number[] = [];
  for (let i = phase; i < onset.length; i += bestLag) beats.push(i * hopSeconds);
  return { bpm: Math.round(60 / (bestLag * hopSeconds) * 10) / 10, confidence, beats };
}

// Serialize decoder work even when the UI starts several analyses together.
let audioQueue: Promise<unknown> = Promise.resolve();
async function decodeEnvelope(file: File, duration: number, maxDuration: number, signal?: AbortSignal): Promise<Float32Array | null> {
  aborted(signal);
  if (file.size > MAX_FILE_BYTES || duration > maxDuration || duration <= 0 || !Number.isFinite(duration)) return null;
  const queuedAt = Date.now();
  const work = audioQueue.catch(() => undefined).then(async () => {
    aborted(signal);
    // A caller that already timed out must not start a delayed decode later.
    if (Date.now() - queuedAt >= DECODE_TIMEOUT * 3 || typeof AudioContext === 'undefined') return null;
    // Low-rate decode and duration/file caps bound memory. Do not retry at an unbounded native rate.
    const context = new AudioContext({ sampleRate: SAMPLE_RATE });
    try {
      const data = await bounded(file.arrayBuffer(), DECODE_TIMEOUT, signal);
      aborted(signal);
      const buffer = await bounded(context.decodeAudioData(data), DECODE_TIMEOUT, signal);
      aborted(signal);
      if (buffer.duration > maxDuration + 1 || !buffer.numberOfChannels) return null;
      const count = Math.ceil(buffer.length / Math.round(buffer.sampleRate * HOP));
      const envelope = new Float32Array(count);
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        aborted(signal);
        const channelEnvelope = energyEnvelope(buffer.getChannelData(channel), buffer.sampleRate);
        for (let i = 0; i < count; i++) envelope[i] += channelEnvelope[i] / buffer.numberOfChannels;
      }
      return envelope;
    } finally { await context.close().catch(() => undefined); }
  });
  audioQueue = work;
  return bounded(work, DECODE_TIMEOUT * 3, signal);
}

async function motionCandidates(source: VideoSource, options: AnalyzeOptions): Promise<Candidate[]> {
  const { signal, onProgress } = options;
  aborted(signal);
  const video = document.createElement('video');
  const url = URL.createObjectURL(source.file);
  const canvas = document.createElement('canvas');
  canvas.width = 80; canvas.height = 45;
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return [];
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    await waitMedia(video, 'loadedmetadata', METADATA_TIMEOUT, signal, () => { video.src = url; video.load(); });
    const duration = Math.min(source.duration, video.duration);
    if (!(duration > 0) || !Number.isFinite(duration)) return [];
    const count = Math.min(60, Math.max(3, Math.ceil(duration / 2)));
    let previous: Uint8Array | undefined;
    const measured: { time: number; motion: number }[] = [];
    const started = Date.now();
    for (let i = 0; i < count; i++) {
      aborted(signal);
      // Hard per-file deadline as well as per-seek timeout; never do 60 failed seeks.
      if (Date.now() - started > 45_000) break;
      const time = Math.min(duration - 0.02, (i + 0.5) * duration / count);
      if (time < 0) break;
      try { await waitMedia(video, 'seeked', SEEK_TIMEOUT, signal, () => { video.currentTime = time; }); }
      catch { aborted(signal); break; } // Preserve earlier usable samples if a later seek fails.
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const gray = new Uint8Array(canvas.width * canvas.height);
      let difference = 0;
      for (let p = 0; p < gray.length; p++) {
        gray[p] = Math.round(rgba[p * 4] * 0.299 + rgba[p * 4 + 1] * 0.587 + rgba[p * 4 + 2] * 0.114);
        if (previous) difference += Math.abs(gray[p] - previous[p]);
      }
      if (previous) measured.push({ time, motion: difference / (gray.length * 255) });
      previous = gray;
      onProgress?.({ progress: 0.35 + 0.6 * (i + 1) / count, message: 'Sampling low-resolution frame changes (not kill detection)' });
    }
    const peak = Math.max(0, ...measured.map(item => item.motion));
    return peak < 0.025 ? [] : diverseCandidates(measured.filter(item => item.motion >= Math.max(0.025, peak * 0.22)).map(item => ({ time: item.time, score: item.motion / peak, reason: 'motion' as const })), 40, 1.5);
  } finally { canvas.width = 0; canvas.height = 0; release(video, url); }
}

export async function analyzeVideo(source: VideoSource, options: AnalyzeOptions = {}): Promise<{ candidates: Candidate[]; audioAvailable: boolean | null }> {
  aborted(options.signal);
  if (!Number.isFinite(source.duration) || source.duration <= 0) throw new Error('Invalid video duration');
  let audioAvailable: boolean | null = null;
  let candidates: Candidate[] = [];
  options.onProgress?.({ progress: 0, message: 'Looking for local audio transients; these are not verified kills' });
  try {
    const envelope = await decodeEnvelope(source.file, source.duration, VIDEO_AUDIO_LIMIT, options.signal);
    if (envelope) {
      audioAvailable = true; // Successful decoded audio track; silence is still audio.
      candidates = findAudioCandidates(envelope, HOP, source.duration);
    }
  } catch { aborted(options.signal); /* Codec failure is unknown, not proof that audio is absent. */ }
  options.onProgress?.({ progress: 0.3, message: 'Checking sparse frame motion locally' });
  try { candidates.push(...await motionCandidates(source, options)); } catch { aborted(options.signal); }
  candidates = diverseCandidates(candidates, 100, 0.8);
  // Keep explicit, evenly spaced low-priority alternatives for quiet/long recordings and rerolls.
  const fallbackCount = Math.min(45, Math.max(6, Math.ceil(source.duration / 7)));
  for (let i = 0; i < fallbackCount; i++) {
    const time = (i + 0.5) * source.duration / fallbackCount;
    if (candidates.every(candidate => Math.abs(candidate.time - time) > 1.5)) candidates.push({ time, score: 0, reason: 'fallback' });
  }
  options.onProgress?.({ progress: 1, message: 'Local heuristic analysis complete; review action points manually' });
  return { candidates: candidates.sort((a, b) => a.time - b.time), audioAvailable };
}

export async function analyzeMusic(file: File, options: AnalyzeOptions = {}): Promise<MusicAnalysis> {
  aborted(options.signal);
  options.onProgress?.({ progress: 0, message: 'Reading music duration' });
  const { duration } = await metadata(file, 'audio', options.signal);
  let envelope: Float32Array | null = null;
  try { envelope = await decodeEnvelope(file, duration, MUSIC_AUDIO_LIMIT, options.signal); } catch { aborted(options.signal); }
  const analysis = envelope ? { ...estimateBpm(envelope), waveform: waveformFromEnvelope(envelope), duration } : { bpm: null, confidence: 0, beats: [], waveform: [], duration };
  options.onProgress?.({ progress: 1, message: envelope ? 'Estimated tempo locally; confirm or override BPM' : 'Audio exceeds local decode limits or is unsupported; enter BPM manually' });
  return analysis;
}
