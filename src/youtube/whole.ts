import { confirmed } from '../auto/plan';
import { LIGHT_STEP, type Range } from '../auto/shots';
import { MAX_OUTRO } from '../outro';
import { countOf, createBragger, WAY, type Bragger, type Theme } from './bragger';
import { LIMITS, StoryProblem, WHOLE, type Chapter, type Line, type Material, type Narration, type Outline, type Shot, type Spoken, type StoryOptions, type YouTubeProject } from './contracts';
import { estimate } from './phrases';
import { wholeTitle } from './texts';

/**
 * One whole match, from the beginning to the end and in its own order. Only loading pictures, black and frozen moments go. Fights run as they
 * were, the way between them a little faster, just as much as the length needs. Over all of it a man talks who thinks he is a god.
 *
 * The picture does not depend on the voice, so the plan can be made with guessed lengths of speech and settled with the real ones.
 */

/** The film is so long, as a share of the recording, and the way never runs faster than this. */
const SHARE = .72, FASTEST = 2;
/** A fight begins so long before its first shot and ends so long after its last result. Two fights with less between them are one. */
const LEAD = 4, TAIL = 2, JOIN = 3;
/** Shots with less between them are one shooting. Fewer than three of them are somebody trying the gun. */
const BURST = 5, SHOOTING = 3;
/** The hello, the first word after a call, the silence before a kill, the usual silence between two lines, and the least one. */
const START = .3, AFTER = .55, HUSH = .55, PAUSE = 1.7, LEAST = .4;
/** A kill that comes so soon after another one belongs to it. */
const CHAIN = 4;
/** Nobody can be silent for longer than this while nothing happens, so a shooting that goes on gets words too. */
const LONG = 8;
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
export type Film = { pieces: Piece[]; fights: Fight[]; loot: Range[]; kills: number[]; knocks: number; /** No kill may have been missed. */ sure: boolean; seconds: number; /** Everything that can be shown, at its own speed. */ whole: number };

/** What is left of a recording without its loading pictures, black moments and empty ends. */
function shown({ scan, still = [] }: Material): Range[] {
  let left: Range[] = [{ start: 0, end: scan.duration - .05 }];
  const dark: Range[] = scan.light.flatMap((level, i) => level < 10 ? [{ start: i * LIGHT_STEP, end: (i + 1) * LIGHT_STEP }] : []);
  // A still picture is found to half a second; where the whole picture changes at once is known to the frame.
  const near = (time: number, back: number, on: number) => scan.jumps.filter(j => j > time - back && j < time + on);
  const loading = joined(still, 2.5).map(({ start, end }) => ({ start: near(start, .7, .1)[0] ?? start, end: (near(end, .1, .7).pop() ?? end) + .04 }));
  for (const { start, end } of [...joined(dark, .1).filter(d => d.end - d.start >= 1), ...loading]) left = carve(left, start, end);
  return left.filter((r, i, all) => r.end - r.start > (!i || i === all.length - 1 ? 3 : 1));
}

function fightsOf({ scan, fired }: Material, pieces: readonly Range[]): Pick<Film, 'fights' | 'kills' | 'knocks' | 'sure'> {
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
  let number = 0, run = 0, latest = -Infinity;
  for (const e of results) {
    const kill = confirmed(e), hit: Hit = { at: e.result, kill, run: 0 };
    if (kill) { number++; run = e.result - latest < CHAIN ? run + 1 : 0; latest = e.result; hit.run = run; if (!doubts.some(d => d < e.result - .1)) hit.number = number; }
    fights.find(f => e.result >= f.first && e.result <= f.last + .01)?.hits.push(hit);
  }
  return { fights, kills: results.filter(confirmed).map(e => e.result), knocks: results.length - number, sure: !doubts.length };
}

