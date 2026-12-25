import { confirmed } from '../auto/plan';
import { LIGHT_STEP, median, type Range } from '../auto/shots';
import { MAX_OUTRO } from '../outro';
import { countOf, createBragger, WAY, type Bragger, type Theme } from './bragger';
import { LIMITS, proven, StoryProblem, WHOLE, type Calm, type Chapter, type Line, type Material, type Narration, type Outline, type Shot, type Spoken, type StoryOptions, type YouTubeProject } from './contracts';
import { kills as killsInWords } from './phrases';
import { seedOf } from './montage';
import { fightNames, matchNames } from './texts';
import { burstOf, filmTitle } from './titles';

/**
 * Whole recordings, each in its own order: one match, or several one after another. Loading pictures, black and frozen moments go, and from clips
 * also what is no game and the long waits for the next hit. Fights run as they were, the way between them a little faster, just as much as the
 * length needs. Over all of it a man talks who thinks he is a god. A film of several clips opens with its best fight, shown for a few seconds.
 *
 * All recordings lie on one long tape with a gap between them. A moment on the tape is one number, whichever recording it is from, so everything
 * that plans the words knows nothing of recordings, only of the places where another one begins.
 *
 * The picture does not depend on the voice, so the plan can be made with guessed lengths of speech and settled with the real ones.
 */

/** The film is so long, as a share of the recording, and the way never runs faster than this. */
const SHARE = .72, FASTEST = 2;
/** Several recordings run at their own speed up to this length: they are short and full of fights. */
const COMPLETE = 16 * 60;
/** Seconds of empty tape between two recordings. More than anything that joins neighbours. */
const GAP = 60;
/** A fight begins so long before its first shot and ends so long after its last result. Two fights with less between them are one. */
const LEAD = 4, TAIL = 2, JOIN = 3;
/** Shots with less between them are one shooting. Fewer than three of them are somebody trying the gun. */
const BURST = 5, SHOOTING = 3;
/** The hello, the first word after a call, the silence before a kill, the usual silence between two lines, and the least one. */
const START = .3, AFTER = .55, HUSH = .55, PAUSE = 1.7, LEAST = .4;
/** A line that turned out longer than planned may take this much of the silence around it before anything is left out. */
const TIGHT = .16;
/** A kill that comes so soon after another one belongs to it. */
const CHAIN = 4;
/** A longer pause between two kills of one shooting gets words of its own. */
const LONG = 3.3;
/** The word that another recording begins comes with its first picture. It may begin so long before the cut when a kill follows at once. */
const INTO = .25, EARLY = 3.2;
/** So many seconds before the end a line is chosen by its length too, so that no hole stays behind it. */
const CLOSE = 16;
/** So much of the film around one fight has its own words. */
const BUSY = 14;
/** The last word ends so long before the end of the film. */
const REST = 1;
/** A window with things to take is believed when it stays open for so long. */
const LOOT = 5;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round = (v: number) => Math.round(v * 1e4) / 1e4;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
const length = (list: readonly Range[]) => sum(list.map(r => r.end - r.start));
const carve = (list: readonly Range[], from: number, to: number): Range[] => list.flatMap(r => to <= r.start || from >= r.end ? [r] : [{ start: r.start, end: from }, { start: to, end: r.end }].filter(p => p.end - p.start > .05));
const joined = (list: readonly Range[], gap: number): Range[] => { const out: Range[] = []; for (const r of [...list].sort((a, b) => a.start - b.start)) { const last = out[out.length - 1]; if (last && r.start - last.end < gap) last.end = Math.max(last.end, r.end); else out.push({ ...r }); } return out; };

/* ---- the picture ---- */

/** A result the game has shown. `number` is the number of this kill, when nothing before it may have been one too. */
type Hit = { at: number; kill: boolean; number?: number; /** So many kills ran into this one without a pause. */ run: number };
type Fight = { from: number; to: number; first: number; last: number; hits: Hit[] };
type Piece = { from: number; to: number; speed: number; at: number };
/** All times but `at`, `seconds` and `whole` are moments of the tape. */
export type Film = { pieces: Piece[]; fights: Fight[]; loot: Range[]; kills: number[]; knocks: number; /** No kill may have been missed. */ sure: boolean; seconds: number; /** Everything that can be shown, at its own speed. */ whole: number;
  /** The recordings that are seen, in order, and where each of them lies on the tape. */ parts: { material: Material; offset: number }[] };

