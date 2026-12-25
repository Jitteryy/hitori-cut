import type { YouTubeProject } from './contracts';
import { planEffects, type Effect, type Energy, type Facts } from './effects';
import { goesOn, killMoments, type Place } from './timeline';

/** A word for the plan of effects: the same video always gets the same one. */
export const seedOf = (text: string): number => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return h >>> 0; };
/** Two recordings are two clocks: this many seconds lie between them, so eliminations of different matches never make a streak. */
const ANOTHER = 1e5;
/** A jump inside one recording as long as this is another place for the viewer. Shorter ones only take a breath out and are not decorated. */
export const FAR = 6;
/** Shorter than this, neighbouring pieces of one speed make no stretch of their own. */
const SHORT = .05;

/** The places of the film itself, without what stands before it (opening.ts). */
export const toldOf = ({ opening }: Pick<YouTubeProject, 'opening'>, places: readonly Place[]): readonly Place[] => opening ? places.filter(p => p.exact >= opening.seconds - 1e-3) : places;

/** What the plan of effects has to know, read from the finished layout. Nothing is guessed: no shots, no fails, and a goal only when the opening has named one. */
export function factsOf(project: Pick<YouTubeProject, 'narration' | 'cards' | 'outro' | 'fps' | 'whole' | 'calm' | 'opening'>, places: readonly Place[]): Facts {
  const last = places[places.length - 1], seconds = last ? last.start + last.seconds : 0, kills = killMoments(places);
  // A streak is counted by the clock of the match: the quiet minutes between two kills may be missing in the video.
  const { opening } = project, told = toldOf(project, places), reels = [...new Set(told.map(p => p.shot.sourceId))];
  const spots = kills.map(at => { const spot = places.find(p => at >= p.start - 1e-6 && at < p.start + p.seconds + 1e-6) ?? last, inside = spot.shot.kills ?? [], near = spot.shot.from + (at - spot.exact) * (spot.shot.hold === undefined ? spot.shot.speed : 0); return { id: spot.shot.sourceId, time: inside.length ? inside.reduce((a, b) => Math.abs(b - near) < Math.abs(a - near) ? b : a) : near }; }), real = spots.map(({ id, time }) => reels.indexOf(id) * ANOTHER + time);
  const { waits, goal = 0 } = opening ?? {}, waited = waits ? kills[spots.findIndex(s => s.id === waits.sourceId && Math.abs(s.time - waits.at) < .05)] : undefined;
  const slow: { from: number; to: number }[] = [];
  for (const { shot, start, seconds: length } of told) if (shot.hold === undefined && !shot.again && shot.speed < .8 && length > SHORT) { const before = slow[slow.length - 1]; if (before && start - before.to < SHORT) before.to = start + length; else slow.push({ from: start, to: start + length }); }
  // A second look is a slow piece and the picture that stands behind it, any other held picture is a stop in the running film.
  const replays: { from: number; to: number; speed: number; still?: number }[] = [], stills: { from: number; to: number }[] = [];
  for (const { shot, start, seconds: length } of told) {
    const before = replays[replays.length - 1], to = start + length;
    if (shot.again && shot.hold === undefined) replays.push({ from: start, to, speed: shot.speed }); else if (shot.again && before && start - before.to < SHORT) Object.assign(before, { to, still: start }); else if (shot.hold !== undefined && project.whole) stills.push({ from: start, to });
  }
  return {
    seconds, kills, real, slow, replays, stills, calm: project.calm,
    ...(opening ? { ahead: { ...opening, ...(waited === undefined ? {} : { waited }) } } : {}), ...(goal && goal <= kills.length ? { goal } : {}),
    matches: project.whole ? told.flatMap((p, i) => i && told[i - 1].shot.sourceId !== p.shot.sourceId ? [{ at: p.start, number: reels.indexOf(p.shot.sourceId) + 1 }] : []) : [],
    cuts: told.flatMap((p, i) => { const before = told[i - 1]?.shot; return before && !goesOn(before, p.shot) && (before.sourceId !== p.shot.sourceId || Math.abs(p.shot.from - (before.hold === undefined ? before.to : before.from)) >= FAR) ? [p.start] : []; }),
    speech: project.narration.map(({ at, seconds, style }) => ({ at, seconds, loud: style === 'lively' ? .7 : 0 })),
    // Under the invitation nothing else is read.
    words: [...project.cards.map(({ at, seconds }) => ({ at, seconds })), ...(project.outro ? [{ at: Math.max(0, seconds - project.outro.seconds), seconds: project.outro.seconds }] : [])],
  };
}

/** The montage effects of a video. They follow from its layout, so nothing about them has to be stored. */
export const montageOf = (project: Pick<YouTubeProject, 'narration' | 'cards' | 'outro' | 'fps' | 'title' | 'effects' | 'whole' | 'calm' | 'opening'>, places: readonly Place[]): Effect[] =>
  project.effects ? planEffects(factsOf(project, places), { seed: seedOf(project.title), energy: project.effects satisfies Energy }) : [];
