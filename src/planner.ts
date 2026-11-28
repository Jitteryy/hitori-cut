import type { Candidate, EditSettings, Segment, VideoSource } from './contracts';

const EPSILON = 0.00001;
type Range = { source: VideoSource; start: number; end: number };
type Choice = { range: Range; start: number; duration: number; candidate: Candidate; key: string; rank: number };
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

function randomGenerator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let result = state;
    result = Math.imul(result ^ result >>> 15, result | 1);
    result ^= result + Math.imul(result ^ result >>> 7, result | 61);
    return ((result ^ result >>> 14) >>> 0) / 4294967296;
  };
}

/** Local scores rank editing opportunities, never the probability of a kill. */
export function planMontage(sources: VideoSource[], settings: EditSettings, options: { variant?: number } = {}): Segment[] {
  const target = settings.duration;
  if (!Number.isFinite(target) || target <= 0) throw new Error('Choose a positive montage duration');
  if (!sources.length) throw new Error('Add at least one video');
  if (new Set(sources.map(source => source.id)).size !== sources.length) throw new Error('Video source IDs must be unique');
  if (sources.some(source => !Number.isFinite(source.duration) || source.duration <= 0)) throw new Error('All source videos need a valid duration');
  const available = sources.reduce((sum, source) => sum + source.duration, 0);
  if (available + EPSILON < target) throw new Error(`Not enough unique footage: ${available.toFixed(1)}s available for a ${target.toFixed(1)}s montage`);
  const variant = Number.isFinite(options.variant) ? Math.trunc(options.variant!) : 0;
  const random = randomGenerator(0x1234abcd + variant * 2654435761);
  const beat = settings.bpm && Number.isFinite(settings.bpm) && settings.bpm >= 30 && settings.bpm <= 300 ? 60 / settings.bpm : null;
  const idealCount = clamp(Math.round(target / 4), 4, 8);
  const ranges: Range[] = sources.map(source => ({ source, start: 0, end: source.duration }));
  const usedCandidates = new Set<string>();
  const counts = new Map<string, number>();
  const segments: Segment[] = [];
  let remaining = target;

  while (remaining > EPSILON) {
    const slots = Math.max(1, idealCount - segments.length);
    let desired = remaining / slots;
    if (beat && slots > 1) desired = Math.max(beat, Math.round(desired / beat) * beat);
    desired = Math.min(remaining, desired);
    const largest = Math.max(...ranges.map(range => range.end - range.start));
    if (!(largest > EPSILON)) throw new Error('Not enough non-overlapping footage remains');
    // Fragmented/short sources can require more than eight clips; do not repeat footage to hide that.
    const length = Math.min(desired, largest);
    let best: Choice | undefined;
    for (const range of ranges) {
      if (range.end - range.start + EPSILON < length) continue;
      const source = range.source;
      const candidates: { candidate: Candidate; key: string }[] = [];
      source.candidates.forEach((candidate, index) => {
        const key = `${source.id}:${index}`;
        if (!usedCandidates.has(key) && Number.isFinite(candidate.time) && Number.isFinite(candidate.score) && candidate.time >= range.start && candidate.time <= range.end) candidates.push({ candidate, key });
      });
      // A valid plan is still possible when the analyzer found nothing or all peaks were consumed.
      for (let index = 0; index < 3; index++) {
        const time = index === 0 ? range.start + length * 0.6 : index === 1 ? range.end - length * 0.4 : range.start + (range.end - range.start) * random();
        candidates.push({ candidate: { time, score: 0, reason: 'fallback' }, key: '' });
      }
      for (const { candidate, key } of candidates) {
        const before = candidate.reason === 'manual' ? Math.min(2, Math.max(0, length - 1)) : length * (0.5 + random() * 0.2);
        let start = clamp(candidate.time - before, range.start, range.end - length);
        const packEdges = available - target < Math.max(2, length * 1.5);
        if (candidate.reason !== 'manual') {
          // When nearly all footage is needed, consume edges instead of creating tiny orphan clips.
          // Otherwise, only move an edge when it removes an unusably short gap.
          const edgeStarts = [range.start, range.end - length].filter(edge => candidate.time >= edge && candidate.time <= edge + length);
          const orphan = (start - range.start > EPSILON && start - range.start < Math.min(2, length / 2)) || (range.end - start - length > EPSILON && range.end - start - length < Math.min(2, length / 2));
          if ((packEdges || orphan) && edgeStarts.length) start = edgeStarts.sort((a, b) => Math.abs(a - start) - Math.abs(b - start))[0];
        }
        // Avoid reusing a peak just outside a newly allocated chunk.
        if (candidate.time < start - EPSILON || candidate.time > start + length + EPSILON) continue;
        if (candidate.reason === 'manual') {
          const contextStart = Math.max(0, candidate.time - 2);
          const contextEnd = Math.min(source.duration, candidate.time + 1);
          if (length + EPSILON >= contextEnd - contextStart && (start > contextStart + EPSILON || start + length < contextEnd - EPSILON)) continue;
        }
        const priority = candidate.reason === 'manual' ? 5 : candidate.reason === 'audio' ? 2.4 : candidate.reason === 'motion' ? 2 : 0;
        const splitPenalty = packEdges && candidate.reason !== 'manual' && start > range.start + EPSILON && start + length < range.end - EPSILON ? 4 : 0;
        const rank = priority + clamp(candidate.score, 0, 1) * 0.8 - (counts.get(source.id) ?? 0) * 1.25 - (segments.at(-1)?.sourceId === source.id ? 0.85 : 0) - splitPenalty + random() * 1.2;
        if (!best || rank > best.rank) best = { range, start, duration: length, candidate, key, rank };
      }
    }
    if (!best) throw new Error('Cannot place the remaining clips without overlapping footage');
    const { range, start, duration, candidate, key } = best;
    segments.push({ id: `segment-${variant}-${segments.length + 1}`, sourceId: range.source.id, start, duration, score: clamp(candidate.score, 0, 1), reason: candidate.reason });
    if (key) usedCandidates.add(key);
    counts.set(range.source.id, (counts.get(range.source.id) ?? 0) + 1);
    ranges.splice(ranges.indexOf(range), 1);
    if (start - range.start > EPSILON) ranges.push({ ...range, end: start });
    if (range.end - start - duration > EPSILON) ranges.push({ ...range, start: start + duration });
    remaining = target - segments.reduce((sum, segment) => sum + segment.duration, 0);
  }
  // A fragmented source can leave a sub-frame sliver (e.g. a manual point at
  // 6.001s). Fold contiguous slivers into a neighbour before asking the encoder
  // to render; a standalone fragment shorter than one frame cannot be exported.
  const minimumFrame = 1 / settings.fps;
  for (let index = segments.length - 1; index >= 0; index--) {
    const tiny = segments[index];
    if (tiny.duration + EPSILON >= minimumFrame) continue;
    const neighbour = segments.find(other => other !== tiny && other.sourceId === tiny.sourceId &&
      (Math.abs(other.start + other.duration - tiny.start) < EPSILON || Math.abs(tiny.start + tiny.duration - other.start) < EPSILON));
    if (neighbour) {
      neighbour.start = Math.min(neighbour.start, tiny.start);
      neighbour.duration += tiny.duration;
    } else {
      // There may be unused room around another, full-size cut. Spend the
      // millisecond there rather than exporting a standalone zero-frame cut.
      const extension = segments.find(other => {
        if (other === tiny || other.duration < minimumFrame) return false;
        const source = sources.find(source => source.id === other.sourceId)!;
        return other.start + other.duration + tiny.duration <= source.duration + EPSILON &&
          !segments.some(next => next !== other && next !== tiny && next.sourceId === other.sourceId &&
            other.start < next.start + next.duration - EPSILON && other.start + other.duration + tiny.duration > next.start + EPSILON);
      });
      if (!extension) throw new Error('Not enough full-frame footage remains. Add another recording or move a manual mark.');
      extension.duration += tiny.duration;
    }
    segments.splice(index, 1);
  }
  // Sub-epsilon arithmetic residue belongs to the tail, provided it fits the source.
  const tail = segments.at(-1)!;
  const delta = target - segments.reduce((sum, segment) => sum + segment.duration, 0);
  if (Math.abs(delta) > 0) {
    const proposed = segments.map((segment, index) => index === segments.length - 1 ? { ...segment, duration: segment.duration + delta } : segment);
    if (!validateSegments(sources, proposed, target)) tail.duration += delta;
  }
  const error = validateSegments(sources, segments, target);
  if (error) throw new Error(error);
  return segments;
}

