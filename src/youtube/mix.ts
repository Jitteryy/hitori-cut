import type { Cue } from './contracts';

/** Everything in this file is plain arithmetic on 48 kHz sound. Reading the files is the work of sound.ts. */
export const RATE = 48_000;
/** Loudness and gains are known every 5 ms; between two of them a gain moves in a straight line. */
export const HOP = 240;
type Samples = Float32Array<ArrayBuffer>;
export type Stereo = [Samples, Samples];
export const silence = (length: number): Stereo => [new Float32Array(length), new Float32Array(length)];
export const gain = (decibels: number): number => 10 ** (decibels / 20);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Loudness units before the last common gain. `game` is its level while nobody speaks; a `gameUnder` of .4 puts it 10 dB under the voice.
 * The track is made 3 dB louder than the voice first: a .22 of the project puts it 10 dB under the voice, a .09 under speech 18 dB, where a phone still plays it.
 */
export const LEVEL = { speech: -16, game: -18, music: -13, whole: -14 } as const;
/** A video with little speech must not turn the voice up until it shouts. */
const MOST_WITH_VOICE = 3.5;
/** Samples stay under this; the encoder adds a little on top and must not pass -1 dB. */
export const CEILING = gain(-2);

/* ---------- what is heard ---------- */

/** Loudness power (BS.1770) and the highest sample of every hop. */
export type Heard = { power: Float32Array; peak: Float32Array };
/** Feed the sound in order, in blocks of any size. */
export function createEar(length: number) {
  const hops = Math.ceil(length / HOP), power = new Float32Array(hops), peak = new Float32Array(hops), state = [new Float64Array(4), new Float64Array(4)];
  let position = 0;
  return {
    hear([left, right]: Stereo, count = left.length): void {
      const end = Math.min(length, position + count);
      [left, right].forEach((channel, c) => {
        let [a, b, x, y] = state[c];
        for (let i = 0, at = position; at < end; i++, at++) {
          const v = channel[i], hop = (at / HOP) | 0, loud = Math.abs(v);
          // The shelf of the head, then the high pass that forgives rumble.
          const s = 1.53512485958697 * v + a; a = -2.69169618940638 * v + 1.69065929318241 * s + b; b = 1.19839281085285 * v - .73248077421585 * s;
          const w = s + x; x = -2 * s + 1.99004745483398 * w + y; y = s - .99007225036621 * w;
          power[hop] += w * w / HOP;
          if (loud > peak[hop]) peak[hop] = loud;
        }
        // Denormal numbers would make a silent stretch many times slower.
        state[c].set([a, b, x, y].map(v => Math.abs(v) < 1e-20 ? 0 : v));
      });
      position = end;
    },
    heard: (): Heard => ({ power, peak }),
  };
}
const units = (power: number) => power > 1e-12 ? 10 * Math.log10(power) - .691 : -120;
/** Integrated loudness with both gates. */
export function loudness(power: ArrayLike<number>): number {
  const wide = Math.min(power.length, .4 * RATE / HOP), step = .1 * RATE / HOP, blocks: number[] = [];
  if (!wide) return -120;
  for (let from = 0; from + wide <= power.length; from += step) { let sum = 0; for (let i = from; i < from + wide; i++) sum += power[i]; blocks.push(sum / wide); }
  const mean = (list: number[]) => list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
  const heard = blocks.filter(b => units(b) > -70), gate = units(mean(heard)) - 10;
  return units(mean(heard.filter(b => units(b) > gate)));
}

/* ---------- gains ---------- */

