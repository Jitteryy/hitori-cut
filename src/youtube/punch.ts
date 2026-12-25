import type { Area } from '../auto/events';
import type { Punch, Spoken, YouTubeProject } from './contracts';
import { areaOf, dice, FIGHT, type Effect } from './effects';
import { gives, montageOf, seedOf } from './montage';
import { punchOf, screenWord } from './punch-lines';
import { place } from './timeline';

/**
 * The punch line of a joke stands on the screen in heavy letters while it is spoken, word by word with the voice. Everything else the narrator
 * says is only heard. Three steps: which phrases of a film (withPunches, plain data in the project), where and how (placePunches, when the film is
 * drawn and the enemies on the picture are known), and what they look like (punch-paint.ts). Shares of the frame everywhere, sizes of letters as
 * shares of its height.
 */

/* ---------- when ---------- */

/** From one punch line to the next. More of them are captions, and nobody laughs at captions. */
export const APART = 12;
/** So long the words stand after the last one was spoken, and the least and the most of all. */
const HOLD = 1.05, SHORTEST = 1.5, LONGEST = 3.8;
/** So far from another text nothing else is read. */
const AIR = .35;
/** What fills the picture or is read itself. A punch line waits for none of them: it is left out. Meters, stickers and marks have their place, and the words keep off it. */
const LOUD: readonly Effect['kind'][] = ['stamp', 'ring', 'comic', 'grey', 'whip', 'bars', 'freeze', 'replay', 'wipe'];
/** Phrases that speak of somebody who is on the picture right then. */
const ENEMY = /^(?:before|duel|tense|knock)-/;
const round = (v: number) => Math.round(v * 1e3) / 1e3;

/** The punch lines of a film: of all jokes the best ones that lie far enough from each other and from everything else that is read. */
export function punchesOf(project: Pick<YouTubeProject, 'narration' | 'cards' | 'outro'>, spoken: readonly Pick<Spoken, 'id' | 'words'>[], effects: readonly Effect[], seconds: number): Punch[] {
  const voice = new Map(spoken.map(s => [s.id, s.words])), end = seconds - (project.outro?.seconds ?? 0) - AIR;
  const taken = [...effects.filter(e => LOUD.includes(e.kind) && !gives(e)), ...project.cards].map(e => ({ from: e.at - AIR, to: e.at + e.seconds + AIR })), said = new Set<string>();
  const open = project.narration.flatMap(({ id, at, spoken: text }) => {
    const words = voice.get(id), part = words && punchOf(text);
    if (!part || words.length < part.to) return [];
    const own = words.slice(part.from, part.to), from = at + own[0].from, last = at + own[own.length - 1].to;
    const punch: Punch = { id, at: round(from), seconds: round(Math.min(LONGEST, Math.max(SHORTEST, last - from + HOLD))), words: own.map(w => ({ text: screenWord(w.word), at: round(at + w.from) })), ...(ENEMY.test(id) ? { enemy: true as const } : {}) };
    const key = punch.words.map(w => w.text).join(' ');
    if (punch.at + punch.seconds > end || last - from > LONGEST - .5 || said.has(key) || punch.words.some(w => !w.text) || taken.some(t => t.from < punch.at + punch.seconds && punch.at < t.to)) return [];
    said.add(key); return [{ punch, worth: part.worth }];
  }).sort((a, b) => a.punch.at - b.punch.at);
  // The best sum of all: `best[i]` for the first i of them.
  const best = [0], back: number[] = [];
  open.forEach(({ punch, worth }, i) => { let k = i; while (k > 0 && open[k - 1].punch.at > punch.at - APART) k--; back.push(k); best.push(Math.max(best[i], best[k] + worth)); });
  const found: Punch[] = [];
  for (let i = open.length; i > 0;) if (best[i] === best[i - 1]) i--; else { found.push(open[i - 1].punch); i = back[i - 1]; }
  return found.reverse();
}
/** The same film with its punch lines. Only a recorded phrase knows when its words sound; words the person has changed are heard and not shown. */
export function withPunches(project: YouTubeProject, spoken: readonly Pick<Spoken, 'id' | 'words'>[]): YouTubeProject {
  const { punches: _, ...plain } = project, places = place(project), last = places[places.length - 1], punches = last ? punchesOf(plain, spoken, montageOf(plain, places), last.start + last.seconds) : [];
  return punches.length ? { ...plain, punches } : plain;
}