/** Return a displayable error, or null. maxDuration is an upper bound, not an equality requirement. */
export function validateSegments(sources: VideoSource[], segments: Segment[], maxDuration?: number): string | null {
  const byId = new Map(sources.map(source => [source.id, source]));
  if (byId.size !== sources.length) return 'Video source IDs must be unique';
  if (!segments.length) return 'The montage has no clips';
  if (maxDuration !== undefined && (!Number.isFinite(maxDuration) || maxDuration <= 0)) return 'Invalid maximum montage duration';
  const ids = new Set<string>();
  const grouped = new Map<string, Segment[]>();
  let total = 0;
  for (const segment of segments) {
    const source = byId.get(segment.sourceId);
    if (!source) return 'A clip refers to a missing source video';
    if (!Number.isFinite(source.duration) || source.duration <= 0) return 'A source video has an invalid duration';
    if (!segment.id || ids.has(segment.id)) return 'Clip IDs must be unique';
    ids.add(segment.id);
    if (!Number.isFinite(segment.start) || !Number.isFinite(segment.duration) || segment.start < 0 || segment.duration <= 0) return 'Clip times must be finite and positive';
    if (segment.start + segment.duration > source.duration + EPSILON) return 'A clip extends past the end of its source';
    if (!Number.isFinite(segment.score) || !['manual', 'audio', 'motion', 'fallback'].includes(segment.reason)) return 'A clip has invalid analysis data';
    total += segment.duration;
    const list = grouped.get(source.id) ?? [];
    list.push(segment);
    grouped.set(source.id, list);
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].start + list[i - 1].duration - EPSILON) return 'Clips reuse overlapping footage from the same source';
  }
  if (maxDuration !== undefined && total > maxDuration + EPSILON) return 'The montage exceeds the requested duration';
  return null;
}
