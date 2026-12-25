/**
 * The finished sound of a reel out of three tracks: the narration, the shots and a tune. 48 kHz stereo in and out.
 * The narration is only made louder or quieter as a whole. Everything else makes room for it.
 * The three processed tracks add up to the mix exactly, so they can be offered as separate files.
 */
export type Stereo = readonly [Float32Array, Float32Array];
export type Span = { start: number; end: number };
/** 1 is the automatic balance, 0 is off, 2 is twice as loud. */
export type Volumes = { voice: number; shots: number; music: number };
export type MixInput = { voice: Stereo; shots: Stereo | null; music: Stereo | null; /** Length of the reel in seconds. */ seconds: number; volumes?: Partial<Volumes>; /** Shots that brought somebody down, in seconds: these are felt. */ hits?: readonly number[]; /** Only for tuning and tests. */ target?: Partial<Target> };
export type MixResult = { mix: Stereo; voice: Stereo; shots: Stereo; music: Stereo; /** Gains that were chosen, in decibels. */ gains: { voice: number; shots: number; music: number }; /** Deepest and average work of the limiter, in decibels. The narration is never limited unless it is too peaky by itself. */ limited: { most: number; average: number; voice: number; /** Factor for every sample of the shots and the tune. */ curve: Float32Array } };

export const RATE = 48000;
const STEP = 48; // Controls are computed a thousand times a second.
export type Target = { voice: number; peak: number; music: number; musicOpen: number; shots: number; shotsUnder: number; clearOfMusic: number; clearOfShots: number; clearOfBeat: number; clearOfBurst: number };
export const TARGET: Readonly<Target> = {
  /** The narration itself, LUFS. The whole mix ends up about half a decibel louder. */
  voice: -13.1,
  /** True peak of the finished sound before the AAC encoder adds its own overshoot. */
  peak: -1.2,
  /** Loudness against the narration: the tune under words and in pauses, one shot between words and under them. */
  music: -9.5, musicOpen: -6, shots: 3, shotsUnder: -3,
  /** Average distance of the band that carries the consonants, 1 to 4 kHz, under every word. */
  clearOfMusic: 17, clearOfShots: 14,
  /** And of the whole tune, at any moment of a word. */
  clearOfBeat: 7,
  /** And of the shots all together, over an eighth of a second. */
  clearOfBurst: 6,
};

/** A shot that brings somebody down, against the others: louder, deeper, and how far the tune rises after it, in decibels. */
const HIT = 3.5, PUSH = 5, RISE = 4;

const clamp = (v: number, low: number, high: number) => v < low ? low : v > high ? high : v;
const toDb = (power: number) => 10 * Math.log10(power + 1e-12), gainOf = (db: number) => 10 ** (db / 20);

// ---------------------------------------------------------------- filters
type Coefficients = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];
function design(kind: 'low' | 'high' | 'band' | 'bell', frequency: number, q: number, db = 0): Coefficients {
  const w = 2 * Math.PI * frequency / RATE, c = Math.cos(w), alpha = Math.sin(w) / (2 * q), A = 10 ** (db / 40);
  const [b0, b1, b2, a0, a1, a2] = kind === 'low' ? [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha]
    : kind === 'high' ? [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha]
    : kind === 'band' ? [alpha, 0, -alpha, 1 + alpha, -2 * c, 1 - alpha]
    : [1 + alpha * A, -2 * c, 1 - alpha * A, 1 + alpha / A, -2 * c, 1 - alpha / A];
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function run(x: Float32Array, [b0, b1, b2, a1, a2]: Coefficients, out = x): Float32Array {
  let s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + s1; s1 = b1 * v - a1 * y + s2; s2 = b2 * v - a2 * y; out[i] = y; }
  return out;
}
const K_SHELF: Coefficients = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, .73248077421585];
const K_HIGH: Coefficients = [1, -2, 1, -1.99004745483398, .99007225036621];
const THROUGH: Coefficients = [1, 0, 0, 0, 0];
// 1 to 4 kHz with steep edges: the body of a shot at 600 Hz must not pass for its crack.
const CONSONANTS = [design('high', 1000, .541), design('high', 1000, 1.307), design('low', 4000, .8)] as const;

