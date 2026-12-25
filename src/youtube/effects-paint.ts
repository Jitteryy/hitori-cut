import { dice, GOAL_SPOT, keyAt, LABEL, overlaysAt, type Effect, type EffectOf, type ExtraCamera, type Grade, type Icon, type Look, type Overlay, type Sticker } from './effects';

/**
 * Draws the montage effects of effects.ts. Works in a worker and on any canvas: a factory makes the sheets.
 * Paint strokes, letters, stickers and glows are drawn once, kept and laid over the picture, so a frame costs a few copies.
 */

export type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export type MakeCanvas = (width: number, height: number) => OffscreenCanvas | HTMLCanvasElement;
const offscreen: MakeCanvas = (width, height) => new OffscreenCanvas(width, height);

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const HEAVY = (size: number) => `900 ${size}px "Unbounded Captions", "Arial Black", Arial, sans-serif`;
const RED = '#ff2338', YELLOW = '#ffd21f', DARK = 'rgba(9,6,12,.95)';

/* ---------- sheets that are drawn once ---------- */

type Sheets = {
  get(name: string, width: number, height: number, draw: (ctx: Context) => void): Context;
  /** One sheet for a thing that changes: drawn anew only when `key` is another one. */
  live(name: string, key: string, width: number, height: number, draw: (ctx: Context) => void): Context;
  dispose(): void;
};
/** The oldest sheets go when there are too many: a film of twenty minutes has a hundred words. */
const MOST = 26;
function createSheets(make: MakeCanvas): Sheets {
  const kept = new Map<string, Context>(), keys = new Map<string, string>();
  const drop = (ctx: Context) => { ctx.canvas.width = ctx.canvas.height = 1; };
  const sheets: Sheets = {
    get(name, width, height, draw) {
      let ctx = kept.get(name);
      if (ctx) { kept.delete(name); kept.set(name, ctx); return ctx; }
      ctx = make(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height))).getContext('2d') as Context | null ?? undefined;
      if (!ctx) throw new Error('Не хватило памяти для эффектов. Закрой лишние вкладки и попробуй ещё раз.');
      ctx.imageSmoothingQuality = 'high'; keys.delete(name); draw(ctx); kept.set(name, ctx);
      for (const [old, sheet] of kept) { if (kept.size <= MOST) break; drop(sheet); kept.delete(old); }
      return ctx;
    },
    live(name, key, width, height, draw) {
      const ctx = sheets.get(name, width, height, () => {});
      if (keys.get(name) !== key) { ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height); ctx.save(); draw(ctx); ctx.restore(); keys.set(name, key); }
      return ctx;
    },
    dispose() { kept.forEach(drop); kept.clear(); keys.clear(); },
  };
  return sheets;
}

/* ---------- the picture itself ---------- */

/** After this the frame is drawn at 0, 0, width, height as always, and stands where the extra camera wants it. */
export function moveCamera(ctx: Context, { scale, x, y, turn, dx, dy }: ExtraCamera, width: number, height: number): void {
  ctx.translate(width * (.5 + dx), height * (.5 + dy)); ctx.rotate(turn); ctx.translate(width * (x - .5), height * (y - .5)); ctx.scale(scale, scale); ctx.translate(-width * x, -height * y);
}
/** For `ctx.filter` while the picture is drawn. */
export function gradeFilter({ grey, contrast, dim }: Grade): string {
  const parts = [grey && `grayscale(${grey.toFixed(3)})`, contrast !== 1 && `contrast(${contrast.toFixed(3)})`, dim && `brightness(${(1 - dim).toFixed(3)})`].filter(Boolean);
  return parts.length ? parts.join(' ') : 'none';
}
/** Copies of a blur: thirty-two of them, laid over each other in five doublings. */
const DOUBLINGS = 5;

/** Overlays of one film. `key` is equal for two moments that look the same. */
export type EffectPainter = {
  key(time: number): string;
  /** Draws the frame through the extra camera and the grade: `draw` puts it at 0, 0, width, height. */
  picture(ctx: Context, camera: ExtraCamera, grade: Grade, draw: (ctx: Context) => void): void;
  draw(ctx: Context, time: number): void;
  dispose(): void;
};
export function createEffectPainter(effects: readonly Effect[], width: number, height: number, make: MakeCanvas = offscreen): EffectPainter {
  const sheets = createSheets(make);
  return {
    key: time => keyAt(effects, time),
    picture(ctx, camera, grade, draw) {
      const long = camera.smear * width, filter = gradeFilter(grade);
      const lay = (to: Context) => { to.save(); if (filter !== 'none') to.filter = filter; moveCamera(to, camera, width, height); draw(to); to.restore(); };
      if (long < 4) lay(ctx);
      else {
        // The blur of a fast slide hides detail anyway, so it happens on a sheet of half the size, a little wider than the frame: the scale of the camera has room for it.
        const w = Math.round(width / 2), h = Math.round(height / 2), by = long / 2 / 2 ** DOUBLINGS, side = Math.max(Math.ceil(long / 4) + 2, Math.ceil(width * .06));
        let [a, b] = ['one', 'two'].map(name => sheets.get(`smear ${name} ${side}`, w + side * 2, h, () => {})), sum = 0;
        for (let i = 0; i < DOUBLINGS; i++) sum += by * (-2) ** i;
        a.save(); a.globalAlpha = 1; a.clearRect(0, 0, w + side * 2, h); a.translate(side - sum / 2, 0); a.scale(.5, .5); lay(a); a.restore();
        for (let i = 0; i < DOUBLINGS; i++) { b.globalAlpha = 1; b.drawImage(a.canvas, 0, 0); b.globalAlpha = .5; b.drawImage(a.canvas, by * (-2) ** i, 0); [a, b] = [b, a]; }
        ctx.drawImage(a.canvas, side, 0, w, h, 0, 0, width, height);
      }
      if (grade.warmth) { ctx.save(); ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = Math.min(1, Math.abs(grade.warmth)); ctx.fillStyle = grade.warmth > 0 ? '#ff7a1a' : '#2f6bff'; ctx.fillRect(0, 0, width, height); ctx.restore(); }
    },
    draw: (ctx, time) => paint(ctx, effects, time, width, height, sheets),
    dispose: () => sheets.dispose(),
  };
}

const shared = new Map<string, Sheets>();
/** The overlays of one moment, without keeping anything yourself. */
export function paintEffects(ctx: Context, effects: readonly Effect[], time: number, width: number, height: number, make: MakeCanvas = offscreen): void {
  const key = `${width} ${height}`;
  let sheets = shared.get(key);
  if (!sheets) shared.set(key, sheets = createSheets(make));
  paint(ctx, effects, time, width, height, sheets);
}
/** Gives back the memory that `paintEffects` keeps. */
export function releaseEffects(): void { shared.forEach(sheets => sheets.dispose()); shared.clear(); }

function paint(ctx: Context, effects: readonly Effect[], time: number, width: number, height: number, sheets: Sheets): void {
  const poses = overlaysAt(effects, time);
  if (!poses.length) return;
  ctx.save();
  try {
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    for (const pose of poses) {
      const e = effects[pose.index];
      ctx.save();
      if (pose.kind === 'heat') paintHeat(ctx, pose.alpha, width, height, sheets);
      else if (pose.kind === 'flash') paintFlash(ctx, pose.alpha, width, height, sheets);
      else if (pose.kind === 'streaks' && e.kind === 'streaks') paintStreaks(ctx, pose.alpha, pose.sheet, e.seed, width, height, sheets);
      else if (pose.kind === 'freeze' && e.kind === 'freeze') paintFreeze(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'replay' && e.kind === 'replay') paintReplay(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'combo' && e.kind === 'combo') paintCombo(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'comic' && e.kind === 'comic') paintComic(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'road' && e.kind === 'road') paintRoad(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'wipe' && e.kind === 'wipe') paintWipe(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'bars') paintBars(ctx, pose.size, width, height, sheets);
      else if (pose.kind === 'goal' && e.kind === 'goal') paintGoal(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'sticker' && e.kind === 'sticker') paintSticker(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'ring' && e.kind === 'ring') paintRing(ctx, e, pose, width, height, sheets);
      else if (pose.kind === 'stamp' && e.kind === 'stamp') paintStamp(ctx, e, pose, width, height, sheets);
      ctx.restore();
    }
  } finally { ctx.restore(); }
}

