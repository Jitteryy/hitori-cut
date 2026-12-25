import type { FightEvent } from '../auto/events';
import { gunshots } from '../auto/gunfire';
import { confirmed, DEFAULT_TASTE, findScenes } from '../auto/plan';
import { LIGHT_STEP, type Range } from '../auto/shots';
import { MAX_OUTRO } from '../outro';
import { LIMITS, shotSeconds, StoryProblem, type Card, type Chapter, type Cue, type Line, type Material, type Narration, type Outline, type Shot, type Spoken, type StoryOptions, type YouTubeProject } from './contracts';
import { createTeller, dice, estimate, kills as killsInWords, NOTHING, type Group, type Told } from './phrases';
import { titleFor } from './texts';
import { layOutWhole, outlineWhole } from './whole';

/**
 * What is told and shown, and when. Two steps with the same machinery: `outlineStory` chooses the fights and the phrases with
 * guessed lengths of speech, `layOut` puts everything to its second when the real lengths are known.
 *
 * The video is a row of fights. Between two of them lies calm footage of the recordings, exactly as much as the phrases there need:
 * the voice never hurries and never talks over a kill, and a way nobody has anything to say about is cut out.
 */

/** Seconds that belong to the sound of the game before a kill and before a knock, from a result to the first word, and between two phrases. */
const QUIET = 2, HUSH = 1.2, AFTER = .35, PAUSE = .4;
/** The picture of a fight: at least and at most this long before its first result, and so long after the last one. */
const LEAD = 3.2, LONGEST = 7, TAIL = 1.25;
/** The share of the time with speech that sounds like a story and still leaves the game its place. */
const SPEECH = .62;
/** A shorter piece of calm footage would only flicker. */
const PIECE = 1.8;
/** The game shows its line for so long. A shot this close to a result belongs to it. */
const LINE = 3.3, MOMENT = .65;
/** Two fights of one place with less between them stay one picture: leaving out a second is only a jump. */
const JOIN = 1.5;
/** The game under slow motion, and under a picture that is held or hurried. */
const SLOWED = .9, QUIETLY = .25;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** The words before a fight have to be over so long before its first result. */
const silence = (f: { kills: readonly number[]; first: number }) => f.kills[0] - f.first < 2 ? QUIET : HUSH;
const round = (v: number) => Math.round(v * 1e4) / 1e4;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
const length = (list: readonly Range[]) => sum(list.map(r => r.end - r.start));

/* ---- what the recordings contain ---- */

type Fight = {
  key: string; source: number; sourceId: string;
  /** Times of the confirmed eliminations, the only ones that are counted. */
  kills: number[]; knocks: number; /** A knock came first, so the kill finishes it. */ finished: boolean;
  /** The first and the last result, the first shot, and the decisive shot of the last result. */
  first: number; last: number; start: number; action: number; earlier: number;
  /** Seconds from the first shot to the first result when shots were heard, and the silence before. */
  fire: number | null; calm: number;
  /** The cheat is clearly drawn here, so the narrator may talk about it. */
  sight: boolean;
  strength: number;
  /** The share of the results with a shot right at them, and whether the last one has it. Without it the eye sees somebody run while a line says «kill». */
  shots: number; decisive: boolean;
  /** The picture that has to be shown, and how early it could begin. */
  from: number; to: number; floor: number;
  /** The line of the last result is gone. */
  until: number;
};
type Pool = { ids: readonly string[]; fights: Fight[]; /** For every recording: calm stretches, the same with shooting that led to nothing, and with the lines of told results too. */ clean: Range[][]; rough: Range[][]; whole: Range[][]; /** How well a recording fills a wide and sharp picture, 0..1. */ picture: number[]; /** Times of everything that was or may have been a kill of the player. */ perhaps: number[][]; jumps: readonly number[][] };

const carve = (list: readonly Range[], from: number, to: number): Range[] => list.flatMap(r => to <= r.start || from >= r.end ? [r] : [{ start: r.start, end: from }, { start: to, end: r.end }].filter(p => p.end - p.start > .05));

function look({ scan, id, clip, sight }: Material, source: number, wanted: number): { fights: Fight[]; clean: Range[]; rough: Range[]; whole: Range[] } {
  const heard = gunshots(scan.sound), loot = scan.loot ?? [], close = (e: FightEvent) => e.evidence.includes('shots') && e.result - e.action < MOMENT;
  /** Where the line of a result is gone. Behind a cut of the recording there is none. */
  const gone = (e: FightEvent) => Math.min(Math.max(e.end, e.result + LINE) + .1, [...scan.shots].reverse().find(s => e.result >= s.start - .05)?.end ?? Infinity);
  const events = scan.events.filter(e => e.kind !== 'unclear'), moments = clip?.moments;
  const scenes = findScenes({ sourceId: id, duration: scan.duration, events, shots: scan.shots, jumps: scan.jumps, light: scan.light, words: scan.words.times, moments }, { ...DEFAULT_TASTE, minConfidence: .7 });
  const fights = scenes.map((s): Fight => {
    const [head] = s.events, tail = s.events[s.events.length - 1], fire = head.evidence.includes('shots') || head.calm !== undefined ? Math.max(0, s.first - head.start) : null;
    // The fight begins behind a window with loot.
    const floor = loot.reduce((edge, w) => w.end > edge && w.start < s.first - 1 && w.end < s.first - .8 ? w.end : edge, s.first - s.lead), shots = s.events.filter(close).length / s.events.length;
    const seen = s.events.flatMap(e => e.visible ?? []), sure = s.events.filter(confirmed);
    return {
      key: s.key, source, sourceId: id, kills: sure.map(e => e.result), knocks: s.events.filter(e => e.kind === 'knock').length, finished: head.kind === 'knock' && sure.length === 1 && tail.kind === 'elimination',
      first: s.first, last: s.last, start: head.start, action: Math.min(tail.action, s.last), earlier: s.events.length > 1 ? s.events[s.events.length - 2].result : -Infinity,
      fire, calm: head.calm ?? Infinity, sight: sight || (seen.length ? sum(seen) / seen.length >= .7 : !!moments?.some(m => m > s.first - 3 && m < s.last + .6)), strength: s.strength * (heard.length ? .6 + .4 * shots : 1), shots, decisive: close(tail), until: gone(tail),
      from: Math.max(floor, s.first - clamp(wanted + (fire ?? 0), LEAD, LONGEST)), to: s.last + Math.min(s.tail, TAIL), floor,
    };
  });
  // Two fights in a row are one picture: a hole of a frame or two between them would be seen as a jump.
  fights.forEach((f, i) => { if (i && f.from - fights[i - 1].to < .3) f.from = fights[i - 1].to; });
  let clean: Range[] = [];
  for (const s of scan.shots) { const last = clean[clean.length - 1]; if (last && s.start - last.end < .07) last.end = Math.max(last.end, s.end); else clean.push({ start: s.start + .04, end: Math.min(s.end, scan.duration) - .04 }); }
  // Whoever is not counted must not fall in the background: results of others, and results that stand too close to a cut.
  const told = new Set(scenes.flatMap(s => s.events));
  for (const e of events) if (!told.has(e) && e.kind !== 'action') clean = carve(clean, e.own ? Math.min(e.start, e.result - 1.2) : e.result - 1.2, gone(e) + .1);
  for (const w of loot) clean = carve(clean, w.start, w.end);
  scan.light.forEach((level, i) => { if (level < 12) clean = carve(clean, i * LIGHT_STEP, (i + 1) * LIGHT_STEP); });
  // A line on calm footage tells of a kill nobody has seen.
  const whole = clean, rough = [...told].reduce((left, e) => carve(left, e.result - .05, gone(e)), whole);
  clean = rough;
  for (const e of scan.events) if (e.kind === 'action') clean = carve(clean, e.start - .2, e.result + .5); else if (e.kind === 'unclear') clean = carve(clean, e.result - .3, e.end + .3);
  for (const t of heard) clean = carve(clean, t - .5, t + .4);
  return { fights, clean, rough, whole };
}
function gather(material: readonly Material[], wanted: number): Pool {
  const all = material.map((m, i) => look(m, i, clamp(wanted + .7, 1.5, 3)));
  return { ids: material.map(m => m.id), fights: all.flatMap(a => a.fights), clean: all.map(a => a.clean), rough: all.map(a => a.rough), whole: all.map(a => a.whole), picture: material.map(({ scan: { width, height } }) => (width / height >= 1.6 ? 1 : width / height >= 1.4 ? .85 : .6) * (Math.min(width, height) >= 700 ? 1 : .85)), perhaps: material.map(m => m.scan.events.filter(e => e.own && (e.kind === 'elimination' || e.kind === 'unclear')).map(e => e.result)), jumps: material.map(m => m.scan.jumps) };
}

