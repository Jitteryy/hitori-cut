import {median} from './shots';

/** Loudness of the recording's own sound, a hundred readings a second, in decibels. */
export type Loudness = { rate: number; all: Float32Array; sharp: Float32Array };
export const LOUDNESS_RATE = 100;

/** Feed interleaved or planar mono samples in order. `sharp` follows only quick changes: shots, not music or wind. */
export function createLoudness(sampleRate: number) {
  const all: number[] = [], sharp: number[] = [], size = sampleRate / LOUDNESS_RATE;
  // Windows end on whole samples; the position decides, so nothing drifts at 44.1 kHz.
  let sum = 0, edge = 0, count = 0, position = 0, before = 0, previous = 0;
  const level = (energy: number) => energy > 1e-10 ? 10 * Math.log10(energy) : -100;
  return {
    add(samples: Float32Array): void {
      for (let i = 0; i < samples.length; i++) {
        const v = samples[i], change = v - 2 * before + previous;
        previous = before; before = v;
        sum += v * v; edge += change * change; count++; position++;
        if (position >= size * (all.length + 1)) { all.push(level(sum / count)); sharp.push(level(edge / count)); sum = edge = count = 0; }
      }
    },
    /** Silence for a gap in the sound track. */
    skip(until: number): void {
      while (all.length < Math.floor(until * LOUDNESS_RATE)) { all.push(-100); sharp.push(-100); position = Math.ceil(size * all.length); sum = edge = count = 0; }
    },
    finish: (): Loudness => ({ rate: LOUDNESS_RATE, all: Float32Array.from(all), sharp: Float32Array.from(sharp) }),
  };
}

/** Times of short, hard sounds that stand out from what surrounds them. They support a notice; alone they prove nothing. */
export function gunshots(sound: Loudness | null): number[] {
  if (!sound || sound.sharp.length < 50) return [];
  const { sharp, rate } = sound, found: number[] = [], heard = Array.from(sharp).filter(v => v > -90);
  if (heard.length < 50) return [];
  const usual = median(heard);
  let last = -9;
  for (let i = 4; i < sharp.length - 3; i++) {
    const v = sharp[i], rise = v - Math.min(sharp[i - 2], sharp[i - 3], sharp[i - 4]);
    if (v < usual + 7 || rise < 9 || v < sharp[i - 1] || v < sharp[i + 1]) continue;
    // A click or a scream does not fall away like a shot.
    if (Math.min(sharp[i + 2], sharp[i + 3]) > v - 1.5) continue;
    if (i / rate - last < .055) continue;
    last = i / rate; found.push(last);
  }
  return found;
}

export function loudnessBetween(sound: Loudness | null, start: number, end: number): number {
  if (!sound) return -100;
  let energy = 0, count = 0;
  for (let i = Math.max(0, Math.floor(start * sound.rate)); i < Math.min(sound.all.length, Math.ceil(end * sound.rate)); i++) { energy += 10 ** (sound.all[i] / 10); count++; }
  return count && energy > 1e-10 * count ? 10 * Math.log10(energy / count) : -100;
}
