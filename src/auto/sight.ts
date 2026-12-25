import type { FightEvent } from './events';

/**
 * When the enemy can be seen. Everything the cheats of these recordings draw over an enemy, boxes, bones, bars and flat figures, has a pure green or red
 * that stands out from what is around it. A viewer who gets the scene from that moment on understands it; an empty wall before it only costs time.
 * Nothing is claimed where no such colour is found: some cheats draw in white, and then the scene is cut as before.
 */
export const SIGHTS = 8;
/** The picture that is looked at: this many rows for the whole height, of which the part between the top line of the game and the player's own back is kept. */
const ROWS = 360, FROM = .13, TO = .54, CELL = 4;
/** Half of what a phone shows, in heights of the recording, a little less than it really is, so that a box is not cut in two, and how far to the sides the look goes. */
const HALF = .19, REACH = .75;
/** How much purer than its surroundings a point has to be, and how far these reach. */
const GREEN = 46, RED = 96, AROUND = 12;
/** What is there in more of the looks than this belongs to the interface. */
const FIXED = .22;
/** So many cells are a mark and not a leaf. */
const ENOUGH = 3;
/** More cells than this in one direction are a line across the picture, so many side by side are a bar. */
const LONG = 14, BAR = 6;

/** Marks that are remembered of one look. */
const MOST = 8;

type Group = { left: number; right: number; size: number };
/** The longest level run of these cells, when there is one. */
function level(cells: readonly number[], columns: number): Group {
  const all = new Set(cells);
  let best: Group = { left: 0, right: 0, size: 0 };
  for (const cell of cells) {
    if (all.has(cell - 1) && cell % columns) continue;
    let end = cell + 1;
    while (all.has(end) && end % columns) end++;
    if (end - cell >= BAR && end - cell > best.size) best = { left: cell % columns, right: cell % columns + end - cell, size: end - cell };
  }
  return best;
}
export type Seen = { time: number; /** Share of the height between the middle and the mark that is nearest to it: below zero on the left. Absent without a mark. */ x?: number; /** Marks inside of what a phone shows. */ inside: boolean; /** Every mark, the nearest first. */ all?: number[] };
export function createSight(width: number, height: number) {
  const scale = ROWS / height, whole = { width: Math.round(width * scale), height: ROWS }, half = Math.min(whole.width / 2, Math.round(ROWS * REACH));
  const columns = Math.floor(half * 2 / CELL), rows = Math.floor(ROWS * (TO - FROM) / CELL), w = columns * CELL, h = rows * CELL, crop = { x: Math.round((whole.width - w) / 2), y: Math.round(ROWS * FROM), width: w, height: h };
  const looks: { time: number; cells: Uint16Array }[] = [], often = new Uint32Array(columns * rows), pure = [new Int16Array(w * h), new Int16Array(w * h)], sums = new Int32Array((w + 1) * (h + 1));
  return {
    /** The frame at this size, and the part of it that `add` wants. */
    whole, crop,
    add(time: number, data: Uint8ClampedArray): void {
      for (let i = 0, p = 0; i < w * h; i++, p += 4) { const r = data[p], g = data[p + 1], b = data[p + 2]; pure[0][i] = g - Math.max(r, b); pure[1][i] = r - Math.max(g, b); }
      const hits = new Uint8Array(columns * rows);
      for (const [kind, level] of [GREEN, RED].entries()) {
        const of = pure[kind];
        for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += Math.max(0, of[y * w + x]); sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row; }
        for (let y = 0; y < h; y++) {
          const top = Math.max(0, y - AROUND), bottom = Math.min(h, y + AROUND + 1), own = kind === 1 && y > h * .78;
          for (let x = 0; x < w; x++) {
            const v = of[y * w + x];
            if (v <= level) continue;
            // A red helmet: the player's own back stands just left of the middle.
            if (own && x > w / 2 - ROWS * .22 && x < w / 2) continue;
            const left = Math.max(0, x - AROUND), right = Math.min(w, x + AROUND + 1), mean = (sums[bottom * (w + 1) + right] - sums[top * (w + 1) + right] - sums[bottom * (w + 1) + left] + sums[top * (w + 1) + left]) / ((bottom - top) * (right - left));
            if (v - mean > level) hits[Math.floor(y / CELL) * columns + Math.floor(x / CELL)] = 1;
          }
        }
      }
      const cells: number[] = [];
      hits.forEach((hit, i) => { if (hit) { cells.push(i); often[i]++; } });
      looks.push({ time, cells: Uint16Array.from(cells) });
    },
    finish(): Seen[] {
      const most = Math.max(4, looks.length * FIXED), middle = columns / 2, near = HALF * ROWS / CELL;
      return looks.map(({ time, cells }) => {
        // A mark is a group of cells: single ones are leaves and sparks.
        const live = new Set([...cells].filter(i => often[i] < most)), groups: Group[] = [];
        for (const first of live) {
          live.delete(first);
          const open = [first], members: number[] = [];
          let group = { left: columns, right: 0, size: 0 }, top = rows, bottom = 0;
          for (let i = open.pop(); i !== undefined; i = open.pop()) {
            const x = i % columns, y = Math.floor(i / columns); members.push(i); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); group.size++; group.left = Math.min(group.left, x); group.right = Math.max(group.right, x + 1);
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = x + dx, ny = y + dy, n = ny * columns + nx; if (nx >= 0 && nx < columns && ny >= 0 && ny < rows && live.delete(n)) open.push(n); }
          }
          // A thin line that runs across the picture only points at somebody. The bar over his head at the end of it is level.
          const wide = group.right - group.left, tall = bottom - top;
          if (Math.max(wide, tall) > LONG && Math.min(wide, tall) > 3 && group.size < wide * tall * .22) group = level(members, columns);
          if (group.size >= ENOUGH) groups.push(group);
        }
        if (!groups.length) return { time, inside: false };
        const place = (g: { left: number; right: number }) => ((g.left + g.right) / 2 - middle) * CELL / ROWS, all = groups.map(g => Math.round(place(g) * 1000) / 1000).sort((a, b) => Math.abs(a) - Math.abs(b)).slice(0, MOST);
        return { time, x: all[0], all, inside: groups.some(g => Math.abs((g.left + g.right) / 2 - middle) < near) };
      });
    },
  };
}