// ---------------------------------------------------------------- meters
/** Power of both channels together after up to three filters, a thousand readings a second. */
function power(sound: Stereo, first: Coefficients = THROUGH, second: Coefficients = THROUGH, third: Coefficients = THROUGH): Float32Array {
  const n = Math.ceil(sound[0].length / STEP), out = new Float32Array(n), [a0, a1, a2, a3, a4] = first, [b0, b1, b2, b3, b4] = second, [c0, c1, c2, c3, c4] = third;
  for (const x of sound) {
    let s1 = 0, s2 = 0, t1 = 0, t2 = 0, u1 = 0, u2 = 0;
    for (let i = 0; i < n; i++) {
      const end = Math.min(x.length, (i + 1) * STEP);
      let sum = 0;
      for (let k = i * STEP; k < end; k++) {
        const v = x[k], y = a0 * v + s1; s1 = a1 * v - a3 * y + s2; s2 = a2 * v - a4 * y;
        const z = b0 * y + t1; t1 = b1 * y - b3 * z + t2; t2 = b2 * y - b4 * z;
        const w = c0 * z + u1; u1 = c1 * z - c3 * w + u2; u2 = c2 * z - c4 * w;
        sum += w * w;
      }
      out[i] += sum / STEP;
      // Silence must not turn into numbers so small that the processor slows down.
      if (sum < 1e-24) s1 = s2 = t1 = t2 = u1 = u2 = 0;
    }
  }
  return out;
}
const weighted = (sound: Stereo) => power(sound, K_SHELF, K_HIGH);
function sums(values: Float32Array): Float64Array { const out = new Float64Array(values.length + 1); for (let i = 0; i < values.length; i++) out[i + 1] = out[i] + values[i]; return out; }
/** BS.1770: 400 ms blocks, the quiet ones do not count. */
function gatedLoudness(k: Float32Array): number {
  const total = sums(k), blocks: number[] = [], size = Math.min(400, k.length);
  for (let i = 0; i + size <= k.length; i += 100) blocks.push((total[i + size] - total[i]) / size);
  const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const loud = blocks.filter(b => toDb(b) - .691 > -70);
  if (!loud.length) return -100;
  const gate = average(loud) / 10;
  return toDb(average(loud.filter(b => b > gate))) - .691;
}
export const loudness = (sound: Stereo): number => gatedLoudness(weighted(sound));

/** Three extra points between two samples: a windowed sinc, twenty taps each, right up to about 21 kHz. */
const REACH = 10;
const PHASES = [1, 2, 3].map(p => { const taps = Float64Array.from({ length: 2 * REACH }, (_, k) => { const x = k - REACH + 1 - p / 4; return Math.sin(Math.PI * x) / (Math.PI * x) * Math.cos(Math.PI * x / (2 * REACH + 1)); }), sum = taps.reduce((a, b) => a + b, 0); return taps.map(v => v / sum); });
function between(x: Float32Array, i: number, taps: Float64Array): number {
  let sum = 0;
  const from = i - REACH + 1;
  if (from >= 0 && i + REACH < x.length) for (let k = 0; k < 2 * REACH; k++) sum += taps[k] * x[from + k];
  else for (let k = 0; k < 2 * REACH; k++) sum += taps[k] * (x[from + k] ?? 0);
  return sum;
}
export function truePeak(sound: Stereo): number {
  let top = 0;
  for (const x of sound) for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) > top) top = Math.abs(x[i]);
    // Between two small samples nothing can be higher than the present record.
    if (Math.max(Math.abs(x[i]), Math.abs(x[i + 1] ?? 0)) > top * .6) for (const taps of PHASES) top = Math.max(top, Math.abs(between(x, i, taps)));
  }
  return 20 * Math.log10(top + 1e-9);
}