/** So many looks at the brightness at an end may belong to a fade. */
const FADE = 5;
/** Many clips come out of black and go back into it. Seconds at one end that are darker than what follows; nothing where somebody dies in the dark. */
function faded(light: readonly number[], dies: (seconds: number) => boolean): number {
  const usual = median(light.slice(0, 8)) * .72;
  let n = 0;
  while (n < FADE && light[n] < usual) n++;
  return n && n < FADE && !dies(n * LIGHT_STEP) ? n * LIGHT_STEP : 0;
}
/** A change of the whole picture this early ends the clip's own cover. */
const COVER = .5;
/** The game has shown a result of the player here. */
const isHit = (e: Material['scan']['events'][number]) => e.own && (confirmed(e) || e.kind === 'knock');
/** A results screen lies dark over the game for so long, and what comes before it is the end of the player or the way out: neither is shown. */
const RESULTS = 2, DYING = 3;
/** What stands between the pieces of game in a clip: results, a clapper board, a test picture, a blurred change of scene. Not where a hit of the player is seen. */
function foreign({ duration, shots, events }: Material['scan']): Range[] {
  const hits = events.filter(isHit).map(e => e.result), edges = [0, ...shots.flatMap(s => [s.start, s.end]), duration];
  return Array.from({ length: edges.length / 2 }, (_, i) => ({ start: edges[2 * i], end: edges[2 * i + 1] })).filter(g => g.end - g.start > .1 && !hits.some(h => h > g.start - .3 && h < g.end + .3))
    .map(g => g.end - g.start < RESULTS || !g.start ? g : { ...g, start: Math.min(g.start, Math.max(g.start - DYING, ...hits.filter(h => h < g.start).map(h => h + TAIL))) });
}
/** What is left of a recording without its loading pictures, black moments and empty ends. */
function shown({ scan, still = [] }: Pick<Material, 'scan' | 'still'>): Range[] {
  const own = scan.events.filter(e => e.own).map(e => e.result), full = Math.floor(scan.duration / LIGHT_STEP), rest = scan.duration - full * LIGHT_STEP;
  const into = faded(scan.light, s => own.some(t => t < s + 1)), out = faded(scan.light.slice(0, full).reverse(), s => own.some(t => t > scan.duration - rest - s - .4));
  // Some clips open on their own cover: a few frames with a big title, then the whole picture changes.
  const cover = scan.jumps.filter(j => j < COVER).pop();
  let left: Range[] = [{ start: Math.max(into, cover === undefined ? 0 : cover + .04), end: scan.duration - (out ? rest + out : .05) }];
  const dark: Range[] = scan.light.flatMap((level, i) => level < 10 ? [{ start: i * LIGHT_STEP, end: (i + 1) * LIGHT_STEP }] : []);
  // A still picture is found to half a second; where the whole picture changes at once is known to the frame.
  const near = (time: number, back: number, on: number) => scan.jumps.filter(j => j > time - back && j < time + on);
  const loading = joined(still, 2.5).map(({ start, end }) => ({ start: near(start, .7, .1)[0] ?? start, end: (near(end, .1, .7).pop() ?? end) + .04 }));
  for (const { start, end } of [...joined(dark, .1).filter(d => d.end - d.start >= 1), ...loading, ...(scan.duration < WHOLE.recording ? foreign(scan) : [])]) left = carve(left, start, end);
  return left.filter((r, i, all) => r.end - r.start > (!i || i === all.length - 1 ? 3 : 1));
}

/** What happened in one recording, in its own seconds. */
function fightsOf({ scan, fired }: Material, pieces: readonly Range[]): { fights: Fight[]; results: { at: number; kill: boolean }[]; doubts: number[] } {
  const seen = (time: number) => pieces.some(p => time > p.start + .3 && time < p.end - .3), bursts: number[][] = [];
  for (const time of fired ?? []) { const last = bursts[bursts.length - 1]; if (last && time - last[last.length - 1] < BURST) last.push(time); else bursts.push([time]); }
  const own = scan.events.filter(e => e.own && seen(e.result)), results = own.filter(e => confirmed(e) || e.kind === 'knock').sort((a, b) => a.result - b.result);
  // Loot flashes like a reward. Without a shot of the player it was no kill.
  const doubts = own.filter(e => (e.kind === 'unclear' || e.kind === 'elimination' && !confirmed(e)) && (!fired?.length || fired.some(t => t > e.result - 2.5 && t < e.result + .3))).map(e => e.result);
  const spans = [
    ...results.map(e => { const burst = bursts.find(b => b[0] < e.result + .3 && b[b.length - 1] > e.result - 4), first = Math.min(e.result - .3, burst?.[0] ?? Math.max(e.start, e.result - 6)); return { first, last: Math.max(e.result, burst ? burst[burst.length - 1] : 0) }; }),
    ...bursts.filter(b => b.length >= SHOOTING && seen(b[0])).map(b => ({ first: b[0], last: b[b.length - 1] })),
  ].sort((a, b) => a.first - b.first);
  const fights: Fight[] = [];
  for (const { first, last } of spans) {
    const before = fights[fights.length - 1];
    if (before && first - LEAD - before.to < JOIN) { before.last = Math.max(before.last, last); before.to = before.last + TAIL; } else fights.push({ from: first - LEAD, to: last + TAIL, first, last, hits: [] });
  }
  return { fights, results: results.map(e => ({ at: e.result, kill: confirmed(e) })), doubts };
}

/**
 * A film of clips goes from hit to hit. A wait longer than `most` seconds loses its middle: so much stays behind a hit and before the next one.
 * A clip begins `before` its first hit and ends `end` behind its last one; the first clip leaves time for the hello, the last one for the goodbye.
 */
