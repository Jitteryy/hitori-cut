import type { OutputFps, Segment } from '../contracts';
import type { FightEvent } from './events';
import { LIGHT_STEP, type Range } from './shots';

/** Everything the planner may use from one recording. */
export type Footage = { sourceId: string; duration: number; events: readonly FightEvent[]; shots: readonly Range[]; /** Times with a clearly visible overlay, when the feed knows them. */ moments?: readonly number[]; /** Moments when the whole picture changes at once: a cut, a scope, a flash. */ jumps?: readonly number[]; /** Average brightness, 0..255, of every LIGHT_STEP seconds. */ light?: readonly number[]; /** When somebody's subtitles are on the screen. */ words?: readonly Range[] };
/** Rules the ratings can move. They are plain numbers, not a trained model. */
export type Taste = {
  /** How long the enemy is seen before the first shot, in seconds: usually and at most. The very first scene takes two thirds of it. */
  look: number; maxLook: number;
  /** Longest lead-in before a result, look and shooting together. The same for the very first result, and the longest look after any result. */
  maxLead: number; maxOpening: number; maxTail: number;
  minConfidence: number;
  knocks: boolean;
  /** The picture comes closer before somebody falls. */
  punch: boolean;
  /** A card lies over the last seconds: the strongest scene ends before it, and a weak one runs on under it. */
  card?: boolean;
  /** A long film tells a whole fight: from the knock to the end of that enemy, also when nobody is in sight meanwhile. */
  whole?: boolean;
};
export const DEFAULT_LOOK = .8;
export const DEFAULT_TASTE: Taste = { look: DEFAULT_LOOK, maxLook: 2.2, maxLead: 4.8, maxOpening: 2.8, maxTail: 1.3, minConfidence: .6, knocks: true, punch: true };
const DRAFT_TASTE: Taste = { ...DEFAULT_TASTE, maxLook: 4, maxLead: 6, punch: false }, LOOSE_TASTE: Taste = { ...DRAFT_TASTE, maxLook: 6.5, maxLead: 8, maxOpening: 4, maxTail: 2.6 };
/**
 * For a recording the person chose, when the usual rules give nothing: first longer lead-ins to real kills,
 * only then moments known by their sound alone. The result is always labelled as a draft.
 */
export const DRAFT_TASTES: readonly Taste[] = [DRAFT_TASTE, LOOSE_TASTE, { ...DRAFT_TASTE, minConfidence: .25 }, { ...LOOSE_TASTE, minConfidence: .25 }];

export type Scene = { key: string; sourceId: string; events: FightEvent[]; first: number; last: number; lead: number; tail: number; strength: number; jumps: readonly number[];
  /** The scene whose result is still written on the screen when this one begins. Between them nothing else may be shown. */
  follows?: string };
export type AutoEdit = {
  segments: Segment[]; scenes: Scene[];
  /** Every elimination in the edit, sure and probable, and knocks counted separately. */
  eliminations: number; knocks: number; guesses: number;
  /** When the first result appears. */
  payoff: number;
  signature: string; score: number;
};

/** Sure enough to be counted aloud: the game itself showed it. */
export const confirmed = (e: Pick<FightEvent, 'kind' | 'confidence'>): boolean => e.kind === 'elimination' && e.confidence >= .8;

/** A draft that is worth offering: the game showed at least two results, one of them a kill, and noise alone does not fill most of the scenes. */
export const grounded = (edit: AutoEdit): boolean => edit.eliminations > 0 && edit.eliminations + edit.knocks >= 2 && edit.guesses <= edit.scenes.length / 2;

