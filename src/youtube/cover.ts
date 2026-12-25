import { cleanCut, type Cut, type Figure, type Mess } from './cover-hero';
import { drawArrow, drawCorner, drawCrown, drawRing, drawSparks, drawStreaks, drawWords, HEIGHT, LOOKS, setWords, WIDTH, type Block, type Context, type LookName, type Make } from './cover-art';
import { blur, boxBlur, clamp, dice, distance, grade, guided, lumaOf, mix, smooth, type Pixels } from './cover-pixels';
import type { Found } from './cover-scenes';
import { coverWords, type CoverFacts, type CoverWords } from './cover-words';

/**
 * The thumbnail of a video: one frame of it, zoomed in and graded, the hero large in front with a light around him, and a few huge
 * words. Made from the recording itself and from what cover-art.ts draws, the same for the same seed.
 *
 *   frames of the video -> scoreFrame (the best ones) -> the heroes cut out -> makeCovers (three to choose from)
 */
export type { LookName, Make } from './cover-art';
export type { Cut } from './cover-hero';
export { scoreFrame } from './cover-score';
export { coverWords, type CoverFacts, type CoverWords } from './cover-words';

type Box = { x: number; y: number; width: number; height: number };
/** A part of a picture as shares of it, like the marks of a recording. */
export type Part = { left: number; right: number; top: number; bottom: number };
/** A map of a recording: 1 where something never moves. */
export type Fixed = { width: number; height: number; at: Float32Array };
const fixedAt = ({ width, height, at }: Fixed, u: number, v: number): number => at[clamp(Math.floor(v * height), 0, height - 1) * width + clamp(Math.floor(u * width), 0, width - 1)];
export type Scene = {
  picture: CanvasImageSource; width: number; height: number;
  /** The player cut out of a picture. Of another one when `from` is there: a hero from one second of the video before a fight from another. */
  hero?: Cut & { from?: { picture: CanvasImageSource; width: number; height: number }; /** The lowest row that belongs to him, as a share of the height of his picture. In a fight the weapons begin below .815, in the lobby he may be seen whole. */ floor?: number };
  /** Where the enemy is, in pixels of the picture. With a cut-out of his own he gets a red outline, without one only a ring or an arrow. */
  enemy?: Box & { cut?: Cut };
  /** Looking through a scope or in first person: there is no hero to stand in front. */
  scope?: boolean;
  /** Words of somebody else in the picture. They are cut off or covered by ours. */
  avoid?: readonly Part[];
  /** What stands still in the recording: buttons, maps, names. */
  fixed?: Fixed;
  /** The player as he stands in this picture, when a hero from another moment takes his place: he goes. */
  gone?: Cut;
};

/* ---------- what may not be seen ---------- */

/** Where PUBG Mobile keeps its buttons, its map and its notices, as shares of a recording. Players move them, so the picture is looked at as well. */
const BUTTONS: readonly (Part & { much: number })[] = [
  { left: 0, right: 1, top: 0, bottom: .165, much: 1 }, { left: 0, right: .275, top: 0, bottom: .24, much: 1 }, { left: 0, right: 1, top: .825, bottom: 1, much: 1.3 }, { left: .8, right: 1, top: 0, bottom: 1, much: .9 },
  { left: .125, right: .24, top: .31, bottom: .42, much: .6 }, { left: .14, right: .28, top: .62, bottom: .86, much: .6 }, { left: 0, right: .06, top: 0, bottom: 1, much: .4 },
];
/** The lowest row of a recording in which a hero can be seen: the weapons stand below. */
export const FLOOR = .815;
/** Pixels of the cover for one pixel of the recording. Larger than this a hero turns into a watercolour; a small recording may go a little further, or he would be a dwarf. */
const largest = (height: number): number => clamp(2.3 * 720 / height, 2.3, 2.8);
const GRID = 160;
/** A small map of a picture: how much every place is spoiled by buttons and words, 0..1 and more. */
export type Dirt = { width: number; height: number; at: Float32Array; /** Only what was found in the picture, without the usual places. */ signs: Float32Array };
/** Thin, light or very colourful strokes are letters and signs: 1 for every pixel of one. Leaves and clouds are neither thin nor pure. */
export function strokes({ data, width: w, height: h }: Pixels, r: number): Float32Array {
  const n = w * h, pale = new Float32Array(n), vivid = new Float32Array(n), signs = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) { const r = data[p], g = data[p + 1], b = data[p + 2], low = Math.min(r, g, b) / 255, high = Math.max(r, g, b) / 255; pale[i] = low; vivid[i] = high > .55 ? (high - low) * smooth(.45, .8, (high - low) / high) : 0; }
  for (const [plane, least] of [[pale, .5], [vivid, .4]] as const) { const open = extreme(extreme(plane, w, h, r, false), w, h, r, true); for (let i = 0; i < n; i++) if (plane[i] > least && plane[i] - open[i] > .2) signs[i] = 1; }
  return signs;
}
export function dirtOf({ data, width: w, height: h }: Pixels, avoid: readonly Part[] = [], fixed?: Fixed): Dirt {
  const signs = strokes({ data, width: w, height: h }, Math.max(2, Math.round(w / 130)));
  const near = boxBlur(signs, w, h, Math.round(w / 64)), width = GRID, height = Math.max(8, Math.round(GRID * h / w)), at = new Float32Array(width * height), found = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = (x + .5) / width, v = (y + .5) / height; let much = smooth(.05, .22, near[Math.min(h - 1, Math.floor(v * h)) * w + Math.min(w - 1, Math.floor(u * w))]);
    found[y * width + x] = much;
    // With the map of what stands still nothing has to be guessed.
    if (fixed) much = Math.max(much, fixedAt(fixed, u, v)); else for (const b of BUTTONS) if (u >= b.left && u <= b.right && v >= b.top && v <= b.bottom) much = Math.max(much, b.much);
    for (const b of avoid) if (u >= b.left - .008 && u <= b.right + .008 && v >= b.top - .012 && v <= b.bottom + .012) much = 3;
    at[y * width + x] = much;
  }
  return { width, height, at, signs: found };
}
/** The least or the greatest value in a square. The square slides: three comparisons for a value, however large the square is. */
export function extreme(from: Float32Array, w: number, h: number, r: number, most: boolean): Float32Array { return slide(slide(from, w, h, r, most), h, w, r, most); }
/** The same along the rows only; the rows come out as columns. The window is as long as a block, so it is always the end of one block and the beginning of the next. */
function slide(from: Float32Array, w: number, h: number, r: number, most: boolean): Float32Array {
  const long = w + 2 * r, block = 2 * r + 1, sign = most ? 1 : -1, out = new Float32Array(from.length), line = new Float32Array(long).fill(-Infinity), begun = new Float32Array(long), rest = new Float32Array(long);
  for (let y = 0; y < h; y++) {
    // The least value is the greatest one with the sign turned round.
    for (let x = 0; x < w; x++) line[x + r] = sign * from[y * w + x];
    for (let i = 0; i < long; i++) begun[i] = i % block ? Math.max(begun[i - 1], line[i]) : line[i];
    for (let i = long - 1; i >= 0; i--) rest[i] = (i + 1) % block && i + 1 < long ? Math.max(rest[i + 1], line[i]) : line[i];
    for (let x = 0; x < w; x++) out[x * h + y] = sign * Math.max(rest[x], begun[x + 2 * r]);
  }
  return out;
}

