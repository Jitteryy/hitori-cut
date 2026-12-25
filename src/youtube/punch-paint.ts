import type { Area } from '../auto/events';
import type { Punch, YouTubeProject } from './contracts';
import type { Effect } from './effects';
import { brush, letters, LETTERS, marker, type Context, type MakeCanvas } from './effects-paint';
import { placePunches, punchSeed, type Measure, type Piece, type Placed, type Row } from './punch';
import { marksIn, momentsToLook, sightAt, sightsOf, type Mark } from './punch-sight';

/** Draws the punch lines of punch.ts. Every word is drawn once and laid over the picture, so a frame costs a few copies. */
export type PunchPainter = { /** Equal for two moments that look the same. */ key(time: number): string; draw(ctx: Context, time: number): void; dispose(): void; /** What is shown, for tests and trials. */ placed: readonly Placed[] };

const offscreen: MakeCanvas = (width, height) => new OffscreenCanvas(width, height);
const HEAVY = (size: number) => `900 ${size}px "Unbounded Captions", "Arial Black", Arial, sans-serif`;
const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v)), mix = (a: number, b: number, t: number) => a + (b - a) * t, out3 = (v: number) => 1 - (1 - clamp(v)) ** 3;
const CAP = .72, INK = '#120a10', RED = '#e0112b', YELLOW = '#ffd21f', PAPER = '#ffffff', SLANT = -.17;
/** Ground and letters of the rows of a stack. The last row always has the loudest pair. */
const PAIRS: readonly (readonly [string, string])[] = [[PAPER, INK], [INK, PAPER], [PAPER, INK]], LOUD: readonly (readonly [string, string])[] = [[RED, PAPER], [YELLOW, INK]];
const BLACK_PAINT = ['#0d0912', '#15101c', '#1d1526'], RED_PAINT = ['#e0112b', '#f0203a', '#c70a22', '#b0071c'];
/** A word jumps in from the front, goes a little too far and stands; all of them leave together. */
const JUMP = .19, LEAVE = .13, EARLY = .02;
const jump = (age: number) => age < .085 ? mix(1.6, .93, (age / .085) ** 1.6) : mix(.93, 1, out3((age - .085) / (JUMP - .085)));

export function measureWith(ctx: Context): Measure {
  const known = new Map<string, number>();
  return text => { let wide = known.get(text); if (wide === undefined) { ctx.font = HEAVY(100); known.set(text, wide = ctx.measureText(text).width / 100); } return wide; };
}

