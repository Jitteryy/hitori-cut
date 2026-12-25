import { clamp, dice, mix } from './cover-pixels';

/** Everything on a thumbnail that is drawn and not photographed: the paint strokes, the letters, light, sparks, a crown, an arrow, a ring. Made in code, nothing is copied from anywhere. */
export type Context = OffscreenCanvasRenderingContext2D;
export type Make = (width: number, height: number) => OffscreenCanvas;
export const WIDTH = 1280, HEIGHT = 720;
/** The product loads this font from public/fonts before anything is drawn (subtitle-font.ts, paint.ts). */
export const HEAVY = '"Unbounded Captions", "Arial Black", Arial, sans-serif';

type Stops = readonly (readonly [number, string])[];
type Three = readonly [number, number, number];
export type LookName = 'fire' | 'ice' | 'gold';
export type Look = {
  /** The faces of the two lines, from top to bottom. */
  first: Stops; second: Stops; /** The lit upper edge of the last line. */ shine: string;
  /** The thick edge, the thin coloured edge between it and the face, and the side of the letters. */
  edge: string; rim: string; side: string;
  /** The paint behind the words: its middle, its dark parts, its bright bristles; and the paint under it. */
  paint: readonly [string, string, string]; under: string;
  /** The light around the hero: next to him, a little further, far away. */
  core: Three; glow: Three; far: Three;
  /** Light in the corners and sparks. */
  streaks: readonly string[]; spark: string;
  /** For the grade of the picture. */
  dark: Three; light: Three; saturation: number;
};
export const LOOKS: Record<LookName, Look> = {
  fire: {
    first: [[0, '#ffffff'], [.55, '#ffffff'], [1, '#c9d3e6']], second: [[0, '#fff89a'], [.38, '#ffe11f'], [.62, '#ffb400'], [1, '#ff6a00']], shine: '#ffffe0',
    edge: '#0c0508', rim: '#5c0a06', side: '#2a0406', paint: ['#e8101c', '#8d0410', '#ff4a36'], under: '#0b0507',
    core: [255, 246, 190], glow: [255, 186, 20], far: [255, 96, 0], streaks: ['255,255,255', '255,40,30', '255,150,20'], spark: '255,190,70',
    dark: [0, .012, .15], light: [.1, .062, -.06], saturation: 1.85,
  },
  ice: {
    first: [[0, '#ffffff'], [.55, '#ffffff'], [1, '#bfe3ff']], second: [[0, '#e2ffff'], [.36, '#5cf0ff'], [.6, '#28e1ff'], [1, '#0a86ff']], shine: '#ffffff',
    edge: '#03060f', rim: '#062a66', side: '#04123a', paint: ['#4a1cf0', '#1d0a86', '#8a5bff'], under: '#04040d',
    core: [236, 255, 255], glow: [40, 225, 255], far: [30, 90, 255], streaks: ['255,255,255', '40,225,255', '130,70,255'], spark: '120,235,255',
    dark: [0, .01, .2], light: [.02, .05, .06], saturation: 1.75,
  },
  gold: {
    first: [[0, '#ffffff'], [.5, '#f4f6fb'], [.52, '#cfd6e4'], [1, '#ffffff']], second: [[0, '#fffbd0'], [.34, '#ffe36a'], [.54, '#f7ae17'], [.57, '#ffd23f'], [.8, '#ffec95'], [1, '#e08600']], shine: '#ffffff',
    edge: '#0a0703', rim: '#6b3f00', side: '#2b1800', paint: ['#17110a', '#050403', '#e0a21c'], under: '#000000',
    core: [255, 250, 214], glow: [255, 200, 46], far: [214, 122, 0], streaks: ['255,240,190', '255,190,40', '255,140,0'], spark: '255,214,110',
    dark: [.03, .012, .08], light: [.12, .08, -.07], saturation: 1.75,
  },
};

const slope = (ctx: Context, from: number, to: number, stops: Stops): CanvasGradient => { const g = ctx.createLinearGradient(0, from, 0, to); for (const [at, colour] of stops) g.addColorStop(at, colour); return g; };

/* ---------- paint ---------- */