/* ---------- where everything stands ---------- */

export type LayoutName = 'low-right' | 'high-right' | 'low-left' | 'high-left' | 'below' | 'above';
type Layout = { name: LayoutName; /** The words, inside this box. */ words: Box; /** The middle of the hero, how tall he may be and where he ends. */ hero: { x: number; tall: number; bottom: number }; /** The enemy beside the hero. */ enemy: { x: number; y: number }; /** The enemy or the crosshair when there is no hero. */ focus: { x: number; y: number } };
/** YouTube writes the length into the lower right corner. */
export const CORNER = { left: 1040, top: 618 } as const;
const BELOW: Box = { x: 45, y: 412, width: 970, height: 262 }, ABOVE: Box = { x: 90, y: 34, width: 1100, height: 240 };
const LAYOUTS: readonly Layout[] = [
  { name: 'low-right', words: { x: 520, y: 318, width: 715, height: 284 }, hero: { x: 305, tall: 610, bottom: 720 }, enemy: { x: 860, y: 165 }, focus: { x: 330, y: 330 } },
  { name: 'high-right', words: { x: 530, y: 48, width: 710, height: 290 }, hero: { x: 305, tall: 610, bottom: 720 }, enemy: { x: 900, y: 510 }, focus: { x: 340, y: 430 } },
  { name: 'low-left', words: { x: 45, y: 385, width: 725, height: 292 }, hero: { x: 980, tall: 610, bottom: 720 }, enemy: { x: 400, y: 205 }, focus: { x: 930, y: 310 } },
  { name: 'high-left', words: { x: 45, y: 48, width: 715, height: 290 }, hero: { x: 975, tall: 610, bottom: 720 }, enemy: { x: 380, y: 520 }, focus: { x: 930, y: 420 } },
  ...[-1, 1].map((side): Layout => ({ name: 'below', words: BELOW, hero: { x: 640 + side * 250, tall: 600, bottom: 668 }, enemy: { x: 640 - side * 260, y: 215 }, focus: { x: 640 + side * 130, y: 215 } })),
  ...[-1, 1].map((side): Layout => ({ name: 'above', words: ABOVE, hero: { x: 640 + side * 270, tall: 375, bottom: 720 }, enemy: { x: 640 - side * 260, y: 490 }, focus: { x: 640 + side * 130, y: 505 } })),
];
export type Plan = {
  layout: LayoutName; /** What of the picture is seen. */ view: Box; tilt: number; words: Box;
  /** Pixels of the cover for one pixel of the hero's picture, where the mask's corner lies, and the circle of his head. He is never turned round: names and numbers of the game would be read backwards. */
  hero?: { scale: number; x: number; y: number; head: { x: number; y: number; r: number } };
  /** The enemy on the cover. */
  enemy?: Box; sign: 'ring' | 'arrow' | 'crown' | 'none';
  /** Corners where something of the game is still seen: a stroke of paint goes over it. */
  corners: readonly { right: boolean; bottom: boolean }[];
  /** How well everything fits: less is better. */
  cost: number;
};
const crownWidth = (r: number): number => clamp(r * 1.75, 96, 190);
const within = (x: number, y: number, b: Box, more = 0): boolean => x > b.x - more && x < b.x + b.width + more && y > b.y - more && y < b.y + b.height + more;

