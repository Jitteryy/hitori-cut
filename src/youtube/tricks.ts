import type { Shot, YouTubeProject } from './contracts';
import { momentsOf, type Moment } from './effects';
import { aheadOf, factsOf } from './montage';
import { place, sourceTime, type Place } from './timeline';

/**
 * Tricks that need seconds of their own: a second look at the best kills in a row, in slow motion and with a still end, and a held picture on the
 * last kill of other streaks. They are put into the finished layout, so the plan of the picture and of the words knows nothing of them: what comes
 * later moves on by the same length, and a phrase that has begun simply goes on over them.
 */

/** Half speed: slower than that a recording of thirty pictures looks like a slide show. */
const SLOW = .5;
/** Seconds of the recording before and after the kill that are seen again, and how long the picture stands at the end. */
const BEFORE = { least: 1.5, most: 2.2, lead: .5 }, AFTER = .14, STILL = .8;
/** The second look begins so long after the kill: the word on it has been read by then. Where the recording ends sooner, it begins there. */
const WAIT = { best: 1.5, least: .3 };
/** A held picture inside the running film. */
const HOLD = { after: .1, seconds: .55 };
/** One second look and one held picture for so many seconds of film. Any two tricks lie APART, and two second looks farther: 40 seconds after the first one the next looked like the same scene. */
const EACH = 200, HELD = 160, APART = 35, AGAIN = 100;

type Insert = { at: number; index: number; shots: Omit<Shot, 'id'>[]; seconds: number };
const spotAt = (places: readonly Place[], time: number) => places.findIndex(p => time >= p.start - 1e-6 && time < p.start + p.seconds - 1e-6);

/** Where and what: at a moment of the film as it was laid out. */
function insertsFor(project: YouTubeProject, places: readonly Place[]): Insert[] {
  const facts = factsOf(project, places), moments = momentsOf(facts), { seconds } = facts, found: Insert[] = [];
  const end = seconds - (project.outro?.seconds ?? 0) - 1, ends = moments.map((m, i) => ({ m, i })).filter(({ m }) => m.length > 1 && m.streak === m.length);
  const free = (at: number, again = false) => at > 8 && at < end && found.every(f => Math.abs(f.at - at) > (again ? AGAIN : APART)) && !project.cards.some(c => at > c.at && at < c.at + c.seconds);
  /** The recording at a kill, and the moment of the film in which it stops being seen. */
  const around = ({ at }: Moment) => {
    const index = spotAt(places, at); if (index < 0) return null;
    const { shot } = places[index]; if (shot.hold !== undefined) return null;
    let last = index; while (places[last + 1]?.shot.sourceId === shot.sourceId) last++;
    return { shot, time: sourceTime(places[index], at), over: places[last].start + places[last].seconds };
  };
  // The fight that was shown before the hello is seen for the second time already: of equal ones the others come first.
  const shown = aheadOf(places)?.length ? places[0].shot : null, known = (m: Moment) => { const spot = shown && around(m); return Number(!!spot && spot.shot.sourceId === shown.sourceId && spot.time >= shown.from && spot.time < shown.to); };
  const longest = [...ends].sort((a, b) => b.m.length - a.m.length || known(a.m) - known(b.m) || Number(b.m.why === 'best') - Number(a.m.why === 'best') || a.m.at - b.m.at);
  for (const { m, i } of longest) {
    if (found.length >= Math.max(1, Math.min(4, Math.floor(seconds / EACH)))) break;
    const spot = around(m), next = moments[i + 1]?.at ?? Infinity, before = moments[i - 1].at; if (!spot) continue;
    const at = Math.min(m.at + WAIT.best, spot.over), gap = m.at - before, back = gap + BEFORE.lead <= BEFORE.most ? Math.max(BEFORE.least, gap + BEFORE.lead) : BEFORE.least, from = spot.time - back, to = spot.time + AFTER;
    // All of it has to be seen in the film already: a place that was left out is no second look.
    const first = spotAt(places, m.at - back), seen = first >= 0 && places[first].shot.sourceId === spot.shot.sourceId && Math.abs(sourceTime(places[first], m.at - back) - from) < .35;
    if (!seen || from < 0 || at - m.at < WAIT.least || next < at + .5 || !free(at, true)) continue;
    const base = { sourceId: spot.shot.sourceId, again: true as const, sound: spot.shot.sound };
    found.push({ at, index: spotAt(places, at - .02), shots: [{ ...base, from, to, speed: SLOW }, { ...base, from: to, to, speed: 1, hold: STILL }], seconds: (to - from) / SLOW + STILL });
  }
  let held = Math.floor(seconds / HELD);
  for (const { m, i } of longest) {
    const spot = around(m), at = m.at + HOLD.after; if (held < 1 || !spot || spot.over < at + .3 || (moments[i + 1]?.at ?? Infinity) < at + .4 || !free(at)) continue;
    held--;
    const time = spot.time + HOLD.after; found.push({ at, index: spotAt(places, at), shots: [{ sourceId: spot.shot.sourceId, from: time, to: time, speed: 1, hold: HOLD.seconds, sound: spot.shot.sound }], seconds: HOLD.seconds });
  }
  return found.filter(f => f.index >= 0).sort((a, b) => a.at - b.at);
}