const CALM = { most: 24, after: 9, before: 8, end: 5, hello: 11, bye: 14 };
type Section = Range & { hits: readonly number[]; first?: boolean; last?: boolean };
/** The parts of a clip nobody would miss. */
function quiet({ start, end, hits, first, last }: Section): Range[] {
  if (!hits.length) return [];
  const head = { start, end: hits[0] - (first ? CALM.hello : CALM.before) }, tail = { start: hits[hits.length - 1] + (last ? CALM.bye : CALM.end), end };
  return [head, ...hits.slice(1).flatMap((to, i) => to - hits[i] > CALM.most ? [{ start: hits[i] + CALM.after, end: to - CALM.before }] : []), tail].filter(r => r.end - r.start > 2);
}
/** The longest of them first, and only as many as the film can spare. */
function dull(left: readonly Range[], sections: readonly Section[]): Range[] {
  const seen = (r: Range) => length(left) - length(carve(left, r.start, r.end)), out: Range[] = [];
  let spare = length(left) - WHOLE.film - 10;
  for (const { start, end } of sections.flatMap(quiet).sort((a, b) => seen(b) - seen(a))) if (spare > 2) { const to = Math.min(end, start + spare); out.push({ start, end: to }); spare -= seen({ start, end: to }); }
  return out;
}
/** So many seconds of a clip are worth showing. Enough clips are together when these fill the film. */
export function lively(material: Pick<Material, 'scan' | 'still'>): number {
  const own = shown(material);
  if (!own.length) return 0;
  return length(quiet({ start: own[0].start, end: own[own.length - 1].end, hits: material.scan.events.filter(isHit).map(e => e.result).sort((a, b) => a - b) }).reduce<Range[]>((rest, r) => carve(rest, r.start, r.end), own));
}

/** The whole picture: every piece of the recordings with its speed and its place in the film. */
export function filmOf(given: Material | readonly Material[]): Film {
  const all = [given].flat() as Material[], parts: Film['parts'] = [], left: Range[] = [], fights: Fight[] = [], results: { at: number; kill: boolean }[] = [], doubts: number[] = [], windows: Range[] = [];
  let offset = 0;
  for (const material of all) {
    const own = shown(material), found = fightsOf(material, own), on = offset, laid = (r: Range): Range => ({ start: r.start + on, end: r.end + on });
    offset += material.scan.duration + GAP;
    if (!own.length) continue;
    parts.push({ material, offset: on }); left.push(...own.map(laid)); windows.push(...(material.scan.loot ?? []).map(laid));
    fights.push(...found.fights.map(f => ({ ...f, from: f.from + on, to: f.to + on, first: f.first + on, last: f.last + on })));
    results.push(...found.results.map(r => ({ ...r, at: r.at + on }))); doubts.push(...found.doubts.map(d => d + on));
  }
  if (parts.length > 1) {
    // A whole match has its long ways by nature, they only run faster.
    const sections = parts.filter(p => p.material.scan.duration < WHOLE.recording).map(({ material, offset }): Section => { const inside = (time: number) => time >= offset && time < offset + material.scan.duration, own = left.filter(r => inside(r.start)); return { start: own[0].start, end: own[own.length - 1].end, hits: results.map(r => r.at).filter(inside), first: offset === parts[0].offset, last: offset === parts[parts.length - 1].offset }; });
    for (const { start, end } of dull(left, sections)) left.splice(0, left.length, ...carve(left, start, end));
  }
  let number = 0, run = 0, latest = -Infinity;
  for (const { at, kill } of results) {
    const hit: Hit = { at, kill, run: 0 };
    if (kill) { number++; run = at - latest < CHAIN ? run + 1 : 0; latest = at; hit.run = run; if (!doubts.some(d => d < at - .1)) hit.number = number; }
    fights.find(f => at >= f.first && at <= f.last + .01)?.hits.push(hit);
  }
  const whole = length(left), total = sum(all.map(m => m.scan.duration));
  const calm = (busy: readonly Range[]) => joined(busy, .01).reduce<Range[]>((rest, f) => carve(rest, f.start, f.end), left);
  let busy = fights.map(f => ({ start: f.from, end: f.to })), way = length(calm(busy));
  const wanted = clamp(total * SHARE, all.length > 1 ? COMPLETE : WHOLE.film + 2, LIMITS.maximum), speedFor = (seconds: number) => way / Math.max(.01, seconds - (whole - way));
  // A match full of shooting is still no longer than the limit: first only fights that were won keep their pace, then only what stands around every result.
  for (const fewer of [(f: Fight) => f.hits.length ? [{ start: f.from, end: f.to }] : [], (f: Fight) => f.hits.map(h => ({ start: Math.max(f.from, h.at - LEAD - 2), end: h.at + TAIL }))])
    if (whole > wanted && speedFor(LIMITS.maximum) > FASTEST) { busy = joined(fights.flatMap(fewer), .01); way = length(calm(busy)); }
  const speed = whole <= wanted ? 1 : clamp(speedFor(wanted), 1, whole - way + way / FASTEST > LIMITS.maximum ? clamp(speedFor(LIMITS.maximum), FASTEST, 4) : FASTEST);
  const pieces: Piece[] = [];
  let at = 0;
  for (const r of left) {
    const edges = [...new Set([r.start, r.end, ...busy.flatMap(b => [b.start, b.end]).filter(t => t > r.start + .5 && t < r.end - .5)])].sort((a, b) => a - b);
    for (let i = 1; i < edges.length; i++) {
      const from = edges[i - 1], to = edges[i], middle = (from + to) / 2, own = busy.some(b => middle > b.start && middle < b.end) ? 1 : round(speed), last = pieces[pieces.length - 1];
      if (last && last.to === from && last.speed === own) { last.to = to; } else pieces.push({ from, to, speed: own, at });
      at += (to - from) / own;
    }
  }
  const loot = joined(windows.filter(w => w.end - w.start >= LOOT && !fights.some(f => w.start < f.to && w.end > f.first)), 2);
  return { parts, fights, kills: results.filter(r => r.kill).map(r => r.at), knocks: results.length - number, sure: !doubts.length, pieces, loot, seconds: at, whole };
}
/** The second of the film that shows a moment of the tape, or the next one that is shown. */
export function filmTime({ pieces, seconds }: Pick<Film, 'pieces' | 'seconds'>, time: number): number {
  const p = pieces.find(p => time < p.to);
  return p ? p.at + Math.max(0, time - p.from) / p.speed : seconds;
}

