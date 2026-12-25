/**
 * Arithmetic on pixels for the thumbnail (cover.ts): no canvas and no browser here. Planes are Float32Array, one number per pixel, 0..1.
 * Everything runs in a time that does not depend on the radius, so a picture of 1280 x 720 takes a fraction of a second on a phone.
 */
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

export const clamp = (v: number, min = 0, max = 1): number => Math.min(max, Math.max(min, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 below `a`, 1 above `b`, soft between them. */
export const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** The same numbers for the same seed, everywhere. */
export function dice(seed: number): () => number {
  let a = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- blurs ---------- */

/** The mean of a square of 2r+1 pixels. At the edges only what exists is counted, so nothing gets darker there. */
export function boxBlur(from: Float32Array, w: number, h: number, r: number): Float32Array {
  r = Math.max(0, Math.round(r));
  if (!r) return from.slice();
  const across = new Float32Array(from.length), out = new Float32Array(from.length), column = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    const row = y * w; let sum = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) sum += from[row + x];
    for (let x = 0; x < w; x++) {
      across[row + x] = sum / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
      if (x + r + 1 < w) sum += from[row + x + r + 1];
      if (x - r >= 0) sum -= from[row + x - r];
    }
  }
  for (let y = 0; y <= Math.min(r, h - 1); y++) for (let x = 0; x < w; x++) column[x] += across[y * w + x];
  for (let y = 0; y < h; y++) {
    const n = Math.min(h - 1, y + r) - Math.max(0, y - r) + 1, row = y * w, add = (y + r + 1) * w, take = (y - r) * w;
    for (let x = 0; x < w; x++) { out[row + x] = column[x] / n; if (y + r + 1 < h) column[x] += across[add + x]; if (y - r >= 0) column[x] -= across[take + x]; }
  }
  return out;
}
/** Close to a Gaussian of this sigma. */
export function blur(from: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  return boxBlur(boxBlur(boxBlur(from, w, h, r), w, h, r), w, h, r);
}
/** Smooth where `guide` is smooth and sharp where it has an edge (He, Sun, Tang, "Guided image filtering"). With itself as a guide it takes away texture but keeps edges, which is why clarity made from it has no halos. */
export function guided(plane: Float32Array, guide: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = plane.length, same = plane === guide, gp = new Float32Array(n), gg = same ? gp : new Float32Array(n);
  for (let i = 0; i < n; i++) { gp[i] = guide[i] * plane[i]; if (!same) gg[i] = guide[i] * guide[i]; }
  const mg = boxBlur(guide, w, h, r), mp = same ? mg : boxBlur(plane, w, h, r), a = boxBlur(gp, w, h, r), v = same ? a : boxBlur(gg, w, h, r), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = (a[i] - mg[i] * mp[i]) / (v[i] - mg[i] * mg[i] + eps); b[i] = mp[i] - k * mg[i]; gp[i] = k; }
  const ma = boxBlur(gp, w, h, r), mb = boxBlur(b, w, h, r);
  for (let i = 0; i < n; i++) mb[i] += ma[i] * guide[i];
  return mb;
}

/** Distance in pixels from every pixel to the nearest one with `inside` (Felzenszwalb and Huttenlocher), at most `limit`. */
export function distance(inside: (i: number) => boolean, w: number, h: number, limit = 1e4): Float32Array {
  const far = limit * limit, d = new Float32Array(w * h), size = Math.max(w, h), f = new Float64Array(size), at = new Int32Array(size), z = new Float64Array(size + 1);
  for (let i = 0; i < d.length; i++) d[i] = inside(i) ? 0 : far;
  const line = (start: number, step: number, n: number) => {
    let k = 0; at[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 0; q < n; q++) f[q] = d[start + q * step];
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - f[at[k]] - at[k] * at[k]) / (2 * (q - at[k]));
      while (s <= z[k]) { k--; s = (f[q] + q * q - f[at[k]] - at[k] * at[k]) / (2 * (q - at[k])); }
      at[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    for (let q = 0, j = 0; q < n; q++) { while (z[j + 1] < q) j++; const o = q - at[j]; d[start + q * step] = Math.min(far, o * o + f[at[j]]); }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]);
  return d;
}

/* ---------- colour ---------- */

export const lumaOf = ({ data, width, height }: Pixels): Float32Array => {
  const out = new Float32Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = (data[p] * .299 + data[p + 1] * .587 + data[p + 2] * .114) / 255;
  return out;
};
/** The value below which this share of the plane lies. Only pixels where `where` is over a half count. */
export function percentile(plane: Float32Array, share: number, where?: Float32Array): number {
  const bins = new Uint32Array(1024); let n = 0;
  for (let i = 0; i < plane.length; i += 3) { if (where && where[i] < .5) continue; bins[Math.min(1023, Math.max(0, plane[i] * 1023 | 0))]++; n++; }
  let sum = 0; for (let b = 0; b < 1024; b++) { sum += bins[b]; if (sum >= n * share) return b / 1023; }
  return 1;
}

