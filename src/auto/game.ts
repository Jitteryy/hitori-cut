import type { FightEvent } from './events';
import { LOOK, median, type Range } from './shots';

/**
 * What is the game and what is not: a desktop, a launcher, a loading picture, the lobby, results, a test picture, somebody's intro. In the game its
 * map, buttons, weapons and health bar leave the same light and dark edges over the whole width, whatever happens behind them. They are learnt around
 * the player's own hits, because there it is surely the game: of a clip with a long advert most of the recording may be something else.
 */
/** So many looks a second are enough, and a long match stays small in memory. */
export const GAME_LOOKS = 5;
/** How much a point differs from its surroundings, in 1/25 of a grey level. */
const EDGE = 5 * 25;
/** Seconds around a hit that are surely the game. */
const AROUND = 4;
/** A point belongs to the buttons when it keeps its sign in so many looks, and with fewer such points nothing can be said. */
const STEADY = .7, ENOUGH = 150;
/** With fewer of the buttons than this share of what is usual it is not the game. A scope, a ride and an open bag leave more of them. While names of a channel still count as buttons, everything looks more like the game. */
const GONE = .45, DOUBT = .6;
/** So many looks a hole has at least, and so many seconds a piece of game between two holes, unless there is a hit in it. A clip's own cover is often one frame of the game. */
const HOLE = 2, PIECE = 1.2;
/** A shorter hole is a change of scene. Where that begins and ends is known better than by these looks. */
const CHANGE = 1.3, SURELY = .25;
/** Adverts stand at the two ends of a clip: so many seconds from an end everything beyond the last strange picture goes, even what looks like the game. Subtitles that begin at once are an advert too. */
const END = 45, STRANGE = .4, AT_ONCE = 3, PAUSE = 4;
/** A hit this close behind a strange picture was made under it. */
const UNDER = .8;

const isHit = (e: FightEvent) => e.own && (e.kind === 'elimination' || e.kind === 'knock');

