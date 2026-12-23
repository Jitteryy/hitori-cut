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

type SourceInfo = Pick<VideoSource, 'id' | 'duration'>;
export const MAX_VIDEO_PIECES = 100;
const MIN_PIECE = 0.2;
// Only absorb double-precision roundoff, never a meaningful part of a frame.
const slack = (time: number) => 8 * Number.EPSILON * Math.max(1, Math.abs(time));

function validateSources(sources: readonly SourceInfo[], maxSeconds: number): string | null {
  if (!Number.isFinite(maxSeconds) || maxSeconds < MIN_PIECE || maxSeconds > 3010) return 'Некорректный предел общей длительности.';
  if (sources.length < 1 || sources.length > 10) return 'Выберите от 1 до 10 исходных видео.';
  const sourceIds = new Set<string>();
  for (const source of sources) {
    if (typeof source.id !== 'string' || !source.id.trim() || sourceIds.has(source.id)) {
      return 'Идентификаторы исходных видео должны быть непустыми и уникальными.';
    }
    sourceIds.add(source.id);
    if (!Number.isFinite(source.duration) || source.duration < 0.2 || source.duration > 301) {
      return 'Длительность каждого видео должна быть от 0,2 до 301 секунды.';
    }
  }
  return null;
}

/** Validate full-video structure exactly; generic rendering validates clip metadata. */
export function validateFullVideo(sources: readonly SourceInfo[], segments: readonly Segment[], maxSeconds = 301): string | null {
  const issue = validateSources(sources, maxSeconds);
  if (issue) return issue;
  const total = sources.reduce((sum, source) => sum + source.duration, 0);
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

/** Validate retained footage, not removed duration, against the export budget. */
export function validateEditedVideo(sources: readonly SourceInfo[], segments: readonly Segment[], maxSeconds = 301): string | null {
  const issue = validateSources(sources, maxSeconds);
  if (issue) return issue;
  if (!segments.length || segments.length > MAX_VIDEO_PIECES) return `Оставьте от 1 до ${MAX_VIDEO_PIECES} фрагментов.`;
  const ids = new Set<string>();
  let total = 0;
  for (const segment of segments) {
    const index = sources.findIndex(source => source.id === segment.sourceId);
    if (index < 0) return 'Фрагмент ссылается на запись, которой нет в проекте.';
    if (typeof segment.id !== 'string' || !segment.id.trim() || ids.has(segment.id)) return 'Идентификаторы фрагментов должны быть непустыми и уникальными.';
    ids.add(segment.id);
    const end = segment.start + segment.duration;
    if (!Number.isFinite(segment.start) || segment.start < 0 || !Number.isFinite(segment.duration) || segment.duration < MIN_PIECE - slack(end) || end > sources[index].duration + slack(end)) {
      return 'Фрагмент должен находиться в пределах исходника и длиться не менее 0,2 секунды.';
    }
    total += segment.duration;
  }
  // Any order is fine, but the same footage must not be shown twice.
  const order = [...segments].sort((a, b) => a.sourceId === b.sourceId ? a.start - b.start : a.sourceId < b.sourceId ? -1 : 1);
  for (let i = 1; i < order.length; i++) {
    const before = order[i - 1], end = before.start + before.duration;
    if (before.sourceId === order[i].sourceId && order[i].start < end - slack(end)) return 'Фрагменты одной записи не должны пересекаться.';
  }
  return total > maxSeconds + slack(total) ? `Длительность монтажа превышает ${maxSeconds} секунд.` : null;
}

/** Delete [start,end) in cumulative output time. Keep source-relative offsets. */
export function cutVideoRange(segments: readonly Segment[], start: number, end: number): Segment[] {
  if (!segments.length || segments.length > MAX_VIDEO_PIECES) throw new Error('Некорректное количество фрагментов.');
  // Only segment metadata is available here. Reconstruct the tightest possible source bounds.
  const bounds = new Map<string, number>();
  for (const s of segments) bounds.set(s.sourceId, Math.max(bounds.get(s.sourceId) ?? 0, s.start + s.duration));
  const sources = Array.from(bounds, ([id, duration]) => ({id, duration: duration <= 301 + slack(301) ? Math.min(301,Math.max(MIN_PIECE,duration)) : duration}));
  const issue = validateEditedVideo(sources, segments, 3010);
  if (issue) throw new Error(issue);
  const total = segments.reduce((sum, s) => sum + s.duration, 0);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end || end > total) throw new Error('Выберите интервал внутри монтажа.');
  if (start === 0 && end === total) throw new Error('Нельзя вырезать всё видео.');
  const ids = new Set(segments.map(s => s.id));
  let splitIndex = 1;
  function nextId() {
    let id: string;
    do { id = `cut-${splitIndex++}`; } while (ids.has(id));
    return id;
  }
  const result: Segment[] = [];
  let cursor = 0;
  for (const s of segments) {
    const stop = cursor + s.duration;
    if (end <= cursor + slack(cursor) || start >= stop - slack(stop)) result.push({...s});
    else {
      const left = start > cursor + slack(cursor), right = end < stop - slack(stop);
      const sourceEnd = s.start + s.duration;
      // Map inner boundaries to source time, and reject cuts lost to floating-point rounding.
      const leftEnd = left ? s.start + (start - cursor) : s.start;
      const rightStart = right ? s.start + (end - cursor) : sourceEnd;
      if (rightStart <= leftEnd) throw new Error('Выбранный интервал слишком мал.');
      if (left) result.push({...s, duration: pieceDuration(s.start, leftEnd)});
      if (right) result.push({...s, id: left ? nextId() : s.id, start: rightStart, duration: pieceDuration(rightStart, sourceEnd)});
    }
    cursor = stop;
  }
  const resultIssue = validateEditedVideo(sources, result, 3010);
  if (resultIssue) throw new Error(resultIssue);
  return result;
}

function pieceDuration(start: number, end: number): number {
  // Decimal boundaries such as .8..1 can subtract to just under .2.
  const duration = Math.max(MIN_PIECE, end - start);
  if (Math.abs(start + duration - end) > slack(end)) throw new Error('После вырезки оставьте фрагменты не короче 0,2 секунды с допустимыми границами.');
  return duration;
}
