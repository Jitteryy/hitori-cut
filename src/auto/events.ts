import { sameLetters, sameText, type Badge, type Box, type PlateReading } from './plates';
import { median, type Range } from './shots';

/** What the game itself reported at one moment, about ten times a second. */
export type Sample = { time: number; plates: PlateReading };

export type FightKind = 'elimination' | 'knock' | 'action';
/** Independent observations behind an event. Only 'reward' proves an elimination. */
export type Evidence = 'reward' | 'notice' | 'counter' | 'badge' | 'shots';
/** Part of the picture as shares of its width and height. */
export type Area = { left: number; top: number; right: number; bottom: number };
export type FightEvent = {
  id: string; sourceId: string; kind: FightKind;
  /** Where the readable fight begins, the decisive shot, when the result is on screen, and where the result ends. */
  start: number; action: number; result: number; end: number;
  /** 0..1. An elimination shown by the game starts at .8, .74 when the line changed too fast to be sure; a guess from sound alone never exceeds .5. */
  confidence: number; evidence: Evidence[];
  /** False when the line names a squad mate. */
  own: boolean;
  /** Where the game writes the result, so nothing covers it. */
  area: Area | null;
};

type Episode = {
  from: number; to: number; seen: number; rewards: number;
  /** The last reading of the line, the one with the most letters, and all of them. */
  text: Uint8Array | null; whole: Uint8Array | null; lines: Uint8Array[];
  /** Where the line begins and ends when nothing hides it. */
  ends: [number, number] | null;
  names: Uint8Array[]; badges: Badge[]; counters: number[]; rewardBoxes: number[]; boxes: Box[];
  /** The line of a knock that still stood there when the reward came, and the sample that showed it last. */
  old: Uint8Array | null; over: number;
  /** The next line came at once, and this one could not be read or stood there before the reward: perhaps no kill of its own. */
  blind: boolean;
};

const ink = (text: Uint8Array): number => text.reduce((sum, column) => sum + column, 0);
const same = (a: Uint8Array | null | undefined, b: Uint8Array | null): boolean => !a || !b || sameText(a, b) >= .82;
/**
 * Somebody runs in front of the line: it looks different from one reading to the next, but one end stays where it was
 * and so do the letters that are not hidden. A new name fades in after a moment without any text, or it moves the centred line.
 */
function covered({ text, notice }: PlateReading, last: PlateReading, { ends, whole }: Episode): boolean {
  return !!text && !!notice && !!last.text && !!ends && (sameLetters(text, last.text) || !!whole && sameLetters(text, whole))
    && Math.min(Math.abs(notice.x - ends[0]), Math.abs(notice.x + notice.width - ends[1])) <= notice.height * .4;
}

/** The game writes the reward at once and its own line a little later: at most this long the old line stands under the new reward. */
const SLIDE = .38;
/** Groups readings into separate notices. A notice that stays on screen is counted once; a new name is a new event. */
export function noticeEpisodes(samples: readonly Sample[]): Episode[] {
  const list: Episode[] = [];
  let open: Episode | null = null, changed = 0;
  const begin = (i: number): Episode => { const e: Episode = { from: i, to: i, seen: 0, rewards: 0, text: null, whole: null, lines: [], ends: null, names: [], badges: [], counters: [], rewardBoxes: [], boxes: [], old: null, over: i, blind: false }; list.push(e); changed = 0; return e; };
  for (let i = 0; i < samples.length; i++) {
    const { notice, text, name, badge, counter } = samples[i].plates;
    // A single frame with an orange spot is muzzle fire, not a reward.
    const reward = samples[i].plates.reward && (samples[i - 1]?.plates.reward || samples[i + 1]?.plates.reward) ? samples[i].plates.reward : null;
    if (!reward && !notice) continue;
    const now = samples[i].time;
    let hidden = false, own = true;
    if (!open || now - samples[open.to].time > .62) open = begin(i);
    else if (open.old && same(text, open.old)) {
      if (text) open.over = i;
      own = false;
    } else if (open.old) {
      // The first look at the line that belongs to the reward. If nothing could be read for longer than a line needs to change, another one was missed.
      if (now - samples[open.over].time > SLIDE) { open.blind = true; open = begin(i); }
      open.old = null;
    } else {
      const next = samples.slice(i + 1, i + 4).find(s => s.plates.text)?.plates.text;
      // The very first look at a line is often half drawn. The second one counts, unless the third does not agree with it.
      if (open.lines.length === 1 && text && samples[i - 1].plates.text && !changed && same(next, text)) { open.text = null; open.whole = null; }
      hidden = !changed && !same(text, open.text) && covered(samples[i].plates, samples[i - 1].plates, open);
      if (!same(text, open.text) && !hidden) {
        changed++;
        // One odd reading is a half drawn line. Two that agree with each other are another name, even when a frame between them could not be read.
        if (changed >= 2 || (next && sameText(next, text) > .88 && !same(next, open.text))) {
          if (reward && open.rewards && !samples[open.from].plates.reward) open.blind = true;
          open = begin(i);
        }
      } else {
        changed = 0;
        // The same name again, now with a reward: the knocked enemy was finished, or the whole squad with it.
        if (reward && !open.rewards && open.seen >= 3 && samples[i + 1]?.plates.reward) {
          const knock: Episode = open;
          open = begin(i); open.old = knock.text; open.over = text ? i : knock.to; own = false;
          open.names.push(...knock.names.slice(-1)); open.badges.push(...knock.badges.slice(-1));
        }
      }
    }
    open.to = i; open.seen++;
    if (reward) { open.rewards++; open.rewardBoxes.push(reward.x, reward.y); open.boxes.push(reward); }
    if (notice) open.boxes.push(notice);
    if (text && notice && own && !changed) {
      const left = notice.x, right = notice.x + notice.width;
      open.lines.push(text);
      if (!hidden) { open.text = text; if (!open.whole || ink(text) > ink(open.whole)) open.whole = text; }
      open.ends = open.ends ? [Math.min(open.ends[0], left), Math.max(open.ends[1], right)] : [left, right];
    }
    if (name) open.names.push(name);
    if (badge) open.badges.push(badge);
    open.counters.push(counter);
  }
  return list;
}
/** Read at least twice with the same result. */
const clear = (e: Episode): boolean => e.lines.some((line, i) => e.lines.slice(i + 1).some(other => sameText(line, other) > .9));