export type Taming = { /** Wanted loudness. */ target: number; /** Decibels above it where the sound begins to be held back, and how much. */ over: number; ratio: number; /** No sample of it may pass this. */ peak: number; /** The most a quiet recording is lifted. */ boost: number; /** Seconds. */ release: number };
export const TAME_GAME: Taming = { target: LEVEL.game, over: 3, ratio: 4, peak: gain(-7), boost: 14, release: .09 };
/**
 * Clean gunshots. A track of them is silent most of the time, so its loudness says little: three lone shots would be turned up like a long burst.
 * `one` is what a single shot has over 40 ms, however many there are: about 3 dB over the finished voice, as in the reel.
 * `under`: how much deeper than a recording they go while somebody speaks. A burst under a sentence would hide its consonants: it stays 8 dB under the voice, and `createColour` takes that band out of it. `most`: how far the whole is turned up when nobody speaks at all.
 */
export const SHOTS = { one: LEVEL.speech + 2, under: .8, most: 6 } as const;
/** The peaks of the voice are held 8 dB over its loudness: what it leaves free is the room for a hit. */
export const TAME_VOICE: Taming = { target: LEVEL.speech, over: 2, ratio: 2.5, peak: gain(-7.5), boost: 36, release: .1 };

/** One gain for every hop: brings a sound to its loudness and holds back its loud moments, so a shot never has to push the voice down. */
export function tame({ power, peak }: Heard, rule: Taming): Float32Array {
  const hops = power.length, held = new Float32Array(hops), left = new Float32Array(hops), fall = Math.exp(-HOP / RATE / rule.release), from = 10 ** ((rule.target + rule.over + .691) / 10);
  const start = loudness(power);
  let level = start <= -70 ? 0 : clamp(rule.target - start, -40, rule.boost);
  // More than this on top would lift every breath and every rustle.
  const most = Math.min(rule.boost, level + 5);
  const hold = () => {
    const g = gain(level);
    let loud = 0, high = 0;
    for (let i = 0; i < hops; i++) {
      loud = Math.max(power[i] * g * g, loud * fall); high = Math.max(peak[i] * g, high * fall);
      const less = loud > from ? (loud / from) ** ((1 / rule.ratio - 1) / 2) : 1;
      held[i] = g * Math.min(less, rule.peak / Math.max(rule.peak, high * less) * less);
    }
  };
  // What is held back is made up for, which is held back a little again: every round brings it nearer.
  for (let round = 0; round < 14; round++) {
    hold();
    for (let i = 0; i < hops; i++) left[i] = power[i] * held[i] * held[i];
    const now = loudness(left);
    if (now <= -70 || Math.abs(rule.target - now) < .1) break;
    level = clamp(level + rule.target - now, -40, most);
  }
  hold();
  return held;
}
/** The loudness power of one shot over 40 ms, the middle one of all. `gain` is what the shot was made quieter by. */
export function oneShot(power: Float32Array, shots: readonly { time: number; gain: number }[]): number {
  const wide = .04 * RATE / HOP, all = shots.map(({ time, gain }) => { const from = Math.round(time * RATE / HOP); return power.subarray(from, from + wide).reduce((a, b) => a + b, 0) / wide / gain ** 2; }).sort((a, b) => a - b);
  return all[all.length >> 1] ?? 0;
}
/** Gains of hops become gains at their borders. Taking the lower neighbour brings the gain down before the loud moment, not after it. */
export function ramp(held: ArrayLike<number>): Float32Array {
  const edges = new Float32Array(held.length + 1);
  for (let i = 0; i <= held.length; i++) edges[i] = Math.min(held[Math.max(0, i - 1)] ?? 0, held[Math.min(held.length - 1, i)] ?? 0);
  return edges;
}

