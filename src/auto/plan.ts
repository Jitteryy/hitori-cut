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
  /** One small push into the picture on the last kill. */
  punch: boolean;
  /** A long film tells a whole fight: from the knock to the end of that enemy, also when nobody is in sight meanwhile. */
  whole?: boolean;
};
export const DEFAULT_LOOK = 1.3;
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
const TOGETHER = 3, LONGEST = 7, FRESH = 1, LEAD = .7, TAIL = .45, PUNCH = 1.07;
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

/** Kills that follow each other at once stay one continuous scene. */
export function findScenes(footage: Footage, taste: Taste = DEFAULT_TASTE): Scene[] {
  const { sourceId, shots, moments, light, words, jumps = [] } = footage, all = footage.events.filter(e => e.kind !== 'unclear').sort((a, b) => a.result - b.result);
  const usable = (e: FightEvent) => e.own && e.confidence >= taste.minConfidence && (taste.knocks || e.kind !== 'knock');
  const shotOf = (time: number) => shots.findIndex(s => time >= s.start - .05 && time <= s.end + .05);
  const groups: FightEvent[][] = [];
  for (const [i, event] of all.entries()) {
    if (!usable(event)) continue;
    const group = groups[groups.length - 1], before = group?.[group.length - 1];
    // Nobody waits in front of an empty wall for a line of text.
    const pause = before ? event.result - before.result : 0, empty = !taste.whole && pause > PAUSE && (event.seen ?? Infinity) < SEEN;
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
    if (sights.length) strength *= .5 + .7 * sights.reduce((a, b) => a + b, 0) / sights.length;
    else if (moments?.some(m => m > first - 2.5 && m < last + .6)) strength *= 1.12;
    strength *= seen(light, first - 1.6, last + .6);
    // A scene that can only begin with the shooting itself leaves no time to find the enemy.
    strength *= .6 + .4 * clamp(Math.min(first - floor - fireOf(group[0]), group[0].calm ?? Infinity) / .8, 0, 1);
    // A result nobody sees coming is worth little, and so is a scene where the enemy appears only for its end.
    const looks = group.flatMap(e => e.seen === undefined ? [] : [clamp(e.seen / 1.1, 0, 1)]);
    if (looks.length) strength *= .35 + .65 * looks.reduce((a, b) => a + b, 0) / looks.length;
    // Of two equal fights the one without somebody's words looks better.
    if (words?.some(w => w.start < last + .5 && w.end > first - 1.2)) strength *= .85;
    const key = (e: FightEvent) => `${sourceId}:${e.result.toFixed(2)}`, follows = old && i && parts[i - 1].includes(before) ? { follows: key(parts[i - 1][0]) } : {};
    return [{ key: key(group[0]), sourceId, events: group, first, last, lead, tail, strength, ...follows, jumps: jumps.filter(j => j > floor - 1 && j < ceiling + 1) }];
  });
}

type Part = { lead: number; tail: number };
/** A scene begins this long before its enemy comes into sight, and never shows less than this before the result. */
const EARLIER = .15, SEEN = .9;
type Limits = { lead: [number, number, number]; tail: [number, number, number] };
/** Seconds of the last `lead` before a result in which nobody is in sight. Smoke at the muzzle hides an enemy for a moment, that is no empty picture. */
const SMOKE = .4;
const empty = ({ seen, gaps = [] }: Pick<FightEvent, 'seen' | 'gaps'>, lead: number, from = 0): number => seen === undefined ? 0 : seen ? Math.max(0, lead - Math.max(from, seen + EARLIER)) + gaps.reduce((sum, [near, far]) => sum + (far - near > SMOKE ? Math.max(0, Math.min(lead, far) - Math.max(from, near)) : 0), 0) : lead - from;
/** So much of the enemy is seen at least before the first shot. */
const AIMING = .1;
/** With his marks known, the scene begins when he comes into sight, whatever was shot at before. The very first frame becomes the cover, so there he is seen at once. */
const sightOf = ({ seen: known }: FightEvent, opening: boolean): number => known ? Math.max(SEEN, known + (opening ? -.04 : EARLIER)) : Infinity;
/** The scene can begin before the first shot, or with the enemy coming into sight. */
const prompt = (scene: Scene, taste: Taste, opening: boolean): boolean => limits(scene, taste, opening).lead[2] >= Math.min(fireOf(scene.events[0]) + AIMING, sightOf(scene.events[0], opening)) - 1e-6;
/** Least, comfortable and longest time before and after the result. Before the first shot there is time to see the enemy, and no earlier shooting unless the scene would be over at once. The opening pays off sooner. */
function limits(scene: Scene, taste: Taste, opening: boolean): Limits {
  const event = scene.events[0], fire = fireOf(event), before = (look: number) => fire + Math.max(Math.min(look, (event.calm ?? Infinity) - .12), Math.min(look, 1.6 - fire), .3);
  const max = Math.min(scene.lead, opening ? taste.maxOpening : taste.maxLead, Math.max(LEAD, before(opening ? taste.look : taste.maxLook))), wanted = before(taste.look * (opening ? .67 : 1));
  // Before the enemy comes into sight there is nothing to look at.
  const sight = sightOf(event, opening);
  const min = Math.min(max, sight, Math.max(LEAD, Math.min(1.2, scene.first - event.action + .45), Math.min(before(taste.look * .7), 4.2), fire + AIMING));
  // Rather after a moment without him than before it.
  const clear = Math.min(Infinity, ...(event.gaps ?? []).map(g => g[0]).filter(v => v >= min));
  const top = Math.min(scene.tail, taste.maxTail), low = Math.min(scene.tail, TAIL);
  return { lead: [min, clamp(Math.max(1.1, wanted), min, Math.min(max, sight, clear)), Math.min(max, sight)], tail: [low, clamp(.8, low, top), top] };
}