/* ---- calm footage ---- */

type Taken = { pieces: Range[]; rest: Range[] };
/** Footage that ends at `end`, as long as needed and no older than `floor`. Shorter when there is no more. */
function back(list: Range[], end: number, floor: number, need: number): Taken {
  const pieces: Range[] = [];
  let edge = end;
  for (const r of [...list].reverse()) {
    if (need < .05) break;
    const to = Math.min(r.end, edge), low = Math.max(r.start, floor), touching = edge - to < .1;
    if (to - low < (touching ? .1 : PIECE)) continue;
    const from = Math.max(low, to - Math.max(need, touching ? 0 : PIECE));
    pieces.unshift({ start: from, end: touching ? edge : to }); need -= to - from; edge = from;
  }
  return { pieces, rest: pieces.reduce((left, p) => carve(left, p.start, p.end), list) };
}
function ahead(list: Range[], start: number, ceiling: number, need: number): Taken {
  const turned = back(list.map(r => ({ start: -r.end, end: -r.start })).reverse(), -start, -ceiling, need), turn = (rs: Range[]) => rs.map(r => ({ start: -r.end, end: -r.start })).reverse();
  return { pieces: turn(turned.pieces), rest: turn(turned.rest) };
}
/** Any calm footage, in as few pieces as possible. */
function some(list: Range[], need: number): Taken {
  const pieces: Range[] = [];
  let rest = list;
  while (need > .05) {
    const r = [...rest].sort((a, b) => b.end - b.start - a.end + a.start)[0];
    if (!r || r.end - r.start < PIECE) break;
    const take = Math.min(r.end - r.start, Math.max(need, 2)), start = r.start + (r.end - r.start - take) * .4;
    pieces.push({ start, end: start + take }); rest = carve(rest, start, start + take); need -= take;
  }
  return { pieces: pieces.sort((a, b) => a.start - b.start), rest };
}
/** A picture that changes at once just behind the edge of a piece looks like a glitch. The edge steps over it. */
function clearOf(jumps: readonly number[], { start, end }: Range, head: boolean, tail: boolean): Range {
  const near = .3, first = head ? jumps.find(j => j > start && j < start + near) : undefined, last = tail ? [...jumps].reverse().find(j => j > end - near && j <= end) : undefined;
  const range = { start: first === undefined ? start : first + .03, end: last === undefined ? end : last - .04 };
  return range.end - range.start > PIECE - .3 ? range : { start, end };
}

/* ---- phrases and their places ---- */

type Role = 'teaser' | 'open' | 'way' | 'before' | 'after' | 'end';
/** One phrase of the plan. The one with the lowest rank gives way when the footage is too short. */
type Say = Line & { role: Role; rank: number; card?: string; /** The way is shown faster under it. */ fast?: boolean };
type Beat = { fight: string; opening?: { title: string; note?: string }; before: Say[]; after: Say[]; slow: boolean };
type Story = { teaser: Say[]; beats: Beat[]; /** Extra seconds of picture between two fights when nobody talks. */ air: number };
/** Seconds of speech, or nothing when the phrase is not spoken. */
type Voice = (say: Say) => number | undefined;
type Film = Pick<YouTubeProject, 'shots' | 'narration' | 'cards' | 'cues' | 'chapters' | 'outro'> & { seconds: number };

type Window = { lines: Say[]; from: number; until: number; /** No phrase about the enemy after the first shot. */ shooting: number; fastAt?: number; openAt?: number };
/** Every phrase of a window gets its second. Results are named at once, words about the enemy come as late as they may. */
function settle({ lines, from, until, shooting, fastAt, openAt }: Window, voice: Voice): { say: Say; at: number }[] {
  const long = lines.map(l => voice(l)!), latest: number[] = [];
  for (let i = lines.length - 1; i >= 0; i--) latest[i] = Math.min((lines[i].role === 'before' ? Math.min(until, shooting) : until) - long[i], i + 1 < lines.length ? latest[i + 1] - PAUSE - long[i] : Infinity);
  let free = from;
  return lines.flatMap((say, i) => {
    const early = Math.max(free, say.fast && fastAt !== undefined ? fastAt + .1 : 0, say.role === 'open' && openAt !== undefined ? openAt : 0), slack = latest[i] - early;
    // The footage found for a phrase may be that much too short.
    if (slack < -.07) return [];
    const at = say.role === 'before' ? latest[i] : early + (say.role === 'way' && !say.fast || say.role === 'end' ? Math.min(.7, Math.max(0, slack) * .4) : 0);
    free = at + long[i] + PAUSE;
    return [{ say, at }];
  });
}