/**
 * Edges of an enlarged recording are soft slopes several pixels wide. This makes them steep again: every pixel moves towards the
 * lighter or the darker side of its own slope, so nothing overshoots and no halo appears. Brightness only, colours follow it.
 */
export function crisp(luma: Float32Array, w: number, h: number, passes: number, force = .32): Float32Array {
  let now = luma.slice(), next = new Float32Array(now.length);
  for (let pass = 0; pass < passes; pass++) {
    const soft = boxBlur(boxBlur(now, w, h, 1), w, h, 1);
    next.set(now);
    for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const c = now[i], l = now[i - 1], r = now[i + 1], u = now[i - w], d = now[i + w];
      const bend = soft[i - 1] + soft[i + 1] + soft[i - w] + soft[i + w] - 4 * soft[i], sign = bend / (Math.abs(bend) + .004);
      // Upwind slopes: the change never leaves the range of the neighbours.
      const grow = sign < 0;
      const a = grow ? Math.max(l, r, c) - c : c - Math.min(l, r, c), b = grow ? Math.max(u, d, c) - c : c - Math.min(u, d, c);
      next[i] = c - sign * force * Math.sqrt(a * a + b * b) * .75;
    }
    [now, next] = [next, now];
  }
  return now;
}

export type Grade = {
  /** 0..1: how much of the full strength is used. */
  strength: number;
  /** 1 leaves the colours as they are. */
  saturation: number;
  /** Texture of leaves and cloth, and larger shapes. */
  fine: number; clarity: number;
  /** Colour added to the dark and to the light parts, -1..1 for each channel, small. */
  dark: readonly [number, number, number]; light: readonly [number, number, number];
  /** How bright the middle of the picture should be. */
  middle: number;
  /** Passes of `crisp`, by how much the picture was enlarged. */
  passes: number;
};
/** A gentle S with fixed ends: contrast without losing the darkest and the lightest parts. */
const curve = (v: number, force: number): number => mix(v, v * v * (3 - 2 * v), force);
/** The large shapes of a plane with sharp borders, counted on a copy of a quarter of the size: at this radius nobody sees the difference. */
function shapes(plane: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const sw = Math.max(1, w >> 2), sh = Math.max(1, h >> 2), small = new Float32Array(sw * sh), n = sw * sh, gg = new Float32Array(n);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let sum = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) sum += plane[Math.min(h - 1, y * 4 + j) * w + Math.min(w - 1, x * 4 + i)]; small[y * sw + x] = sum / 16; }
  for (let i = 0; i < n; i++) gg[i] = small[i] * small[i];
  const m = boxBlur(small, sw, sh, r / 4), v = boxBlur(gg, sw, sh, r / 4), a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const s = Math.max(0, v[i] - m[i] * m[i]); a[i] = s / (s + eps); b[i] = m[i] * (1 - a[i]); }
  const ma = boxBlur(a, sw, sh, r / 4), mb = boxBlur(b, sw, sh, r / 4), out = new Float32Array(plane.length);
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + .5) / 4 - .5, 0, sh - 1), y0 = Math.floor(fy) * sw, y1 = Math.min(sh - 1, Math.floor(fy) + 1) * sw, ty = fy - Math.floor(fy);
    for (let x = 0; x < w; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + .5) / 4 - .5)), x0 = fx | 0, x1 = x0 + 1 < sw ? x0 + 1 : x0, tx = fx - x0, p = (1 - tx) * (1 - ty), q = tx * (1 - ty), k = (1 - tx) * ty, l = tx * ty;
      out[y * w + x] = (ma[y0 + x0] * p + ma[y0 + x1] * q + ma[y1 + x0] * k + ma[y1 + x1] * l) * plane[y * w + x] + mb[y0 + x0] * p + mb[y0 + x1] * q + mb[y1 + x0] * k + mb[y1 + x1] * l;
    }
  }
  return out;
}

