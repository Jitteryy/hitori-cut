import type { Context, Make } from './cover-art';
import { mix } from './cover-pixels';

/**
 * Soldiers drawn by code for the posters: enemies from the front with a gas mask, and a back for a film whose player cannot be cut out.
 * Every part of the body is a dark shape with a lit edge on both sides, so a figure stays readable at any size. Feet at 0,0, height 200.
 */
export type Dress = { /** Light on the left and on the right edge. */ left: string; right: string; /** The body from the head down to the feet. */ top: string; low: string; eyes: string; /** Width of the lit edge. */ edge: number };
export type Pose = 'across' | 'aim' | 'ready';
type Path = (ctx: Context) => void;

/** One part: a thin edge is left over where the light comes from when the dark shape is laid on it a little aside. */
function part(ctx: Context, path: Path, dress: Dress, fill: CanvasGradient | string): void {
  const d = dress.edge; ctx.save(); ctx.beginPath(); path(ctx); ctx.fillStyle = dress.low; ctx.fill(); ctx.globalAlpha = .62; ctx.fillStyle = dress.left; ctx.fill(); ctx.globalAlpha = 1; ctx.clip();
  ctx.translate(d * .8, d * .8); ctx.beginPath(); path(ctx); ctx.fillStyle = fill; ctx.fill(); ctx.restore();
}
const poly = (...points: readonly (readonly [number, number])[]): Path => ctx => { points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); };
/** A part of an arm or a leg: round at both ends, thinner at one. */
const limb = (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): Path => ctx => { const a = Math.atan2(y1 - y0, x1 - x0); ctx.arc(x0, y0, r0, a + Math.PI / 2, a - Math.PI / 2); ctx.arc(x1, y1, r1, a - Math.PI / 2, a + Math.PI / 2); ctx.closePath(); };
const round = (x: number, y: number, rx: number, ry: number): Path => ctx => { ctx.moveTo(x + rx, y); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.closePath(); };
const block = (x: number, y: number, w: number, h: number): Path => poly([x, y + 1], [x + 1, y], [x + w - 1, y], [x + w, y + 1], [x + w, y + h], [x, y + h]);

/** A rifle along the x axis, its grip at 0,0. */
function rifle(ctx: Context, dress: Dress, fill: string): void {
  part(ctx, poly([-34, -4], [-14, -5], [-12, 1], [-30, 9], [-35, 9]), dress, fill); part(ctx, poly([3, 0], [11, 0], [17, 19], [9, 22]), dress, fill); part(ctx, poly([-6, 0], [1, 0], [-4, 13], [-10, 12]), dress, fill);
  part(ctx, block(20, -5, 26, 7), dress, fill); part(ctx, block(44, -3.4, 24, 3), dress, fill); part(ctx, block(62, -4.6, 9, 5.4), dress, fill); part(ctx, block(-15, -7, 38, 9), dress, fill); part(ctx, block(-4, -13, 18, 5), dress, fill);
}
function legs(ctx: Context, dress: Dress, fill: CanvasGradient): void {
  for (const s of [-1, 1]) { part(ctx, limb(s * 19, -46, 10.5, s * 21, -8, 7.5), dress, fill); part(ctx, limb(s * 13, -90, 14.5, s * 19, -50, 10.5), dress, fill); part(ctx, poly([s * 14, -9], [s * 28, -9], [s * 33, 0], [s * 13, 0]), dress, fill); }
  part(ctx, poly([-26, -100], [26, -100], [22, -78], [0, -84], [-22, -78]), dress, fill);
}
const cloth = (ctx: Context, dress: Dress, end = 0): CanvasGradient => { const g = ctx.createLinearGradient(0, -200, 0, end); g.addColorStop(0, dress.top); g.addColorStop(1, dress.low); return g; };

