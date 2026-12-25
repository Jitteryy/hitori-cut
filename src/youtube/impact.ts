import { createEar, HOP, LEVEL, RATE, soft, type Made } from './mix';

/*
 * A kill has to be louder than the talk around it, or eleven minutes sound like one long sentence. How loud a hit gets is not a gain that somebody
 * guessed: what already sounds in that moment (voice, shots, music, the sounds of the effects) is known, and only what is missing is added.
 * So the sounds of the picture and the ones of the music never pile up either: together they are as loud as the moment is large.
 */

export type Hit = { at: number; /** 0..1, how large the moment is. */ power: number };
/** Loudness units over the ordinary voice, for .4 s: the smallest and the largest moment. */
export const OVER = { least: 3.2, most: 5.6 } as const;
/** Seconds that are heard as one hit, and how early a sound may begin and still belong to it. */
const WIDE = .4, EARLY = .06;
/** How far the sounds of the effects are moved, at the most. What is still missing comes from below, where no word is hidden. */
const MOVED = { down: .4, up: 1.5 } as const;

/** What a phrase gets, in decibels: a kill is shouted, a quiet stretch is told. Its place in the film says which one it is. */
export const STRESS = { kill: 2.2, near: .3, calm: -1.4 } as const;
export function stressOf(line: { at: number; seconds: number }, kills: readonly number[]): number {
  const end = line.at + line.seconds;
  if (kills.some(k => k > line.at - .6 && k < Math.min(end - .2, line.at + .5))) return STRESS.kill;
  return kills.some(k => k > line.at - 5 && k < end + 4) ? STRESS.near : STRESS.calm;
}

const noise = (seed: number) => () => { seed = Math.imul(seed ^ seed >>> 15, 0x2C1B3C6D) + 0x6D2B79F5 | 0; return ((seed ^ seed >>> 13) >>> 0) / 2147483648 - 1; };
const THUMPS = [62, 55, 70, 58, 66];
const made = new Map<number, Made>();
/** A blow from below: deep enough to be felt, with overtones for a phone, and nearly nothing where consonants live. No two after each other are the same. */
export function thump(turn: number): Made {
  const n = turn % THUMPS.length, known = made.get(n);
  if (known) return known;
  const next = noise(n + 21), length = Math.round(.6 * RATE), sound = new Float32Array(length), base = THUMPS[n];
  let deep = 0, body = 0, air = 0, high = 0;
  for (let i = 0; i < length; i++) {
    const t = i / RATE, f = base * (1 + 1.7 * Math.exp(-t / .026));
    deep += 2 * Math.PI * f / RATE; body += 2 * Math.PI * (base * 3.1) * (1 + .5 * Math.exp(-t / .02)) / RATE; air += .05 * (next() - air);
    const v = Math.tanh(2.4 * (Math.sin(deep) * Math.exp(-t / .17) + .5 * Math.sin(2 * deep) * Math.exp(-t / .12))) + .5 * Math.sin(body) * Math.exp(-t / .075) + 1.1 * air * Math.exp(-t / .045);
    sound[i] = v * Math.min(1, t / .0015) * soft((length - 1 - i) / (.18 * RATE)); high = Math.max(high, Math.abs(sound[i]));
  }
  for (let i = 0; i < length; i++) sound[i] *= .55 / high;
  const done = { sound, lead: 0 }; made.set(n, done); return done;
}

export type Placed = { sound: Float32Array; /** Sample of the film where it begins. */ start: number; /** The moment it belongs to. */ at: number; gain: number };
const heard = new WeakMap<Float32Array, Float32Array>();
/** Loudness power of a sound in every hop, for both channels. */
function powerOf(sound: Float32Array): Float32Array {
  let power = heard.get(sound);
  if (!power) { const ear = createEar(sound.length), own = sound as Float32Array<ArrayBuffer>; ear.hear([own, own]); heard.set(sound, power = ear.heard().power); }
  return power;
}
/** What laid sounds bring to every hop of the film. */
export function powerOfAll(all: readonly Placed[], hops: number): Float32Array {
  const out = new Float32Array(hops);
  for (const { sound, start, gain } of all) { const power = powerOf(sound), first = Math.round(start / HOP); for (let i = Math.max(0, -first); i < power.length && first + i < hops; i++) out[first + i] += power[i] * gain * gain; }
  return out;
}
/**
 * Brings every hit to its loudness. `under`: loudness power of everything else in every hop, voice included. The sounds of the effects that belong to
 * a hit are moved a little, a blow brings the rest. Hits that follow each other at once share what is there.
 */
export function landHits(hits: readonly Hit[], cues: readonly Placed[], under: ArrayLike<number>): Placed[] {
  const out = cues.map(c => ({ ...c })), hops = under.length, wide = Math.round(WIDE * RATE / HOP), blows: Placed[] = [];
  const mean = (power: ArrayLike<number>, from: number) => { let sum = 0; for (let i = Math.max(0, from); i < Math.min(hops, from + wide); i++) sum += power[i]; return sum / wide; };
  [...hits].sort((a, b) => a.at - b.at).forEach(({ at, power }, turn) => {
    const first = Math.round(at * RATE / HOP), wanted = 10 ** ((LEVEL.speech + OVER.least + (OVER.most - OVER.least) * Math.min(1, Math.max(0, power)) + .691) / 10);
    const own = out.filter(c => c.at > at - EARLY && c.at < at + .3 && c.start > (at - .2) * RATE), effects = mean(powerOfAll(own, Math.min(hops, first + wide + 1)), first), before = mean(powerOfAll(blows, Math.min(hops, first + wide + 1)), first);
    // However loud somebody shouts there, a hit is still felt.
    const rest = Math.max(wanted - mean(under, first) - before, wanted * .3), move = effects ? Math.min(MOVED.up, Math.max(MOVED.down, Math.sqrt(rest * .6 / effects))) : 1;
    for (const c of own) c.gain *= move;
    const { sound } = thump(turn), blow = mean(powerOf(sound), 0), missing = rest - effects * move * move;
    if (missing > 0) blows.push({ sound, start: Math.round(at * RATE), at, gain: Math.min(1.35, Math.sqrt(missing / blow)) });
  });
  return [...out, ...blows];
}
