/**
 * When exactly the player shoots: the number of rounds next to the weapon in hand ("25/264") falls by one with every shot.
 * Pure functions over small pictures, like the other files here; the page feeds them from the browser's decoder, the tests from FFmpeg.
 *
 * 1. createPanelFinder: a dozen looks at every piece give the place of the yellow frame around the weapon in hand.
 * 2. createReader: a small crop of every single frame is compared with the numbers 0..100 in the game's own type.
 * 3. followCounter: the most likely course of the numbers over the whole piece. Single frames may be unreadable.
 * 4. burstsOf: shots in a row, with the steady rate of the weapon.
 *
 * Everything works on pictures scaled so that the frame is 720 lines high.
 */
export const LINES = 720;
export type Panel = { x: number; y: number; width: number; height: number; score: number };
export type Box = { x: number; y: number; width: number; height: number };

/** Where players keep the weapons: the lower middle of the picture. A few have them elsewhere; for them there is `whole`. */
export function region(width: number, height: number, whole = false): Box {
  const w = Math.round(width * LINES / height);
  if (whole) return { x: 0, y: 0, width: w, height: LINES };
  return { x: Math.round(w * .26), y: Math.round(LINES * .4), width: Math.round(w * .5), height: Math.round(LINES * .6) };
}

/** The frame of the weapon in hand is a thin yellow line, about 3.2 times as wide as it is high. */
const THIN = 3, NARROW = 96, BROAD = 290;
/** A line is accepted when it is at least so much more yellow than its surroundings, on the average of all looks. Even a panel that is three quarters transparent has 3. */
const LEAST = 1;
export function createPanelFinder({ width, height }: Pick<Box, 'width' | 'height'>) {
  const flat = new Float32Array(width * height), upright = new Float32Array(width * height), yellow = new Int16Array(width * height), w1 = width + 1;
  let looks = 0, across: Float32Array | undefined, down: Float32Array | undefined;
  return {
    /** Forgets everything it has seen. */
    clear(): void { flat.fill(0); upright.fill(0); looks = 0; },
    add(data: Uint8ClampedArray | Uint8Array): void {
      looks++;
      for (let i = 0, p = 0; i < yellow.length; i++, p += 4) yellow[i] = Math.min(data[p], data[p + 1]) - data[p + 2];
      for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
        const v = yellow[i];
        const h = v - Math.max(y >= THIN ? yellow[i - THIN * width] : v, y < height - THIN ? yellow[i + THIN * width] : v);
        const u = v - Math.max(x >= THIN ? yellow[i - THIN] : v, x < width - THIN ? yellow[i + THIN] : v);
        flat[i] += h < -15 ? -15 : h > 45 ? 45 : h; upright[i] += u < -15 ? -15 : u > 45 ? 45 : u;
      }
    },
    /** Everything that another one of the same size has seen. */
    merge(other: { flat: Float32Array; upright: Float32Array; looks: number }): void { looks += other.looks; for (let i = 0; i < flat.length; i++) { flat[i] += other.flat[i]; upright[i] += other.upright[i]; } },
    seen: () => ({ flat, upright, looks }),
    finish(limit = 2): Panel[] {
      if (!looks) return [];
      // Sums from the left and from the top make the mean of any line one subtraction.
      const left = across ??= new Float32Array(w1 * height), above = down ??= new Float32Array(width * (height + 1));
      for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) { left[y * w1 + x + 1] = left[y * w1 + x] + flat[i] / looks; above[i + width] = above[i] + upright[i] / looks; }
      const row = (y: number, x0: number, x1: number) => (left[y * w1 + x1] - left[y * w1 + x0]) / (x1 - x0), column = (x: number, y0: number, y1: number) => (above[y1 * width + x] - above[y0 * width + x]) / (y1 - y0);
      const found: Panel[] = [];
      for (let y = 1; y < height - 30; y++) for (let x = 1; x < width - NARROW; x++) {
        if (row(y, x, x + NARROW) < LEAST) continue;
        let best: Panel | undefined;
        for (let w = NARROW; w <= BROAD && x + w < width; w++) {
          const right = x + w;
          for (let h = Math.round(w * .3); h <= Math.round(w * .322) && y + h < height; h++) {
            const a = row(y, x + 2, right - 2), b = row(y + h, x + 2, right - 2);
            if (a < LEAST || b < LEAST) continue;
            const c = column(x, y + 2, y + h - 2), d = column(right, y + 2, y + h - 2);
            if (c < LEAST || d < LEAST) continue;
            const score = (a + b + c + d) / 8 + Math.min(a, b, c, d) / 2;
            if (!best || score > best.score) best = { x, y, width: w, height: h, score };
          }
        }
        if (best) found.push(best);
      }
      found.sort((a, b) => b.score - a.score);
      const kept: Panel[] = [];
      for (const f of found) if (kept.length < limit && !kept.some(k => f.x < k.x + k.width && k.x < f.x + f.width && f.y < k.y + k.height && k.y < f.y + f.height)) kept.push(f);
      return kept;
    },
  };
}

