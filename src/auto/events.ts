import { sameLetters, sameText, sameVictim, type Badge, type Box, type PlateReading } from './plates';
import { sentenceLines, type Sentence } from './sentence';
import type { Sign } from './signs';
import { median, type Range } from './shots';

/** What the game itself reported at one moment, about ten times a second. */
export type Sample = { time: number; plates: PlateReading; /** The Chinese client writes a white sentence instead. */ sentence?: Sentence | null };

/** 'unclear' is a reward without a readable line: loot, or a kill nobody can tell. It is never shown as a highlight. */
export type FightKind = 'elimination' | 'knock' | 'action' | 'unclear';
/** Independent observations behind an event. 'sign' is the gravestone, the cross-hair or the crawling man in the line itself. */
export type Evidence = 'sign' | 'reward' | 'notice' | 'counter' | 'badge' | 'shots';
/** Part of the picture as shares of its width and height. */
export type Area = { left: number; top: number; right: number; bottom: number };
export type FightEvent = {
  id: string; sourceId: string; kind: FightKind;
  /** The first shot of the fight, the decisive one, when the result is on screen, and where the result ends. */
  start: number; action: number; result: number; end: number;
  /** Seconds without a shot before the fight: the time to look at the enemy. 0 when the shooting never paused, nothing when no shot was heard. */
  calm?: number;
  /** For how many seconds before the result the enemy stays in the part of the picture that a phone shows. 0 when he is not seen at all, nothing when that is unknown. */
  seen?: number;
  /** For how many seconds before the result somebody stands near the middle, where the aim is. Known together with `seen`. */
  near?: number;
  /** Moments in that time, in seconds before the result, when he is hidden: from, to. A scene had better not begin there. */
  gaps?: [number, number][];
  /** 0..1. An elimination shown by the game starts at .8, .74 when the line changed too fast to be sure; a guess from sound alone never exceeds .5. */
  confidence: number; evidence: Evidence[];
  /** False when the line names a squad mate. */
  own: boolean;
  /** Where the game writes the result, so nothing covers it. */
  area: Area | null;
  /** How clearly a cheat is drawn right before the result, 0..1, when the finder's network has looked at it. */
  visible?: number;
};

type Episode = {
  from: number; to: number; seen: number; rewards: number;
  /** The last reading of the line, the one with the most letters, and all of them. */
  text: Uint8Array | null; whole: Uint8Array | null; lines: Uint8Array[];
  /** Where the line begins and ends when nothing hides it. */
  ends: [number, number] | null;
  names: Uint8Array[]; badges: Badge[]; counters: number[]; rewardBoxes: number[]; boxes: Box[];
  /** Where the line stood in every reading. */
  places: Box[];
  /** Readings of the line that show a kill and a knock, the victims in them, and when the reward and the line came. */
  dead: number; down: number; signs: Sign[]; victims: Uint8Array[]; rewardAt: number; lineAt: number;
  /** Readings that still show the old line of a knock under a new reward. */
  still: number;
  /** The line of a knock that still stood there when the reward came, and the sample that showed it last. */
  old: Uint8Array | null; over: number;
  /** The next line came at once, and this one could not be read or stood there before the reward: perhaps no kill of its own. */
  blind: boolean;
  /** The reward was there a moment before the line could be read. */
  early?: boolean;
  /** A reward without a line of its own. */
  loot?: boolean;
  /** Pieces of one line that were put together. */
  parts?: readonly Episode[];
};