/* ---- the film ---- */

type Core = { shots: Omit<Shot, 'id'>[]; /** Seconds from its beginning to a moment of the recording. */ at: (time: number) => number; seconds: number };
function core(f: Fight, from: number, slow: boolean): Core {
  const still = { start: Math.max(f.action - .2, f.earlier + .15, from + .5), end: Math.min(f.action + .3, f.to - .2) }, base = { sourceId: f.sourceId, sound: 1 };
  const parts: Omit<Shot, 'id'>[] = !slow || still.end - still.start < .3 ? [{ ...base, from, to: f.to, speed: 1 }] : [
    { ...base, from, to: still.start, speed: 1 },
    { ...base, from: still.start, to: still.end, speed: .5, sound: SLOWED, zoom: { from: 1, to: 1.06, x: .5, y: .5 } },
    { ...base, from: still.end, to: f.to, speed: 1, zoom: { from: 1.06, to: 1, x: .5, y: .5 } },
  ];
  const at = (time: number) => sum(parts.map(p => clamp(time - p.from, 0, p.to - p.from) / p.speed));
  return { shots: parts, at, seconds: at(f.to) };
}

/** The first seconds of the video: the best fight from a moment before its first shot, stopped before anything is decided. Nothing when there is too little of it. */
function glimpse(f: Fight, wanted = 0): Range | null {
  const end = (f.first === f.last ? f.action : f.first) - .3, start = Math.max(f.floor, end - Math.max(clamp(end - f.start + 1.5, 2.6, 6), Math.min(wanted, 7)));
  return end - start > .8 ? { start, end } : null;
}

type Way = { lines: Say[]; after: Range[]; /** The rest of the picture before the next chapter. */ left?: { source: number; range: Range }[]; other: { source: number; range: Range }[]; fast?: Range & { speed: number }; approach: Range[] };
const NOWAY: Way = { lines: [], after: [], other: [], approach: [] };