/** A pause longer than this is only worth watching when the next enemy is in sight before he falls. */
const PAUSE = 1.2;
/** So clearly the network has to see him marked, or his fall is only a line of text. Two such lines at once still belong together. */
const SHOWS = .6, AT_ONCE = .45;
const unseen = (e: FightEvent): boolean => (e.visible ?? 1) < SHOWS || e.seen === 0;
const TOGETHER = 2.3, LONGEST = 7, FRESH = 1, LEAD = .7, TAIL = .45, REST = .5, LINGER = .8;
/** On a phone an enemy fifty metres away is as large as a fly. So much closer the picture comes, and so long before he falls. */
const PUNCH = 1.35, DIVE = .55;
/** Kept free at every border: a piece grows by up to one output frame when its length is rounded. */
const EDGE = .04;
/** A picture shown for less than this at the edge of a piece looks like a glitch. Jumps are known to within one look. */
const FLASH = .3, LOOK = 1 / 30;
/** Up to here it is a needless scrap, best left out as well. */
const SCRAP = .5;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** On a phone a fight in the dark is hard to follow. Below the first brightness hardly anything is seen, above the second everything. */
const DARK = 28, CLEAR = 62;
const seen = (light: readonly number[] | undefined, from: number, to: number): number => {
  const part = light?.slice(Math.max(0, Math.floor(from / LIGHT_STEP)), Math.max(1, Math.ceil(to / LIGHT_STEP))) ?? [];
  return part.length ? .5 + .5 * clamp((part.reduce((a, b) => a + b, 0) / part.length - DARK) / (CLEAR - DARK), 0, 1) : 1;
};
const worth = (e: FightEvent) => (e.kind === 'elimination' ? 1 : e.kind === 'knock' ? .7 : .3) * (.6 + .4 * e.confidence);

/** From the first shot to the result. */
const fireOf = (e: FightEvent) => Math.max(0, e.result - e.start);

/** What a line gets that could not be read for sure, a kill as well as a knock. A plain knock has .66 and more, so the number alone says nothing against it. */
const DOUBT = .74, PLAIN_KNOCK = .66;
const sureEnough = (e: FightEvent, least: number): boolean => e.confidence >= (e.kind === 'knock' && Math.abs(e.confidence - DOUBT) > .001 ? Math.min(least, PLAIN_KNOCK) : least);

/** Kills that follow each other at once stay one continuous scene. */
export function findScenes(footage: Footage, taste: Taste = DEFAULT_TASTE): Scene[] {
  const { sourceId, shots, moments, light, words, jumps = [] } = footage, all = footage.events.filter(e => e.kind !== 'unclear').sort((a, b) => a.result - b.result);
  const usable = (e: FightEvent) => e.own && sureEnough(e, taste.minConfidence) && (taste.knocks || e.kind !== 'knock');
  const shotOf = (time: number) => shots.findIndex(s => time >= s.start - .05 && time <= s.end + .05);
  const groups: FightEvent[][] = [];
  for (const [i, event] of all.entries()) {
    if (!usable(event)) continue;
    const group = groups[groups.length - 1], before = group?.[group.length - 1];
    // Nobody waits in front of an empty wall for a line of text.
    const pause = before ? event.result - before.result : 0, empty = !taste.whole && (pause > PAUSE && (event.seen ?? Infinity) < SEEN || pause > AT_ONCE && unseen(event));
    if (before && all[i - 1] === before && pause <= TOGETHER && !empty && shotOf(before.result) === shotOf(event.result)) group.push(event);
    else groups.push([event]);
  }
  const split = (group: FightEvent[]): FightEvent[][] => {
    if (group.length < 2 || group[group.length - 1].result - group[0].result <= LONGEST) return [group];
    let at = 1;
    for (let i = 2; i < group.length; i++) if (group[i].result - group[i - 1].result > group[at].result - group[at - 1].result) at = i;
    // Without a pause long enough for an ending and a lead-in it stays one scene.
    if (group[at].result - group[at - 1].result < LEAD + TAIL) return [group];
    return [...split(group.slice(0, at)), ...split(group.slice(at))];
  };
  const parts = groups.flatMap(split);
  // Neighbours share the time between them, so whichever of them are used no frame is shown twice.
  const border = (a: FightEvent[], b: FightEvent[]) => { const end = a[a.length - 1].result; return end + clamp((b[0].result - end) * .35, TAIL, taste.maxTail); };
  return parts.flatMap((group, i) => {
    const shot = shots[shotOf(group[0].result)];
    if (!shot) return [];
    const first = group[0].result, last = group[group.length - 1].result, from = all.indexOf(group[0]), to = all.indexOf(group[group.length - 1]);
    // An earlier result must not be shown twice, a later one must not be spoiled.
    // The line of an earlier result stays for a while. The scene begins without it where the lead-in allows that.
    const before = all[from - 1], gone = before ? before.end + .06 : 0, old = !!before && first - gone < Math.max(FRESH, fireOf(group[0]) + Math.min(taste.look * .7, group[0].calm ?? Infinity));
    const floor = Math.max(shot.start + EDGE, before ? old ? before.result + .45 : gone : 0, i ? border(parts[i - 1], group) + EDGE / 2 : 0);
    const ceiling = Math.min(shot.end - EDGE, footage.duration - EDGE, all[to + 1] ? all[to + 1].result - .1 : Infinity, parts[i + 1] ? border(group, parts[i + 1]) - EDGE / 2 : Infinity);
    const lead = first - floor, tail = ceiling - last;
    if (lead < .6 || tail < .3) return [];
    const values = group.map(worth).sort((a, b) => b - a);
    let strength = values.reduce((sum, v, i) => sum + v * [1, .55, .4][Math.min(i, 2)], 0);
    if (tail < TAIL) strength *= .7;
    // The viewer should see what the video is about: a kill where the cheat is drawn is worth more than two without it.
    const sights = group.flatMap(e => e.visible ?? []);
    if (sights.length) strength *= .3 + .9 * sights.reduce((a, b) => a + b, 0) / sights.length;
    else if (moments?.some(m => m > first - 2.5 && m < last + .6)) strength *= 1.12;
    strength *= seen(light, first - 1.6, last + .6);
    // A scene that can only begin with the shooting itself leaves no time to find the enemy.
    strength *= .6 + .4 * clamp(Math.min(first - floor - fireOf(group[0]), group[0].calm ?? Infinity) / .8, 0, 1);
    // A result nobody sees coming is worth little, and so is a scene where the enemy appears only for its end.
    const looks = group.flatMap(e => e.seen === undefined ? [] : [clamp(e.seen / 1.1, 0, 1)]);
    if (looks.length) strength *= .55 + .45 * looks.reduce((a, b) => a + b, 0) / looks.length;
    // Of two equal fights the one without somebody's words looks better.
    if (words?.some(w => w.start < last + .5 && w.end > first - 1.2)) strength *= .85;
    const key = (e: FightEvent) => `${sourceId}:${e.result.toFixed(2)}`, follows = old && i && parts[i - 1].includes(before) ? { follows: key(parts[i - 1][0]) } : {};
    return [{ key: key(group[0]), sourceId, events: group, first, last, lead, tail, strength, ...follows, jumps: jumps.filter(j => j > floor - 1 && j < ceiling + 1) }];
  });
}