/** The lower left corner of the panel, brought to one size: there the game writes "25/264". */
export const DIGITS = { width: 80, height: 32 } as const;
export const digitsOf = (p: Box): Box => ({ x: p.x, y: p.y + p.height - .16 * p.width, width: .4 * p.width, height: .16 * p.width });

/** The ten digits and the slash as the game draws them, 12 by 24 points of four bits. */
const GLYPHS = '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';
const GLYPH = { width: 12, height: 24, slash: 1.6 } as const;
/** How far the next sign stands after every digit; measured on 700 numbers of 20 clips. */
const STEP = [11.7, 5.6, 10.7, 10.7, 11.9, 10.7, 10.7, 10.7, 11.7, 10.7] as const;
type Picture = Uint8ClampedArray | Uint8Array;
/** The part of the crop that is compared: the number, the slash and the empty place between them. */
const VIEW = { x: 4, y: 3, width: 36, height: 27 } as const, SIZE = VIEW.width * VIEW.height;
/** Where the number starts in the crop, and the point around which it shrinks for a moment after a shot. */
const ORIGIN = { x: 7, y: 5 } as const;
/** A new number appears small and grows to its size within a tenth of a second. */
export const SCALES = [.72, .84, 1] as const;
export const MOST = 100, FULL = SCALES.length - 1, STATES = (MOST + 1) * SCALES.length;
/** White; yellow when a quarter is left; red for the last ones. Every ink has its own mix of channels. */
const INKS = [[1 / 3, 1 / 3, 1 / 3], [0, 0, 1], [.5, .5, -1], [1, -.5, -.5]] as const;
/** The red ones swell for a moment instead. */
const SWOLLEN = [1.2, 1.4] as const;
/** Yellow numbers are always small, red ones have a single digit. */
const COLOURED = [MOST, MOST, 30, 9] as const, FAINT = 250;

function glyphs(): Float32Array[] {
  const bytes = atob(GLYPHS), size = GLYPH.width * GLYPH.height;
  return Array.from({ length: 11 }, (_, g) => Float32Array.from({ length: size }, (_, i) => { const at = g * size + i, byte = bytes.charCodeAt(at >> 1); return (at & 1 ? byte & 15 : byte >> 4) / 15; }));
}
const sample = (a: Float32Array, width: number, height: number, x: number, y: number): number => {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, at = (u: number, v: number) => u < 0 || v < 0 || u >= width || v >= height ? 0 : a[v * width + u];
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
};
/** Without the slow changes of the background, with length one, so that a product of two pictures is their likeness. */
function polish(a: Float32Array, out: Float32Array): number {
  const { width, height } = VIEW, reach = 5;
  // A mean over a square of eleven points, by sums over rows and columns.
  for (let y = 0; y < height; y++) { let sum = 0, n = 0; for (let x = -reach; x < width; x++) { if (x + reach < width) { sum += a[y * width + x + reach]; n++; } if (x - reach - 1 >= 0) { sum -= a[y * width + x - reach - 1]; n--; } if (x >= 0) scratch[y * width + x] = sum / n; } }
  let energy = 0;
  for (let x = 0; x < width; x++) { let sum = 0, n = 0; for (let y = -reach; y < height; y++) { if (y + reach < height) { sum += scratch[(y + reach) * width + x]; n++; } if (y - reach - 1 >= 0) { sum -= scratch[(y - reach - 1) * width + x]; n--; } if (y >= 0) { const v = a[y * width + x] - sum / n; out[y * width + x] = v; energy += v * v; } } }
  const length = Math.sqrt(energy);
  if (length > 1e-6) for (let i = 0; i < SIZE; i++) out[i] /= length;
  return length;
}
const scratch = new Float32Array(SIZE);

/** What every number would look like: [number * scales.length + scale]. */
export function templates(scales: readonly number[] = SCALES, most = MOST): Float32Array[] {
  const glyph = glyphs(), { width: gw, height: gh } = GLYPH, all: Float32Array[] = [];
  for (let n = 0; n <= most; n++) {
    const digits = [...String(n)].map(Number), starts: number[] = [];
    let end = 0;
    for (const d of digits) { starts.push(end); end += STEP[d]; }
    const cx = end / 2, cy = 12;
    for (const scale of scales) {
      const flat = new Float32Array(SIZE), out = new Float32Array(SIZE);
      for (let y = 0, i = 0; y < VIEW.height; y++) for (let x = 0; x < VIEW.width; x++, i++) {
        const u = x + VIEW.x - ORIGIN.x, v = y + VIEW.y - ORIGIN.y;
        let ink = .7 * sample(glyph[10], gw, gh, u - end - GLYPH.slash, v);
        const su = cx + (u - cx) / scale, sv = cy + (v - cy) / scale;
        digits.forEach((d, k) => { ink = Math.max(ink, sample(glyph[d], gw, gh, su - starts[k], sv)); });
        flat[i] = ink;
      }
      polish(flat, out); all.push(out);
    }
  }
  return all;
}

