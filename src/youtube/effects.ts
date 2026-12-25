/**
 * Montage effects of a long gameplay video: what happens when, and how it looks at a moment. Plain arithmetic, nothing is drawn here.
 *
 *   facts -> planEffects -> cameraAt, gradeAt (the picture), overlaysAt, keyAt (effects-paint.ts draws them), effectCues (effects-sound.ts)
 *
 * Every effect has a reason that is seen or heard: an elimination, a cut into a fight, a long spray, a fail, a loud word. Quiet
 * stretches stay quiet, and the largest moment of the film gets the largest treatment. Times are seconds of the finished film.
 */

export type Point = { x: number; y: number };
export type Span = { from: number; to: number };
export type Area = { left: number; top: number; right: number; bottom: number };
export type Energy = 'calm' | 'normal' | 'max';
export type Facts = {
  seconds: number;
  /** Confirmed eliminations of the player. They are counted, never invented. */
  kills: readonly number[];
  /** The same eliminations by the clock of the recording. A film leaves quiet minutes out, so only this clock tells which ones followed each other. Without it a cut between two of them ends a streak. */
  real?: readonly number[];
  shots?: readonly number[];
  /** Phrases of the narrator. `loud`: shouted, true or .7 and more. */
  speech?: readonly { at: number; seconds: number; loud?: boolean | number }[];
  cuts?: readonly number[];
  /** Cards that already stand on the screen. Two words at once are never read, so no stamp comes near them. */
  words?: readonly { at: number; seconds: number }[];
  /** Where the enemy was at every kill, as shares of the picture. */
  aims?: readonly (Point | null)[];
  /** Stretches in which nothing happens. */
  dull?: readonly Span[];
  fails?: readonly number[];
  /** Wanted eliminations. Without it there is no goal line. */
  goal?: number;
  /** Where the film runs in slow motion. Not given: cinema bars follow the best and the last kill. Given, also empty: they come only there. */
  slow?: readonly Span[];
  /** What stands before the film itself is one scene with its own hits, words and stop. Its eliminations are not counted. `waited`: when the one who was stopped there falls at last. */
  ahead?: { seconds: number; hits: readonly number[]; words: readonly { at: number; seconds: number; text: string; note?: string; big?: boolean }[]; stop?: Span & { hush: boolean }; waited?: number };
  /** Second looks at a kill in slow motion. `still`: from here on the picture stands. */
  replays?: readonly (Span & { speed: number; still?: number })[];
  /** Held pictures in the running film. */
  stills?: readonly Span[];
  /** Where another match begins, and which one. */
  matches?: readonly { at: number; number: number }[];
  /** Stretches in which nobody is fought, for the comic cards. */
  calm?: readonly (Span & { what: 'loot' | 'way' })[];
  /** Things to point at, with the caller's words. */
  marks?: readonly { at: number; seconds?: number; x: number; y: number; /** Radius as a share of the height. */ r?: number; label: string }[];
};
export type Options = { seed: number; energy: Energy };

export type Reason = 'first' | 'plain' | 'step' | 'double' | 'triple' | 'milestone' | 'best' | 'last' | 'fail' | 'spray' | 'cut' | 'word' | 'mark' | 'goal' | 'replay' | 'match' | 'calm' | 'ahead';
export type Look = 'white' | 'gold' | 'fire';
export type Sticker = 'crown' | 'skull' | 'fire';
export type Icon = 'bag' | 'eye' | 'clock' | 'skull';
type Base = { at: number; seconds: number; why: Reason; /** 0..1: how large the moment is. */ power: number; /** The narrator speaks at that moment, so the sound stays far below. */ talk: boolean };
type Kinds = {
  /** Zoom in two steps on the hit, .04 to .12. `soft` leans in slowly. `rise`: seconds of a riser before the hit. */
  punch: { scale: number; x: number; y: number; soft?: boolean; rise?: number };
  /** `amount` as a share of the height, `turn` in radians. */
  shake: { amount: number; turn: number; seed: number };
  flash: { alpha: number };
  streaks: { alpha: number; seed: number };
  /** The word with its paint stays inside `width` and `height`, shares of the frame around x, y. */
  stamp: { text: string; note?: string; look: Look; x: number; y: number; width: number; height: number; turn: number; seed: number };
  ring: { x: number; y: number; r: number; label: string; /** Middle of the label. */ to: Point; seed: number };
  /** `cut` is the moment of the cut, `way` where the picture flies to. */
  whip: { cut: number; way: -1 | 1; shift: number };
  /** `beat`: a heartbeat fits under them. */
  bars: { size: number; beat: boolean };
  /** `hard`: it comes and goes with a cut. */
  grey: { depth: number; sound: 'scratch' | 'drop' | null; hard?: boolean };
  heat: { top: number; /** Seconds until it is at its warmest. */ grow: number };
  /** `joined`: it already stands there from the kill before. */
  goal: { count: number; goal: number; joined: boolean; stays: boolean };
  sticker: { what: Sticker; x: number; y: number; size: number; turn: number };
  /** Right up to the crosshair for less than half a second, and back. */
  close: { scale: number };
  /** Kills in a row. The bar burns down in `burn` seconds, the time in which the next one still counts. */
  combo: { count: number; burn: number; joined: boolean; stays: boolean };
  /** The frame around a second look, with its speed. `still`: seconds from its beginning until the picture stands. */
  replay: { speed: number; still: number };
  /** The still picture becomes a paper cut-out on rays. */
  freeze: { seed: number };
  /** Paint runs over the picture, and behind it another match begins at `cut`. */
  wipe: { cut: number; number: number; seed: number };
  /** `clock`: the time of the film runs under the words. `until`: seconds are counted down to this moment. */
  /** The whole film as one line with a mark for every kill: `marks` and `share` are places on it, `count` of them are behind us. */
  road: { count: number; marks: readonly number[]; share: number; x: number; y: number; width: number; height: number };
  comic: { text: string; icon: Icon; clock?: boolean; until?: number; x: number; y: number; width: number; height: number; turn: number };
};
export type Kind = keyof Kinds;
export type EffectOf<K extends Kind> = { [N in K]: { kind: N } & Base & Kinds[N] }[K];
export type Effect = EffectOf<Kind>;
type Draft = { [K in Kind]: { kind: K } & Omit<Base, 'talk'> & Kinds[K] }[Kind];