type Part = { lead: number; tail: number };
/** Sooner than this nobody has understood yet who is who. */
const FIRST = 1.1;
/** A scene begins this long before its enemy comes into sight, and never shows less than this before the result. */
const EARLIER = .15, SEEN = .9;
type Limits = { lead: [number, number, number]; tail: [number, number, number] };
/** So much of the enemy is seen at least before the first shot. */
const AIMING = .1;
/**
 * Somebody has to fall soon, or the thumb moves on: a scene takes this much more than the look before its first result, however long the shooting lasts.
 * Where the marks say when he comes near the aim it begins just before that, but not so late that nobody understands it.
 */
const WATCH = 1.1, SHORT = .5, AIMED = .35, WALL = .7;
const watch = ({ near }: FightEvent, look: number, opening: boolean): number => (near === undefined ? look + WATCH : clamp(near + AIMED, look + SHORT, look + WATCH)) - (opening ? .3 : 0);
/** With his marks known, the scene begins when he comes into sight, whatever was shot at before. The very first frame becomes the cover, so there he is seen at once. */
const sightOf = ({ seen: known }: FightEvent, opening: boolean): number => known ? Math.max(SEEN, known + (opening ? -.04 : EARLIER)) : Infinity;
/** The scene can begin before the first shot, with the enemy coming into sight, or long enough before he falls. */
const prompt = (scene: Scene, taste: Taste, opening: boolean): boolean => limits(scene, taste, opening).lead[2] >= Math.min(fireOf(scene.events[0]) + AIMING, sightOf(scene.events[0], opening), watch(scene.events[0], taste.look, opening)) - 1e-6;
/** Least, comfortable and longest time before and after the result. Before the first shot there is time to see the enemy, and no earlier shooting unless the scene would be over at once. The opening pays off sooner. */
function limits(scene: Scene, taste: Taste, opening: boolean): Limits {
  const event = scene.events[0], fire = fireOf(event), before = (look: number) => fire + Math.max(Math.min(look, (event.calm ?? Infinity) - .12), Math.min(look, 1.6 - fire), .3);
  const max = Math.min(scene.lead, opening ? taste.maxOpening : taste.maxLead, Math.max(opening ? FIRST : LEAD, before(opening ? taste.look : taste.maxLook)), event.near === undefined ? Infinity : Math.max(taste.look + SHORT, event.near + WALL)), longest = watch(event, taste.look, opening), wanted = Math.min(longest, before(taste.look * (opening ? .67 : 1)));
  // Before the enemy comes into sight there is nothing to look at.
  const sight = sightOf(event, opening);
  const min = Math.min(max, sight, watch(event, taste.look * .7, opening), Math.max(LEAD, Math.min(1.2, scene.first - event.action + .45), Math.min(before(taste.look * .7), 4.2), fire + AIMING));
  const top = Math.min(scene.tail, taste.maxTail), low = Math.min(scene.tail, TAIL);
  return { lead: [min, clamp(Math.max(FIRST, wanted), min, Math.min(max, sight)), Math.min(max, sight)], tail: [low, clamp(REST, low, top), top] };
}