export type Fit = { dx: number; dy: number; size: number };
export const PLAIN: Fit = { dx: 0, dy: 0, size: 1 };
/** Likeness of one crop to every number at every size, -1..1. Numbers above `most` are not tried, `first` = FULL tries only the full size. */
export function createReader() {
  const flat = (list: Float32Array[]) => { const all = new Float32Array(list.length * SIZE); list.forEach((t, i) => all.set(t, i * SIZE)); return all; };
  const shapes = flat(templates()), swollen = flat(templates(SWOLLEN, 9)), view = new Float32Array(SIZE), clean = new Float32Array(SIZE), red = new Float32Array(SIZE), green = new Float32Array(SIZE), blue = new Float32Array(SIZE);
  const { width, height } = DIGITS;
  const product = (table: Float32Array, at: number): number => {
    let a = 0, b = 0, c = 0, d = 0;
    for (let i = 0; i < SIZE; i += 4, at += 4) { a += table[at] * clean[i]; b += table[at + 1] * clean[i + 1]; c += table[at + 2] * clean[i + 2]; d += table[at + 3] * clean[i + 3]; }
    return a + b + c + d;
  };
  return function likeness(data: Picture, fit: Fit, out: Float32Array, most = MOST, first = 0): void {
    out.fill(-1);
    for (let y = 0, i = 0; y < VIEW.height; y++) {
      // The crop is never quite where it should be.
      const v = Math.min(height - 1.001, Math.max(0, (y + VIEW.y) * fit.size + fit.dy)), y0 = v | 0, fy = v - y0;
      for (let x = 0; x < VIEW.width; x++, i++) {
        const u = Math.min(width - 1.001, Math.max(0, (x + VIEW.x) * fit.size + fit.dx)), x0 = u | 0, fx = u - x0, p = (y0 * width + x0) * 4, q = p + width * 4, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
        red[i] = data[p] * a + data[p + 4] * b + data[q] * c + data[q + 4] * d;
        green[i] = data[p + 1] * a + data[p + 5] * b + data[q + 1] * c + data[q + 5] * d;
        blue[i] = data[p + 2] * a + data[p + 6] * b + data[q + 2] * c + data[q + 6] * d;
      }
    }
    for (let ink = 0; ink < INKS.length; ink++) {
      const [r, g, b] = INKS[ink];
      for (let i = 0; i < SIZE; i++) view[i] = r * red[i] + g * green[i] + b * blue[i];
      // Without yellow or red in the picture the coloured inks have nothing to say.
      if (polish(view, clean) < (ink > 1 ? FAINT : 25)) continue;
      const end = (Math.min(most, COLOURED[ink]) + 1) * SCALES.length, step = first ? SCALES.length : 1;
      for (let k = first; k < end; k += step) { const r = product(shapes, k * SIZE); if (r > out[k]) out[k] = r; }
      if (ink === 3) for (let j = 0; j < 10 * SWOLLEN.length; j++) { const r = product(swollen, j * SIZE), k = (j / SWOLLEN.length | 0) * SCALES.length + FULL; if (r > out[k]) out[k] = r; }
    }
  };
}

/** How well the numbers can be read with this shift, 0..1. */
function judge(reader: ReturnType<typeof createReader>, fit: Fit, crops: readonly Picture[]): number {
  const out = new Float32Array(STATES);
  let sum = 0;
  for (const crop of crops) { reader(crop, fit, out, MOST, FULL); let best = 0; for (let k = FULL; k < STATES; k += SCALES.length) if (out[k] > best) best = out[k]; sum += best ** 2; }
  return crops.length ? Math.sqrt(sum / crops.length) : 0;
}
/** Where exactly the number is, from a few crops of the same panel: how well it can be read, and with which shift. */
export function fitDigits(reader: ReturnType<typeof createReader>, crops: readonly (Uint8ClampedArray | Uint8Array)[]): { fit: Fit; likeness: number } {
  let best = PLAIN, top = -1;
  // Phones keep the number a little further to the right than computers; much further it would be another digit.
  const attempt = (fit: Fit) => { const v = judge(reader, fit, crops) ** 2 - .002 * Math.max(0, Math.abs(fit.dx + 2) - 2) ** 2; if (v > top) { top = v; best = fit; } };
  // Few pictures for the rough search, all of them for the fine one.
  const every = crops, few = crops.filter((_, i) => i % 2 === 0); crops = few;
  for (let dy = -3; dy <= 3; dy += 1.5) for (let dx = -6; dx <= 4; dx += 1.5) attempt({ dx, dy, size: 1 });
  crops = every; top = -1; attempt(best);
  for (const step of [.7, .35]) { const { dx, dy, size } = best; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [1, -1], [-1, 1]]) attempt({ dx: dx + a * step, dy: dy + b * step, size }); const now = best; for (const z of [-.06, -.03, .03, .06]) attempt({ ...now, size: size + z }); }
  return { fit: best, likeness: Math.sqrt(Math.max(0, top)) };
}