/* ---------- where and how ---------- */

export const LOOKS = ['paint', 'stack', 'word', 'label'] as const;
export type PunchLook = (typeof LOOKS)[number];
/** Heavy letters narrower than this cannot be read on a phone that is held upright: there the frame is 390 points wide and 219 high. */
export const LEAST = .065;
/** Relative to the middle of the punch line, before it is turned: `y` is the base of the letters. `row`: which one, `alone`: only this word stands until the next one comes. */
export type Piece = { word: number; words: number; text: string; at: number; x: number; y: number; width: number; size: number; row: number };
/** The ground of a row, in the same measure. x and widths are shares of the HEIGHT too, so that nothing is stretched. */
export type Row = { x: number; y: number; width: number; height: number; at: number };
export type Laid = { pieces: Piece[]; rows: Row[]; width: number; height: number; /** The smallest letters. */ size: number };
/** Where the enemy is at some moments of a punch line. */
export type Sight = { at: number; x: number; y: number; width: number; height: number };
export type Placed = Punch & Laid & { look: PunchLook; x: number; y: number; turn: number; seed: number; aim?: Sight[] };
/** Width of a text in letters of height one. */
export type Measure = (text: string) => number;

const SPACE = .3, ASPECT = 16 / 9, CAP = .72;
/** All ways to break the words into this many rows. */
const splits = (n: number, rows: number): number[][] => rows === 1 ? [[n]] : Array.from({ length: n - rows + 1 }, (_, i) => i + 1).flatMap(first => splits(n - first, rows - 1).map(rest => [first, ...rest]));
const cutBy = <T>(list: readonly T[], sizes: readonly number[]): T[][] => { let at = 0; return sizes.map(s => list.slice(at, at += s)); };
type Group = { text: string; at: number; word: number; words: number };
/** Little words stand with the one they lead to: «И ТЫ» «БОГ». */
function groupsOf(words: Punch['words'], least: number): Group[] {
  const groups: Group[] = [];
  words.forEach(({ text, at }, word) => { const last = groups[groups.length - 1]; if (last && last.text.replace(/[^А-ЯЁA-Z0-9]/g, '').length < least) { last.text += ` ${text}`; last.words++; } else groups.push({ text, at, word, words: 1 }); });
  const last = groups[groups.length - 1], before = groups[groups.length - 2];
  if (before && last.text.replace(/[^А-ЯЁA-Z0-9]/g, '').length < 3) { groups.pop(); before.text += ` ${last.text}`; before.words += last.words; }
  return groups;
}
/** Lays the words out in a box of this size (shares of the height), or null when the letters would be too small. */
export function layPunch({ words }: Pick<Punch, 'words'>, look: PunchLook, width: number, height: number, measure: Measure): Laid | null {
  if (look === 'word') {
    // One after another, each as large as it can be.
    const groups = groupsOf(words, 3), pieces = groups.map((g, i): Piece => { const one = measure(g.text), size = Math.min(width * .94 / one, height * .92 / CAP, .25); return { word: g.word, words: g.words, text: g.text, at: g.at, x: -one * size / 2, y: size * CAP / 2, width: one * size, size, row: i }; }), size = Math.min(...pieces.map(p => p.size));
    return size < LEAST ? null : { pieces, rows: [], width: Math.max(...pieces.map(p => p.width)) * 1.06, height: Math.max(...pieces.map(p => p.size)) * CAP * 1.25, size };
  }
  if (look === 'stack') {
    // Rows of one width: a short word becomes large, and the eye goes to it.
    const groups = groupsOf(words, 3); if (groups.length < 2) return null;
    const ones = groups.map(g => measure(g.text)), inner = width * .88, least = Math.min(...ones.map(o => inner / o)), raw = ones.map(o => Math.min(inner / o, least * 1.75)), high = raw.reduce((sum, s) => sum + s * 1.06, 0), k = Math.min(1, height / high), sizes = raw.map(s => s * k), size = Math.min(...sizes);
    if (size < LEAST) return null;
    const across = Math.max(...sizes.map((s, i) => s * ones[i])), total = high * k; let y = -total / 2;
    const rows: Row[] = [], pieces: Piece[] = [];
    groups.forEach((g, i) => { const tall = sizes[i] * 1.06, own = sizes[i] * ones[i]; rows.push({ x: -across / 2 - size * .3, y, width: own + size * .6, height: tall, at: g.at }); pieces.push({ word: g.word, words: g.words, text: g.text, at: g.at, x: -across / 2, y: y + tall / 2 + sizes[i] * CAP / 2, width: own, size: sizes[i], row: i }); y += tall; });
    return { pieces, rows, width: across + size * .6, height: total, size };
  }
  const long = words.map(w => measure(w.text)), room = look === 'label' ? { side: .5, line: 1.14, edge: .5 } : { side: .56, line: 1.3, edge: .1 };
  let best: { size: number; cut: number[]; score: number } | null = null;
  for (let n = 1; n <= Math.min(3, words.length); n++) for (const cut of splits(words.length, n)) {
    const widest = Math.max(...cutBy(long, cut).map(r => r.reduce((a, b) => a + b, SPACE * (r.length - 1)))), size = Math.min(width / (widest + room.side * 2), height / (n * room.line + room.edge), .13);
    // A row of its own for «И С» looks like a mistake, so it has to be worth it.
    const score = Math.min(size, LEAST) * 2 + size * (n > 1 && cutBy(words, cut).some(r => r.reduce((sum, w) => sum + w.text.length, 0) < 3) ? .6 : 1);
    if (!best || score > best.score + 1e-9) best = { size, cut, score };
  }
  if (!best || best.size < LEAST) return null;
  const { size, cut } = best, total = (cut.length * room.line) * size, rows: Row[] = [], pieces: Piece[] = []; let index = 0;
  cutBy(long, cut).forEach((row, r) => {
    const own = row.reduce((a, b) => a + b, SPACE * (row.length - 1)) * size, y = -total / 2 + r * room.line * size; let x = -own / 2;
    rows.push({ x: x - room.side * size, y, width: own + room.side * 2 * size, height: room.line * size, at: words[index].at });
    for (const one of row) { const w = words[index]; pieces.push({ word: index, words: 1, text: w.text, at: w.at, x, y: y + room.line * size / 2 + size * CAP / 2, width: one * size, size, row: r }); x += (one + SPACE) * size; index++; }
  });
  return { pieces, rows, width: Math.max(...rows.map(r => r.width)), height: total + room.edge * size, size };
}

