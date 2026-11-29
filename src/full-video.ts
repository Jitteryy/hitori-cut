import type { Segment, VideoSource } from './contracts';

/** Keep every source, in input order, without trimming or repeating footage. */
export function fullVideoSegments(sources: readonly Pick<VideoSource, 'id' | 'duration'>[]): Segment[] {
  if (!sources.length) return [];
  const segments: Segment[] = sources.map(source => ({
    id: `full-${source.id}`,
    sourceId: source.id,
    start: 0,
    duration: source.duration,
    score: 0,
    reason: 'fallback',
  }));
  const error = validateFullVideo(sources, segments, 3010);
  if (error) throw new Error(error);
  return segments;
}

/** Validate full-video structure exactly; generic rendering validates clip metadata. */
export function validateFullVideo(sources: readonly Pick<VideoSource, 'id' | 'duration'>[], segments: readonly Segment[], maxSeconds = 301): string | null {
  if (!Number.isFinite(maxSeconds) || maxSeconds < 0.2 || maxSeconds > 3010) return 'Некорректный предел общей длительности.';
  if (sources.length < 1 || sources.length > 10) return 'Выберите от 1 до 10 исходных видео.';
  const sourceIds = new Set<string>();
  let total = 0;
  for (const source of sources) {
    if (typeof source.id !== 'string' || !source.id.trim() || sourceIds.has(source.id)) {
      return 'Идентификаторы исходных видео должны быть непустыми и уникальными.';
    }
    sourceIds.add(source.id);
    if (!Number.isFinite(source.duration) || source.duration < 0.2 || source.duration > 301) {
      return 'Длительность каждого видео должна быть от 0,2 до 301 секунды.';
    }
    total += source.duration;
  }
  if (total > maxSeconds) return `Общая длительность видео превышает ${maxSeconds} секунду. Удалите лишние видео — обрезка не выполняется.`;
  if (segments.length !== sources.length) return 'Полное видео требует ровно один фрагмент на каждый исходник.';
  const segmentIds = new Set<string>();
  for (let index = 0; index < sources.length; index++) {
    const source = sources[index];
    const segment = segments[index];
    if (typeof segment.id !== 'string' || !segment.id.trim() || segmentIds.has(segment.id)) {
      return 'Идентификаторы фрагментов должны быть непустыми и уникальными.';
    }
    segmentIds.add(segment.id);
    if (segment.sourceId !== source.id) return 'Полные видео должны идти в исходном порядке, без пропусков и повторов.';
    if (segment.start !== 0 || segment.duration !== source.duration) {
      return 'Полное видео должно начинаться с нуля и точно сохранять длительность исходника.';
    }
  }
  return null;
}