// ---------------------------------------------------------------- control curves
/** Largest value from `before` readings ago to `after` readings ahead. */
function highest(values: Float32Array, before: number, after: number): Float32Array {
  const n = values.length, out = new Float32Array(n), queue = new Int32Array(n);
  let head = 0, tail = 0, next = 0;
  for (let i = 0; i < n; i++) {
    for (; next < n && next <= i + after; next++) { while (tail > head && values[queue[tail - 1]] <= values[next]) tail--; queue[tail++] = next; }
    while (queue[head] < i - before) head++;
    out[i] = values[queue[head]];
  }
  return out;
}
/** Centred average over `width` readings. */
function average(values: Float32Array, width: number): Float32Array {
  const total = sums(values), n = values.length, half = width >> 1;
  return Float32Array.from(values, (_, i) => { const a = Math.max(0, i - half), b = Math.min(n, i + half + 1); return (total[b] - total[a]) / (b - a); });
}
/** Follows a curve with its own time up and down, in milliseconds. */
function follow(values: Float32Array, up: number, down: number): Float32Array {
  const a = up ? Math.exp(-1 / up) : 0, b = down ? Math.exp(-1 / down) : 0, out = new Float32Array(values.length);
  let y = values[0] ?? 0;
  for (let i = 0; i < out.length; i++) { const v = values[i]; y = v + (y - v) * (v > y ? a : b); out[i] = y; }
  return out;
}
/** A gain in decibels becomes a smooth factor for every sample. */
function apply(channel: Float32Array, db: Float32Array): void {
  let from = gainOf(db[0]);
  for (let i = 0; i < db.length; i++) {
    const to = gainOf(db[Math.min(i + 1, db.length - 1)]), step = (to - from) / STEP, end = Math.min(channel.length, (i + 1) * STEP);
    for (let k = i * STEP, g = from; k < end; k++, g += step) channel[k] *= g;
    from = to;
  }
}
/** The part of the sound where consonants live, 0.8 to 5 kHz. Filtered forwards and backwards, so it is not shifted in time and can be subtracted cleanly. */
function speechBand(channel: Float32Array): Float32Array {
  const out = run(run(channel, design('high', 800, Math.SQRT1_2), new Float32Array(channel.length)), design('low', 5000, Math.SQRT1_2));
  for (const [b0, b1, b2, a1, a2] of [design('high', 800, Math.SQRT1_2), design('low', 5000, Math.SQRT1_2)]) {
    let s1 = 0, s2 = 0;
    for (let i = out.length - 1; i >= 0; i--) { const v = out[i], y = b0 * v + s1; s1 = b1 * v - a1 * y + s2; s2 = b2 * v - a2 * y; out[i] = y; }
  }
  return out;
}
/** Takes a part of the sound down by a gain that moves with time. What lies outside that part passes untouched. */
function lower(channel: Float32Array, part: Float32Array, db: Float32Array): void {
  let g = gainOf(db[0]) - 1;
  for (let i = 0; i < db.length; i++) {
    const step = (gainOf(db[Math.min(i + 1, db.length - 1)]) - 1 - g) / STEP, end = Math.min(channel.length, (i + 1) * STEP);
    for (let k = i * STEP; k < end; k++) { channel[k] += g * part[k]; g += step; }
  }
}
/** Everything below about 110 Hz: a soft first-order edge, so that subtracting a share of it is a clean shelf. */
function bassPart(channel: Float32Array): Float32Array {
  const pole = Math.exp(-2 * Math.PI * 110 / RATE), out = new Float32Array(channel.length);
  for (let i = 0, low = 0; i < out.length; i++) { low = channel[i] + (low - channel[i]) * pole; out[i] = low; }
  return out;
}

/** A copy of the wanted length. Broken numbers from a damaged file become silence. */
function fitted(sound: Stereo | null, length: number): [Float32Array, Float32Array] {
  const out: [Float32Array, Float32Array] = [new Float32Array(length), new Float32Array(length)];
  if (sound) for (const c of [0, 1] as const) { const n = Math.min(length, sound[c].length), from = sound[c], to = out[c]; for (let i = 0; i < n; i++) { const v = from[i]; to[i] = Number.isFinite(v) ? v : 0; } }
  return out;
}
const silent = (sound: Stereo) => !sound.some(c => c.some(v => Math.abs(v) > 1e-4));

// ---------------------------------------------------------------- limiter
/**
 * Lowers only the shots and the tune, and only where they and the narration together would pass the ceiling.
 * The narration keeps every sample. Looks 1.5 ms ahead, so an attack is turned down before it comes and is not cut off.
 */