/** Where words may stand: above the crosshair, beside it, and in both lower corners. Middle and size as shares of the frame. */
type Spot = { x: number; y: number; width: number; height: number };
export const SPOTS: Readonly<Record<'top' | 'left' | 'right' | 'low' | 'corner', Spot>> = {
  top: { x: .487, y: .212, width: .48, height: .24 }, left: { x: .211, y: .435, width: .36, height: .33 }, right: { x: .789, y: .435, width: .36, height: .33 },
  low: { x: .163, y: .71, width: .265, height: .25 }, corner: { x: .838, y: .69, width: .265, height: .24 },
};
/** When somebody stands there the words become smaller and move to the edge of the frame, as long as they can be read. */
const SMALLER = [1, .86, .74] as const;
const WAYS: Readonly<Record<PunchLook, readonly (keyof typeof SPOTS)[]>> = { paint: ['top', 'left', 'right', 'corner', 'low'], stack: ['left', 'right', 'low', 'corner'], word: ['top', 'right', 'left'], label: ['left', 'right', 'top', 'corner', 'low'] };
/** What is never covered: the crosshair, the kill notice, weapons and health, the counter, the map with the compass, the sticker of the channel. */
export const KEEP: readonly Area[] = [FIGHT.crosshair, FIGHT.notice, FIGHT.weapons, { left: 0, right: .175, top: 0, bottom: .19 }, { left: .735, right: 1, top: 0, bottom: .225 }, { left: 0, right: 1, top: 0, bottom: .075 }, { left: .8, right: 1, top: .84, bottom: 1 }];
export const touch = (a: Area, b: Area): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const wider = ({ left, right, top, bottom }: Area, by: number): Area => ({ left: left - by, right: right + by, top: top - by * ASPECT, bottom: bottom + by * ASPECT });
/** The part of the frame that a punch line covers, with the turn of its words. */
export function areaOfPunch({ x, y, width, height, turn }: Pick<Placed, 'x' | 'y' | 'width' | 'height' | 'turn'>): Area {
  const c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn)), w = (width * c + height * s) / ASPECT / 2, h = (width * s + height * c) / 2;
  return { left: x - w, right: x + w, top: y - h, bottom: y + h };
}
const areaOfSight = (s: Sight): Area => ({ left: s.x - s.width / 2, right: s.x + s.width / 2, top: s.y - s.height / 2, bottom: s.y + s.height / 2 });
/** Somebody is on the picture during a punch line: everything that must stay free, and the one the arrow may show. */
export type Under = { areas: readonly Area[]; aim?: readonly Sight[] };
const crosses = (a: { x: number; y: number }, b: { x: number; y: number }, box: Area) => Array.from({ length: 21 }, (_, i) => i / 20).some(t => { const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; return x > box.left && x < box.right && y > box.top && y < box.bottom; });
const CENTRE: Area = { left: .47, right: .53, top: .43, bottom: .57 };