/* ---------- small tools ---------- */

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const out3 = (v: number) => 1 - (1 - clamp(v)) ** 3;
const out5 = (v: number) => 1 - (1 - clamp(v)) ** 5;
const in3 = (v: number) => clamp(v) ** 3;
const both3 = (v: number) => { const t = clamp(v); return t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2; };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (v: number, size: number) => Math.round(v / size) * size;
/** Numbers from 0 to 1 that are the same for the same seed. */
export function dice(seed: number): () => number {
  let s = Math.imul(Math.round(seed) | 0, 0x9E3779B1) ^ 0x5BD1E995;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/** Rounding of a time must not push a hit to the next frame. */
const EARLY = 1e-6;
const meets = (a: Span, b: Span) => a.from < b.to && b.from < a.to;
const spanOf = (e: { at: number; seconds: number }): Span => ({ from: e.at, to: e.at + e.seconds });
const inside = (spans: readonly Span[] | undefined, time: number) => !!spans?.some(s => time >= s.from && time < s.to);

/* ---------- what happened ---------- */

/** Eliminations this close belong to one streak. */
export const STREAK_GAP = 4.5;
export type Moment = {
  at: number; /** Place in the given list. */ kill: number; /** How many so far. */ total: number;
  /** Its number in its streak, and how long that streak becomes. */
  streak: number; length: number;
  why: Reason; weight: number; aim: Point | null;
};
/** Every elimination with its importance: what kind of moment it is in the whole film. */
export function momentsOf({ kills, real, cuts, aims, goal, seconds }: Pick<Facts, 'kills' | 'real' | 'cuts' | 'aims' | 'goal' | 'seconds'>): Moment[] {
  const all = kills.map((at, kill) => ({ at, kill, clock: real?.[kill] ?? null, aim: aims?.[kill] ?? null })).filter(k => k.at >= 0 && k.at < seconds).sort((a, b) => a.at - b.at).filter((k, i, list) => !i || k.at - list[i - 1].at > .02);
  const streaks: (typeof all)[] = [];
  const follows = (a: (typeof all)[number], b: (typeof all)[number]) => a.clock !== null && b.clock !== null ? b.clock >= a.clock && b.clock - a.clock <= STREAK_GAP : b.at - a.at <= STREAK_GAP && !cuts?.some(c => c > a.at && c <= b.at);
  all.forEach((k, i) => { if (i && follows(all[i - 1], k)) streaks.at(-1)!.push(k); else streaks.push([k]); });
  // The longest one, then the quickest one, then the later one.
  const quick = (s: typeof all) => s.at(-1)!.at - s[0].at, best = streaks.filter(s => s.length > 1).sort((a, b) => b.length - a.length || quick(a) - quick(b) || b[0].at - a[0].at)[0];
  let total = 0;
  return streaks.flatMap(group => group.map(({ at, kill, aim }, i): Moment => {
    total++;
    const streak = i + 1, end = streak === group.length, last = total === all.length;
    const [why, weight]: [Reason, number] = end && group === best ? ['best', 6] : last ? ['last', 5] : total === 1 ? ['first', 4.5] : end && streak > 2 ? ['triple', 4] : total === goal ? ['milestone', 3.5]
      : end && streak === 2 ? ['double', 3] : streak > 2 ? ['triple', 2.5] : streak === 2 ? ['double', 2.2] : total % 5 === 0 ? ['milestone', 2] : group.length > 1 ? ['step', 1.5] : ['plain', 1];
    return { at, kill, total, streak, length: group.length, why, weight, aim };
  }));
}

const NUMBERS = ['', 'ОДИН', 'ДВА', 'ТРИ', 'ЧЕТЫРЕ', 'ПЯТЬ', 'ШЕСТЬ', 'СЕМЬ', 'ВОСЕМЬ', 'ДЕВЯТЬ', 'ДЕСЯТЬ'], SERIES = ['', '', 'ДВОЙНОЙ', 'ТРОЙНОЙ', 'ЧЕТВЕРНОЙ'];
/** The word for a moment by the true count: a streak by its length so far, a single one by the number of all so far. */
export const stampText = ({ streak, total }: Pick<Moment, 'streak' | 'total'>): string =>
  streak > 1 ? SERIES[streak] ?? `${NUMBERS[streak] ?? streak} ПОДРЯД` : `МИНУС ${NUMBERS[total] ?? total}`;

/* ---------- where words may stand ---------- */

/** What the viewer needs while a fight goes on, as shares of the frame: the crosshair, the notice of a kill, weapons and health. */
export const FIGHT: Readonly<Record<'crosshair' | 'notice' | 'weapons', Area>> = {
  crosshair: { left: .4, right: .6, top: .36, bottom: .62 }, notice: { left: .3, right: .7, top: .62, bottom: .8 }, weapons: { left: .28, right: .72, top: .86, bottom: 1 },
};
const around = ({ x, y }: Point, width: number, height: number): Area => ({ left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 });
const touch = (a: Area, b: Area) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** The part of the frame that an effect hides. Null for those that hide nothing. */
export function areaOf(e: Effect | Draft): Area | null {
  if (e.kind === 'stamp') return around(e, e.width, e.height);
  if (e.kind === 'sticker') return around(e, e.size * .62, e.size * 1.1);
  if (e.kind === 'ring') return around(e.to, LABEL.width, LABEL.height);
  if (e.kind === 'goal' || e.kind === 'combo') return GOAL_SPOT;
  if (e.kind === 'comic' || e.kind === 'road') return around(e, e.width, e.height);
  return null;
}
/** Under the counter of the kills. */
export const GOAL_SPOT: Area = { left: .04, right: .235, top: .185, bottom: .275 };
export const LABEL = { width: .3, height: .1 } as const;
const STAMP_SPOTS = [{ x: .5, y: .215, room: 1 }, { x: .23, y: .37, room: .62 }, { x: .77, y: .37, room: .62 }];
const STICKER_SPOTS = [{ x: .885, y: .47 }, { x: .115, y: .46 }, { x: .875, y: .72 }, { x: .125, y: .68 }];
const seen = (aim: Point): Area => around(aim, .12, .2);
/** A label stands in an upper corner for a target in the middle, and above or below a target at the side: neither the label nor its arrow crosses the crosshair or the goal. */
function labelSpot({ x, y }: Point, goal: boolean): Point {
  if (x > .35 && x < .65) return { x: x > .5 && !goal ? .24 : .76, y: y < .3 ? .47 : .23 };
  const crossed = goal && x < .5, above = y > (crossed ? .58 : .42);
  return { x: x > .5 ? .85 : .15, y: above ? Math.max(crossed ? .34 : .17, y - .32) : Math.min(.8, y + .3) };
}

/* ---------- comic cards ---------- */

/** Every card is true for the picture it stands on: a window with things is open, one opens soon, or nobody is fought. */
const COMICS: Record<'loot' | 'soon' | 'way' | 'any', readonly string[]> = {
  loot: ['ЗАБРАЛ ВСЁ', 'ЭТО ТЕПЕРЬ МОЁ', 'БЕРУ САМОЕ ЖИРНОЕ', 'СПАСИБО ЗА ПОДАРКИ', 'ШОПИНГ НАЧАЛСЯ', 'ВСЁ В СЕМЬЮ'],
  soon: ['ИДУ НА ЗАПАХ ЛУТА', 'ЧУЮ ЖИРНЫЙ ЛУТ', 'СЕЙЧАС БУДЕТ БОГАТО'],
  way: ['КТО СЛЕДУЮЩИЙ?', 'ОХОТА ПРОДОЛЖАЕТСЯ', 'БОГ ВЫШЕЛ ПОГУЛЯТЬ', 'ТИХО. ВСЕ СПРЯТАЛИСЬ', 'Я ТУТ ХОЗЯИН', 'НУ И ГДЕ ВСЕ?'],
  // True at any time, also while somebody shoots and nobody falls.
  any: ['ВСЁ ИДЁТ ПО ПЛАНУ', 'МНЕ ДАЖЕ НЕ СТРАШНО', 'Я НИКУДА НЕ ТОРОПЛЮСЬ', 'ТЕРПЕНИЕ. СЕЙЧАС БУДЕТ', 'ЭТО ДАЖЕ НЕ РАЗМИНКА'],
};
/** The left one stands beside the window of the loot, which the game opens on the right. */
const COMIC_SPOTS = { left: { x: .185, y: .36 }, right: { x: .815, y: .42 } } as const, COMIC = { width: .29, height: .2, seconds: 2.6 } as const;
/** The line of the film stands above the crosshair. Not before so many seconds, and so many between two of them. */
const ROAD = { x: .5, y: .2, width: .5, height: .17, seconds: 4, first: 55, apart: 130 } as const;

/* ---------- the plan ---------- */

const POWER: Record<Energy, number> = { calm: .7, normal: 1, max: 1.2 };
/** These come only with something that happens in the film anyway. */
type Free = 'ring' | 'goal' | 'combo' | 'replay' | 'freeze' | 'wipe';
const FREE: readonly Kind[] = ['ring', 'goal', 'combo', 'replay', 'freeze', 'wipe'];
/** Most in any minute. A large channel keeps far below what is possible. The caller's marks and the goal are not limited: they come only with something new. */
export const PER_MINUTE: Record<Exclude<Kind, Free>, Record<Energy, number>> = {
  punch: { calm: 3, normal: 4, max: 7 }, shake: { calm: 2, normal: 3, max: 5 }, flash: { calm: 1, normal: 2, max: 3 }, streaks: { calm: 0, normal: 2, max: 3 }, stamp: { calm: 2, normal: 3, max: 4 }, sticker: { calm: 1, normal: 1, max: 2 },
  close: { calm: 0, normal: 3, max: 4 }, comic: { calm: 1, normal: 3, max: 3 }, road: { calm: 1, normal: 1, max: 1 },
  whip: { calm: 1, normal: 2, max: 3 }, bars: { calm: 1, normal: 1, max: 2 }, grey: { calm: 1, normal: 1, max: 1 }, heat: { calm: 1, normal: 2, max: 2 },
};
/** Shorter than this an effect looks like a mistake. */
const SHORTEST: Partial<Record<Kind, number>> = { punch: .4, stamp: .7, sticker: .7, goal: .04, bars: .7, grey: .8, ring: .8, heat: .8, close: .3, combo: .25, comic: 1.6, road: 2.4, freeze: .3, replay: 1, wipe: .9 };
/** Two of a kind keep this far apart, counted from the end of the first. */
const APART: Partial<Record<Kind, number>> = { shake: .5, flash: 1, streaks: 1, whip: 6, grey: 12, bars: 12, heat: 1.5, close: 8, comic: 17, road: ROAD.apart, wipe: 1 };
/** What never happens at the same time: two texts, a cheer during a fail, a slide during a hit. */
const RIVALS: Partial<Record<Kind, readonly Kind[]>> = {
  road: ['ring', 'stamp', 'sticker', 'combo', 'comic', 'whip', 'grey', 'bars', 'freeze', 'close', 'streaks', 'flash'],
  comic: ['road', 'ring', 'stamp', 'sticker', 'combo', 'goal', 'whip', 'grey', 'bars', 'freeze', 'close', 'streaks', 'flash'], combo: ['goal', 'comic', 'grey', 'whip'], close: ['punch', 'whip', 'grey', 'comic', 'freeze'], freeze: ['comic', 'whip', 'grey', 'close'],
  ring: ['stamp', 'bars', 'whip', 'streaks'], stamp: ['ring', 'grey', 'whip'], bars: ['ring', 'grey', 'whip'], grey: ['stamp', 'bars', 'flash', 'streaks', 'sticker', 'heat', 'whip', 'punch', 'shake'],
  whip: ['punch', 'shake', 'stamp', 'ring', 'bars', 'grey', 'sticker', 'flash', 'streaks'], flash: ['grey', 'whip'], streaks: ['grey', 'ring', 'whip'], sticker: ['grey', 'whip'], heat: ['grey'], punch: ['grey', 'whip'], shake: ['grey', 'whip'],
};
/** Drawn in this order, from below to above. */
const LAYERS: readonly Kind[] = ['whip', 'punch', 'close', 'shake', 'grey', 'freeze', 'heat', 'streaks', 'flash', 'bars', 'replay', 'goal', 'combo', 'comic', 'road', 'sticker', 'ring', 'stamp', 'wipe'];
/** A second look and the paint between two matches have their seconds for themselves. */
const ALONE: readonly Kind[] = ['replay', 'wipe'];
/** The paint covers the picture so long before and after the cut, and all of it takes that long. */
const WIPE = { before: .36, seconds: 1.16, into: .3, away: .34 } as const;
/** Half of a whip: five frames of a film with thirty. */
const WHIP_HALF = 1 / 6;
/** Shots of one spray, and how long it lasts until the picture gets warm. */
const SPRAY = { gap: .35, seconds: 1.5, shots: 8 };

/** The same facts and the same seed always give the same plan. Sorted by time. */
export function planEffects(facts: Facts, { seed, energy }: Options): Effect[] {
  const { seconds, dull, words = [], speech = [], cuts = [], fails = [], shots = [], goal, ahead } = facts, strength = POWER[energy], plan: Draft[] = [];
  const moments = momentsOf(facts), kills = moments.map(m => m.at), speaks = (from: number, to: number) => speech.some(s => meets(spanOf(s), { from, to }));
  /** Any minute that holds this moment would have more of the kind than it may. */
  const crowded = (kind: Kind, at: number, most: number, same = plan.filter(e => e.kind === kind && e.why !== 'ahead')) => {
    const times = [...same.map(e => e.at), at].sort((a, b) => a - b);
    return most < 1 || times.some((t, i) => i + most < times.length && times[i + most] - t < 60);
  };
  /** Takes an effect when it fits. More important ones were asked first, so a later one gives way or shortens itself. */
  const add = (draft: Draft): boolean => {
    const e = { ...draft, seconds: Math.min(draft.seconds, seconds - draft.at) }, { kind } = e, short = SHORTEST[kind] ?? Math.min(draft.seconds, .1);
    for (const o of plan) if (ALONE.includes(o.kind) && !(o.kind === 'replay' && kind === 'freeze') && meets(spanOf(o), spanOf(e))) { if (e.at >= o.at - .02) return false; e.seconds = o.at - .02 - e.at; }
    if (e.at < 0 || e.seconds < short - EARLY || !FREE.includes(kind) && e.why !== 'ahead' && crowded(kind, e.at, PER_MINUTE[kind as Exclude<Kind, Free>][energy])) return false;
    if (kind === 'stamp' && words.some(w => meets(spanOf(w), spanOf(e)))) return false;
    if (plan.some(o => RIVALS[kind]?.includes(o.kind) && meets(spanOf(o), spanOf(e)))) return false;
    const gap = APART[kind], same = plan.filter(o => o.kind === kind);
    if (gap !== undefined) { if (same.some(o => meets({ from: o.at - gap, to: o.at + o.seconds + gap }, spanOf(e)))) return false; plan.push(e); return true; }
    // The goal line goes on from one kill to the next, the others leave a frame between them.
    const air = kind === 'goal' || kind === 'combo' ? 0 : .02, before = same.filter(o => o.at <= e.at && o.at + o.seconds > e.at - air + EARLY), after = same.filter(o => o.at > e.at).sort((a, b) => a.at - b.at)[0];
    if (before.some(o => e.at - air - o.at < Math.max(short, kind === 'goal' || kind === 'combo' ? 0 : o.seconds * .55))) return false;
    if (after) { e.seconds = Math.min(e.seconds, after.at - air - e.at); if (e.seconds < short) return false; }
    for (const o of before) o.seconds = e.at - air - o.at;
    plan.push(e); return true;
  };

  /* What the film itself does: another match, a second look, a held picture. */
  for (const { at, number } of facts.matches ?? []) if ((kills.find(k => k > at) ?? Infinity) - at > .7) add({ kind: 'wipe', at: at - WIPE.before, seconds: WIPE.seconds, why: 'match', power: .8, cut: at, number, seed: seed + number });
  for (const { from, to, speed, still = to } of facts.replays ?? []) { add({ kind: 'replay', at: from, seconds: to - from, why: 'replay', power: .7, speed, still: still - from }); if (to - still > .1) add({ kind: 'freeze', at: still, seconds: to - still, why: 'replay', power: 1, seed: seed + Math.round(from * 10) }); }
  for (const { from, to } of facts.stills ?? []) add({ kind: 'freeze', at: from, seconds: to - from, why: 'triple', power: .9, seed: seed + Math.round(from * 10) });

  /* What stands before the film is one scene, and nothing else comes near it: so nothing is asked. Every kill hits a little harder than the one before it. */
  if (ahead) {
    const { hits, stop, words: painted } = ahead, base = { why: 'ahead' as const }, scene = (...own: Draft[]) => plan.push(...own);
    hits.forEach((at, i) => {
      const grown = (i + 1) / hits.length, room = Math.min(...[...hits, ahead.seconds].filter(t => t > at)) - at;
      scene({ kind: 'punch', ...base, at, seconds: clamp(room - .1, .3, .6), power: .55 + .4 * grown, scale: clamp((.06 + .05 * grown) * strength, .04, .12), x: .5, y: .5 },
        { kind: 'shake', ...base, at, seconds: .3, power: .8, amount: Math.min(.018, .013 * strength), turn: .005 * strength * (i % 2 ? -1 : 1), seed: seed + 910 + i });
      if (i % 2) scene({ kind: 'streaks', ...base, at, seconds: .4, power: .8, alpha: Math.min(1, .75 * strength), seed: seed + 900 + i });
      if (grown === 1) scene({ kind: 'flash', ...base, at, seconds: .2, power: .4, alpha: Math.min(.5, .4 * strength) });
    });
    if (stop) scene({ kind: 'grey', ...base, at: stop.from, seconds: stop.to - stop.from, power: 1, depth: .94, sound: stop.hush ? 'scratch' : null, hard: true });
    if (stop && !stop.hush) scene({ kind: 'punch', ...base, at: stop.from, seconds: .7, power: 1, scale: .1, x: .5, y: .5 });
    painted.forEach(({ at, seconds: long, text, note, big }, i) => {
      const held = !!stop && at >= stop.from && at < stop.to, struck = hits.some(h => Math.abs(h - at) < .02), box = !big ? { y: note ? .225 : .205, width: .58, height: note ? .26 : .2 } : note ? { y: .43, width: .8, height: .52 } : { y: .3, width: .36, height: .4 };
      scene({ kind: 'stamp', ...base, at, seconds: long, power: big && note ? 1 : struck ? .7 : .75, text, ...(note ? { note } : {}), look: held ? big && note ? 'gold' : 'fire' : struck && i % 2 === 0 ? 'white' : 'gold', x: .5, ...box, turn: big ? -.02 : -.035, seed: seed + 930 + i * 7 });
    });
  }

  /* The caller's own marks, then the fails: a cheer never stands over them. */
  for (const { at, seconds: long = 1.6, x, y, r = .085, label } of facts.marks ?? []) if (label.trim()) add({ kind: 'ring', at, seconds: clamp(long, .8, 4), why: 'mark', power: .5, x: clamp(x, .06, .94), y: clamp(y, .1, .9), r: clamp(r, .04, .2), label: label.trim(), to: labelSpot({ x, y }, !!goal), seed: seed + Math.round(at * 100) });
  [...fails].sort((a, b) => a - b).forEach((at, i) => {
    const next = kills.find(k => k > at) ?? Infinity, long = Math.min(1.5, next - at - .1);
    if (!kills.some(k => k <= at && at - k < .4)) add({ kind: 'grey', at, seconds: long, why: 'fail', power: .6, depth: .92, sound: i % 2 ? 'drop' : 'scratch' });
  });

  /* Eliminations, the most important first. */
  const variants = ['hit', 'zoom', 'lines', 'kick'] as const, turns = dice(seed), plain = new Map<number, (typeof variants)[number]>();
  let before = '';
  for (const m of moments) if (m.why === 'plain') { const others = variants.filter(v => v !== before && (energy !== 'calm' || v !== 'lines')); plain.set(m.at, before = others[Math.floor(turns() * others.length)] as (typeof variants)[number]); }
  const streaksInFilm = moments.filter(m => m.streak === 2).length;
  /** What the opening has promised comes true at this kill. */
  const kept = ({ at, total }: Moment): { text: string; note: string } | null => ahead?.waited !== undefined && Math.abs(at - ahead.waited) < .02 ? { text: 'ДОЖДАЛСЯ', note: 'ТОТ САМЫЙ ТРЕТИЙ' } : ahead && goal && total === goal ? { text: `${goal} ИЗ ${goal}`, note: 'КАНАЛ ОСТАЁТСЯ' } : null;
  const treat = (m: Moment): void => {
    const { at, why, aim, total, streak } = m, own = kept(m), roll = dice(seed * 31 + total), next = kills.find(k => k > at) ?? Infinity, base = { at, why };
    // A zoom that goes to the enemy, but only halfway: the crosshair must not leave the middle.
    const focus = aim ? { x: clamp(mix(.5, aim.x, .6), .3, .7), y: clamp(mix(.5, aim.y, .6), .3, .7) } : { x: .5, y: .5 };
    const punch = (scale: number, long: number, power: number, rise?: number) => add({ kind: 'punch', ...base, seconds: long, power, scale: clamp(scale * strength, .04, .12), ...focus, ...(rise ? { rise } : {}) });
    const shake = (amount: number, long = .28) => add({ kind: 'shake', ...base, seconds: Math.min(.34, long), power: amount / .016, amount: Math.min(.018, amount * strength), turn: amount * strength * .36 * (roll() < .5 ? -1 : 1), seed: seed + total });
    const flash = (alpha: number) => add({ kind: 'flash', ...base, seconds: .2, power: alpha, alpha: Math.min(.5, alpha * strength) });
    const lines = (alpha: number, long: number) => add({ kind: 'streaks', ...base, seconds: long, power: alpha, alpha: Math.min(1, alpha * strength), seed: seed + total });
    const near = () => add({ kind: 'close', ...base, seconds: .44, power: .5, scale: .4 });
    const stamp = (look: Look, long: number, power: number, size: number, note?: string) => {
      // Inside a longer streak the meter counts, the word comes with the last one.
      if (!goal && !own && m.length > 2 && streak < m.length) return false;
      const box = (s: (typeof STAMP_SPOTS)[number]) => ({ width: .46 * size * s.room, height: .19 * size * (s.room < 1 ? .85 : 1) });
      const free = STAMP_SPOTS.find(s => { const { width, height } = box(s), mine = around(s, width, height); return (!aim || !touch(mine, seen(aim))) && !touch(mine, FIGHT.crosshair) && !(goal && touch(mine, GOAL_SPOT)); });
      return !!free && add({ kind: 'stamp', ...base, seconds: long, power, text: own?.text ?? stampText(m), ...(own ?? note ? { note: own?.note ?? note } : {}), look, x: free.x, y: free.y, ...box(free), turn: -(.035 + .03 * roll()), seed: seed + total * 7 });
    };
    const sticker = (what: Sticker, long: number, size: number) => {
      // The meter of a longer streak is enough beside the word.
      if (!goal && m.length > 2) return false;
      const taken = plan.filter(e => e.kind !== 'sticker' && meets(spanOf(e), { from: at, to: at + long })).flatMap(e => areaOf(e) ?? []);
      const free = STICKER_SPOTS.find(s => { const mine = around(s, size * .62, size * 1.1); return !taken.some(t => touch(t, mine)) && !(aim && touch(mine, seen(aim))); });
      return !!free && add({ kind: 'sticker', at: at + .16, seconds: long, why, power: .6, what, ...free, size, turn: (free.x > .5 ? 1 : -1) * (.1 + .08 * roll()) });
    };
    /** The fight is over for a moment: nobody shoots and nobody falls right after it. Only then weapons and health may be hidden. */
    const bars = (long: number) => {
      const slow = facts.slow?.find(s => s.from <= at + .05 && s.to > at + .4), until = facts.slow ? slow ? Math.min(2.4, slow.to - at) : 0 : long;
      const calm = next - at > until + .4 && !shots.some(s => s > at + .3 && s < at + until);
      return until > 0 && calm && add({ kind: 'bars', ...base, seconds: until, power: 1, size: .07, beat: !speaks(at + .3, at + 1.4) });
    };
    // A riser needs silence before the hit, otherwise it only makes the words harder to hear.
    const rise = energy !== 'calm' && at > 2 && !speaks(at - 1.5, at) && !kills.some(k => k < at && at - k < 2) && !inside(dull, at - .1) ? 1.4 : undefined;
    if (own) { punch(.12, 1.7, 1, rise); shake(.016, .34); flash(.4); lines(.85, .5); if (stamp(total === goal ? 'gold' : 'fire', 1.9, 1, 1.15)) sticker(total === goal ? 'crown' : 'skull', 1.5, .2); }
    else if (why === 'best') { punch(.12, 1.7, 1, rise); shake(.016, .34); flash(.4); lines(.85, .5); bars(1.7); if (stamp('fire', 1.5, 1, 1.12, streaksInFilm > 1 ? 'ЛУЧШАЯ СЕРИЯ' : undefined)) sticker('crown', 1.3, .2); else sticker('crown', 1.4, .22); }
    else if (why === 'last') { punch(.11, 1.9, .95, rise); shake(.014, .32); bars(1.9); stamp(streak > 1 ? 'fire' : 'gold', 1.6, .9, 1.05, total > 1 ? streak > 1 ? `ВСЕГО ${total}` : 'ПОСЛЕДНИЙ' : undefined); sticker('skull', 1.4, .2); }
    else if (why === 'first') { punch(.09, 1.3, .8, rise); shake(.012, .3); flash(.34); stamp('white', 1.25, .7, 1); }
    else if (why === 'triple') { const end = streak === m.length; punch(end ? .09 : .07, 1.2, .75); shake(.012, .3); lines(.75, .42); stamp('fire', 1.2, .75, .98); if (end) sticker('fire', 1.15, .18); }
    else if (why === 'double') { punch(.075, 1.1, .6); shake(.01, .28); stamp('gold', 1.1, .6, .92); }
    else if (why === 'milestone') { punch(.065, 1.05, .55); shake(.008, .26); stamp('white', 1.1, .55, .92); if (total === goal) sticker('crown', 1.3, .2); }
    else if (why === 'step') punch(.05, .8, .35);
    else {
      const way = plain.get(at);
      if (way === 'hit') { punch(.06, .95, .45); shake(.008, .24); }
      else if (way === 'zoom') { if (!near()) punch(.07, 1.15, .4); }
      else if (way === 'lines') { punch(.05, .85, .45); lines(.6, .34); }
      else shake(.01, .28);
    }
  };
  const weigh = (m: Moment) => kept(m) ? 7 : m.weight;
  [...moments].sort((a, b) => weigh(b) - weigh(a) || a.at - b.at).forEach(treat);
  // Nobody falls without an answer of the picture.
  for (const { at, why } of moments) if (!plan.some(e => e.kind !== 'goal' && e.kind !== 'wipe' && e.at <= at + .2 && e.at > at - .2)) { if (!add({ kind: 'close', at, seconds: .44, why, power: .5, scale: .4 })) add({ kind: 'punch', at, seconds: .8, why, power: .35, scale: clamp(.055 * strength, .04, .12), x: .5, y: .5 }); }
  /* The meter of kills in a row: for a pair only when no word stands there. A goal line has the same place. */
  if (!goal) moments.forEach((m, i) => {
    const next = moments[i + 1], goes = next?.streak === m.streak + 1;
    if (m.streak > 1 && (m.length > 2 || !plan.some(e => e.kind === 'stamp' && e.at === m.at))) add({ kind: 'combo', at: m.at, seconds: Math.min(STREAK_GAP, (next?.at ?? seconds) - m.at), why: m.why, power: Math.min(1, m.streak / 4), count: m.streak, burn: STREAK_GAP, joined: m.streak > 2, stays: goes && next.at - m.at < STREAK_GAP });
  });

  /* A cut that leads into a fight or out of a quiet stretch, first of all the ones right before a kill. */
  const led = cuts.map(at => ({ at, wait: (kills.find(k => k > at) ?? Infinity) - at, wakes: !!dull?.some(d => Math.abs(d.to - at) < .3) })).filter(c => c.at > .5 && c.at < seconds - .5 && c.wait > .7 && (c.wait < 9 || c.wakes || energy === 'max') && !(inside(dull, c.at - .01) && inside(dull, c.at + .01)));
  led.sort((a, b) => Number(b.wakes) - Number(a.wakes) || a.wait - b.wait || a.at - b.at).forEach(({ at }) => add({ kind: 'whip', at: at - WHIP_HALF, seconds: WHIP_HALF * 2, why: 'cut', power: .5, cut: at, way: dice(seed + Math.round(at * 100))() < .5 ? -1 : 1, shift: .1 * Math.min(1.1, strength) }));

  /* A long spray heats the edge of the picture, and it cools down after the last shot. */
  let start = 0;
  const fired = [...shots].sort((a, b) => a - b);
  fired.forEach((shot, i) => {
    if (i + 1 < fired.length && fired[i + 1] - shot <= SPRAY.gap) return;
    const long = shot - fired[start], many = i - start + 1, at = fired[start] + .3;
    if (long >= SPRAY.seconds && many >= SPRAY.shots && !inside(dull, at)) add({ kind: 'heat', at, seconds: long - .3 + .5, why: 'spray', power: clamp(long / 4), top: Math.min(1, (.45 + .13 * long) * strength), grow: long - .3 });
    start = i + 1;
  });

  /* Little comic cards where nobody is fought. */
  const calm = [...facts.calm ?? []].sort((a, b) => a.from - b.from), deal = dice(seed + 77), hands = { loot: [] as string[], soon: [] as string[], way: [] as string[], any: [] as string[] };
  /** The next card of a kind. It leaves the hand only when it is shown, so nothing comes twice before everything was seen. */
  const next = (hand: keyof typeof hands) => { if (!hands[hand].length) hands[hand] = COMICS[hand].map(text => ({ text, order: deal() })).sort((a, b) => a.order - b.order).map(c => c.text); return hands[hand][0]; };
  const quietAt = (at: number, long: number) => !kills.some(k => k > at - 2.2 && k < at + long + .8) && !words.some(w => meets(spanOf(w), { from: at, to: at + long })) && at > 6;
  const comic = (at: number, text: string, icon: Icon, spot: keyof typeof COMIC_SPOTS, more: { clock?: boolean; until?: number } = {}, long: number = COMIC.seconds) => quietAt(at, long) && add({ kind: 'comic', at, seconds: long, why: 'calm', power: .4, text, icon, ...more, ...COMIC_SPOTS[goal ? 'right' : spot], width: COMIC.width, height: COMIC.height, turn: (spot === 'left' ? -1 : 1) * (.03 + .02 * deal()) });
  const card = (at: number, hand: keyof typeof hands) => { if (comic(at, next(hand), hand === 'way' ? 'eye' : hand === 'any' ? 'skull' : 'bag', hand === 'way' || hand === 'any' ? 'right' : 'left')) hands[hand].shift(); };
  /** How much is behind us and how much is still to come. It wants a few of both, and nobody who has made a bet shows how it ends. */
  const road = (at: number) => { if (goal) return false; const count = kills.filter(k => k <= at).length; return count > 2 && kills.length - count > 2 && at > ROAD.first && quietAt(at, ROAD.seconds) && add({ kind: 'road', at, seconds: ROAD.seconds, why: 'calm', power: .5, count, marks: kills.map(k => k / seconds), share: at / seconds, x: ROAD.x, y: ROAD.y, width: ROAD.width, height: ROAD.height }); };
  let clocks = -Infinity, counts = -Infinity;
  for (const { from, to, what } of calm) {
    if (what === 'loot') { for (let at = from + .7; at < to - 1.5; at += 40) card(at, 'loot'); continue; }
    const chest = calm.find(c => c.what === 'loot' && c.from >= to - .5 && c.from - to < 4), victim = kills.find(k => k > to - 6);
    // The last seconds before a kill are counted down, but the hit itself keeps its surprise.
    if (energy !== 'calm' && victim !== undefined && victim - to < 9 && to - from > 7 && to - counts > 100 && !facts.matches?.some(m => m.at > to - 7 && m.at < victim)) { const at = Math.max(from + 1, victim - 10); if (victim - at > 5 && comic(at, 'ЧЕЙ-ТО КОНЕЦ ЧЕРЕЗ', 'skull', 'right', { until: victim }, Math.min(5, victim - at - 2.2))) counts = at; }
    if (chest && to - from > 5) card(Math.max(from + .6, to - 3.4), 'soon');
    for (let at = from + 2; at < to - 3; at += 21) {
      if (road(at)) continue;
      if (at - clocks > 170 && at > 90 && comic(at, 'БЕЗ ЖАЛОСТИ', 'clock', 'right', { clock: true })) clocks = at; else card(at, 'way');
    }
  }

  // No long stretch without anything, whatever the game does there.
  if (facts.calm) { const busy = plan.filter(e => e.kind !== 'heat').map(spanOf).sort((a, b) => a.from - b.from); let free = 0; for (const { from, to } of [...busy, { from: seconds, to: seconds }]) { for (let at = free + 11; at < from - 8; at += 20) if (!road(at)) card(at, 'any'); free = Math.max(free, to); } }

  /* The picture leans in on a shouted phrase when nothing else happens. */
  let pushes = 0;
  if (energy !== 'calm') for (const { at, seconds: long, loud } of speech) {
    if (!(loud === true || typeof loud === 'number' && loud >= .7) || ahead && at < ahead.seconds || inside(dull, at) || kills.some(k => k > at - 1.5 && k < at + 2.5)) continue;
    if (!crowded('punch', at, energy === 'max' ? 2 : 1, plan.filter(e => e.why === 'word')) && add({ kind: 'punch', at, seconds: clamp(long, .9, 2.2), why: 'word', power: .2, scale: pushes % 2 ? .055 : .045, x: .5, y: .48, soft: true })) pushes++;
  }

  /* The goal: once at the beginning, then whenever it changes. */
  if (goal && goal > 0) {
    const from = (ahead?.seconds ?? 0) + .6;
    if (kills.length && kills[0] > from + 2.4 && !inside(dull, from + .2)) add({ kind: 'goal', at: from, seconds: Math.min(3, kills[0] - from - .2), why: 'goal', power: .3, count: 0, goal, joined: false, stays: false });
    moments.forEach(({ at, total }, i) => {
      const soon = kills[i + 1] !== undefined && kills[i + 1] - at < 2.6, was = i > 0 && at - kills[i - 1] < 2.6;
      add({ kind: 'goal', at, seconds: soon ? kills[i + 1] - at : 2.4, why: 'goal', power: total === goal ? 1 : total * 2 === goal ? .6 : .3, count: total, goal, joined: was, stays: soon });
    });
  }
  return plan.map((e): Effect => ({ ...e, talk: speaks((e.kind === 'whip' ? e.cut : e.at) - .12, (e.kind === 'whip' ? e.cut : e.at) + .55) })).sort((a, b) => a.at - b.at || LAYERS.indexOf(a.kind) - LAYERS.indexOf(b.kind));
}

/* ---------- speed around a kill ---------- */

/** All in seconds of the recording. Pieces never overlap; outside of them the speed is 1. */
export type Rhythm = {
  pace: (Span & { speed: number })[];
  /** Hold the picture at this moment. `kill` is the place in the given list, the label is by the true count. */
  stills: { at: number; seconds: number; kill: number; label: string }[];
  /** The game goes silent here: the hit after it sounds twice as large. */
  hush: Span[];
  /** How much longer the film becomes. */
  added: number;
};
export type RhythmOptions = Options & { /** Length of the recording. */ seconds?: number; shots?: readonly number[] };
/** Slower than half looks like a slide show in a recording of thirty pictures a second. */
const SLOW = .5;
/**
 * Suggested changes of speed: a hurried approach, slow into the hit, back to normal in small steps, and where a still picture fits.
 * Only the moments that carry the film get them: the best streak, the last kill, a still picture for the first one, and with more energy the triples.
 */
export function rhythm(kills: readonly number[], { energy, seconds = Infinity, shots = [] }: RhythmOptions): Rhythm {
  const moments = momentsOf({ kills, seconds }), pace: Rhythm['pace'] = [], stills: Rhythm['stills'] = [], hush: Span[] = [], most = energy === 'calm' ? 40 : energy === 'normal' ? 30 : 20;
  const slowed: number[] = [], held: number[] = [], wanted = moments.filter(m => m.why === 'best' || m.why === 'last' || m.why === 'first' || m.why === 'triple' && m.streak === m.length && energy !== 'calm').sort((a, b) => b.weight - a.weight || a.at - b.at);
  for (const m of wanted) {
    const { at, why } = m, i = moments.indexOf(m), last = moments[i - 1]?.at ?? -Infinity, next = moments[i + 1]?.at ?? Infinity;
    // The first kill stops for a moment, the others slow down: every large moment has its own treatment.
    const slow = (why !== 'first' || moments.length === 1) && next - at > .75 && at - last > .35 && at + .6 <= seconds && slowed.every(s => Math.abs(s - at) >= most);
    if (slow) {
      slowed.push(at);
      const into = at - .22, end = at + (why === 'triple' ? .2 : .32), pieces: Rhythm['pace'] = [];
      // The way to the fight runs faster, but never over a kill or over shots: that is what people came for.
      const until = Math.min(into - .24, fightStart(shots, at) - .15), from = Math.max(0, last + .8, until - 3, ...shots.filter(s => s < until).map(s => s + .3));
      if (until - from >= .9) pieces.push({ from, to: from + .2, speed: 1.3 }, { from: from + .2, to: until - .2, speed: energy === 'max' ? 2.1 : 1.8 }, { from: until - .2, to: until, speed: 1.3 });
      if (into - .24 >= Math.max(0, last + .1)) pieces.push({ from: into - .12, to: into, speed: .75 });
      pieces.push({ from: Math.max(0, into), to: end, speed: SLOW }, { from: end, to: end + .12, speed: .7 }, { from: end + .12, to: end + .26, speed: .85 });
      pace.push(...pieces.filter(p => p.to - p.from > .02));
      if (why === 'best' || why === 'last') hush.push({ from: Math.max(0, into), to: at });
    }
    const still = why !== 'triple' || energy === 'max', hold = why === 'best' ? .7 : why === 'last' ? .8 : .5;
    if (still && next - at > .5 && at + .1 < seconds && held.every(h => Math.abs(h - at) >= most * 1.5)) { held.push(at); stills.push({ at: at + .06, seconds: hold, kill: m.kill, label: stampText(m) }); }
  }
  pace.sort((a, b) => a.from - b.from); stills.sort((a, b) => a.at - b.at); hush.sort((a, b) => a.from - b.from);
  return { pace, stills, hush, added: pace.reduce((sum, p) => sum + (p.to - p.from) * (1 / p.speed - 1), 0) + stills.reduce((sum, s) => sum + s.seconds, 0) };
}
/** Where the shooting that ends in this kill began: shots less than a second apart. Without shots it is the kill itself. */
function fightStart(shots: readonly number[], kill: number): number {
  let from = kill;
  for (const s of shots.filter(s => s <= kill).sort((a, b) => b - a)) { if (from - s > 1) break; from = s; }
  return from;
}
/** A moment of the recording as a moment of the film that follows the rhythm. */
export function retime(time: number, { pace, stills }: Pick<Rhythm, 'pace' | 'stills'>): number {
  let film = time;
  for (const p of pace) film += clamp(time - p.from, 0, p.to - p.from) * (1 / p.speed - 1);
  for (const s of stills) if (time > s.at + EARLY) film += s.seconds;
  return film;
}

/** Where that film runs slowly or stands still, in its own seconds: for `Facts.slow`. */
export function slowParts(rhythm: Pick<Rhythm, 'pace' | 'stills'>): Span[] {
  const parts: Span[] = [];
  for (const { from, to, speed } of rhythm.pace) if (speed < 1) { const last = parts.at(-1), a = retime(from, rhythm), b = retime(to, rhythm); if (last && a - last.to < .01) last.to = b; else parts.push({ from: a, to: b }); }
  return parts;
}

/* ---------- the camera ---------- */

/**
 * Multiply `scale` into the camera; the point x, y (shares of the frame) stays where it is. Then the picture turns around the middle
 * by `turn` (radians) and moves by dx, dy (shares of the width and the height). `smear`: length of the blur along x, a share of the width.
 */
export type ExtraCamera = { scale: number; x: number; y: number; turn: number; dx: number; dy: number; smear: number };
export const NEUTRAL: Readonly<ExtraCamera> = Object.freeze({ scale: 1, x: .5, y: .5, turn: 0, dx: 0, dy: 0, smear: 0 });
/** How much a picture has to grow around x, y so that a turn, a move and a smear show no empty edge. Every corner of the frame is followed back into the picture. */
export function coverScale({ x, y, turn, dx, dy, smear = 0 }: Pick<ExtraCamera, 'x' | 'y' | 'turn' | 'dx' | 'dy'> & { smear?: number }, aspect = 16 / 9): number {
  const c = Math.cos(turn), s = Math.sin(turn);
  let scale = 1;
  for (const cx of [-.5, .5]) for (const cy of [-.5, .5]) for (const blur of smear ? [-smear / 2, smear / 2] : [0]) {
    const px = cx - dx - blur, py = cy - dy, u = c * px + s * py / aspect + .5, v = c * py - s * px * aspect + .5;
    for (const [at, fix] of [[u, x], [v, y]]) scale = Math.max(scale, at > 1 ? (at - fix) / (1 - fix) : at < 0 ? (fix - at) / fix : 1);
  }
  return scale;
}

/** Zoom in two steps: over half of the way on the very frame of the hit, the rest an eighth of a second later, a slow lean while it is held, then softly back. */
function punchShare(age: number, seconds: number, soft?: boolean): number {
  const back = Math.min(soft ? .55 : .42, seconds * .42), away = 1 - both3((age - (seconds - back)) / back);
  if (soft) return both3(age / Math.min(.5, seconds * .35)) * away;
  const first = mix(.34, .56, out3(age / .05)), second = age < .13 ? 0 : age < .21 ? out3((age - .13) / .08) * 1.12 : mix(1.12, 1, both3((age - .21) / .14));
  return (first + (.92 - .56) * second + .08 * clamp((age - .35) / Math.max(.1, seconds - back - .35))) * away;
}
/** A sharp kick on the first frame, then dying away. */
function shakeAt({ amount, turn, seed }: Kinds['shake'], age: number, seconds: number): { dx: number; dy: number; turn: number; room: number } {
  const t = clamp(age / seconds), fade = (1 - t) ** 2.2, roll = dice(seed), side = roll() < .5 ? -1 : 1, late = roll() * .6;
  return { dx: amount * .5625 * .8 * side * Math.sin(2 * Math.PI * 11 * age + .9 + late) * fade, dy: -amount * Math.cos(2 * Math.PI * 14 * age) * fade, turn: turn * Math.cos(2 * Math.PI * 9 * age + late) * fade, room: fade };
}
/** Where the picture is on its way through a cut: it speeds up until the cut, and the next one comes in from the other side and slows down. */
function whipAt({ cut, way, shift }: Kinds['whip'], time: number): { dx: number; smear: number } {
  const u = (time + EARLY - cut) / WHIP_HALF, far = u < 0 ? in3(1 + u) : (1 - clamp(u)) ** 3, fast = u < 0 ? clamp(1 + u) ** 2 : (1 - clamp(u)) ** 2;
  return { dx: way * (u < 0 ? 1 : -1) * shift * far, smear: .17 * shift / .1 * fast };
}

/** Everything that moves the picture at a moment, in one camera. Neutral when nothing happens, and never an empty edge. */
export function cameraAt(effects: readonly Effect[], time: number, aspect = 16 / 9): Readonly<ExtraCamera> {
  let scale = 1, tx = 0, ty = 0, turn = 0, dx = 0, dy = 0, smear = 0, busy = false;
  /** Zooms one after another are again one zoom around a point between them. */
  const zoom = (s: number, x = .5, y = .5) => { scale *= s; tx = tx * s + x * (1 - s); ty = ty * s + y * (1 - s); };
  for (const e of effects) {
    if (e.at > time + 1) break;
    const age = time - e.at + EARLY;
    if (age < 0 || age >= e.seconds) continue;
    if (e.kind === 'punch') { zoom(1 + e.scale * punchShare(age, e.seconds, e.soft), e.x, e.y); busy = true; }
    else if (e.kind === 'shake') { const s = shakeAt(e, age, e.seconds); dx += s.dx; dy += s.dy; turn += s.turn; zoom(1 + s.room * (e.amount * 2.1 + Math.abs(e.turn) * aspect * 1.05)); busy = true; }
    else if (e.kind === 'whip') { const w = whipAt(e, time); dx += w.dx; smear = Math.max(smear, w.smear); zoom(1 + 2 * (Math.abs(w.dx) + w.smear / 2)); busy = true; }
    else if (e.kind === 'close') { const back = Math.min(.13, e.seconds * .35); zoom(1 + e.scale * out5((age + .012) / .07) * (.93 + .07 * age / e.seconds) * (1 - both3((age - e.seconds + back) / back))); busy = true; }
    // A slow push to the crosshair until the picture stands.
    else if (e.kind === 'replay') { zoom(1.02 + .2 * clamp(age / Math.max(.1, e.still)) ** 1.25); busy = true; }
    else if (e.kind === 'grey') { const share = out3(age / .5) * (e.hard ? 1 : 1 - both3((age - e.seconds + .4) / .4)), lean = .011 * share; turn -= lean; zoom(1 + .05 * share * (.7 + .3 * age / e.seconds) + lean * aspect * 1.02); busy = true; }
  }
  if (!busy) return NEUTRAL;
  const x = scale > 1 + 1e-9 ? clamp(tx / (1 - scale), .02, .98) : .5, y = scale > 1 + 1e-9 ? clamp(ty / (1 - scale), .02, .98) : .5;
  return { scale: Math.max(scale, coverScale({ x, y, turn, dx, dy, smear }, aspect)), x, y, turn, dx, dy, smear };
}

/** `grey` 0..1 takes the colour away, `contrast` is a factor, `warmth` -1..1, `dim` 0..1 takes light away. */
export type Grade = { grey: number; contrast: number; warmth: number; dim: number };
export const PLAIN: Readonly<Grade> = Object.freeze({ grey: 0, contrast: 1, warmth: 0, dim: 0 });
/** In quickly, out softly. */
const envelope = (age: number, seconds: number, quick: number, slow: number) => out3(age / quick) * (1 - both3((age - seconds + slow) / slow));
const heatAt = ({ top, grow }: Kinds['heat'], age: number) => top * (age < grow ? (age / grow) ** 1.3 : 1 - out3((age - grow) / .5));
export function gradeAt(effects: readonly Effect[], time: number): Readonly<Grade> {
  let grey = 0, contrast = 1, warmth = 0, dim = 0;
  for (const e of effects) {
    if (e.at > time + 1) break;
    const age = time - e.at + EARLY;
    if (age < 0 || age >= e.seconds) continue;
    if (e.kind === 'grey') { const v = e.hard ? out3(age / .07) : envelope(age, e.seconds, .14, .4); grey = Math.max(grey, e.depth * v); contrast += .14 * v; dim += .16 * v; warmth -= .12 * v; }
    else if (e.kind === 'bars') { const v = envelope(age, e.seconds, .12, .35); contrast += .1 * v; dim += .05 * v; grey = Math.max(grey, .22 * v); }
    else if (e.kind === 'replay') { contrast += .08; grey = Math.max(grey, .2); }
    else if (e.kind === 'heat') warmth += .4 * heatAt(e, age);
    else if (e.kind === 'punch' && e.power >= .75) contrast += .14 * (1 - out3(age / .45));
  }
  const near = (v: number) => step(v, 1 / 128);
  grey = near(clamp(grey)); contrast = near(clamp(contrast, .5, 1.4)); warmth = near(clamp(warmth, -1, 1)); dim = near(clamp(dim, 0, .8));
  return grey || contrast !== 1 || warmth || dim ? { grey, contrast, warmth, dim } : PLAIN;
}

/* ---------- what lies over the picture ---------- */

/** Values are rounded to steps nobody sees, so equal poses give equal pictures and a picture that stands is drawn once. */
export type Overlay = { index: number } & (
  | { kind: 'heat'; alpha: number } | { kind: 'flash'; alpha: number } | { kind: 'streaks'; alpha: number; sheet: number } | { kind: 'bars'; size: number }
  | { kind: 'goal'; alpha: number; away: number; pop: number; fill: number } | { kind: 'sticker'; scale: number; turn: number } | { kind: 'ring'; circle: number; arrow: number; label: number; alpha: number }
  | { kind: 'stamp'; /** How far the paint is drawn, and how far it is gone again. */ paint: number; gone: number; word: number; scale: number; /** A gleam runs over the letters: -1 when there is none. */ gleam: number }
  | { kind: 'freeze'; alpha: number; scale: number; sheet: number } | { kind: 'replay'; show: number; bar: number } | { kind: 'combo'; alpha: number; away: number; pop: number; burn: number }
  | { kind: 'road'; show: number; /** How far the line is drawn. */ grow: number }
  | { kind: 'comic'; scale: number; turn: number; /** Seconds on the card, -1 without. */ count: number } | { kind: 'wipe'; /** Shares of the width: 0 covers the picture. */ x: number; word: number }
);
const near = (v: number) => step(v, 1 / 64), fine = (v: number) => step(v, 1 / 256);
/** A spring that goes a little too far and comes back. */
const spring = (age: number, speed: number, damp: number) => 1 - Math.exp(-damp * age) * Math.cos(speed * age);
/** A word falls on the picture: a third too large, a touch too small, right. */
const landing = (age: number) => age < .085 ? mix(1.34, .965, in3(.35 + .65 * age / .085)) : mix(.965, 1, both3((age - .085) / .11));
function poseOf(e: Effect, index: number, age: number): Overlay | null {
  const left = e.seconds - age;
  switch (e.kind) {
    case 'freeze': return { kind: 'freeze', index, alpha: near(clamp(left / .1)), scale: near(mix(1.16, 1, out5((age + .015) / .16))), sheet: Math.floor(age * 8) % 3 };
    case 'replay': return { kind: 'replay', index, show: near(Math.min(out3((age + .02) / .2), clamp(left / .1))), bar: near(clamp(age / Math.max(.1, e.still))) };
    case 'combo': return { kind: 'combo', index, alpha: near(Math.min(e.joined ? 1 : clamp(age / .08 + .4), e.stays ? 1 : clamp(left / .25))), away: e.joined ? 0 : near(1 - out3(age / .2)), pop: near(age < .4 ? .42 * Math.exp(-age * 9) * Math.cos(age * 15) : 0), burn: near(clamp(1 - age / e.burn)) };
    case 'comic': return { kind: 'comic', index, scale: near(left < .13 ? 1 - in3(1 - left / .13) : clamp(spring(age + .025, 16, 10), 0, 1.2)), turn: near(e.turn + .25 * Math.exp(-age * 12) * Math.sign(e.turn) + .012 * (Math.floor(age / .3) % 2 ? 1 : -1)), count: e.clock ? Math.floor(e.at + age + EARLY) : e.until !== undefined ? Math.ceil(e.until - e.at - age - EARLY) : -1 };
    case 'road': return { kind: 'road', index, show: near(Math.min(out3((age + .02) / .22), clamp(left / .2))), grow: near(both3((age - .1) / .9)) };
    case 'wipe': return { kind: 'wipe', index, x: fine(age < WIPE.into ? -1.36 * (1 - out3(age / WIPE.into)) : left < WIPE.away ? 1.36 * in3(1 - left / WIPE.away) : 0), word: near(left < WIPE.away ? 1 : age < WIPE.into - .06 ? 0 : landing(age - WIPE.into + .06)) };
    case 'heat': return { kind: 'heat', index, alpha: near(heatAt(e, age)) };
    // Never one bright frame: the light sinks over an eighth of a second.
    case 'flash': return { kind: 'flash', index, alpha: near(e.alpha * (1 - age / e.seconds) ** 1.6) };
    case 'streaks': return { kind: 'streaks', index, alpha: near(e.alpha * (age < .04 ? .7 : 1) * clamp(left / (e.seconds * .6)) ** 1.3), sheet: Math.floor(age * 15) % 3 };
    case 'bars': return { kind: 'bars', index, size: fine(e.size * 8 * out5((age + .02) / .24) * (1 - both3(1 - left / .3))) / 8 };
    case 'goal': {
      const alpha = near(Math.min(e.joined ? 1 : clamp(age / .1 + .3), e.stays ? 1 : clamp(left / .22)));
      return { kind: 'goal', index, alpha, away: e.joined ? 0 : near(1 - out3(age / .26)), pop: e.count ? near(age < .32 ? .24 * Math.exp(-age * 9) * Math.cos(age * 17) : 0) : 0, fill: e.count ? near(out3((age + .02) / .16)) : 1 };
    }
    case 'sticker': {
      const big = left < .14 ? 1 - in3(1 - left / .14) : spring(age + .02, 17, 9.5), sway = Math.floor(age / .17) % 2 ? 1 : -1;
      return { kind: 'sticker', index, scale: near(clamp(big, 0, 1.3)), turn: near(e.turn + .035 * sway + .45 * Math.exp(-age * 13) * Math.sign(e.turn)) };
    }
    case 'ring': return { kind: 'ring', index, circle: near(both3((age + .03) / .26)), arrow: near(out3((age - .2) / .17)), label: near(age < .3 ? 0 : clamp(spring(age - .28, 19, 12), 0, 1.2)), alpha: near(clamp(left / .16)) };
    case 'stamp': return { kind: 'stamp', index, paint: near(out3((age + .025) / .13)), gone: near(in3(1 - left / .17)), word: near(Math.min(clamp(.55 + age / .05), clamp(left / .12))), scale: near(landing(age) * 4) / 4, gleam: e.power < .85 ? -1 : age > .42 && age < .9 ? near((age - .42) / .48) : -1 };
    default: return null;
  }
}
/** What to draw at a moment, from below to above. */
export function overlaysAt(effects: readonly Effect[], time: number): Overlay[] {
  const found: Overlay[] = [];
  for (let i = 0; i < effects.length; i++) {
    const e = effects[i], age = time - e.at + EARLY;
    if (age < 0) { if (e.at > time + 1) break; continue; }
    if (age >= e.seconds) continue;
    const pose = poseOf(e, i, age);
    if (pose && !('alpha' in pose && pose.alpha <= 0) && !(pose.kind === 'bars' && pose.size <= 0) && !((pose.kind === 'sticker' || pose.kind === 'comic') && pose.scale <= 0)) found.push(pose);
  }
  return found.sort((a, b) => LAYERS.indexOf(a.kind) - LAYERS.indexOf(b.kind));
}
/** Equal for two moments whose overlays look the same. Empty when nothing is drawn. */
export const keyAt = (effects: readonly Effect[], time: number): string => overlaysAt(effects, time).map(pose => Object.values(pose).map(v => typeof v === 'number' ? +v.toFixed(5) : v).join(' ')).join('|');