function makeRoom(voice: Stereo, rest: Stereo[], ceiling: number): { most: number; average: number; curve: Float32Array } {
  const n = voice[0].length, AHEAD = 72, need = new Float32Array(n).fill(1), sum = new Float32Array(n);
  for (const c of [0, 1] as const) {
    const v = voice[c];
    sum.fill(0);
    for (const track of rest) for (let i = 0; i < n; i++) sum[i] += track[c][i];
    const check = (i: number, a: number, r: number) => { const over = r < 0 ? -a : a, size = Math.abs(r); if (over + size > ceiling) { const g = Math.max(0, (ceiling - over) / size); if (g < need[i]) need[i] = g; } };
    for (let i = 0; i < n; i++) {
      check(i, v[i], sum[i]);
      if (Math.max(Math.abs(v[i] + sum[i]), Math.abs((v[i + 1] ?? 0) + (sum[i + 1] ?? 0))) > ceiling * .6) for (const taps of PHASES) check(i, between(v, i, taps), between(sum, i, taps));
    }
  }
  for (let i = 0; i < n; i++) need[i] = -need[i];
  const low = highest(need, 1, AHEAD + 1), back = Math.exp(-1 / (.045 * RATE)), held = new Float32Array(n);
  let g = 1;
  for (let i = 0; i < n; i++) { const want = -low[i]; g = want < g ? want : want + (g - want) * back; held[i] = g; }
  let window = AHEAD, most = 1, all = 0;
  for (let i = 0; i < n; i++) {
    window += held[i] - (i >= AHEAD ? held[i - AHEAD] : 1);
    const gain = Math.min(1, window / AHEAD);
    if (gain < 1) for (const track of rest) { track[0][i] *= gain; track[1][i] *= gain; }
    most = Math.min(most, gain); all += gain;
  }
  return { most: 20 * Math.log10(most + 1e-6), average: 20 * Math.log10(all / n), curve: held };
}