/* ---------- light and lines ---------- */

/** Soft light needs few pixels: a sheet of this size is stretched over the frame. */
const SMALL = { width: 240, height: 135 };
const glow = (ctx: Context, stops: readonly (readonly [number, string])[], reach = 1.16) => {
  const { width: w, height: h } = SMALL, light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [at, colour] of stops) light.addColorStop(at, colour);
  ctx.translate(w / 2, h / 2); ctx.scale(w / 2 * reach, h / 2 * reach); ctx.fillStyle = light; ctx.fillRect(-2, -2, 4, 4);
};
function paintHeat(ctx: Context, alpha: number, width: number, height: number, sheets: Sheets): void {
  const sheet = sheets.get('heat', SMALL.width, SMALL.height, c => glow(c, [[0, 'rgba(255,130,30,0)'], [.5, 'rgba(255,130,30,0)'], [.66, 'rgba(255,118,24,.07)'], [.8, 'rgba(255,96,14,.24)'], [.9, 'rgba(255,72,6,.44)'], [1, 'rgba(255,48,0,.7)']]));
  ctx.globalAlpha = alpha; ctx.imageSmoothingQuality = 'low'; ctx.globalCompositeOperation = 'screen'; ctx.drawImage(sheet.canvas, 0, 0, width, height);
}
/** The middle stays almost as it is, so the enemy is never lost in white. */
function paintFlash(ctx: Context, alpha: number, width: number, height: number, sheets: Sheets): void {
  const sheet = sheets.get('flash', SMALL.width, SMALL.height, c => glow(c, [[0, 'rgba(255,244,224,.3)'], [.45, 'rgba(255,244,224,.5)'], [1, 'rgba(255,250,240,1)']]));
  ctx.globalAlpha = alpha; ctx.imageSmoothingQuality = 'low'; ctx.globalCompositeOperation = 'screen'; ctx.drawImage(sheet.canvas, 0, 0, width, height);
}
/** Lines of a comic that fly from the edges to the middle. The lower middle stays free: weapons and health stand there. */
function paintStreaks(ctx: Context, alpha: number, number: number, seed: number, width: number, height: number, sheets: Sheets): void {
  const w = Math.round(width * 2 / 3), h = Math.round(height * 2 / 3), look = Math.abs(seed) % 2;
  const sheet = sheets.get(`lines ${look} ${number}`, w, h, c => {
    const roll = dice(97 + look * 10 + number), turn = roll() * 6;
    for (let i = 0; i < 120; i++) {
      const a = turn + (i + roll() * .9) / 120 * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), low = y > .45 && Math.abs(x) < .8;
      const from = low ? 1 : mix(.52, .86, roll() ** .8), thick = mix(.0025, .017, roll() ** 2.6), shine = roll();
      const at = (r: number, turned = 0): [number, number] => [w * (.5 + Math.cos(a + turned) * r * .56), h * (.49 + Math.sin(a + turned) * r * .6)];
      const line = c.createLinearGradient(...at(from), ...at(1.02)), colour = i % 5 === 4 ? '10,8,16' : '255,255,255';
      line.addColorStop(0, `rgba(${colour},0)`); line.addColorStop(.35, `rgba(${colour},${.5 + .3 * shine})`); line.addColorStop(1, `rgba(${colour},${.75 + .25 * shine})`);
      c.fillStyle = line; c.beginPath(); c.moveTo(...at(from)); c.lineTo(...at(1.5, thick)); c.lineTo(...at(1.5, -thick)); c.closePath(); c.fill();
    }
  });
  ctx.globalAlpha = alpha; ctx.imageSmoothingQuality = 'low'; ctx.drawImage(sheet.canvas, 0, 0, width, height);
}
function paintBars(ctx: Context, size: number, width: number, height: number, sheets: Sheets): void {
  const tall = size * height, sheet = sheets.get('shade', SMALL.width, SMALL.height, c => glow(c, [[0, 'rgba(3,4,10,0)'], [.62, 'rgba(3,4,10,0)'], [1, 'rgba(3,4,10,.6)']], 1.22));
  ctx.globalAlpha = clamp(size / .07); ctx.imageSmoothingQuality = 'low'; ctx.drawImage(sheet.canvas, 0, 0, width, height); ctx.globalAlpha = 1;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, tall); ctx.fillRect(0, height - tall, width, tall);
}

/* ---------- paint ---------- */

/** A dry brush pulled over the picture: many hairs, some shorter than others, with drops around both ends. */
export function brush(ctx: Context, x: number, y: number, width: number, height: number, colours: readonly string[], seed: number, u: number): void {
  const roll = dice(seed), hairs = Math.max(20, Math.round(height / (2.1 * u))), knots = Array.from({ length: 20 }, () => roll());
  /** A slowly changing number, so that neighbouring hairs end close to each other. */
  const slow = (v: number, set: number) => { const at = v * 8, n = Math.floor(at), t = at - n, s = t * t * (3 - 2 * t); return mix(knots[(n + set * 7) % 20], knots[(n + 1 + set * 7) % 20], s); };
  const bow = (t: number) => (Math.sin(Math.PI * t) - .5) * -height * .07;
  ctx.save(); ctx.lineCap = 'round';
  for (let i = 0; i < hairs; i++) {
    const v = (i + .5) / hairs, rim = Math.min(v, 1 - v) * 2;
    if (rim < .16 && roll() < .45) continue;
    const from = .05 * slow(v, 0) + .035 * roll() + (1 - Math.min(1, rim * 3)) * .1 * roll(), to = 1 - .09 * slow(v, 1) - .05 * roll() ** 2 - (1 - Math.min(1, rim * 3)) * .16 * roll();
    const line = (a: number, b: number) => { if (b <= a) return; ctx.beginPath(); for (let k = 0; k <= 8; k++) { const t = mix(a, b, k / 8); ctx[k ? 'lineTo' : 'moveTo'](x + width * t, y + height * v + bow(t)); } ctx.stroke(); };
    ctx.strokeStyle = colours[Math.min(colours.length - 1, Math.floor((slow(v, 2) * .7 + roll() * .3) * colours.length))]; ctx.lineWidth = height / hairs * mix(1.15, 1.9, roll());
    // Towards the end the brush runs dry.
    const dry = mix(.7, .95, slow(v, 1)) * to;
    line(from, dry);
    if (roll() < .8) line(dry + .012 * roll(), mix(dry, to, .3 + .3 * roll()));
    if (roll() < .62) line(mix(dry, to, .66), to);
  }
  for (let i = 0; i < 26; i++) {
    const right = roll() < .6, far = roll() ** 1.6, size = mix(5.5, 1.2, far) * u * (.6 + .8 * roll());
    ctx.fillStyle = colours[Math.floor(roll() * colours.length)]; ctx.beginPath();
    ctx.ellipse(right ? x + width * (.95 + .05 * far) : x + width * (.05 - .05 * far), y + height * (.5 + (roll() - .5) * (1.1 + .3 * far)), size * (1 + 1.2 * roll()), size * .8, 0, 0, 7); ctx.fill();
  }
  ctx.restore();
}

/* ---------- words ---------- */

