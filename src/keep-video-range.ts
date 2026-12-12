import type {Segment} from './contracts';
import {validateEditedVideo} from './full-video';
import {visiblePieces} from './timeline-window';

const minimum = 0.2;
const slack = (time:number) => 8 * Number.EPSILON * Math.max(1, time);

/** Retain [start, end) in output time. Publish only the final edit to history. */
export function keepVideoRange(segments: Segment[], start: number, end: number): Segment[] {
  // As for cutVideoRange, infer tight source bounds from the original edit.
  const bounds = new Map<string,number>();
  for (const s of segments) bounds.set(s.sourceId, Math.max(bounds.get(s.sourceId) ?? 0, s.start + s.duration));
  const sources = Array.from(bounds, ([id, duration]) => ({id,
    duration:duration <= 301 + slack(301) ? Math.min(301, Math.max(minimum, duration)) : duration,
  }));
  const issue = validateEditedVideo(sources, segments, 3010);
  if (issue) throw new Error(issue);
  const total = segments.reduce((sum, s) => sum + s.duration, 0);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end || end > total) {
    throw new Error('Выберите интервал внутри монтажа.');
  }
  const epsilon = slack(total);
  if (start <= epsilon && end >= total - epsilon) throw new Error('Всё видео уже выделено.');
  // Snap decimal seams before mapping back to source time. On a long timeline
  // even 300.2 - 300 can otherwise fail the minimum length check for source 2.
  let cursor = 0;
  for (const s of segments) {
    cursor += s.duration;
    if (Math.abs(start - cursor) <= slack(cursor)) start = cursor;
    if (Math.abs(end - cursor) <= slack(cursor)) end = cursor;
  }
  const retained = visiblePieces(segments, start, end).map(s => {
    if (s.duration >= minimum || s.duration < minimum - epsilon) return {...s};
    return {...s, start:Math.max(0, Math.min(s.start, bounds.get(s.sourceId)! - minimum)), duration:minimum};
  });
  const resultIssue = validateEditedVideo(sources, retained, 3010);
  if (resultIssue) throw new Error(resultIssue);
  return retained;
}