/** Gives every punch line a look and a place. The looks take turns, and one that finds no free place is left out: a joke is never worth a covered enemy. */
export function placePunches(punches: readonly Punch[], effects: readonly Effect[], measure: Measure, under: (punch: Punch) => Under, seed: number): Placed[] {
  const placed: Placed[] = [], roll = dice(seed + 401);
  let hand: PunchLook[] = [];
  const plain: readonly PunchLook[] = ['paint', 'stack', 'word'], deal = () => plain.map(look => ({ look, order: roll() })).sort((a, b) => a.order - b.order).map(l => l.look);
  for (const punch of punches) {
    const { areas, aim } = under(punch), before = placed[placed.length - 1], span = { from: punch.at - .05, to: punch.at + punch.seconds };
    const busy = [...KEEP, ...areas.map(a => wider(a, .008)), ...effects.filter(e => e.at < span.to && e.at + e.seconds > span.from).flatMap(e => areaOf(e) ?? [])], turned = before ? before.x : .5;
    if (!hand.length) hand = deal();
    // The next ones of the round, then the others when none of these fits. Never the same one twice running.
    const looks = new Set<PunchLook>([...punch.enemy && aim?.length ? ['label' as const] : [], ...hand, ...plain]); if (before) looks.delete(before.look);
    let found = null as Placed | null;
    for (const look of looks) {
      // The other side than the last time comes first.
      const ways = [...WAYS[look]].sort((a, b) => Number(Math.abs(SPOTS[a].x - turned) < .1) - Number(Math.abs(SPOTS[b].x - turned) < .1));
      for (const k of SMALLER) for (const way of ways) {
        if (found) break;
        const { x, y, width, height } = SPOTS[way], side = Math.abs(x - .5) < .1 ? 0 : Math.sign(x - .5), spot = { x: x + side * width * (1 - k) / 2, y, width: width * k, height: height * (side ? 1 : k) }, laid = layPunch(punch, look, spot.width * ASPECT, spot.height, measure); if (!laid) continue;
        const turn = look === 'stack' ? -.075 : look === 'label' ? (spot.x < .5 ? -.03 : .03) : look === 'word' ? -.03 : -.04, one: Placed = { ...punch, ...laid, look, x: spot.x, y: spot.y, turn, seed: seed + Math.round(punch.at * 10) }, mine = areaOfPunch(one);
        if (mine.left < .012 || mine.right > .988 || busy.some(b => touch(b, mine))) continue;
        if (look === 'label' && aim) {
          // The arrow has a way of its own: not so short that it is a dot, and never through the crosshair.
          const far = aim.map(s => Math.hypot((s.x - spot.x) * ASPECT, s.y - spot.y)), gap = aim.map(s => { const a = areaOfSight(s); return Math.max(a.left - mine.right, mine.left - a.right, (a.top - mine.bottom) / ASPECT, (mine.top - a.bottom) / ASPECT); });
          if (Math.min(...gap) < .035 || Math.max(...far) > 1.05 || aim.some(s => crosses(spot, s, CENTRE) && !touch(CENTRE, areaOfSight(s)))) continue;
          one.aim = [...aim];
        }
        found = one;
      }
      if (found) break;
    }
    if (!found) continue;
    const { look } = found; hand = hand.filter(l => l !== look);
    placed.push(found);
  }
  return placed;
}
export const punchSeed = (project: Pick<YouTubeProject, 'title'>): number => seedOf(project.title);