/** One step of the counter: the first picture with the new number. */
export type Step = { index: number; time: number; from: number; to: number; /** 0..1 */ confidence: number; popped: boolean };
/** The last picture with a number before something hid it and the first one behind, and how many rounds were gone by then. */
type Gap = { from: number; to: number; rounds: number };
export type Track = { /** -1 where there is none. */ numbers: Int16Array; steps: Step[]; gaps?: Gap[]; /** How well the number could be read on the whole. */ likeness: number };

const GAIN = 6;
/** How strongly a likeness speaks for a number. */
const weight = (r: number) => r > 0 ? -GAIN * Math.log(1 - Math.min(.97, r) ** 2) : 0;
/** One shot, two and three between two pictures; any other number is a new magazine. */
const DROP = [0, 1.5, 4, 7], RELOAD = 14, IMPOSSIBLE = 26;
/** The same at sixty pictures a second, where several rounds need a picture that was lost. */
const DROP_FAST = [0, 1.5, 9, 14] as const;
/** The tenth picture of the same number says less than the first one: what misleads the eye once misleads it again. */
const TIRED = 5;
/** No number at all: the weapon was put away, a title lies on it. Then every number is that likely, and the way there and back has its price. */
const UNSEEN = .3, HIDE = 16, SHOW = 20, NONE = STATES;
/** A number that has just changed is small. */
const SMALL = [0, 1, 4];
/** Two changes within a sixtieth of a second: no weapon is that fast. */
const HASTE = 12;
/** A change between two beats of a weapon whose rhythm is known. */
const OFFBEAT = 5;

/**
 * The most likely course of the numbers. It can only go down by single shots or jump to a full magazine,
 * so a picture that cannot be read (a flash, somebody's sign over the number) is bridged by its neighbours.
 */