function compose(story: Story, pool: Pool, options: StoryOptions, voice: Voice): Film {
  const by = new Map(pool.fights.map(f => [f.key, f])), beats = story.beats.map(b => ({ ...b, fight: by.get(b.fight)! })), chosen = new Set(story.beats.map(b => b.fight)), n = beats.length, final = beats[n - 1].fight;
  const cores = beats.map(b => core(b.fight, b.fight.from, b.slow));
  // A kill that is not told must not fall in the background. A knock may, when there is nothing calmer.
  const reserve = (lists: readonly Range[][], calm: boolean) => lists.map((list, source) => pool.fights.reduce((left, f) => f.source !== source ? left : chosen.has(f.key) ? carve(left, f.from, f.to) : calm || f.kills.length || !f.knocks ? carve(left, Math.min(f.start, f.first - 1.5), f.to + .5) : left, list as Range[]));
  let stock = [reserve(pool.clean, true), reserve(pool.rough, false)];
  const spoken = (lines: readonly Say[]) => lines.filter(l => voice(l) !== undefined);
  /** What is left of some footage when its edges have stepped over the jumps of the picture. */
  const seen = (source: number, list: readonly Range[]) => length(list.map(r => clearOf(pool.jumps[source], r, true, true)));
  /** Calm footage first, footage with shooting in it only when there is not enough. */
  const either = (source: number, need: number, take: (list: Range[], need: number) => Taken, kinds: readonly number[] = [0, 1]): Range[] => {
    for (const kind of kinds) {
      let { pieces } = take(stock[kind][source], need);
      const lost = length(pieces) - seen(source, pieces);
      if (lost > .02) ({ pieces } = take(stock[kind][source], need + lost + .05));
      if (kind === kinds[kinds.length - 1] || seen(source, pieces) > need - .05) { stock = stock.map(lists => lists.map((list, s) => s === source ? pieces.reduce((left, p) => carve(left, p.start, p.end), list) : list)); return pieces; }
    }
    return [];
  };
  const long = (source: number, way: Omit<Way, 'lines'>) => seen(source, way.after) + seen(source, way.approach) + sum(way.other.map(o => seen(o.source, [o.range]))) + (way.fast ? (way.fast.end - way.fast.start) / way.fast.speed : 0);
  /** Finds the picture for the phrases of one place. When it is too short the least important phrase goes, and it is tried again. */
  const find = (source: number, lines: Say[], wanted: (lines: Say[]) => number, attempt: (need: number, lines: Say[]) => Omit<Way, 'lines'> | null): Way => {
    for (let left = lines; ; left = left.filter(l => l !== left.reduce((a, b) => b.rank < a.rank ? b : a))) {
      const before = stock, need = Math.max(0, wanted(left)), way = attempt(need, left);
      if (way && (!left.length || long(source, way) > need - .06)) return { ...way, lines: left };
      if (!left.length) return NOWAY;
      stock = before;
    }
  };
  const talk = (lines: readonly Say[]) => sum(lines.map(l => voice(l)!)) + PAUSE * Math.max(0, lines.length - 1);
  const opens = (i: number) => i === n || !!beats[i].opening;
  /** Calm footage from another place of the recording, and with `everywhere` of any recording. Ways between two fights of a chapter stay where they are, unless the greeting has nothing else. */
  const elsewhere = (source: number, need: number, everywhere: boolean, greeting = false): Way['other'] => {
    const found: Way['other'] = [], own = (list: Range[], s: number) => beats.reduce((left, b, i) => i && !opens(i) && b.fight.source === s ? carve(left, beats[i - 1].fight.to, b.fight.from) : left, list);
    // Calm footage of any recording before shooting that nobody explains.
    for (const kind of [0, 1]) for (const s of [source, ...everywhere ? stock[0].map((_, i) => i).filter(i => i !== source) : []]) { const left = need - sum(found.map(o => seen(o.source, [o.range]))); if (left < .06) return found; for (const range of either(s, left, (list, more) => some(own(list, s), more), [kind])) found.push({ source: s, range }); }
    const left = need - sum(found.map(o => seen(o.source, [o.range])));
    if (greeting && left > .06) for (const range of either(source, left, some, [0])) found.push({ source, range });
    return found;
  };
  /** Up to the neighbouring fight and not beyond it: older pictures would look like a mistake. */
  const reach = (f: Fight, way: 1 | -1) => beats.reduce((edge, { fight: o }) => o === f || o.source !== f.source ? edge : way > 0 ? o.from >= f.to ? Math.min(edge, o.from) : edge : o.to <= f.from ? Math.max(edge, o.to) : edge, way > 0 ? f.to + 40 : f.from - 40);
  /** Footage behind a fight. While its line still stands there the picture may only go on, so that piece is taken from nowhere else. */
  const behind = (f: Fight, ceiling: number) => (list: Range[], need: number): Taken => {
    const next = Math.min(ceiling, f.until, ...pool.fights.filter(o => o.source === f.source && o.from >= f.to - .01 && o !== f).map(o => Math.max(f.to, Math.min(o.from, o.first - 1.5))));
    const line = pool.whole[f.source].flatMap(r => r.start <= f.to + .05 && r.end > f.to ? [{ start: f.to, end: Math.min(r.end, next) }] : []).find(r => r.end - r.start > .1), all: Range[] = [];
    for (const r of line ? [...carve(list, line.start, line.end), line].sort((a, b) => a.start - b.start) : list) { const last = all[all.length - 1]; if (last && r.start - last.end < .06) last.end = Math.max(last.end, r.end); else all.push({ ...r }); }
    return ahead(all, f.to, ceiling, need);
  };
  /** How much of a fight may lie under the last phrase before it. */
  const cover = (i: number, lines: readonly Say[]) => { const f = beats[i].fight, quiet = cores[i].at(f.first) - silence(f); return lines[lines.length - 1]?.role === 'before' ? Math.min(quiet, cores[i].at(f.start) + .1) : quiet; };
  const rest = (i: number) => cores[i].seconds - cores[i].at(beats[i].fight.last);
  /** The picture after the last fight. The game goes on under the last words and the invitation. */
  const leave = (): Way => find(final.source, spoken(beats[n - 1].after), lines => Math.max(lines.length ? AFTER + talk(lines) + 1.1 - rest(n - 1) : 0, options.outro ? options.outro.seconds + 1.2 : 2.5), need => {
    const after = either(final.source, need, behind(final, reach(final, 1)));
    return { after, other: elsewhere(final.source, need - seen(final.source, after), true), approach: [] };
  });
  /** From the last fight of a chapter to the first one of the next. The words about the result may end a moment after the cut. */
  const cross = (i: number): Way => {
    const a = beats[i - 1]?.fight, { fight: b, before } = beats[i], split = (lines: readonly Say[]) => [lines.filter(l => !before.includes(l)), lines.filter(l => before.includes(l))];
    return find(b.source, spoken([...beats[i - 1]?.after ?? [], ...before]), () => 0, (_, lines) => {
      const [first, then] = split(lines), wanted = first.length ? Math.max(0, AFTER + talk(first) + .3 - rest(i - 1)) : 0;
      const after = wanted ? either(a.source, wanted, behind(a, reach(a, 1))) : [], left = a && wanted ? elsewhere(a.source, wanted - seen(a.source, after), false) : [];
      const over = Math.max(0, wanted - .3 - (after.length ? seen(a.source, after) : 0) - sum(left.map(o => seen(o.source, [o.range])))), need = Math.max(then.length || over ? (over ? over + PAUSE : .3) + talk(then) - cover(i, then) : 0, story.air);
      const approach = need ? either(b.source, need, (list, more) => back(list, b.from, reach(b, -1), more)) : [], other = elsewhere(b.source, need - seen(b.source, approach), i === n - 1 || !i, !i);
      return over > 1.3 || lines.length && seen(b.source, approach) + sum(other.map(o => seen(o.source, [o.range]))) < need - .06 ? null : { after, left, other, approach };
    });
  };
  /** The way between two fights of one chapter. */
  const pass = (i: number): Way => {
    const a = beats[i - 1].fight, b = beats[i].fight, said = spoken([...beats[i - 1].after, ...beats[i].before]);
    return find(b.source, said, lines => Math.max(lines.length ? AFTER + talk(lines) - rest(i - 1) - cover(i, lines) : 0, Math.min(story.air, Math.max(0, b.from - a.to))), (need, lines) => {
      const gap = b.from - a.to, between = pool.fights.some(o => o.source === a.source && o !== a && o !== b && o.last > a.to && o.first < b.from), quick = lines.findIndex(l => l.fast);
      if (gap > .02 && gap < JOIN && !between && length(pool.whole[a.source].map(r => ({ start: Math.max(r.start, a.to), end: Math.min(r.end, b.from) })).filter(r => r.end > r.start)) > gap - .05) return { after: [], other: [], approach: [{ start: a.to, end: b.from }] };
      if (quick >= 0) {
        const long = voice(lines[quick])! + .5, before = lines.slice(0, quick), then = lines.slice(quick + 1);
        const approach = either(b.source, Math.max(1.6, talk(then) + PAUSE - cover(i, then)), (list, more) => back(list, b.from, a.to, more)), start = approach[0]?.start ?? b.from;
        const after = either(a.source, Math.max(0, AFTER + talk(before) + .3 - rest(i - 1)), behind(a, start)), edge = after[after.length - 1]?.end ?? a.to;
        // Hurried is only what is surely calm: no shot, no change of the picture, nothing unclear.
        const room = pool.jumps[b.source].reduce((left, j) => carve(left, j - .1, j + .1), stock[0][b.source]).map(r => ({ start: Math.max(r.start, edge), end: Math.min(r.end, start) })).filter(r => r.end - r.start > long * 1.7).pop();
        if (!room) return null;
        const speed = clamp((room.end - room.start) / long, 1.7, 3), fast = { start: room.end - long * speed, end: room.end, speed };
        stock = stock.map(lists => lists.map((list, s) => s === b.source ? carve(list, fast.start, fast.end) : list));
        return { after, other: [], fast, approach };
      }
      const whole = stock[1][b.source].map(r => ({ start: Math.max(r.start, a.to), end: Math.min(r.end, b.from) })).filter(r => r.end - r.start > .1);
      // Leaving out one second of a way is only a jump. It is shown whole.
      if (need && b.from - a.to < need + .9 && length(whole) > b.from - a.to - .2) return { after: [], other: [], approach: either(b.source, b.from - a.to, list => back(list, b.from, a.to, b.from - a.to)) };
      const approach = need ? either(b.source, need < 2 * PIECE ? need : Math.max(PIECE, need * .55), (list, more) => back(list, b.from, a.to, more)) : [];
      let short = need - seen(b.source, approach);
      const after = short > .05 ? either(a.source, short, behind(a, approach[0]?.start ?? b.from)) : [];
      short -= seen(a.source, after);
      const more = short > .05 ? either(b.source, short, (list, more) => back(list, approach[0]?.start ?? b.from, after[after.length - 1]?.end ?? a.to, more)) : [];
      return { after, other: [], approach: [...more, ...approach] };
    });
  };
  // The ending, the greeting and the way to the best fight need calm pictures most, so they choose first.
  const ending = leave(), ways: Way[] = [cross(0)];
  for (let i = n - 1; i > 0; i--) if (opens(i)) ways[i] = cross(i);
  for (let i = 1; i < n; i++) if (!opens(i)) ways[i] = pass(i);

  const shots: Shot[] = [], cues: Cue[] = [], cards: Card[] = [], chapters: Chapter[] = [], windows: Window[] = [], results: number[] = [];
  let time = 0;
  const add = (shot: Omit<Shot, 'id'>) => {
    const last = shots[shots.length - 1], plain = (s: Omit<Shot, 'id'>) => s.speed === 1 && s.hold === undefined && !s.zoom;
    time += shotSeconds(shot);
    if (last && plain(last) && plain(shot) && last.sourceId === shot.sourceId && Math.abs(last.to - shot.from) < 1e-6 && last.sound === shot.sound) { last.to = shot.to; return; }
    shots.push({ id: `shot-${shots.length + 1}`, ...shot });
  };
  const walk = (source: number, ranges: readonly Range[], next?: number, previous?: number) => ranges.forEach((r, i) => {
    const joined = (a: number | undefined, b: number | undefined) => a !== undefined && b !== undefined && Math.abs(a - b) < 1e-6, { start, end } = clearOf(pool.jumps[source], r, !joined(i ? ranges[i - 1].end : previous, r.start), !joined(ranges[i + 1]?.start ?? next, r.end));
    add({ sourceId: pool.ids[source], from: start, to: end, speed: 1, sound: 1 });
  });

  // The beginning of the best fight, stopped before anything is decided.
  const promise = spoken(story.teaser)[0], asked = promise ? voice(promise)! + .7 : 0, first8 = glimpse(final, asked - .7);
  if (first8) {
    const { start, end } = first8;
    add({ sourceId: final.sourceId, from: start, to: end, speed: 1, sound: 1 });
    add({ sourceId: final.sourceId, from: end, to: end, speed: 1, hold: clamp(asked + .3 - (end - start), .7, 1), sound: QUIETLY, zoom: { from: 1, to: 1.05, x: .5, y: .5 } });
    if (promise) windows.push({ lines: [promise], from: .4, until: time - .05, shooting: Infinity });
  }
  const teased = time;
  let last = 0;
  beats.forEach((beat, i) => {
    const f = beat.fight, way = ways[i], before = beats[i - 1]?.fight;
    if (beat.opening && before) walk(before.source, way.after, undefined, before.to);
    for (const o of way.left ?? []) walk(o.source, [o.range]);
    const openAt = beat.opening ? time + .3 : undefined;
    if (beat.opening) {
      if (time) cues.push({ kind: 'whoosh', at: time, gain: .8 });
      chapters.push({ at: i ? time : 0, title: beat.opening.title });
      cards.push({ kind: 'chapter', at: time + .3, seconds: 2.8, text: beat.opening.title, ...(beat.opening.note ? { note: beat.opening.note } : {}) });
    }
    if (!beat.opening) walk(f.source, way.after, way.fast?.start ?? way.approach[0]?.start ?? f.from, before.to);
    for (const o of way.other) walk(o.source, [o.range]);
    const fastAt = way.fast ? time : undefined;
    if (way.fast) { cues.push({ kind: 'whoosh', at: time, gain: .5 }); add({ sourceId: f.sourceId, from: way.fast.start, to: way.fast.end, speed: way.fast.speed, sound: QUIETLY }); }
    walk(f.source, way.approach, f.from, way.fast?.end ?? way.after[way.after.length - 1]?.end ?? before?.to);
    const begin = time, { at, shots: parts } = cores[i];
    windows.push({ lines: way.lines, from: before ? last + AFTER : teased + .3, until: begin + at(f.first) - silence(f), shooting: begin + at(f.start) + .15, fastAt, openAt });
    for (const part of parts) { if (part.speed < 1) cues.push({ kind: 'hit', at: time, gain: .8 }); add(part); }
    last = begin + at(f.last);
    results.push(begin + at(f.first), last);
  });
  walk(final.source, ending.after, undefined, final.to);
  for (const o of ending.other) walk(o.source, [o.range]);
  windows.push({ lines: ending.lines, from: last + AFTER, until: time - .5, shooting: Infinity });

  // Every counted elimination is written on the piece that shows it. The teaser counts nothing.
  const first = shots.findIndex((_, i) => sum(shots.slice(0, i).map(shotSeconds)) >= teased - 1e-6), all = beats.flatMap(b => b.fight.kills.map(kill => ({ kill, source: b.fight.sourceId })));
  shots.forEach((shot, i) => { const own = i < first || shot.hold !== undefined ? [] : all.filter(k => k.source === shot.sourceId && k.kill >= shot.from && k.kill < shot.to).map(k => k.kill); if (own.length) shot.kills = own; });

  const placed = windows.flatMap(w => settle(w, voice)).sort((a, b) => a.at - b.at);
  const narration: Narration[] = placed.map(({ say, at }) => ({ id: say.id, spoken: say.spoken, shown: say.shown, style: say.style, at: round(at), seconds: voice(say)! }));
  // Without a voice the words stand where the phrase would have been.
  const words = options.narrator ? placed : beats.flatMap((beat, i) => [...beat.before.filter(say => i || say.role !== 'open').map(say => ({ say, at: results[i * 2] - LEAD + .3 })), ...beat.after.map((say, k) => ({ say, at: results[i * 2 + 1] + .3 + k * 2.2 }))]).concat(story.teaser.map(say => ({ say, at: .6 }))).sort((a, b) => a.at - b.at);
  let shown = -Infinity;
  for (const { say, at } of words) {
    if (!say.card) continue;
    const seconds = clamp(.5 + say.card.length * .045, .9, 1.5), begin = at + .1;
    if (begin < shown + 7 || begin + seconds > time - .2 || cards.some(c => c.kind === 'chapter' && begin < c.at + c.seconds && begin + seconds > c.at) || results.some(r => r > begin && r < begin + seconds + .4)) continue;
    cards.push({ kind: 'accent', at: round(begin), seconds: round(seconds), text: say.card }); cues.push({ kind: 'pop', at: round(begin), gain: .7 });
    shown = begin;
  }
  const bye = placed[placed.length - 1], outro = options.outro && { ...options.outro, seconds: round(Math.min(MAX_OUTRO, time - .5, Math.max(options.outro.seconds, bye?.say.role === 'end' ? time - bye.at + .2 : 0))) };
  return { shots, narration, cards: cards.sort((a, b) => a.at - b.at), cues: cues.sort((a, b) => a.at - b.at), chapters, outro, seconds: time };
}

