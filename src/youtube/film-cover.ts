import { plainCover } from './cover-plain';
import { coversOf, type CoverInput } from './make-cover';
import type { CoverOrder } from './runner';
import { aheadOf } from './montage';
import { place } from './timeline';
import { burstOf, minutesOf } from './titles';

/** Eliminations of one recording that follow each other within so many seconds are «в ряд». */
const ROW = 12;
/** The longest row of eliminations that the film shows, by the clock of the recording: a cut may not make one out of two. */
export function streakOf(shots: CoverOrder['project']['shots']): number {
  let best = 0; for (const id of new Set(shots.map(s => s.sourceId))) { let row = 0, last = -Infinity; for (const at of [...new Set(shots.flatMap(s => s.sourceId === id ? s.kills ?? [] : []))].sort((a, b) => a - b)) { row = at - last <= ROW ? row + 1 : 1; last = at; best = Math.max(best, row); } }
  return best;
}
/** What the good covers are made from. Only what the film really shows is said there. */
export function coverInput({ project, film, seconds, recordings, title, whole, sight, seed, turn }: CoverOrder): CoverInput {
  const places = place(project), kills = places.flatMap(({ shot, start }) => (shot.kills ?? []).map(at => start + (at - shot.from) / shot.speed)).sort((a, b) => a - b);
  const clocks = [...new Set(project.shots.map(s => s.sourceId))].map(id => project.shots.flatMap(s => s.sourceId === id ? s.kills ?? [] : []).sort((a, b) => a - b)), burst = burstOf(clocks), streak = streakOf(project.shots);
  // What opens the film is not on the cover as well, as long as another recording has a kill.
  const opens = aheadOf(places)?.length ? places[0].shot.sourceId : null, others = [...recordings].filter(([id]) => id !== opens), shown = others.some(([id]) => project.shots.some(s => s.sourceId === id && s.kills?.length)) ? others : [...recordings];
  return {
    film, seconds, kills, width: project.width, height: project.height, seed,
    facts: { ...(kills.length ? { kills: kills.length } : {}), ...(streak > 1 ? { streak } : {}), ...(whole ? { whole } : {}), ...(sight ? { sight } : {}), ...(burst ? { burst } : {}), ...(whole ? {} : { minutes: minutesOf(seconds) }), ...(turn === undefined ? {} : { turn }), title },
    sources: shown.map(([id, file]) => ({ file, at: project.shots.flatMap(s => s.sourceId === id ? s.kills ?? [] : []), trim: project.trims?.[id], marks: project.marks?.[id] })),
  };
}
/** Up to three covers, the best first: YouTube can try three of them on the viewers. Where the player cannot be cut out there is one simple cover. */
export async function filmCovers(order: CoverOrder, signal: AbortSignal): Promise<Blob[]> {
  const covers = await coversOf(coverInput(order), signal);
  return covers.length ? covers.map(c => c.file) : [await plainCover(order, signal)];
}