/** Exact lengths in output frames, or null when the footage cannot fill the time. */
function measure(order: readonly Scene[], frames: number, fps: number, taste: Taste): Part[] | null {
  const spans = order.map((scene, i) => ({ body: scene.last - scene.first, ...limits(scene, taste, i === 0) }));
  const parts = spans.map(s => ({ lead: s.lead[0], tail: s.tail[0] }));
  let rest = frames / fps - spans.reduce((sum, s) => sum + s.body + s.lead[0] + s.tail[0], 0);
  if (rest < -1e-9) return null;
  const grow = (part: 'lead' | 'tail', level: 1 | 2) => {
    const room = spans.map((s, i) => s[part][level] - parts[i][part]), sum = room.reduce((a, b) => a + b, 0);
    if (sum <= 1e-9 || rest <= 0) return;
    const share = Math.min(1, rest / sum);
    room.forEach((r, i) => { parts[i][part] += r * share; });
    rest -= sum * share;
  };
  grow('tail', 1); grow('lead', 1); grow('lead', 2); grow('tail', 2);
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
  if (taste.punch && order.length > 1) segments[segments.length - 1].punch = pushFor(order[order.length - 1], segments[segments.length - 1]);
  const events = order.flatMap(s => s.events), count = (kind: FightEvent['kind']) => events.filter(e => e.kind === kind).length;
  return { segments, scenes: [...order], eliminations: count('elimination'), knocks: count('knock'), guesses: count('action'), payoff: parts[0].lead, signature: order.map(s => s.key).join('|'), score: score - patience(order, segments) };
}

/** The longest time between two results that still feels quick, the price of a second more, and of a second without anybody in sight. */
const QUICK = 3.4;
const SLOW = .8, NOBODY = .45;
/** The times of all results in the reel. */
export const resultTimes = ({ segments, scenes }: { segments: readonly Pick<Segment, 'start' | 'duration'>[]; scenes: readonly Pick<Scene, 'events'>[] }): number[] => {
  let passed = 0;
  return segments.flatMap((piece, i) => { const at = scenes[i].events.map(e => passed + e.result - piece.start); passed += piece.duration; return at; });
};
/** What the finished cut costs the viewer: waiting for the next enemy to fall, and looking at a place where nobody is. */
function patience(scenes: readonly Scene[], segments: readonly Segment[]): number {
  const times = resultTimes({ scenes, segments }), wait = times.reduce((sum, at, i) => sum + (i ? Math.max(0, at - times[i - 1] - QUICK) : 0), 0);
  const nobody = scenes.reduce((sum, scene, i) => sum + scene.events.reduce((all, e, k) => all + empty(e, e.result - (k ? scene.events[k - 1].result : segments[i].start)), 0), 0);
  return SLOW * wait + NOBODY * nobody;
}

/** A small push into the picture at the last hit of a scene. */
function pushFor(scene: Scene, piece: Segment): Segment['punch'] {
  const hit = scene.events[scene.events.length - 1], at = Math.max(piece.start + .2, Math.min(hit.action, hit.result - .06));
  return hit.kind !== 'action' && piece.start + piece.duration - at > .35 ? { at: Math.round(at * 1e4) / 1e4, scale: PUNCH } : undefined;
}
/** The one push goes to the strongest scene that ends before `until`: over the last seconds the invitation asks for the attention. */
export function pushBefore(edit: AutoEdit, until: number): AutoEdit {
  if (!edit.segments.some(s => s.punch)) return edit;
  let passed = 0;
  const found = edit.segments.map((piece, i) => { const scene = edit.scenes[i], at = passed + scene.last - piece.start; passed += piece.duration; return { i, at, strength: scene.strength, punch: i ? pushFor(scene, piece) : undefined }; }).filter(f => f.punch && f.at < until - .2).sort((a, b) => b.strength - a.strength)[0];
  if (!found) return edit;
  return { ...edit, segments: edit.segments.map(({ punch: _, ...piece }, i) => i === found.i ? { ...piece, punch: found.punch } : piece) };
}

