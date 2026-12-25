import { FLOOR, scoreFrame, strokes, writtenOver, type Fixed, type Make, type Part, type Scene } from './cover';
import { cleanCut, type Figure } from './cover-hero';
import { boxBlur, lumaOf, smooth, type Pixels } from './cover-pixels';
import type { Cutter } from './hero';

/**
 * Looks through many frames of a match and finds the few that make a cover: the player's back clean and whole, an enemy that can be
 * seen, a bright background. A match has hundreds of frames, so everything doubtful is left out.
 */
export type Still = {
  picture: CanvasImageSource; width: number; height: number;
  /** Which recording it is from, and its second. Two frames of one moment give two equal covers. */
  reel: number; time: number;
  /** Seconds since the last elimination and until the next one. */
  since: number; until: number;
  /** Words that stand in the picture. */
  avoid?: readonly Part[];
};
/** A scene and what is known about it. */
export type Found = Scene & { reel: number; time: number; /** 0..1 for the hero, 0..1 for the picture behind him. */ hold: number; look: number; /** Right before an elimination, so the crosshair is at the enemy. */ aimed: boolean };

/** Where the game shows the player from behind, as shares of the picture: the network looks at this part only. */
export const BACK: Part = { left: .29, right: .61, top: .38, bottom: 1 };
/** The place of his upper body. Menus, notices and the weapons lie over it at times. */
const BODY: Part = { left: .36, right: .54, top: .5, bottom: .8 };
/** The notice of an elimination stands over the hero's back for so many seconds. */
const NOTICE = 3.6;

const read = (make: Make, { picture, width, height }: Still, wide: number, part: Part = { left: 0, right: 1, top: 0, bottom: 1 }): Pixels => {
  const w = width * (part.right - part.left), h = height * (part.bottom - part.top), k = Math.min(1, wide / w), ctx = make(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))).getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(picture, width * part.left, height * part.top, w, h, 0, 0, ctx.canvas.width, ctx.canvas.height);
  const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height); ctx.canvas.width = ctx.canvas.height = 1; return pixels;
};
/** How sharp a part is, 0..1: a hero in a quick turn is smeared, and no filter brings him back. */
export function crispness(pixels: Pixels, where?: (i: number) => boolean): number {
  const luma = lumaOf(pixels), { width: w, height: h } = pixels; let fine = 0, wide = 0, n = 0;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x; if (where && !where(i)) continue; const l = luma[i]; fine += Math.abs(4 * l - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w]); wide += Math.abs(4 * l - luma[i - 2] - luma[i + 2] - luma[i - 2 * w] - luma[i + 2 * w]); n++; }
  return n ? smooth(.32, .62, fine / Math.max(1e-6, wide)) * smooth(.02, .07, fine / n) : 0;
}

/** Frames that are needed to tell what stands still. */
const ENOUGH = 8;
/**
 * Buttons, maps and names that somebody put into a recording stand still while everything else moves. The slopes of many frames are added
 * up with their signs: those of a landscape cancel each other, those of a button stay. So every layout of buttons is found, however the player has moved them.
 */
export function fixedOf(stills: readonly Still[], make: Make): Fixed | null {
  const width = 320, height = Math.max(16, Math.round(width * stills[0].height / stills[0].width)), n = width * height, across = new Float32Array(n), down = new Float32Array(n), all = new Float32Array(n); let count = 0;
  for (const still of stills) {
    const luma = lumaOf(read(make, still, width)); if (luma.length !== n) continue;
    let light = 0; for (const v of luma) light += v; if (light / n < .06) continue;
    count++;
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) { const i = y * width + x, dx = luma[i + 1] - luma[i - 1], dy = luma[i + width] - luma[i - width]; across[i] += dx; down[i] += dy; all[i] += Math.hypot(dx, dy); }
  }
  if (count < ENOUGH) return null;
  const edges = new Float32Array(n); for (let i = 0; i < n; i++) { const same = Math.hypot(across[i], down[i]); edges[i] = same / count > .022 && same > all[i] * .62 ? 1 : 0; }
  // From the outline to the whole button: near many edges means inside.
  const near = boxBlur(edges, width, height, 5), at = new Float32Array(n); for (let i = 0; i < n; i++) at[i] = Math.max(smooth(.05, .16, near[i]), edges[i]);
  return { width, height, at };
}

