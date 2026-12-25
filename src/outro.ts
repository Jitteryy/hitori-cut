/** An invitation over the last seconds. The fight goes on under it: the crosshair and the captions stay free. */
export type Outro = {
  /** Length counted from the end, so trimming the rest of the video does not take it away from the ending. */
  seconds: number;
  heading: string; name: string; note: string; button: string; link: string;
};
export const OUTRO_TEXTS = ['heading', 'name', 'note', 'button', 'link'] as const;
export const OUTRO_LIMITS: Record<typeof OUTRO_TEXTS[number], number> = { heading: 40, name: 24, note: 40, button: 24, link: 40 };
export const MIN_OUTRO = 1.5, MAX_OUTRO = 6;
/** What is inside and how many are there already: the channel behind the profile link had 7 767 readers on 24.12.2026. The person can change every line. */
export const DEFAULT_OUTRO: Outro = { seconds: 2.4, heading: 'Хочешь так же?', name: '@hsoftt', note: 'Читы для метро · нас 7 000+', button: 'Зайти в Telegram', link: 'Ссылка в профиле' };
export const OUTRO_AVATAR_PATH = 'branding/hsoftt-avatar.webp';
const ACCENT = '#5fe3ff', TELEGRAM = '#2aabee';

export function parseOutro(value: unknown): Outro {
  const raw = value as Partial<Outro> | null, fail = (): never => { throw new Error('В проекте недопустимый призыв в конце видео.'); };
  if (!raw || typeof raw !== 'object' || typeof raw.seconds !== 'number' || !(raw.seconds >= MIN_OUTRO && raw.seconds <= MAX_OUTRO)) return fail();
  const texts = Object.fromEntries(OUTRO_TEXTS.map(key => {
    const text = raw[key];
    return typeof text === 'string' && text.length <= OUTRO_LIMITS[key] && !/[\x00-\x1f\x7f]/.test(text) ? [key, text] : fail();
  })) as Pick<Outro, typeof OUTRO_TEXTS[number]>;
  return { seconds: raw.seconds, ...texts };
}

/** A line as it may be typed or pasted. With a tab in it the montage could not be saved any more. */
export const plainLine = (text: string): string => text.replace(/[\x00-\x1f\x7f]+/g, ' ');
/** What was written last. The words of the person outlive the switch: off and on again does not begin with the example. */
let written = DEFAULT_OUTRO;
export function switchOutro(on: boolean, now?: Outro): Outro | undefined { if (now) written = now; return on ? { ...written } : undefined; }

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const span = (t: number, from: number, length: number) => clamp((t - from) / length);
const ease = (v: number) => 1 - (1 - v) ** 3;
/** Overshoots by a few percent and settles. */
const land = (v: number) => { const c = 1.35; return 1 + (c + 1) * (v - 1) ** 3 + c * (v - 1) ** 2; };

/** The press of the button, the shine on it, and the time after which nothing moves any more. */
const TAP = 1.02, SHINE = 1.5;
export const OUTRO_STILL = 2.12;

/** The last words of the question carry the colour. */
export function splitHeading(text: string): [string, string] {
  const words = text.trim().split(/\s+/), letters = (word: string) => word.replace(/[^\p{L}\p{N}]/gu, '').length;
  if (words.length < 2) return ['', text.trim()];
  let from = words.length - 1;
  if (letters(words[from]) <= 3 && from > 1) from--;
  return [words.slice(0, from).join(' '), words.slice(from).join(' ')];
}

