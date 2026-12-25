import { blur, clamp, distance, smooth } from './cover-pixels';

/** The hero (or an enemy) cut out of a picture: a soft mask, 0..255, stretched over a box of the picture given in its pixels. */
export type Cut = { box: { x: number; y: number; width: number; height: number }; mask: Uint8Array | Uint8ClampedArray; /** The size of the mask. The size of the box when left out. */ width?: number; height?: number };
/** A cut-out that may be shown: alpha 0..1 over the same box, what of it is filled (pixels of the mask), and the head as a circle. */
export type Figure = { alpha: Float32Array; width: number; height: number; box: Cut['box']; left: number; top: number; right: number; bottom: number; head: { x: number; y: number; r: number; /** Nothing else, such as a backpack, is as high as the head: a crown finds its place. */ clear: boolean } };

/** The pieces of a plane of zeros and ones: a number for every pixel (0 outside), and the size of every piece. */
function pieces(on: Uint8Array, w: number, h: number): { at: Int32Array; sizes: number[] } {
  const at = new Int32Array(on.length), queue = new Int32Array(on.length), sizes = [0];
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || at[s]) continue;
    let head = 0, tail = 0; const id = sizes.length; queue[tail++] = s; at[s] = id;
    while (head < tail) {
      const i = queue[head++], x = i % w;
      if (x && on[i - 1] && !at[i - 1]) { at[i - 1] = id; queue[tail++] = i - 1; }
      if (x < w - 1 && on[i + 1] && !at[i + 1]) { at[i + 1] = id; queue[tail++] = i + 1; }
      if (i >= w && on[i - w] && !at[i - w]) { at[i - w] = id; queue[tail++] = i - w; }
      if (i + w < on.length && on[i + w] && !at[i + w]) { at[i + w] = id; queue[tail++] = i + w; }
    }
    sizes.push(tail);
  }
  return { at, sizes };
}

/** Why a cut-out cannot be shown. For the log and for tests, the person never sees it. */
export type Mess = 'empty' | 'small' | 'whole' | 'unsure' | 'pieces' | 'ragged' | 'circle' | 'flat' | 'two';
/**
 * Makes a mask fit to be shown large: what lies below `floor` (the weapons and the health of the game, in mask rows) goes, then thin
 * bars (names, notices and weapons that the mask took along), then everything but the largest piece; holes are closed and the edge is made
 * smooth. A mask that is still no figure is refused: a cover without a hero is better than one with a torn one.
 */