export type Glance = { /** The picture as a whole. */ look: number; /** How promising the player's back is before the network has seen it. */ back: number };
/** A quick look that costs a few milliseconds. The network costs a second or more, so only the best frames get to it. */
export function glance(still: Still, make: Make): Glance {
  const look = scoreFrame(read(make, still, 320)).score, body = read(make, still, 320, BODY), signs = strokes(body, 3); let sum = 0; for (const v of signs) sum += v;
  const written = sum / signs.length, luma = lumaOf(body); let light = 0; for (const v of luma) light += v; light /= luma.length;
  return { look, back: (1 - smooth(.01, .07, written)) * (.25 + .75 * crispness(body)) * smooth(.05, .16, light) * (still.since < NOTICE ? .1 : 1) * (.35 + .65 * look) };
}

/** Whether a cut-out stands where the player stands: low, a little left of the middle, cut by the weapons below, neither a rock nor a scope. 0..1 */
export function stands(figure: Figure, { width, height }: Pick<Still, 'width' | 'height'>): number {
  const kx = figure.box.width / figure.width, ky = figure.box.height / figure.height, left = (figure.box.x + figure.left * kx) / width, right = (figure.box.x + figure.right * kx) / width, top = (figure.box.y + figure.top * ky) / height, bottom = (figure.box.y + figure.bottom * ky) / height, wide = (right - left) * width, tall = (bottom - top) * height, middle = (left + right) / 2;
  if (top < .36 || top > .68 || bottom < FLOOR - .05 || middle < .3 || middle > .6 || right - left > .27 || wide > tall * 1.35 || wide < tall * .32) return 0;
  // A notice that lies across his back leaves a slit in the cut-out.
  let slit = 0, body = 0; for (let x = figure.left; x < figure.right; x++) { let from = -1, to = -1, fill = 0; for (let y = figure.top; y < figure.bottom; y++) if (figure.alpha[y * figure.width + x] > .5) { if (from < 0) from = y; to = y; fill++; } if (from >= 0) { slit += to - from + 1 - fill; body += fill; } }
  return ((smooth(.68, .56, top) + smooth(1.3, .95, wide / tall)) / 2) * (1 - smooth(.03, .1, slit / Math.max(1, body)));
}
/** The player cut out of a frame, and how good he is, 0..1. Null when he is not clean. */
export async function heroIn(still: Still, cutter: Cutter, make: Make): Promise<{ hero: NonNullable<Scene['hero']>; hold: number } | string> {
  const { width, height } = still, box = { x: Math.round(width * BACK.left), y: Math.round(height * BACK.top), width: Math.round(width * (BACK.right - BACK.left)), height: Math.round(height * (BACK.bottom - BACK.top)) }, cut = await cutter.cut(still.picture, box);
  if (!cut) return 'nothing';
  const figure = cleanCut(cut, (height * FLOOR - box.y) * (cut.height ?? box.height) / box.height); if (typeof figure === 'string') return figure;
  const place = stands(figure, still); if (!place) return 'place';
  const over = read(make, still, 640, { left: box.x / width, right: (box.x + box.width) / width, top: box.y / height, bottom: (box.y + box.height) / height }), written = writtenOver(figure, over), kx = figure.width / over.width, ky = figure.height / over.height;
  const inside = (i: number) => { const x = i % over.width, y = (i - x) / over.width; return figure.alpha[Math.min(figure.height - 1, Math.floor(y * ky)) * figure.width + Math.min(figure.width - 1, Math.floor(x * kx))] > .8; };
  const luma = lumaOf(over); let light = 0, n = 0; for (let i = 0; i < luma.length; i += 3) if (inside(i)) { light += luma[i]; n++; }
  const hold = place * (1 - smooth(.015, .05, written)) * (.2 + .8 * crispness(over, inside)) * smooth(.04, .15, n ? light / n : 0);
  return hold > .12 ? { hero: { ...cut }, hold } : 'unclean';
}
/** The enemy at the crosshair right before he falls. Far away he is a few pixels, then he is better not shown at all. */
export async function enemyIn(still: Still, cutter: Cutter): Promise<Scene['enemy'] | null> {
  const { width, height } = still, side = Math.round(height * .34), box = { x: Math.round(width / 2 - side / 2), y: Math.round(height * .5 - side / 2), width: side, height: side }, cut = await cutter.cut(still.picture, box);
  const figure = cut && cleanCut(cut); if (!cut || !figure || typeof figure === 'string') return null;
  const kx = side / figure.width, ky = side / figure.height, w = (figure.right - figure.left) * kx, h = (figure.bottom - figure.top) * ky, x = box.x + figure.left * kx, y = box.y + figure.top * ky, rim = side * .03;
  if (h < height * .075 || h < w * 1.15 || x < box.x + rim || y < box.y + rim || x + w > box.x + side - rim || y + h > box.y + side - rim || Math.abs(x + w / 2 - width / 2) > side * .3) return null;
  return { x, y, width: w, height: h, cut };
}

