import { LOOK, median, type Range } from './shots';

/** Somebody's subtitles low in the picture: when they are there, and the rows they take, as shares of the height. */
export type Words = { times: Range[]; top: number; bottom: number };

/** For how much of these pieces of the recording somebody's subtitles are on screen, 0..1. */
export function covered(words: Words, pieces: readonly Range[]): number {
  const all = pieces.reduce((sum, p) => sum + p.end - p.start, 0), over = pieces.reduce((sum, p) => sum + words.times.reduce((n, w) => n + Math.max(0, Math.min(p.end, w.end) - Math.max(p.start, w.start)), 0), 0);
  return all > 0 ? Math.min(1, over / all) : 0;
}

/** How much a point must differ from its surroundings, in 1/25 of a grey level: a part of a drawing, a clearly drawn letter. */
const EDGE = 4 * 25, STRONG = 7 * 25;
/** A line of subtitles keeps still for so many looks. The world moves on sooner, the game's own buttons stay longer. */
const HOLD = 7, LONG = 60;
/** With fewer constant points than this nothing can be said about the buttons. */
const ENOUGH = 120;
/** Where subtitles are drawn: under the player's own body and over the health bar. */
const LOW = { top: .72, bottom: .93 } as const;

/**
 * Feed about ten grey 160×90 frames a second. The game's buttons, the weapons and the health bar leave the same light and dark
 * edges in every frame; the world and somebody's words do not. Two bits are kept for every point, so a long recording fits easily.
 */
export function createScreen(ratio: number) {
  const { width, height } = LOOK, across = Math.min(1, 9 / 16 / ratio);
  const left = Math.max(2, Math.round(width * (.5 - across / 2))), right = Math.min(width - 2, Math.round(width * (.5 + across / 2)));
  const columns = right - left, rows = height - 4, size = columns * rows;
  const light = new Int32Array(size), dark = new Int32Array(size), before = new Uint8Array(size), since = new Int32Array(size), sums = new Int32Array(width * height);
  const times: number[] = [], edges: Uint8Array[] = [], letters: Uint8Array[] = [];
  /** For how many looks a point stood out as light and as dark. */
  const stood = [new Int32Array(size), new Int32Array(size)];
  /** A point stopped standing out: if it did so for as long as a line of subtitles, it belongs to the letters of all these looks. */
  const close = (i: number, end: number) => {
    const long = end - since[i];
    if (!before[i] || long < HOLD) return;
    stood[before[i] - 1][i] += long;
    if (long <= LONG) for (let n = since[i]; n < end; n++) letters[n][i >> 3] |= 1 << (i & 7);
  };
  return {
    add(time: number, grey: Uint8Array): void {
      const edge = new Uint8Array(Math.ceil(size / 4)), now = times.length;
      for (let y = 0; y < height; y++) for (let x = left, at = y * width + x; x < right; x++, at++) sums[at] = grey[at - 2] + grey[at - 1] + grey[at] + grey[at + 1] + grey[at + 2];
      for (let y = 0, i = 0; y < rows; y++) for (let x = left, at = (y + 2) * width + x; x < right; x++, at++, i++) {
        const apart = 25 * grey[at] - sums[at - 2 * width] - sums[at - width] - sums[at] - sums[at + width] - sums[at + 2 * width];
        const sign = apart > EDGE ? 1 : apart < -EDGE ? 2 : 0, strong = apart > STRONG ? 1 : apart < -STRONG ? 2 : 0;
        if (sign === 1) light[i]++; else if (sign === 2) dark[i]++;
        edge[i >> 2] |= sign << (i & 3) * 2;
        if (strong !== before[i]) { close(i, now); before[i] = strong; since[i] = now; }
      }
      times.push(time); edges.push(edge); letters.push(new Uint8Array(Math.ceil(size / 8)));
    },
    /** When the game's own buttons are gone from the visible middle: a menu, somebody's picture over the game, an intro. */
    hidden(): Range[] {
      const count = times.length, steady: number[] = [], usual = new Uint8Array(size), found: Range[] = [];
      for (let i = 0; i < size; i++) if (Math.abs(light[i] - dark[i]) > .6 * count) { steady.push(i); usual[i] = light[i] > dark[i] ? 1 : 2; }
      if (count < 30 || steady.length < ENOUGH) return found;
      const seen = edges.map(edge => steady.reduce((n, i) => n + Number((edge[i >> 2] >> (i & 3) * 2 & 3) === usual[i]), 0)), least = median(seen) * .5, step = (times[count - 1] - times[0]) / (count - 1);
      for (let i = 0; i < count; i++) {
        if (seen[i] >= least) continue;
        let last = i;
        for (let j = i + 1; j < count && j - last <= 3; j++) if (seen[j] < least) last = j;
        // A single frame is a flash or a transition; those are found by themselves.
        if (last - i >= 2) found.push({ start: Math.max(0, times[i] - step * .5), end: times[last] + step * .5 });
        i = last;
      }
      return found;
    },
    /** Call it last. `own` are the rows where the game itself writes its results, as shares of the height. */
    words(own: readonly { top: number; bottom: number }[] = []): Words {
      const count = times.length, always = new Uint8Array(size);
      if (count < 30) return { times: [], top: 0, bottom: 0 };
      for (let i = 0; i < size; i++) {
        close(i, count); before[i] = 0;
        // A weapon that comes and goes looks the same every time, letters do not.
        const seen = stood[0][i] + stood[1][i];
        if (Math.abs(light[i] - dark[i]) > .5 * count || seen > 40 && Math.max(stood[0][i], stood[1][i]) > seen * .85) always[i] = 1;
      }
      return written(always, own);
    },
  };

  function written(always: Uint8Array, own: readonly { top: number; bottom: number }[]): Words {
    const nothing: Words = { times: [], top: 0, bottom: 0 }, step = (times[times.length - 1] - times[0]) / (times.length - 1), on: Range[] = [];
    let looks = 0;
    const wide = Math.max(20, columns), taken = new Uint32Array(rows), places: number[] = [];
    // A band of five rows that touches neither the health bar nor the line of the game.
    for (let y = Math.floor(LOW.top * height) - 2; y < Math.ceil(LOW.bottom * height) - 2; y++) if (!own.some(o => (y + 5) / height > o.top && y / height < o.bottom)) places.push(y);
    if (!places.length) return nothing;
    const place = new Set(places);
    for (const [n, letter] of letters.entries()) {
      const held = new Float32Array(rows), band = new Float32Array(rows);
      for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < columns; x++, i++) if (letter[i >> 3] & 1 << (i & 7) && !always[i]) held[y] += 1 / wide;
      for (let y = 2; y < rows - 2; y++) band[y] = (held[y - 2] + held[y - 1] + held[y] + held[y + 1] + held[y + 2]) / 5;
      const base = median(band);
      const best = places.reduce((a, b) => band[b] > band[a] ? b : a);
      if (band[best] - base <= .2) continue;
      looks++;
      const last = on[on.length - 1], from = times[n] - step * .5;
      if (last && from - last.end < step * 3) last.end = from + step; else on.push({ start: Math.max(0, from), end: from + step });
      for (let y = best; place.has(y) && band[y] - base > .1; y--) taken[y]++;
      for (let y = best + 1; place.has(y) && band[y] - base > .1; y++) taken[y]++;
    }
    let top = -1, bottom = -1;
    for (let y = 0; y < rows; y++) if (taken[y] > looks * .25) { if (top < 0) top = y; bottom = y; }
    return top < 0 ? nothing : { times: on, top: (top + 2) / height, bottom: (bottom + 3) / height };
  }
}