export function cleanCut({ box, mask, width: w = box.width, height: h = box.height }: Cut, floor = h): Figure | Mess {
  const n = w * h, soft = new Float32Array(n), last = Math.min(h, Math.round(floor));
  if (mask.length < n || w < 24 || h < 24) return 'empty';
  for (let i = 0; i < last * w; i++) soft[i] = mask[i] / 255;
  const even = blur(soft, w, h, Math.max(.6, w / 400)), on = new Uint8Array(n);
  let sure = 0;
  for (let i = 0; i < n; i++) if (even[i] > .5) { on[i] = 1; sure++; }
  if (sure < n * .004) return 'empty';
  // The lower edge is a cut, not an outline: it does not count as thin.
  const inside = distance(i => !on[i] && i < last * w, w, h), thin = Math.max(2, Math.sqrt(sure) * .045);
  const thick = distance(i => inside[i] > thin, w, h), body = new Uint8Array(n);
  for (let i = 0; i < n; i++) body[i] = on[i] && thick[i] <= thin * 1.5 ? 1 : 0;
  const { at, sizes } = pieces(body, w, h);
  let best = 0; for (let i = 1; i < sizes.length; i++) if (!best || sizes[i] > sizes[best]) best = i;
  if (!best) return 'ragged';
  const area = sizes[best];
  if (area < n * .018) return 'small';
  if (area > n * .62) return 'whole';
  if (area < sure * .55) return 'pieces';
  for (let i = 0; i < n; i++) body[i] = at[i] === best ? 1 : 0;
  dropBars(body, w, h);
  let { left, right, top, bottom } = frameOfBody(body, w);
  // Doubt around the figure: large grey areas are smoke, rocks and panels.
  let doubt = 0;
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) { const v = soft[y * w + x]; if (v > .15 && v < .75) doubt++; }
  if (doubt > area * .42) return 'unsure';
  const wide = right - left + 1, tall = bottom - top + 1;
  if (tall < wide * .34) return 'flat';
  if (valley(body, w, left, right, top, bottom)) return 'two';
  // How much of the figure's own rows and columns is filled: a person is one lump, a mess has arms everywhere.
  let rows = 0; for (let y = top; y <= bottom; y++) { let a = -1, b = -1; for (let x = left; x <= right; x++) if (body[y * w + x]) { if (a < 0) a = x; b = x; } if (a >= 0) rows += b - a + 1; }
  if (area < rows * .62) return 'ragged';
  // A perfect circle is the aim of the game or of the cheat.
  let deep = 0, centre = 0; const depth = distance(i => !body[i] && i < last * w, w, h);
  for (let i = 0; i < n; i++) if (depth[i] > deep) { deep = depth[i]; centre = i; }
  for (const near of [centre, topLobe(body, w, left, right, top, bottom, depth)]) {
    const r = depth[near], cx = near % w, cy = Math.floor(near / w); let round = 0;
    for (let k = 0; k < 72; k++) { const c = Math.cos(k * Math.PI / 36), s = Math.sin(k * Math.PI / 36); let d = r * .8; while (d < r * 1.6) { const x = Math.round(cx + c * d), y = Math.round(cy + s * d); if (x < 0 || y < 0 || x >= w || y >= last || !body[y * w + x]) break; d++; } if (Math.abs(d - r) < r * .14 + 1) round++; }
    if (round > 42 && r > Math.sqrt(area) * .25) return 'circle';
  }
  // Small holes are closed: between a strap and a shoulder nobody needs to look through.
  const holes = new Uint8Array(n); for (let i = 0; i < n; i++) holes[i] = body[i] ? 0 : 1;
  const gaps = pieces(holes, w, h), edge = new Set<number>();
  for (let x = 0; x < w; x++) { edge.add(gaps.at[x]); edge.add(gaps.at[(h - 1) * w + x]); }
  for (let y = 0; y < h; y++) { edge.add(gaps.at[y * w]); edge.add(gaps.at[y * w + w - 1]); }
  const flat = new Float32Array(n);
  for (let i = 0; i < n; i++) flat[i] = body[i] || (!edge.has(gaps.at[i]) && gaps.sizes[gaps.at[i]] < area * .03) ? 1 : 0;
  // Below the last row the figure goes on, so that the smoothing does not round off the cut.
  for (let y = last; y < h; y++) for (let x = 0; x < w; x++) flat[y * w + x] = flat[(last - 1) * w + x];
  const alpha = blur(flat, w, h, Math.max(1, Math.sqrt(area) / 90));
  for (let i = 0; i < n; i++) alpha[i] = i < last * w ? smooth(.4, .72, alpha[i]) : 0;
  return { alpha, width: w, height: h, box, left, top, right: right + 1, bottom: bottom + 1, head: headOf(body, w, left, right, top, bottom) };
}
function frameOfBody(body: Uint8Array, w: number): { left: number; right: number; top: number; bottom: number } {
  let left = w, right = 0, top = body.length / w, bottom = 0;
  for (let i = 0; i < body.length; i++) if (body[i]) { const x = i % w, y = (i - x) / w; if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y; }
  return { left, right, top, bottom };
}
/** The first and the last filled row of every column, -1 where there is none. */
function columns(body: Uint8Array, w: number, h: number): { from: Int32Array; to: Int32Array; fill: Int32Array } {
  const from = new Int32Array(w).fill(-1), to = new Int32Array(w).fill(-1), fill = new Int32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (body[y * w + x]) { if (from[x] < 0) from[x] = y; to[x] = y; fill[x]++; }
  return { from, to, fill };
}
/** A notice that sticks out at a side is a bar with level edges. A weapon and an arm are never quite level. */
function dropBars(body: Uint8Array, w: number, h: number): void {
  const { left, right, top, bottom } = frameOfBody(body, w), { from, to } = columns(body, w, h), tall = bottom - top + 1, wide = right - left + 1;
  for (const [end, step] of [[right, -1], [left, 1]] as const) {
    let level = 0, cut = 0;
    for (let k = 0; k < wide * .6; k++) {
      const x = end + step * k, y = x + step * 4;
      if (from[x] < 0 || to[x] - from[x] > tall * .34) break;
      if (from[y] >= 0 && Math.abs(from[x] - from[y]) <= 1 && Math.abs(to[x] - to[y]) <= 1) level++;
      if (k > wide * .05 && level > k * .62) cut = k;
    }
    for (let k = 0; k <= cut && cut; k++) { const x = end + step * k; for (let y = 0; y < h; y++) body[y * w + x] = 0; }
  }
}
/** Two people beside each other: a deep gap between two lumps. */
function valley(body: Uint8Array, w: number, left: number, right: number, top: number, bottom: number): boolean {
  const { fill } = columns(body, w, bottom + 1), wide = right - left + 1; let sum = 0; for (let x = left; x <= right; x++) sum += fill[x];
  let before = 0, most = 0; const after = new Int32Array(w + 1); for (let x = right; x >= left; x--) after[x] = Math.max(after[x + 1], fill[x]);
  for (let x = left; x <= right; x++) { if (before > sum * .25 && before < sum * .75 && fill[x] < .42 * Math.min(most, after[x]) && wide > (bottom - top) * 1.2) return true; before += fill[x]; most = Math.max(most, fill[x]); }
  return false;
}
const topLobe = (body: Uint8Array, w: number, left: number, right: number, top: number, bottom: number, depth: Float32Array): number => {
  let at = top * w + left, best = 0;
  for (let y = top; y < top + (bottom - top) * .45; y++) for (let x = left; x <= right; x++) if (body[y * w + x] && depth[y * w + x] > best) { best = depth[y * w + x]; at = y * w + x; }
  return at;
};
/** The head is the highest lump: its middle and its size come from the rows below the highest point. */
function headOf(body: Uint8Array, w: number, left: number, right: number, top: number, bottom: number): Figure['head'] {
  const tall = bottom - top + 1, mean = (deep: number, a: number, b: number) => { let sum = 0, n = 0; for (let y = top; y < top + deep; y++) for (let x = Math.max(left, Math.round(a)); x <= Math.min(right, b); x++) if (body[y * w + x]) { sum += x; n++; } return { x: n ? sum / n : (left + right) / 2, wide: n / deep }; };
  const peak = mean(Math.max(2, Math.round(tall * .06)), left, right), deep = Math.max(3, Math.round(tall * .24)), lump = mean(deep, peak.x - tall * .2, peak.x + tall * .2), r = clamp(lump.wide * .62, tall * .1, tall * .19);
  let high = 0; const row = top + Math.round(tall * .13); for (let x = left; x <= right; x++) high += body[row * w + x];
  return { x: lump.x, y: top + r, r, clear: high < (right - left + 1) * .3 && high < tall * .4 };
}