/** An enemy who looks at us, without his eyes. */
function drawEnemy(ctx: Context, dress: Dress, pose: Pose): void {
  const fill = cloth(ctx, dress), hand = (x: number, y: number) => part(ctx, round(x, y, 5.8, 5.4), dress, fill);
  ctx.save();
  // What he carries on his back stands out at the sides.
  part(ctx, block(-27, -160, 54, 42), dress, fill); legs(ctx, dress, fill);
  part(ctx, ctx => { ctx.moveTo(-14, -160); ctx.quadraticCurveTo(-34, -156, -33, -138); ctx.lineTo(-27, -96); ctx.lineTo(27, -96); ctx.lineTo(33, -138); ctx.quadraticCurveTo(34, -156, 14, -160); ctx.closePath(); }, dress, fill);
  part(ctx, poly([-22, -150], [22, -150], [25, -112], [-25, -112]), dress, fill); for (const x of [-22, -7, 8]) part(ctx, block(x, -120, 13, 17), dress, fill); part(ctx, block(-20, -145, 15, 13), dress, fill);
  if (pose === 'across') { part(ctx, limb(-35, -146, 11, -45, -120, 8.5), dress, fill); part(ctx, limb(35, -146, 11, 44, -122, 8.5), dress, fill); ctx.save(); ctx.translate(-8, -117); ctx.rotate(-.36); rifle(ctx, dress, dress.low); ctx.restore(); part(ctx, limb(-45, -120, 8.5, -14, -112, 7), dress, fill); part(ctx, limb(44, -122, 8.5, 21, -129, 7), dress, fill); hand(-12, -112); hand(20, -129); }
  else if (pose === 'ready') { part(ctx, limb(-35, -146, 11, -47, -118, 8.5), dress, fill); part(ctx, limb(-47, -118, 8.5, -42, -90, 7), dress, fill); hand(-42, -87); part(ctx, limb(35, -146, 11, 46, -124, 8.5), dress, fill); ctx.save(); ctx.translate(40, -140); ctx.rotate(-1.3); rifle(ctx, dress, dress.low); ctx.restore(); part(ctx, limb(46, -124, 8.5, 40, -141, 7), dress, fill); hand(40, -143); }
  else { part(ctx, limb(-35, -146, 11, -40, -124, 9), dress, fill); part(ctx, limb(35, -146, 11, 39, -126, 9), dress, fill); part(ctx, limb(-40, -124, 9, -10, -138, 7), dress, fill); part(ctx, limb(39, -126, 9, 8, -142, 7), dress, fill); }
  for (const s of [-1, 1]) part(ctx, poly([s * 22, -159], [s * 36, -156], [s * 43, -146], [s * 40, -137], [s * 30, -140]), dress, fill);
  // The gas mask, its filter, the helmet.
  part(ctx, block(-9, -166, 18, 10), dress, fill); part(ctx, ctx => { ctx.moveTo(-15, -188); ctx.lineTo(15, -188); ctx.lineTo(14, -172); ctx.quadraticCurveTo(10, -160, 0, -159); ctx.quadraticCurveTo(-10, -160, -14, -172); ctx.closePath(); }, dress, fill);
  part(ctx, limb(0, -168, 6, 0, -161, 7), dress, dress.low);
  part(ctx, ctx => { ctx.moveTo(-19, -181); ctx.bezierCurveTo(-21, -206, 21, -206, 19, -181); ctx.lineTo(16, -184); ctx.quadraticCurveTo(0, -189, -16, -184); ctx.closePath(); }, dress, fill);
  if (pose === 'aim') { part(ctx, round(-1, -147, 10, 9), dress, dress.low); part(ctx, round(-1, -148, 5.4, 5.4), dress, dress.low); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(-1, -148, 2.8, 0, 7); ctx.fill(); part(ctx, block(-5, -163, 8, 7), dress, dress.low); hand(-11, -140); hand(9, -143); }
  ctx.restore();
}
const lenses = (ctx: Context, dress: Dress): void => { for (const [colour, k, high] of [[dress.eyes, 1, 0], ['rgba(255,255,255,.85)', .34, 1.2]] as const) { ctx.fillStyle = colour; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 6.8 - high, -177 - high, 4.8 * k, 3.6 * k, s * .3, 0, 7); ctx.fill(); } } };
export type Sprite = { canvas: OffscreenCanvas; /** Where his feet are. */ x: number; y: number };
/** A figure on a sheet of its own, `size` high: drawn once, set many times. Light on the outline of the whole figure, on every part only a little. */
function spriteOf(make: Make, size: number, dress: Dress, draw: (ctx: Context) => void, eyes = false): Sprite {
  const k = size / 200, w = Math.ceil(k * 150), h = Math.ceil(k * 224), at = (ctx: Context) => { ctx.setTransform(k, 0, 0, k, w / 2, h - k * 6); }, sheet = (): Context => make(w, h).getContext('2d') as Context, own = sheet(); at(own); draw(own); own.setTransform(1, 0, 0, 1, 0, 0);
  for (const [colour, dx, dy] of [[dress.left, 1, .8], [dress.right, -1, .3]] as const) { const rim = sheet(), d = Math.max(1.2, dress.edge * k * 1.25); rim.drawImage(own.canvas, 0, 0); rim.globalCompositeOperation = 'source-in'; rim.fillStyle = colour; rim.fillRect(0, 0, w, h); rim.globalCompositeOperation = 'destination-out'; rim.drawImage(own.canvas, dx * d, dy * d); own.drawImage(rim.canvas, 0, 0); }
  if (eyes) { at(own); const g = own.createRadialGradient(0, -177, 1, 0, -177, 21); g.addColorStop(0, dress.eyes); g.addColorStop(1, 'rgba(0,0,0,0)'); own.globalCompositeOperation = 'source-atop'; own.globalAlpha = .55; own.fillStyle = g; own.fillRect(-24, -200, 48, 48); own.globalAlpha = 1; own.globalCompositeOperation = 'source-over'; lenses(own, dress); own.setTransform(1, 0, 0, 1, 0, 0); }
  return { canvas: own.canvas, x: w / 2, y: h - k * 6 };
}
export const enemySprite = (make: Make, size: number, pose: Pose, dress: Dress): Sprite => spriteOf(make, size, dress, ctx => drawEnemy(ctx, dress, pose), true);
export const backSprite = (make: Make, size: number, dress: Dress): Sprite => spriteOf(make, size, dress, ctx => drawBack(ctx, dress));
/** The player from behind, for a film out of which he cannot be cut. */
function drawBack(ctx: Context, dress: Dress): void {
  const fill = cloth(ctx, dress, -70); ctx.save(); legs(ctx, dress, fill);
  ctx.save(); ctx.translate(30, -128); ctx.rotate(-.5); rifle(ctx, dress, dress.low); ctx.restore();
  part(ctx, limb(-34, -146, 11.5, -46, -118, 9), dress, fill); part(ctx, limb(-46, -118, 9, -30, -100, 7.5), dress, fill); part(ctx, limb(34, -146, 11.5, 46, -122, 9), dress, fill); part(ctx, limb(46, -122, 9, 40, -134, 7), dress, fill);
  part(ctx, ctx => { ctx.moveTo(-13, -162); ctx.quadraticCurveTo(-36, -157, -34, -138); ctx.lineTo(-27, -94); ctx.lineTo(27, -94); ctx.lineTo(34, -138); ctx.quadraticCurveTo(36, -157, 13, -162); ctx.closePath(); }, dress, fill);
  // The backpack with its rolls, pockets and straps.
  part(ctx, ctx => { ctx.moveTo(-23, -166); ctx.lineTo(23, -166); ctx.quadraticCurveTo(29, -164, 28, -150); ctx.lineTo(27, -98); ctx.quadraticCurveTo(0, -92, -27, -98); ctx.lineTo(-28, -150); ctx.quadraticCurveTo(-29, -164, -23, -166); ctx.closePath(); }, dress, fill);
  part(ctx, limb(-22, -167, 6.5, 22, -167, 6.5), dress, fill); part(ctx, block(-21, -156, 42, 19), dress, fill); part(ctx, block(-22, -131, 19, 27), dress, fill); part(ctx, block(3, -131, 19, 27), dress, fill); part(ctx, block(-34, -138, 9, 30), dress, fill); part(ctx, block(25, -138, 9, 30), dress, fill);
  for (const x of [-14, 10]) part(ctx, block(x, -160, 4.5, 60), dress, dress.low);
  part(ctx, block(-9, -178, 18, 12), dress, fill); part(ctx, ctx => { ctx.moveTo(-19, -176); ctx.bezierCurveTo(-23, -207, 23, -207, 19, -176); ctx.quadraticCurveTo(0, -170, -19, -176); ctx.closePath(); }, dress, fill); part(ctx, block(-19, -186, 38, 4), dress, dress.low);
  ctx.restore();
}
/** Places for a crowd: rows from the horizon to the front, those behind first. Nobody stands where `free` says no. */
export function ranks(rows: number, each: number, box: { left: number; right: number; far: number; near: number }, tall: { far: number; near: number }, next: () => number, free: (x: number, y: number, size: number) => boolean = () => true): { x: number; y: number; size: number; depth: number }[] {
  const out: { x: number; y: number; size: number; depth: number }[] = [];
  for (let r = 0; r < rows; r++) { const depth = rows > 1 ? r / (rows - 1) : 1, y = mix(box.far, box.near, depth ** 1.4), size = mix(tall.far, tall.near, depth ** 1.4), many = Math.max(2, Math.round(each * (1 - depth * .35))); for (let i = 0; i < many; i++) { const x = mix(box.left, box.right, (i + .5 + (r % 2 ? .25 : -.25) + (next() - .5) * .35) / many), s = size * (.92 + next() * .16); if (free(x, y, s)) out.push({ x, y, size: s, depth }); } }
  return out;
}
