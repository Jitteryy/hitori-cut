import type { Scan } from '../auto/scan';
import type { Range } from '../auto/shots';
import type { Area } from './effects';

/** A place of a recording that nobody should read. `during`: only then, by the clock of the recording. */
export type Veil = Area & { during?: readonly Range[] };

/** The game writes about a result in the same place for a few seconds: these are not somebody's words. */
const NOTICE = 3.3;
/** Fewer lines, or lines for a smaller share of a recording, are notices of the game. In the feed there is nothing between six lines and fourteen. A short recording has few lines, but they hardly ever go away. */
const LINES = 10, SHARE = .1, ALWAYS = .3;
/** Among somebody's subtitles only a line that comes with the result itself and is gone soon is a notice. All others are covered, also right after a kill: there the opening of a video ends. */
const WITH = .4, SOON = 2.5;
/** Somebody's subtitles at the bottom of a recording: where a line stands, and when. Null when it has none. */
export function burned({ words, events, duration, width, height }: Pick<Scan, 'words' | 'events' | 'duration' | 'width' | 'height'>): Veil | null {
  const after = (seconds: number) => (w: Range) => events.some(e => e.own && e.kind !== 'action' && w.start > e.result - .3 && w.start < e.result + seconds), sure = words.times.filter(w => !after(NOTICE)(w)), share = sure.reduce((sum, l) => sum + l.end - l.start, 0) / duration;
  if (!(sure.length >= LINES && share >= SHARE || share >= ALWAYS) || words.bottom <= words.top) return null;
  const lines = words.times.filter(w => w.end - w.start > SOON || !after(WITH)(w));
  // A line is there a moment before it is noticed, and between two of them there is hardly a gap.
  const during: Range[] = [];
  for (const { start, end } of lines) { const last = during[during.length - 1]; if (last && start - .3 - last.end < 1) last.end = end + .4; else during.push({ start: Math.max(0, start - .3), end: end + .4 }); }
  // Twenty letters stand in the middle, about as wide as the picture is high.
  const half = Math.min(.46, .55 * height / width);
  return { left: .5 - half, right: .5 + half, top: Math.max(0, words.top - .015), bottom: Math.min(1, words.bottom + .025), during };
}
/** What has to be covered at this second of the recording. */
export const veiled = <T extends Veil>(veils: readonly T[], at: number): readonly T[] => veils.every(v => !v.during) ? veils : veils.filter(v => !v.during || v.during.some(r => at >= r.start && at <= r.end));