/** Where nobody is fought, in seconds of the film: windows with things to take, and what lies between them and the fights. */
function calmOf(film: Film): Calm[] {
  const laid = (r: Range) => ({ from: round(filmTime(film, r.start)), to: round(filmTime(film, r.end)) }), loot = film.loot.map(laid).filter(r => r.to - r.from > 3);
  const way = [...loot.map(l => ({ start: l.from, end: l.to })), ...film.fights.map(f => laid({ start: f.from, end: f.to })).map(f => ({ start: f.from, end: f.to })), ...film.parts.slice(1).map(p => filmTime(film, p.offset)).map(at => ({ start: at - .5, end: at + 4 }))].reduce<Range[]>((rest, r) => carve(rest, r.start, r.end), [{ start: 0, end: film.seconds }]);
  return [...loot.map((r): Calm => ({ ...r, what: 'loot' })), ...way.filter(r => r.end - r.start > 7).map((r): Calm => ({ from: round(r.start), to: round(r.end), what: 'way' }))].sort((a, b) => a.from - b.from);
}
/** Seconds shown of a strong moment before the hello: so much around its kills, a little more before a single one, and nothing the viewer gets to see within the next minute anyway. */
const TEASER = { before: 1.3, lone: .6, after: .9, most: 6, soon: 60, /** So many of the strongest moments take turns. */ some: 5 };
const PROMISE = ['ЭТО БУДЕТ ДАЛЬШЕ', 'ДОСМОТРИ ДО ЭТОГО', 'СКОРО БУДЕТ ЖАРКО'];
/** A moment that could open the film. `rank`: its place among the moments of its recording, the strongest is 0. */
type Scene = Range & { id: string; kills: number; worth: number; rank: number };
/** The moments of every recording, no two of them with a second in common. What the first three seconds show counts most: kills, and shots from the first frame on. */
const scenesOf = (film: Film): Scene[] => film.parts.flatMap(({ material: { id }, offset }, i) => {
  const kills = film.kills.filter(k => k >= offset && k < (film.parts[i + 1]?.offset ?? Infinity)), out: Scene[] = [];
  const all = kills.map(first => {
    const run = kills.filter(k => k >= first && k - first <= TEASER.most - TEASER.before - TEASER.after), start = first - TEASER.before - (run.length > 1 ? 0 : TEASER.lone), soon = run.filter(k => k < start + 3).length;
    return { id, start, end: run[run.length - 1] + TEASER.after, kills: run.length, rank: 0, worth: run.length + soon * 2 + (film.fights.some(f => f.first < start + 1 && f.last > first - 1) ? 1 : 0) };
  }).sort((a, b) => b.worth - a.worth || b.start - a.start);
  for (const one of all) if (out.every(o => one.end <= o.start || one.start >= o.end)) out.push({ ...one, rank: out.length });
  return out;
});
/** Every recording belongs to the even or to the odd videos, by its name alone. */
const sideOf = (id: string): number => { let h = 7; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h >>> 9 & 1; };
/**
 * The moment before the hello, never one of the first recording. Only where several clips are shown: a match is told from its beginning. With the
 * number of the video the strongest moments take turns, and two videos in a row never open with the same one, whatever recordings they share: a video
 * takes the recordings of its own side, and where it has none a second best moment of the other, which nobody there would take. Without a number it is the longest row of kills.
 */
export function teaserOf(film: Film, turn?: number): Range | null {
  if (film.parts.length < 2) return null;
  const all = scenesOf(film).filter(({ start, end }) => start >= film.parts[1].offset && filmTime(film, start) > TEASER.soon && film.pieces.some(p => p.speed === 1 && p.from <= start && p.to >= end)).sort((a, b) => b.worth - a.worth || b.start - a.start);
  const own = all.filter(s => sideOf(s.id) === (turn ?? 0) % 2 && s.rank % 2 === 0), guest = all.filter(s => sideOf(s.id) !== (turn ?? 0) % 2 && s.rank % 2 === 1);
  const list = turn === undefined ? all.filter(s => s.kills > 1).sort((a, b) => b.kills - a.kills || b.start - a.start) : own.length ? own : guest, best = list[turn === undefined ? 0 : Math.floor(turn / 2) % Math.min(list.length, TEASER.some)] ?? (turn === undefined ? undefined : all[0]);
  return best ? { start: best.start, end: best.end } : null;
}
const aheadOf = (film: Film, turn?: number): number => { const teaser = teaserOf(film, turn); return teaser ? round(teaser.end - teaser.start) : 0; };