// ---------------------------------------------------------------- the mix
export function mixdown({ voice: speech, shots: fire, music: tune, seconds, volumes, hits = [], target: changed }: MixInput): MixResult {
  const target = { ...TARGET, ...changed };
  const length = Math.round(seconds * RATE), volume = { voice: 1, shots: 1, music: 1, ...volumes };
  for (const v of Object.values(volume)) if (!(v >= 0 && v <= 4)) throw new Error('Громкость дорожки должна быть от 0 до 4.');
  let last = speech[0].length - 1;
  while (last > 0 && Math.abs(speech[0][last]) < 1e-3 && Math.abs(speech[1][last]) < 1e-3) last--;
  if (last >= length) throw new Error('Озвучка длиннее ролика. Её нельзя обрезать.');

  // The narration: one gain for the whole file. Only a voice with wild peaks meets the limiter.
  const ceiling = gainOf(target.peak), voice = fitted(speech, length), heard = weighted(voice), level = gatedLoudness(heard), peak = truePeak(voice);
  const wanted = level > -60 ? target.voice - level : 0, room = target.peak - .05 - peak, voiceGain = Math.min(wanted, room + 5);
  const voiceScale = gainOf(voiceGain) * volume.voice;
  for (const c of voice) for (let i = 0; i < length; i++) c[i] *= voiceScale;
  let voiceLimited = 0;
  if (level > -60 && peak + voiceGain + toDb(volume.voice ** 2) > target.peak) voiceLimited = makeRoom(fitted(null, length), [voice], gainOf(target.peak - .05)).most;
  const reference = level > -60 ? level + voiceGain : target.voice, frames = Math.ceil(length / STEP);

  // The person's own volume comes before the protection of the words. Turned up, a track gets half of it back in clearness.
  const own = (v: number) => 20 * Math.log10(v || 1), given = { shots: own(volume.shots), music: own(volume.music) }, clear = (dB: number, raised: number) => dB - Math.max(0, raised) / 2;

  // 0..1: how much somebody is speaking. Opens 60 ms before a word, does not fall between two words of a phrase.
  const spoken = average(power(voice, design('high', 200, .7), design('low', 5000, .7)), 15);
  const speaking = follow(average(highest(Float32Array.from(spoken, p => clamp((toDb(p) - reference + 24) / 10, 0, 1)), 170, 75), 50), 0, 90);
  // The band of the consonants, as loud as the syllables around: a gap inside a word is no reason to jump.
  const syllable = average(power(voice, ...CONSONANTS), 60), around = average(highest(syllable, 90, 90), 60);
  const consonants = Float32Array.from(syllable, (p, i) => Math.max(p, around[i] * .05));
  const body = average(heard.map(p => p * voiceScale * voiceScale), 60), carried = average(highest(body, 90, 90), 60);

  // 0..1 at a shot that brings somebody down, and for a moment after it: there the shot is heavier and the tune comes up.
  const struck = new Float32Array(frames), after = new Float32Array(frames);
  for (const hit of hits) for (let i = Math.max(0, Math.round(hit * 1000) - 6), from = i; i < Math.min(frames, from + 900); i++) { struck[i] = Math.max(struck[i], Math.min(1, (i - from) / 4, Math.exp(-(i - from - 90) / 80))); after[i] = Math.max(after[i], clamp((i - from - 110) / 60, 0, 1) * Math.min(1, Math.exp(-(i - from - 450) / 160))); }

  // ---- shots
  const shots = fitted(volume.shots > 0 ? fire : null, length);
  let shotsGain = 0;
  const hasShots = !silent(shots);
  if (hasShots) {
    // Below 65 Hz lives the kick of the tune. The push of a shot is around 130, its crack around 2500 and above.
    for (const c of shots) { run(c, design('high', 65, .8)); run(c, design('bell', 135, .9, 3)); run(c, design('bell', 420, .8, -1.5)); run(c, design('bell', 6500, .7, 1.5)); run(c, design('low', 17000, .7)); }
    /** Loudness of the shots themselves: 40 ms around each, the silence between them does not count. */
    const shotLoudness = (k: Float32Array) => { const each = average(k, 40), top = each.reduce((a, b) => Math.max(a, b), 0), shot = each.filter((v, i) => v > top / 16 && v >= (each[i - 1] ?? 0) && v >= (each[i + 1] ?? 0)); return shot.length ? toDb(shot.reduce((a, b) => a + b, 0) / shot.length) - .691 : -100; };
    const raw = weighted(shots), first = reference - shotLoudness(raw), scale = gainOf(first);
    for (const c of shots) for (let i = 0; i < length; i++) c[i] *= scale;
    // Even out near and far shots, then give the attack more and the tail less. Under words the tail goes further down.
    const fast = follow(raw.map(v => v * scale * scale), 0, 12), slow = follow(fast, 12, 25), long = follow(fast, 0, 140), even = follow(average(fast, 5), 4, 80);
    const shape = Float32Array.from(fast, (_, i) => {
      const loud = toDb(even[i]) - .691 - reference;
      if (loud < -40) return -3;
      const press = loud > -3 ? -(loud + 3) * .55 : loud > -18 ? -(loud + 3) * .3 : 4.5 + (loud + 18) * .3;
      const attack = clamp((toDb(fast[i]) - toDb(slow[i]) - 1) * .6, 0, 4), tail = clamp((toDb(long[i]) - toDb(fast[i]) - 4) * .5, 0, 9);
      return press + attack - tail * (.35 + .65 * speaking[i]);
    });
    const smooth = average(shape, 3);
    for (const c of shots) { apply(c, smooth); for (let i = 0; i < length; i++) c[i] = Math.tanh(c[i] * 1.5) / 1.5; }
    const second = reference - shotLoudness(weighted(shots));
    for (const c of shots) for (let i = 0; i < length; i++) c[i] *= gainOf(second);
    shotsGain = first + second;
    const place = Float32Array.from(speaking, (a, i) => given.shots + target.shots + (target.shotsUnder - target.shots) * a + HIT * struck[i]);
    // The push in the chest: the narration has nothing down there.
    if (hits.length) for (const c of shots) lower(c, bassPart(c), struck.map(v => v * PUSH));
    // First a hollow in the band of the consonants, the low push and the air stay.
    const held = Float32Array.from(consonants, (p, i) => Math.max(p, around[i] * .1)), distance = clear(target.clearOfShots, given.shots), closeness = clear(target.clearOfBurst, given.shots);
    for (const c of shots) apply(c, place);
    const sharp = power(shots, ...CONSONANTS), slowly = average(sharp, 160), quickly = average(sharp, 60);
    const guard = average(follow(Float32Array.from(slowly, (v, i) => speaking[i] * clamp(toDb(held[i]) - distance - toDb(Math.max(v, quickly[i] / 2)), -20, 0)), 40, 12), 9);
    // The first milliseconds of every shot come through: too short to hide a word, enough to be felt.
    const strike = Float32Array.from(fast, (v, i) => clamp((toDb(v) - toDb(slow[i]) - 1) / 4, 0, 1));
    for (let i = 0; i < frames; i++) guard[i] *= 1 - .35 * strike[i];
    const softened = average(guard, 3);
    for (const c of shots) lower(c, speechBand(c), softened);
    // A long burst is a wall of noise, there the whole track gives way as well.
    const wall = average(weighted(shots), 120);
    const yielding = average(follow(Float32Array.from(wall, (p, i) => speaking[i] * clamp(toDb(Math.max(body[i], carried[i] * .16)) - closeness - toDb(p), -10, 0)), 60, 10), 9);
    for (let i = 0; i < frames; i++) yielding[i] *= 1 - Math.max(.4 * strike[i], .6 * struck[i]);
    for (const c of shots) apply(c, average(yielding, 3));
  }

  // ---- music
  const music = fitted(volume.music > 0 ? tune : null, length);
  let musicGain = 0;
  if (!silent(music)) {
    const played = weighted(music);
    musicGain = reference - gatedLoudness(played);
    const scale = gainOf(musicGain);
    // Middle and side: the narration stands in the middle, so the tune may be wider, but its bass stays in one point.
    const [middle, side] = music, edge = Math.exp(-2 * Math.PI * 250 / RATE);
    let low = 0;
    for (let i = 0; i < length; i++) { const m = (middle[i] + side[i]) * .5 * scale, s = (middle[i] - side[i]) * .5 * scale; low = s + (low - s) * edge; middle[i] = m; side[i] = (s - low) * 1.35; }
    run(middle, design('high', 32, .7));
    // Every shot pushes the tune down for a moment: 8 ms ahead, 30 ms held, back in 110.
    const blow = hasShots ? follow(average(highest(Float32Array.from(power(shots), p => clamp((toDb(p) - reference + 9) / 9, 0, 1)), 30, 8), 7), 0, 110) : new Float32Array(frames);
    const place = Float32Array.from(speaking, (a, i) => given.music + target.musicOpen + (target.music - target.musicOpen) * a - blow[i] * 4 + RISE * after[i] * (1 - .6 * a));
    const band = average(power([middle, side], ...CONSONANTS), 60);
    const guard = follow(Float32Array.from(band, (p, i) => speaking[i] * (-2 + clamp(toDb(consonants[i]) - clear(target.clearOfMusic, given.music) - toDb(2 * p) - place[i] + 2, -16, 0))), 120, 25);
    const smooth = average(guard, 25);
    // A loud kick under a quiet end of a word: the whole tune gives way a little more.
    const whole = average(played.map(v => v * scale * scale), 60);
    const under = average(follow(Float32Array.from(whole, (p, i) => speaking[i] * clamp(toDb(Math.max(body[i], carried[i] * .16)) - clear(target.clearOfBeat, given.music) - toDb(p) - place[i], -8, 0)), 120, 15), 15);
    for (let i = 0; i < frames; i++) place[i] += under[i];
    lower(middle, speechBand(middle), smooth); lower(side, speechBand(side), smooth.map(v => v * .6));
    // The push of the shot against the kick drum.
    if (hasShots) lower(middle, bassPart(middle), blow.map(v => v * -5));
    apply(middle, place); apply(side, place);
    for (let i = 0; i < length; i++) { const m = middle[i], s = side[i]; middle[i] = m + s; side[i] = m - s; }
  }

  const { most, average: usual, curve } = makeRoom(voice, [shots, music], ceiling);
  const mix: [Float32Array, Float32Array] = [new Float32Array(length), new Float32Array(length)];
  for (const c of [0, 1] as const) for (let i = 0; i < length; i++) mix[c][i] = voice[c][i] + shots[c][i] + music[c][i];
  return { mix, voice, shots, music, gains: { voice: voiceGain, shots: shotsGain, music: musicGain }, limited: { most, average: usual, voice: voiceLimited, curve } };
}