/** The paint between two matches shows the number of the match. The title in the corner, which says what waits there, comes when the paint is gone. */
const LATER = .6;
function titlesLater(project: YouTubeProject, places: readonly Place[]): YouTubeProject {
  const cuts = places.filter((p, i) => i && places[i - 1].shot.sourceId !== p.shot.sourceId).map(p => p.start);
  return cuts.length ? { ...project, cards: project.cards.map(c => c.kind === 'chapter' && cuts.some(cut => c.at > cut - .1 && c.at < cut + LATER) ? { ...c, at: c.at + LATER, seconds: c.seconds - LATER / 2 } : c).filter(c => c.at + c.seconds <= places[places.length - 1].start + places[places.length - 1].seconds) } : project;
}

/** The same film with its tricks. Without a streak only the titles of the matches move. */
export function withTricks(given: YouTubeProject): YouTubeProject {
  const places = place(given), project = titlesLater(given, places), inserts = insertsFor(project, places);
  if (!inserts.length) return project;
  const shots: Omit<Shot, 'id'>[] = [];
  places.forEach(({ shot, exact }, index) => {
    let rest: Omit<Shot, 'id'> = shot;
    for (const { at, shots: own } of inserts.filter(i => i.index === index)) {
      const time = Math.min(rest.to, rest.from + (at - exact) * shot.speed - (rest.from - shot.from)), kills = rest.kills;
      if (time - rest.from < .02 || rest.to - time < .05) { if (time - rest.from < .02) shots.push(...own); else { shots.push(rest, ...own); rest = { ...rest, from: rest.to }; } continue; }
      const { kills: _, ...plain } = rest, part = (from: number, to: number) => { const inside = kills?.filter(k => k >= from && k < to); return { ...plain, from, to, ...(inside?.length ? { kills: inside } : {}) }; };
      shots.push(part(rest.from, time), ...own); rest = part(time, rest.to);
    }
    if (rest.to > rest.from || rest.hold !== undefined) shots.push(rest);
  });
  /** A moment of the old film in the new one. What begins with the trick waits for its end. */
  const moved = (time: number) => Math.round((time + inserts.filter(i => i.at <= time + 1e-3).reduce((sum, i) => sum + i.seconds, 0)) * 1e4) / 1e4, move = <T extends { at: number }>(list: readonly T[]) => list.map(item => ({ ...item, at: moved(item.at) }));
  return {
    ...project, shots: shots.map((shot, i) => ({ ...shot, id: `shot-${i + 1}` })), narration: move(project.narration), cards: move(project.cards), cues: move(project.cues), chapters: move(project.chapters),
    ...(project.calm ? { calm: project.calm.map(c => ({ ...c, from: moved(c.from), to: moved(c.to) })) } : {}),
  };
}