/* ---- the words ---- */

/** Where a line belongs. A call stands at the frame of its kill, `near` ends when the shooting begins, `next` comes with another recording, `bye` ends the film, everything else fills the time between. */
type Say = Line & { role: 'open' | 'way' | 'near' | 'call' | 'after' | 'loot' | 'channel' | 'next' | 'sum' | 'bye'; /** The line with the lowest rank goes when the time is too short. */ rank: number; /** The moment of the tape: the result of a call, the first shot of `near`, the beginning of another recording for `next`. */ on?: number; /** What it talks about can be seen only here. */ during?: Range };
type Plan = { whole: true; says: Say[] };
type Voice = (say: Say) => number;

/** The latest second at which words before a shooting may end: when it begins, and never into a kill. */
const nearEnd = (film: Film, fight: Fight) => Math.min(filmTime(film, fight.first) + .3, fight.hits.length ? filmTime(film, fight.hits[0].at) - HUSH : Infinity);
/** Where another recording begins at this place of the tape: the cut, and the latest second for words before its first kill. */
const cutAt = (film: Film, offset: number) => { const hit = film.fights.flatMap(f => f.hits).find(h => h.at >= offset); return { cut: filmTime(film, offset), until: hit ? filmTime(film, hit.at) - HUSH : film.seconds }; };
/** When the word about another recording begins: with its first picture, or a little before the cut when a kill follows at once. */
const enter = (film: Film, offset: number, long: number): number => { const { cut, until } = cutAt(film, offset); return Math.max(cut - EARLY, Math.min(cut + INTO, until - long)); };
/** What happens on the tape, in order: shootings, and the places where another recording begins. */
type Step = { at: number; fight?: Fight };
const stepsOf = (film: Film): Step[] => [...film.parts.slice(1).map((p): Step => ({ at: p.offset })), ...film.fights.map((fight): Step => ({ at: fight.first, fight }))].sort((a, b) => a.at - b.at);