// ---------------------------------------------------------------- proof
export type WordClarity = { /** Voice against everything else, 1 to 4 kHz, in decibels. */ clear: number; /** The same over all frequencies, K-weighted. */ over: number };
export type Report = { loudness: number; peak: number; voice: number; shots: number; music: number; words: WordClarity[] };
/** What a listener gets, in numbers. `rest` is everything that is not the narration. */
export function clarity(voice: Stereo, rest: Stereo, words: readonly Span[]): WordClarity[] {
  const curves = [power(voice, ...CONSONANTS), power(rest, ...CONSONANTS), weighted(voice), weighted(rest)].map(sums);
  return words.map(({ start, end }) => {
    const from = Math.max(0, Math.floor(start * 1000)), to = Math.min(curves[0].length - 1, Math.max(from + 1, Math.ceil(end * 1000)));
    const [a, b, c, d] = curves.map(s => toDb((s[to] - s[from]) / (to - from)));
    return { clear: a - b, over: c - d };
  });
}
export function measure(result: Pick<MixResult, 'mix' | 'voice' | 'shots' | 'music'>, words: readonly Span[]): Report {
  const rest = [0, 1].map(c => Float32Array.from(result.shots[c], (v, i) => v + result.music[c][i])) as unknown as Stereo;
  return { loudness: loudness(result.mix), peak: truePeak(result.mix), voice: loudness(result.voice), shots: loudness(result.shots), music: loudness(result.music), words: clarity(result.voice, rest, words) };
}