export function followCounter(likeness: readonly Float32Array[], times: readonly number[], cuts: readonly number[] = [], beats?: Float32Array): Track {
  const count = likeness.length, S = SCALES.length, numbers = new Int16Array(count);
  if (!count) return { numbers, steps: [], likeness: 0 };
  let now = new Float32Array(STATES), next = new Float32Array(STATES), entered = new Uint8Array(STATES), young = new Uint8Array(STATES);
  const back = Array.from({ length: count }, () => new Int16Array(STATES));
  for (let k = 0; k < STATES; k++) now[k] = weight(likeness[0][k]);
  const unseen = weight(UNSEEN), hid = new Int16Array(count).fill(NONE);
  let dark = unseen;
  // For how many pictures the same number has been the best one.
  const fresh = new Float32Array(count);
  let last = -1, run = 0;
  for (let i = 0; i < count; i++) { let k = FULL; for (let j = FULL; j < STATES; j += S) if (likeness[i][j] > likeness[i][k]) k = j; run = k === last ? run + 1 : 0; last = k; fresh[i] = 1 / (1 + run / TIRED); }
  const broken = times.map((t, i) => i > 0 && cuts.some(c => c > times[i - 1] - .001 && c <= t + .001));
  for (let i = 1; i < count; i++) {
    // The best of all numbers, and the best below every number: a magazine is filled, it does not lose rounds by itself.
    let top = 0;
    for (let k = 1; k < STATES; k++) if (now[k] > now[top]) top = k;
    const from = back[i], seen = likeness[i];
    const fast = times[i] - times[i - 1] < .025, late = beats?.[i] ?? 0, drop = fast ? DROP_FAST : DROP, say = fresh[i];
    // A number that is one picture old cannot fall again. `entered` marks it, whatever its size.
    let low = 0;
    for (let n = 0; n <= MOST; n++) for (let s = 0; s < S; s++) {
      const k = n * S + s;
      if (!s) for (let p = Math.max(0, n - 1) * S; p < n * S; p++) if (now[p] > now[low]) low = p;
      const up = n && !broken[i] && now[low] - RELOAD > now[top] - IMPOSSIBLE;
      let best = up ? now[low] - RELOAD : now[top] - (broken[i] ? 0 : IMPOSSIBLE), at = up ? low : top;
      const back = dark - (broken[i] ? 0 : SHOW);
      if (back > best) { best = back; at = NONE; }
      if (!broken[i]) {
        for (let p = 0; p < S; p++) { const v = now[n * S + p] - (p === s ? s === FULL ? 0 : .3 : p < s ? p + 1 === s ? 0 : .8 : 10); if (v > best) { best = v; at = n * S + p; } }
        for (let d = 1; d < DROP.length && n + d <= MOST; d++) for (let p = 0; p < S; p++) { const v = now[(n + d) * S + p] - drop[d] - SMALL[s] - late - (fast && entered[(n + d) * S + p] ? HASTE : 0); if (v > best) { best = v; at = (n + d) * S + p; } }
      }
      next[k] = best + say * weight(seen[k]); from[k] = at; young[k] = at / S >> 0 === n ? 0 : 1;
    }
    const gone = now[top] - (broken[i] ? 0 : HIDE);
    if (gone > dark) hid[i] = top;
    dark = Math.max(dark, gone) + say * unseen;
    [now, next] = [next, now]; [entered, young] = [young, entered];
  }
  let k = 0;
  for (let j = 1; j < STATES; j++) if (now[j] > now[k]) k = j;
  if (dark > now[k]) k = NONE;
  const path = new Int16Array(count);
  let sum = 0, visible = 0;
  for (let i = count - 1; i >= 0; i--) { path[i] = k; if (k === NONE) { numbers[i] = -1; k = hid[i]; } else { numbers[i] = k / S | 0; sum += Math.max(0, likeness[i][k]); visible++; k = back[i][k]; } }
  const best = (i: number, n: number) => { let r = 0; for (let s = 0; s < S; s++) r = Math.max(r, likeness[i][n * S + s]); return weight(r); };
  const steps: Step[] = [], gaps: Gap[] = [], changes = [...numbers.keys()].filter(i => i > 0 && numbers[i] !== numbers[i - 1] && !broken[i]);
  changes.forEach((index, c) => {
    const from = numbers[index - 1], to = numbers[index], hidden = changes[c - 1] ?? 0;
    if (from < 0 && hidden && numbers[hidden] < 0 && numbers[hidden - 1] > to && !broken.slice(hidden, index).includes(true)) gaps.push({ from: times[hidden - 1], to: times[index], rounds: numbers[hidden - 1] - to });
    if (from < 0 || to < 0) return;
    const before = changes[c - 1] ?? 0, after = changes[c + 1] ?? count;
    let a = 0, b = 0;
    for (let i = Math.max(before, index - 6); i < index; i++) a += best(i, from) - best(i, to);
    for (let i = index; i < Math.min(after, index + 6); i++) b += best(i, to) - best(i, from);
    steps.push({ index, time: times[index], from, to, confidence: Math.max(0, 1 - Math.exp(-Math.max(0, Math.min(a, b)) / 3)), popped: path[index] % S < FULL });
  });
  // A few lucky pictures are no counter.
  return { numbers, steps, gaps, likeness: visible >= Math.min(12, count) ? sum / visible : 0 };
}

/** One own shot. `time` is the first picture with the new number, `even` the same shot in the steady rhythm of the weapon: a recording drops and repeats pictures, a gun does not. */
export type Shot = { time: number; even: number; /** Rounds that are left. */ left: number; confidence: number };
export type Burst = { shots: Shot[]; /** Seconds from shot to shot, 0 for single shots. */ period: number };