/** Tries every layout with many zooms and places and takes the one with the least rubbish in sight. The seed decides between layouts that are nearly as good. */
export function planCover(scene: Pick<Scene, 'width' | 'height' | 'enemy' | 'scope' | 'gone'>, figure: Figure | null, dirt: Dirt, seed: number, options: { only?: LayoutName; not?: readonly LayoutName[]; /** The hero is from another picture, and this is the map of that one. */ other?: Dirt & { of: { width: number; height: number } } } = {}): Plan {
  const next = dice(seed), { width: w, height: h, enemy } = scene, fancy = LAYOUTS.map(() => next() * 90), signs = next(), tilt = -(2.2 + next() * 2.6);
  // Third person, but the hero could not be cut out: he stays in the picture, a little left of its middle, and is shown there.
  const lonely = !figure && !enemy && !scene.scope, COLS = 40, ROWS = 23; let best: Plan | null = null;
  const least = Math.max(WIDTH / w, HEIGHT / h);
  LAYOUTS.forEach((layout, index) => {
    if ((options.only && options.only !== layout.name) || options.not?.includes(layout.name)) return;
    // The words are turned, and their brush stroke is larger than they are: at its lower end it reaches far below their box.
    const words = layout.words, block = { x: words.x - 40, y: words.y - 28, width: words.width + 80, height: words.height + 88 }, slope = Math.tan(tilt * Math.PI / 180), said = (x: number, y: number) => within(x, y - (x - words.x - words.width / 2) * slope, block);
    {
      let hero: Plan['hero'], seen: ((x: number, y: number) => boolean) | null = null;
      if (figure) {
        const { box } = figure, unit = box.width / figure.width, wide = (figure.right - figure.left) * unit, tall = (figure.bottom - figure.top) * unit, long = figure.right - figure.left < (figure.bottom - figure.top) * .75;
        // Taller than the room for a whole figure: his legs go below the edge.
        const scale = Math.min(layout.hero.tall * (long ? 1.25 : 1) / tall, (layout.name === 'below' ? 900 : 730) / wide, largest(options.other?.of.height ?? h)), top = layout.hero.bottom - Math.min(tall * scale, layout.hero.tall);
        const k = unit * scale, x = clamp(layout.hero.x - (figure.left + figure.right) / 2 * k, -wide * scale * .12 - figure.left * k, WIDTH + wide * scale * .12 - figure.right * k), y = top - figure.top * k;
        hero = { scale, x, y, head: { x: x + figure.head.x * k, y: y + figure.head.y * k, r: figure.head.r * k } };
        const x0 = x, y0 = y; seen = (px, py) => { const mx = Math.floor((px - x0) / k), my = Math.floor((py - y0) / k); return mx >= 0 && my >= 0 && mx < figure.width && my < figure.height && figure.alpha[my * figure.width + mx] > .5; };
      }
      const head = hero?.head, hidden = head ? [-1, 0, 1].reduce((a, i) => a + [-1, 0, 1].filter(j => said(head.x + head.r * i * .9, head.y + head.r * j * .9)).length, 0) : 0;
      const cover = new Uint8Array(COLS * ROWS), own = figure && !options.other, map = options.other ?? dirt, whole = options.other?.of ?? scene; let written = 0, shown = 0, under = 0;
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const x = (i + .5) * WIDTH / COLS, y = (j + .5) * HEIGHT / ROWS; const he = !!seen?.(x, y), ours = said(x, y); cover[j * COLS + i] = ours ? 2 : he ? 1 : 0; if (he) { shown++; if (ours) under++; }
        // Notices over the hero himself: they should lie under our words.
        if (cover[j * COLS + i] === 1 && hero && figure) { const u = figure.box.x + (x - hero.x) / hero.scale, v = figure.box.y + (y - hero.y) / hero.scale; written += map.signs[clamp(Math.floor(v / whole.height * map.height), 0, map.height - 1) * map.width + clamp(Math.floor(u / whole.width * map.width), 0, map.width - 1)]; }
      }
      for (const zoom of figure ? [1.12, 1.2, 1.3, 1.4, 1.5, 1.6, 1.75, 1.9] : [1.3, 1.5, 1.7, 1.9, 2.15, 2.4]) {
        const z = least * zoom, vw = WIDTH / z, vh = HEIGHT / z;
        // The hero stands where he stood, only larger, so that he hides himself. Otherwise the enemy or the crosshair goes to its place.
        const target = own && hero ? { x: figure.box.x + (figure.left + figure.right) / 2 * figure.box.width / figure.width, y: figure.box.y + figure.bottom * figure.box.height / figure.height } : enemy ? { x: enemy.x + enemy.width / 2, y: enemy.y + enemy.height / 2 } : lonely ? { x: w * .45, y: h * .62 } : { x: w / 2, y: h / 2 };
        const goal = own ? { x: clamp(layout.hero.x, 200, 1080), y: HEIGHT - 6 } : figure ? layout.enemy : lonely ? { x: layout.hero.x, y: layout.name === 'below' ? 250 : 480 } : layout.focus;
        for (const dx of [0, -.06, .06, -.13, .13, -.2, .2]) for (const dy of [0, -.05, .05, -.11, .11, -.18, .18]) {
          const x = target.x - goal.x / z + dx * vw, y = target.y - goal.y / z + dy * vh; if (x < 0 || y < 0 || x + vw > w || y + vh > h) continue;
          let rubbish = 0, ghost = 0;
          for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
            if (cover[j * COLS + i]) continue;
            const u = x + (i + .5) / COLS * vw, v = y + (j + .5) / ROWS * vh; rubbish += dirt.at[Math.min(dirt.height - 1, Math.floor(v / h * dirt.height)) * dirt.width + Math.min(dirt.width - 1, Math.floor(u / w * dirt.width))];
            if (own) { const mx = Math.floor((u - figure.box.x) / figure.box.width * figure.width), my = Math.floor((v - figure.box.y) / figure.box.height * figure.height); if (mx >= 0 && my >= 0 && mx < figure.width && my < figure.height && figure.alpha[my * figure.width + mx] > .3) ghost++; }
            // Where the player of this picture was taken out nothing is left to see: words or the new hero belong there.
            else if (scene.gone) { const { box, mask, width: gw = box.width, height: gh = box.height } = scene.gone, mx = Math.floor((u - box.x) / box.width * gw), my = Math.floor((v - box.y) / box.height * gh); if (mx >= 0 && my >= 0 && mx < gw && my < gh && mask[my * gw + mx] > 127) ghost += .7; }
          }
          let cost = rubbish * 3.8 + ghost * 2.2 + (zoom - 1.12) * (own ? 70 : 60) + (Math.abs(dx) + Math.abs(dy)) * 40 + fancy[index] + (figure && layout.name === 'above' ? 110 : 0) + hidden * 60 + written * 4 + (shown ? 420 * Math.max(0, under / shown - .18) : 0), spot: Box | undefined;
          if (enemy) {
            spot = { x: (enemy.x - x) * z, y: (enemy.y - y) * z, width: enemy.width * z, height: enemy.height * z }; const ex = spot.x + spot.width / 2, ey = spot.y + spot.height / 2;
            const rx = Math.max(40, spot.width * .6), ry = Math.max(40, spot.height * .6);
            if (ex < rx || ey < ry || ex > WIDTH - rx || ey > HEIGHT - ry || within(ex, ey, { x: block.x - rx, y: block.y - ry, width: block.width + 2 * rx, height: block.height + 2 * ry }) || (seen && [[0, 0], [rx, 0], [-rx, 0], [0, ry], [0, -ry]].some(([a, b]) => seen!(ex + a, ey + b)))) { cost += 150; spot = undefined; } else if (ex > CORNER.left - 40 && ey > CORNER.top - 60) cost += 60;
          }
          if (!best || cost < best.cost) best = { layout: layout.name, view: { x, y, width: vw, height: vh }, tilt, words, hero, enemy: spot, sign: spot ? signs < .5 ? 'ring' : 'arrow' : hero && figure?.head.clear && signs < .4 && hero.head.y - hero.head.r * .8 - crownWidth(hero.head.r) * .74 > 6 && !within(hero.head.x, hero.head.y - hero.head.r * 1.4, block, hero.head.r * 1.1) ? 'crown' : 'none', corners: [], cost };
        }
      }
    }
  });
  if (best) {
    const plan: Plan = best, { x, y, width, height } = plan.view, free = (cx: number, cy: number) => !within(cx, cy, plan.words, 20) && !(plan.enemy && within(cx, cy, plan.enemy, 60)) && !(plan.hero && Math.hypot(cx - plan.hero.head.x, cy - plan.hero.head.y) < plan.hero.head.r * 1.5);
    plan.corners = [[false, false], [true, false], [false, true]].filter(([right, bottom]) => {
      let sum = 0, all = 0; for (let j = 0; j < 9; j++) for (let i = 0; i < 12; i++) { const px = (i + .5) * 27, py = (j + .5) * 19; if (px / 324 + py / 171 > 1) continue; const cx = right ? WIDTH - px : px, cy = bottom ? HEIGHT - py : py; if (!free(cx, cy)) return false; all++; sum += Math.min(1.5, dirt.signs[Math.min(dirt.height - 1, Math.floor((y + cy / HEIGHT * height) / h * dirt.height)) * dirt.width + Math.min(dirt.width - 1, Math.floor((x + cx / WIDTH * width) / w * dirt.width))]); }
      return sum > all * .12;
    }).map(([right, bottom]) => ({ right, bottom }));
    return plan;
  }
  // A strange size of picture: its middle, words below.
  const z = least * 1.3, vw = WIDTH / z, vh = HEIGHT / z; return { layout: 'below', view: { x: (w - vw) / 2, y: (h - vh) / 2, width: vw, height: vh }, tilt, words: LAYOUTS[4].words, sign: 'none', corners: [], cost: 1e6 };
}