export type Talk = { at: number; seconds: number };
/** The breaths between two phrases are .55 s long: with a shorter `join` the music would jump up and down in every one of them. */
export const DUCK = { down: .2, up: .8, join: 1.2 } as const;
/** Phrases that follow each other closely are one talk: the music must not jump up between them. */
export function talks(lines: readonly Talk[]): { from: number; to: number }[] {
  const all: { from: number; to: number }[] = [];
  for (const { at, seconds } of [...lines].sort((a, b) => a.at - b.at)) {
    const last = all.at(-1);
    if (last && at - last.to < DUCK.join) last.to = Math.max(last.to, at + seconds); else all.push({ from: at, to: at + seconds });
  }
  return all;
}
export const soft = (v: number) => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };
/** 0 nobody speaks, 1 speech. The way down ends when the first word begins: the talks are known beforehand. */
export function speaking(lines: readonly Talk[], borders: number): Float32Array {
  const share = new Float32Array(borders);
  for (const { from, to } of talks(lines)) {
    for (let i = Math.max(0, Math.floor((from - DUCK.down) * RATE / HOP)); i < Math.min(borders, Math.ceil((to + DUCK.up) * RATE / HOP) + 1); i++) {
      const t = i * HOP / RATE;
      share[i] = Math.max(share[i], t < from ? soft((t - from) / DUCK.down + 1) : soft(1 - (t - to) / DUCK.up));
    }
  }
  return share;
}

/* ---------- laying sounds together ---------- */

/** Adds a block that begins at sample `at` of the video, with gains known at the borders of hops. */
export function blend(out: Stereo, sound: Stereo, borders: ArrayLike<number>, at: number, count = out[0].length): void {
  const last = borders.length - 1;
  for (let i = 0; i < count;) {
    const hop = Math.floor((at + i) / HOP), end = Math.min(count, (hop + 1) * HOP - at), a = borders[Math.min(last, hop)], b = borders[Math.min(last, hop + 1)];
    if (a || b) for (let j = i; j < end; j++) { const g = a + (b - a) * (at + j - hop * HOP) / HOP; out[0][j] += sound[0][j] * g; out[1][j] += sound[1][j] * g; }
    i = end;
  }
}
/** Adds a whole sound that begins at sample `start`, as far as it reaches into this block. */
export function lay(out: Stereo, at: number, sound: Float32Array, start: number, level = 1): void {
  for (let i = Math.max(0, start - at), end = Math.min(out[0].length, start + sound.length - at); i < end; i++) { const v = sound[at + i - start] * level; out[0][i] += v; out[1][i] += v; }
}
/** Cuts click without this. */
export const EDGE = Math.round(.015 * RATE);
/** Gain at sample `i` of a piece of `length` samples whose ends are faded or go on. */
export function edgeGain(i: number, length: number, fadeIn: boolean, fadeOut: boolean): number {
  const edge = Math.max(1, Math.min(EDGE, Math.floor(length / 2)));
  return Math.min(fadeIn ? (i + .5) / edge : 1, fadeOut ? (length - i - .5) / edge : 1, 1);
}

export const LOOP_FADE = .35 * RATE;
/** What a repeating track plays in a block: which pass, from which of its samples, and where in the block. Two passes overlap for a moment. */
export function loopPieces(at: number, count: number, length: number, fade = LOOP_FADE): { pass: number; from: number; offset: number; count: number }[] {
  const over = Math.min(fade, Math.floor(length / 3)), period = Math.max(1, length - over), all = [];
  for (let pass = Math.max(0, Math.floor((at - length) / period)); pass * period < at + count; pass++) {
    const from = Math.max(at, pass * period), to = Math.min(at + count, pass * period + length);
    if (to > from) all.push({ pass, from: from - pass * period, offset: from - at, count: to - from });
  }
  return all;
}
export function loopGain(pass: number, sample: number, length: number, fade = LOOP_FADE): number {
  const over = Math.max(1, Math.min(fade, Math.floor(length / 3)));
  // Two different places of a track add up like noise, so their powers are kept, not their heights.
  return (pass && sample < over ? Math.sin(Math.PI / 2 * sample / over) : 1) * (sample >= length - over ? Math.cos(Math.PI / 2 * (sample - length + over) / over) : 1);
}

/* ---------- other sample rates ---------- */