/** The whole picture: every piece of the match with its speed and its place in the film. */
export function filmOf(material: Material): Film {
  const { scan } = material, left = shown(material), found = fightsOf(material, left), whole = length(left);
  const calm = (busy: readonly Range[]) => joined(busy, .01).reduce<Range[]>((rest, f) => carve(rest, f.start, f.end), left);
  let busy = found.fights.map(f => ({ start: f.from, end: f.to })), way = length(calm(busy));
  const wanted = clamp(scan.duration * SHARE, WHOLE.film + 2, LIMITS.maximum), speedFor = (seconds: number) => way / Math.max(.01, seconds - (whole - way));
  // A match full of shooting is still no longer than the limit: first only fights that were won keep their pace, then only what stands around every result.
  for (const fewer of [(f: Fight) => f.hits.length ? [{ start: f.from, end: f.to }] : [], (f: Fight) => f.hits.map(h => ({ start: Math.max(f.from, h.at - LEAD - 2), end: h.at + TAIL }))])
    if (whole > wanted && speedFor(LIMITS.maximum) > FASTEST) { busy = joined(found.fights.flatMap(fewer), .01); way = length(calm(busy)); }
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
  const loot = joined((scan.loot ?? []).filter(w => w.end - w.start >= LOOT && !found.fights.some(f => w.start < f.to && w.end > f.first)), 2);
  return { ...found, pieces, loot, seconds: at, whole };
}
/** The second of the film that shows a moment of the recording, or the next one that is shown. */
export function filmTime({ pieces, seconds }: Pick<Film, 'pieces' | 'seconds'>, time: number): number {
  const p = pieces.find(p => time < p.to);
  return p ? p.at + Math.max(0, time - p.from) / p.speed : seconds;
}

/* ---- the words ---- */

/** Where a line belongs. A call stands at the frame of its kill, `near` ends when the shooting begins, `bye` ends the film, everything else fills the time between. */
type Say = Line & { role: 'open' | 'way' | 'near' | 'call' | 'after' | 'loot' | 'channel' | 'sum' | 'bye'; /** The line with the lowest rank goes when the time is too short. */ rank: number; /** The moment of the recording: the result of a call, the first shot of `near`. */ on?: number; /** What it talks about can be seen only here. */ during?: Range };
type Plan = { whole: true; says: Say[] };
type Voice = (say: Say) => number;

/** The latest second at which words before a shooting may end: when it begins, and never into a kill. */
const nearEnd = (film: Film, fight: Fight) => Math.min(filmTime(film, fight.first) + .3, fight.hits.length ? filmTime(film, fight.hits[0].at) - HUSH : Infinity);

