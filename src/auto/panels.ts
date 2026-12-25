import { LOOK, type Range } from './shots';

/**
 * The game's window with things to take: a dark see-through sheet that always opens at the same place, about 2.7 times as wide
 * as it is high, with light tiles on it. It covers the crosshair and nobody wants to watch it. Walls and doors have straight
 * borders as well, but never four of them at one place again and again.
 */
type Sheet = { x0: number; x1: number; y0: number; y1: number };
const { width: W, height: H } = LOOK, STEP = 3;
/** Where the borders of a sheet may lie, in points of the small picture. */
const LEFT = 40, RIGHT = 156, TOP = 28, LOW = 56, NARROW = 36, FLAT = 18, TALL = 38;
/** Seen so well a sheet is remembered after a few looks; a remembered one is found again when things cover its borders. */
const SURE = .75, OFTEN = 3, AGAIN = .7, STRAIGHT = .85, HALF = .55;
/** So many looks at one place are a sheet and not a dark door somebody walks past. */
const ENOUGH = 8;
/** The ring that opens the box comes about a second earlier. */
const RING = 1.1, CLOSE = .35;

export function createPanels(ratio: number) {
  const places: (Sheet & { times: number[]; seen: number[] })[] = [], tops: { time: number; y0: number; from: number; to: number; /** Columns of its clear sides. */ sides: number[] }[] = [];
  /** How much of a border is there, 0..1: between columns x-1 and x, or from two rows above into two rows below. */
  const side = (g: Uint8Array, x: number, y0: number, y1: number) => { let n = 0; for (let y = y0, at = y0 * W + x; y < y1; y++, at += W) if (Math.abs(g[at] - g[at - 1]) >= STEP) n++; return n / (y1 - y0); };
  const darker = (g: Uint8Array, x: number, y: number) => { const at = y * W + x; return Math.min(g[at - W], g[at - 2 * W]) - Math.max(g[at], g[at + W]) >= STEP; };
  const lighter = (g: Uint8Array, x: number, y: number) => { const at = y * W + x; return g[at] - g[at - W] >= STEP; };
  /** The clearest border near a column. */
  const clear = (g: Uint8Array, at: number, reach: number, y0: number, y1: number) => { let best = at; for (let x = at - reach; x <= at + reach; x++) if (side(g, x, y0, y1) > side(g, best, y0, y1)) best = x; return best; };
  const row = (x0: number, x1: number, test: (x: number) => boolean) => { let n = 0; for (let x = x0; x < x1; x++) if (test(x)) n++; return n / (x1 - x0); };
  const shape = ({ x0, x1, y0, y1 }: Sheet) => (x1 - x0) / W * ratio / ((y1 - y0) / H);
  /** The sheet with the four clearest borders. */
  function find(g: Uint8Array, time: number): Sheet | null {
    let best: Sheet | null = null, most = SURE;
    for (let y0 = TOP; y0 < LOW; y0++) {
      let start = -1, end = -1, count = 0, from = 0, to = 0, longest = 0;
      for (let x = LEFT; x <= RIGHT; x++) {
        if (x < RIGHT && darker(g, x, y0)) { if (start < 0) { start = x; count = 0; } count++; end = x + 1; if (count > longest) { longest = count; from = start; to = end; } }
        else if (start >= 0 && x - end >= 2) start = -1;
      }
      if (longest < NARROW) continue;
      // Before its place is known, the upper border of a sheet with a side under it is at least noted.
      const sides = [clear(g, from, 4, y0, y0 + FLAT), clear(g, to, 4, y0, y0 + FLAT)].filter(x => side(g, x, y0, y0 + FLAT) > SURE);
      if (sides.length) tops.push({ time, y0, from, to, sides });
      for (let y1 = y0 + FLAT; y1 < Math.min(y0 + TALL, H - 2); y1++) {
        const x0 = clear(g, from, 1, y0, y1), x1 = clear(g, to, 1, y0, y1), sheet = { x0, x1, y0, y1 }, wide = shape(sheet);
        if (wide < 2.2 || wide > 3.3) continue;
        const worst = Math.min(side(g, x0, y0, y1), side(g, x1, y0, y1), row(x0, x1, x => lighter(g, x, y1)));
        if (worst > most) { most = worst; best = sheet; }
      }
    }
    return best;
  }
  const near = (a: Sheet, b: Sheet) => Math.abs(a.x0 - b.x0) < 3 && Math.abs(a.x1 - b.x1) < 3 && Math.abs(a.y0 - b.y0) < 2 && Math.abs(a.y1 - b.y1) < 3;
  const again = (g: Uint8Array, { x0, x1, y0, y1 }: Sheet) => {
    const parts = [row(x0, x1, x => darker(g, x, y0)), Math.max(side(g, x0, y0, y1), side(g, x0 + 1, y0, y1), side(g, x0 - 1, y0, y1)), Math.max(side(g, x1, y0, y1), side(g, x1 + 1, y0, y1), side(g, x1 - 1, y0, y1)), row(x0, x1, x => lighter(g, x, y1))];
    // Light tiles hide the upper or the lower border while the list is moved. Both upright ones stay.
    return Math.min(parts[1], parts[2]) >= STRAIGHT && Math.max(parts[0], parts[3]) >= HALF || Math.min(...parts) > .3 && parts.reduce((a, b) => a + b) / 4 >= AGAIN;
  };
  return {
    /** About ten grey pictures a second, LOOK.width by LOOK.height. */
    add(time: number, g: Uint8Array): void {
      const sheet = find(g, time), known = sheet && places.find(p => near(p, sheet));
      if (known) known.times.push(time);
      else if (sheet) places.push({ ...sheet, times: [time], seen: [] });
      for (const p of places) if (p.times.length >= OFTEN && p.times[p.times.length - 1] !== time && again(g, p)) p.seen.push(time);
    },
    /** When a box or a bag was open, with the moment before it that opens it. */
    open(): Range[] {
      // The place where it opened most often. One look at one place is a wall.
      const [best] = [...places].sort((a, b) => b.times.length - a.times.length), out: Range[] = [];
      if (!best || best.times.length < ENOUGH) return out;
      const upper = tops.filter(t => Math.abs(t.y0 - best.y0) < 2 && Math.min(t.to, best.x1) - Math.max(t.from, best.x0) > .55 * (best.x1 - best.x0) && t.sides.some(x => Math.abs(x - best.x0) < 2 || Math.abs(x - best.x1) < 2)).map(t => t.time);
      for (const t of [...new Set([...best.times, ...best.seen, ...upper])].sort((a, b) => a - b)) {
        const last = out[out.length - 1], start = Math.max(0, t - RING);
        if (last && start <= last.end) last.end = t + CLOSE; else out.push({ start, end: t + CLOSE });
      }
      return out;
    },
    /** For checks: every place that was seen, with how often. */
    places: () => places.map(({ x0, x1, y0, y1, times, seen }) => ({ x0, x1, y0, y1, times: times.length, seen: seen.length })),
  };
}