/** Two shots further apart than this do not belong together. */
const PAUSE = .3;
const middle = (values: readonly number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
/** The rhythm of a row of shots, and how many of them keep to it. Medians, so that a picture that came late does not bend the line. */
function rhythm(times: readonly number[], frame: number): { start: number; period: number; share: number; worst: number } {
  const slopes: number[] = [];
  for (let i = 0; i < times.length; i++) for (let j = i + 1; j < times.length; j++) slopes.push((times[j] - times[i]) / (j - i));
  let period = middle(slopes), start = middle(times.map((t, k) => t - k * period));
  // Then the exact line through those that keep to it.
  const near = times.map((t, k) => ({ t, k })).filter(({ t, k }) => Math.abs(t - start - k * period) <= frame * 1.3 + .004);
  if (near.length >= 4) {
    const k0 = near.reduce((n, v) => n + v.k, 0) / near.length, t0 = near.reduce((n, v) => n + v.t, 0) / near.length;
    period = near.reduce((n, v) => n + (v.k - k0) * (v.t - t0), 0) / near.reduce((n, v) => n + (v.k - k0) ** 2, 0); start = t0 - period * k0;
  }
  const apart = times.map((t, k) => Math.abs(t - start - k * period));
  return { start, period, share: apart.filter(v => v <= frame * 1.3 + .004).length / times.length, worst: Math.max(...apart) };
}
/** Shots in a row. `frame` is the length of one picture in seconds. */
export function burstsOf(track: Track, frame: number): Burst[] {
  const shots: Shot[] = [];
  for (const s of track.steps) {
    const rounds = s.from - s.to;
    if (rounds < 1 || rounds >= DROP.length) continue;
    // Several rounds between two pictures were fired one after another.
    for (let i = rounds - 1; i >= 0; i--) { const time = s.time - i * frame / rounds; shots.push({ time, even: time, left: s.to + i, confidence: s.confidence }); }
  }
  const rows: Shot[][] = [];
  for (const shot of shots) { const row = rows[rows.length - 1]; if (row && shot.time - row[row.length - 1].time < PAUSE) row.push(shot); else rows.push([shot]); }
  // A weapon on automatic fire keeps its rhythm even when the recording loses pictures. Single shots by hand have none and stay where they were seen.
  const steady = (row: Shot[]): Burst | null => {
    if (row.length < 4) return null;
    const { start, period, share, worst } = rhythm(row.map(s => s.time), frame);
    if (period < .04 || period > .16 || share < .7 || worst > .1) return null;
    // The first shot often comes a little apart from the others, in the sound as well.
    // A steady row that counts down is a proof in itself, whatever a single picture says.
    const sure = Math.min(.99, Math.max(0, (track.likeness - .3) / .25)) * share;
    return { period, shots: row.map((s, k) => ({ ...s, confidence: Math.max(s.confidence, sure), even: k ? start + k * period : Math.min(s.time, start + period * .5) })) };
  };
  // No weapon is that fast: another weapon was taken, or another recording begins.
  const slow = (row: Shot[]) => row.length < 2 || row[row.length - 1].time - row[0].time > (row.length - 1) * .036;
  const bursts = rows.filter(slow).flatMap(row => {
    const whole = steady(row);
    if (whole) return [whole];
    // A finger that was lifted for a moment starts a new row.
    const usual = middle(row.slice(1).map((s, i) => s.time - row[i].time)), parts: Burst[] = [];
    for (let i = 1, from = 0; i <= row.length; i++) if (i === row.length || row[i].time - row[i - 1].time > usual * 1.5 + frame * 1.5) { const part = row.slice(from, i); if (slow(part)) parts.push(steady(part) ?? { shots: part, period: 0 }); from = i; }
    return parts;
  });
  // A title over the number hides when the rounds went, not how many. Where he shot when it came and when it was gone, and just so many beats lie in between, he never stopped.
  for (const { from, to, rounds } of track.gaps ?? []) {
    const i = bursts.findIndex(b => b.shots[0].time > to), a = bursts[i - 1], b = bursts[i], last = a?.shots[a.shots.length - 1], next = b?.shots[0], period = a?.period || b?.period;
    if (!last || !next || !period || b.period && Math.abs(b.period - period) > period * .12 || Math.max(from - last.time, next.time - to) > period + frame * 1.5) continue;
    const step = (next.even - last.even) / (rounds + 1); if (Math.abs(step - period) * (rounds + 1) > period * .35) continue;
    const under = Array.from({ length: rounds }, (_, k): Shot => { const time = last.even + (k + 1) * step; return { time, even: time, left: last.left - k - 1, confidence: Math.min(last.confidence, next.confidence) }; });
    // The part before the title may be four shots long. All of them together tell the rhythm far better.
    const all = [...a.shots, ...under, ...b.shots]; bursts.splice(i - 1, 2, steady(all) ?? { period, shots: all });
  }
  return bursts;
}

/** The rhythm that the first reading found, as a price for changes at other moments. With it the second reading gets over numbers that cannot be read well. */
function beatsOf(track: Track, times: readonly number[], frame: number, cuts: readonly number[]): Float32Array | undefined {
  const bursts = burstsOf(track, frame), price = new Float32Array(times.length);
  let any = false;
  bursts.forEach((b, i) => {
    // Pictures that are far apart cannot tell a beat from its neighbour.
    if (b.shots.length < 6 || b.period < frame * 3) return;
    const first = b.shots[0].time, last = b.shots[b.shots.length - 1].even, beat = b.shots[1].even;
    const end = Math.min(last + 2.5 * b.period, (bursts[i + 1]?.shots[0].time ?? Infinity) - b.period / 2, ...cuts.filter(c => c > first));
    times.forEach((t, k) => {
      if (t < first + b.period * .5 || t > end) return;
      const apart = Math.abs(t - beat - Math.round((t - beat) / b.period) * b.period);
      price[k] = OFFBEAT * Math.min(1, Math.max(0, apart - frame * 1.3) / (b.period * .2)) ** 2; any = true;
    });
  });
  return any ? price : undefined;
}

/** A piece of the recording with its own shots. Without a counter `bursts` is empty and `likeness` low. */
export type PieceShots = { start: number; end: number; bursts: Burst[]; likeness: number; panel: Panel | null; numbers: Int16Array; times: number[] };
/** Below this the numbers are guesses: no counter, or something lies on it. */
export const READABLE = .5;
/** Nothing but a counter falls by one in a steady rhythm, so with a long row of shots less is enough. */
const PROVEN = .42, ROW = 6;
/** Panels of different sizes at one place are one panel. */
const same = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The place of the weapon in all pieces of one recording. */
export function createPanelSearch(width: number, height: number, whole = false) {
  const box = region(width, height, whole), all = createPanelFinder(box), one = createPanelFinder(box), own: Panel[] = [];
  let begun = false;
  // A finder takes some megabytes, and a long recording has hundreds of pieces: only the places are kept of a piece that is over.
  const close = () => { own.push(...one.finish(2)); all.merge(one.seen()); one.clear(); };
  return {
    box,
    piece(): void { close(); begun = true; },
    /** The region `box`, four bytes a point. */
    add(data: Uint8ClampedArray | Uint8Array): void { if (begun) one.add(data); },
    /** At most five places, the clearest first. A match with other settings may have the weapons elsewhere. */
    finish(): Panel[] {
      close();
      const found = [...own, ...all.finish(3)].sort((a, b) => b.score - a.score), near = (a: Panel, b: Panel) => Math.abs(a.x - b.x) < 6 && Math.abs(a.y - b.y) < 6 && Math.abs(a.width - b.width) < 8;
      return found.filter((p, i) => found.findIndex(q => near(p, q)) === i).slice(0, 5).map(p => ({ ...p, x: p.x + box.x, y: p.y + box.y }));
    },
  };
}
/** Reads the counter in all frames of the pieces. Feed the crops `digitsOf(panel)` in the size DIGITS. */
export function createShotCounter(panels: readonly Panel[], frame: number) {
  const pieces: { start: number; end: number; times: number[]; crops: Picture[][] }[] = [];
  return {
    piece(start: number, end: number): void { pieces.push({ start, end, times: [], crops: panels.map(() => []) }); },
    /** One frame: a crop for every panel. */
    add(time: number, crops: readonly Picture[]): void { const piece = pieces[pieces.length - 1]; piece.times.push(time); crops.forEach((c, i) => piece.crops[i].push(c.slice())); },
    /** `cuts` are the places where somebody already joined two recordings. */
    finish(cuts: readonly number[] = []): PieceShots[] {
      const reader = createReader(), tracks = panels.map((_, p) => {
        const some = pieces.map(({ crops }) => { const list = crops[p], n = list.length; return Array.from({ length: Math.min(6, n) }, (_, j) => list[Math.floor((j + .5) * n / Math.min(6, n))]); });
        // The panel is at the same place in the whole match, so a piece that is clear helps the others.
        let clearest = { fit: PLAIN, likeness: 0 }, searched = 0;
        const fits = some.map(crops => {
          if (!crops.length) return { fit: PLAIN, likeness: 0 };
          // A shift that reads well is kept; a doubtful one is looked for again, but not in every piece of a long list.
          if (clearest.likeness > .7 || searched > 3) { const known = judge(reader, clearest.fit, crops); if (known > Math.max(.55, clearest.likeness - .12) || searched > 3) return { fit: clearest.fit, likeness: known }; }
          const found = fitDigits(reader, crops); searched++;
          if (found.likeness > clearest.likeness) clearest = found;
          return found;
        });
        return pieces.map(({ crops, times }, i) => {
          const list = crops[p];
          if (!list.length || clearest.likeness < READABLE) return null;
          const usual = judge(reader, clearest.fit, some[i]), fit = fits[i].likeness > usual + .04 ? fits[i].fit : clearest.fit;
          if (Math.max(usual, fits[i].likeness) < READABLE - .1) return null;
          const like: Float32Array[] = [], most = largest(reader, fit, list);
          list.forEach((crop, k) => {
            // A picture that did not change says the same as the one before.
            if (k && alike(crop, list[k - 1])) { like.push(like[k - 1]); return; }
            const out = new Float32Array(STATES); reader(crop, fit, out, most); like.push(out);
          });
          const once = followCounter(like, times, cuts), beats = beatsOf(once, times, frame, cuts);
          return beats ? followCounter(like, times, cuts, beats) : once;
        });
      });
      return pieces.map(({ start, end, times }, i) => {
        const readable = panels.flatMap((panel, p) => { const track = tracks[p][i], bursts = track && track.likeness >= PROVEN ? burstsOf(track, frame) : []; return track && (track.likeness >= READABLE || bursts.some(b => b.period && b.shots.length >= ROW)) ? [{ panel, track, bursts }] : []; }).sort((a, b) => b.track.likeness - a.track.likeness);
        // Two weapons have two counters; both are listened to. One place is read once.
        const kept = readable.filter((r, k) => !readable.slice(0, k).some(q => same(q.panel, r.panel)));
        const bursts = kept.flatMap(r => r.bursts.map(b => ({ ...b, r }))).sort((a, b) => a.shots[0].time - b.shots[0].time);
        const main = [...kept].sort((a, b) => bursts.filter(x => x.r === b).length - bursts.filter(x => x.r === a).length)[0] ?? readable[0];
        return { start, end, bursts: bursts.map(({ shots, period }) => ({ shots, period })), likeness: main?.track.likeness ?? 0, panel: main?.panel ?? null, numbers: main?.track.numbers ?? new Int16Array(), times };
      });
    },
  };
}
/** No number above the fullest magazine that was seen: that saves most of the comparisons. */
function largest(reader: ReturnType<typeof createReader>, fit: Fit, list: readonly Picture[]): number {
  const out = new Float32Array(STATES);
  let most = 0;
  for (let i = 0; i < list.length; i += 4) { reader(list[i], fit, out, MOST, FULL); let top = FULL; for (let k = FULL; k < STATES; k += SCALES.length) if (out[k] > out[top]) top = k; if (out[top] > .6) most = Math.max(most, top / SCALES.length | 0); }
  return most ? Math.min(MOST, most + 3) : MOST;
}
function alike(a: Picture, b: Picture): boolean {
  let sum = 0;
  // Only the number itself: the left half, every second row.
  for (let y = 4; y < DIGITS.height - 2; y += 2) for (let p = (y * DIGITS.width + 4) * 4, e = p + 32 * 4; p < e; p += 4) sum += Math.abs(a[p] - b[p]) + Math.abs(a[p + 2] - b[p + 2]);
  return sum < 13 * 32 * 2 * 1.2;
}

/**
 * How much later the sound of a recording is than its picture, in seconds: phones record their own sound late or early, from -0.1 to +0.4 in the clips that were measured.
 * `level` is the loudness of quick changes in decibels, `rate` readings a second. Shooting begins and ends with a step, and every shot is a small rise.
 */
export type SoundDelay = { delay: number; /** Above 1.3 it can be trusted. */ sure: number; bursts: number[] };
export function soundDelay(bursts: readonly Burst[], level: ArrayLike<number>, rate: number): SoundDelay | null {
  const rows = bursts.filter(b => b.shots.length >= 5).map(b => b.shots.map(s => s.even)), size = level.length;
  if (!rows.length || size < rate) return null;
  const sums = new Float64Array(size + 1), rise = new Float32Array(size);
  for (let i = 0; i < size; i++) { sums[i + 1] = sums[i] + Math.max(-90, level[i]); if (i) rise[i] = Math.min(15, Math.max(0, level[i] - level[i - 1])); }
  const mean = (a: number, b: number) => { const p = Math.min(size - 1, Math.max(0, Math.round(a * rate))), q = Math.min(size, Math.max(p + 1, Math.round(b * rate))); return (sums[q] - sums[p]) / (q - p); };
  const at = (t: number) => { const x = Math.min(size - 1.001, Math.max(0, t * rate)), i = x | 0; return rise[i] + (rise[i + 1] - rise[i]) * (x - i); };
  const lags = Array.from({ length: 161 }, (_, i) => -.3 + i * .005), even = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length, d = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1; return v.map(x => (x - m) / d); };
  const scores = rows.map(times => {
    const first = times[0], last = times[times.length - 1], half = (last - first) / (times.length - 1) / 2;
    const edge = even(lags.map(l => mean(first + l, first + l + .12) - mean(first + l - .12, first + l - .01) + .5 * (mean(last + l - .1, last + l + .05) - mean(last + l + .2, last + l + .4))));
    const comb = even(lags.map(l => times.reduce((n, t) => n + at(t + l) - .5 * at(t + l + half) - .5 * at(t + l - half), 0)));
    return edge.map((v, i) => v + .6 * comb[i]);
  });
  // Every burst votes for its best places; a wrong one does not outvote the others.
  const votes = lags.map((_, i) => scores.reduce((n, s) => n + Math.exp(s[i]), 0)), smooth = lags.map((_, i) => { let n = 0, w = 0; for (let k = -12; k <= 12; k++) { const g = Math.exp(-.5 * (k / 5) ** 2); if (i + k >= 0 && i + k < lags.length) n += g * votes[i + k]; w += g; } return n / w; });
  const top = smooth.indexOf(Math.max(...smooth)), rival = Math.max(...smooth.filter((_, i) => Math.abs(i - top) > 14));
  return { delay: lags[top], sure: smooth[top] / rival, bursts: scores.map(s => { let best = top; for (let i = Math.max(0, top - 16); i <= Math.min(lags.length - 1, top + 16); i++) if (s[i] > s[best]) best = i; return lags[best]; }) };
}