/** Writes the whole narration from the first second to the last one. */
function write(film: Film, teller: Bragger, options: StoryOptions): Say[] {
  const says: Say[] = [], { random } = teller, total = film.seconds, linked = !!options.outro;
  const long = (say: Line) => estimate(say.spoken), used: Theme[] = [], looted = new Map<Range, number>();
  let free = START, channel = !linked;
  const put = (line: Line | null, role: Say['role'], rank: number, extra: Partial<Say> = {}): number => { if (!line) return 0; says.push({ ...line, role, rank, ...extra }); return long(line); };
  const theme = (): Theme[] => { const open = WAY.filter(t => !used.slice(-2).includes(t)).map(t => ({ t, order: random() * (t === 'cheat' || t === 'boast' ? .75 : 1) + used.filter(u => u === t).length * .22 })).sort((a, b) => a.order - b.order).map(o => o.t); return open; };
  /** Talk until a second of the film. */
  const fill = (until: number, first?: Theme[]) => {
    let opening = first;
    for (;;) {
      const room = until - free - 2 * LEAST;
      if (room < 1.5) return;
      const at = free + PAUSE, window = film.loot.find(w => at > filmTime(film, w.start) && at < filmTime(film, w.end) - 2 && (looted.get(w) ?? -99) < at - 16);
      let line: Line | null = null, role: Say['role'] = 'way', rank = 1, extra: Partial<Say> = {};
      if (opening) { line = teller.say(opening, { room }); role = 'after'; rank = 2; opening = undefined; if (!line) continue; }
      else if (!channel && at > total * .48) { line = teller.say(['channel'], { room }); if (line) { channel = true; role = 'channel'; rank = 5; } }
      if (!line && window && random() < .75) { line = teller.say(['loot'], { room }); if (line) { looted.set(window, at); role = 'loot'; rank = 2; extra = { during: window }; } }
      if (!line) for (const t of theme()) { line = teller.say([t], { room }); if (line) { used.push(t); break; } }
      if (!line) return;
      free += (role === 'after' ? AFTER : PAUSE) + put(line, role, rank, extra);
    }
  };
  free += put(teller.say(['hello']), 'open', 9);
  free += LEAST + put(teller.say(['start'], { room: (film.fights.length ? nearEnd(film, film.fights[0]) : total) - free - 1 }), 'open', 4);
  const bye = teller.say([linked ? 'end' : 'endPlain'], { room: Math.max(6, total * .4) }), sums = film.sure && film.kills.length > 1 ? teller.say(['sum'], { total: film.kills.length }) : null;
  film.fights.forEach((fight, i) => {
    const won = fight.hits.length > 0, limit = nearEnd(film, fight), room = Math.min(limit - free - LEAST, limit - filmTime(film, fight.from) + 2);
    const near = room > 1 ? teller.say([won ? 'before' : 'tense'], { room }) : null;
    fill(near ? limit - long(near) : limit);
    if (near) { put(near, 'near', 3, { on: fight.first }); free = limit; }
    let before = fight.first;
    fight.hits.forEach((hit, k) => {
      const at = filmTime(film, hit.at), next = fight.hits[k + 1];
      // A shooting that goes on and on, or a long way to the next kill of one fight.
      if (at - free > LONG) fill(at - HUSH, k ? undefined : ['duel']);
      if (at < free + .05) return;
      const space = next ? filmTime(film, next.at) - at - .3 : Infinity, themes: Theme[] = !hit.kill ? ['knock'] : hit.run > 1 ? ['more', 'multi'] : hit.run ? ['multi'] : hit.number && countOf(hit.number) && random() < .55 ? [countOf(hit.number)!] : ['kill'];
      const said = put(teller.say(themes, { room: space }) ?? (hit.kill ? teller.say(['kill'], { room: space }) : null), 'call', 8, { on: hit.at });
      if (said) free = at + said;
      before = hit.at;
    });
    const over = filmTime(film, Math.max(before, fight.last)), next = film.fights[i + 1], soon = next && next.hits.length > 0 && next.first - fight.last < 150;
    free = Math.max(free, won ? 0 : over + .3);
    const more = (next ? nearEnd(film, next) : total - 8) - free;
    if (more > 7 && (won || random() < .85)) fill(free + Math.min(more, 9), [...won ? ['quiet'] as const : soon ? ['duel'] as const : ['shots'] as const]);
  });
  const farewell = total - REST - (bye ? long(bye) : 0) - (sums ? long(sums) + LEAST : 0);
  // A match that ends with a kill has no time for a sum.
  const counted = sums && farewell > free + LEAST;
  if (counted || !sums) fill(farewell); else fill(farewell + long(sums) + LEAST);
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
      if (pause < LEAST - .02) { const least = lines.reduce((a, b) => b.rank < a.rank || b.rank === a.rank && voice(b) > voice(a) ? b : a); lines = lines.filter(l => l !== least); continue; }
      let at = free;
      const row = lines.map((say, i) => { at += i === 0 && head ? head : i === 1 && pair ? pair : pause; const one = { say, at, seconds: voice(say) }; at += one.seconds; return one; });
      // What talks about something that can be seen must not come before or after it.
      const lost = row.find(({ say, at }) => say.during && (at < filmTime(film, say.during.start) - .5 || at > filmTime(film, say.during.end)));
      if (lost) { lines = lines.filter(l => l !== lost.say); continue; }
      out.push(...row); break;
    }
    waiting = [];
  };
  const total = film.seconds, tail = open.filter(s => s.role === 'bye' || s.role === 'sum');
  for (const [i, say] of open.entries()) {
    if (say.role === 'bye' || say.role === 'sum') continue;
    if (say.on === undefined) { waiting.push(say); continue; }
    const long = voice(say), fight = film.fights.find(f => say.on! >= f.first - .01 && say.on! <= f.last + .01);
    if (!fight) continue;
    const at = say.role === 'call' ? filmTime(film, say.on) : nearEnd(film, fight) - long, next = open.slice(i + 1).find(s => s.role === 'call');
    const ends = out.length ? out[out.length - 1].at + out[out.length - 1].seconds : 0;
    if (at < ends + .08 || say.role === 'near' && next && at + long > filmTime(film, next.on!) - .3) continue;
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

const NUMBERS = ['Первый', 'Второй', 'Третий', 'Четвёртый', 'Пятый', 'Шестой', 'Седьмой', 'Восьмой', 'Девятый', 'Десятый'];
/** The longest recording is the match. The others stay outside, and the runner says so. */
export const matchOf = (material: readonly Material[]): Material => material.reduce((a, b) => b.scan.duration > a.scan.duration ? b : a);

export function outlineWhole(material: readonly Material[], options: StoryOptions, seed = 1): Outline {
  if (!material.length) throw new StoryProblem('Добавь запись матча.');
  const match = matchOf(material);
  if (match.scan.duration > LIMITS.recordingSeconds + 1) throw new StoryProblem(`Запись «${match.name}» длиннее ${LIMITS.recordingSeconds / 60} минут. Обрежь её или раздели на части.`);
  const film = filmOf(match);
  if (film.seconds < LIMITS.minimum) throw new StoryProblem(`В записи «${match.name}» меньше ${LIMITS.minimum} секунд игры. Возьми запись целой катки.`);
  const says = options.narrator ? write(film, createBragger(seed, options.whole?.before), options) : [], placed = new Set(settle(says, film, say => estimate(say.spoken)).map(p => p.say.id)), kept = says.filter(s => placed.has(s.id));
  return {
    title: wholeTitle(film.kills.length, seed), lines: kept.map(({ id, spoken, shown, style }) => ({ id, spoken, shown, style })), beats: [{ whole: true, says: kept } satisfies Plan],
    facts: { eliminations: film.kills.length, knocks: film.knocks, recordings: 1, seconds: film.seconds },
  };
}

/** The sound of a recording runs at its own speed under a faster picture. In short pieces it never gets far from it. */
const STEP = 4;
export function layOutWhole(outline: Outline, material: readonly Material[], spoken: readonly Spoken[], options: StoryOptions): YouTubeProject {
  const match = matchOf(material), { scan } = match, film = filmOf(match), [plan] = outline.beats as readonly Plan[], words = new Map(outline.lines.map(l => [l.id, l])), seconds = new Map(spoken.map(s => [s.id, s.pcm.length / s.rate]));
  if (!plan?.whole) throw new StoryProblem('Записи изменились. Собери план видео заново.');
  // Words the person has written stay as long as possible.
  const says = plan.says.map((say): Say => { const line = words.get(say.id); return !line || line.spoken === say.spoken && line.shown === say.shown ? say : { ...say, ...line, rank: say.rank + 3 }; });
  const placed = options.narrator ? settle(says, film, say => seconds.get(say.id) ?? 0) : [];
  const narration: Narration[] = placed.map(({ say: { id, spoken, shown, style }, at, seconds }) => ({ id, spoken, shown, style, at: round(at), seconds }));
  const shots = film.pieces.flatMap(({ from, to, speed }) => {
    const parts = speed > 1 && options.whole?.recorded ? Math.max(1, Math.round((to - from) / STEP)) : 1, edge = (i: number) => i === parts ? to : from + (to - from) * i / parts;
    return Array.from({ length: parts }, (_, i): Omit<Shot, 'id'> => { const own = film.kills.filter(k => k >= edge(i) && k < edge(i + 1)); return { sourceId: match.id, from: edge(i), to: edge(i + 1), speed, sound: 1, ...(own.length ? { kills: own } : {}) }; });
  }).map((shot, i): Shot => ({ id: `shot-${i + 1}`, ...shot }));
  const chapters: Chapter[] = [{ at: 0, title: 'Начало катки' }, ...film.kills.map((k, i) => ({ at: filmTime(film, k), title: `${NUMBERS[i] ?? `${i + 1}-й`} килл` }))];
  const large = Math.min(scan.width, scan.height) >= 900, bye = placed[placed.length - 1];
  return {
    version: 1, width: large ? 1920 : 1280, height: large ? 1080 : 720, fps: scan.fps > 45 ? 60 : 30, shots, narration, cards: [], cues: [], chapters,
    outro: options.outro && { ...options.outro, seconds: round(Math.min(MAX_OUTRO, film.seconds - .5, Math.max(options.outro.seconds, bye?.say.role === 'bye' ? film.seconds - bye.at : 0))) },
    music: options.music ? { alone: .22, under: .09 } : null, gameUnder: .4, logoOpacity: options.logoOpacity, counter: options.counter, title: outline.title, whole: true,
  };
}
