import type { AudioRange } from './contracts';
export type { AudioRange } from './contracts';

export const MAX_AUDIO_RANGES = 100;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
/** Nobody hears a millionth of a second, but every cut leaves a rounding error behind. */
const SLACK = 1e-6;

/** Validate decisions even when the original media isn't linked (project and undo). */
export function cloneAudioRanges(value: unknown, sourceDuration = Number.MAX_SAFE_INTEGER): AudioRange[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_AUDIO_RANGES) {
    throw new Error(`Оставьте от 1 до ${MAX_AUDIO_RANGES} фрагментов звука.`);
  }
  const result: AudioRange[] = [];
  let previousEnd = 0;
  for (const range of value) {
    if (!range || !finite(range.start) || range.start < 0 || !finite(range.duration) || range.duration <= 0) {
      throw new Error('Недопустимый звуковой фрагмент.');
    }
    const end = range.start + range.duration;
    if (!finite(end) || end <= range.start || end > sourceDuration + SLACK || range.start < previousEnd - SLACK) {
      throw new Error('Звуковые фрагменты должны идти по порядку без пересечений и не выходить за пределы дорожки.');
    }
    result.push({start: range.start, duration: range.duration});
    previousEnd = end;
  }
  return result;
}

/** Explicit ranges are absolute: musicStart only sets the default uncut span. */
export function audioRanges(duration: number, musicStart: number, ranges?: readonly AudioRange[]): AudioRange[] {
  if (!finite(duration) || duration <= 0 || !finite(musicStart) || musicStart < 0) throw new Error('Недопустимая длительность или начало звука.');
  if (ranges !== undefined) return cloneAudioRanges(ranges, duration);
  if (musicStart >= duration) throw new Error('Начало звука должно быть раньше конца дорожки.');
  return [{start: musicStart, duration: duration - musicStart}];
}

export function audioLength(ranges: readonly AudioRange[]): number {
  return ranges.reduce((total, range) => total + range.duration, 0);
}

/** Half-open output intervals. offset is the output start of the containing range. */
export function audioPoint(ranges: readonly AudioRange[], outputTime: number): {index: number; sourceTime: number; offset: number} | null {
  if (!finite(outputTime) || outputTime < 0) return null;
  let offset = 0;
  for (let index = 0; index < ranges.length; index++) {
    const range = ranges[index], stop = offset + range.duration;
    if (outputTime < stop) return {index, sourceTime: range.start + (outputTime - offset), offset};
    offset = stop;
  }
  return null;
}

/** Remove [start,end) in output time, preserving all other source coordinates. */
export function cutAudioRange(ranges: readonly AudioRange[], start: number, end: number): AudioRange[] {
  const pieces = cloneAudioRanges(ranges), length = audioLength(pieces);
  if (!finite(start) || !finite(end) || start < 0 || end > length || start >= end) throw new Error('Выберите интервал внутри звуковой дорожки.');
  if (start === 0 && end === length) throw new Error('Нельзя вырезать всю звуковую дорожку.');
  const result: AudioRange[] = [];
  let offset = 0;
  for (const piece of pieces) {
    const stop = offset + piece.duration;
    if (end <= offset + SLACK || start >= stop - SLACK) result.push(piece);
    else {
      if (start > offset + SLACK) result.push({start: piece.start, duration: start - offset});
      if (end < stop - SLACK) result.push({start: piece.start + (end - offset), duration: stop - end});
    }
    offset = stop;
  }
  return cloneAudioRanges(result);
}