function box(ctx: Context, x: number, y: number, w: number, h: number, r: number) { ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); }
function plane(ctx: Context, x: number, y: number, size: number, color: string) {
  ctx.save(); ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 32, size / 32); ctx.fillStyle = color;
  ctx.fill(new Path2D('M28.6 3.3C30 2.7 31 3.6 30.6 5.5L26.2 27c-.4 1.6-1.3 2-2.7 1L16 22.5l-4 3.8c-.4.4-.7.6-1.3.6l.7-8.1L26 7.3c.7-.6 0-.8-.6-.4L7.6 18.1l-6-1.9c-1.5-.5-1.4-1.6.3-2.3Z')); ctx.restore();
}
function chain(ctx: Context, x: number, y: number, size: number, color: string) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-Math.PI / 4); ctx.strokeStyle = color; ctx.lineWidth = size * .13; ctx.lineCap = 'round';
  for (const side of [-1, 1]) { ctx.save(); ctx.scale(side, 1); ctx.beginPath(); ctx.moveTo(size * .1, -size * .2); ctx.lineTo(size * .32, -size * .2); ctx.arc(size * .32, 0, size * .2, -Math.PI / 2, Math.PI / 2); ctx.lineTo(size * .1, size * .2); ctx.stroke(); ctx.restore(); }
  ctx.beginPath(); ctx.moveTo(-size * .17, 0); ctx.lineTo(size * .17, 0); ctx.stroke(); ctx.restore();
}
/** A pointing hand; the tip of the finger is at x, y. */
function hand(ctx: Context, x: number, y: number, size: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-.3); ctx.scale(size / 100, size / 100); ctx.translate(-46, -4);
  const shape = new Path2D();
  shape.roundRect(36, 2, 20, 74, 10); shape.roundRect(54, 38, 18, 44, 9); shape.roundRect(70, 42, 17, 42, 8.5); shape.roundRect(85, 48, 15, 38, 7.5); shape.roundRect(36, 58, 64, 52, 24);
  const thumb = new Path2D(), turn = new DOMMatrix().translate(40, 98).rotate(-42).translate(-9, -46);
  const part = new Path2D(); part.roundRect(0, 0, 19, 56, 9.5); thumb.addPath(part, turn); shape.addPath(thumb);
  ctx.shadowColor = 'rgba(2,6,16,.55)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
  ctx.lineJoin = 'round'; ctx.lineWidth = 9; ctx.strokeStyle = '#0a1226'; ctx.stroke(shape); ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#fff'; ctx.fill(shape);
  ctx.strokeStyle = 'rgba(10,18,38,.28)'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  for (const [lx, top] of [[55, 60], [71, 60], [86, 62]]) { ctx.beginPath(); ctx.moveTo(lx, top); ctx.lineTo(lx, top + 20); ctx.stroke(); }
  ctx.restore();
}
/** One line that never leaves its place: a long text gets smaller, not narrower. */
function fit(ctx: Context, text: string, font: (size: number) => string, size: number, width: number): number {
  ctx.font = font(size); const wide = ctx.measureText(text).width;
  const next = wide > width ? size * width / wide : size; ctx.font = font(next); return next;
}
const HEAVY = (size: number) => `900 ${size}px "Unbounded Captions", "Arial Black", Arial, sans-serif`;
const TEXT = (weight: number) => (size: number) => `${weight} ${size}px Manrope, "Segoe UI", Arial, sans-serif`;

/** In a phone picture the fight is right below, so the invitation is one low strip. Where there is room beside the crosshair it stays a card. */
const slim = (width: number, height: number): boolean => height > width * 1.4;
/** The strip in units of 1/1080 of the width: the middle of the question, the card, the middle of the note, the end of the shade. The last text ends at 0.292 of the height, the names over the enemies begin there. */
const STRIP = { heading: 298, card: 342, tall: 172, note: 541, shade: 640 } as const;
/** How far below the top of the block the pointing hand sets out, down to the edge of its palm; its shadow goes on for some points. */
const HAND = { strip: 433, card: 749, shadow: 22 } as const;
/** The unit of all sizes, the top of the block, the end of the shade behind it, and `low`, below which nothing is drawn. In an upright picture the shade ends above the crosshair. */
export function outroPlace(width: number, height: number): { u: number; top: number; bottom: number; low: number } {
  if (slim(width, height)) { const u = width / 1080, lift = height * .1 - 192 * u, top = lift + (STRIP.heading - 36) * u; return { u, top, bottom: lift + STRIP.shade * u, low: top + HAND.strip * u + HAND.shadow }; }
  const upright = height > width, u = Math.min(width, height) / 1080 * (upright ? 1 : .66), top = height * (upright ? .13 : .15);
  return { u, top, bottom: top + 650 * u, low: top + HAND.card * u + HAND.shadow };
}

