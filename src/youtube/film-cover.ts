import { plainCover } from './cover-plain';
import { coversOf, type CoverInput } from './make-cover';
import type { CoverOrder } from './runner';
import { place } from './timeline';
import { burstOf, minutesOf } from './titles';

/** What the good covers are made from. Only what the film really shows is said there. */
export function coverInput({ project, film, seconds, recordings, title, whole, sight, seed }: CoverOrder): CoverInput {
  const places = place(project), kills = places.flatMap(({ shot, start }) => (shot.kills ?? []).map(at => start + (at - shot.from) / shot.speed)).sort((a, b) => a - b);
  const clocks = [...new Set(project.shots.map(s => s.sourceId))].map(id => project.shots.flatMap(s => s.sourceId === id ? s.kills ?? [] : []).sort((a, b) => a - b)), burst = burstOf(clocks);
  return {
    film, seconds, kills, width: project.width, height: project.height, seed,
    facts: { ...(kills.length ? { kills: kills.length } : {}), ...(whole ? { whole } : {}), ...(sight ? { sight } : {}), ...(burst ? { burst } : {}), ...(whole ? {} : { minutes: minutesOf(seconds) }), title },
    sources: [...recordings].map(([id, file]) => ({ file, at: project.shots.flatMap(s => s.sourceId === id ? s.kills ?? [] : []), trim: project.trims?.[id], marks: project.marks?.[id] })),
  };
}
/** Up to three covers, the best first: YouTube can try three of them on the viewers. Where the player cannot be cut out there is one simple cover. */
export async function filmCovers(order: CoverOrder, signal: AbortSignal): Promise<Blob[]> {
  const covers = await coversOf(coverInput(order), signal);
  return covers.length ? covers.map(c => c.file) : [await plainCover(order, signal)];
}