/** The middle of the turned words: in their box, but whole in the picture and out of the corner with the length. */
export function placeWords(box: Box, { width, height }: { width: number; height: number }, tilt: number): { x: number; y: number } {
  const t = tilt * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), ex = (width * c + height * Math.abs(s)) / 2, ey = (width * Math.abs(s) + height * c) / 2, x = clamp(box.x + box.width / 2, ex + 18, WIDTH - ex - 18);
  let y = clamp(box.y + box.height / 2, ey + 14, HEIGHT - ey - 14);
  // The lowest letter that stands in the corner decides.
  for (let k = 0; k <= 8; k++) { const along = width * (k / 8 - .5), px = x + along * c - height / 2 * s, py = y + along * s + height / 2 * c; if (px > CORNER.left && py > CORNER.top) y -= py - CORNER.top; }
  return { x, y };
}

/* ---------- the picture ---------- */

const defaultMake: Make = (width, height) => new OffscreenCanvas(width, height);
export const sheet = (make: Make, width: number, height: number): Context => { const ctx = make(width, height).getContext('2d', { willReadFrequently: true }) as Context | null; if (!ctx) throw new Error('Браузер не дал холст для обложки.'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; return ctx; };

type Picture = { picture: CanvasImageSource; width: number; height: number };
/** A copy of a picture for looking at. */
const smallOf = (make: Make, { picture, width, height }: Picture, wide: number): Pixels => { const ctx = sheet(make, wide, Math.max(1, Math.round(wide * height / width))); ctx.drawImage(picture, 0, 0, ctx.canvas.width, ctx.canvas.height); return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height); };
const partOf = (make: Make, { picture }: Picture, box: Box): Pixels => { const k = Math.min(1, 640 / box.width), ctx = sheet(make, Math.round(box.width * k), Math.round(box.height * k)); ctx.drawImage(picture, box.x, box.y, box.width, box.height, 0, 0, ctx.canvas.width, ctx.canvas.height); return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height); };
const mapOf = (make: Make, of: Picture, avoid?: readonly Part[], fixed?: Fixed): Dirt => dirtOf(smallOf(make, of, 400), avoid, fixed);
// A cut-out is cleaned once, however many covers are made with it.
const cleaned = new WeakMap<Cut, Figure | Mess>();
const once = (cut: Cut, floor?: number): Figure | Mess => { let figure = cleaned.get(cut); if (!figure) cleaned.set(cut, figure = cleanCut(cut, floor)); return figure; };
export function heroOf({ hero, height }: Scene): Figure | Mess | null {
  if (!hero) return null;
  return once(hero, ((hero.from?.height ?? height) * (hero.floor ?? FLOOR) - hero.box.y) * (hero.height ?? hero.box.height) / hero.box.height);
}
const enemyOf = ({ enemy }: Scene): Figure | null => { const figure = enemy?.cut ? once(enemy.cut) : null; return figure && typeof figure === 'object' ? figure : null; };