/** Colours of a recording are kept at a quarter of its size and in blocks. Enlarged and made richer they would become stains, so they are evened out inside the borders that the brightness shows. */
function evenColours(data: Uint8ClampedArray, luma: Float32Array, w: number, h: number): void {
  const sw = w >> 1, sh = h >> 1, n = sw * sh, y = new Float32Array(n), red = new Float32Array(n), blue = new Float32Array(n);
  for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) { const a = (j * 2 * w + i * 2), b = a + w + 1, k = j * sw + i; y[k] = (luma[a] + luma[b]) / 2; red[k] = (data[a * 4] + data[b * 4]) / 510 - y[k]; blue[k] = (data[a * 4 + 2] + data[b * 4 + 2]) / 510 - y[k]; }
  const r = guided(red, y, sw, sh, 4, .0025), b = guided(blue, y, sw, sh, 4, .0025);
  for (let v = 0; v < h; v++) {
    const fy = Math.min(sh - 1, Math.max(0, v / 2 - .25)), y0 = (fy | 0) * sw, y1 = Math.min(sh - 1, (fy | 0) + 1) * sw, ty = fy - (fy | 0);
    for (let u = 0; u < w; u++) {
      const fx = Math.min(sw - 1, Math.max(0, u / 2 - .25)), x0 = fx | 0, x1 = x0 + 1 < sw ? x0 + 1 : x0, tx = fx - x0, i = v * w + u, p = i * 4, l = luma[i];
      const cr = (r[y0 + x0] * (1 - tx) + r[y0 + x1] * tx) * (1 - ty) + (r[y1 + x0] * (1 - tx) + r[y1 + x1] * tx) * ty, cb = (b[y0 + x0] * (1 - tx) + b[y0 + x1] * tx) * (1 - ty) + (b[y1 + x0] * (1 - tx) + b[y1 + x1] * tx) * ty;
      data[p] = (l + cr) * 255; data[p + 2] = (l + cb) * 255; data[p + 1] = (l - (.299 * cr + .114 * cb) / .587) * 255;
    }
  }
}

/** Grades the picture in place: levels, crisp edges, clarity, rich colours, two tones. `where` is the part that has to look right: the levels are taken from it alone. */
export function grade({ data, width: w, height: h }: Pixels, look: Grade, where?: Float32Array): void {
  const n = w * h, before = lumaOf({ data, width: w, height: h });
  evenColours(data, before, w, h);
  // Blocks and noise of the recording go first, or they would be sharpened with everything else.
  const calm = guided(before, before, w, h, 2, .0009), sharp = look.passes ? crisp(calm, w, h, look.passes) : calm;
  const near = guided(sharp, sharp, w, h, 4, .004), wide = shapes(near, w, h, 32, .02);
  const low = Math.min(percentile(before, .01, where), .16), high = mix(Math.max(percentile(before, .992, where), .5), 1, .3), span = high - low;
  // The middle is lifted or lowered with a power, the ends stay.
  const middle = clamp((percentile(wide, .5, where) - low) / span, .06, .94), power = clamp(Math.log(look.middle) / Math.log(middle), .55, 1.5);
  // Tables instead of powers: this loop runs a million times.
  const tone = new Float32Array(1025), much = new Float32Array(1025);
  for (let i = 0; i <= 1024; i++) { tone[i] = .015 + .945 * curve(Math.pow(i / 1024, power), .6 * look.strength); much[i] = Math.pow(i / 1024 * 2.6, .72); }
  const body = (1 + look.clarity) / span, fine = (1 + look.fine) / span; let sum = 0, seen = 0;
  for (let i = 0, p = 0; i < n; i += 7, p += 28) if (!where || where[i] > .5) { const top = Math.max(data[p], data[p + 1], data[p + 2]); sum += top ? 1 - Math.min(data[p], data[p + 1], data[p + 2]) / top : 0; seen++; }
  // A grey tunnel or snow has no colours to make richer: there the two tones do more of the work.
  const grey = 1 + 1.1 * (1 - smooth(.12, .4, seen ? sum / seen : 1)), [dr, dg, db] = look.dark.map(v => v * grey), [lr, lg, lb] = look.light.map(v => v * grey), more = look.saturation - 1;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (where && where[i] <= 0) continue;
    const place = (wide[i] - low) / span, texture = sharp[i] - near[i];
    // Weak texture is noise of the recording: it is not made stronger.
    let to = tone[place <= 0 ? 0 : place >= 1 ? 1024 : place * 1024 | 0] + (near[i] - wide[i]) * body + texture * (Math.abs(texture) < .012 ? 1 / span : fine) + (before[i] - calm[i]) * .3;
    // Soft shoulders instead of cutting.
    if (to > .9) to = .9 + .1 * (1 - Math.exp((.9 - to) * 10)); else if (to < .05) to = .05 * Math.exp((to - .05) * 20);
    const was = before[i], gain = was > .001 ? Math.min(2.6, to / was) : 1, r = data[p] / 255, g = data[p + 1] / 255, b = data[p + 2] / 255, top = r > g ? r > b ? r : b : g > b ? g : b, least = r < g ? r < b ? r : b : g < b ? g : b, rich = top > 0 ? (top - least) / top : 0;
    // Pale colours gain more than rich ones, and greys stay grey.
    const pale = rich <= .02 ? 0 : rich >= .14 ? 1 : (rich - .02) / .12, colour = (1 + more * (1 - rich * .55) * pale) * much[gain * 393.8 | 0], dark = (1 - to) * (1 - to) * .5, light = to * to * .5;
    data[p] = (to + (r - was) * colour + dr * dark + lr * light) * 255;
    data[p + 1] = (to + (g - was) * colour + dg * dark + lg * light) * 255;
    data[p + 2] = (to + (b - was) * colour + db * dark + lb * light) * 255;
  }
}