export const LETTERS = { white: ['#ffffff', '#ffffff', '#d5dcee'], gold: ['#fff7b0', '#ffd21f', '#ff8a00'], fire: ['#fff3a0', '#ffb400', '#ff4a00'] } as const;
const PAINT: Record<Look, readonly string[]> = { white: ['#e0112b', '#f0203a', '#c70a22', '#a80519'], gold: ['#15101c', '#0d0912', '#221a2c', '#0a070e'], fire: ['#e0112b', '#f0203a', '#c70a22', '#ff3a2e'] };
const UNDER: Record<Look, readonly string[]> = { white: ['#0d0912', '#15101c'], gold: ['#e0112b', '#c70a22'], fire: ['#0d0912', '#15101c'] };
/** Letters lean to the right like everything that is fast. */
const SLANT = -.17;
/** Letters with depth: a thick dark edge, sides that fall away to the lower right, a gradient and a light upper half. `parts` have their own colours. */
export function letters(ctx: Context, parts: readonly { text: string; colours: readonly string[] }[], x: number, y: number, size: number): void {
  ctx.font = HEAVY(size); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  const whole = parts.map(p => p.text).join(''), deep = size * .085, steps = 7;
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = size * .2; ctx.shadowOffsetY = size * .07; ctx.strokeStyle = DARK; ctx.lineWidth = size * .19; ctx.strokeText(whole, x + deep * .5, y + deep * .6); ctx.shadowColor = 'transparent';
  for (let i = steps; i >= 0; i--) { ctx.strokeText(whole, x + deep * i / steps, y + deep * 1.15 * i / steps); }
  ctx.fillStyle = '#5c0a12'; for (let i = steps; i > 0; i--) ctx.fillText(whole, x + deep * .75 * i / steps, y + deep * .9 * i / steps);
  let at = x;
  for (const { text, colours } of parts) {
    const paint = ctx.createLinearGradient(0, y - size * .74, 0, y);
    // The upper edge catches the light, as on cut metal.
    paint.addColorStop(0, '#fff'); paint.addColorStop(.09, '#fff'); colours.forEach((colour, i) => paint.addColorStop(.13 + .87 * i / (colours.length - 1), colour));
    ctx.fillStyle = paint; ctx.fillText(text, at, y); at += ctx.measureText(text).width;
  }
}
const wide = (ctx: Context, text: string, size: number) => { ctx.font = HEAVY(size); return ctx.measureText(text).width; };

function paintStamp(ctx: Context, e: EffectOf<'stamp'>, pose: Extract<Overlay, { kind: 'stamp' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, w = e.width * width, h = e.height * height, main = e.note ? .7 : 1, key = `${e.text} ${e.note ?? ''} ${e.look} ${Math.round(w)} ${e.turn.toFixed(4)}`;
  // The sheets are already turned: a word that stands is a plain copy, which is quick and as sharp as it was drawn.
  const sheetWidth = Math.ceil(w * 1.1 + h * .1), sheetHeight = Math.ceil(h * 1.3 + w * 1.1 * Math.abs(Math.sin(e.turn))), middle = (c: Context) => { c.translate(sheetWidth / 2, sheetHeight / 2); c.rotate(e.turn); };
  const space = e.text.lastIndexOf(' '), parts = space > 0 ? [{ text: e.text.slice(0, space + 1), colours: LETTERS.white }, { text: e.text.slice(space + 1), colours: e.look === 'fire' ? LETTERS.fire : LETTERS.gold }] : [{ text: e.text, colours: e.look === 'white' ? LETTERS.white : LETTERS[e.look] }];
  /** Everything that depends on the length of the word, in pixels around the middle of the box. */
  const plan = (c: Context) => {
    const most = h * main * .66, one = wide(c, e.text, 100) / 100, size = Math.min(most, w * .82 / one), long = one * size, y = -h / 2 + h * main * .5 + size * .36;
    return { size, long, x: -long / 2 - size * .04, y, top: -h / 2 + h * main * .5 - size * .64, tall: size * 1.28 };
  };
  const strokeSheet = sheets.get(`paint ${key}`, sheetWidth, sheetHeight, c => {
    const { size, long, top, tall } = plan(c), room = Math.min(w, long + size * 1.9);
    middle(c);
    brush(c, -room / 2, top - size * .13, room, tall + size * .3, UNDER[e.look], e.seed + 3, u); brush(c, -room / 2 + room * .015, top - size * .01, room * .96, tall + size * .05, PAINT[e.look], e.seed, u);
  });
  const wordSheet = sheets.get(`word ${key}`, sheetWidth, sheetHeight, c => {
    const { size, x, y } = plan(c);
    middle(c); c.save(); c.transform(1, 0, SLANT, 1, 0, 0);
    if (e.look === 'fire') { c.save(); c.font = HEAVY(size); c.shadowColor = 'rgba(255,120,10,.9)'; c.shadowBlur = size * .42; c.fillStyle = '#ff7a10'; c.fillText(e.text, x - SLANT * y, y); c.restore(); }
    letters(c, parts, x + (-SLANT) * (y - size * .36), y, size); c.restore();
    if (e.note) {
      const small = h * .165, long = wide(c, e.note, small), left = -long / 2, base = h / 2 - h * .075;
      c.transform(1, 0, SLANT, 1, -SLANT * base, 0); c.fillStyle = e.look === 'gold' ? YELLOW : '#fff'; c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 12 * u; c.shadowOffsetY = 4 * u; c.fillRect(left - small * .62, base - small * .98, long + small * 1.24, small * 1.32); c.shadowColor = 'transparent';
      c.fillStyle = '#120a10'; c.fillText(e.note, left, base);
    }
  });
  const x0 = -Math.round(sheetWidth / 2), y0 = -Math.round(sheetHeight / 2);
  ctx.translate(Math.round(e.x * width), Math.round(e.y * height));
  if (pose.paint >= 1 && pose.gone <= 0) ctx.drawImage(strokeSheet.canvas, x0, y0);
  else if (pose.gone < pose.paint) {
    // While the brush moves its edge is torn: some hairs are ahead of the others.
    const torn = 16, tall = h * 1.25, roll = dice(e.seed + 11), teeth = Array.from({ length: torn + 1 }, () => roll() * .16), at = (share: number, i: number) => w * (share * 1.16 - teeth[i] - .5);
    ctx.save(); ctx.rotate(e.turn); ctx.beginPath();
    for (let i = 0; i <= torn; i++) for (const y of [i, i + 1]) ctx.lineTo(at(pose.paint, i), tall * (y / (torn + 1) - .5));
    for (let i = torn; i >= 0; i--) for (const y of [i + 1, i]) ctx.lineTo(pose.gone > 0 ? at(pose.gone, i) : -w / 2, tall * (y / (torn + 1) - .5));
    ctx.clip(); ctx.rotate(-e.turn); ctx.drawImage(strokeSheet.canvas, x0, y0); ctx.restore();
  }
  if (pose.word <= 0) return;
  ctx.globalAlpha = pose.word; if (pose.scale !== 1) ctx.scale(pose.scale, pose.scale); ctx.drawImage(wordSheet.canvas, x0, y0);
  if (pose.gleam < 0) return;
  const mask = sheets.get(`mask ${key}`, sheetWidth, sheetHeight, c => { const { size, x, y } = plan(c); middle(c); c.transform(1, 0, SLANT, 1, 0, 0); c.font = HEAVY(size); c.fillStyle = '#fff'; c.fillText(e.text, x + (-SLANT) * (y - size * .36), y); });
  const gleam = sheets.get(`gleam ${sheetWidth} ${sheetHeight}`, sheetWidth, sheetHeight, () => {}), at = mix(-.2, 1.2, pose.gleam) * sheetWidth, light = gleam.createLinearGradient(at - sheetHeight * .3, 0, at + sheetHeight * .3, sheetHeight * .35);
  light.addColorStop(0, 'rgba(255,255,255,0)'); light.addColorStop(.5, 'rgba(255,255,255,.95)'); light.addColorStop(1, 'rgba(255,255,255,0)');
  gleam.globalCompositeOperation = 'copy'; gleam.drawImage(mask.canvas, 0, 0); gleam.globalCompositeOperation = 'source-in'; gleam.fillStyle = light; gleam.fillRect(0, 0, sheetWidth, sheetHeight);
  ctx.drawImage(gleam.canvas, x0, y0);
}

/* ---------- a circle and an arrow, drawn by hand ---------- */

/** A line whose thickness changes like the one of a marker, up to a share of its length. */
export function marker(ctx: Context, points: readonly (readonly [number, number])[], share: number, thick: (t: number) => number): void {
  const most = points.length - 1, last = clamp(share) * most;
  if (last <= 0) return;
  const at = (i: number): [number, number] => { const n = Math.min(most - 1, Math.floor(i)), t = i - n; return [mix(points[n][0], points[n + 1][0], t), mix(points[n][1], points[n + 1][1], t)]; };
  const steps = Math.max(2, Math.ceil(last)), left: [number, number][] = [], right: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const k = i / steps * last, [x, y] = at(k), [ax, ay] = at(Math.max(0, k - .5)), [bx, by] = at(Math.min(most, k + .5)), long = Math.hypot(bx - ax, by - ay) || 1, half = thick(k / most) / 2;
    left.push([x - (by - ay) / long * half, y + (bx - ax) / long * half]); right.push([x + (by - ay) / long * half, y - (bx - ax) / long * half]);
  }
  ctx.beginPath(); [...left, ...right.reverse()].forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)); ctx.closePath(); ctx.fill();
  for (const k of [0, last]) { ctx.beginPath(); ctx.arc(...at(k), thick(k / most) / 2, 0, 7); ctx.fill(); }
}
function paintRing(ctx: Context, e: EffectOf<'ring'>, pose: Extract<Overlay, { kind: 'ring' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, roll = dice(e.seed), x = e.x * width, y = e.y * height, r = e.r * height, tx = e.to.x * width, ty = e.to.y * height;
  // A little more than one round, and it does not meet its own beginning.
  const begin = -.62 * Math.PI, wild = [roll(), roll(), roll()], circle = Array.from({ length: 64 }, (_, i): [number, number] => { const t = i / 63, a = begin + t * Math.PI * 2.16, far = r * (1.02 + .07 * t + .035 * Math.sin(a * 2 + wild[0] * 6) - .02 * wild[1]); return [x + Math.cos(a) * far * 1.1, y + Math.sin(a) * far * .96]; });
  // The arrow leaves the label on the side of the circle and bends once.
  const side = Math.sign(x - tx) || 1, half = LABEL.width * width * .36, sx = Math.abs(x - tx) > half * 1.2 ? tx + side * half * .8 : tx, sy = ty + LABEL.height * height * .5 * (y >= ty ? 1 : -1), dir = Math.atan2(y - sy, x - sx), ex = x - Math.cos(dir) * r * 1.42, ey = y - Math.sin(dir) * r * 1.3;
  const long = Math.hypot(ex - sx, ey - sy), bend = long * .2 * (side > 0 ? -1 : 1) * (y >= ty ? 1 : -1), cx = (sx + ex) / 2 - (ey - sy) / (long || 1) * bend * side * side, cy = (sy + ey) / 2 + (ex - sx) / (long || 1) * bend;
  const arrow = Array.from({ length: 25 }, (_, i): [number, number] => { const t = i / 24; return [(1 - t) ** 2 * sx + 2 * t * (1 - t) * cx + t * t * ex, (1 - t) ** 2 * sy + 2 * t * (1 - t) * cy + t * t * ey]; });
  const nose = Math.atan2(ey - cy, ex - cx), wing = 46 * u, barbs = [2.55, -2.55].map((a): [number, number][] => [[ex + Math.cos(nose) * 4 * u, ey + Math.sin(nose) * 4 * u], [ex + Math.cos(nose + a) * wing * .55, ey + Math.sin(nose + a) * wing * .55], [ex + Math.cos(nose + a * 1.02) * wing, ey + Math.sin(nose + a * 1.02) * wing]]);
  ctx.globalAlpha = pose.alpha;
  for (const [colour, more, by] of [['rgba(0,0,0,.35)', 9, 4], ['#fff', 7, 0], [RED, 0, 0]] as const) {
    ctx.save(); ctx.translate(by * u * .5, by * u); ctx.fillStyle = colour;
    marker(ctx, circle, pose.circle, t => (7 + 6 * Math.sin(Math.PI * Math.min(1, t * 1.05)) + more) * u);
    if (pose.arrow > 0 && long > 30 * u) { marker(ctx, arrow, pose.arrow, t => (8 + 5 * t + more) * u); if (pose.arrow > .8) for (const barb of barbs) marker(ctx, barb, (pose.arrow - .8) * 5, t => (13 - 4 * t + more) * u); }
    ctx.restore();
  }
  if (pose.label <= 0) return;
  const w = LABEL.width * width, h = LABEL.height * height, sheet = sheets.get(`label ${e.label}`, w * 1.1, h * 1.3, c => {
    // A long label stands in two lines, broken at the space next to its middle: one line would be too small to read.
    const middle = e.label.length / 2, gap = [...e.label.matchAll(/ /g)].map(m => m.index).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0], long = (text: string) => wide(c, text, 100) / 100;
    const lines = gap !== undefined && w * .82 / long(e.label) < h * .4 ? [e.label.slice(0, gap), e.label.slice(gap + 1)] : [e.label], one = Math.max(...lines.map(long));
    const size = Math.min(h * (lines.length > 1 ? .4 : .56), w * .82 / one), text = one * size, pad = size * .5, tall = size * (lines.length > 1 ? 2.72 : 1.56);
    c.translate(w * .55, h * .65); c.rotate(-.035); c.transform(1, 0, SLANT, 1, 0, 0);
    c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 14 * u; c.shadowOffsetY = 5 * u; c.fillStyle = '#fff'; c.fillRect(-text / 2 - pad - 5 * u, -tall / 2 - 5 * u, text + pad * 2 + 10 * u, tall + 10 * u); c.shadowColor = 'transparent';
    const red = c.createLinearGradient(0, -tall / 2, 0, tall / 2); red.addColorStop(0, '#ff3448'); red.addColorStop(1, '#d40a24'); c.fillStyle = red; c.fillRect(-text / 2 - pad, -tall / 2, text + pad * 2, tall);
    c.fillStyle = '#fff'; lines.forEach((line, i) => { const half = long(line) * size / 2; c.font = HEAVY(size); c.fillText(line, -half, size * (.36 + (i - (lines.length - 1) / 2) * 1.18)); });
  });
  ctx.translate(Math.round(tx), Math.round(ty)); if (pose.label !== 1) ctx.scale(pose.label, pose.label); ctx.drawImage(sheet.canvas, -Math.round(sheet.canvas.width / 2), -Math.round(sheet.canvas.height / 2));
}