/** Closes a hole with the colours around it: from small copies of the picture back to the large one. */
function fillHole(pixels: Pixels, hole: Float32Array): void {
  type Level = { w: number; h: number; c: Float32Array; k: Float32Array };
  const { data, width, height } = pixels, first: Level = { w: width, h: height, c: new Float32Array(width * height * 3), k: new Float32Array(width * height) }, levels = [first];
  for (let i = 0; i < first.k.length; i++) { const k = first.k[i] = hole[i] > .02 ? 0 : 1; for (let q = 0; q < 3; q++) first.c[i * 3 + q] = data[i * 4 + q] * k; }
  for (let from = first; from.w > 2 && from.h > 2;) {
    const w = from.w + 1 >> 1, h = from.h + 1 >> 1, to: Level = { w, h, c: new Float32Array(w * h * 3), k: new Float32Array(w * h) };
    for (let y = 0; y < from.h; y++) for (let x = 0; x < from.w; x++) { const i = y * from.w + x, j = (y >> 1) * w + (x >> 1); to.k[j] += from.k[i]; for (let q = 0; q < 3; q++) to.c[j * 3 + q] += from.c[i * 3 + q]; }
    for (let j = 0; j < to.k.length; j++) if (to.k[j] > 1) { for (let q = 0; q < 3; q++) to.c[j * 3 + q] /= to.k[j]; to.k[j] = 1; }
    levels.push(to); from = to;
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const to = levels[l], from = levels[l + 1];
    for (let y = 0; y < to.h; y++) for (let x = 0; x < to.w; x++) {
      const i = y * to.w + x; if (to.k[i] >= 1) continue;
      const fx = clamp((x - .5) / 2, 0, from.w - 1), fy = clamp((y - .5) / 2, 0, from.h - 1), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(from.w - 1, x0 + 1), y1 = Math.min(from.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0; let sum = 0; const c = [0, 0, 0];
      for (const [px, py, k] of [[x0, y0, (1 - tx) * (1 - ty)], [x1, y0, tx * (1 - ty)], [x0, y1, (1 - tx) * ty], [x1, y1, tx * ty]] as const) { const j = py * from.w + px, m = k * from.k[j]; sum += m; for (let q = 0; q < 3; q++) c[q] += from.c[j * 3 + q] * m; }
      if (sum) { for (let q = 0; q < 3; q++) to.c[i * 3 + q] = to.c[i * 3 + q] + c[q] / sum * (1 - to.k[i]); to.k[i] = 1; }
    }
  }
  for (let i = 0; i < first.k.length; i++) if (hole[i] > .02) for (let q = 0; q < 3; q++) data[i * 4 + q] = first.c[i * 3 + q];
}
/**
 * Names, lines and buttons of the game go out of the background, and the rest gets the softness of an open lens: it parts the hero from
 * what is behind him, and what is left of a sign can no longer be read. The enemy stays sharp in a clear patch of his own.
 */
function quiet(make: Make, ground: Pixels, view: Box, { avoid = [], fixed, width, height }: Pick<Scene, 'avoid' | 'fixed' | 'width' | 'height'>, enemy: Box | null, soft: number): void {
  const w = WIDTH / 2, h = HEIGHT / 2, small = sheet(make, w, h), full = sheet(make, WIDTH, HEIGHT); full.putImageData(ground as ImageData, 0, 0); small.drawImage(full.canvas, 0, 0, w, h);
  const signs = strokes(small.getImageData(0, 0, w, h), 4);
  for (const a of avoid) for (let y = Math.max(0, Math.floor((a.top * height - view.y) / view.height * h) - 3); y < Math.min(h, (a.bottom * height - view.y) / view.height * h + 3); y++) for (let x = Math.max(0, Math.floor((a.left * width - view.x) / view.width * w) - 3); x < Math.min(w, (a.right * width - view.x) / view.width * w + 3); x++) signs[y * w + x] = 1;
  if (fixed) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (fixedAt(fixed, (view.x + (x + .5) / w * view.width) / width, (view.y + (y + .5) / h * view.height) / height) > .5) signs[y * w + x] = 1;
  const wide = extreme(signs, w, h, 2, true), hole = new Float32Array(WIDTH * HEIGHT), sharp = new Float32Array(WIDTH * HEIGHT);
  if (enemy) { const cx = enemy.x + enemy.width / 2, cy = enemy.y + enemy.height / 2, r = Math.max(90, Math.hypot(enemy.width, enemy.height)); for (let i = 0; i < sharp.length; i++) sharp[i] = 1 - smooth(r * .75, r * 1.5, Math.hypot(i % WIDTH - cx, Math.floor(i / WIDTH) - cy)); }
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) { const i = y * WIDTH + x; hole[i] = sharp[i] > .5 ? 0 : wide[(y >> 1) * w + (x >> 1)]; }
  fillHole(ground, hole);
  const plane = new Float32Array(WIDTH * HEIGHT);
  for (let q = 0; q < 3; q++) { for (let i = 0; i < plane.length; i++) plane[i] = ground.data[i * 4 + q]; const lens = blur(plane, WIDTH, HEIGHT, soft); for (let i = 0; i < plane.length; i++) ground.data[i * 4 + q] = mix(lens[i], plane[i], sharp[i]); }
}
/**
 * A part of a frame without the squares of its compression. Enlarged two or three times they would be the first thing one sees, so they go
 * before that, at the size they were made: flat places become flat, edges stay, and colours, which a video keeps at half the size, are calmed twice as far.
 */
export function mended(make: Make, { picture }: Picture, box: Box): Context {
  const w = Math.max(1, Math.round(box.width)), h = Math.max(1, Math.round(box.height)), ctx = sheet(make, w, h); ctx.drawImage(picture, box.x, box.y, box.width, box.height, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h), { data } = pixels, luma = lumaOf(pixels), even = guided(guided(luma, luma, w, h, 2, .0016), luma, w, h, 1, .0008), plane = new Float32Array(w * h);
  for (let q = 0; q < 3; q++) { for (let i = 0; i < plane.length; i++) plane[i] = data[i * 4 + q] / 255 - luma[i]; const calm = guided(plane, even, w, h, 4, .0012); for (let i = 0; i < plane.length; i++) data[i * 4 + q] = (even[i] + calm[i]) * 255; }
  ctx.putImageData(pixels as ImageData, 0, 0); return ctx;
}
/** Smooth random hills, 0..1, for flames. */
export function hills(width: number, height: number, cell: number, seed: number): (x: number, y: number) => number {
  const w = Math.ceil(width / cell) + 2, h = Math.ceil(height / cell) + 2, next = dice(seed), at = Float32Array.from({ length: w * h }, () => next());
  return (x, y) => { const fx = clamp(x / cell, 0, w - 1.001), fy = clamp(y / cell, 0, h - 1.001), x0 = Math.floor(fx), y0 = Math.floor(fy), tx = smooth(0, 1, fx - x0), ty = smooth(0, 1, fy - y0), i = y0 * w + x0; return mix(mix(at[i], at[i + 1], tx), mix(at[i + w], at[i + w + 1], tx), ty); };
}
/** A plane stretched over a box of the cover, smooth between its values. */
export function stretch(from: Float32Array, fw: number, fh: number, box: Box): Float32Array {
  const out = new Float32Array(WIDTH * HEIGHT), kx = fw / box.width, ky = fh / box.height;
  for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(HEIGHT, box.y + box.height); y++) {
    const v = clamp((y + .5 - box.y) * ky - .5, 0, fh - 1), y0 = Math.floor(v), y1 = Math.min(fh - 1, y0 + 1), ty = v - y0;
    for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(WIDTH, box.x + box.width); x++) { const u = clamp((x + .5 - box.x) * kx - .5, 0, fw - 1), x0 = Math.floor(u), x1 = Math.min(fw - 1, x0 + 1), tx = u - x0; out[y * WIDTH + x] = mix(mix(from[y0 * fw + x0], from[y0 * fw + x1], tx), mix(from[y1 * fw + x0], from[y1 * fw + x1], tx), ty); }
  }
  return out;
}
/** Light around a figure: a thin line that is almost white, a coloured one, and flames that fade. Added to the picture under the figure. */
function lightAround(data: Uint8ClampedArray, shape: Float32Array, core: readonly number[], glow: readonly number[], far: readonly number[], size: number, seed: number): void {
  const reach = size * 17, away = distance(i => shape[i] > .5, WIDTH, HEIGHT, reach), wave = hills(WIDTH, HEIGHT, 46, seed), fine = hills(WIDTH, HEIGHT, 15, seed + 1);
  for (let i = 0, p = 0; i < away.length; i++, p += 4) {
    const d = away[i]; if (d >= reach) continue; const x = i % WIDTH, y = (i - x) / WIDTH;
    // Flames rise: the hills are looked up lower than the pixel.
    const lick = .62 + wave(x, y + d * .7) * .62 + fine(x, y + d) * .3, f = d / (size * lick), soft = Math.exp(-f / 4.4) * .95 * smooth(reach, reach * .5, d), near = 1 - smooth(size * .95, size * 1.75, d), white = 1 - smooth(size * .3, size * .95, d);
    for (let q = 0; q < 3; q++) { const colour = mix(far[q], glow[q], clamp(1.35 - f / 3)); let v = data[p + q]; v = 255 - (255 - v) * (1 - soft * colour / 255); v = mix(v, glow[q], near); data[p + q] = mix(v, core[q], white * .92); }
  }
}

