/** One light correction for a whole scene, so nothing flickers inside it. Shares of the full brightness. */
export type Grade = { /** What becomes black. */ black: number; /** What becomes white. */ white: number; /** Below 1 the middle gets brighter. */ gamma: number };
/** A picture that is already clear is hardly touched. */
export const DEEPEST = .055, DIMMEST = .8, LIFT = .62;
/** A white wall that fills much of the picture keeps this distance to white, or nothing would be left of its folds. */
const CALM_WHITE = .08;
/** Below this average a scene counts as dark. */
const DUSK = .36;
/** The best channels stand at 142 to 167 of 255, recordings of phones at 85 to 125. The average of a scene goes up to `mean`, but by no more than a third, or it looks washed out. */
const BRIGHT = { mean: .55, most: 1.35 } as const;
/** The mild curve, the colour that goes with it, and how much the picture stands out from its own surroundings. */
export const CURVE = .3, COLOUR = 1.08, LOCAL = { share: .35, most: .05 } as const;
/** Only on the graphics card. A place whose surroundings are darker than `below` is lifted, `most` being the strongest curve: whoever stands in a tunnel is seen. */
export const DARK = { below: .27, most: .72 } as const;
/** The pattern of grass, bark and cloth. */
export const FINE = { share: .45, most: .06 } as const;
/** Pale colours get a little more, plants and the sky more than the rest; what is already strong, like the marks of the game, stays. */
export const RICH = { all: .08, nature: .14 } as const;

export function parseGrade(value: unknown): Grade {
  const raw = value as Partial<Grade> | null, between = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
  if (!raw || typeof raw !== 'object' || !between(raw.black, 0, .2) || !between(raw.white, .5, 1) || !between(raw.gamma, .5, 1)) throw new Error('В проекте недопустимая коррекция света.');
  return { black: raw.black, white: raw.white, gamma: raw.gamma };
}

/** Where a share of the points is darker, 0..255. */
function level(counts: ArrayLike<number>, total: number, share: number): number {
  let sum = 0;
  for (let i = 0; i < counts.length; i++) if ((sum += counts[i]) >= total * share) return i;
  return counts.length - 1;
}
const short = (v: number) => Math.round(v * 1000) / 1000;
export const sameGrade = (a: Grade | undefined, b: Grade | undefined): boolean => a?.black === b?.black && a?.white === b?.white && a?.gamma === b?.gamma;
/** From 256 counts of brightness of several looks at the scene. Without anything to look at there is no correction. */
export function gradeOf(counts: ArrayLike<number>): Grade | undefined {
  let total = 0, sum = 0;
  for (let i = 0; i < 256; i++) { total += counts[i]; sum += counts[i] * i; }
  if (!total) return undefined;
  const black = Math.min(DEEPEST, Math.max(0, level(counts, total, .01) / 255 - .012)), white = Math.min(1, Math.max(DIMMEST, level(counts, total, .99) / 255 + .01, level(counts, total, .9) / 255 + CALM_WHITE));
  const middle = Math.max(.02, (sum / total / 255 - black) / (white - black));
  return { black: short(black), white: short(white), gamma: Math.min(brighter(counts, { black, white }), middle >= DUSK ? 1 : short(Math.max(LIFT, Math.log(DUSK) / Math.log(middle)))) };
}
/** Brightness by the weights of HD video, four bytes a point, added to 256 counts. */
export function countLight(data: Uint8ClampedArray, counts: Uint32Array): void {
  for (let i = 0; i < data.length; i += 4) counts[(data[i] * 54 + data[i + 1] * 183 + data[i + 2] * 19) >> 8]++;
}

/** The brightness that a point gets, without what depends on its surroundings. */
export function graded({ black, white, gamma }: Grade, v: number): number {
  const t = Math.min(1, Math.max(0, (v - black) / (white - black))) ** gamma;
  return t + CURVE * (t * t * (3 - 2 * t) - t);
}
/** The weakest curve that brings the average of these points where it should be. */
export function brighter(counts: ArrayLike<number>, { black, white }: Pick<Grade, 'black' | 'white'>): number {
  const mean = (of: (v: number) => number) => { let sum = 0, all = 0; for (let i = 0; i < 256; i++) { sum += counts[i] * of(i / 255); all += counts[i]; } return sum / all; }, goal = Math.min(BRIGHT.mean, mean(v => v) * BRIGHT.most);
  let gamma = 1;
  while (gamma > LIFT + .001 && mean(v => graded({ black, white, gamma }, v)) < goal) gamma -= .01;
  return short(gamma);
}
/** The same in the words of CSS for a preview, the blurred fill and a browser without the graphics card: the straight line that lies closest to the curve. Black stays black. */
export function gradeFilter(grade: Grade | undefined): string {
  if (!grade) return '';
  const points = Array.from({ length: 17 }, (_, i) => .05 + i * .05).map(v => [v, graded(grade, v)] as const), mean = (of: (p: readonly [number, number]) => number) => points.reduce((sum, p) => sum + of(p), 0) / points.length;
  const v = mean(p => p[0]), t = mean(p => p[1]), slope = mean(p => (p[0] - v) * (p[1] - t)) / mean(p => (p[0] - v) ** 2), rise = Math.min(0, t - slope * v), steep = rise ? slope : mean(p => p[0] * p[1]) / mean(p => p[0] ** 2), contrast = 1 - 2 * rise;
  return `brightness(${short(steep / contrast)}) contrast(${short(contrast)}) saturate(${COLOUR})`;
}
/** The same for FFmpeg: a table for the brightness of ordinary video, 16..235, and a little more colour. */
export function gradeLut({ black, white, gamma }: Grade): string {
  const t = `st(0\\,pow(clip(((val-16)/219-${black})/${short(white - black)}\\,0\\,1)\\,${gamma}))`, colour = `128+(val-128)*${COLOUR}`;
  return `lutyuv=y='${t}*0+16+219*(ld(0)+${CURVE}*(ld(0)*ld(0)*(3-2*ld(0))-ld(0)))':u='${colour}':v='${colour}'`;
}
