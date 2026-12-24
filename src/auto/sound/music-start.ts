/**
 * Where a tune should start under a reel, so that it begins with energy, something strong falls on the first kill,
 * and it ends on a beat. Works on any decoded song; nothing here knows a particular track.
 */
export type Stereo = readonly [Float32Array, Float32Array];
/** A moment of the reel that deserves a hit in the music. Kills weigh 1, cuts about .3. */
export type Mark = { time: number; weight: number };

/** What is known about one song. Small enough to be kept next to it: a few numbers per beat. */
export type MusicMap = {
  duration: number; bpm: number; /** 0..1, how regular the beat is. */ steady: number;
  /** Seconds of every beat, and what happens on it: loudness and kick together 0..1, a jump up in energy, singing or speech. */
  beats: number[]; drive: number[]; rise: number[]; words: number[];
  /** Which beats begin a bar: index % 4 === bar. */
  bar: number;
  /** Strongest attacks, seconds and 0..1. */
  hits: { time: number; power: number }[];
};
export type MusicPlan = {
  /** Second of the song that sounds at the start of the reel. */
  start: number;
  /** The last beat inside the reel. After it the music rings out until the end. */
  lastBeat: number;
  /** Kills and cuts with a hit of the music on them, and the distance in seconds (plus: the music is later). */
  onHits: { time: number; off: number; power: number }[];
  /** Second of the reel where the song jumps up in energy, when there is one. */
  drop: number | null;
  score: number;
};

const FRAME = .005, clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const db = (power: number) => 10 * Math.log10(power + 1e-12);
function quantile(values: ArrayLike<number>, q: number): number {
  const sorted = Float64Array.from(values).sort();
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0;
}