/* ---------- the cover ---------- */

export type CoverOptions = { make?: Make; only?: LayoutName; not?: readonly LayoutName[]; /** False: no crown, however well it would fit. */ crown?: boolean };
/** What was drawn, for the caller and for tests. */
export type Drawn = { plan: Plan; /** `shown`, `none`, or why the cut-out was refused. */ hero: 'shown' | 'none' | Mess; block: Block };

/** Letters lower than this are not read on a phone. */
const SMALLEST = HEIGHT * .125;
/** Draws one cover of 1280 x 720. The font has to be loaded before. */
export function drawCover(ctx: Context, scene: Scene, words: CoverWords, lookName: LookName, seed: number, options: CoverOptions = {}): Drawn {
  const make = options.make ?? defaultMake, look = LOOKS[lookName], next = dice(seed + 77), { width: w, height: h } = scene, frame = WIDTH * HEIGHT;
  const dirt = mapOf(make, scene, scene.avoid, scene.fixed);
  const from = scene.hero?.from ?? scene, cut = scene.scope && !scene.hero?.from ? null : heroOf(scene), figure = cut && typeof cut === 'object' ? cut : null;
  const plan = planCover(scene, figure, dirt, seed, { only: options.only, not: options.not, other: figure && scene.hero?.from ? { ...mapOf(make, scene.hero.from), of: scene.hero.from } : undefined }), { view } = plan, zoom = WIDTH / view.width;

  const enemyCut = enemyOf(scene);

  // The background.
  const back = sheet(make, WIDTH, HEIGHT); back.drawImage(scene.picture, view.x, view.y, view.width, view.height, 0, 0, WIDTH, HEIGHT);
  const ground = back.getImageData(0, 0, WIDTH, HEIGHT), passes = (scale: number) => scale > 1.8 ? 2 : scale > 1.2 ? 1 : 0;
  const former = scene.gone ? heroOf({ ...scene, hero: scene.gone }) : scene.hero?.from ? null : figure;
  if (figure && former && typeof former === 'object') {
    const old = stretch(former.alpha, former.width, former.height, { x: (former.box.x - view.x) * zoom, y: (former.box.y - view.y) * zoom, width: former.box.width * zoom, height: former.box.height * zoom }), wide = distance(i => old[i] > .3, WIDTH, HEIGHT, 40);
    // Below the row where the cut-out ends he goes on with his legs.
    const low = (former.box.y + former.bottom * former.box.height / former.height - view.y) * zoom, from = (former.box.x + former.left * former.box.width / former.width - view.x) * zoom, to = (former.box.x + former.right * former.box.width / former.width - view.x) * zoom;
    for (let i = 0; i < frame; i++) { const x = i % WIDTH; old[i] = wide[i] < 12 || i >= low * WIDTH && x > from - 12 && x < to + 12 ? 1 : 0; }
    fillHole(ground, old);
  }
  quiet(make, ground, view, scene, plan.enemy ?? null, figure ? 1.5 : 1.2);
  grade(ground, { strength: 1.1, saturation: look.saturation * 1.18, fine: .8, clarity: .95, dark: look.dark, light: look.light, middle: figure ? .46 : .47, passes: passes(zoom) });
  // Darker towards the edges, with the colour of the look in the lower part.
  for (let i = 0, p = 0; i < frame; i++, p += 4) {
    const x = (i % WIDTH) / WIDTH - .5, y = Math.floor(i / WIDTH) / HEIGHT - .5, edge = 1 - .46 * smooth(.38, .8, Math.hypot(x * 1.02, y * 1.05)), low = smooth(.12, .5, y) * .26;
    for (let q = 0; q < 3; q++) { const v = ground.data[p + q] * edge; ground.data[p + q] = 255 - (255 - v) * (1 - low * look.far[q] / 255 * (.35 + v / 400)); }
  }
  // The enemy glows red.
  const red = [[255, 226, 214], [255, 26, 36], [255, 0, 24]] as const;
  if (plan.enemy) {
    const { x, y, width, height } = plan.enemy, shape = enemyCut;
    if (shape) {
      const at = stretch(shape.alpha, shape.width, shape.height, { x: (shape.box.x - view.x) * zoom, y: (shape.box.y - view.y) * zoom, width: shape.box.width * zoom, height: shape.box.height * zoom }), kept = ground.data.slice();
      lightAround(ground.data, at, red[0], red[1], red[2], clamp((shape.bottom - shape.top) * shape.box.height / shape.height * zoom / 42, 3, 6.5), seed + 9);
      for (let i = 0, p = 0; i < frame; i++, p += 4) if (at[i]) for (let q = 0; q < 3; q++) ground.data[p + q] = mix(ground.data[p + q], clamp(255 - (255 - kept[p + q]) * (1 - red[1][q] / 255 * .3), 0, 255), at[i]);
    }
    else { const cx = x + width / 2, cy = y + height / 2, r = Math.max(70, Math.hypot(width, height) * .8); for (let i = 0, p = 0; i < frame; i++, p += 4) { const d = Math.hypot(i % WIDTH - cx, Math.floor(i / WIDTH) - cy) / r; if (d < 1) { const k = (1 - d * d) ** 2 * .42; for (let q = 0; q < 3; q++) ground.data[p + q] = 255 - (255 - ground.data[p + q]) * (1 - k * red[1][q] / 255); } } }
  }

  // The hero.
  if (figure && plan.hero) {
    const { hero } = plan, box = { x: hero.x, y: hero.y, width: figure.box.width * hero.scale, height: figure.box.height * hero.scale }, k = box.width / figure.width;
    // Only the part of the cover where he stands is worked on.
    const x0 = clamp(Math.floor(box.x + figure.left * k) - 8, 0, WIDTH - 40), y0 = clamp(Math.floor(box.y + figure.top * k) - 8, 0, HEIGHT - 40), pw = clamp(Math.ceil((figure.right - figure.left) * k) + 16, 40, WIDTH - x0), ph = clamp(Math.ceil((figure.bottom - figure.top) * k) + 16, 40, HEIGHT - y0), front = sheet(make, pw, ph);
    const clean = mended(make, from, figure.box);
    front.translate(-x0, -y0); front.drawImage(clean.canvas, 0, 0, clean.canvas.width, clean.canvas.height, box.x, box.y, box.width, box.height);
    const shape = stretch(figure.alpha, figure.width, figure.height, box), person = front.getImageData(0, 0, pw, ph), own = new Float32Array(pw * ph);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) own[y * pw + x] = shape[(y + y0) * WIDTH + x + x0];
    grade(person, { strength: 1.15, saturation: look.saturation, fine: 1.05, clarity: .8, dark: look.dark, light: look.light, middle: .4, passes: passes(hero.scale) }, own);
    lightAround(ground.data, shape, look.core, look.glow, look.far, 7.5, seed + 3);
    // Light that falls on his edges, more from above.
    const deep = distance(i => own[i] < .5, pw, ph, 34), last = pw * ph - 1;
    for (let j = 0, r = 0; j <= last; j++, r += 4) {
      const a = own[j]; if (!a) continue; const y = Math.floor(j / pw), p = ((y + y0) * WIDTH + j % pw + x0) * 4, up = deep[Math.max(0, j - 7 * pw)], down = deep[Math.min(last, j + 7 * pw)], top = clamp(.45 + (down - up) / 16, .15, 1), bright = (person.data[r] + person.data[r + 1] + person.data[r + 2]) / 765, rim = clamp(Math.exp(-deep[j] / 7) * top * (.4 + bright * 1.4) * (y + y0 > HEIGHT - 8 ? .3 : 1));
      for (let q = 0; q < 3; q++) ground.data[p + q] = mix(ground.data[p + q], 255 - (255 - person.data[r + q]) * (1 - rim * look.glow[q] / 255), a);
    }
  }
  // A little grain, as on film: without it the soft background and the sharp hero look glued together.
  const grain = dice(seed + 31); for (let i = 0, p = 0; i < frame; i++, p += 4) { const g = (grain() - .5) * 9; for (let q = 0; q < 3; q++) ground.data[p + q] += g; }
  back.putImageData(ground, 0, 0); ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(back.canvas, 0, 0, WIDTH, HEIGHT);

  // Light, a sign, words.
  const box = plan.words;
  // Two lines are read at once. Three only where two would be too small for a phone.
  const two = setWords(ctx, [words.top, words.bottom], box.width, box.height), three = words.top.includes(' ') ? setWords(ctx, [...halves(words.top), words.bottom], box.width, box.height + 20) : null, least = (b: Block) => Math.min(...b.rows.map(r => r.tall)), block = three && least(two) < SMALLEST && least(three) > least(two) * 1.15 ? three : two, middle = placeWords(box, block, plan.tilt);
  const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].filter(([x, y]) => !(within(x * WIDTH, y * HEIGHT, { x: box.x - 160, y: box.y - 90, width: box.width + 320, height: box.height + 180 }))) as [number, number][];
  for (const { right, bottom } of plan.corners) drawCorner(ctx, look, right, bottom, seed + 40 + (right ? 1 : 0) + (bottom ? 2 : 0));
  drawStreaks(ctx, look, corners.filter(() => next() < .8), seed + 21); drawSparks(ctx, look, 46, seed + 22, (x, y) => !plan.hero || Math.hypot(x - plan.hero.head.x, y - plan.hero.head.y) > plan.hero.head.r * 1.4);
  if (plan.enemy && plan.sign !== 'none') {
    const { x, y, width, height } = plan.enemy, cx = x + width / 2, cy = y + height / 2, rx = Math.max(46, width * .85), ry = Math.max(46, height * .72);
    if (plan.sign === 'ring') drawRing(ctx, cx, cy, rx, ry, seed + 4);
    else { const side = cx > middle.x ? 1 : -1, away = cx + side * 250 > WIDTH - 40 || cx + side * 250 < 40 ? -side : side, high = cy > 230 ? -1 : 1; drawArrow(ctx, { x: cx + away * (rx + 190), y: cy + high * (ry * .4 + 120) }, { x: cx + away * (rx * .8 + 14), y: cy + high * ry * .3 }, 50, .22 * away * high, look.second, look.edge); }
  }
  if (plan.sign === 'crown' && plan.hero && options.crown !== false) { const { x, y, r } = plan.hero.head; ctx.save(); ctx.translate(x, y - r * .8); ctx.rotate((next() - .5) * .36); drawCrown(ctx, crownWidth(r)); ctx.restore(); }
  ctx.translate(middle.x, middle.y); ctx.rotate(plan.tilt * Math.PI / 180); drawWords(ctx, make(WIDTH, HEIGHT), block, look, seed + 13); ctx.restore();
  return { plan, hero: figure ? 'shown' : typeof cut === 'string' ? cut : 'none', block };
}
/** A long line in two, as even as it goes. */
function halves(text: string): string[] {
  const parts = text.split(' '); let best = [text], least = Infinity;
  for (let i = 1; i < parts.length; i++) { const pair = [parts.slice(0, i).join(' '), parts.slice(i).join(' ')], long = Math.max(pair[0].length, pair[1].length); if (long < least) { least = long; best = pair; } }
  return best;
}