export type Search = { /** Heroes wanted. */ heroes?: number; /** Looks of the network, the slow part. */ most?: number; /** Milliseconds after which it stops with what it has: a slow phone needs ten seconds for one look. */ patience?: number; signal?: AbortSignal; tell?: (share: number) => void; log?: (what: string) => void };
/** The best scenes: heroes first, then enemies, then bright pictures. Never empty when there are frames. */
export async function scenesOf(stills: readonly Still[], cutter: Cutter | null, make: Make, { heroes = 3, most = 9, patience = 60_000, signal, tell, log }: Search = {}): Promise<Found[]> {
  const begun = Date.now(), late = (share = 1) => Date.now() - begun > patience * share;
  const reels = new Map([...new Set(stills.map(s => s.reel))].map(reel => [reel, fixedOf(stills.filter(s => s.reel === reel), make)]));
  const seen = stills.map(still => ({ still, ...glance(still, make) })), out: Found[] = [], apart = (a: Still, b: { reel: number; time: number }, seconds: number) => a.reel !== b.reel || Math.abs(a.time - b.time) > seconds;
  const scene = ({ picture, width, height, avoid, reel, time, until }: Still, look: number): Found => ({ picture, width, height, reel, time, hold: 0, look, aimed: until < .8, ...(avoid?.length ? { avoid } : {}), ...(reels.get(reel) ? { fixed: reels.get(reel)! } : {}) });
  if (cutter) {
    const queue = [...seen].sort((a, b) => b.back - a.back), enemies = seen.filter(s => s.still.until < .8 && s.look > .15).sort((a, b) => b.look - a.look).slice(0, 2); let runs = 0;
    const tried: Still[] = [];
    // Different moments first; the neighbours of a moment that was not clean only when nothing else is left.
    for (const round of [6, 1.2]) for (const { still, look, back } of queue) {
      if (runs >= most || out.length >= heroes || back < .03 || late(out.length ? 1 : 1.5)) break;
      if (tried.includes(still) || tried.some(t => !apart(still, t, round))) continue;
      signal?.throwIfAborted(); tried.push(still); runs++; tell?.(runs / (most + enemies.length));
      const found = await heroIn(still, cutter, make); log?.(`${still.reel}:${still.time.toFixed(1)} back ${back.toFixed(2)} ${typeof found === 'string' ? found : 'hero ' + found.hold.toFixed(2)}`);
      if (typeof found !== 'string') out.push({ ...scene(still, look), ...found });
    }
    for (const { still, look } of enemies) { if (late()) break; signal?.throwIfAborted(); const enemy = await enemyIn(still, cutter); log?.(`${still.reel}:${still.time.toFixed(1)} enemy ${enemy ? 'yes' : 'no'}`); if (enemy) out.push({ ...scene(still, look), enemy }); }
  }
  for (const { still, look } of [...seen].sort((a, b) => b.look - a.look)) if (out.length < 8 && !out.some(o => !apart(still, o, 4))) out.push(scene(still, look));
  // Without the network the crosshair right before an elimination is the best guess at an enemy.
  for (const { still, look } of seen.filter(s => s.still.until < .8).sort((a, b) => b.look - a.look).slice(0, 3)) if (!out.some(o => o.reel === still.reel && o.time === still.time)) out.push(scene(still, look));
  return out.sort((a, b) => b.hold - a.hold || Number(!!b.enemy) - Number(!!a.enemy) || b.look - a.look);
}