export function createGame() {
  const { width, height } = LOOK, columns = width - 4, rows = height - 4, size = columns * rows, times: number[] = [], edges: Uint8Array[] = [], sums = new Int32Array(width * height);
  const sign = (n: number, i: number) => edges[n][i >> 2] >> (i & 3) * 2 & 3;
  /** The points that keep one sign in these looks, with that sign: 1 is light, 2 is dark. */
  const steady = (looks: readonly number[], share: number): Uint8Array => {
    const light = new Int32Array(size), dark = new Int32Array(size), kept = new Uint8Array(size);
    for (const n of looks) for (let i = 0; i < size; i++) { const s = sign(n, i); if (s === 1) light[i]++; else if (s === 2) dark[i]++; }
    for (let i = 0; i < size; i++) if (Math.abs(light[i] - dark[i]) > share * looks.length) kept[i] = light[i] > dark[i] ? 1 : 2;
    return kept;
  };
  /** How much of the buttons is in every look, 1 is usual. Empty when they cannot be told. */
  function there(hits: readonly number[]): number[] {
    const all = times.map((_, n) => n), near = all.filter(n => hits.some(h => Math.abs(times[n] - h) <= AROUND)), sure = near.length >= 4 * GAME_LOOKS ? near : all, usual = steady(sure, STEADY);
    const count = (): number[] => {
      const points = Array.from(usual.keys()).filter(i => usual[i]);
      if (points.length < ENOUGH) return [];
      const seen = all.map(n => points.reduce((sum, i) => sum + Number(sign(n, i) === usual[i]), 0)), level = median(sure.map(n => seen[n])) || 1;
      return seen.map(v => v / level);
    };
    const first = count(), low = all.filter(n => first[n] < DOUBT);
    if (low.length < GAME_LOOKS) return first;
    // What also stands there without the game is no button: the frame of an emulator, a channel's name over the whole clip.
    const other = steady(low, STEADY), before = usual.slice();
    for (let i = 0; i < size; i++) if (other[i] && other[i] === usual[i]) usual[i] = 0;
    const second = count();
    if (second.length) return second;
    usual.set(before); return first;
  }
  return {
    /** Grey 160×90 frames, GAME_LOOKS a second. */
    add(time: number, grey: Uint8Array): void {
      const edge = new Uint8Array(Math.ceil(size / 4));
      for (let y = 0; y < height; y++) for (let x = 2, at = y * width + x; x < width - 2; x++, at++) sums[at] = grey[at - 2] + grey[at - 1] + grey[at] + grey[at + 1] + grey[at + 2];
      for (let y = 0, i = 0; y < rows; y++) for (let x = 2, at = (y + 2) * width + x; x < width - 2; x++, at++, i++) {
        const apart = 25 * grey[at] - sums[at - 2 * width] - sums[at - width] - sums[at] - sums[at + width] - sums[at + 2 * width];
        edge[i >> 2] |= (apart > EDGE ? 1 : apart < -EDGE ? 2 : 0) << (i & 3) * 2;
      }
      times.push(time); edges.push(edge);
    },
    there,
    /** The stretches that are surely the game. `jumps` are the moments when the whole picture changed at once, `shots` the stretches between changes of scene. `words` are somebody's subtitles. Null when it cannot be told. */
    played(events: readonly FightEvent[], shots: readonly Range[], jumps: readonly number[], duration: number, words: readonly Range[] = []): Range[] | null {
      const hits = events.filter(isHit).map(e => e.result), seen = there(hits), holes: Range[] = [], last = times.length - 1, changes = outside(shots, duration);
      if (seen.length < 4 * GAME_LOOKS) return null;
      for (let i = 0; i <= last; i++) {
        if (seen[i] >= GONE) continue;
        let to = i;
        for (let j = i + 1; j <= last && j - to <= HOLE; j++) if (seen[j] < GONE) to = j;
        // Between two looks a cut is known to the frame. Without one the whole step goes: rather a little less of the game.
        const from = i ? times[i - 1] : 0, until = to < last ? times[to + 1] : duration;
        const hole = { start: i ? Math.max(from, ...jumps.filter(j => j > from && j <= times[i] + .02)) : 0, end: to < last ? Math.min(until, ...jumps.filter(j => j > times[to] && j <= until + .02).map(j => j + .04)) : duration };
        const change = hole.end - hole.start < CHANGE ? changes.find(c => c.start < hole.end && c.end > hole.start) : undefined;
        // Short, and no change of scene: something passed over the buttons, unless hardly any of them is left.
        if (change || !i || to - i + 1 >= HOLE && (hole.end - hole.start >= CHANGE || Math.min(...seen.slice(i, to + 1)) < SURELY)) holes.push(change ?? hole);
        i = to;
      }
      const strange = [...holes, ...changes].filter(h => h.end - h.start >= STRANGE), told = words.filter(w => w.end < END).reduce((end, w) => w.start < (end || AT_ONCE - PAUSE) + PAUSE ? w.end : end, 0);
      const seenHits = hits.filter(h => !strange.some(s => h > s.start && h < s.end + UNDER)), first = seenHits[0] ?? Infinity, latest = seenHits[seenHits.length - 1] ?? duration;
      const begin = Math.max(told && told < first - UNDER ? told + .1 : 0, ...strange.filter(s => s.end < Math.min(END, first)).map(s => s.end)), end = Math.min(duration, ...strange.filter(s => s.start > Math.max(duration - END, latest + UNDER)).map(s => s.start));
      const game = outside([...holes, ...(begin ? [{ start: 0, end: begin }] : []), ...(end < duration ? [{ start: end, end: duration }] : [])], duration);
      return game.filter(r => r.end - r.start > (game.length > 1 && !hits.some(h => h > r.start && h < r.end) ? PIECE : .3));
    },
  };
}

/** What lies between some stretches of a recording. */
export function outside(ranges: readonly Range[], duration: number): Range[] {
  const out: Range[] = [];
  let from = 0;
  for (const { start, end } of [...ranges].sort((a, b) => a.start - b.start)) { if (start - from > .01) out.push({ start: from, end: start }); from = Math.max(from, end); }
  if (duration - from > .01) out.push({ start: from, end: duration });
  return out;
}
/** What of these stretches is the game. Without knowledge about it all of them count. */
export const within = (shots: readonly Range[], game: readonly Range[] | null | undefined): Range[] => game ? shots.flatMap(s => game.flatMap(g => { const start = Math.max(s.start, g.start), end = Math.min(s.end, g.end); return end - start >= .25 ? [{ start, end }] : []; })) : [...shots];
/** For how many seconds these pieces of a recording show something else than its game: the last question before a video is put together. */
export const strange = (pieces: readonly Range[], game: readonly Range[] | null | undefined): number => game ? pieces.reduce((sum, p) => sum + p.end - p.start - game.reduce((n, g) => n + Math.max(0, Math.min(p.end, g.end) - Math.max(p.start, g.start)), 0), 0) : 0;