/** One bristle: a long thin shape with ragged ends that follows the bend of the whole stroke. */
function bristle(ctx: Context, x0: number, x1: number, y: number, thick: number, bend: number, half: number, next: () => number): void {
  const at = (x: number) => y + bend * (1 - (x / half) ** 2), steps = 5, tail = thick * (1.5 + next() * 5);
  ctx.beginPath(); ctx.moveTo(x0 - tail * next(), at(x0) + thick * (next() - .5));
  for (let i = 0; i <= steps; i++) { const x = mix(x0, x1, i / steps); ctx.lineTo(x, at(x) - thick / 2 * (.8 + next() * .5)); }
  ctx.lineTo(x1 + tail * next(), at(x1) + thick * (next() - .5));
  for (let i = steps; i >= 0; i--) { const x = mix(x0, x1, i / steps); ctx.lineTo(x, at(x) + thick / 2 * (.8 + next() * .5)); }
  ctx.closePath(); ctx.fill();
}
/** A stroke of a wide dry brush around the middle 0,0. */
export function drawPaint(ctx: Context, width: number, height: number, colours: readonly [string, string, string], seed: number): void {
  const next = dice(seed), half = width / 2, rows = Math.max(9, Math.round(height / 9)), step = height / rows, bend = height * (next() - .5) * .14, left = Array.from({ length: rows }, () => next()), right = Array.from({ length: rows }, () => next());
  ctx.save();
  // The ends: long loose hairs first, the body over them.
  for (let i = 0; i < rows * 2; i++) {
    const y = -height / 2 + height * next(), side = next() < .5 ? -1 : 1, reach = half * (1 + next() ** 2 * .16), from = half * (.55 + next() * .3);
    ctx.fillStyle = colours[next() < .3 ? 1 : 0]; ctx.globalAlpha = .55 + next() * .45;
    bristle(ctx, side < 0 ? -reach : from, side < 0 ? -from : reach, y * 1.06, 1.5 + next() * 5, bend, half, next);
  }
  ctx.globalAlpha = 1; ctx.fillStyle = colours[0];
  for (let i = 0; i < rows; i++) {
    const y = -height / 2 + step * (i + .5), edge = Math.abs(y) / (height / 2), short = half * (.02 + edge ** 3 * .1);
    bristle(ctx, -half + short + left[i] ** 2 * half * .13, half - short - right[i] ** 2 * half * .13, y, step * 1.35, bend, half, next);
  }
  // Streaks inside the stroke: where the brush was dry and where it was wet.
  for (let i = 0; i < rows * 3; i++) {
    const y = -height / 2 + height * (.04 + next() * .92), a = -half * (.98 - next() * .5), b = a + width * (.18 + next() * .7), bright = next() < .42;
    ctx.fillStyle = colours[bright ? 2 : 1]; ctx.globalAlpha = bright ? .16 + next() * .34 : .2 + next() * .4;
    bristle(ctx, a, Math.min(half * .97, b), y, .8 + next() * 3.4, bend, half, next);
  }
  // Drops thrown off at the ends.
  ctx.fillStyle = colours[0];
  for (let i = 0; i < 16; i++) { const side = next() < .5 ? -1 : 1, x = side * half * (.94 + next() * .2), y = (next() - .5) * height * 1.25, r = 1 + next() ** 3 * 7; ctx.globalAlpha = .9; ctx.beginPath(); ctx.ellipse(x, y, r * (1.2 + next()), r, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

/** A stroke across a corner of the cover, as a frame, and over what could not be cut off there. */
export function drawCorner(ctx: Context, look: Look, right: boolean, bottom: boolean, seed: number): void {
  ctx.save(); ctx.translate(right ? WIDTH : 0, bottom ? HEIGHT : 0); ctx.rotate(Math.atan2(HEIGHT * .62, WIDTH) * (right === bottom ? -1 : 1)); const y = bottom ? -1 : 1;
  ctx.translate(0, 28 * y); drawPaint(ctx, 680, 236, [look.under, look.under, look.under], seed); ctx.translate(0, -22 * y); drawPaint(ctx, 600, 168, look.paint, seed + 1); ctx.restore();
}

/* ---------- letters ---------- */

export type Row = { text: string; /** The middle of the line and its baseline, in the turned block. */ x: number; y: number; size: number; /** How much the letters are narrowed. */ narrow: number; width: number; tall: number };
export type Block = { rows: Row[]; width: number; height: number; /** Half of the height of an H as a share of the font size. */ cap: number };
const font = (size: number) => `900 ${size}px ${HEAVY}`;
/** Letters lean like this: their tops go to the right. */
const LEAN = .17;
/** Sets two or three lines into a box: the last one is the loudest. The letters are narrowed before they are made smaller. */
export function setWords(ctx: Context, lines: readonly string[], width: number, height: number, loud = 1.22): Block {
  ctx.save(); ctx.font = font(100); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center';
  const seen = ctx.measureText('Н').actualBoundingBoxAscent, cap = (seen > 40 && seen < 100 ? seen : 71) / 100, sizes = lines.map(line => ctx.measureText(line)), wide = sizes.map(s => s.width / 100); ctx.restore();
  // How far a line reaches above its letters, for the dots of Ё and Й, and below them. A round letter is no reason to move anything.
  const high = sizes.map(s => { const up = s.actualBoundingBoxAscent / 100 / cap - 1; return up > .1 ? Math.min(.5, up) : 0; }), low = sizes.map(s => clamp(s.actualBoundingBoxDescent / 100 / cap || 0, 0, .4));
  const gap = .24, shares = lines.map((_, i) => i === lines.length - 1 ? loud : 1), above = lines.map((_, i) => !i ? high[0] * shares[0] : high[i] ? Math.max(gap, high[i] * shares[i] + low[i - 1] * shares[i - 1] + .1) : gap), sum = [...shares, ...above].reduce((a, b) => a + b, 0);
  const rows = lines.map((text, i): Row => {
    let tall = height * shares[i] / sum, size = tall / cap, room = width - tall * LEAN - size * .12, narrow = clamp(room / (wide[i] * size), .6, .9);
    if (wide[i] * size * narrow > room) { size = room / (wide[i] * narrow); tall = size * cap; }
    return { text, x: 0, y: 0, size, narrow, width: wide[i] * size * narrow, tall };
  });
  // A short first line may not be louder than the last one.
  const last = rows[rows.length - 1].tall; for (const row of rows) if (row.tall > last * 1.04) { const k = last * 1.04 / row.tall; row.tall *= k; row.size *= k; row.width *= k; }
  const spaces = above.map(a => a * height / sum), all = rows.reduce((a, r) => a + r.tall, 0) + spaces.reduce((a, b) => a + b, 0); let y = -all / 2;
  rows.forEach((row, i) => { row.y = y += spaces[i] + row.tall; });
  return { rows, width: Math.max(...rows.map(r => r.width + r.tall * LEAN)), height: all, cap };
}
/** The words of the cover with the paint behind them. `ctx` is already moved to the middle of the block and turned. `spare` is an empty sheet of the size of the cover. */
export function drawWords(ctx: Context, spare: OffscreenCanvas, block: Block, look: Look, seed: number): void {
  const face = spare.getContext('2d') as Context, turn = ctx.getTransform(), next = dice(seed + 5);
  const letters = (to: Context, row: Row, draw: () => void) => { to.save(); to.transform(row.narrow, 0, -LEAN, 1, row.x, row.y); to.font = font(row.size); to.textAlign = 'center'; to.textBaseline = 'alphabetic'; to.lineJoin = 'round'; to.miterLimit = 2; draw(); to.restore(); };
  const shift = (row: Row) => row.x + row.tall * LEAN / 2;
  block.rows.forEach((row, i) => { ctx.save(); ctx.translate(shift(row) + 5, row.y - row.tall / 2 + row.tall * .1); drawPaint(ctx, row.width * 1.15 + row.tall * .7, row.tall * 1.6, [look.under, look.under, look.under], seed + i * 17 + 3); ctx.restore(); });
  block.rows.forEach((row, i) => { ctx.save(); ctx.translate(shift(row) + (next() - .5) * row.tall * .3, row.y - row.tall / 2 + row.tall * .05); drawPaint(ctx, row.width * 1.07 + row.tall * .5, row.tall * 1.34, look.paint, seed + i * 31 + 11); ctx.restore(); });
  // The side of the letters and their thick edge. All lines first, so no edge covers a neighbour's face.
  for (const row of block.rows) {
    const deep = row.tall * .085;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = row.tall * .2; ctx.shadowOffsetY = row.tall * .07;
    letters(ctx, row, () => { ctx.lineWidth = row.tall * .27; ctx.strokeStyle = look.edge; ctx.strokeText(row.text, 0, 0); }); ctx.restore();
    for (let k = Math.ceil(deep); k > 0; k -= 2) letters(ctx, row, () => { ctx.translate(k * .5 / row.narrow, k); ctx.lineWidth = row.tall * .27; ctx.strokeStyle = look.edge; ctx.strokeText(row.text, 0, 0); });
    for (let k = Math.ceil(deep); k > 0; k -= 1.5) letters(ctx, row, () => { ctx.translate(k * .5 / row.narrow, k); ctx.lineWidth = row.tall * .055; ctx.strokeStyle = look.side; ctx.strokeText(row.text, 0, 0); });
    letters(ctx, row, () => { ctx.lineWidth = row.tall * .07; ctx.strokeStyle = look.rim; ctx.strokeText(row.text, 0, 0); });
  }
  face.save(); face.setTransform(1, 0, 0, 1, 0, 0); face.globalCompositeOperation = 'source-over'; face.globalAlpha = 1; face.clearRect(0, 0, spare.width, spare.height); face.setTransform(turn);
  // A light upper edge: the face lies a little lower on a lighter one. An outline would show where the strokes of a letter cross.
  for (const row of block.rows) letters(face, row, () => { face.fillStyle = row === block.rows[block.rows.length - 1] ? look.shine : '#fff'; face.fillText(row.text, 0, 0); });
  face.globalCompositeOperation = 'source-atop';
  for (const row of block.rows) letters(face, row, () => { face.fillStyle = slope(face, -row.tall, row.tall * .02, row === block.rows[block.rows.length - 1] ? look.second : look.first); face.translate(row.tall * .012, row.tall * .042); face.fillText(row.text, 0, 0); });
  // A number is the news: it has the colour of the last line.
  for (const row of block.rows.slice(0, -1)) {
    const number = /^\+?\d[\d ]*(?= |$)|\d+$/.exec(row.text); if (!number) continue;
    letters(face, row, () => { const all = face.measureText(row.text).width, a = face.measureText(row.text.slice(0, number.index)).width, b = face.measureText(row.text.slice(0, number.index + number[0].length)).width, pad = row.tall * .04; face.beginPath(); face.rect(a - all / 2 - pad, -row.tall * 1.3, b - a + pad * 2, row.tall * 1.6); face.clip(); face.fillStyle = look.shine; face.fillText(row.text, 0, 0); face.fillStyle = slope(face, -row.tall, row.tall * .02, look.second); face.translate(row.tall * .012, row.tall * .042); face.fillText(row.text, 0, 0); });
  }
  // Worn paint on the faces. Only where letters already are.
  for (const row of block.rows) {
    for (let i = 0; i < 26; i++) { const x = shift(row) + (next() - .5) * row.width * 1.05, y = row.y - row.tall * next(), long = row.tall * (.15 + next() * .7); face.globalAlpha = .05 + next() * .13; face.strokeStyle = next() < .62 ? look.rim : '#fff'; face.lineWidth = .8 + next() * 2.4; face.beginPath(); face.moveTo(x, y); face.lineTo(x + long, y - long * (.25 + next() * .3)); face.stroke(); }
  }
  face.restore();
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(spare, 0, 0); ctx.restore();
}

/* ---------- light ---------- */

/** Rays that come out of the corners and point past the middle. */
export function drawStreaks(ctx: Context, look: Look, corners: readonly (readonly [number, number])[], seed: number): void {
  const next = dice(seed); ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const [cx, cy] of corners) {
    const x0 = cx * WIDTH, y0 = cy * HEIGHT, to = Math.atan2(HEIGHT * .5 - y0, WIDTH * .5 - x0);
    const haze = ctx.createRadialGradient(x0, y0, 0, x0, y0, 330); haze.addColorStop(0, `rgba(${look.streaks[1]},.5)`); haze.addColorStop(.45, `rgba(${look.streaks[1]},.16)`); haze.addColorStop(1, `rgba(${look.streaks[1]},0)`); ctx.fillStyle = haze; ctx.fillRect(0, 0, WIDTH, HEIGHT);
    for (let i = 0; i < 13; i++) {
      const spread = (next() - .5) * 1.25, angle = to + spread * .42, start = (next() - .5) * 420, sx = x0 - Math.sin(to) * start, sy = y0 + Math.cos(to) * start, long = 130 + next() ** 1.5 * 330, thick = 1.2 + next() ** 2 * 6, colour = look.streaks[next() < .34 ? 0 : next() < .7 ? 1 : 2];
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(angle);
      const g = ctx.createLinearGradient(-40, 0, long, 0); g.addColorStop(0, `rgba(${colour},.95)`); g.addColorStop(.35, `rgba(${colour},.6)`); g.addColorStop(1, `rgba(${colour},0)`); ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(-40, -thick / 2); ctx.lineTo(long, 0); ctx.lineTo(-40, thick / 2); ctx.closePath(); ctx.fill(); ctx.restore();
    }
  }
  ctx.restore();
}
/** Sparks that fly up from below. `free` says where one may be. */
export function drawSparks(ctx: Context, look: Look, count: number, seed: number, free: (x: number, y: number) => boolean = () => true): void {
  const next = dice(seed); ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const x = next() * WIDTH, y = HEIGHT * (1 - next() ** 1.7), big = next() ** 3, r = 1.3 + big * 4.2, angle = -1.2 + (next() - .5) * 1.3, long = r * (1.5 + next() * 5), a = .45 + next() * .55; if (!free(x, y)) continue;
    const haze = ctx.createRadialGradient(x, y, 0, x, y, r * 5); haze.addColorStop(0, `rgba(${look.spark},${a * .5})`); haze.addColorStop(1, `rgba(${look.spark},0)`); ctx.fillStyle = haze; ctx.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.fillStyle = `rgba(255,250,225,${a})`; ctx.beginPath(); ctx.ellipse(0, 0, long, r * .55, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  ctx.restore();
}

/* ---------- signs ---------- */

/** A crown whose lower middle is at 0,0. */
export function drawCrown(ctx: Context, width: number): void {
  const w = width, h = w * .66, path = () => { ctx.beginPath(); ctx.moveTo(-w * .42, 0); ctx.lineTo(-w * .5, -h * .72); ctx.lineTo(-w * .25, -h * .4); ctx.lineTo(0, -h); ctx.lineTo(w * .25, -h * .4); ctx.lineTo(w * .5, -h * .72); ctx.lineTo(w * .42, 0); ctx.quadraticCurveTo(0, h * .14, -w * .42, 0); ctx.closePath(); };
  const balls: [number, number, number][] = [[-.5, -.76, .055], [0, -1.05, .07], [.5, -.76, .055]];
  ctx.save(); ctx.lineJoin = 'round'; ctx.shadowColor = 'rgba(255,170,0,.9)'; ctx.shadowBlur = w * .22; ctx.lineWidth = w * .09; ctx.strokeStyle = '#1a0b00'; path(); ctx.stroke(); for (const [x, y, r] of balls) { ctx.beginPath(); ctx.arc(x * w, y * h, r * w, 0, 7); ctx.stroke(); }
  ctx.shadowColor = 'transparent'; const gold = ctx.createLinearGradient(-w * .4, -h, w * .4, h * .1); for (const [at, c] of [[0, '#fffbd6'], [.28, '#ffd83a'], [.5, '#f29a00'], [.62, '#ffe169'], [1, '#c26a00']] as const) gold.addColorStop(at, c);
  ctx.fillStyle = gold; path(); ctx.fill(); for (const [x, y, r] of balls) { ctx.beginPath(); ctx.arc(x * w, y * h, r * w, 0, 7); ctx.fill(); }
  ctx.save(); path(); ctx.clip(); ctx.fillStyle = 'rgba(120,48,0,.5)'; ctx.fillRect(-w / 2, -h * .2, w, h * .035); ctx.fillStyle = 'rgba(255,255,230,.75)'; ctx.fillRect(-w / 2, -h * .235, w, h * .025); ctx.fillStyle = 'rgba(110,40,0,.28)'; ctx.beginPath(); ctx.moveTo(0, -h); ctx.lineTo(w * .25, -h * .4); ctx.lineTo(w * .25, h * .2); ctx.lineTo(0, h * .2); ctx.fill(); ctx.restore();
  for (const [x, c] of [[-.24, '#28e1ff'], [0, '#ff2030'], [.24, '#28e1ff']] as const) { ctx.fillStyle = c; ctx.strokeStyle = '#5a2400'; ctx.lineWidth = w * .014; ctx.beginPath(); ctx.ellipse(x * w, -h * .075, w * .045, h * .06, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(x * w - w * .012, -h * .095, w * .011, 0, 7); ctx.fill(); }
  ctx.restore();
}
/** A thick bent arrow from one point to another. `bend` moves its middle aside, as a share of its length. */
export function drawArrow(ctx: Context, from: { x: number; y: number }, to: { x: number; y: number }, thick: number, bend: number, colours: Stops, edge: string): void {
  const dx = to.x - from.x, dy = to.y - from.y, long = Math.hypot(dx, dy) || 1, mx = (from.x + to.x) / 2 - dy * bend, my = (from.y + to.y) / 2 + dx * bend, end = Math.atan2(to.y - my, to.x - mx), head = thick * 2.5;
  const stop = 1 - head * .8 / long, at = (t: number) => ({ x: (1 - t) ** 2 * from.x + 2 * t * (1 - t) * mx + t * t * to.x, y: (1 - t) ** 2 * from.y + 2 * t * (1 - t) * my + t * t * to.y });
  const left: { x: number; y: number }[] = [], right: typeof left = [];
  for (let i = 0; i <= 16; i++) { const t = stop * i / 16, p = at(t), q = at(t + .01), a = Math.atan2(q.y - p.y, q.x - p.x), r = thick * (.14 + .4 * (i / 16) ** .8); left.push({ x: p.x + Math.sin(a) * r, y: p.y - Math.cos(a) * r }); right.push({ x: p.x - Math.sin(a) * r, y: p.y + Math.cos(a) * r }); }
  const c = Math.cos(end), s = Math.sin(end), neck = at(stop), wing = (side: number) => ({ x: neck.x - c * thick * .25 + s * side * head * .52, y: neck.y - s * thick * .25 - c * side * head * .52 });
  const path = () => { ctx.beginPath(); ctx.moveTo(left[0].x, left[0].y); for (const p of left) ctx.lineTo(p.x, p.y); const a = wing(1), b = wing(-1); ctx.lineTo(a.x, a.y); ctx.lineTo(to.x, to.y); ctx.lineTo(b.x, b.y); for (const p of right.reverse()) ctx.lineTo(p.x, p.y); right.reverse(); ctx.closePath(); };
  ctx.save(); ctx.lineJoin = 'round'; ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = thick * .5; ctx.shadowOffsetY = thick * .15; ctx.strokeStyle = edge; ctx.lineWidth = thick * .36; path(); ctx.stroke(); ctx.shadowColor = 'transparent';
  const g = ctx.createLinearGradient(from.x, from.y, to.x, to.y); for (const [k, colour] of colours) g.addColorStop(1 - k, colour); ctx.fillStyle = g; path(); ctx.fill();
  ctx.save(); path(); ctx.clip(); ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = thick * .1; ctx.beginPath(); left.forEach((p, i) => i ? ctx.lineTo(p.x, p.y + thick * .05) : ctx.moveTo(p.x, p.y)); ctx.stroke(); ctx.restore(); ctx.restore();
}
/** A ring drawn by hand around the enemy: two turns that do not quite meet, with a red light. */
export function drawRing(ctx: Context, x: number, y: number, rx: number, ry: number, seed: number): void {
  const next = dice(seed), start = next() * 6, turn = (next() - .5) * .3, line = Math.max(6, Math.min(rx, ry) * .1);
  const path = () => { ctx.beginPath(); for (let i = 0; i <= 80; i++) { const a = start + i / 80 * Math.PI * 2.28, k = 1 + .045 * Math.sin(a * 1.5 + start) + .05 * (i / 80 - .5), px = x + Math.cos(a) * rx * k * Math.cos(turn) - Math.sin(a) * ry * k * Math.sin(turn), py = y + Math.cos(a) * rx * k * Math.sin(turn) + Math.sin(a) * ry * k * Math.cos(turn); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } };
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(20,0,4,.85)'; ctx.lineWidth = line * 1.7; path(); ctx.stroke(); ctx.shadowColor = 'rgba(255,20,30,1)'; ctx.shadowBlur = line * 3; ctx.strokeStyle = '#ff1a2a'; ctx.lineWidth = line; path(); ctx.stroke(); ctx.stroke(); ctx.shadowColor = 'transparent'; ctx.strokeStyle = 'rgba(255,190,180,.9)'; ctx.lineWidth = line * .26; path(); ctx.stroke(); ctx.restore();
}