function commonest<T>(values: readonly T[]): T | null {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** The usual place of a set of boxes; single misreadings do not stretch it. */
function around(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  const at = (values: number[], share: number) => values.sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))];
  const x = at(boxes.map(b => b.x), .1), y = at(boxes.map(b => b.y), .1);
  return { x, y, width: at(boxes.map(b => b.x + b.width), .9) - x, height: at(boxes.map(b => b.y + b.height), .9) - y };
}

/** The reading that agrees best with the others: free of half drawn letters and of the world behind the line. */
function typical(names: readonly Uint8Array[]): Uint8Array | null {
  let best: Uint8Array | null = null, top = -1;
  for (const name of names.slice(0, 24)) { const sum = names.slice(0, 24).reduce((all, other) => all + sameText(name, other), 0); if (sum > top) { top = sum; best = name; } }
  return best;
}

export type Notice = { time: number; until: number; kind: 'elimination' | 'knock'; badge: Badge | null; counter: boolean; own: boolean; name: Uint8Array | null; box: Box | null;
  /** False when the line went before it could be read, so it may not be a kill of its own. */
  certain: boolean };
/** Two readings of one name; other names stay clearly below. */
export const SAME_NAME = .8;
/** Notices as dated results: what happened, when it appeared and whether the player did it. */
export function readNotices(samples: readonly Sample[], cuts: readonly number[] = []): Notice[] {
  const step = samples.length > 1 ? (samples[samples.length - 1].time - samples[0].time) / (samples.length - 1) : .1;
  const need = Math.max(2, Math.round(.28 / step)), breaks = [samples[0]?.time ?? 0, ...cuts];
  const kept: Notice[] = [];
  const episodes = noticeEpisodes(samples);
  for (const [index, e] of episodes.entries()) {
    // Half drawn first frames belong to the notice that follows at once.
    const next = episodes[index + 1], before = episodes[index - 1];
    if (e.seen < need) {
      if (next && next.from - e.to <= 1 && next.seen >= need && !e.rewards === !next.rewards) next.from = Math.min(next.from, e.from);
      continue;
    }
    // A line cut off right after it came, with a reward that went out too early, is a kill in doubt.
    const short = e.rewards >= 2 && e.seen < need * 2 && !!before?.rewards && e.from - before.to <= 1;
    const rewarded = e.rewards >= Math.min(need, e.seen * .6) || short;
    if (e.rewards && !rewarded && e.badges.length < e.seen * .5) continue;
    if (rewarded) {
      // The tag is glued to the screen. An orange object in the world moves.
      const xs = e.rewardBoxes.filter((_, i) => i % 2 === 0), ys = e.rewardBoxes.filter((_, i) => i % 2 === 1);
      // With a readable line under it the last frames may already shake in somebody's transition.
      const steady = ys.filter(y => Math.abs(y - median(ys)) <= 3).length >= ys.length * (clear(e) && e.badges.length >= 3 ? .6 : .7) && xs.filter(x => Math.abs(x - median(xs)) <= 9).length >= xs.length * .6;
      if (!steady) continue;
    } else if (e.badges.length < Math.max(2, e.seen * .4)) continue;
    const time = samples[e.from].time, follows = before && time - samples[before.to].time <= step * 1.6;
    const early = median(e.counters.slice(0, 3)), late = Math.max(0, ...e.counters.slice(4).map((_, i, rest) => Math.min(rest[i], rest[i + 1] ?? rest[i])));
    const counter = rewarded && late - early > .011;
    // Some players hide the names. Then the tag alone could be a golden gun, unless the counter agrees.
    if (!e.badges.length && !counter && samples[e.to].time - time < 1.2) continue;
    // Already on screen when the shot begins: the result belongs to footage that was cut off.
    if (breaks.some(cut => time - cut >= -step * .5 && time - cut <= .4)) continue;
    // A line that fades out with the picture may look like another name for a moment. A real one can be read twice.
    if (follows && !clear(e) && cuts.some(cut => cut > time && cut - time < .5)) continue;
    kept.push({ time, until: samples[e.to].time, kind: rewarded ? 'elimination' : 'knock', badge: commonest(e.badges), counter, own: true, name: typical(e.names), box: around(e.boxes),
      certain: !(rewarded && (e.blind || e.rewards < Math.min(need, e.seen * .6) || e.seen * step < .5 && next && samples[next.from].time - samples[e.to].time <= step * 1.6 && !(clear(e) && clear(next) && next.rewards))) });
  }
  // The recording belongs to whoever appears most; the personal counter weighs more than a plain line.
  // Names decide, because the squad number changes from match to match.
  const weight = (n: Notice) => n.counter ? 2 : 1, named = kept.filter(n => n.name);
  const support = (n: Notice) => named.reduce((sum, other) => sum + (sameText(n.name, other.name) >= SAME_NAME ? weight(other) : 0), 0);
  const player = named.map(n => ({ n, votes: support(n) })).sort((a, b) => b.votes - a.votes)[0];
  const known = player && player.votes >= 3 ? player.n : null;
  const badge = commonest(kept.filter(n => n.badge).flatMap(n => n.counter ? [n.badge!, n.badge!] : [n.badge!]));
  for (const n of kept) n.own = known && n.name && sameText(n.name, known.name) >= SAME_NAME ? true : !n.badge || !badge || n.badge === badge;
  return kept;
}