/** Exact lengths in output frames, or null when the footage cannot fill the time. */
function measure(order: readonly Scene[], frames: number, fps: number, taste: Taste): Part[] | null {
  const spans = order.map((scene, i) => ({ body: scene.last - scene.first, ...limits(scene, taste, i === 0) }));
  const parts = spans.map(s => ({ lead: s.lead[0], tail: s.tail[0] }));
  let rest = frames / fps - spans.reduce((sum, s) => sum + s.body + s.lead[0] + s.tail[0], 0);
  if (rest < -1e-9) return null;
  const grow = (part: 'lead' | 'tail', level: 1 | 2, opening = true, most = Infinity) => {
    const room = spans.map((s, i) => i || opening ? Math.max(0, Math.min(most, s[part][level]) - parts[i][part]) : 0), sum = room.reduce((a, b) => a + b, 0);
    if (sum <= 1e-9 || rest <= 0) return;
    const share = Math.min(1, rest / sum);
    room.forEach((r, i) => { parts[i][part] += r * share; });
    rest -= sum * share;
  };
  // Where the footage is short every scene lasts longer, the first one last: there every moment without a shot costs viewers.
  grow('tail', 1); grow('lead', 1); grow('tail', 2, false, LINGER); grow('lead', 2, false); grow('lead', 2); grow('tail', 2);
  return rest > 1e-6 ? null : parts;
}

type Bans = [number, number][];
/** `bans` are the places an edge had better not be, `worst` the part of them where it would look like a glitch. */
type Side = { value: number; least: number; most: number; bans: Bans; worst: Bans };
const merged = (list: Bans): Bans => {
  const whole: Bans = [];
  for (const [from, to] of [...list].sort((a, b) => a[0] - b[0])) { const last = whole[whole.length - 1]; if (last && from < last[1]) last[1] = Math.max(last[1], to); else whole.push([from, to]); }
  return whole;
};
/** Moves the edges so that a cut, a scope or a flash is not seen there for a few frames only. The whole length stays the same. */
function settle(order: readonly Scene[], parts: readonly Part[], taste: Taste, fps: number): Part[] {
  const sides = order.flatMap((scene, i): Side[] => {
    const { lead, tail } = limits(scene, taste, i === 0), shot = fireOf(scene.events[0]) + AIMING, before = scene.jumps.filter(j => j < scene.first), after = scene.jumps.filter(j => j > scene.last);
    const leads = (scrap: number): Bans => merged(before.map(j => [scene.first - j - .004, scene.first - j + LOOK + scrap])), hidden = scene.events[0].gaps ?? [], tails = (scrap: number) => merged(after.map(j => [j - LOOK - 1 / fps - scene.last, j + scrap - scene.last]));
    return [
      { value: parts[i].lead, least: Math.min(parts[i].lead, Math.max(.6, lead[0] * .8, lead[0] >= shot ? shot : 0)), most: Math.min(scene.lead, lead[2] + (i ? .3 : .15)), bans: merged([...leads(SCRAP), ...hidden]), worst: leads(FLASH) },
      { value: parts[i].tail, least: Math.min(parts[i].tail, .3), most: Math.min(scene.tail, tail[2] + .3), bans: tails(SCRAP), worst: tails(FLASH) },
    ];
  });
  const values = sides.map(s => s.value), total = values.reduce((a, b) => a + b, 0), inside = (bans: Bans, v: number) => bans.find(([from, to]) => v > from && v < to);
  // For every bad edge: both ways out of it, or, at a price, only out of the worst part, or leaving it.
  const bad = sides.flatMap((s, i) => {
    const ban = inside(s.bans, s.value), worst = inside(s.worst, s.value), ways = (of: Bans[number] | undefined, cost: number) => (of ?? []).filter(v => v >= s.least && v <= s.most).map(v => ({ v, cost }));
    return ban ? [{ i, worst: !!worst, ways: [...ways(ban, 0), ...ways(worst, 1), { v: s.value, cost: worst ? 5 : 1 }] }] : [];
  }).sort((a, b) => Number(b.worst) - Number(a.worst)).slice(0, 7);
  if (!bad.length) return [...parts];
  let best: number[] | undefined, price = Infinity;
  const weigh = (n: number, cost: number) => {
    if (cost >= price) return;
    if (n < bad.length) { const { i, ways } = bad[n]; for (const { v, cost: more } of ways) { values[i] = v; weigh(n + 1, cost + more); } return; }
    // The others give or take the difference without entering a bad place themselves.
    const rest = total - values.reduce((a, b) => a + b, 0), room = sides.map((s, i) => {
      const v = values[i];
      if (inside(s.bans, v)) return 0;
      return Math.max(0, rest > 0 ? Math.min(s.most, ...s.bans.filter(b => b[0] >= v).map(b => b[0])) - v : v - Math.max(s.least, ...s.bans.filter(b => b[1] <= v).map(b => b[1])));
    }), all = room.reduce((a, b) => a + b, 0);
    if (Math.abs(rest) > all + 1e-9) return;
    const moved = values.map((v, i) => all > 0 ? v + rest * room[i] / all : v), sum = cost + moved.reduce((n, v, i) => n + Math.abs(v - sides[i].value), 0);
    if (sum < price) { price = sum; best = moved; }
  };
  weigh(0, 0);
  return best ? parts.map((_, i) => ({ lead: best![i * 2], tail: best![i * 2 + 1] })) : [...parts];
}

