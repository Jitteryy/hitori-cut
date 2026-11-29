// @ts-expect-error fourier-transform ships JavaScript without TypeScript declarations.
import { fft as transform, ifft as inverse } from 'fourier-transform';
import { MAX_AUDIO_SECONDS, MAX_PCM_BYTES } from './audio-clean-dsp';

export interface GameAudioMixSettings {
  music: number;
  voice: number;
  naturalness: number;
}

export const DEFAULT_GAME_AUDIO_MIX: Readonly<GameAudioMixSettings> = Object.freeze({
  music: 0.12, voice: 0.03, naturalness: 0.08,
});

/** Missing values use the defaults; finite slider values are clamped, not boosted. */
export function normalizeGameAudioMix(settings: Partial<GameAudioMixSettings> = {}): GameAudioMixSettings {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Invalid game audio settings.');
  const result = { ...DEFAULT_GAME_AUDIO_MIX };
  for (const key of ['music', 'voice', 'naturalness'] as const) {
    const value = settings[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Invalid game audio ${key} gain.`);
    result[key] = Math.max(0, Math.min(1, value));
  }
  return result;
}

type Stems = { dialogue: Float32Array[]; music: Float32Array[]; effects: Float32Array[] };
type Spectrum = [Float64Array, Float64Array];
const FFT_SIZE = 2048;
const HOP = 512;
const BINS = FFT_SIZE / 2 + 1;
const fft: (input: Float64Array, output: Spectrum) => Spectrum = transform;
const ifft: (re: Float64Array, im: Float64Array, output: Float64Array) => Float64Array = inverse;
const spectrum = (): Spectrum => [new Float64Array(BINS), new Float64Array(BINS)];

function validate(original: Float32Array[], stems: Stems, sampleRate: number): { length: number; peak: number } {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000) throw new Error('Unsupported audio sample rate.');
  if (!Array.isArray(original) || original.length < 1 || original.length > 2) throw new Error('Game audio supports mono or stereo only.');
  const length = original[0]?.length;
  if (!Number.isSafeInteger(length) || length <= 0) throw new Error('Audio must be nonempty.');
  // Reject shapes before any sample iteration, output allocation, or FFT work.
  if (length * original.length * 4 > MAX_PCM_BYTES) throw new Error('Game audio exceeds the 128 MiB PCM limit.');
  if (length / sampleRate > MAX_AUDIO_SECONDS) throw new Error('Game audio is limited to five minutes.');
  const groups = [original, stems?.dialogue, stems?.music, stems?.effects];
  for (const group of groups) {
    if (!Array.isArray(group) || group.length !== original.length || group.some(c => !(c instanceof Float32Array) || c.length !== length)) {
      throw new Error('Original and stem channels must be aligned, equally sized Float32Array mono/stereo PCM.');
    }
  }
  let peak = 0;
  for (const group of groups) for (const channel of group) for (const value of channel) {
    if (!Number.isFinite(value)) throw new Error('Cannot mix nonfinite audio samples.');
    if (group === original) peak = Math.max(peak, Math.abs(value));
  }
  return { length, peak };
}

/** A small frequency neighbourhood avoids isolated, watery mask holes. */
function neighbourhood(power: Float64Array, bin: number): number {
  return Math.sqrt((power[Math.max(0, bin - 1)] + 2 * power[bin] + power[Math.min(BINS - 1, bin + 1)]) / 4);
}

/**
 * Estimated stems are evidence, NEVER the output waveform. A shared, real,
 * nonnegative spectral mask scales the original complex bins (including their
 * phase and stereo relationship). Unclassified complex residual is retained.
 * This is deliberately imperfect: coincident commentary/music can leak through
 * protected game sounds. It neither reconstructs nor invents missing gunshots.
 *
 * Frame-by-frame overlap-add uses only fixed 2048-sample scratch/ring buffers,
 * besides the required output PCM; no recording-sized spectra are retained.
 * `gain` is the shared peak-safety attenuation, not a loudness/compression gain.
 */
export function mixGameAudio(
  original: Float32Array[], stems: Stems, sampleRate: number,
  settings: Partial<GameAudioMixSettings> = {},
): { channels: Float32Array[]; gain: number } {
  const mix = normalizeGameAudioMix(settings);
  const { length, peak } = validate(original, stems, sampleRate);
  const inputGain = peak > 0.98 ? 0.98 / peak : 1;
  // Also avoids needless FFT roundoff for the full-original setting.
  if ((mix.music === 1 && mix.voice === 1) || mix.naturalness === 1) {
    return { channels: original.map(c => Float32Array.from(c, v => v * inputGain)), gain: inputGain };
  }

  const channels = original.map(() => new Float32Array(length));
  const window = Float64Array.from({ length: FFT_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT_SIZE));
  const spectra = original.map(() => spectrum());
  const frame = new Float64Array(FFT_SIZE);
  const recovered = new Float64Array(FFT_SIZE);
  const temporary = spectrum();
  const residual = spectrum();
  const powers = Array.from({ length: 4 }, () => new Float64Array(BINS));
  const mask = new Float64Array(BINS).fill(1);
  const previousEffects = new Float64Array(BINS);
  const sums = original.map(() => new Float64Array(FFT_SIZE));
  const normalizer = new Float64Array(FFT_SIZE);
  const groups = [stems.dialogue, stems.music, stems.effects];
  const openRate = 1 - Math.exp(-HOP / (sampleRate * 0.012));
  const closeRate = 1 - Math.exp(-HOP / (sampleRate * 0.12));
  const effectRate = 1 - Math.exp(-HOP / (sampleRate * 0.08));
  let outputPeak = 0;

  function analyze(channel: Float32Array, start: number, output: Spectrum): void {
    for (let i = 0; i < FFT_SIZE; i++) {
      const at = start + i;
      frame[i] = at >= 0 && at < length ? channel[at] * inputGain * window[i] : 0;
    }
    fft(frame, output); // Explicit buffers: the library's default results alias.
  }

  // Negative starts fully cover the first sample; the last hop covers the tail.
  for (let start = HOP - FFT_SIZE; start < length; start += HOP) {
    for (const power of powers) power.fill(0);
    for (let c = 0; c < original.length; c++) {
      analyze(original[c], start, spectra[c]);
      residual[0].set(spectra[c][0]); residual[1].set(spectra[c][1]);
      for (let source = 0; source < groups.length; source++) {
        analyze(groups[source][c], start, temporary);
        for (let k = 0; k < BINS; k++) {
          const re = temporary[0][k], im = temporary[1][k];
          powers[source][k] += re * re + im * im;
          residual[0][k] -= re; residual[1][k] -= im;
        }
      }
      for (let k = 0; k < BINS; k++) powers[3][k] += residual[0][k] ** 2 + residual[1][k] ** 2;
    }

    for (let k = 0; k < BINS; k++) {
      const voice = neighbourhood(powers[0], k);
      const music = neighbourhood(powers[1], k);
      const effects = neighbourhood(powers[2], k);
      const unknown = neighbourhood(powers[3], k);
      const onset = effects > 0 ? Math.max(0, effects - previousEffects[k]) / effects : 0;
      previousEffects[k] += effectRate * (effects - previousEffects[k]);
      // A fast-rising FX bin gets priority even where music/voice overlap it.
      // This changes only the mask's evidence weights, never boosts a bin.
      const protectedEffects = effects * (1 + 3 * onset);
      const total = protectedEffects + unknown + music + voice;
      // No absolute noise gate: the same content at a lower level gets the
      // same mask, including the history of bins excited by a later transient.
      const target = Math.max(mix.naturalness, total > 0
        ? (protectedEffects + unknown + mix.music * music + mix.voice * voice) / total : 1);
      const rate = target > mask[k] ? (onset > 0.35 ? 1 : openRate) : closeRate;
      mask[k] = Math.max(mix.naturalness, Math.min(1, mask[k] + rate * (target - mask[k])));
    }

    for (let c = 0; c < original.length; c++) {
      const [re, im] = spectra[c];
      for (let k = 0; k < BINS; k++) { re[k] *= mask[k]; im[k] *= mask[k]; }
      ifft(re, im, recovered);
      for (let i = Math.max(0, -start); i < FFT_SIZE && start + i < length; i++) {
        const slot = (start + i) & (FFT_SIZE - 1);
        sums[c][slot] += recovered[i] * window[i];
        if (c === 0) normalizer[slot] += window[i] ** 2;
      }
    }
    // No subsequent frame can affect this hop. Recycle its ring-buffer slots.
    for (let at = Math.max(0, start); at < Math.min(length, start + HOP); at++) {
      const slot = at & (FFT_SIZE - 1);
      for (let c = 0; c < original.length; c++) {
        const value = sums[c][slot] / normalizer[slot];
        if (!Number.isFinite(value)) throw new Error('Nonfinite game audio mix.');
        channels[c][at] = value;
        outputPeak = Math.max(outputPeak, Math.abs(channels[c][at]));
        sums[c][slot] = 0;
      }
      normalizer[slot] = 0;
    }
  }
  const outputGain = outputPeak > 0.98 ? 0.98 / outputPeak : 1;
  if (outputGain < 1) for (const channel of channels) for (let i = 0; i < length; i++) channel[i] *= outputGain;
  return { channels, gain: inputGain * outputGain };
}