export function createPunchPainter(placed: readonly Placed[], width: number, height: number, make: MakeCanvas = offscreen): PunchPainter {
  const u = height / 1080, sheets = new Map<string, Context>();
  let shown: Placed | undefined;
  const clear = () => { for (const { canvas } of sheets.values()) canvas.width = canvas.height = 1; sheets.clear(); };
  const sheet = (name: string, w: number, h: number, draw: (ctx: Context) => void): Context => {
    let ctx = sheets.get(name);
    if (!ctx) { ctx = make(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h))).getContext('2d') as Context; if (!ctx) throw new Error('Не хватило памяти для надписей. Закрой лишние вкладки и попробуй ещё раз.'); ctx.save(); draw(ctx); ctx.restore(); sheets.set(name, ctx); }
    return ctx;
  };
  const at = (time: number) => placed.find(p => time >= p.at - EARLY - 1e-6 && time < p.at + p.seconds - 1e-6);

  /** One word around its own middle, so that it jumps from there. */
  const word = (ctx: Context, p: Placed, piece: Piece, age: number, colour: string | 'deep', last: boolean) => {
    if (age < 0) return;
    const size = piece.size * height, wide = piece.width * height, pad = size * .5, w = wide + pad * 2, h = size * CAP + pad * 2;
    const own = sheet(`word ${piece.word}`, w, h, c => {
      c.translate(pad, pad + size * CAP); c.transform(1, 0, SLANT, 1, SLANT * -size * CAP / 2, 0);
      if (colour === 'deep') { letters(c, [{ text: piece.text, colours: last ? LETTERS.gold : LETTERS.white }], 0, 0, size); return; }
      c.font = HEAVY(size); c.textBaseline = 'alphabetic'; c.fillStyle = colour; c.fillText(piece.text, 0, 0);
    });
    const scale = jump(age), x = (piece.x + piece.width / 2) * height, y = piece.y * height - size * CAP / 2;
    ctx.save(); ctx.globalAlpha *= clamp(.45 + age / .05); ctx.translate(x, y);
    // The huge one trembles for a moment when it lands.
    if (p.look === 'word' && age > .07 && age < .3) { const away = (1 - (age - .07) / .23) * 7 * u; ctx.translate(Math.sin(age * 90) * away, Math.cos(age * 74) * away * .7); }
    if (scale !== 1) ctx.scale(scale, scale); ctx.drawImage(own.canvas, -w / 2, -h / 2); ctx.restore();
  };
  /** A leaning board under a row. It comes in from the side with the first word of the row. */
  const board = (ctx: Context, row: Row, index: number, age: number, ground: string, edge?: string) => {
    if (age < 0) return;
    const w = row.width * height, h = row.height * height, pad = 26 * u;
    const own = sheet(`board ${index}`, w + pad * 2 + h * .2, h + pad * 2, c => {
      const lean = -SLANT * h / 2, x = pad + h * .1, box = (by: number, colour: string) => { c.fillStyle = colour; c.beginPath(); c.moveTo(x + lean - by, pad - by); c.lineTo(x + w + lean + by, pad - by); c.lineTo(x + w - lean + by, pad + h + by); c.lineTo(x - lean - by, pad + h + by); c.closePath(); c.fill(); };
      c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 16 * u; c.shadowOffsetY = 6 * u; box(edge ? 6 * u : 0, edge ?? ground); c.shadowColor = 'transparent'; if (edge) box(0, ground);
    });
    const come = 1 - out3((age + .03) / .13);
    ctx.save(); ctx.globalAlpha *= 1 - come * .8; ctx.drawImage(own.canvas, row.x * height - pad - h * .1 - come * 120 * u, row.y * height - pad); ctx.restore();
  };
  /** A stroke of paint under a row, pulled from the left to the right. */
  const stroke = (ctx: Context, p: Placed, row: Row, index: number, age: number, loud: boolean) => {
    if (age < 0) return;
    const w = row.width * height, h = row.height * height, pad = 40 * u;
    const own = sheet(`stroke ${index}`, w + pad * 2, h + pad * 2, c => { brush(c, pad - w * .02, pad - h * .05, w * 1.04, h * 1.1, loud ? BLACK_PAINT : ['#000'], p.seed + index * 3 + 1, u); brush(c, pad, pad + h * .02, w, h * .96, loud ? RED_PAINT : BLACK_PAINT, p.seed + index * 3, u); });
    const share = out3((age + .03) / .13), long = Math.ceil((w + pad * 2) * share);
    if (long > 0) ctx.drawImage(own.canvas, 0, 0, long, h + pad * 2, row.x * height - pad, row.y * height - pad, long, h + pad * 2);
  };
  /** A red arrow by hand from the board to the enemy. It follows him. */
  const arrow = (ctx: Context, p: Placed, time: number, age: number) => {
    if (!p.aim || age < .1) return;
    const to = sightAt(p.aim, time), x = to.x * width, y = to.y * height, px = p.x * width, py = p.y * height, half = { w: p.width * height / 2, h: p.height * height / 2 }, long = Math.hypot(x - px, y - py) || 1, dx = (x - px) / long, dy = (y - py) / long;
    const leave = Math.min(half.w / Math.max(1e-6, Math.abs(dx)), half.h / Math.max(1e-6, Math.abs(dy))) + 4 * u, meet = Math.min((to.width * width / 2 + 16 * u) / Math.max(1e-6, Math.abs(dx)), (to.height * height / 2 + 16 * u) / Math.max(1e-6, Math.abs(dy)));
    const sx = px + dx * leave, sy = py + dy * leave, ex = x - dx * meet, ey = y - dy * meet, way = Math.hypot(ex - sx, ey - sy); if (way < 40 * u || (ex - sx) * dx + (ey - sy) * dy < 0) return;
    const bend = way * .16 * (dx > 0 ? -1 : 1), cx = (sx + ex) / 2 - dy * bend * -1, cy = (sy + ey) / 2 + dx * bend, points = Array.from({ length: 25 }, (_, i): [number, number] => { const t = i / 24; return [(1 - t) ** 2 * sx + 2 * t * (1 - t) * cx + t * t * ex, (1 - t) ** 2 * sy + 2 * t * (1 - t) * cy + t * t * ey]; });
    const nose = Math.atan2(ey - cy, ex - cx), wing = 52 * u, share = out3((age - .1) / .17), barbs = [2.55, -2.55].map((a): [number, number][] => [[ex + Math.cos(nose) * 4 * u, ey + Math.sin(nose) * 4 * u], [ex + Math.cos(nose + a) * wing * .55, ey + Math.sin(nose + a) * wing * .55], [ex + Math.cos(nose + a) * wing, ey + Math.sin(nose + a) * wing]]);
    for (const [colour, more, low] of [['rgba(0,0,0,.4)', 9, 5], ['#fff', 8, 0], ['#ff2338', 0, 0]] as const) {
      ctx.save(); ctx.translate(low * u * .5, low * u); ctx.fillStyle = colour; marker(ctx, points, share, t => (10 + 5 * t + more) * u);
      if (share > .8) for (const barb of barbs) marker(ctx, barb, (share - .8) * 5, t => (15 - 4 * t + more) * u); ctx.restore();
    }
  };

  return {
    placed,
    key(time) {
      const p = at(time); if (!p) return '';
      const moving = p.aim || p.pieces.some(({ at }) => time >= at - EARLY && time < at + .32) || time > p.at + p.seconds - LEAVE;
      return `${p.at} ${moving ? time.toFixed(3) : p.pieces.filter(({ at }) => time >= at).length}`;
    },
    draw(ctx, time) {
      const p = at(time);
      if (p !== shown) { clear(); shown = p; }
      if (!p) return;
      const left = p.at + p.seconds - time, away = clamp(left / LEAVE), age = (moment: number) => time - moment + EARLY, last = p.pieces.length - 1;
      ctx.save();
      try {
        ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = away; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        if (p.look === 'label') arrow(ctx, p, time, age(p.at));
        ctx.translate(Math.round(p.x * width), Math.round(p.y * height)); ctx.rotate(p.turn); if (away < 1) ctx.scale(.88 + .12 * away, .88 + .12 * away);
        if (p.look === 'word') {
          const now = p.pieces.filter(({ at }) => age(at) >= 0).length - 1; if (now >= 0) word(ctx, p, p.pieces[now], age(p.pieces[now].at), 'deep', now === last);
        } else if (p.look === 'paint') {
          const loud = p.rows.length - 1;
          p.rows.forEach((row, i) => stroke(ctx, p, row, i, age(row.at), i === loud));
          p.pieces.forEach((piece, i) => word(ctx, p, piece, age(piece.at), i === last ? '#ffe14a' : PAPER, i === last));
        } else {
          const label = p.look === 'label', pair = (i: number): readonly [string, string] => label ? [PAPER, INK] : i === p.rows.length - 1 ? LOUD[p.seed % LOUD.length] : PAIRS[(i + p.seed) % PAIRS.length];
          // The upper board lies on the lower one.
          if (label) { const top = p.rows[0], x = Math.min(...p.rows.map(r => r.x)), w = Math.max(...p.rows.map(r => r.width)); board(ctx, { ...top, x, width: w, height: p.height * .96, y: -p.height * .48 }, 0, age(top.at), PAPER, RED); }
          else for (let i = p.rows.length - 1; i >= 0; i--) board(ctx, p.rows[i], i, age(p.rows[i].at), pair(i)[0]);
          p.pieces.forEach((piece, i) => word(ctx, p, piece, age(piece.at), label && i === last ? RED : pair(piece.row)[1], i === last));
        }
      } finally { ctx.restore(); }
    },
    dispose: clear,
  };
}