type Filter = { b0: number; b1: number; b2: number; a1: number; a2: number; x1: number; x2: number; y1: number; y2: number };
function filter(kind: 'low' | 'high', frequency: number, rate: number): Filter {
  const w = 2 * Math.PI * Math.min(frequency, rate * .45) / rate, c = Math.cos(w), alpha = Math.sin(w) * Math.SQRT1_2, a0 = 1 + alpha;
  const b1 = kind === 'low' ? 1 - c : -(1 + c), b0 = Math.abs(b1) / 2;
  return { b0: b0 / a0, b1: b1 / a0, b2: b0 / a0, a1: -2 * c / a0, a2: (1 - alpha) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
}
/** Power of the filtered sound in every frame. */
function bandPower(mono: Float32Array, rate: number, frames: number, low: number, high: number): Float64Array {
  const chain = [...(low ? [filter('high', low, rate)] : []), ...(high ? [filter('low', high, rate)] : [])], out = new Float64Array(frames), size = rate * FRAME;
  if (!chain.length) throw new Error('A band needs at least one edge.');
  const [f, g] = chain;
  for (let i = 0; i < frames; i++) {
    const from = Math.round(i * size), to = Math.min(mono.length, Math.round((i + 1) * size));
    let sum = 0;
    for (let n = from; n < to; n++) {
      const x = mono[n];
      let y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
      f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = y;
      if (g) {
        const z = g.b0 * y + g.b1 * g.x1 + g.b2 * g.x2 - g.a1 * g.y1 - g.a2 * g.y2;
        g.x2 = g.x1; g.x1 = y; g.y2 = g.y1; g.y1 = z; y = z;
      }
      sum += y * y;
    }
    out[i] = sum / Math.max(1, to - from);
  }
  return out;
}
/** How suddenly the band gets louder at each frame: 20 ms after against 20 ms before. Quiet sounds hardly count. */
function attacks(power: Float64Array): Float32Array {
  const n = power.length, loud = db(quantile(power, .95)), out = new Float32Array(n);
  for (let i = 4; i < n - 4; i++) {
    const after = (power[i] + power[i + 1] + power[i + 2] + power[i + 3]) / 4, before = (power[i - 1] + power[i - 2] + power[i - 3] + power[i - 4]) / 4;
    const level = db(after), rise = level - db(before + after * 1e-3);
    if (rise > 1.5) out[i] = clamp01(rise / 15) * clamp01((level - loud + 20) / 20);
  }
  return out;
}

/** The repeating step of the beat in frames. Long distances make it exact. */
function findPeriod(onset: Float32Array): { period: number; steady: number } {
  const n = onset.length, mean = onset.reduce((a, b) => a + b, 0) / n, x = Float32Array.from(onset, v => v - mean);
  const match = (lag: number) => { let sum = 0; for (let i = lag; i < n; i++) sum += x[i] * x[i - lag]; return sum / (n - lag); };
  const zero = match(0) || 1, from = Math.round(60 / 200 / FRAME), to = Math.min(Math.round(1 / FRAME), n >> 2);
  const table = new Float64Array(4 * to + 8);
  for (let lag = from - 2; lag < table.length && lag < n / 2; lag++) table[lag] = match(lag) / zero;
  // Drums are never placed exactly on a frame: the neighbours belong to the same peak.
  const at = (lag: number) => Math.max(table[lag - 1] ?? 0, table[lag] ?? 0, table[lag + 1] ?? 0);
  let best = from, top = -9;
  for (let lag = from; lag <= to; lag++) {
    const bpm = 60 / (lag * FRAME), usual = Math.exp(-.5 * (Math.log2(bpm / 125) / .7) ** 2);
    const score = (at(lag) + .6 * at(2 * lag) + .5 * at(4 * lag)) * usual;
    if (score > top) { top = score; best = lag; }
  }
  let period = best;
  for (let times = 2; times * period < n / 3 && times <= 64; times *= 2) {
    const centre = Math.round(times * period);
    let lag = centre, high = -9;
    for (let l = centre - 2; l <= centre + 2; l++) { const v = match(l); if (v > high) { high = v; lag = l; } }
    const a = match(lag - 1), c = match(lag + 1), bend = a - 2 * high + c;
    period = (lag + (bend < 0 ? .5 * (a - c) / bend : 0)) / times;
  }
  return { period, steady: clamp01(at(best) * 1.6) };
}
/** Beats that follow the attacks and keep the step (the usual dynamic programming of beat trackers). */
function followBeats(onset: Float32Array, period: number): number[] {
  const n = onset.length, total = new Float32Array(n), before = new Int32Array(n).fill(-1), near = Math.round(period * .6), far = Math.round(period * 1.6), tight = 60;
  const cost = Float32Array.from({ length: far + 1 }, (_, d) => d < near ? 0 : -tight * Math.log(d / period) ** 2);
  for (let i = 0; i < n; i++) {
    let top = 0, from = -1;
    for (let d = near; d <= far && d <= i; d++) { const v = total[i - d] + cost[d]; if (v > top) { top = v; from = i - d; } }
    total[i] = onset[i] + top * .999; before[i] = from;
  }
  let i = n - 1;
  for (let k = Math.max(0, n - Math.round(period * 1.5)); k < n; k++) if (total[k] > total[i]) i = k;
  const beats: number[] = [];
  for (; i >= 0; i = before[i]) beats.push(i);
  return beats.reverse();
}

export function mapMusic([left, right]: Stereo, rate: number): MusicMap {
  const length = left.length, duration = length / rate, frames = Math.floor(duration / FRAME);
  if (frames < 400) throw new Error('Музыка слишком короткая, нужно хотя бы две секунды.');
  const mono = new Float32Array(length);
  for (let i = 0; i < length; i++) mono[i] = (left[i] + right[i]) / 2;
  const kick = bandPower(mono, rate, frames, 30, 140), body = bandPower(mono, rate, frames, 140, 0), top = bandPower(mono, rate, frames, 5000, 0);
  const speech = [[350, 900], [900, 2000], [2000, 4500]].map(([low, high]) => bandPower(mono, rate, frames, low, high));
  const kicks = attacks(kick), snaps = attacks(body), hats = attacks(top);
  const onset = Float32Array.from(kicks, (v, i) => .55 * v + .3 * snaps[i] + .15 * hats[i]);
  const { period, steady } = findPeriod(onset), found = followBeats(onset, period), beats = found.map(i => i * FRAME), count = beats.length;
  const near = (curve: Float32Array, centre: number, reach: number) => { let high = 0; for (let k = Math.max(0, centre - reach); k <= centre + reach && k < curve.length; k++) high = Math.max(high, curve[k]); return high; };

  const loud = new Float64Array(count), pulse = new Float64Array(count);
  for (let b = 0; b < count; b++) {
    const from = found[b], to = Math.min(frames, b + 1 < count ? found[b + 1] : from + Math.round(period));
    let sum = 0;
    for (let i = from; i < to; i++) sum += kick[i] * .5 + body[i];
    loud[b] = db(sum / Math.max(1, to - from)); pulse[b] = near(kicks, from, 6);
  }
  const full = quantile(loud, .8);
  const around = (values: ArrayLike<number>, from: number, to: number) => { let sum = 0, n = 0; for (let i = Math.max(0, from); i < Math.min(count, to); i++) { sum += values[i]; n++; } return n ? sum / n : 0; };
  const strongPulse = quantile(pulse, .8) || 1;
  const drive = Array.from(loud, (v, b) => .55 * clamp01(1 + (v - full) / 10) + .45 * clamp01(around(pulse, b - 1, b + 3) / strongPulse));
  // A drop: from this very beat on the song stays full, and just before it was not. A few kicks of a build-up do not count, they stop again.
  const own = Array.from(loud, (v, b) => .6 * clamp01(1 + (v - full) / 10) + .4 * clamp01(pulse[b] / strongPulse));
  // With a kick on every second beat the beats between them are full as well.
  const kept = own.map((v, b) => Math.max(v, v + .4 * (clamp01((pulse[b + 1] ?? 0) / strongPulse) - clamp01(pulse[b] / strongPulse))));
  const rise = own.map((v, b) => b < 4 || b + 7 > count ? 0 : clamp01((Math.min(v, ...kept.slice(b + 1, b + 7)) - .5 * around(own, b - 4, b) - .5 * own[b - 1]) * 2.2));

  // A loop comes back a bar, two, four or eight bars later. Singing and speech do not: what never returns is counted as words.
  const SLICES = 6, shape = Array.from({ length: count }, (_, b) => {
    const from = found[b], step = (b + 1 < count ? found[b + 1] - from : period) / SLICES, out: number[] = [];
    for (const band of speech) for (let s = 0; s < SLICES; s++) {
      let sum = 1e-9;
      const start = Math.round(from + s * step), end = Math.max(start + 1, Math.round(from + (s + 1) * step));
      for (let i = start; i < end && i < frames; i++) sum += band[i];
      out.push(db(sum / (end - start)));
    }
    return out;
  });
  const unlike = shape.map((own, b) => {
    let least = 99;
    for (const step of [4, 8, 16, 32]) for (const other of [shape[b - step], shape[b + step]]) if (other) least = Math.min(least, own.reduce((sum, v, i) => sum + Math.min(12, Math.abs(v - other[i])), 0) / own.length);
    return least === 99 ? 0 : least;
  });
  const words = unlike.map((_, b) => clamp01((around(unlike, b - 1, b + 2) - 2.2) / 3));

  // The bar begins where the sections change and where the kick is strongest.
  const votes = [0, 0, 0, 0];
  for (let b = 0; b < count; b++) votes[b % 4] += 6 * rise[b] ** 2 + .15 * pulse[b];
  const bar = votes.indexOf(Math.max(...votes));

  const hits: MusicMap['hits'] = [];
  for (let i = 3; i < frames - 3; i++) {
    const v = onset[i];
    if (v < .18 || v < onset[i - 1] || v < onset[i + 1] || v < near(onset, i, 8)) continue;
    if (hits.length && i * FRAME - hits[hits.length - 1].time < .06) continue;
    hits.push({ time: i * FRAME, power: v });
  }
  const strong = quantile(hits.map(h => h.power), .9) || 1;
  for (const h of hits) h.power = clamp01(h.power / strong);
  return { duration, bpm: 60 / (period * FRAME), steady, beats, drive, rise, words, bar, hits };
}

/** A hit this far from a kill is still felt as one with it. Late is forgiven more than early. */
const CLOSE = .035;
function hitAt(map: MusicMap, time: number): { power: number; off: number } {
  const { hits } = map;
  let low = 0, high = hits.length;
  while (low < high) { const mid = (low + high) >> 1; if (hits[mid].time < time - .09) low = mid + 1; else high = mid; }
  let best = { power: 0, off: 0 };
  for (let i = low; i < hits.length && hits[i].time < time + .11; i++) {
    const off = hits[i].time - time, power = hits[i].power * Math.exp(-.5 * ((off - .008) / CLOSE) ** 2);
    if (power > best.power) best = { power, off };
  }
  return best;
}
const beatAt = (map: MusicMap, time: number) => { let low = 0, high = map.beats.length; while (low < high) { const mid = (low + high) >> 1; if (map.beats[mid] <= time) low = mid + 1; else high = mid; } return low - 1; };

/** The first kill may wait for the drop this long; after that a quiet beginning loses the viewer. */
const LONGEST_BUILD = 4.5;

export function scoreStart(map: MusicMap, start: number, length: number, marks: readonly Mark[]): Omit<MusicPlan, 'start'> {
  const { beats, drive, rise, words, bar } = map, from = Math.max(0, beatAt(map, start + .03)), end = start + length;
  const step = 60 / map.bpm;
  let sum = 0, talk = 0, n = 0, open = 0, opened = 0, close = 0, closed = 0, biggest = -1, holes = 0;
  for (let b = from; b < beats.length && beats[b] < end; b++) {
    const at = beats[b] - start;
    sum += drive[b]; talk += words[b]; n++;
    if (at < 1.6) { open += drive[b]; opened++; }
    if (at > length - 3) { close += drive[b]; closed++; }
    if (drive[b] < .55) holes++;
    if (at > .2 && at < length - 4 && rise[b] > .25 && (biggest < 0 || rise[b] > rise[biggest] + .02)) biggest = b;
  }
  const fullness = n ? sum / n : 0;
  const drop = biggest >= 0 ? beats[biggest] - start : null, first = marks.find(m => m.weight >= .5);
  // A drop is worth the most on the first kill, a little on any other mark, and it hurts when it comes at a random moment.
  let onDrop = 0;
  if (drop !== null) for (const m of marks) {
    const off = Math.abs(drop - m.time);
    if (off < .1) onDrop = Math.max(onDrop, rise[biggest] * Math.exp(-.5 * (off / CLOSE) ** 2) * (m === first && m.time <= LONGEST_BUILD ? 1 : .5 * m.weight));
  }
  const onHits: MusicPlan['onHits'] = [];
  let hit = 0, weights = 0;
  for (const m of marks) {
    const { power, off } = hitAt(map, start + m.time), weight = m.weight * (m === first ? 2.5 : 1);
    hit += power * weight; weights += weight;
    if (power > .35) onHits.push({ time: m.time, off, power });
  }
  let last = beatAt(map, end - .14);
  // A bar line closes better than any beat, if there is one near the end.
  for (let b = last; b > last - 2 && b > 0; b--) if (b % 4 === bar && end - beats[b] < Math.max(.5, step * 1.2)) { last = b; break; }
  const ring = last >= 0 ? end - beats[last] : length, ending = ring > .14 && ring < .5 ? 1 : ring < .9 ? .5 : 0;
  const onBeat = hitAt(map, start + .01).power, atBeat = Math.abs(beats[from] - start) < .04;
  const score = 1.1 * fullness + .6 * (opened ? open / opened : 0) + .4 * (closed ? close / closed : 0) + 1 * (weights ? hit / weights : 0) + 1.5 * onDrop
    + .3 * onBeat + (atBeat ? .4 * rise[from] + (from % 4 === bar ? .1 : 0) : 0) + .15 * ending - .7 * (n ? talk / n : 0) - .5 * (n ? holes / n : 0);
  // A short song is repeated by whole bars, its beat simply goes on.
  const final = last < 0 ? end : end > map.duration ? beats[last] + Math.floor((end - .14 - beats[last]) / step) * step : beats[last];
  return { lastBeat: Math.max(0, final - start), onHits, drop, score };
}

/** Tries every beat, and every start that puts a strong hit exactly on one of the first marks. */
export function chooseStart(map: MusicMap, length: number, marks: readonly Mark[] = []): MusicPlan {
  const room = map.duration - length, sorted = [...marks].filter(m => m.time >= 0 && m.time < length).sort((a, b) => a.time - b.time);
  const starts = new Set<number>([0]), add = (s: number) => { if (s >= 0 && s <= room) starts.add(Math.round(s * 1000) / 1000); };
  // Ten milliseconds before the beat, so that a short fade-in does not eat the attack.
  for (const b of map.beats) add(b - .01);
  const anchors = [...sorted.filter(m => m.weight >= .5).slice(0, 3), ...sorted.filter(m => m.weight < .5).slice(0, 2)];
  for (const m of anchors) for (const h of map.hits) if (h.power > .6) add(h.time - m.time);
  for (const m of anchors) for (const [b, r] of map.rise.entries()) if (r > .25) add(map.beats[b] - m.time);
  let best: MusicPlan | null = null;
  for (const start of starts) {
    const plan = { start, ...scoreStart(map, start, length, sorted) };
    if (!best || plan.score > best.score + 1e-9 || Math.abs(plan.score - best.score) <= 1e-9 && start < best.start) best = plan;
  }
  return best!;
}

/**
 * The piece of the song on the time line of the reel. A song that is too short goes on from an earlier bar.
 * The end rings out after the last beat instead of being cut in the middle.
 */
export function placeMusic([left, right]: Stereo, rate: number, map: MusicMap, plan: Pick<MusicPlan, 'start' | 'lastBeat'>, length: number): [Float32Array, Float32Array] {
  const n = Math.round(length * rate), out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  const joint = Math.round(.012 * rate), begin = Math.round(plan.start * rate), step = 60 / map.bpm;
  // Where to jump back: whole bars, so that the beat goes on.
  const back = Math.max(1, Math.round(Math.max(1, Math.floor((map.duration - plan.start - .1) / (4 * step))) * 4 * step * rate));
  const tail = Math.round((map.duration - .05) * rate) - begin;
  for (let i = 0; i < n; i++) {
    const turns = i < tail ? 0 : 1 + Math.floor((i - tail) / back), at = begin + i - turns * back;
    if (at < 0 || at >= left.length) continue;
    let l = left[at], r = right[at];
    const since = turns ? (i - tail) % back : joint;
    if (since < joint && at + back < left.length) { const k = since / joint; l = l * k + left[at + back] * (1 - k); r = r * k + right[at + back] * (1 - k); }
    out[0][i] = l; out[1][i] = r;
  }
  const rise = Math.round(.006 * rate), last = Math.min(n - Math.round(.1 * rate), Math.round(plan.lastBeat * rate)), hold = Math.min(Math.round(.07 * rate), Math.max(0, n - last >> 2)), fall = Math.max(1, n - last - hold);
  for (const c of out) {
    for (let i = 0; i < rise && i < n; i++) c[i] *= .5 - .5 * Math.cos(Math.PI * i / rise);
    for (let i = Math.max(0, last + hold); i < n; i++) { const k = (i - last - hold) / fall; c[i] *= Math.exp(-3.5 * k) * (1 - k); }
  }
  return out;
}