/** The price of showing one result twice. */
const REPEAT = .8;
/** An opening that takes longer than this to its first result is worth a little less for every second more. */
const PROMPT = 1.6, WAIT = .7;
/** The price of a first second without an enemy: the thumb decides there. */
const BLIND = 2;
/** By the number of scenes. Four to seven leave time to see the aiming; an eighth has to be worth a whole kill. */
const SIZES = [-9, -6, -2.2, -.7, 0, .25, .3, .15, -.9, -1.9];
/** A kill that was already shown in another edit counts for this part of its strength, so the ones nobody has seen come first. */
const SHOWN = .6;
/** A result that an earlier edit has shown. A new look at the recording may date it a little differently. */
export type Shown = { sourceId?: string; at: number };
/** The part of these events that was shown before. */
export const familiar = (events: readonly Pick<FightEvent, 'sourceId' | 'result'>[], shown: readonly Shown[]): number => events.filter(e => shown.some(s => (s.sourceId ?? e.sourceId) === e.sourceId && Math.abs(s.at - e.result) < .45)).length / Math.max(1, events.length);
/** So many of the most promising edits are cut and compared as the viewer will see them. */
const CLOSER = 40;
/** Different edits of the same footage, the best one first. Each differs in its opening and in what follows. `shown` is what earlier edits have used up. */
export function planEdits(footage: readonly Footage[], length: number, fps: OutputFps, taste: Taste = DEFAULT_TASTE, limit = 6, shown: readonly Shown[] = []): AutoEdit[] {
  const edits = begun(footage, length, fps, taste, limit, shown);
  // Where scenes that begin with the enemy in sight cannot fill the time, they begin earlier, as if nothing was known about him.
  return edits.length || !footage.some(f => f.events.some(e => e.seen !== undefined)) ? edits : begun(footage.map(f => ({ ...f, events: f.events.map(({ seen: _, gaps: __, ...e }) => e) })), length, fps, taste, limit, shown);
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
  const first = scenes.map(s => limits(s, taste, true).lead[1]), late = scenes.map(s => early && !prompt(s, taste, true)), blind = scenes.map((s, i) => BLIND * Math.min(1, empty(s.events[0], first[i], Math.max(0, first[i] - 1))));
  // An old line is only natural right after its own scene.
  const pairs = scenes.flatMap((s, i) => { const before = s.follows ? scenes.findIndex(o => o.key === s.follows) : -1; return before < 0 ? [] : [[before, i]]; });
  const found: { mask: number; opening: number; final: number; score: number }[] = [];
  for (let mask = 1; mask < 1 << scenes.length; mask++) {
    if (!(mask & kills)) continue;
    const members: number[] = [];
    let least = 0, liked = 0, most = 0, strength = 0;
    for (let i = 0; i < scenes.length; i++) if (mask & 1 << i) { members.push(i); least += plain[i][0]; liked += plain[i][1]; most += plain[i][2]; strength += scenes[i].strength; }
    if (members.length > 9 || least > length + 1.5 || most < length) continue;
    for (const opening of members) {
      if (late[opening]) continue;
      const low = least - plain[opening][0] + ahead[opening][0], wanted = liked - plain[opening][1] + ahead[opening][1], top = most - plain[opening][2] + ahead[opening][2];
      if (low > length || top < length - 1e-6) continue;
      // The strongest of the others closes the video.
      const others = members.filter(i => i !== opening), final = others.length ? others.reduce((a, b) => scenes[b].strength >= scenes[a].strength ? b : a) : opening;
      const pause = Math.max(0, length - wanted) / length, rush = Math.max(0, wanted - length) / length;
      const place = (i: number) => i === opening ? -1 : i === final ? members.length : members.filter(m => m < i && m !== opening && m !== final).length;
      const repeats = pairs.filter(([a, b]) => mask & 1 << a && mask & 1 << b && !(place(a) < place(b) && !members.some(m => place(m) > place(a) && place(m) < place(b)))).length;
      found.push({ mask, opening, final, score: strength + .9 * scenes[opening].strength + (others.length ? .6 * scenes[final].strength : 0) - 4.2 * pause - 5 * rush - blind[opening] - WAIT * Math.max(0, first[opening] - PROMPT) - REPEAT * repeats + SIZES[members.length] });
    }
  }
  found.sort((a, b) => b.score - a.score || a.mask - b.mask || a.opening - b.opening);
  const edits: AutoEdit[] = [], made: AutoEdit[] = [];
  // The sums above only promise. Of the most promising ones the finished cut decides.
  for (const item of found.slice(0, CLOSER)) { const edit = build(listOf(item), frames, fps, taste, item.score); if (edit) made.push(edit); }
  for (const edit of made.sort((a, b) => b.score - a.score)) if (edits.length < limit && !edits.some(e => !differs(e.scenes, edit.scenes))) edits.push(edit);
  for (const item of found.slice(CLOSER)) {
    if (edits.length >= limit || edits.length && item.score < found[0].score * .55) break;
    const list = listOf(item);
    if (edits.some(e => !differs(e.scenes, list))) continue;
    const edit = build(list, frames, fps, taste, item.score);
    if (edit) edits.push(edit);
  }
  return edits;
  function listOf(item: typeof found[number]): Scene[] {
    const middle = scenes.filter((_, i) => item.mask & 1 << i && i !== item.opening && i !== item.final);
    return item.final === item.opening ? [scenes[item.opening]] : [scenes[item.opening], ...middle, scenes[item.final]];
  }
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