/* ---------- the best scenes and three covers ---------- */

/** How much of a hero lies under letters of the game, 0..1: light or pure colours in thin strokes. `over` is his box of the picture in pixels of the picture or fewer. */
export function writtenOver({ alpha, width: w, height: h }: Figure, over: Pixels): number {
  const signs = strokes(over, Math.max(2, Math.round(over.width / 160))); let sum = 0, all = 0;
  for (let y = 0; y < over.height; y++) for (let x = 0; x < over.width; x++) if (alpha[Math.min(h - 1, Math.floor((y + .5) / over.height * h)) * w + Math.min(w - 1, Math.floor((x + .5) / over.width * w))] > .5) { all++; sum += signs[y * over.width + x]; }
  return all ? sum / all : 1;
}
export type Cover = { /** A JPEG of 1280 x 720 under 2 MB. */ file: Blob; words: CoverWords; look: LookName; layout: LayoutName; /** Which of the given scenes the background is, and the hero's when he comes from another one. */ scene: number; heroScene?: number; hero: boolean };
export type MakeOptions = CoverOptions & { signal?: AbortSignal; onCover?: () => void; /** For places without convertToBlob. */ encode?: (canvas: OffscreenCanvas, quality: number) => Promise<Blob> };
/** YouTube takes no thumbnail over 2 MB. */
export const MAX_BYTES = 2 * 1024 * 1024 - 1024;