/** The enemy is looked for so long before a result; a mark may be hidden by smoke or a wall for a moment. */
const BACK = 6, LATE = 1.2, GAP = .45, STEADY = .6;
/** So near to the middle the aim is about to find him, in heights of the recording. */
const NEAR = .1;
/** With marks before fewer of the results than this the cheat of this recording draws in a way that is not known here. */
const KNOWN = .5;
const hundredths = (v: number) => Math.round(v * 100) / 100;
/** Adds to every own result for how long its enemy was seen, and for how long he stood near the aim. */
export function withSeen(events: readonly FightEvent[], looks: readonly Seen[]): FightEvent[] {
  const clear = looks.filter(l => l.inside).map(l => l.time), close = looks.filter(l => l.inside && Math.abs(l.x ?? 1) <= NEAR).map(l => l.time);
  const found = events.map(e => {
    if (!e.own || e.kind === 'action' || e.kind === 'unclear') return undefined;
    const before = clear.filter(t => t > e.result - BACK && t <= e.result + .06);
    let at = before.length - 1;
    if (at < 0 || before[at] < e.result - LATE) return { seen: 0 };
    // From the first look of a run in which he is seen most of the time. A spark that nothing follows at once is no beginning.
    let first = at;
    for (const last = at; at >= 0 && (at === last || before[at + 1] - before[at] <= GAP); at--) if ((last - at + 1) / ((before[last] - before[at]) * SIGHTS + 1) >= STEADY && (at === last || before[at + 1] - before[at] <= 1.6 / SIGHTS)) first = at;
    const seen = Math.max(0, hundredths(e.result - before[first])), gaps: [number, number][] = [];
    for (let i = first + 1; i < before.length; i++) if (before[i] - before[i - 1] > 2.5 / SIGHTS) gaps.push([hundredths(e.result - before[i] + .05), hundredths(e.result - before[i - 1])]);
    const middle = close.filter(t => t > e.result - BACK && t <= e.result + .06);
    let from = middle.length - 1;
    while (from > 0 && middle[from] - middle[from - 1] <= GAP) from--;
    const near = middle.length && middle[middle.length - 1] >= e.result - LATE ? Math.max(0, hundredths(e.result - middle[from])) : 0;
    return { seen, near, ...(gaps.length ? { gaps } : {}) };
  });
  const own = found.filter(v => v !== undefined);
  if (own.length < 3 || own.filter(v => v.seen > .3).length < own.length * KNOWN) return [...events];
  return events.map((e, i) => ({ ...e, ...found[i] }));
}