/* ---- the story ---- */

const TITLES = {
  first: ['Первые знакомства', 'Заходим в метро', 'Первые соседи', 'Начинаем'],
  next: ['Новые соседи', 'Другая станция', 'Следующая остановка', 'Новая компания', 'Пересадка', 'Другая ветка', 'План тот же', 'Снова в тоннель', 'Дальше по линии'],
  more: ['Едем дальше', 'Без передышки', 'Снова шумно', 'Второе дыхание', 'Домой пока рано', 'Счёт растёт', 'Соседи не кончаются', 'Тише не стало', 'Ещё немного', 'Не расслабляемся', 'Глубже в метро', 'Дальше по тоннелю', 'Следующий круг', 'Дверь за дверью', 'Скучать некогда'],
  final: ['Главный бой', 'Тот самый бой', 'Лучший бой'],
} as const;
/** This one needs a beginning of the video that has shown it. */
const PROMISED = 'Тот самый бой';
const shuffled = <T,>(list: readonly T[], random: () => number): T[] => { const all = [...list]; for (let i = all.length - 1; i > 0; i--) { const k = Math.floor(random() * (i + 1)); [all[i], all[k]] = [all[k], all[i]]; } return all; };

/** Fights in the order they are told, cut into chapters. The strongest one is the last. */
function chaptersOf(fights: readonly Fight[], final: Fight, order: readonly number[]): Fight[][] {
  const others = fights.filter(f => f !== final), used = order.filter(s => others.some(f => f.source === s)).sort((a, b) => Number(a === final.source) - Number(b === final.source));
  return [...used.flatMap(source => {
    const own = others.filter(f => f.source === source).sort((a, b) => a.first - b.first), parts = own.length < (used.length > 1 ? 9 : 4) ? 1 : Math.max(2, Math.round(own.length / Math.max(6, others.length / 8)));
    // A chapter ends where the way to the next fight is long, not between two shots of one duel.
    const way = (i: number) => own[i].first - own[i - 1].last, edges = Array.from({ length: parts + 1 }, (_, i) => { const even = Math.round(own.length * i / parts); return i && i < parts ? [even, even - 1, even + 1].filter(e => e > 1 && e < own.length - 1).reduce((a, b) => way(b) > way(a) + 2 ? b : a, even) : even; });
    return edges.slice(1).map((end, i) => own.slice(edges[i], end));
  }), [final]];
}