function drawHeading(ctx: Context, cx: number, cy: number, largest: number, room: number, text: string, t: number): void {
  const rise = span(t, .03, .3);
  if (rise <= 0 || !text.trim()) return;
  const [first, last] = splitHeading(text), whole = [first, last].filter(Boolean).join(' '), pop = .84 + .16 * land(rise);
  ctx.save(); ctx.globalAlpha = clamp(rise * 3); ctx.translate(cx, cy); ctx.scale(pop, pop);
  const size = fit(ctx, whole, HEAVY, largest, room); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const wide = ctx.measureText(whole).width, step = first ? ctx.measureText(first + ' ').width : 0, y = size * .34;
  ctx.lineWidth = size * .12; ctx.strokeStyle = 'rgba(8,10,20,.92)'; ctx.shadowColor = 'rgba(4,6,14,.85)'; ctx.shadowBlur = size * .2; ctx.shadowOffsetY = size * .07;
  ctx.strokeText(whole, -wide / 2, y); ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#fff'; if (first) ctx.fillText(first, -wide / 2, y);
  ctx.fillStyle = ACCENT; ctx.fillText(last, -wide / 2 + step, y); ctx.restore();
}
/** The round picture of the channel with the sign of Telegram on its edge. */
function drawAvatar(ctx: Context, x: number, y: number, d: number, avatar?: CanvasImageSource): void {
  const k = d / 156;
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, d / 2, 0, Math.PI * 2); ctx.fillStyle = '#12306a'; ctx.fill(); ctx.clip();
  if (avatar) ctx.drawImage(avatar, x - d / 2, y - d / 2, d, d); ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, d / 2, 0, Math.PI * 2); ctx.lineWidth = 6 * k; ctx.strokeStyle = ACCENT; ctx.stroke();
  const bx = x + d * .36, by = y + d * .36; ctx.beginPath(); ctx.arc(bx, by, 30 * k, 0, Math.PI * 2); ctx.fillStyle = TELEGRAM; ctx.fill(); ctx.lineWidth = 6 * k; ctx.strokeStyle = '#101a35'; ctx.stroke();
  plane(ctx, bx - 1.5 * k, by + .5 * k, 32 * k, '#fff');
}
/** A line of small words that has to be read over any picture. */
function drawPlain(ctx: Context, text: string, x: number, y: number, size: number, color: string): void {
  ctx.lineWidth = size * .2; ctx.strokeStyle = 'rgba(6,9,20,.85)'; ctx.shadowColor = 'rgba(4,6,14,.8)'; ctx.shadowBlur = size * .3; ctx.strokeText(text, x, y + size * .35); ctx.shadowColor = 'transparent';
  ctx.fillStyle = color; ctx.fillText(text, x, y + size * .35);
}