function build(order: readonly Scene[], frames: number, fps: number, taste: Taste, score: number): AutoEdit | null {
  const measured = measure(order, frames, fps, taste);
  if (!measured) return null;
  const parts = settle(order, measured, taste, fps);
  // Whole output frames for every piece, so the picture cannot drift against the voice.
  let edge = 0, used = 0;
  const segments: Segment[] = order.map((scene, i) => {
    edge += parts[i].lead + scene.last - scene.first + parts[i].tail;
    const end = i === order.length - 1 ? frames : Math.round(edge * fps), count = end - used;
    used = end;
    const start = Math.max(0, scene.first - parts[i].lead);
    return { id: `auto-${i + 1}`, sourceId: scene.sourceId, start: Math.round(start * 1e6) / 1e6, duration: count / fps, score: Math.round(scene.strength * 1000), reason: 'motion' };
  });
  if (taste.punch) segments.forEach((piece, i) => { const punch = pushFor(order[i], piece); if (punch) piece.punch = punch; });
  const events = order.flatMap(s => s.events), count = (kind: FightEvent['kind']) => events.filter(e => e.kind === kind).length;
  return { segments, scenes: [...order], eliminations: count('elimination'), knocks: count('knock'), guesses: count('action'), payoff: parts[0].lead, signature: order.map(s => s.key).join('|'), score };
}

/** The push comes before the first result of a scene and stays until the next piece. */
function pushFor(scene: Scene, piece: Segment): Segment['punch'] {
  const hit = scene.events.find(e => e.kind !== 'action'), at = hit ? Math.max(piece.start + .2, hit.result - DIVE) : Infinity;
  return piece.start + piece.duration - at > .35 ? { at: Math.round(at * 1e4) / 1e4, scale: PUNCH } : undefined;
}
/** Over the last seconds, from `until` on, the invitation asks for the attention, and an enemy above the aim must not be pushed under it. */
export function pushBefore(edit: AutoEdit, until: number): AutoEdit {
  if (!edit.segments.some(s => s.punch)) return edit;
  let passed = 0;
  return { ...edit, segments: edit.segments.map(piece => { const { punch, ...plain } = piece, late = !!punch && passed + punch.at - piece.start > until - DIVE; passed += piece.duration; return late ? plain : piece; }) };
}