const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
const TAPS = 32;
/** A windowed sinc with one row of weights for every position between two samples that can occur. */
export function createResampler(rate: number) {
  const g = gcd(Math.round(rate), RATE), rows = RATE / g, step = Math.round(rate) / g, half = TAPS / 2;
  if (rows === 1 && step === 1) return { reach: 0, run(input: Float32Array, base: number, at: number, out: Float32Array, offset: number, count: number) {
    for (let i = 0; i < count; i++) out[offset + i] = input[at + i - base] ?? 0;
  } };
  const cut = Math.min(1, rows / step) * .96, weights = new Float32Array(rows * TAPS);
  for (let row = 0; row < rows; row++) {
    let sum = 0;
    for (let k = 0; k < TAPS; k++) {
      const x = k - half + 1 - row / rows, p = Math.PI * x * cut, w = (x + half) / TAPS;
      sum += weights[row * TAPS + k] = (p ? Math.sin(p) / p : 1) * (w <= 0 || w >= 1 ? 0 : .42 - .5 * Math.cos(2 * Math.PI * w) + .08 * Math.cos(4 * Math.PI * w));
    }
    for (let k = 0; k < TAPS; k++) weights[row * TAPS + k] /= sum;
  }
  return {
    /** Samples needed on both sides of a position. */
    reach: half,
    /** `input[0]` is the sample `base` of the recording; `out[offset]` becomes the sound at sample `at` of its 48 kHz clock. */
    run(input: Float32Array, base: number, at: number, out: Float32Array, offset: number, count: number) {
      for (let i = 0; i < count; i++) {
        const place = (at + i) * step, whole = Math.floor(place / rows), row = (place - whole * rows) * TAPS, from = whole - half + 1 - base;
        let v = 0;
        for (let k = Math.max(0, -from), end = Math.min(TAPS, input.length - from); k < end; k++) v += input[from + k] * weights[row + k];
        out[offset + i] = v;
      }
    },
  };
}
const RESAMPLERS = new Map<number, ReturnType<typeof createResampler>>();
export function resamplerFor(rate: number) { let r = RESAMPLERS.get(rate); if (!r) RESAMPLERS.set(rate, r = createResampler(rate)); return r; }
/** Plays samples at another speed, softly bent between them. `start` is the place of the first one, with a sample before it and two behind the last. */
export function stretch(sound: Float32Array, out: Float32Array, offset: number, count: number, start: number, pace: number): void {
  for (let i = 0; i < count; i++) {
    const at = start + i * pace, n = Math.floor(at), t = at - n, a = sound[n - 1], b = sound[n], c = sound[n + 1], d = sound[n + 2];
    out[offset + i] = b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
}

/** Where a hiss begins, how much of the voice it may be (power above 5.2 kHz against all of the phrase, in decibels), and how much of the rest is taken away. */
export const HISS = { from: 5200, most: -9, ratio: 3 } as const;
/** Holds back only the top of the hissing sounds of a phrase, whatever its loudness is. */
export function soften(sound: Float32Array): void {
  const w = 2 * Math.PI * HISS.from / RATE, alpha = Math.sin(w) / Math.SQRT2, c = Math.cos(w), a0 = 1 + alpha, b = (1 + c) / 2 / a0, a1 = -2 * c / a0, a2 = (1 - alpha) / a0, top = new Float32Array(sound.length), hops = Math.ceil(sound.length / HOP), power = new Float32Array(hops);
  let x = 0, y = 0, all = 0, loud = 0;
  // There and back, so the top stands exactly in time with the voice and can be taken away from it.
  for (let i = 0; i < sound.length; i++) { const v = sound[i], o = b * v + x; x = -2 * b * v - a1 * o + y; y = b * v - a2 * o; top[i] = o; if (Math.abs(v) > .003) { all += v * v; loud++; } }
  x = y = 0;
  for (let i = sound.length - 1; i >= 0; i--) { const v = top[i], o = b * v + x; x = -2 * b * v - a1 * o + y; y = b * v - a2 * o; top[i] = o; power[(i / HOP) | 0] += o * o / HOP; }
  const limit = all / Math.max(1, loud) * 10 ** (HISS.most / 10);
  if (!limit) return;
  let now = 0;
  // Neighbours together, or a hiss would tremble; what comes next is known beforehand.
  const edges = ramp(power.map((_, h) => { const p = Math.max(power[h], ((power[h - 1] ?? 0) + power[h] + (power[h + 1] ?? 0)) / 3); now = Math.max(p, now * .75); return now > limit ? (limit / now) ** ((1 - 1 / HISS.ratio) / 2) : 1; }));
  for (let i = 0; i < sound.length; i++) { const h = (i / HOP) | 0, g = edges[h] + (edges[h + 1] - edges[h]) * (i - h * HOP) / HOP; if (g < 1) sound[i] -= (1 - g) * top[i]; }
}
/** One phrase made ready: 48 kHz, no rumble, always equally loud, its hissing sounds held back. */
export function voice(pcm: Float32Array, rate: number): Samples {
  const length = Math.round(pcm.length * RATE / rate), out = new Float32Array(length);
  resamplerFor(rate).run(pcm, 0, 0, out, 0, length);
  // Second order high pass at 75 Hz.
  const w = 2 * Math.PI * 75 / RATE, alpha = Math.sin(w) / Math.SQRT2, c = Math.cos(w), a0 = 1 + alpha, b = (1 + c) / 2 / a0, a1 = -2 * c / a0, a2 = (1 - alpha) / a0;
  let x = 0, y = 0;
  for (let i = 0; i < length; i++) { const v = out[i], o = b * v + x; x = -2 * b * v - a1 * o + y; y = b * v - a2 * o; out[i] = o; }
  soften(out);
  const ear = createEar(length), both: Stereo = [out, out];
  ear.hear(both);
  const borders = ramp(tame(ear.heard(), TAME_VOICE)), done = new Float32Array(length);
  for (let i = 0; i < length; i++) { const h = Math.floor(i / HOP), a = borders[h], n = borders[h + 1] ?? a; done[i] = out[i] * (a + (n - a) * (i - h * HOP) / HOP) * Math.min(1, (i + .5) / 240, (length - i - .5) / 480); }
  return done;
}

/* ---------- the whole ---------- */

export type Balance = {
  hops: number;
  /** The game as it was recorded, and which recording sounds in a hop: -1 for none. */
  game: Heard; owner: Int16Array; /** Wanted gain of the shot in a hop. */ wanted: Float32Array; gameUnder: number;
  /** The game is clean shots, and this is the power of one of them. */ shot?: number;
  /** Loudness of the track, null without music. */
  music: { loudness: number; alone: number; under: number; /** How it follows the film: a gain at every border of a hop. */ level?: ArrayLike<number> } | null;
  talk: readonly Talk[]; speech: ArrayLike<number>;
  /** Loudness power of all short sounds, decided when everything else is known. `under`: what the game, the music and the voice bring to every hop. */
  short?: (under: Float32Array) => Float32Array;
};
export type Levels = { game: Float32Array; music: Float32Array | null; whole: number };
/** Decides every gain from what was heard once. The loudness of the sum follows from the parts, so nothing has to be decoded a third time. */
export function balance({ hops, game, owner, wanted, gameUnder, shot, music, talk, speech, short }: Balance): Levels {
  const held = new Float32Array(hops), share = speaking(talk, hops + 1);
  if (shot !== undefined) held.fill(shot > 0 ? gain(SHOTS.one - units(shot)) : 0);
  else for (const source of new Set(owner)) {
    if (source < 0) continue;
    // Every recording has its own loudness. Only the hops where it is heard are weighed.
    const mine: number[] = [];
    owner.forEach((o, i) => { if (o === source) mine.push(i); });
    const gains = tame({ power: Float32Array.from(mine, i => game.power[i]), peak: Float32Array.from(mine, i => game.peak[i]) }, TAME_GAME);
    mine.forEach((hop, i) => { held[hop] = gains[i] * wanted[hop]; });
  }
  const under = gameUnder * (shot === undefined ? 1 : SHOTS.under), gameGain = ramp(held), musicGain = music ? new Float32Array(hops + 1) : null, sum = new Float32Array(hops);
  const track = music ? gain(clamp(LEVEL.music - music.loudness, -30, 16)) : 0, own = music && music.loudness > -70 ? 10 ** ((music.loudness + .691) / 10) : 0;
  for (let i = 0; i <= hops; i++) {
    gameGain[i] *= 1 + (under - 1) * share[i];
    if (music) musicGain![i] = track * (music.alone + (music.under - music.alone) * share[i]) * (music.level?.[i] ?? 1);
    if (i < hops) sum[i] = game.power[i] * gameGain[i] ** 2 + (speech[i] ?? 0) + (musicGain ? own * musicGain[i] ** 2 : 0);
  }
  if (short) short(sum).forEach((power, i) => { sum[i] += power; });
  const all = loudness(sum);
  return { game: gameGain, music: musicGain, whole: all <= -70 ? 1 : gain(clamp(LEVEL.whole - all, -20, talk.length ? MOST_WITH_VOICE : shot === undefined ? 20 : SHOTS.most)) };
}

/** Half way between two samples a wave can be higher than on both. Eight samples around the place tell how high, close enough up to 16 kHz. */
const HALF = [-3, -2, -1, 0, 1, 2, 3, 4].map(k => { const x = k - .5; return Math.sin(Math.PI * x) / (Math.PI * x) * Math.cos(Math.PI * x / 9); }), HALF_SUM = HALF.reduce((a, b) => a + b, 0);
function between(sound: Float32Array, i: number): number { let sum = 0; for (let k = 0; k < 8; k++) sum += (sound[i + k - 3] ?? 0) * HALF[k]; return Math.abs(sum / HALF_SUM); }
/** What a loud voice leaves to the rest at least, as a share of the ceiling. */
const ROOM_LEFT = .6;
/**
 * Looks a few milliseconds ahead and turns down only the moments that would pass the ceiling. Blocks go in and come out in order, a little later.
 * With a second sound `over` only the first one is turned down, as far as the second leaves room, and both come out together: shots and hits never push the voice.
 */
export function createLimiter(length: number, ceiling = CEILING) {
  const STEP = 48, AHEAD = 5, steps = Math.ceil(length / STEP), back = 1 - Math.exp(-1 / 90);
  const need = new Float32Array(steps + AHEAD + 2).fill(1), eased = new Float32Array(steps + 2).fill(1), smooth = new Float32Array(steps + 2).fill(1);
  let waiting: Stereo = silence(0), above: Stereo | null = null, base = 0, known = 0, ready = 0, least = 1;
  const smoothAt = (step: number) => { let sum = 0; for (let i = step - AHEAD; i <= step; i++) sum += i < 0 ? 1 : eased[i]; return sum / (AHEAD + 1); };
  return {
    push(block: Stereo, over?: Stereo): Stereo {
      const joined = silence(waiting[0].length + block[0].length), front = over ? silence(joined[0].length) : null;
      for (const c of [0, 1]) { joined[c].set(waiting[c]); joined[c].set(block[c], waiting[c].length); if (front) { if (above) front[c].set(above[c]); front[c].set(over![c], waiting[c].length); } }
      const end = base + joined[0].length, last = end >= length;
      for (; (known + 1) * STEP <= end || last && known < steps; known++) {
        let high = 0;
        for (let i = known * STEP - base, to = Math.min(joined[0].length, i + STEP); i < to; i++) for (const channel of joined) {
          const v = Math.abs(channel[i]); if (v > high) high = v;
          // Only a loud place can hide something higher.
          if (v > ceiling * .6 && !front) high = Math.max(high, between(channel, i), between(channel, i - 1));
        }
        let free = ceiling;
        if (front) for (let i = known * STEP - base, to = Math.min(front[0].length, i + STEP); i < to; i++) free = Math.min(free, ceiling - Math.abs(front[0][i]), ceiling - Math.abs(front[1][i]));
        free = Math.max(free, ceiling * ROOM_LEFT); need[known] = high > free ? free / high : 1;
      }
      // A step can be finished when everything it looks ahead to is known.
      const until = last ? steps : Math.max(0, known - AHEAD - 1), out = silence(Math.min(end, until * STEP) - base);
      for (; ready <= until && ready <= steps; ready++) {
        let low = 1;
        for (let i = ready; i <= ready + AHEAD; i++) low = Math.min(low, need[i]);
        const before = ready ? eased[ready - 1] : 1;
        eased[ready] = Math.min(low, before + (1 - before) * back); smooth[ready] = smoothAt(ready); least = Math.min(least, smooth[ready]);
      }
      for (let i = 0; i < out[0].length; i++) {
        const step = Math.floor((base + i) / STEP), now = smooth[step], a = step ? Math.min(smooth[step - 1], now) : now, b = Math.min(now, smooth[step + 1]), g = a + (b - a) * (base + i - step * STEP) / STEP;
        out[0][i] = joined[0][i] * g; out[1][i] = joined[1][i] * g;
        if (front) { out[0][i] += front[0][i]; out[1][i] += front[1][i]; }
      }
      if (front) above = [front[0].slice(out[0].length), front[1].slice(out[0].length)];
      base += out[0].length; waiting = [joined[0].slice(out[0].length), joined[1].slice(out[0].length)];
      return out;
    },
    /** The strongest reduction so far, for checks. */
    least: () => least,
  };
}

/* ---------- room and colour ---------- */

/** Rooms of the matches, in turn: a station hall, a narrow tunnel, a yard. `wet`: gain of the answer, `back`: how long it rings, `dark`: how much of the top every wall takes. */
export const ROOMS = [{ wet: .3, back: .74, dark: .42 }, { wet: .36, back: .82, dark: .58 }, { wet: .22, back: .58, dark: .3 }] as const;
const WALLS = [1433, 1879, 2371, 2939];
/** The answer of walls behind dry shots, wider than the shot itself. Works on what is in `out`, in order. `roomAt`: which room a sample of the video is in. */
export function createRoom(roomAt: (sample: number) => number) {
  const lines = WALLS.map(n => new Float32Array(n)), spots = [0, 0, 0, 0], damped = [0, 0, 0, 0];
  let low = 0, ringing = 0;
  return (out: Stereo, at: number): void => {
    const [left, right] = out, d = [0, 0, 0, 0];
    for (let from = 0; from < left.length; from += HOP) {
      const to = Math.min(left.length, from + HOP);
      let heard = false;
      for (let i = from; i < to && !heard; i++) heard = left[i] !== 0;
      // Three seconds behind the last shot nothing is left, and a quiet stretch costs nothing.
      if (heard) ringing = 3 * RATE; else if (ringing <= 0) continue; else if ((ringing -= to - from) <= 0) { for (const l of lines) l.fill(0); damped.fill(0); low = 0; continue; }
      const { wet, back, dark } = ROOMS[roomAt(at + from) % ROOMS.length];
      for (let i = from; i < to; i++) {
        // The deep part of a shot stays dry, or every burst becomes a rumble.
        const x = left[i]; low += .03 * (x - low); const dry = x - low;
        for (let k = 0; k < 4; k++) d[k] = lines[k][spots[k]];
        const half = (d[0] + d[1] + d[2] + d[3]) / 2;
        for (let k = 0; k < 4; k++) { const v = dry * .5 + back * (d[k] - half); damped[k] = v + dark * (damped[k] - v) + 1e-18; lines[k][spots[k]] = damped[k]; if (++spots[k] === WALLS[k]) spots[k] = 0; }
        left[i] += wet * (d[0] + d[2] - .4 * d[3]); right[i] += wet * (d[1] + d[3] - .4 * d[2]);
      }
    }
  };
}
/** Behind a voice: a dip where consonants live while somebody speaks, and for music less of the top while nothing happens. Both only move gains, so nothing clicks. */
export const COLOUR = { dip: .5, dark: .62 } as const;
export function createColour(share: ArrayLike<number>, dark?: ArrayLike<number>) {
  // A band around 2.2 kHz, two octaves wide, and a shelf from 1.8 kHz.
  const g = Math.tan(Math.PI * 2200 / RATE), k = 1.4, x = 1 / (1 + g * (g + k)), pole = 1 - Math.exp(-2 * Math.PI * 1800 / RATE), state = [[0, 0, 0], [0, 0, 0]];
  return (out: Stereo, at: number): void => out.forEach((channel, c) => {
    let [a, b, low] = state[c];
    for (let i = 0; i < channel.length;) {
      const hop = Math.floor((at + i) / HOP), end = Math.min(channel.length, (hop + 1) * HOP - at), t = (at + i) / HOP - hop, s0 = (share[hop] ?? 0) * COLOUR.dip, s1 = (share[hop + 1] ?? share[hop] ?? 0) * COLOUR.dip, d0 = (dark?.[hop] ?? 0) * COLOUR.dark, d1 = (dark?.[hop + 1] ?? dark?.[hop] ?? 0) * COLOUR.dark;
      let s = s0 + (s1 - s0) * t, d = d0 + (d1 - d0) * t;
      for (; i < end; i++, s += (s1 - s0) / HOP, d += (d1 - d0) / HOP) {
        const v = channel[i] - b, band = x * a + g * x * v, deep = b + g * x * a + g * g * x * v; a = 2 * band - a; b = 2 * deep - b;
        const y = channel[i] - s * band * k; if (dark) { low += pole * (y - low); channel[i] = y - d * (y - low); } else channel[i] = y;
      }
    }
    state[c] = [a, b, low].map(v => Math.abs(v) < 1e-20 ? 0 : v);
  });
}

/* ---------- built-in sounds ---------- */

const noise = (seed: number) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2147483648 - 1; };
/** `lead`: samples before the moment the sound belongs to. A whoosh swells up to the cut, the others begin on it. */
export type Made = { sound: Samples; lead: number };
const make = (seconds: number, lead: number, peak: number, wave: (t: number, i: number) => number): Made => {
  const sound = Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => wave(i / RATE, i)), high = sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0), end = sound.length;
  for (let i = 0; i < end; i++) sound[i] *= peak / high * Math.min(1, (end - i) / 480);
  return { sound, lead: Math.round(lead * RATE) };
};
const MAKERS: Record<Cue['kind'], () => Made> = {
  whoosh() {
    const next = noise(7), length = .52, top = .3;
    let low = 0, band = 0;
    return make(length, top, .2, t => {
      // A band of noise that climbs and sinks again, like something passing by.
      const share = t < top ? soft(t / top) : soft(1 - (t - top) / (length - top)), f = 2 * Math.sin(Math.PI * (260 + 2300 * share * share) / RATE);
      low += f * band; band += f * (next() - low - .9 * band);
      return band * share * share;
    });
  },
  hit() {
    let phase = 0;
    return make(.42, 0, .42, t => { phase += 2 * Math.PI * (44 + 74 * Math.exp(-t / .035)) / RATE; return Math.sin(phase) * Math.min(1, t / .003) * Math.exp(-t / .11); });
  },
  pop() {
    let phase = 0;
    return make(.09, 0, .15, t => { phase += 2 * Math.PI * (430 + 420 * Math.min(1, t / .03)) / RATE; return Math.sin(phase) * Math.min(1, t / .004) * Math.exp(-t / .02); });
  },
};
const made = new Map<Cue['kind'], Made>();
export function cueSound(kind: Cue['kind']): Made { let sound = made.get(kind); if (!sound) made.set(kind, sound = MAKERS[kind]()); return sound; }