/** The strip of a phone picture: the question, one row with the channel and its button, and what is inside. The last enemy, his name and the crosshair stay in sight below it. */
function drawStrip(ctx: Context, width: number, height: number, outro: Outro, t: number, avatar?: CanvasImageSource): void {
  const { u, top, bottom } = outroPlace(width, height), at = (y: number) => top + (y - STRIP.heading + 36) * u, cx = width / 2;
  ctx.save();
  try {
    ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over'; ctx.lineJoin = 'round';
    const shade = ctx.createLinearGradient(0, 0, 0, bottom), dark = ease(span(t, 0, .26));
    for (const [place, alpha] of [[0, .6], [.55, .56], [.84, .34], [1, 0]]) shade.addColorStop(place, `rgba(4,8,20,${alpha * dark})`);
    ctx.fillStyle = shade; ctx.fillRect(0, 0, width, bottom);
    drawHeading(ctx, cx, at(STRIP.heading), 68 * u, 960 * u, outro.heading, t);

    const come = span(t, .12, .36);
    if (come > 0) {
      const w = 956 * u, h = STRIP.tall * u, x = cx - w / 2, y = at(STRIP.card), cy = y + h / 2, pad = 26 * u;
      ctx.save(); ctx.globalAlpha = clamp(come * 2.4); ctx.translate(0, (land(come) - 1) * 60 * u);
      const glass = ctx.createLinearGradient(x, y, x + w, y + h); glass.addColorStop(0, 'rgba(24,37,72,.95)'); glass.addColorStop(1, 'rgba(9,14,30,.95)');
      ctx.shadowColor = 'rgba(42,171,238,.5)'; ctx.shadowBlur = 36 * u; box(ctx, x, y, w, h, 50 * u); ctx.fillStyle = glass; ctx.fill(); ctx.shadowColor = 'transparent';
      const rim = ctx.createLinearGradient(x, y, x + w, y + h); rim.addColorStop(0, 'rgba(95,227,255,.95)'); rim.addColorStop(.5, 'rgba(95,227,255,.22)'); rim.addColorStop(1, 'rgba(42,171,238,.8)');
      ctx.lineWidth = 3 * u; ctx.strokeStyle = rim; ctx.stroke();
      const d = 118 * u; drawAvatar(ctx, x + pad + d / 2, cy, d, avatar);

      const bw = 306 * u, bh = 116 * u, mx = x + w - pad - bw / 2, tx = x + pad + d + 28 * u, room = mx - bw / 2 - 22 * u - tx, linked = !!outro.link.trim();
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      fit(ctx, outro.name, HEAVY, 58 * u, room); ctx.fillStyle = '#fff'; ctx.fillText(outro.name, tx, cy + (linked ? -8 : 20) * u);
      if (linked) {
        const icon = 40 * u, size = fit(ctx, outro.link, TEXT(800), 40 * u, room - icon - 10 * u);
        chain(ctx, tx + icon / 2, cy + 38 * u, icon, ACCENT); ctx.fillStyle = ACCENT; ctx.fillText(outro.link, tx + icon + 10 * u, cy + 38 * u + size * .35);
      }

      const press = Math.sin(Math.PI * span(t, TAP, .2));
      ctx.save(); ctx.translate(mx, cy); ctx.scale(1 - .06 * press, 1 - .06 * press);
      const blue = ctx.createLinearGradient(-bw / 2, -bh / 2, bw / 2, bh / 2), after = span(t, TAP + .06, .2); blue.addColorStop(0, '#45c4ff'); blue.addColorStop(1, '#1b86e6');
      ctx.shadowColor = `rgba(69,196,255,${.35 + .35 * after})`; ctx.shadowBlur = 26 * u; box(ctx, -bw / 2, -bh / 2, bw, bh, 38 * u); ctx.fillStyle = blue; ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.save(); box(ctx, -bw / 2, -bh / 2, bw, bh, 38 * u); ctx.clip();
      const ripple = span(t, TAP + .05, .55);
      if (ripple > 0 && ripple < 1) { ctx.beginPath(); ctx.arc(bw * .2, bh * .2, bw * .95 * ease(ripple), 0, Math.PI * 2); ctx.fillStyle = `rgba(255,255,255,${.42 * (1 - ripple)})`; ctx.fill(); }
      const sweep = span(t, SHINE, .6);
      if (sweep > 0 && sweep < 1) { const sx = -bw / 2 - 90 * u + (bw + 180 * u) * sweep, light = ctx.createLinearGradient(sx - 60 * u, 0, sx + 60 * u, 34 * u); light.addColorStop(0, 'rgba(255,255,255,0)'); light.addColorStop(.5, 'rgba(255,255,255,.5)'); light.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = light; ctx.fillRect(-bw / 2, -bh / 2, bw, bh); }
      ctx.restore();
      // The last word is the one that has to be read; the others stand smaller above it.
      const words = outro.button.trim().split(/\s+/), last = words.pop()!, first = words.join(' '), sign = 52 * u, from = -bw / 2 + 24 * u + sign + 16 * u, free = bw / 2 - 18 * u - from;
      plane(ctx, -bw / 2 + 24 * u + sign / 2, 0, sign, '#fff'); ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
      if (first) { const size = fit(ctx, first, TEXT(700), 32 * u, free); ctx.fillText(first, from, -20 * u + size * .35); }
      const size = fit(ctx, last, TEXT(800), 44 * u, free); ctx.fillText(last, from, (first ? 20 * u : 0) + size * .35); ctx.restore();

      const reach = ease(span(t, .62, TAP - .62)), leave = span(t, TAP + .36, .3);
      if (reach > 0 && leave < 1) { ctx.globalAlpha = clamp(reach * 2) * (1 - leave); hand(ctx, mx + bw * .22 + (1 - reach) * 90 * u, cy + bh * .26 + (1 - reach) * 130 * u - 8 * u * press, 100 * u); }
      ctx.restore();
    }

    const show = span(t, .34, .3);
    if (show > 0 && outro.note.trim()) {
      ctx.save(); ctx.globalAlpha = ease(show); ctx.translate(cx, at(STRIP.note) + (1 - ease(show)) * 20 * u); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      drawPlain(ctx, outro.note, 0, 0, fit(ctx, outro.note, TEXT(800), 38 * u, 900 * u), '#fff'); ctx.restore();
    }
  } finally { ctx.restore(); }
}