/** The words for a row of fights. `fill` is the share of the ways that get a story of their own. */
function tell(chapters: readonly Fight[][], pool: Pool, recordings: number, options: StoryOptions, seed: number, fill: number, air: number): Story {
  const teller = createTeller(seed, { cards: !options.narrator, counter: options.counter }), random = dice(seed ^ 0x5bd1e995), row = chapters.flat(), final = row[row.length - 1], all = sum(row.map(f => f.kills.length)), sights = row.filter(f => f.sight).length;
  const titles = Object.fromEntries(Object.entries(TITLES).map(([kind, list]) => [kind, shuffled(list, random)])) as Record<keyof typeof TITLES, string[]>, shown = glimpse(final);
  if (!shown) titles.final = titles.final.filter(t => t !== PROMISED);
  const say = (role: Role, rank: number, groups: readonly Group[], told: Partial<Told> = {}, room = Infinity, extra: Partial<Say> = {}): Say[] => {
    const line = teller.say(groups, { ...NOTHING, all, recordings, ...told }, room);
    return line ? [{ ...line, role, rank, ...extra }] : [];
  };
  const ways = row.map((f, i) => { const before = row[i - 1]; return before && before.source === f.source && before.to <= f.from ? f.from - before.to : 0; });
  // How many stories are told on the way depends on how long the video should be. The longest ways come first; at the start of a chapter calm footage of the whole recording can be used.
  const starts = new Set<Fight>(chapters.map(c => c[0])), able = [0, 1, 2].flatMap(round => row.map((f, i) => ({ i, way: starts.has(f) ? i ? 33 : 0 : ways[i] })).filter(w => w.way > [5, 14, 32][round]).sort((a, b) => b.way - a.way || a.i - b.i));
  const stories = able.slice(0, Math.round(fill * able.length));
  const teaser = shown ? say('teaser', 6, final.sight ? ['teaser', 'teaserSight'] : ['teaser'], {}, Math.min(clamp(shown.end - shown.start, 3.2, 6), shown.end - final.floor) + .5) : [];
  // Slow motion shows a shot that decides something: in the best fight and in one more for every three minutes.
  const slowed = new Set([...final.decisive ? [final] : [], ...row.filter(f => f !== final && f.kills.length && f.decisive).sort((a, b) => b.strength - a.strength).slice(0, Math.max(1, Math.floor(options.length / 180)))]);
  const beats: Beat[] = [];
  let total = 0, unsaid: Fight[] = [], counted = 0, seenLast = false, faster = false;
  /** When a way of naming a result was used last: numbers and speed are fun once in a while, not every time. */
  const named = new Map<Group, number>(), rarely = (group: Group, i: number, times = 1): Group[] => i - (named.get(group) ?? -9) < 4 ? [] : Array<Group>(times).fill(group);
  row.forEach((f, i) => {
    const before = row[i - 1], start = starts.has(f), chapter = chapters.findIndex(c => c[0] === f), ending = i === row.length - 1, next = row[i + 1];
    /** Seconds for words between the last result and this fight when nothing but the way itself can be shown. */
    let room = start || !before ? Infinity : before.to - before.last - AFTER + ways[i] + f.first - f.from - silence(f) - (beats[i - 1].after.length ? sum(beats[i - 1].after.map(l => estimate(l.spoken) + PAUSE)) : 0);
    const lines: Say[] = [], put = (more: Say[]) => { for (const l of more) { lines.push(l); room -= estimate(l.spoken) + PAUSE; } };
    const quietStart = f.calm > .8 && f.start > f.from + .4;
    if (!i) put(say('open', 6, [...sights * 2 > row.length ? ['helloSight', 'helloSight'] as const : [], ...recordings > 1 ? ['helloMany', 'helloMany'] as const : [], 'hello']));
    else if (start) put(say('open', ending ? 5 : 4, [ending ? shown ? 'final' : 'finalPlain' : before.source === f.source ? 'more' : 'next']));
    if (options.narrator) {
      for (let k = 0, count = stories.filter(s => s.i === i).length; k < count; k++) {
        const wait = before ? Math.round(f.first - before.last) : 0, long = !start && ways[i] > 14 && !k;
        if (long && !faster && random() < .55) { const between = (list: readonly number[]) => list.some(t => t > before.last + .1 && t < f.first - .1), left = pool.fights.some(o => o.source === f.source && o.kills.length && between([o.first])), line = say('way', 2, wait < 20 || left ? ['fast'] : between(pool.perhaps[f.source]) ? ['skip', 'fast'] : ['dry', 'skip', 'fast'], { wait }, room, { fast: true }); if (line.length) { put(line); faster = true; continue; } }
        faster = false;
        if (total >= 3 && total - counted >= 3 && random() < .75) { counted = total; put(say('way', 2, [...total > 3 ? ['count'] as const : [], ...ending || i - (named.get('left') ?? -9) < 6 ? [] : ['left'] as const], { total, rest: all - total }, room)); if (lines[lines.length - 1]?.id.startsWith('left')) named.set('left', i); continue; }
        const calm = !k && !!before && before.kills.length > 1 && random() < .5;
        put(say('way', calm ? 2 : 1, calm ? ['breath'] : f.sight && random() < .3 ? ['talkSight'] : ['talk'], {}, room));
      }
    }
    const near = !start && !!before && f.first - before.last < 9;
    if (near) { if (random() < .5) put(say('way', 2, ['again'], {}, room)); }
    else if (quietStart && i && random() < (start ? .85 : .8)) { const sight = f.sight && !seenLast; put(say('before', 3, sight ? ['beforeSight', 'beforeSight', 'before'] : ['before'], {}, room)); seenLast = sight; }
    else seenLast = false;

    total += f.kills.length;
    // A kill nobody had time to name is named together with the next one.
    const together = f.kills.length ? [...unsaid, f] : [f], fell = sum(together.map(t => t.kills.length)), head = together.find(t => t.kills.length)?.kills[0] ?? f.first, span = Math.max(1, Math.ceil((f.kills[f.kills.length - 1] ?? f.last) - head - .05)), fire = f.fire === null ? 0 : Math.max(1, Math.round(f.fire));
    // Known for sure only when nothing in between may have been a kill as well.
    const former = before && before.source === f.source && !unsaid.length ? before.kills[before.kills.length - 1] : undefined, gap = former !== undefined && f.kills.length && !pool.perhaps[f.source].some(t => t > former + .1 && t < f.kills[0] - .1) ? Math.round(f.kills[0] - former) : 0;
    const told = { kills: fell, span, knocks: f.knocks, total, fire, gap, down: f.finished ? Math.max(1, Math.round(f.kills[0] - f.first)) : 0 }, space = !next || starts.has(next) ? Infinity : f.to - f.last - AFTER + ways[i + 1] + next.first - next.from - silence(next);
    const groups: Group[] = fell > 2 ? ['many'] : fell === 2 ? span < 2 ? ['two', 'twoFast'] : ['two'] : fell === 1 ? [...f.finished ? ['finish', 'finish', 'finish'] as const : [], ...fire && fire <= 2 && !unsaid.length ? rarely('quick', i) : [], ...fire >= 4 && !unsaid.length ? rarely('slow', i) : [], ...total > 2 ? rarely('nth', i) : [], ...gap >= 10 ? rarely('gap', i, 2) : [], 'one', 'one'] : f.knocks > 1 ? ['knocks'] : f.knocks ? ['knock'] : ['unsure'];
    const after = say('after', 5, groups, told, space);
    if (after.length) named.set(after[0].id.split('-')[0] as Group, i);
    // What is counted fills a longer pause better than another general truth.
    if (options.narrator && after.length && f.kills.length && !ending) {
      const facts = [...gap >= 10 ? rarely('gap', i) : [], ...total > 2 ? rarely('nth', i) : [], ...all - total > 2 && i - (named.get('left') ?? -9) > 6 ? ['left'] as const : []], more = say('after', 2, facts, { ...told, rest: all - total }, Math.min(space, 12) - estimate(after[0].spoken) - PAUSE);
      if (more.length) named.set(more[0].id.split('-')[0] as Group, i);
      after.push(...more);
    }
    // The number is told, so a story on the way does not tell it again.
    if (after.some(l => l.id.startsWith('nth'))) counted = total;
    unsaid = !next || next.source !== f.source || next === final ? [] : !f.kills.length ? unsaid : after.length ? [] : together;
    if (ending) {
      if (all > 1) after.push(...say('end', 5, recordings > 1 ? ['sumMany', 'sum'] : ['sum']));
      if (options.narrator && random() < .7) after.push(...say('end', 1, ['ask']));
      if (options.narrator) after.push(...say('end', 6, [options.outro ? 'byeInvite' : 'bye']));
    }
    const coming = start && !ending ? sum(chapters[chapter].map(c => c.kills.length)) : 0;
    const kind = !i ? 'first' : ending ? 'final' : before.source === f.source ? 'more' : 'next';
    beats.push({ fight: f.key, ...(start ? { opening: { title: titles[kind].shift() ?? `Часть ${chapter + 1}`, ...(coming ? { note: `впереди ${killsInWords(coming)[1]}` } : {}) } } : {}), before: lines, after, slow: slowed.has(f) });
  });
  return { teaser, beats, air };
}