const ink = (text: Uint8Array): number => text.reduce((sum, column) => sum + column, 0);
const signOf = ({ dead, down }: Pick<Episode, 'dead' | 'down'>): Sign | null => dead > down ? 'dead' : down > dead ? 'down' : null;
/** The line shows another sign than before, and not by a slip: nearly all readings before and after agree. */
function turned(samples: readonly Sample[], i: number, e: Episode): boolean {
  const now = samples[i].plates.sign, before = signOf(e);
  if (!now || !before || now === before) return false;
  const last = e.signs.slice(-5), next = samples.slice(i + 1, i + 8).flatMap(s => s.plates.sign ?? []).slice(0, 5), most = (list: readonly Sign[], sign: Sign) => list.length > 1 && list.filter(s => s === sign).length >= list.length * .8;
  return most(last, before) && most(next, now);
}
/** The sign itself may be cut off by something in front of it, and the name begins elsewhere. */
const WIDE = 12;
/** The line stands where it stood, but two readings name another victim: a name of about the same length, and nothing is hidden. */
function renamed(samples: readonly Sample[], i: number, e: Episode): boolean {
  const now = samples[i].plates.victim, next = samples.slice(i + 1, i + 4).find(s => s.plates.victim)?.plates.victim, last = e.victims.slice(-3);
  return !!now && !!next && last.length > 1 && sameVictim(now, next) >= .85 && last.every(v => sameVictim(v, now, WIDE) < .5 && sameVictim(v, next, WIDE) < .5);
}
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
/** The line comes at most this long after the reward it belongs to. */
const LATE = .45;
/** In somebody's slow motion it takes twice as long. A reward that stood alone for all this time was not for the line that comes now. */
const ALONE = .9;
/** The game pays for loot as well: this reward could be read right up to now, and nothing stood under it. After a hole nobody knows, somebody's flash hides both. */
function forLoot(samples: readonly Sample[], i: number, e: Episode): boolean {
  const now = samples[i].time, before = samples.slice(e.from, i).filter(s => now - s.time < ALONE + .06);
  return e.lineAt < 0 && now - samples[e.from].time > ALONE - .01 && before.filter(s => !s.plates.reward).length <= before.length * .1;
}
/** Groups readings into separate notices. A notice that stays on screen is counted once; a new name is a new event. */
export function noticeEpisodes(samples: readonly Sample[]): Episode[] {
  const list: Episode[] = [];
  let open: Episode | null = null, changed = 0;
  const begin = (i: number): Episode => { const e: Episode = { from: i, to: i, seen: 0, rewards: 0, text: null, whole: null, lines: [], ends: null, names: [], badges: [], counters: [], rewardBoxes: [], boxes: [], places: [], dead: 0, down: 0, signs: [], victims: [], rewardAt: -1, lineAt: -1, still: 0, old: null, over: i, blind: false }; list.push(e); changed = 0; return e; };
  for (let i = 0; i < samples.length; i++) {
    const { notice, text, name, badge, counter, sign, victim } = samples[i].plates;
    // A single frame with an orange spot is muzzle fire, not a reward.
    const reward = samples[i].plates.reward && (samples[i - 1]?.plates.reward || samples[i + 1]?.plates.reward) ? samples[i].plates.reward : null;
    if (!reward && !notice) continue;
    const now = samples[i].time;
    let hidden = false, own = true;
    if (!open || now - samples[open.to].time > .62) open = begin(i);
    else if (open.old && same(text, open.old) && !(sign === 'dead' && samples[i + 1]?.plates.sign === 'dead')) {
      if (text) open.over = i;
      if (sign === 'down') open.still++;
      own = false;
    } else if (open.old) {
      // The first look at the line that belongs to the reward. If nothing could be read for longer than a line needs to change, another one was missed.
      if (now - samples[open.over].time > SLIDE) { open.blind = true; open = begin(i); }
      open.old = null;
    } else if (notice && forLoot(samples, i, open)) {
      // Another reward has taken its place by now, or a squad mate wrote this line. A red counter that comes with it is seen by the readings before.
      const { counters }: Episode = open;
      open.loot = true; open = begin(i); open.counters.push(...counters.slice(-3));
    } else if (!changed && turned(samples, i, open)) open = begin(i); // The knocked enemy was finished: only the sign is another one.
    else {
      const next = samples.slice(i + 1, i + 4).find(s => s.plates.text)?.plates.text;
      // The very first look at a line is often half drawn. The second one counts, unless the third does not agree with it.
      if (open.lines.length === 1 && text && samples[i - 1].plates.text && !changed && same(next, text)) { open.text = null; open.whole = null; }
      hidden = !changed && !same(text, open.text) && covered(samples[i].plates, samples[i - 1].plates, open) && !renamed(samples, i, open);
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
        if (reward && !open.rewards && open.seen >= 3 && open.dead <= open.down && samples[i + 1]?.plates.reward) {
          const knock: Episode = open;
          open = begin(i); open.old = knock.text; open.over = text ? i : knock.to; own = false;
          open.names.push(...knock.names.slice(-1)); open.badges.push(...knock.badges.slice(-1));
        }
      }
    }
    open.to = i; open.seen++;
    if (reward) { if (open.rewardAt < 0) open.rewardAt = i; open.rewards++; open.rewardBoxes.push(reward.x, reward.y); open.boxes.push(reward); }
    if (notice) open.boxes.push(notice);
    if (text && notice && own && !changed) {
      const left = notice.x, right = notice.x + notice.width;
      if (open.lineAt < 0) open.lineAt = i;
      open.lines.push(text); open.places.push(notice);
      if (sign) { open[sign]++; open.signs.push(sign); }
      if (victim) open.victims.push(victim);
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
function typical(names: readonly Uint8Array[], alike: (a: Uint8Array, b: Uint8Array) => number = sameText): Uint8Array | null {
  let best: Uint8Array | null = null, top = -1;
  for (const name of names.slice(0, 24)) { const sum = names.slice(0, 24).reduce((all, other) => all + alike(name, other), 0); if (sum > top) { top = sum; best = name; } }
  return best;
}

/** The game shows a line for 3.3 seconds unless the next one replaces it, and what was replaced never comes back. */
const LIFE = 3.7;
/** How long a line may be out of sight and still be the same one. In somebody's slow motion it stays for longer than the game allows, but it never goes away. */
const AWAY = 2.5, GAP = .35;
/** One line that was lost from sight for a moment, or that shook together with the picture. A second victim has another name. */
function sameLine(a: Episode, b: Episode): boolean {
  if (!a.lines.length || !b.lines.length) return false;
  if (a.badges.length > 1 && b.badges.length > 1 && commonest(a.badges) !== commonest(b.badges)) return false;
  // A few misread signs do not make a kill of a knock. A real one comes with its reward or stays, and nobody is knocked after his death.
  const first = signOf(a), second = signOf(b);
  if (first && second && first !== second) {
    const few = Math.min(a[first], b[second]), many = Math.max(a[first], b[second]);
    if (few > (second === 'dead' ? 3 : 4) || few > many * .35 || second === 'dead' && b.rewards) return false;
  }
  const text = sameText(typical(a.lines), typical(b.lines)), one = typical(a.victims, sameVictim), two = typical(b.victims, sameVictim), victim = one && two ? sameVictim(one, two) : null;
  if (text >= .94) return victim === null || victim >= .45 || first === 'dead' && second === 'down';
  if (text >= .9 && victim !== null && victim >= .8) return true;
  // The game centres every line, so a new one of another length moves both ends apart or together.
  const unit = Math.max(median(a.places.map(p => p.height)), median(b.places.map(p => p.height)));
  const at = (values: number[], share: number) => values.sort((p, q) => p - q)[Math.round((values.length - 1) * share)], ends = ({ places }: Episode, share: number) => [at(places.map(p => p.x), share), at(places.map(p => p.x + p.width), 1 - share)];
  // The usual ends, and the ends of the readings that show most of the line.
  return [.5, .2].some(share => {
    const [from, to] = ends(a, share), [start, end] = ends(b, share), left = (start - from) / unit, right = (end - to) / unit, still = Math.min(Math.abs(left), Math.abs(right)), moved = Math.max(Math.abs(left), Math.abs(right));
    // The whole line moves with the picture in somebody's transition.
    if (victim !== null && victim >= .9 && Math.abs(left - right) <= .6) return true;
    // Where one end stands still, the other one is only hidden.
    return still <= .7 && text >= .7 && victim !== null && victim >= .85 || still <= .35 && moved > 1.2 && text >= .78 || still <= .2 && moved > 3.5 && text >= .5 && first === second && first !== null;
  });
}
function join(episodes: readonly Episode[], samples: readonly Sample[]): Episode[] {
  const out: Episode[] = [], pieces = (e: Episode) => e.parts ?? [e], both = (a: Episode, b: Episode): Episode => ({
    ...a, parts: [...pieces(a), ...pieces(b)], to: b.to, seen: a.seen + b.seen, rewards: a.rewards + b.rewards, dead: a.dead + b.dead, down: a.down + b.down, still: a.still + b.still,
    rewardAt: a.rewardAt < 0 ? b.rewardAt : a.rewardAt, lineAt: a.lineAt < 0 ? b.lineAt : a.lineAt,
    signs: [...a.signs, ...b.signs], lines: [...a.lines, ...b.lines], places: [...a.places, ...b.places], victims: [...a.victims, ...b.victims], names: [...a.names, ...b.names], badges: [...a.badges, ...b.badges],
    counters: [...a.counters, ...b.counters], rewardBoxes: [...a.rewardBoxes, ...b.rewardBoxes], boxes: [...a.boxes, ...b.boxes],
  });
  for (const e of episodes) {
    let i = out.length - 1;
    const lasts = (o: Episode) => samples[e.to].time - samples[o.from].time <= LIFE || samples[e.from].time - samples[o.to].time <= GAP && signOf(o) === signOf(e);
    while (i >= 0 && samples[e.from].time - samples[out[i].to].time <= AWAY && !(lasts(out[i]) && pieces(out[i]).some(part => sameLine(part, e)))) i--;
    if (i < 0 || samples[e.from].time - samples[out[i].to].time > AWAY) out.push(e);
    // Whatever was read in between is the same line as well, half covered.
    else out.push([...out.splice(i), e].reduce(both));
  }
  return out;
}

export type Notice = { time: number; until: number; kind: 'elimination' | 'knock' | 'unclear'; badge: Badge | null; counter: boolean; own: boolean; name: Uint8Array | null; box: Box | null;
  /** What the line itself says, and whether the reward for it was on screen. */
  sign: Sign | null; reward: boolean;
  /** False when the line went before it could be read, or when only one of two signs of a kill is there. */
  certain: boolean;
  /** A whole sentence: it begins with "you" and has a word for what happened. */
  said?: boolean };
/** Two readings of one name; other names stay clearly below. Under another number only a very good match is the same player. */
export const SAME_NAME = .8;
const SAME_NAME_ELSEWHERE = .93;
/** A line of the game: its row and height in the picture, how often its number and its sign were read, and how it looks. */
type Line = { row: number; height: number; numbered: number; read: number; count: number; text: Uint8Array | null };
/** Notices as dated results: what happened, when it appeared and whether the player did it. */
export function readNotices(samples: readonly Sample[], cuts: readonly number[] = []): Notice[] {
  const step = samples.length > 1 ? (samples[samples.length - 1].time - samples[0].time) / (samples.length - 1) : .1;
  const need = Math.max(2, Math.round(.28 / step)), breaks = [samples[0]?.time ?? 0, ...cuts], at = (i: number) => samples[i].time;
  const all: (Notice & { credited: boolean; line: Line; victim: Uint8Array | null })[] = [];
  const episodes = join(noticeEpisodes(samples), samples);
  for (const [index, e] of episodes.entries()) {
    // Half drawn first frames belong to the notice that follows at once.
    const next = episodes[index + 1], before = episodes[index - 1], sign = signOf(e), read = sign ? e[sign] : 0;
    if (e.seen < need && !(sign === 'dead' && e.rewards && e.seen > 1)) {
      if (next && next.from - e.to <= 1 && next.seen >= need && !e.rewards === !next.rewards) next.from = Math.min(next.from, e.from);
      continue;
    }
    // A line cut off right after it came, with a reward that went out too early, is a kill in doubt.
    const short = e.rewards >= 2 && e.seen < need * 2 && !!before?.rewards && e.from - before.to <= 1;
    let reward = e.rewards >= Math.min(need, e.seen * .6) || short;
    if (reward) {
      // The tag is glued to the screen. An orange object in the world moves.
      const xs = e.rewardBoxes.filter((_, i) => i % 2 === 0), ys = e.rewardBoxes.filter((_, i) => i % 2 === 1);
      // With a readable line under it the last frames may already shake in somebody's transition.
      reward = ys.filter(y => Math.abs(y - median(ys)) <= 3).length >= ys.length * (clear(e) && e.badges.length >= 3 ? .6 : .7) && xs.filter(x => Math.abs(x - median(xs)) <= 9).length >= xs.length * .6;
    }
    const time = at(e.from), follows = !!before && time - at(before.to) <= step * 1.6, followed = !!next && at(next.from) - at(e.to) <= step * 1.6;
    // The last readings of a reward for loot belong to the line that follows it: the counter may be read before its line.
    const counters = e.loot ? e.counters.slice(0, -3) : e.counters, early = median(counters.slice(0, 3)), late = Math.max(0, ...counters.slice(4).map((_, i, rest) => Math.min(rest[i], rest[i + 1] ?? rest[i])));
    // Red things in the world or in the bag are no counter: the real one stands under a line, or it comes and stays while the whole reward is shown.
    const line = e.lines.length >= (e.badges.length ? 2 : 5), counter = reward && late - early > .011 && (e.lines.length > 0 || e.rewards * step >= 1.5);
    // The reward comes together with the line it belongs to. One that is left over from the kill before says nothing about this one.
    const leftOver = follows && !!samples[before.to].plates.reward, paid = reward && at(e.rewardAt) - at(Math.max(e.from, e.lineAt)) <= LATE && !leftOver, together = paid && at(e.lineAt < 0 ? e.rewardAt : e.lineAt) - at(e.rewardAt) <= LATE;
    // The line itself says what happened. A cross-hair is hard to read; then a reward that came with the line and stayed outweighs a few doubtful signs.
    // The game rewards loot as well, so a reward alone proves nothing without a line.
    const doubt = sign === 'down' && paid && !e.still && read <= Math.max(3, e.lines.length * .25) && e.rewards * step >= .8;
    const kind = sign === 'dead' || doubt ? 'elimination' as const : sign === 'down' ? 'knock' as const : reward && (line || counter) ? 'elimination' as const : reward ? 'unclear' as const : null;
    if (!kind || read === 1 && !reward) continue;
    if (kind === 'unclear') {
      // The line under this reward came a moment later.
      if (followed && !e.loot && !(leftOver && before.loot) && next.rewards && (e.seen - 1) * step < .8) { if (next.lines.length && next.rewardAt === next.from) { next.rewardAt = e.rewardAt; next.early = true; } continue; }
      if (e.still > 1) continue;
    }
    // Already on screen when the shot begins: the result belongs to footage that was cut off.
    if (breaks.some(cut => time - cut >= -step * .5 && time - cut <= .4)) continue;
    // A line that fades out with the picture may look like another name for a moment. A real one can be read twice.
    if (follows && read < 2 && !clear(e) && cuts.some(cut => cut > time && cut - time < .5)) continue;
    const whole = !(e.blind || e.rewards < Math.min(need, e.seen * .6) || e.seen * step < .5 && followed && !(clear(e) && clear(next) && next.rewards));
    all.push({
      time, until: at(e.to), kind, badge: commonest(e.badges), counter, own: true, name: typical(e.names), victim: typical(e.victims, sameVictim), box: around(e.boxes), sign: doubt ? null : sign, reward, credited: kind === 'elimination' && (counter || together || !!e.early),
      certain: kind !== 'elimination' || read > 1 && !doubt || counter || read === 1 && reward || whole && e.lines.length >= 4,
      line: { row: median(e.places.map(p => p.y + p.height / 2)), height: median(e.places.map(p => p.height)), numbered: e.badges.length, read, count: e.lines.length, text: typical(e.lines) },
    });
  }
  // Letters of the world may look like a line for a moment. The game always writes in the same row: what cannot be read well has to stand where a clear line stood.
  const solid = all.filter(n => n.line.numbered >= 3 && (n.line.read >= 2 || n.reward));
  const placed = ({ line }: { line: Line }) => solid.some(s => Math.abs(s.line.row - line.row) <= s.line.height * .6 && line.height < s.line.height * 1.5 && line.height > s.line.height * .6);
  const kept = all.filter(n => n.kind === 'unclear' || solid.includes(n) || n.reward && (n.line.read > 1 || !n.line.count) || placed(n) && (n.reward || n.line.read >= Math.max(2, n.line.count * .35)));
  // The recording belongs to whoever appears most; the personal counter weighs more than a plain line.
  // Names decide, because the squad number changes from match to match.
  const weight = (n: Notice) => n.counter ? 2 : 1, named = kept.filter(n => n.name && n.kind !== 'unclear');
  const under = (n: Notice): typeof named => named.filter(other => sameText(n.name, other.name) >= SAME_NAME);
  // The game pays the player as well when a mate finishes an enemy that he knocked. The line of that knock is there, with another name in front of the same victim.
  const finished = (n: (typeof kept)[number]) => kept.some(k => k.kind === 'knock' && k.time < n.time && k.name && n.name && k.victim && n.victim && sameText(k.name, n.name) < SAME_NAME && sameVictim(k.victim, n.victim, 4) >= .8);
  // A mate may write more lines, but a name whose own kills were rewarded again and again goes before every other one.
  const names = named.map(n => { const all = under(n), paid = all.filter(o => o.credited && !finished(o)).length; return { n, paid: paid > 1 && paid >= all.filter(o => o.kind === 'elimination' && !o.credited).length, votes: all.reduce((sum, o) => sum + weight(o), 0) }; });
  const player = names.sort((a, b) => Number(b.paid) - Number(a.paid) || b.votes - a.votes)[0];
  const known = player && (player.paid || player.votes >= 3) ? player.n : null, his = known ? under(known) : kept;
  const badge = commonest((his.some(n => n.badge) ? his : kept).filter(n => n.badge).flatMap(n => n.counter ? [n.badge!, n.badge!] : [n.badge!]));
  // Twice rewarded under another number: that one was the player's as well. A mate who finishes a knocked enemy does it once.
  const numbers = new Set(kept.flatMap(n => n.badge && kept.filter(k => k.credited && k.badge === n.badge && !finished(k)).length > 1 ? [n.badge] : []));
  for (const n of kept) {
    const usual = !n.badge || !badge || n.badge === badge || numbers.has(n.badge);
    n.own = n.credited || (known && n.name && sameText(n.name, known.name) >= (usual ? SAME_NAME : SAME_NAME_ELSEWHERE) ? true : usual);
  }
  // Where the player's kills are always rewarded, one without a reward was perhaps only a knock.
  const kills = kept.filter(n => n.own && n.kind === 'elimination'), rewarded = kills.filter(n => n.reward).length;
  if (rewarded < 3 || rewarded < kills.length * .7) return kept.map(plain);
  for (const n of kills) if (!n.reward) n.certain = false;
  // It surely was one when the line of the knock simply went on.
  return kept.filter((n, i) => n.certain || n.reward || !(kept[i - 1]?.kind === 'knock' && n.time - kept[i - 1].until <= step * 2.5 && sameText(kept[i - 1].line.text, n.line.text) >= .9)).map(plain);
}
const plain = ({ time, until, kind, badge, counter, own, name, box, sign, reward, certain }: Notice): Notice => ({ time, until, kind, badge, counter, own, name, box, sign, reward, certain });

/** What was read with the sentences of the Chinese client added as the same dated results. They name nobody but the player. */
function withSentences(notices: readonly Notice[], samples: readonly Sample[], cuts: readonly number[]): Notice[] {
  const lines = sentenceLines(samples), breaks = [samples[0]?.time ?? 0, ...cuts];
  // As with the other line: what stood there already when the shot began happened in footage that was cut off.
  const said = lines.filter(line => !breaks.some(cut => line.from - cut >= -.05 && line.from - cut <= .4)).map(({ from, until, readings }): Notice => ({
    time: from, until, kind: readings[0].kind, badge: null, counter: false, own: true, name: null, box: around(readings.map(r => r.box)), sign: null, reward: false, said: true,
    certain: readings.filter(r => r.sure >= .7).length >= 3,
  }));
  // Whatever else seems to stand in the place of a sentence is a part of it, also of one that is left out.
  return [...notices.filter(n => !lines.some(line => n.time <= line.until && n.until >= line.from)), ...said].sort((a, b) => a.time - b.time);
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

/** Shooting this long before a result still belongs to it. */
const FIGHT = 4.2;
/** Where to enter the fight: the first shot after a pause, so that the enemy is seen before it. A long pause is worth a longer fight. Nothing before `begin` belongs to it: there the recording itself was cut. */
export function openingShot(gunshots: readonly number[], result: number, begin = 0): { from: number; calm: number } | null {
  let i = gunshots.length - 1;
  while (i >= 0 && gunshots[i] >= result + .05) i--;
  if (i < 0 || gunshots[i] <= Math.max(result - 2.2, begin)) return null;
  const last = gunshots[i];
  let best: { from: number; calm: number; value: number } | null = null, near = last;
  for (; i >= 0 && gunshots[i] >= Math.max(result - FIGHT, begin); i--) {
    const from = gunshots[i], calm = Math.min(9, from - Math.max(gunshots[i - 1] ?? 0, begin)), value = Math.min(calm, 1.5) - .25 * Math.max(0, result - from - 1);
    if (last - from < 1.6) near = from;
    if (calm >= .45 && (!best || value > best.value)) best = { from, calm, value };
  }
  return best ? { from: best.from, calm: best.calm } : { from: near, calm: 0 };
}

export type Observations = { samples: readonly Sample[]; shots: readonly Range[]; cuts: readonly number[]; gunshots: readonly number[]; width: number; height: number };
/** Puts the independent observations together. The game's own notice decides; sound only supports it. */
export function fightEvents(sourceId: string, { samples, shots, cuts, gunshots, width, height }: Observations): FightEvent[] {
  const breaks = [...cuts, ...shots.map(s => s.start)], notices = withSentences(readNotices(samples, breaks), samples, breaks), events: FightEvent[] = [];
  const shotOf = (time: number) => shots.find(s => time >= s.start - .05 && time <= s.end + .05);
  for (const notice of notices) {
    const shot = shotOf(notice.time);
    if (!shot) continue;
    const near = gunshots.filter(t => t > Math.max(notice.time - 2.2, shot.start) && t < notice.time + .05), fight = openingShot(gunshots, notice.time, shot.start), evidence: Evidence[] = [];
    if (notice.sign) evidence.push('sign');
    if (notice.reward) evidence.push('reward');
    if (notice.sign || notice.badge || notice.said) evidence.push('notice');
    if (notice.badge) evidence.push('badge');
    if (notice.counter) evidence.push('counter');
    if (near.length) evidence.push('shots');
    const base = notice.kind === 'elimination' || notice.said ? .8 : .66;
    const unit = notice.box ? notice.box.height : 0;
    events.push({
      id: `${sourceId}-${Math.round(notice.time * 100)}`, sourceId, kind: notice.kind,
      start: Math.max(shot.start, fight ? Math.min(fight.from, notice.time) : notice.time - .9), ...(fight ? { calm: Math.round(fight.calm * 100) / 100 } : {}),
      action: Math.max(shot.start, near.length ? near[near.length - 1] : notice.time - .15), result: notice.time, end: Math.min(notice.until, shot.end),
      confidence: notice.kind === 'unclear' ? .3 : notice.certain ? Math.min(1, base + (notice.badge ? .06 : 0) + (notice.counter ? .1 : 0) + (near.length ? .04 : 0)) : .74, evidence, own: notice.own,
      // The red counter is drawn right under the line, further down under a sentence, and belongs to the result.
      area: notice.box && { left: Math.max(0, notice.box.x / width), top: notice.box.y / height, right: Math.min(1, (notice.box.x + notice.box.width) / width), bottom: Math.min(1, (notice.box.y + notice.box.height + (notice.kind === 'elimination' ? unit * (notice.said ? 2 : .62) : 0)) / height) },
    });
  }
  for (const burst of bursts(gunshots)) {
    const shot = shotOf(burst.end);
    if (!shot || burst.end - shot.start < .8 || events.some(e => e.result > burst.start - 1.5 && e.result < burst.end + 2.5)) continue;
    events.push({ id: `${sourceId}-${Math.round(burst.end * 100)}-a`, sourceId, kind: 'action', start: Math.max(shot.start, burst.start - .4), action: burst.end, result: Math.min(shot.end, burst.end + .1), end: Math.min(shot.end, burst.end + .6), confidence: Math.min(.5, .26 + (burst.end - burst.start) * .08), evidence: ['shots'], own: true, area: null });
  }
  return events.sort((a, b) => a.result - b.result);
}