/** `t` counts from the first frame of the invitation. */
export function drawOutro(ctx: Context, width: number, height: number, outro: Outro, t: number, avatar?: CanvasImageSource): void {
  if (t < 0) return;
  if (slim(width, height)) return drawStrip(ctx, width, height, outro, t, avatar);
  const { u, top, bottom } = outroPlace(width, height), cx = width / 2;
  ctx.save();
  try {
    ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over'; ctx.lineJoin = 'round';
    const shade = ctx.createLinearGradient(0, 0, 0, bottom), dark = ease(span(t, 0, .26));
    for (const [at, alpha] of [[0, .9], [.5, .82], [.8, .46], [1, 0]]) shade.addColorStop(at, `rgba(4,8,20,${alpha * dark})`);
    ctx.fillStyle = shade; ctx.fillRect(0, 0, width, bottom);

    drawHeading(ctx, cx, top + 56 * u, 88 * u, 950 * u, outro.heading, t);

    const come = span(t, .12, .36);
    if (come > 0) {
      const w = 880 * u, h = 336 * u, x = cx - w / 2, y = top + 132 * u, pad = 32 * u, round = 60 * u;
      ctx.save(); ctx.globalAlpha = clamp(come * 2.4); ctx.translate(0, (1 - land(come)) * 90 * u);
      const glass = ctx.createLinearGradient(x, y, x + w, y + h); glass.addColorStop(0, 'rgba(24,37,72,.97)'); glass.addColorStop(1, 'rgba(9,14,30,.97)');
      ctx.shadowColor = 'rgba(42,171,238,.55)'; ctx.shadowBlur = 54 * u; box(ctx, x, y, w, h, round); ctx.fillStyle = glass; ctx.fill(); ctx.shadowColor = 'transparent';
      const rim = ctx.createLinearGradient(x, y, x + w, y + h); rim.addColorStop(0, 'rgba(95,227,255,.95)'); rim.addColorStop(.5, 'rgba(95,227,255,.22)'); rim.addColorStop(1, 'rgba(42,171,238,.8)');
      ctx.lineWidth = 3 * u; ctx.strokeStyle = rim; ctx.stroke();

      const d = 156 * u, ax = x + pad + d / 2, ay = y + pad + d / 2;
      drawAvatar(ctx, ax, ay, d, avatar);

      const tx = ax + d / 2 + 34 * u, room = x + w - pad - tx;
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      fit(ctx, outro.name, HEAVY, 68 * u, room); ctx.fillStyle = '#fff'; ctx.fillText(outro.name, tx, ay + (outro.note.trim() ? 2 : 24) * u);
      if (outro.note.trim()) { fit(ctx, outro.note, TEXT(700), 40 * u, room); ctx.fillStyle = '#b4c7ea'; ctx.fillText(outro.note, tx, ay + 60 * u); }

      const press = Math.sin(Math.PI * span(t, TAP, .2)), bw = w - pad * 2, bh = 92 * u, mx = cx, my = y + h - pad * .9 - bh / 2;
      ctx.save(); ctx.translate(mx, my); ctx.scale(1 - .045 * press, 1 - .045 * press);
      const blue = ctx.createLinearGradient(-bw / 2, -bh / 2, bw / 2, bh / 2), after = span(t, TAP + .06, .2); blue.addColorStop(0, '#45c4ff'); blue.addColorStop(1, '#1b86e6');
      ctx.shadowColor = `rgba(69,196,255,${.35 + .35 * after})`; ctx.shadowBlur = 30 * u; box(ctx, -bw / 2, -bh / 2, bw, bh, 46 * u); ctx.fillStyle = blue; ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.save(); box(ctx, -bw / 2, -bh / 2, bw, bh, 46 * u); ctx.clip();
      const ripple = span(t, TAP + .05, .55);
      if (ripple > 0 && ripple < 1) { ctx.beginPath(); ctx.arc(bw * .35, bh * .1, bw * .95 * ease(ripple), 0, Math.PI * 2); ctx.fillStyle = `rgba(255,255,255,${.42 * (1 - ripple)})`; ctx.fill(); }
      const sweep = span(t, SHINE, .6);
      if (sweep > 0 && sweep < 1) { const sx = -bw / 2 - 120 * u + (bw + 240 * u) * sweep, light = ctx.createLinearGradient(sx - 70 * u, 0, sx + 70 * u, 40 * u); light.addColorStop(0, 'rgba(255,255,255,0)'); light.addColorStop(.5, 'rgba(255,255,255,.5)'); light.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = light; ctx.fillRect(-bw / 2, -bh / 2, bw, bh); }
      ctx.restore();
      const label = fit(ctx, outro.button, TEXT(800), 48 * u, bw * .76), sign = label * .92, wide = sign + label * .34 + ctx.measureText(outro.button).width;
      ctx.textAlign = 'left'; plane(ctx, -wide / 2 + sign / 2, 0, sign, '#fff'); ctx.fillStyle = '#fff'; ctx.fillText(outro.button, wide / 2 - ctx.measureText(outro.button).width, label * .35);
      ctx.restore();

      const reach = ease(span(t, .62, TAP - .62)), leave = span(t, TAP + .36, .3);
      if (reach > 0 && leave < 1) { ctx.globalAlpha = clamp(reach * 2) * (1 - leave); hand(ctx, mx + bw * .35 + (1 - reach) * 190 * u, my + bh * .1 + (1 - reach) * 210 * u - 10 * u * press, 128 * u); }
      ctx.restore();
    }

    const show = span(t, .34, .3);
    if (show > 0 && outro.link.trim()) {
      ctx.save(); ctx.globalAlpha = ease(show); ctx.translate(cx, top + 528 * u + (1 - ease(show)) * 34 * u);
      const size = fit(ctx, outro.link, TEXT(800), 48 * u, 800 * u), wide = ctx.measureText(outro.link).width, icon = size * 1.05, gap = size * .32;
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; const from = -(icon + gap + wide) / 2;
      ctx.lineWidth = size * .16; ctx.strokeStyle = 'rgba(6,9,20,.85)'; ctx.shadowColor = 'rgba(4,6,14,.8)'; ctx.shadowBlur = size * .3; ctx.strokeText(outro.link, from + icon + gap, size * .35); ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#fff'; ctx.fillText(outro.link, from + icon + gap, size * .35); chain(ctx, from + icon / 2, 0, icon, ACCENT); ctx.restore();
    }
  } finally { ctx.restore(); }
}