/** One attempt: so many fights with so much between them. */
type Try = { story: Story; film: Film; fights: Fight[] };

export function outlineStory(material: readonly Material[], options: StoryOptions, seed = 1): Outline {
  if (options.whole) return outlineWhole(material, options, seed);
  if (!material.length) throw new StoryProblem('Добавь хотя бы одну запись матча.');
  if (material.length > LIMITS.recordings) throw new StoryProblem(`За один раз можно взять до ${LIMITS.recordings} записей. Убери лишние.`);
  const long = material.find(m => m.scan.duration > LIMITS.recordingSeconds + 1);
  if (long) throw new StoryProblem(`Запись «${long.name}» длиннее ${LIMITS.recordingSeconds / 60} минут. Обрежь её или раздели на части.`);
  const pool = gather(material, options.look), wanted = clamp(options.length, LIMITS.minimum, LIMITS.maximum), voice: Voice = options.narrator ? say => estimate(say.spoken) : () => undefined;
  // A knock alone fills a gap, it does not make a video.
  const value = (f: Fight) => f.strength * (f.kills.length ? 1 : .4), strong = (list: Fight[]) => [...list].sort((a, b) => value(b) - value(a)), sure = strong(pool.fights.filter(f => f.kills.length || f.knocks));
  if (!sure.length) throw new StoryProblem('Не нашлось ни одного подтверждённого килла или нокаута. Нужна запись боя, где видно строчку о килле под прицелом.');
  // The end has to be a kill nobody doubts, with enough picture before it for the teaser.
  const final = sure.reduce((a, b) => { const worth = (f: Fight) => value(f) * pool.picture[f.source] * (.5 + .5 * f.shots) * (f.first - f.floor > 4 ? 1 : f.first - f.floor > 3 ? .8 : .55); return worth(b) > worth(a) ? b : a; });
  // Two results the game showed too briefly may be seen, more of them would only confuse.
  const ranked = [final, ...strong([...sure.filter(f => f !== final), ...strong(pool.fights.filter(f => !sure.includes(f))).slice(0, 2)])];
  // The hello needs a few calm seconds of the recording that begins.
  const order = shuffled(material.map((_, i) => i), dice(seed)).sort((a, b) => Number(length(pool.clean[b]) >= 4) - Number(length(pool.clean[a]) >= 4));
  const attempt = (count: number, fill: number, air: number): Try => {
    const fights = ranked.slice(0, count), story = tell(chaptersOf(fights, final, order), pool, new Set(fights.map(f => f.source)).size, options, seed, fill, air);
    return { story, film: compose(story, pool, options, voice), fights };
  };
  // More fights are not always better: footage packed with them leaves no room to say hello, to tell anything and to say goodbye.
  const total = sum(ranked.map(f => f.kills.length)) || 1, rate = ({ film, fights }: Try) => {
    const said = (group: Group) => Number(film.narration.some(l => l.id.startsWith(group))), full = Math.min(1, film.seconds / wanted), shown = sum(fights.map(f => f.kills.length)) / total;
    return full + 1.2 * shown + (options.narrator ? 1.5 * Math.min(1, sum(film.narration.map(l => l.seconds)) / film.seconds / SPEECH) + .3 * (said('hello') + said('final') + said('sum')) : 0);
  };
  let count = Math.min(ranked.length, Math.ceil(wanted / 3)), best = attempt(count, .4, 0);
  while (count > 1 && best.film.seconds > wanted) { count = Math.max(1, Math.min(count - 1, Math.floor(count * wanted / best.film.seconds) + 1)); best = attempt(count, .4, 0); }
  // What is left of the time goes to the ways between the fights: stories with a narrator, simply more of the game without one.
  for (let left = count, step = Math.max(1, Math.round(count / 10)); left > count * .5; left -= step) for (const more of count > 40 ? [.4, .7, 1] : [.4, .6, .8, 1]) {
    const next = options.narrator ? attempt(left, more, 0) : attempt(left, 0, more * 4);
    if (next.film.seconds <= wanted + 1 && rate(next) > rate(best)) best = next;
  }
  const { story, film, fights } = best, spoken = new Set(film.narration.map(l => l.id)), eliminations = sum(fights.map(f => f.kills.length)), knocks = sum(fights.map(f => f.knocks)), recordings = new Set(fights.map(f => f.source)).size;
  if (film.seconds < LIMITS.minimum) throw new StoryProblem(`Боёв хватает только на ${Math.round(film.seconds)} с видео, а нужно хотя бы ${LIMITS.minimum}. Добавь ещё одну запись или возьми ту, где боёв больше.`);
  // Phrases that found no place are not offered for editing.
  const kept = (list: Say[]) => options.narrator ? list.filter(l => spoken.has(l.id)) : list, told: Story = { ...story, teaser: kept(story.teaser), beats: story.beats.map(b => ({ ...b, before: kept(b.before), after: kept(b.after) })) };
  return {
    title: titleFor({ eliminations, knocks, recordings, sight: fights.filter(f => f.sight).length * 2 >= fights.length }, seed),
    lines: film.narration.map(({ id, spoken, shown, style }) => ({ id, spoken, shown, style })), beats: [told], facts: { eliminations, knocks, recordings, seconds: film.seconds },
  };
}