/* ---------- the goal ---------- */

/** Up to this many the line has a part for every kill, above it is one long bar. */
const PARTS = 15;
function paintGoal(ctx: Context, { count, goal }: EffectOf<'goal'>, { alpha, away, pop, fill }: Extract<Overlay, { kind: 'goal' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, { left, right, top, bottom } = GOAL_SPOT, w = (right - left) * width, h = (bottom - top) * height;
  const shade = sheets.get('goal shade', w * 1.3 / 4, h * 1.9 / 4, c => { const { width: sw, height: sh } = c.canvas, soft = c.createRadialGradient(0, 0, 0, 0, 0, 1); for (const [at, a] of [[0, .62], [.6, .42], [1, 0]]) soft.addColorStop(at, `rgba(4,6,16,${a})`); c.translate(sw / 2, sh / 2); c.scale(sw / 2, sh / 2); c.fillStyle = soft; c.fillRect(-1, -1, 2, 2); });
  const edge = 24 * u, panel = sheets.live('goal', `${count} ${goal} ${pop} ${fill}`, w + edge * 2, h + edge * 2, c => { c.translate(edge, edge); goalPanel(c, count, goal, pop, fill, w, h, u); });
  ctx.globalAlpha = alpha; ctx.translate(left * width - away * 70 * u, top * height);
  ctx.drawImage(shade.canvas, -w * .15, -h * .45, w * 1.3, h * 1.9); ctx.drawImage(panel.canvas, -edge, -edge);
}
function goalPanel(ctx: Context, count: number, goal: number, pop: number, fill: number, w: number, h: number, u: number): void {
  const done = count >= goal, size = 46 * u, base = h * .52, number = String(count), rest = ` / ${goal}`;
  ctx.lineJoin = 'round'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  const write = (text: string, x: number, y: number, s: number, colour: string) => { ctx.font = HEAVY(s); ctx.strokeStyle = DARK; ctx.lineWidth = s * .16; ctx.strokeText(text, x, y); ctx.fillStyle = colour; ctx.fillText(text, x, y); return ctx.measureText(text).width; };
  write('ЦЕЛЬ', 0, base, 25 * u, '#cfd8ee');
  const start = wide(ctx, 'ЦЕЛЬ', 25 * u) + 18 * u, one = wide(ctx, number, size);
  ctx.save(); ctx.translate(start + one / 2, base - size * .36); ctx.scale(1 + pop, 1 + pop); write(number, -one / 2, size * .36, size, count ? YELLOW : '#fff'); ctx.restore();
  write(rest, start + one, base, 32 * u, '#fff');
  // The bar: leaning parts, the newest one grows and is white for a moment.
  const tall = 17 * u, y = h * .72, lean = tall * .5, piece = (x0: number, x1: number) => { ctx.beginPath(); ctx.moveTo(x0 + lean, y); ctx.lineTo(x1 + lean, y); ctx.lineTo(x1, y + tall); ctx.lineTo(x0, y + tall); ctx.closePath(); ctx.fill(); };
  const parts = goal <= PARTS ? goal : 1, gap = parts > 1 ? 5 * u : 0, each = (w - lean - gap * (parts - 1)) / parts, gold = ctx.createLinearGradient(0, y, 0, y + tall); gold.addColorStop(0, '#ffe45c'); gold.addColorStop(1, done ? '#ffb000' : '#ff9d00');
  ctx.fillStyle = 'rgba(6,7,14,.72)'; ctx.save(); ctx.translate(-3.5 * u, -3.5 * u); ctx.beginPath(); ctx.moveTo(lean, y); ctx.lineTo(w + 7 * u, y); ctx.lineTo(w + 7 * u - lean, y + tall + 7 * u); ctx.lineTo(0, y + tall + 7 * u); ctx.closePath(); ctx.fill(); ctx.restore();
  if (parts > 1) for (let i = 0; i < parts; i++) {
    const x = i * (each + gap), now = i === Math.min(count, goal) - 1 && count <= goal;
    ctx.fillStyle = 'rgba(255,255,255,.2)'; piece(x, x + each);
    if (i < count) { ctx.fillStyle = now && fill < 1 ? '#fff' : gold; piece(x, x + each * (now ? fill : 1)); }
  } else {
    ctx.fillStyle = 'rgba(255,255,255,.2)'; piece(0, w - lean);
    const share = clamp((count - 1 + fill) / goal); if (share > 0) { ctx.fillStyle = gold; piece(0, (w - lean) * share); }
  }
}

/* ---------- stickers ---------- */

/** Drawn in a square of 120 around the middle: the outline for the white edge first, then the parts. */
const OUTLINES: Record<Sticker, string> = {
  crown: 'M-46 30L-53 -20A7.5 7.5 0 1 1 -43 -17Q-36 -4 -26 -2Q-11 -16 -4 -39A9 9 0 1 1 4 -39Q11 -16 26 -2Q36 -4 43 -17A7.5 7.5 0 1 1 53 -20L46 30L44 46Q0 57 -44 46Z',
  skull: 'M0 -52C-29 -52 -47 -33 -47 -7C-47 7 -41 17 -32 23L-31 36C-31 43 -27 47 -20 47L20 47C27 47 31 43 31 36L32 23C41 17 47 7 47 -7C47 -33 29 -52 0 -52Z',
  fire: 'M4 -58C9 -36 40 -22 43 14C45 41 24 57 0 57C-25 57 -45 39 -42 12C-40 -5 -29 -13 -26 -29C-19 -22 -15 -15 -15 -7C-3 -19 4 -36 4 -58Z',
};
const STICKERS: Record<Sticker, (ctx: Context) => void> = {
  crown(ctx) {
    const gold = ctx.createLinearGradient(0, -50, 0, 50); gold.addColorStop(0, '#fff3a6'); gold.addColorStop(.45, '#ffcb21'); gold.addColorStop(1, '#f08a00');
    ctx.fillStyle = gold; ctx.fill(new Path2D(OUTLINES.crown));
    ctx.fillStyle = 'rgba(190,92,0,.45)'; ctx.fill(new Path2D('M0 -38Q11 -16 26 -2Q36 -4 48 -20L44 33Q20 40 0 40Z'));
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fill(new Path2D('M-42 -8Q-34 2 -24 3L-22 24Q-31 24 -38 22Z')); ctx.fill(new Path2D('M-2 -26Q-8 -10 -14 -1L-11 26L-3 26Z'));
    const band = ctx.createLinearGradient(-46, 0, 46, 0); band.addColorStop(0, '#ffdf57'); band.addColorStop(.3, '#fff0a0'); band.addColorStop(1, '#e27a00'); ctx.fillStyle = band; ctx.fill(new Path2D('M-46 28Q0 40 46 28L44 46Q0 57 -44 46Z'));
    ctx.strokeStyle = '#6b2f00'; ctx.lineWidth = 2.6; ctx.stroke(new Path2D('M-46 28Q0 40 46 28'));
    for (const [x, y, r, colour] of [[0, 42.5, 6.5, '#ff1f3d'], [-26, 39.5, 4.6, '#28c8ff'], [26, 39.5, 4.6, '#28c8ff']] as const) { ctx.fillStyle = colour; ctx.beginPath(); ctx.ellipse(x, y, r * 1.15, r, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.ellipse(x - r * .35, y - r * .35, r * .3, r * .22, 0, 0, 7); ctx.fill(); }
    for (const [x, y, r] of [[-48, -26, 7.5], [0, -46, 9], [48, -26, 7.5]]) { const ball = ctx.createRadialGradient(x - r * .4, y - r * .4, 0, x, y, r); ball.addColorStop(0, '#fff'); ball.addColorStop(.35, '#ffe056'); ball.addColorStop(1, '#ef8d00'); ctx.fillStyle = ball; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  },
  skull(ctx) {
    const bone = ctx.createLinearGradient(-30, -50, 30, 50); bone.addColorStop(0, '#ffffff'); bone.addColorStop(.55, '#e6e9f2'); bone.addColorStop(1, '#a9b0c4'); ctx.fillStyle = bone; ctx.fill(new Path2D(OUTLINES.skull));
    ctx.fillStyle = 'rgba(70,78,110,.35)'; ctx.fill(new Path2D('M18 -48C36 -41 47 -26 47 -7C47 7 41 17 32 23L31 36C31 43 27 47 20 47L6 47C24 40 26 22 29 14C38 -2 36 -30 18 -48Z'));
    ctx.fillStyle = '#17101c'; for (const side of [1, -1]) { ctx.save(); ctx.scale(side, 1); ctx.fill(new Path2D('M36 -15Q20 -14 6 -2Q4 13 15 18Q32 20 36 -15Z')); ctx.restore(); }
    for (const x of [-21, 21]) { const eye = ctx.createRadialGradient(x, 4, 0, x, 4, 9); eye.addColorStop(0, '#fff'); eye.addColorStop(.28, '#ff4a4a'); eye.addColorStop(.6, 'rgba(255,20,45,.9)'); eye.addColorStop(1, 'rgba(255,20,45,0)'); ctx.fillStyle = eye; ctx.beginPath(); ctx.arc(x, 4, 9, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#17101c'; ctx.fill(new Path2D('M0 13L-7 26Q0 22 7 26Z'));
    ctx.strokeStyle = '#17101c'; ctx.lineCap = 'round'; ctx.lineWidth = 3.4; ctx.stroke(new Path2D('M-23 34Q0 38 23 34M-13 34L-12 46M-4.5 36L-4.5 47M4.5 36L4.5 47M13 34L12 46')); ctx.lineWidth = 2.6; ctx.stroke(new Path2D('M-8 -51L-13 -39L-5 -33L-10 -23'));
  },
  fire(ctx) {
    const outer = ctx.createLinearGradient(0, -58, 0, 57); outer.addColorStop(0, '#ff9a1f'); outer.addColorStop(.45, '#ff4a12'); outer.addColorStop(1, '#d90d1f'); ctx.fillStyle = outer; ctx.fill(new Path2D(OUTLINES.fire));
    const middle = ctx.createLinearGradient(0, -20, 0, 55); middle.addColorStop(0, '#ffc83a'); middle.addColorStop(1, '#ff8410'); ctx.fillStyle = middle; ctx.fill(new Path2D('M5 -24C9 -8 28 2 28 24C28 43 15 54 0 54C-16 54 -28 42 -26 24C-25 12 -16 6 -14 -4C-8 0 -5 5 -4 11C3 1 6 -10 5 -24Z'));
    const inner = ctx.createLinearGradient(0, 8, 0, 54); inner.addColorStop(0, '#fffbe0'); inner.addColorStop(1, '#ffe14a'); ctx.fillStyle = inner; ctx.fill(new Path2D('M2 8C5 18 15 24 15 36C15 47 8 53 0 53C-9 53 -15 46 -14 37C-13 27 -3 23 2 8Z'));
    ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fill(new Path2D('M-33 6C-35 20 -31 32 -23 39C-28 28 -28 16 -26 6C-29 4 -31 4 -33 6Z'));
  },
};
function paintSticker(ctx: Context, e: EffectOf<'sticker'>, { scale, turn }: Extract<Overlay, { kind: 'sticker' }>, width: number, height: number, sheets: Sheets): void {
  const tall = e.size * height, box = tall * 1.35, k = tall / 122;
  const sheet = sheets.get(`sticker ${e.what} ${Math.round(tall)}`, box, box, ctx => {
    const edge = new Path2D(OUTLINES[e.what]);
    ctx.translate(box / 2, box / 2); ctx.scale(k, k); ctx.lineJoin = 'round';
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 12 * k; ctx.shadowOffsetY = 5 * k; ctx.strokeStyle = '#fff'; ctx.lineWidth = 19; ctx.stroke(edge); ctx.restore();
    ctx.strokeStyle = '#1b0c12'; ctx.lineWidth = 7; ctx.stroke(edge); STICKERS[e.what](ctx);
  });
  ctx.translate(e.x * width, e.y * height); ctx.rotate(turn); ctx.scale(scale, scale); ctx.drawImage(sheet.canvas, -box / 2, -box / 2, box, box);
}

/* ---------- a held picture, a second look ---------- */

/** Two colours of rays around the crosshair, a little larger than the frame: the sheet is turned by a few degrees and must not show its corners. */
const RAYS = 1.24, MIDDLE = .47;
function paintFreeze(ctx: Context, e: EffectOf<'freeze'>, { index, alpha, scale, sheet }: Extract<Overlay, { kind: 'freeze' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, w = Math.round(width * RAYS / 2), h = Math.round(height * RAYS / 2);
  // The canvas holds the picture of this moment. It stands, so the cut-out is made once.
  const cut = sheets.get(`cut ${index} ${width}`, width, height, c => {
    const roll = dice(e.seed), points = Array.from({ length: 30 }, (_, i): [number, number] => { const a = i / 30 * Math.PI * 2 + (roll() - .5) * .09, x = Math.cos(a), y = Math.sin(a), far = (Math.abs(x) ** 3.2 + Math.abs(y) ** 3.2) ** (-1 / 3.2) * (.95 + .1 * roll()); return [width / 2 + x * far * width * .315, height * MIDDLE + y * far * height * .385]; });
    const shape = () => { c.beginPath(); points.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x, y)); c.closePath(); };
    c.lineJoin = 'round'; c.save(); c.shadowColor = 'rgba(0,0,0,.75)'; c.shadowBlur = 40 * u; c.shadowOffsetX = 14 * u; c.shadowOffsetY = 18 * u; c.strokeStyle = '#fff'; c.lineWidth = 26 * u; shape(); c.stroke(); c.fill(); c.restore();
    c.save(); shape(); c.clip(); c.translate(width / 2, height * MIDDLE); c.scale(1.08, 1.08); c.drawImage(ctx.canvas, -width / 2, -height * MIDDLE, width, height); c.restore();
    c.strokeStyle = 'rgba(12,6,12,.85)'; c.lineWidth = 4 * u; shape(); c.stroke();
  });
  const rays = sheets.get('rays', w, h, c => {
    c.fillStyle = '#b80a20'; c.fillRect(0, 0, w, h); c.translate(w / 2, h * MIDDLE);
    const roll = dice(41), many = 26; for (let i = 0; i < many; i++) { const a = i / many * Math.PI * 2, wide = Math.PI / many * (.75 + .5 * roll()); c.fillStyle = i % 2 ? '#17060e' : '#2a0713'; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * w, Math.sin(a) * w); c.lineTo(Math.cos(a + wide) * w, Math.sin(a + wide) * w); c.closePath(); c.fill(); }
    const light = c.createRadialGradient(0, 0, 0, 0, 0, w * .62); light.addColorStop(0, 'rgba(255,196,60,.85)'); light.addColorStop(.62, 'rgba(255,90,20,.35)'); light.addColorStop(1, 'rgba(10,2,8,.45)'); c.fillStyle = light; c.fillRect(-w, -h, w * 2, h * 2);
  });
  ctx.globalAlpha = alpha; ctx.save(); ctx.imageSmoothingQuality = 'low'; ctx.translate(width / 2, height * MIDDLE); ctx.rotate((sheet - 1) * .04); ctx.drawImage(rays.canvas, -width * RAYS / 2, -height * RAYS * MIDDLE, width * RAYS, height * RAYS); ctx.restore();
  if (scale === 1) { ctx.drawImage(cut.canvas, 0, 0); return; }
  ctx.translate(width / 2, height * MIDDLE); ctx.scale(scale, scale); ctx.drawImage(cut.canvas, -width / 2, -height * MIDDLE);
}
function paintReplay(ctx: Context, e: EffectOf<'replay'>, { show, bar }: Extract<Overlay, { kind: 'replay' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, edge = 13 * u, inset = 34 * u, long = 150 * u, thick = 9 * u, w = 470 * u, h = 96 * u, pad = 24 * u;
  ctx.globalAlpha = show; ctx.fillStyle = RED;
  for (const [x, y, a, b] of [[0, 0, width, edge], [0, height - edge, width, edge], [0, edge, edge, height - edge * 2], [width - edge, edge, edge, height - edge * 2]]) ctx.fillRect(x, y, a, b);
  // Corners like in a viewfinder. The lower right one is missing: the name of the channel stands there.
  ctx.fillStyle = '#fff'; for (const [right, low] of [[0, 0], [1, 0], [0, 1]]) { const x = right ? width - inset : inset, y = low ? height - inset : inset; ctx.fillRect(right ? x - long : x, low ? y - thick : y, long, thick); ctx.fillRect(right ? x - thick : x, low ? y - long * .6 : y, thick, long * .6); }
  const label = sheets.get(`replay ${e.speed}`, w + pad * 2, h + pad * 2, c => {
    c.translate(pad, pad); const lean = h * .17, box = (x0: number, x1: number, colour: string | CanvasGradient) => { c.fillStyle = colour; c.beginPath(); c.moveTo(x0 + lean, 0); c.lineTo(x1 + lean, 0); c.lineTo(x1, h); c.lineTo(x0, h); c.closePath(); c.fill(); };
    const red = c.createLinearGradient(0, 0, 0, h); red.addColorStop(0, '#ff3a4e'); red.addColorStop(1, '#cf0a24'); c.save(); c.shadowColor = 'rgba(0,0,0,.65)'; c.shadowBlur = 18 * u; c.shadowOffsetY = 5 * u; box(0, w - lean, DARK); c.restore(); box(5 * u, w * .765, red);
    c.fillStyle = '#fff'; for (const x of [34, 62]) { c.beginPath(); c.moveTo((x + 30) * u, h * .29); c.lineTo(x * u, h * .5); c.lineTo((x + 30) * u, h * .71); c.closePath(); c.fill(); }
    const text = 'ПОВТОР', size = Math.min(50 * u, w * .5 / (wide(c, text, 100) / 100)); c.font = HEAVY(size); c.textBaseline = 'alphabetic'; c.fillText(text, 108 * u, h * .5 + size * .36);
    const rate = `${e.speed}x`, small = Math.min(34 * u, w * .16 / (wide(c, rate, 100) / 100)); c.font = HEAVY(small); c.fillStyle = YELLOW; c.fillText(rate, w * .865 - wide(c, rate, small) / 2, h * .5 + small * .36);
  });
  const x = Math.round((width - w) / 2), y = Math.round(height * .052 - (1 - show) * 90 * u); ctx.drawImage(label.canvas, x - Math.round(pad), y - Math.round(pad));
  ctx.fillStyle = 'rgba(8,6,12,.7)'; ctx.fillRect(x, y + h + 8 * u, w - h * .17, 9 * u); ctx.fillStyle = YELLOW; ctx.fillRect(x, y + h + 8 * u, (w - h * .17) * bar, 9 * u);
}

/* ---------- kills in a row ---------- */

function paintCombo(ctx: Context, { count }: EffectOf<'combo'>, { alpha, away, pop, burn }: Extract<Overlay, { kind: 'combo' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, { left, right, top, bottom } = GOAL_SPOT, w = (right - left) * width, h = (bottom - top) * height, edge = 34 * u;
  const panel = sheets.live('combo', `${count} ${pop} ${burn}`, w + edge * 2, h + edge * 2, c => {
    c.translate(edge, edge); c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
    const hot = count > 2, size = 74 * u, text = `x${count}`, one = wide(c, text, size), base = h * .5 + size * .36, x = one + 26 * u, bar = w - x - 14 * u, y = h * .62, tall = 20 * u, end = bar * burn;
    c.save(); c.translate(one / 2, h * .5); c.scale(1 + pop, 1 + pop); c.translate(-one / 2, -h * .5); c.transform(1, 0, SLANT, 1, -SLANT * base, 0); c.font = HEAVY(size); c.strokeStyle = DARK; c.lineWidth = size * .18; c.shadowColor = hot ? `rgba(255,96,10,${.4 + .5 * burn})` : 'rgba(0,0,0,.6)'; c.shadowBlur = 22 * u; c.strokeText(text, 0, base); c.shadowColor = 'transparent';
    const paint = c.createLinearGradient(0, base - size * .74, 0, base); (hot ? LETTERS.fire : LETTERS.gold).forEach((colour, i) => paint.addColorStop(i / 2, colour)); c.fillStyle = paint; c.fillText(text, 0, base); c.restore();
    const small = 29 * u; c.font = HEAVY(small); c.strokeStyle = DARK; c.lineWidth = small * .2; c.strokeText('ПОДРЯД', x, y - 12 * u); c.fillStyle = '#fff'; c.fillText('ПОДРЯД', x, y - 12 * u);
    c.fillStyle = 'rgba(6,7,14,.78)'; c.fillRect(x - 4 * u, y - 4 * u, bar + 8 * u, tall + 8 * u); c.fillStyle = 'rgba(255,255,255,.16)'; c.fillRect(x, y, bar, tall);
    if (burn <= 0) return;
    const fire = c.createLinearGradient(x, 0, x + bar, 0); fire.addColorStop(0, '#ff2a12'); fire.addColorStop(.55, '#ff8a00'); fire.addColorStop(1, '#ffe45c'); c.fillStyle = fire; c.fillRect(x, y, end, tall);
    // A small flame sits on the end of the fuse and flickers with every step of it.
    const lick = 1 + .22 * Math.sin(burn * 90); c.translate(x + end, y + tall * .5); c.scale(.36 * u * lick, .4 * u * (2 - lick)); c.translate(0, -26); for (const [colour, s] of [['#ff4a12', 1], ['#ffc83a', .62], ['#fffbe0', .34]] as const) { c.save(); c.translate(0, 57 * (1 - s)); c.scale(s, s); c.fillStyle = colour; c.fill(new Path2D(OUTLINES.fire)); c.restore(); }
  });
  ctx.globalAlpha = alpha; ctx.drawImage(panel.canvas, left * width - edge - away * 80 * u, top * height - edge);
}

/* ---------- comic cards ---------- */

/** Drawn in a square of 100 around the middle. */
const ICONS: Record<Icon, (ctx: Context) => void> = {
  bag(c) { c.fillStyle = '#8a4b1c'; c.fill(new Path2D('M-24 -8Q-30 -34 0 -36Q30 -34 24 -8Z')); c.fillStyle = '#c9772b'; c.fill(new Path2D('M-34 -10Q0 -24 34 -10L38 34Q0 46 -38 34Z')); c.fillStyle = '#7a3d12'; c.fill(new Path2D('M-22 8L22 8L20 32Q0 37 -20 32Z')); c.fillStyle = '#ffd21f'; c.fillRect(-7, 3, 14, 13); c.lineWidth = 5; c.strokeStyle = '#17101c'; c.stroke(new Path2D('M-34 -10Q0 -24 34 -10L38 34Q0 46 -38 34ZM-24 -8Q-30 -34 0 -36Q30 -34 24 -8')); },
  eye(c) { c.fillStyle = '#fff'; c.strokeStyle = '#17101c'; c.lineWidth = 6; const eye = new Path2D('M-44 0Q0 -44 44 0Q0 44 -44 0Z'); c.fill(eye); c.stroke(eye); c.fillStyle = '#e0112b'; c.beginPath(); c.arc(0, 0, 18, 0, 7); c.fill(); c.fillStyle = '#17101c'; c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(-6, -7, 5, 0, 7); c.fill(); },
  clock(c) { c.fillStyle = '#fff'; c.strokeStyle = '#17101c'; c.lineWidth = 7; c.beginPath(); c.arc(0, 2, 36, 0, 7); c.fill(); c.stroke(); c.lineCap = 'round'; c.stroke(new Path2D('M0 2L0 -20M0 2L15 11M-28 -34L-38 -24M28 -34L38 -24')); c.fillStyle = '#e0112b'; c.beginPath(); c.arc(0, 2, 6, 0, 7); c.fill(); },
  skull(c) { c.scale(.82, .82); c.strokeStyle = '#17101c'; c.lineWidth = 8; c.stroke(new Path2D(OUTLINES.skull)); STICKERS.skull(c); },
};
const minutes = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
function paintComic(ctx: Context, e: EffectOf<'comic'>, { scale, turn, count }: Extract<Overlay, { kind: 'comic' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, w = e.width * width, h = e.height * height, side = e.x < .5 ? 1 : -1, number = count < 0 ? '' : e.clock ? minutes(count) : String(count);
  const sheet = sheets.live(`comic ${side}`, `${e.text} ${number}`, w * 1.1, h * 1.45, c => {
    c.translate(w * .55, h * .62); c.lineJoin = 'round';
    const roll = dice(e.text.length * 7 + 3), jag = () => (roll() - .5) * h * .07, half = w * .47, tall = h * .4;
    // A crooked balloon whose tail points to the hero.
    const corners: [number, number][] = [[-half + jag(), -tall + jag()], [half + jag(), -tall * .92 + jag()], [half * .97 + jag(), tall + jag()], [side * half * .62, tall * .98], [side * half * .9, tall + h * .27], [side * half * .3, tall * 1.0], [-half * .98 + jag(), tall * .94 + jag()]];
    const order = side > 0 ? corners : [corners[0], corners[1], corners[2], corners[5], corners[4], corners[3], corners[6]], balloon = () => { c.beginPath(); order.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x, y)); c.closePath(); };
    c.save(); c.translate(11 * u, 13 * u); c.fillStyle = '#d40a24'; c.strokeStyle = '#d40a24'; c.lineWidth = 9 * u; balloon(); c.fill(); c.stroke(); c.restore();
    const paper = c.createLinearGradient(0, -tall, 0, tall); paper.addColorStop(0, '#ffe95e'); paper.addColorStop(1, '#ffc21a'); c.fillStyle = paper; balloon(); c.fill();
    c.save(); balloon(); c.clip(); c.fillStyle = 'rgba(255,120,0,.34)'; for (let row = 0; row < 9; row++) for (let i = 0; i < 40; i++) { const x = -half + (i + row % 2 / 2) * 17 * u, y = tall + h * .02 - row * 13 * u; c.beginPath(); c.arc(x, y, Math.max(0, 5.6 - row * .66) * u, 0, 7); c.fill(); } c.restore();
    c.strokeStyle = '#120a10'; c.lineWidth = 9 * u; balloon(); c.stroke();
    const icon = tall * 1.25, left = -half + icon * .62; c.save(); c.translate(left, 0); c.rotate(-.08); c.scale(icon / 100, icon / 100); ICONS[e.icon](c); c.restore();
    const from = left + icon * .6, room = half * .94 - from, text = e.text, middle = text.length / 2, gap = number ? undefined : [...text.matchAll(/ /g)].map(m => m.index).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0], lines = gap === undefined ? [text] : [text.slice(0, gap), text.slice(gap + 1)];
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = '#120a10';
    if (number) { const size = Math.min(tall * .5, room / (wide(c, text, 100) / 100)), big = Math.min(tall * 1.12, room / (wide(c, number, 100) / 100)); c.font = HEAVY(size); c.fillText(text, from, -tall * .42); c.font = HEAVY(big); c.fillStyle = '#d40a24'; c.fillText(number, from, -tall * .28 + big * .82); return; }
    const size = Math.min(tall * (lines.length > 1 ? .62 : .8), room / Math.max(...lines.map(l => wide(c, l, 100) / 100))); c.font = HEAVY(size); lines.forEach((line, i) => c.fillText(line, from, size * (.36 + (i - (lines.length - 1) / 2) * 1.16)));
  });
  ctx.translate(Math.round(e.x * width), Math.round(e.y * height)); ctx.rotate(turn); ctx.scale(scale, scale); ctx.drawImage(sheet.canvas, -w * .55, -h * .62);
}

/* ---------- the way through the film ---------- */

function paintRoad(ctx: Context, e: EffectOf<'road'>, { show, grow }: Extract<Overlay, { kind: 'road' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, w = e.width * width, h = e.height * height, pad = 30 * u, { count, marks, share } = e, left = marks.length - count;
  const sheet = sheets.live('road', `${count} ${share.toFixed(4)} ${grow}`, w + pad * 2, h + pad * 2, c => {
    c.translate(pad, pad); c.lineJoin = 'round'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    const lean = h * .1; c.save(); c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 20 * u; c.fillStyle = 'rgba(13,9,18,.88)'; c.beginPath(); c.moveTo(lean, 0); c.lineTo(w, 0); c.lineTo(w - lean, h); c.lineTo(0, h); c.closePath(); c.fill(); c.restore();
    c.fillStyle = RED; c.beginPath(); c.moveTo(lean, 0); c.lineTo(lean + 12 * u, 0); c.lineTo(12 * u, h); c.lineTo(0, h); c.closePath(); c.fill();
    const size = 45 * u, base = h * .4, from = w * .07, long = w * .86, y = h * .7, write = (text: string, x: number, colour: string) => { c.font = HEAVY(size); c.fillStyle = colour; c.fillText(text, x, base); return x + c.measureText(text).width; };
    write(String(count), write('УЖЕ ', from, '#fff'), YELLOW); const text = 'ВПЕРЕДИ ЕЩЁ ', end = wide(c, text + left, size); write(String(left), write(text, from + long - end, '#fff'), '#ff3a4e');
    const far = Math.min(grow, 1) * long, done = share * long; c.lineCap = 'round'; c.lineWidth = 9 * u;
    for (const [to, colour] of [[far, 'rgba(255,255,255,.28)'], [Math.min(far, done), YELLOW]] as const) if (to > 0) { c.strokeStyle = colour; c.beginPath(); c.moveTo(from, y); c.lineTo(from + to, y); c.stroke(); }
    // Every kill is a tick: gold when it is behind us, red when it is still to come.
    marks.forEach((m, i) => { if (m > grow) return; const x = from + m * long; c.fillStyle = 'rgba(13,9,18,.95)'; c.fillRect(x - 5.5 * u, y - 19 * u, 11 * u, 38 * u); c.fillStyle = i < count ? YELLOW : '#ff3a4e'; c.fillRect(x - 3 * u, y - 16 * u, 6 * u, 32 * u); });
    if (share <= grow) { const x = from + done; c.fillStyle = '#fff'; c.strokeStyle = 'rgba(13,9,18,.95)'; c.lineWidth = 6 * u; c.beginPath(); c.moveTo(x, y - 12 * u); c.lineTo(x - 15 * u, y - 36 * u); c.lineTo(x + 15 * u, y - 36 * u); c.closePath(); c.stroke(); c.fill(); }
  });
  ctx.globalAlpha = show; ctx.drawImage(sheet.canvas, Math.round(e.x * width - w / 2 - pad), Math.round(e.y * height - h / 2 - pad - (1 - show) * 60 * u));
}

/* ---------- another match ---------- */

function paintWipe(ctx: Context, e: EffectOf<'wipe'>, { x, word }: Extract<Overlay, { kind: 'wipe' }>, width: number, height: number, sheets: Sheets): void {
  const u = height / 1080, long = width * 1.36, w = Math.round(long / 2), h = Math.round(height / 2);
  // Wide strokes one below the other, dry at both ends and closed in the middle. Half of the size is enough for something that flies.
  const sheet = sheets.get('wipe', w, h, c => {
    const rows = 5, tall = h / rows, solid = w * .13;
    for (let i = 0; i < rows; i++) brush(c, w * .005 * (i % 2), i * tall - tall * .12, w * .99, tall * 1.3, ['#0d0912', '#15101c', '#1d1526'], 21 + i, u / 2);
    for (let i = 0; i < rows; i++) brush(c, w * (.03 + .02 * (i % 3)), i * tall - tall * .06, w * (.93 - .03 * (i % 2)), tall * 1.14, ['#e0112b', '#f0203a', '#c70a22'], 31 + i, u / 2);
    const red = c.createLinearGradient(solid, 0, w - solid, h); red.addColorStop(0, '#d80f28'); red.addColorStop(.5, '#f0263e'); red.addColorStop(1, '#a80519'); c.fillStyle = red; c.fillRect(solid, 0, w - solid * 2, h);
    c.save(); c.globalAlpha = .5; for (let i = 0; i < 4; i++) brush(c, w * (.16 + .03 * i), h * (.02 + .26 * i), w * .66, h * .12, ['#c70a22', '#ff3a4e', '#a80519'], 51 + i, u / 2); c.restore();
    c.fillStyle = 'rgba(12,6,14,.3)'; for (let row = 0; row < 14; row++) for (let i = 0; i < 70; i++) { c.beginPath(); c.arc(solid + (i + row % 2 / 2) * 9 * u, h - row * 8 * u, Math.max(0, 3.6 - row * .26) * u, 0, 7); c.fill(); }
  });
  ctx.imageSmoothingQuality = 'low'; ctx.drawImage(sheet.canvas, x * width - (long - width) / 2, 0, long, height);
  if (word <= 0) return;
  const size = 210 * u, text = `КАТКА ${e.number}`, title = sheets.get(`title ${text}`, width * .8, size * 1.7, c => { const one = wide(c, text, size), fit = Math.min(size, size * width * .7 / one); c.translate(width * .4 - one * fit / size / 2, size * .85 + fit * .36); c.transform(1, 0, SLANT, 1, 0, 0); letters(c, [{ text: 'КАТКА ', colours: LETTERS.white }, { text: String(e.number), colours: LETTERS.gold }], 0, 0, fit); });
  ctx.translate(width / 2 + x * width * 1.12, height * .48); ctx.rotate(-.045); ctx.scale(word, word); ctx.globalAlpha = clamp(1.6 - (word - 1) * 3); ctx.drawImage(title.canvas, -title.canvas.width / 2, -title.canvas.height / 2);
}