const toBlob = (canvas: OffscreenCanvas, quality: number): Promise<Blob> => canvas.convertToBlob({ type: 'image/jpeg', quality });
/** One cover as a file. */
export async function makeCover(scene: Scene, words: CoverWords, look: LookName, seed: number, options: MakeOptions = {}): Promise<Cover> {
  const ctx = sheet(options.make ?? defaultMake, WIDTH, HEIGHT), { plan, hero } = drawCover(ctx, scene, words, look, seed, options), encode = options.encode ?? toBlob;
  for (const quality of [.93, .86, .76, .6, .4]) { const file = await encode(ctx.canvas, quality); if (file.size <= MAX_BYTES) return { file, words, look, layout: plan.layout, scene: 0, hero: hero === 'shown' }; }
  throw new Error('Обложка получилась больше 2 МБ.');
}
/**
 * Up to three different covers: other words, another look, another layout, and other moments when there are good ones. `scenes` come from
 * cover-scenes.ts, the best first. A hero whose own surroundings are dull, and one that is shown for the second time, stands before another
 * bright moment of the same video.
 */
export async function makeCovers(scenes: readonly Found[], facts: CoverFacts, seed: number, options: MakeOptions & { count?: number; texts?: readonly CoverWords[] } = {}): Promise<Cover[]> {
  if (!scenes.length) throw new Error('Для обложки нет ни одного кадра.');
  const count = options.count ?? 3, next = dice(seed + 501), texts = options.texts?.length ? options.texts : coverWords(facts, seed), looks: LookName[] = ['fire', 'ice', 'gold'], turn = Math.floor(next() * 3), crowned = Math.floor(next() * count), out: Cover[] = [], used: LayoutName[] = [];
  const heroes = scenes.flatMap((scene, index) => scene.hero && !scene.scope ? [{ scene, index }] : []), views = scenes.map((scene, index) => ({ scene, index })).sort((a, b) => b.scene.look - a.scene.look), foes = views.filter(v => v.scene.enemy), aims = views.filter(v => v.scene.aimed && v.scene.look > .1);
  const shown = new Set<number>(), finest = views[0].scene.look;
  const queue: { scene: Scene; index: number; hero?: number }[] = heroes.length ? Array.from({ length: count }, (_, i) => {
    const { scene, index } = heroes[i % heroes.length], fresh = i < heroes.length && scene.look > finest * .55;
    const back = foes[i] ?? (fresh ? undefined : views.find(v => v.index !== index && !shown.has(v.index) && !heroes.slice(0, count).some(o => o.index === v.index && o.scene.look > finest * .55) && v.scene.look > Math.max(.12, finest * .4)));
    shown.add(back?.index ?? index);
    return !back || back.index === index ? { scene, index } : { index: back.index, hero: index, scene: { ...back.scene, scope: false, gone: back.scene.hero ?? somebody(back.scene), hero: { ...scene.hero!, from: { picture: scene.picture, width: scene.width, height: scene.height } } } };
  }) : [];
  const lone = (v: { scene: Found; index: number }) => ({ index: v.index, scene: { ...v.scene, hero: undefined, enemy: v.scene.enemy ?? (v.scene.aimed ? aimAt(v.scene) : undefined), scope: true } });
  // Without a hero the enemy carries the cover, and without both the brightest view.
  if (!queue.length) queue.push(...foes.map(lone), ...aims.filter(a => !a.scene.enemy).map(lone), ...views.filter(v => !v.scene.aimed).map(lone));
  for (let i = 0; i < count; i++) {
    options.signal?.throwIfAborted(); const { scene, index, hero } = queue[i % queue.length];
    const cover = await makeCover(scene, texts[i % texts.length], looks[(turn + i) % 3], seed * 7 + i * 101, { ...options, not: used, crown: i === crowned && options.crown !== false }); used.push(cover.layout); if (used.length > 4) used.length = 0;
    options.onCover?.(); out.push({ ...cover, scene: index, ...(cover.hero && hero !== undefined ? { heroScene: hero } : {}) });
  }
  return out;
}
/** Where the player stands in a picture out of which nobody has cut him: roughly his back, so that he does not stand there a second time. A larger round head would pass for the aim of the game (cover-hero.ts). */
const somebody = ({ width, height }: Pick<Scene, 'width' | 'height'>): Cut => {
  const box = { x: Math.round(width * .355), y: Math.round(height * .4), width: Math.round(width * .2), height: height - Math.round(height * .4) }, w = 100, h = 130;
  return { box, width: w, height: h, mask: Uint8Array.from({ length: w * h }, (_, i) => { const x = i % w, y = Math.floor(i / w); return Math.hypot(x - 50, (y - 24) * .85) < 17 || Math.abs(x - 50) < 36 && y > 36 ? 255 : 0; }) };
};
/** The crosshair right before an elimination as an enemy without an outline: a ring and an arrow show where to look. */
const aimAt = ({ width, height }: Pick<Scene, 'width' | 'height'>): NonNullable<Scene['enemy']> => { const side = clamp(height * .1, 40, 160); return { x: width / 2 - side / 2, y: height / 2 - side / 2, width: side, height: side }; };