/** Writes the whole narration from the first second to the last one. */
function write(film: Film, teller: Bragger, options: StoryOptions): Say[] {
  const says: Say[] = [], { random } = teller, total = film.seconds, linked = !!options.outro, many = film.parts.length > 1;
  const { long } = teller, used: string[] = [], looted = new Map<Range, number>();
  // Where the channel is named, as shares of the film.
  const places = !linked ? [] : many && total > WHOLE.film - 60 ? [.33, .68] : [.48];
  let free = START;
  const put = (line: Line | null, role: Say['role'], rank: number, extra: Partial<Say> = {}): number => { if (!line) return 0; says.push({ ...line, role, rank, ...extra }); return long(line); };
  const theme = (loud: boolean): Theme[] => { const open = WAY.filter(t => !used.slice(-2).includes(t) && !(loud && t === 'calm')).map(t => ({ t, order: random() * (t === 'cheat' || t === 'boast' ? .75 : 1) + used.filter(u => u === t).length * .22 })).sort((a, b) => a.order - b.order).map(o => o.t); return open; };
  /** The talk has to last to the end. In the longest films there is not enough of it, so every pause is that much longer from the beginning on. */
  const slack = () => { const { lines, seconds } = teller.left(WAY), ahead = finale - free - steps.filter(s => s.fight && filmTime(film, s.at) > free).length * BUSY; return lines ? Math.max(0, (ahead - seconds) / lines - PAUSE) : 0; };
  /** Talk until a second of the film. `loud`: there is shooting, so nobody calls it a quiet minute. */
  const fill = (until: number, first?: Theme[], loud = false) => {
    const more = slack(), pause = PAUSE + more;
    let opening = first;
    for (;;) {
      const room = until - free - 2 * (LEAST + more);
      if (room < 1.5) return;
      const at = free + pause, window = film.loot.find(w => at > filmTime(film, w.start) && at < filmTime(film, w.end) - 2 && (looted.get(w) ?? -99) < at - 16);
      let line: Line | null = null, role: Say['role'] = 'way', rank = 1, extra: Partial<Say> = {};
      if (opening) { line = teller.say(opening, { room, close: room < CLOSE }); role = 'after'; rank = 2; opening = undefined; if (!line) continue; }
      else if (places.length && at > total * places[0]) { line = teller.say(['channel'], { room }); if (line) { places.shift(); role = 'channel'; rank = 5; } }
      if (!line && window && random() < .75) { line = teller.say(['loot'], { room }); if (line) { looted.set(window, at); role = 'loot'; rank = 2; extra = { during: window }; } }
      if (!line) {
        const open = theme(loud);
        // Near the end of the free time the length decides, so more themes are asked at once.
        // Where words are scarce the same kind comes twice in a row before nothing does.
        for (const themes of [...room < CLOSE ? [open.slice(0, 4)] : [], ...open.map(t => [t]), ...more ? [WAY.filter(t => !(loud && t === 'calm'))] : []]) { line = teller.say(themes, { room, close: room < CLOSE }); if (line) { used.push(line.id.replace(/-\d+$/, '')); break; } }
      }
      if (!line) return;
      free += (role === 'after' ? AFTER : pause) + put(line, role, rank, extra);
    }
  };
  const steps = stepsOf(film), first = steps[0], bye = teller.say([linked ? 'end' : 'endPlain'], { room: Math.max(6, total * .4) }), sums = film.sure && film.kills.length > 1 ? teller.say(['sum'], { total: film.kills.length }) : null;
  /** From here on he says goodbye. A kill in the last seconds is seen without words. */
  const finale = total - REST - (bye ? long(bye) + LEAST : 0), farewell = finale - (sums ? long(sums) + LEAST : 0);
  free += put(teller.say([many ? 'helloMany' : 'hello']), 'open', 9);
  free += LEAST + put(teller.say(['start'], { room: (first ? first.fight ? nearEnd(film, first.fight) : filmTime(film, first.at) : total) - free - 1 }), 'open', 4);
  steps.forEach(({ at: tape, fight }, i) => {
    if (!fight) {
      const { cut, until } = cutAt(film, tape), last = Math.min(until, finale);
      const line = teller.say(['next'], { room: last - cut - INTO }) ?? teller.say(['next'], { room: last - Math.max(cut - EARLY, free + LEAST) }) ?? teller.say(['next'], { short: true });
      if (!line) return fill(cut);
      const begin = Math.max(free + LEAST, enter(film, tape, long(line)));
      if (begin + long(line) > finale) return;
      fill(begin); free = begin + put(line, 'next', 7, { on: tape });
      return;
    }
    // Whoever is only knocked down is still there.
    const won = fight.hits.some(h => h.kill), limit = Math.min(nearEnd(film, fight), finale), room = Math.min(limit - free - LEAST, limit - filmTime(film, fight.from) + 2);
    const near = room > 1 ? teller.say([won ? 'before' : 'tense'], { room }) : null;
    fill(near ? limit - long(near) : limit);
    if (near) { put(near, 'near', 3, { on: fight.first }); free = limit; }
    let before = fight.first;
    fight.hits.forEach((hit, k) => {
      const at = filmTime(film, hit.at), next = fight.hits[k + 1], then = steps[i + 1];
      // A shooting that goes on and on, or a long way to the next kill of one fight.
      if (at - free > LONG) fill(Math.min(at - HUSH, finale), k % 2 && at - free >= 5.5 || !fight.hits.slice(k).some(h => h.kill) ? undefined : ['duel'], true);
      if (at < free + .05) return;
      const space = Math.min(next ? filmTime(film, next.at) - at - .3 : Infinity, finale - at), themes: Theme[] = !hit.kill ? ['knock'] : hit.run > 1 ? ['more'] : hit.run ? ['multi'] : hit.number && countOf(hit.number) && random() < .55 ? [countOf(hit.number)!] : ['kill'];
      // Words about the last hit of a recording end with it. Where no line is short enough the shortest one runs over: better than a kill without a word.
      const cut = !next && then && !then.fight ? filmTime(film, then.at) - at : Infinity, room = Math.min(space, cut), plain: Theme[] = [hit.kill ? 'kill' : 'knock'];
      const said = put(teller.say(themes, { room }) ?? (hit.kill ? teller.say(plain, { room }) : null) ?? (cut < space ? teller.say(plain, { room: space, short: true }) : null), 'call', 8, { on: hit.at });
      if (said) free = at + said;
      before = hit.at;
    });
    // A shooting that hits nobody is no reason to be silent.
    const over = filmTime(film, Math.max(before, fight.last)), next = steps[i + 1], wild = fight.last - before > LEAD, soon = next?.fight && next.fight.hits.some(h => h.kill) && next.at - fight.last < 150;
    if (!won && over - free > LONG) fill(Math.min(over, finale), undefined, true);
    free = Math.max(free, won ? 0 : over + .3);
    const more = Math.min(next ? next.fight ? nearEnd(film, next.fight) : filmTime(film, next.at) : total - 8, finale) - free;
    if (more > 3 && !(won && wild) && (won || random() < .85)) { const said = put(teller.say(won ? ['quiet'] : soon ? ['duel'] : ['shots'], { room: more - 2 * LEAST, close: more < CLOSE }), 'after', 2); if (said) free += AFTER + said; }
  });
  // A film that ends with a kill has no time for a sum.
  const counted = sums && farewell > free + LEAST;
  if (counted || !sums) fill(farewell); else fill(finale);
  if (counted) put(sums, 'sum', 2);
  put(bye, 'bye', 9);
  return says;
}