/** Small pictures of the film at these moments, without anything of ours, in any order. */
export type LookAhead = (times: readonly number[], take: (time: number, data: Uint8ClampedArray) => void) => Promise<void>;
/** Looks who stands where, finds the places and gets the painter ready. The fonts have to be there. Null when nothing is to be written. */
export async function openPunches(project: Pick<YouTubeProject, 'punches' | 'width' | 'height' | 'title'>, effects: readonly Effect[], taken: (punch: Punch) => readonly Area[], look: LookAhead, make: MakeCanvas = offscreen): Promise<PunchPainter | null> {
  const { punches = [], width, height } = project, seen = new Map<number, Mark[]>();
  if (!punches.length) return null;
  await look(punches.flatMap(momentsToLook), (time, data) => seen.set(time, marksIn(data)));
  const under = (punch: Punch) => { const { areas, aim } = sightsOf(momentsToLook(punch).flatMap(at => { const marks = seen.get(at); return marks ? [{ at, marks }] : []; })); return { areas: [...areas, ...taken(punch)], aim }; };
  // A moment nobody could look at may hide somebody.
  const known = punches.filter(p => momentsToLook(p).every(at => seen.has(at)));
  return createPunchPainter(placePunches(known, effects, measureWith(make(8, 8).getContext('2d') as Context), under, punchSeed(project)), width, height, make);
}