/** A burst of shots nobody confirmed. Useful only as a hint for a labelled draft. */
function bursts(shots: readonly number[]): Range[] {
  const found: Range[] = [];
  for (let i = 0; i < shots.length;) {
    let j = i;
    while (j + 1 < shots.length && shots[j + 1] - shots[j] <= .7) j++;
    if (j - i >= 3) found.push({ start: shots[i], end: shots[j] });
    i = j + 1;
  }
  return found;
}

export type Observations = { samples: readonly Sample[]; shots: readonly Range[]; cuts: readonly number[]; gunshots: readonly number[]; width: number; height: number };
/** Puts the independent observations together. The game's own notice decides; sound only supports it. */
export function fightEvents(sourceId: string, { samples, shots, cuts, gunshots, width, height }: Observations): FightEvent[] {
  const notices = readNotices(samples, [...cuts, ...shots.map(s => s.start)]), events: FightEvent[] = [];
  const shotOf = (time: number) => shots.find(s => time >= s.start - .05 && time <= s.end + .05);
  for (const notice of notices) {
    const shot = shotOf(notice.time);
    if (!shot) continue;
    const near = gunshots.filter(t => t > notice.time - 2.2 && t < notice.time + .05), evidence: Evidence[] = [notice.kind === 'elimination' ? 'reward' : 'notice'];
    if (notice.kind === 'elimination' && notice.badge) evidence.push('notice');
    if (notice.badge) evidence.push('badge');
    if (notice.counter) evidence.push('counter');
    if (near.length) evidence.push('shots');
    const base = notice.kind === 'elimination' ? .8 : .66;
    const unit = notice.box ? notice.box.height : 0;
    events.push({
      id: `${sourceId}-${Math.round(notice.time * 100)}`, sourceId, kind: notice.kind,
      start: Math.max(shot.start, (near.length ? near.find(t => near[near.length - 1] - t < 1.6)! : notice.time - 1.2) - .35),
      action: Math.max(shot.start, near.length ? near[near.length - 1] : notice.time - .15), result: notice.time, end: Math.min(notice.until, shot.end),
      confidence: notice.certain ? Math.min(1, base + (notice.badge ? .06 : 0) + (notice.counter ? .1 : 0) + (near.length ? .04 : 0)) : .74, evidence, own: notice.own,
      // The red counter is drawn right under the line and belongs to the result.
      area: notice.box && { left: Math.max(0, notice.box.x / width), top: notice.box.y / height, right: Math.min(1, (notice.box.x + notice.box.width) / width), bottom: Math.min(1, (notice.box.y + notice.box.height + (notice.kind === 'elimination' ? unit * .62 : 0)) / height) },
    });
  }
  for (const burst of bursts(gunshots)) {
    const shot = shotOf(burst.end);
    if (!shot || burst.end - shot.start < .8 || events.some(e => e.result > burst.start - 1.5 && e.result < burst.end + 2.5)) continue;
    events.push({ id: `${sourceId}-${Math.round(burst.end * 100)}-a`, sourceId, kind: 'action', start: Math.max(shot.start, burst.start - .4), action: burst.end, result: Math.min(shot.end, burst.end + .1), end: Math.min(shot.end, burst.end + .6), confidence: Math.min(.5, .26 + (burst.end - burst.start) * .08), evidence: ['shots'], own: true, area: null });
  }
  return events.sort((a, b) => a.result - b.result);
}