type Placed = { say: Say; at: number; seconds: number };
/** Every line gets its second. What stands at a moment of the picture stands there, the rest shares the time in between. */
function settle(says: readonly Say[], film: Film, voice: Voice): Placed[] {
  const out: Placed[] = [], open = says.filter(s => voice(s) > .05);
  let free = START - LEAST, first = true, waiting: Say[] = [];
  const spread = (until: number) => {
    for (let lines = waiting; lines.length; ) {
      const space = until - free, talk = sum(lines.map(voice)), rest = space - talk, close = (say: Say, i: number) => !i && (say.role === 'after' || first);
      // Lines that answer what has just happened follow at once, all others share what is left.
      const head = close(lines[0], 0) ? first ? LEAST : AFTER : 0, pair = first && lines[1]?.role === 'open' ? .55 : 0, shares = lines.length + 1 - Number(head > 0) - Number(pair > 0), pause = (rest - head - pair) / shares;
      if (pause < TIGHT) {
        // The least important line goes, and of several such the shortest one that is enough, so that no hole is left.
        const rank = Math.min(...lines.map(l => l.rank)), open = lines.filter(l => l.rank === rank), over = (TIGHT - pause) * shares, enough = open.filter(l => voice(l) >= over), least = enough.length ? enough.reduce((a, b) => voice(b) < voice(a) ? b : a) : open.reduce((a, b) => voice(b) > voice(a) ? b : a);
        lines = lines.filter(l => l !== least); continue;
      }
      let at = free;
      const row = lines.map((say, i) => { at += i === 0 && head ? head : i === 1 && pair ? pair : pause; const one = { say, at, seconds: voice(say) }; at += one.seconds; return one; });
      // What talks about something that can be seen must not come before or after it.
      const lost = row.find(({ say, at }) => say.during && (at < filmTime(film, say.during.start) - .5 || at > filmTime(film, say.during.end)));
      if (lost) { lines = lines.filter(l => l !== lost.say); continue; }
      out.push(...row); break;
    }
    waiting = [];
  };
  // Nothing comes before the hello, not even a kill.
  const hello = open.find(s => s.role === 'open'), greeted = hello ? START + voice(hello) + .1 : 0;
  const total = film.seconds, tail = open.filter(s => s.role === 'bye' || s.role === 'sum'), bye = tail.find(s => s.role === 'bye'), finale = total - REST - (bye ? voice(bye) + LEAST : 0);
  for (const [i, say] of open.entries()) {
    if (say.role === 'bye' || say.role === 'sum') continue;
    if (say.on === undefined) { waiting.push(say); continue; }
    const long = voice(say), ends = out.length ? out[out.length - 1].at + out[out.length - 1].seconds : 0;
    if (say.role === 'next') {
      const at = Math.max(greeted, ends + LEAST, enter(film, say.on, long));
      if (at + long > finale) continue;
      spread(at); out.push({ say, at, seconds: long }); free = at + long; first = false; continue;
    }
    const fight = film.fights.find(f => say.on! >= f.first - .01 && say.on! <= f.last + .01);
    if (!fight) continue;
    const at = say.role === 'call' ? filmTime(film, say.on) : nearEnd(film, fight) - long, next = open.slice(i + 1).find(s => s.role === 'call');
    if (at < Math.max(greeted, ends + .08) || at + long > finale || say.role === 'near' && next && at + long > filmTime(film, next.on!) - .3) continue;
    spread(at - (say.role === 'call' ? HUSH - LEAST : 0));
    out.push({ say, at, seconds: long }); free = at + long; first = false;
  }
  let end = total - REST;
  const last: Placed[] = [];
  for (const say of [...tail].reverse()) { const long = voice(say), busy = out.length ? out[out.length - 1].at + out[out.length - 1].seconds : 0; if (end - long < busy + LEAST) continue; last.unshift({ say, at: end - long, seconds: long }); end -= long + LEAST + .2; }
  spread(last.length ? last[0].at : end);
  return [...out, ...last].sort((a, b) => a.at - b.at);
}

/* ---- the two steps ---- */

export function outlineWhole(material: readonly Material[], options: StoryOptions, seed = 1): Outline {
  if (!material.length) throw new StoryProblem('Добавь запись матча.');
  const long = material.find(m => m.scan.duration > LIMITS.recordingSeconds + 1);
  if (long) throw new StoryProblem(`Запись «${long.name}» длиннее ${LIMITS.recordingSeconds / 60} минут. Обрежь её или раздели на части.`);
  const film = filmOf(material), known = proven(film.parts.map(p => p.material));
  if (film.seconds < LIMITS.minimum) throw new StoryProblem(`${material.length > 1 ? 'В записях' : `В записи «${material[0].name}»`} меньше ${LIMITS.minimum} секунд игры. Возьми запись целой катки.`);
  const teller = createBragger(seed, options.whole.before, !known.whole, options.whole.voice, !known.sight), says = options.narrator ? write(film, teller, options) : [], placed = new Set(settle(says, film, teller.long).map(p => p.say.id)), kept = says.filter(s => placed.has(s.id));
  const clocks = clocksOf(film), burst = burstOf(clocks);
  return {
    title: filmTitle({ kills: film.kills.length, seconds: film.seconds, recordings: film.parts.length, ...known, best: Math.max(...clocks.map(c => c.length)), ...(burst ? { burst } : {}) }, seed, options.whole.titles, options.whole.turn), lines: kept.map(({ id, spoken, shown, style }) => ({ id, spoken, shown, style })), beats: [{ whole: true, says: kept } satisfies Plan],
    facts: { eliminations: film.kills.length, knocks: film.knocks, recordings: film.parts.length, seconds: film.seconds + aheadOf(film, options.whole.turn) },
  };
}

