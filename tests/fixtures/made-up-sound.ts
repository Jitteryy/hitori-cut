/** Made-up sounds for tests, the same every time: a rifle, a voice and a tune. No recording of anybody is in the repository. */
export const RATE = 48000;
/** Crack, body, push, room. */
export function rifle(seed: number, far = 0): [Float32Array, Float32Array] {
  let state = seed * 7919 + 1;
  const noise = () => { state = (Math.imul(state, 1664525) + 1013904223) | 0; return state / 2147483648; };
  const n = Math.round(.42 * RATE), out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  let low = 0, low2 = 0, body = 0, body2 = 0, room = [0, 0], phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, w = noise();
    low += (w - low) * .55; const crack = (w - low) * Math.exp(-t / .006) * (1 - far) * 1.3;
    body += (w - body) * .16; body2 += (body - body2) * .02; const mid = (body - body2) * Math.exp(-t / .028) * 2.2;
    phase += 2 * Math.PI * (62 + 120 * Math.exp(-t / .018)) / RATE; const push = Math.sin(phase) * Math.exp(-t / .05) * .8 * Math.min(1, t / .001);
    const click = t > .036 && t < .042 ? w * .12 : 0;
    for (const c of [0, 1] as const) { room[c] += (noise() - room[c]) * .12; out[c][i] = .55 * (crack + mid + push + click + room[c] * Math.exp(-t / .13) * (.45 + far) * Math.min(1, t / .01)); }
  }
  return out;
}
/** Bursts at plausible moments, near and far, 34 shots. */
export const BURSTS: [start: number, shots: number, step: number, level: number][] = [[.62, 5, .088, 1], [2.35, 3, .088, .8], [4.05, 7, .1, 1], [6.9, 2, .25, .5], [8.3, 6, .088, .9], [10.7, 1, 1, 1], [12.4, 5, .1, .45], [15.1, 4, .088, 1], [17.35, 1, 1, 1]];
export const SHOT_TIMES = BURSTS.flatMap(([at, count, step]) => Array.from({ length: count }, (_, i) => at + i * step));
export function shotTrack(seconds: number, gain = 1): [Float32Array, Float32Array] {
  const n = Math.round(seconds * RATE), out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  let k = 1;
  for (const [at, count, step, level] of BURSTS) for (let s = 0; s < count; s++) {
    const one = rifle(k++, level < .6 ? .5 : 0), from = Math.round((at + s * step) * RATE);
    for (const c of [0, 1] as const) for (let i = 0; i < one[c].length && from + i < n; i++) out[c][from + i] += one[c][i] * level * gain;
  }
  return out;
}
/** Buzz through two moving formants with a rhythm of syllables: speech enough for a meter. */
export function speech(seconds = 18.07, gain = 1): { sound: [Float32Array, Float32Array]; words: { start: number; end: number }[] } {
  const n = Math.round(seconds * RATE), x = new Float32Array(n), words: { start: number; end: number }[] = [];
  for (let at = .1; at + .32 < seconds; at += .36) words.push({ start: at, end: at + .3 });
  let phase = 0;
  for (const [w, { start, end }] of words.entries()) for (let i = Math.round(start * RATE); i < end * RATE; i++) {
    const t = i / RATE, f0 = 115 + 15 * Math.sin(w), envelope = Math.max(0, Math.sin(Math.PI * (t - start) / (end - start))) ** .6; let v = 0;
    phase += 2 * Math.PI * f0 / RATE;
    for (let h = 1; h < 32; h++) { const f = h * f0, one = 500 + 200 * Math.sin(w * 1.7), two = 1700 + 500 * Math.cos(w * 2.3); v += Math.sin(h * phase) * (1 / (1 + ((f - one) / 130) ** 2) + .55 / (1 + ((f - two) / 220) ** 2) + .03); }
    x[i] = Math.tanh(v * envelope * .45) * .5 * gain;
  }
  return { sound: [x, x.slice()], words };
}
/** Kick on every beat, hats and a chord. Quiet until the drop. */
export function song(seconds: number, bpm: number, drop: number, gain = 1): [Float32Array, Float32Array] {
  const n = Math.round(seconds * RATE), out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)], beat = 60 / bpm;
  let seed = 5;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, full = t >= drop - 1e-6, u = t % beat, h = t % (beat / 2);
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const kick = full ? Math.sin(2 * Math.PI * (48 * u + 6 * (1 - Math.exp(-u / .03)))) * Math.exp(-u / .12) * .8 : 0, hat = seed / 2147483648 * Math.exp(-h / .02) * (full ? .3 : .04);
    const chord = [220, 277, 330, 1760, 2640].reduce((s, f) => s + Math.sin(2 * Math.PI * f * t), 0) * (full ? .06 : .03);
    out[0][i] = gain * (kick + hat + chord); out[1][i] = gain * (kick - hat * .5 + chord * .8);
  }
  return out;
}