export function layOut(outline: Outline, material: readonly Material[], spoken: readonly Spoken[], options: StoryOptions): YouTubeProject {
  if (options.whole) return layOutWhole(outline, material, spoken, options);
  const pool = gather(material, options.look), lines = new Map(outline.lines.map(l => [l.id, l])), seconds = new Map(spoken.map(s => [s.id, s.pcm.length / s.rate]));
  // Words the person has written stay as long as possible, and the big words of the old phrase go with it.
  const own = (list: Say[]): Say[] => list.map(say => { const line = lines.get(say.id); return !line || line.spoken === say.spoken && line.shown === say.shown ? say : { ...say, ...line, rank: say.rank + 3, card: undefined }; });
  const [plan] = outline.beats as readonly Story[], known = new Set(pool.fights.map(f => f.key));
  if (!plan || plan.beats.some(b => !known.has(b.fight))) throw new StoryProblem('Записи изменились. Собери план видео заново.');
  let story: Story = { ...plan, teaser: own(plan.teaser), beats: plan.beats.map(b => ({ ...b, before: own(b.before), after: own(b.after) })) };
  const voice: Voice = say => options.narrator && (seconds.get(say.id) ?? 0) > .05 ? seconds.get(say.id) : undefined;
  let film = compose(story, pool, options, voice);
  // Long phrases can make a full video longer than the limit. Stories on the way give way first.
  while (film.seconds > LIMITS.maximum) {
    const extra = story.beats.flatMap(b => [...b.before, ...b.after]).filter(l => voice(l) !== undefined).sort((a, b) => a.rank - b.rank)[0];
    if (!extra) break;
    const without = (list: Say[]) => list.filter(l => l !== extra);
    story = { ...story, beats: story.beats.map(b => ({ ...b, before: without(b.before), after: without(b.after) })) };
    film = compose(story, pool, options, voice);
  }
  const used = new Set(film.shots.map(s => s.sourceId)), scans = material.filter(m => used.has(m.id)).map(m => m.scan), large = scans.filter(s => Math.min(s.width, s.height) >= 900).length * 2 >= scans.length;
  const { seconds: _, ...rest } = film;
  return {
    version: 1, width: large ? 1920 : 1280, height: large ? 1080 : 720, fps: scans.every(s => s.fps > 45) ? 60 : 30, ...rest,
    music: options.music ? { alone: .22, under: .09 } : null, gameUnder: .4, logoOpacity: options.logoOpacity, counter: options.counter, title: outline.title,
  };
}