/** The eliminations of every recording by its own clock. */
const clocksOf = ({ parts, kills }: Pick<ReturnType<typeof filmOf>, 'parts' | 'kills'>): number[][] => parts.map(({ offset }, i) => kills.filter(k => k >= offset && k < (parts[i + 1]?.offset ?? Infinity)).map(k => k - offset));
/** A chapter of a fight begins a moment before its first elimination. */
const BEFORE = 3;
/** The sound of a recording runs at its own speed under a faster picture. In short pieces it never gets far from it. */
const STEP = 4;
export function layOutWhole(outline: Outline, material: readonly Material[], spoken: readonly Spoken[], options: StoryOptions): YouTubeProject {
  const film = filmOf(material), [plan] = outline.beats as readonly Plan[], words = new Map(outline.lines.map(l => [l.id, l])), seconds = new Map(spoken.map(s => [s.id, s.pcm.length / s.rate]));
  if (!plan?.whole) throw new StoryProblem('Записи изменились. Собери план видео заново.');
  // Words the person has written stay as long as possible.
  const says = plan.says.map((say): Say => { const line = words.get(say.id); return !line || line.spoken === say.spoken && line.shown === say.shown ? say : { ...say, ...line, rank: say.rank + 3 }; });
  const placed = options.narrator ? settle(says, film, say => seconds.get(say.id) ?? 0) : [];
  // The best fight stands before everything else, without kills of its own: they count where they are told. All the rest comes so much later.
  const teaser = teaserOf(film, options.whole.turn), ahead = aheadOf(film, options.whole.turn);
  const narration: Narration[] = placed.map(({ say: { id, spoken, shown, style }, at, seconds }) => ({ id, spoken, shown, style, at: round(at + ahead), seconds }));
  const partOf = (time: number) => film.parts.reduce((a, b) => b.offset <= time + 1e-6 ? b : a);
  const told = film.pieces.flatMap(({ from, to, speed }) => {
    const pieces = speed > 1 && options.whole.recorded ? Math.max(1, Math.round((to - from) / STEP)) : 1, edge = (i: number) => i === pieces ? to : from + (to - from) * i / pieces, { material: { id }, offset } = partOf(from);
    return Array.from({ length: pieces }, (_, i): Omit<Shot, 'id'> => { const own = film.kills.filter(k => k >= edge(i) && k < edge(i + 1)).map(k => k - offset); return { sourceId: id, from: Math.max(0, edge(i) - offset), to: edge(i + 1) - offset, speed, sound: 1, ...(own.length ? { kills: own } : {}) }; });
  }), shots = [...(teaser ? [{ sourceId: partOf(teaser.start).material.id, from: teaser.start - partOf(teaser.start).offset, to: teaser.end - partOf(teaser.start).offset, speed: 1, sound: 1 }] : []), ...told].map((shot, i): Shot => ({ id: `shot-${i + 1}`, ...shot }));
  const { parts } = film, many = parts.length > 1, clocks = clocksOf(film), killsIn = (i: number) => clocks[i].length, cuts = parts.map((p, i) => i ? filmTime(film, p.offset) + ahead : 0);
  const names = matchNames(clocks, seedOf(outline.title)), chapters: Chapter[] = many ? cuts.map((at, i) => ({ at, title: names[i] }))
    : [{ at: 0, title: 'Захожу в Метро' }, ...fightNames(film.kills).map(({ at, title }) => ({ at: Math.max(0, filmTime(film, at) - BEFORE), title }))];
  const large = median(parts.map(({ material: { scan } }) => Math.min(scan.width, scan.height))) >= 900, fluent = median(parts.map(({ material: { scan } }) => scan.fps)) > 45, bye = placed[placed.length - 1];
  return {
    version: 1, width: large ? 1920 : 1280, height: large ? 1080 : 720, fps: fluent ? 60 : 30, shots, narration,
    // Between two recordings the viewer sees and hears that another match begins.
    cards: many ? [...(teaser ? [{ kind: 'accent' as const, at: .3, seconds: round(ahead - .6), text: PROMISE[film.kills.length % PROMISE.length] }] : []), ...cuts.slice(1).map((at, i) => { const n = killsIn(i + 1); return { kind: 'chapter' as const, at: round(at + .3), seconds: 3, text: `Катка ${i + 2}`, ...(n > 2 ? { note: `впереди ${killsInWords(n)[1]}` } : {}) }; }).filter(c => c.at + c.seconds < film.seconds + ahead)] : [],
    cues: many ? [...(teaser ? [ahead] : []), ...cuts.slice(1)].map(at => ({ kind: 'whoosh' as const, at: round(at), gain: .6 })) : [], chapters,
    outro: options.outro && { ...options.outro, seconds: round(Math.min(MAX_OUTRO, film.seconds - .5, Math.max(options.outro.seconds, bye?.say.role === 'bye' ? film.seconds - bye.at : 0))) },
    music: options.music ? { alone: .22, under: .09 } : null, gameUnder: .4, logoOpacity: options.logoOpacity, counter: options.counter, title: outline.title, whole: true, calm: calmOf(film).map(c => ({ ...c, from: round(c.from + ahead), to: round(c.to + ahead) })),
  };
}