/** The price of showing one result twice. */
const REPEAT = .8;
/** An opening that takes longer than this to its first result is worth a little less for every second more. */
const PROMPT = 1.3, WAIT = .5;
/** The price of a first frame without an enemy. */
const BLIND = .6;
/** By the number of scenes. Four to seven leave time to see the aiming; an eighth has to be worth a whole kill. */
const SIZES = [-9, -6, -2.2, -.7, 0, .25, .3, .3, 0, -.9];
/** A kill that was already shown in another edit counts for this part of its strength, so the ones nobody has seen come first. */
const SHOWN = .6;
/** A result that an earlier edit has shown. A new look at the recording may date it a little differently. */
export type Shown = { sourceId?: string; at: number };
/** The part of these events that was shown before. */
export const familiar = (events: readonly Pick<FightEvent, 'sourceId' | 'result'>[], shown: readonly Shown[]): number => events.filter(e => shown.some(s => (s.sourceId ?? e.sourceId) === e.sourceId && Math.abs(s.at - e.result) < .45)).length / Math.max(1, events.length);
/** Different edits of the same footage, the best one first. Each differs in its opening and in what follows. `shown` is what earlier edits have used up. */
export function planEdits(footage: readonly Footage[], length: number, fps: OutputFps, taste: Taste = DEFAULT_TASTE, limit = 6, shown: readonly Shown[] = []): AutoEdit[] {
  const edits = begun(footage, length, fps, taste, limit, shown);
  // Where scenes that begin with the enemy in sight cannot fill the time, they begin earlier, as if nothing was known about him.
  return edits.length || !footage.some(f => f.events.some(e => e.seen !== undefined)) ? edits : begun(footage.map(f => ({ ...f, events: f.events.map(({ seen: _, near: __, gaps: ___, ...e }) => e) })), length, fps, taste, limit, shown);
}
/** A scene that begins in the middle of the shooting shows nobody before he is hit. Such ones are only taken where the others cannot fill the time. */
function begun(footage: readonly Footage[], length: number, fps: OutputFps, taste: Taste, limit: number, shown: readonly Shown[]): AutoEdit[] {
  const edits = plan(footage, length, fps, taste, limit, shown, true);
  if (edits.length >= limit || footage.every(f => findScenes(f, taste).every(s => prompt(s, taste, false) && prompt(s, taste, true)))) return edits;
  return [...edits, ...plan(footage, length, fps, taste, limit, shown, false).filter(e => edits.every(o => differs(o.scenes, e.scenes)))].slice(0, limit);
}
function plan(footage: readonly Footage[], length: number, fps: OutputFps, taste: Taste, limit: number, shown: readonly Shown[], early: boolean): AutoEdit[] {
  const frames = Math.round(length * fps), order = new Map(footage.map((f, i) => [f.sourceId, i]));
  const byTime = (a: Scene, b: Scene) => order.get(a.sourceId)! - order.get(b.sourceId)! || a.first - b.first;
  const scenes = footage.flatMap(f => findScenes(f, taste)).filter(s => !early || prompt(s, taste, false)).map(s => shown.length ? { ...s, strength: s.strength * (1 - (1 - SHOWN) * familiar(s.events, shown)) } : s).sort((a, b) => b.strength - a.strength).slice(0, 13).sort(byTime);
  // Knocks alone make no reel. Only a draft by the sound of shots, which the person asked for, may be without a kill.
  const kills = taste.minConfidence < .5 ? -1 : scenes.reduce((mask, s, i) => s.events.some(e => e.kind === 'elimination') ? mask | 1 << i : mask, 0);
  const plain = scenes.map(s => { const l = limits(s, taste, false), body = s.last - s.first; return [0, 1, 2].map(i => body + l.lead[i] + l.tail[i]); });
  const ahead = scenes.map(s => { const l = limits(s, taste, true), body = s.last - s.first; return [0, 1, 2].map(i => body + l.lead[i] + l.tail[i]); });
  const first = scenes.map(s => limits(s, taste, true).lead[1]), late = scenes.map(s => early && !prompt(s, taste, true)), blind = scenes.map((s, i) => s.events[0].seen !== undefined && s.events[0].seen < first[i] - .1 ? BLIND : 0);
  // An old line is only natural right after its own scene.
  const pairs = scenes.flatMap((s, i) => { const before = s.follows ? scenes.findIndex(o => o.key === s.follows) : -1; return before < 0 ? [] : [[before, i]]; });
  const found: { mask: number; opening: number; final: number; under: number; score: number }[] = [], paired = new Set(pairs.flat()), by = scenes.map((_, i) => i).sort((a, b) => scenes[b].strength - scenes[a].strength || b - a);
  let best = -Infinity;
  for (let mask = 1; mask < 1 << scenes.length; mask++) {
    if (!(mask & kills)) continue;
    let count = 0, least = 0, liked = 0, most = 0, strength = 0;
    for (let i = 0; i < scenes.length; i++) if (mask & 1 << i) { count++; least += plain[i][0]; liked += plain[i][1]; most += plain[i][2]; strength += scenes[i].strength; }
    if (count > 9 || least > length + 1.5 || most < length) continue;
    // From the strongest to the weakest.
    const ranked = by.filter(i => mask & 1 << i), met = pairs.filter(([a, b]) => mask & 1 << a && mask & 1 << b);
    for (const opening of ranked) {
      if (late[opening]) continue;
      const low = least - plain[opening][0] + ahead[opening][0], wanted = liked - plain[opening][1] + ahead[opening][1], top = most - plain[opening][2] + ahead[opening][2];
      if (low > length || top < length - 1e-6) continue;
      // The strongest of the others closes the video. With a card over the end it comes right before that, and the weakest is what goes on under the card.
      const final = count < 2 ? opening : ranked[ranked[0] === opening ? 1 : 0];
      let under = -1;
      if (taste.card && count > 3) for (let k = count - 1; k >= 0 && under < 0; k--) if (ranked[k] !== opening && ranked[k] !== final && !paired.has(ranked[k])) under = ranked[k];
      const pause = Math.max(0, length - wanted) / length, rush = Math.max(0, wanted - length) / length;
      let repeats = 0;
      if (met.length) {
        const line = [opening, ...ranked.filter(i => i !== opening && i !== final && i !== under).sort((a, b) => a - b), ...(final === opening ? [] : [final]), ...(under < 0 ? [] : [under])];
        for (const [a, b] of met) if (line.indexOf(b) !== line.indexOf(a) + 1) repeats++;
      }
      const score = strength + .9 * scenes[opening].strength + (count > 1 ? .6 * scenes[final].strength : 0) - 4.2 * pause - 5 * rush - blind[opening] - WAIT * Math.max(0, first[opening] - PROMPT) - REPEAT * repeats + SIZES[count];
      best = Math.max(best, score);
      found.push({ mask, opening, final, under, score });
    }
  }
  const edits: AutoEdit[] = [];
  // Mostly the very best ones are enough, so the thousands behind them are only put in order when they are needed.
  let above = Infinity;
  for (const share of best > 0 ? [.95, .85, .7, .55, -Infinity] : [-Infinity]) {
    const least = share < 0 ? -Infinity : best * share, next = found.filter(f => f.score >= least && f.score < above).sort((a, b) => b.score - a.score || a.mask - b.mask || a.opening - b.opening);
    above = least;
    for (const item of next) {
      if (edits.length >= limit || edits.length && item.score < best * .55) return edits;
      const middle = scenes.filter((_, i) => item.mask & 1 << i && i !== item.opening && i !== item.final && i !== item.under);
      const list = item.final === item.opening ? [scenes[item.opening]] : [scenes[item.opening], ...middle, scenes[item.final], ...(item.under < 0 ? [] : [scenes[item.under]])];
      if (edits.some(e => !differs(e.scenes, list))) continue;
      const edit = build(list, frames, fps, taste, item.score);
      if (edit) edits.push(edit);
    }
  }
  return edits;
}

/** A remake has to be another video: it opens with another scene and at least a quarter of the scenes are not shared. */
export function differs(a: readonly Pick<Scene, 'key'>[], b: readonly Pick<Scene, 'key'>[]): boolean {
  if (a[0]?.key === b[0]?.key) return false;
  const known = new Set(a.map(s => s.key)), shared = b.filter(s => known.has(s.key)).length;
  return shared <= .75 * (a.length + b.length - shared);
}

/** Why no edit is possible: how many confirmed events there are and how much of the video they can fill. */
export function shortage(footage: readonly Footage[], taste: Taste = DEFAULT_TASTE): { events: number; seconds: number } {
  const scenes = footage.flatMap(f => findScenes(f, taste));
  return { events: scenes.reduce((n, s) => n + s.events.length, 0), seconds: scenes.reduce((sum, s) => { const l = limits(s, taste, false); return sum + s.last - s.first + l.lead[2] + l.tail[2]; }, 0) };
}
