import type { Effect } from './effects';

/**
 * Short sounds for the montage effects, made in code: nothing is loaded and nobody has rights to them. 48 kHz, one channel.
 * Tones are sums of partials far below half of the rate and noise goes through a filter, so nothing folds back; every sound begins and ends at zero.
 */
export type EffectSound = 'boom' | 'slam' | 'riser' | 'whip' | 'ding' | 'scratch' | 'drop' | 'tick' | 'cash' | 'heartbeat' | 'rewind' | 'shutter' | 'pop' | 'up2' | 'up3' | 'up4' | 'up5';
export const EFFECT_SOUNDS: readonly EffectSound[] = ['boom', 'slam', 'riser', 'whip', 'ding', 'scratch', 'drop', 'tick', 'cash', 'heartbeat', 'rewind', 'shutter', 'pop', 'up2', 'up3', 'up4', 'up5'];
export type EffectCue = { kind: EffectSound; at: number; gain: number };
/** `lead`: samples before the moment the sound belongs to. A riser ends on it, a whip is loudest on it, the others begin on it. */
export type MadeSound = { sound: Float32Array<ArrayBuffer>; lead: number };

const RATE = 48_000, TURN = 2 * Math.PI;
const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const soft = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const noise = (seed: number) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2147483648 - 1; };
/** A filter whose frequency may move with every sample without clicking. Gives the low and the middle part. */
function filter() {
  let a = 0, b = 0;
  return (input: number, frequency: number, width: number): { low: number; band: number } => {
    const g = Math.tan(Math.PI * Math.min(frequency, 18_000) / RATE), k = 1 / width, x = 1 / (1 + g * (g + k)), v = input - b, band = x * a + g * x * v, low = b + g * x * a + g * g * x * v;
    a = 2 * band - a; b = 2 * low - b;
    return { low, band: band * k };
  };
}
/** A tone whose height may change: the angle is added up, so it never jumps. */
const tone = () => { let angle = 0; return (frequency: number) => Math.sin(angle += TURN * frequency / RATE); };
/** `attack` and `release` are the seconds in which the edges come from and go to zero. */
function make(seconds: number, lead: number, peak: number, attack: number, release: number, wave: (t: number) => number): MadeSound {
  const length = Math.round(seconds * RATE), sound = Float32Array.from({ length }, (_, i) => wave(i / RATE));
  let high = 0;
  for (let i = 0; i < length; i++) { sound[i] *= Math.min(1, i / (attack * RATE)) * soft((length - 1 - i) / (release * RATE)); high = Math.max(high, Math.abs(sound[i])); }
  for (let i = 0; i < length; i++) sound[i] *= peak / high;
  return { sound, lead: Math.round(lead * RATE) };
}
/** A struck bell: partials that are not multiples of each other, the high ones gone first. */
const bell = (base: number, decay: number) => { const partials = [[1, 1], [2.01, .42], [2.76, .5], [5.4, .22], [8.93, .08]].map(([ratio, level]) => ({ level, ratio, sing: tone() })); return (t: number) => t < 0 ? 0 : partials.reduce((sum, { level, ratio, sing }) => sum + sing(base * ratio) * level * Math.exp(-t * ratio ** .7 / decay), 0) * Math.min(1, t / .0015); };

/** One step of the meter: every further kill sounds higher. */
const up = (step: number) => () => { const base = 392 * 2 ** ([0, 4, 7, 12][step] / 12), body = tone(), fifth = tone(), edge = tone(); return make(.42, 0, .17, .0015, .12, t => (body(base * (1 - .06 * Math.exp(-t / .02))) + .5 * fifth(base * 1.5) + .22 * edge(base * 4) * Math.exp(-t / .03)) * Math.exp(-t / .12)); };

const MAKERS: Record<EffectSound, () => MadeSound> = {
  /** A tape that runs back: a chattering tone that climbs, and stops. */
  rewind() {
    const next = noise(17), air = filter(), voice = tone(), second = tone();
    return make(.5, .12, .2, .01, .05, t => { const s = t / .5, f = 240 + 1500 * soft(s * 1.15) ** 1.4, chatter = .55 + .45 * Math.sin(TURN * (17 + 16 * s) * t); return (voice(f) * .5 + second(f * 1.52) * .28 + air(next(), 900 + 2600 * s, 1.6).band * .8) * chatter * soft(s / .15) * soft((1 - s) / .2); });
  },
  /** A camera: two clicks and the weight of a picture that stands still. */
  shutter() {
    const next = noise(18), air = filter(), deep = tone();
    return make(.62, 0, .42, .001, .15, t => { const click = Math.exp(-t / .006) + (t >= .07 ? .8 * Math.exp(-(t - .07) / .009) : 0); return air(next(), 2700, 1.3).band * click * .9 + deep(44 + 90 * Math.exp(-t / .03)) * Math.exp(-t / .17); });
  },
  pop() { const body = tone(); return make(.13, 0, .16, .002, .04, t => body(250 + 620 * soft(t / .06)) * Math.exp(-t / .035)); },
  up2: up(0), up3: up(1), up4: up(2), up5: up(3),
  /** A deep fall with a dark breath of air: the largest moments. */
  boom() {
    const deep = tone(), body = tone(), knock = tone(), next = noise(11), air = filter();
    // A small speaker plays nothing below 150 Hz, so the hit also has a knock, overtones and air.
    return make(1.15, 0, .5, .0015, .25, t => { const f = 36 + 96 * Math.exp(-t / .05), low = deep(f) * Math.exp(-t / .28), warm = body(f * 2) * .4 * Math.exp(-t / .13); return Math.tanh(2.6 * (low + warm)) * .7 + knock(150 + 170 * Math.exp(-t / .02)) * .4 * Math.exp(-t / .055) + air(next(), 260 + 3200 * Math.exp(-t / .05), .7).low * .75 * Math.exp(-t / .15); });
  },
  /** A short heavy hit: something falls on a table. */
  slam() {
    const deep = tone(), knock = tone(), next = noise(12), air = filter();
    return make(.34, 0, .42, .0012, .08, t => deep(52 + 88 * Math.exp(-t / .022)) * Math.exp(-t / .075) + knock(330 - 200 * t) * .5 * Math.exp(-t / .03) + air(next(), 800 + 2000 * Math.exp(-t / .02), .8).band * 1.1 * Math.exp(-t / .03));
  },
  /** Tension that climbs and stops right on the hit. */
  riser() {
    const next = noise(13), air = filter(), voices = [1, 1.006, 1.5].map(ratio => ({ ratio, sing: tone() })), long = 1.4;
    return make(long, long, .2, .05, .014, t => { const s = t / long, f = 170 * 2 ** (2.2 * s * s), pulse = .82 + .18 * Math.sin(TURN * (5 + 9 * s) * t); return (air(next(), 280 + 4600 * s ** 2.4, 1.6).band * 1.25 + voices.reduce((sum, { ratio, sing }) => sum + sing(f * ratio), 0) * .1) * pulse * (.04 + s ** 2.3); });
  },
  /** Something flies past the ear in a quarter of a second. */
  whip() {
    const next = noise(14), first = filter(), second = filter(), long = .34, top = .15;
    return make(long, top, .24, .01, .05, t => { const s = t < top ? soft(t / top) : soft(1 - (t - top) / (long - top)), f = 420 + 3300 * s ** 1.6; return (first(next(), f, 1.5).band + second(next(), f * .45, 1.1).band * .5) * s ** 2.2; });
  },
  ding() { const strike = bell(1245, .3); return make(.95, 0, .16, .001, .2, strike); },
  /** A hand on a record: there, back, and still. */
  scratch() {
    const next = noise(15), first = filter(), partials = [1, 2, 3, 4, 5, 6].map(n => ({ n, sing: tone() }));
    return make(.42, 0, .22, .004, .05, t => {
      // Speed of the record under the needle: three pulls, each slower than the last.
      const pull = t < .12 ? Math.sin(Math.PI * t / .12) : t < .24 ? .8 * Math.sin(Math.PI * (t - .12) / .12) : .55 * Math.sin(Math.PI * (t - .24) / .18), f = 90 + 520 * Math.max(0, pull);
      return (partials.reduce((sum, { n, sing }) => sum + sing(f * n) / n, 0) * .34 + first(next(), 500 + 2600 * Math.max(0, pull), 1.8).band * .9) * Math.max(0, pull) ** .7;
    });
  },
  /** A tone that sinks and gives up. */
  drop() {
    const main = tone(), upper = tone(), third = tone();
    return make(.72, 0, .26, .008, .16, t => { const f = (90 + 400 * Math.exp(-t / .24)) * (1 + .02 * Math.sin(TURN * 7.5 * t)); return (main(f) + .3 * upper(f * 2) + .14 * third(f * 3)) * Math.exp(-t / .38); });
  },
  tick() { const body = tone(), edge = tone(); return make(.05, 0, .12, .0008, .02, t => body(1750) * Math.exp(-t / .008) + edge(3300) * .45 * Math.exp(-t / .004)); },
  /** A till: a rattle, the bell twice, the drawer. */
  cash() {
    const next = noise(16), air = filter(), first = bell(1865, .16), second = bell(2349, .3), drawer = tone();
    return make(.85, 0, .19, .001, .2, t => { const rattle = [0, .035, .07].reduce((sum, at) => sum + (t >= at ? Math.exp(-(t - at) / .008) : 0), 0); return air(next(), 3200, 2).band * rattle * .7 + first(t - .02) * .55 + second(t - .13) + (t > .1 ? drawer(120) * .5 * Math.exp(-(t - .1) / .05) * Math.min(1, (t - .1) / .004) : 0); });
  },
  /** Two beats: a strong one and a weaker answer. */
  heartbeat() {
    const strong = tone(), weak = tone(), beat = (sing: (f: number) => number, t: number, top: number) => t < 0 ? 0 : sing(44 + top * Math.exp(-t / .03)) * Math.min(1, t / .006) * Math.exp(-t / .07);
    return make(.62, 0, .4, .001, .12, t => beat(strong, t, 34) + beat(weak, t - .2, 24) * .72);
  },
};
const made = new Map<EffectSound, MadeSound>();
/** The same sound for the same name, made once. */
export function effectSound(kind: EffectSound): MadeSound { let sound = made.get(kind); if (!sound) made.set(kind, sound = MAKERS[kind]()); return sound; }

/** What is left of a sound while the narrator speaks. Deep ones may stay, the ones in the range of a voice nearly go. */
export const UNDER_SPEECH: Readonly<Record<EffectSound, number>> = { boom: .6, slam: .5, riser: .22, whip: .32, ding: .32, scratch: .3, drop: .22, tick: .4, cash: .28, heartbeat: .6, rewind: .24, shutter: .45, pop: .32, up2: .26, up3: .26, up4: .26, up5: .26 };
/** Two hits of one kind closer than this melt into noise. */
const CLOSE = .3;
/** At most this many sounds in the moment of one hit. */
const TOGETHER = 2;

/**
 * The sounds of a plan, in order. Every effect knows whether somebody speaks over it; with the phrases given, that is looked up again,
 * also for the time in which a sound is heard before its moment. Gains are relative to the level the sounds are made with.
 */
export function effectCues(effects: readonly Effect[], speech?: readonly { at: number; seconds: number }[]): EffectCue[] {
  const all: (EffectCue & { weight: number; talk: boolean; /** The words wait for it. */ first: boolean })[] = [], put = (e: Effect, kind: EffectSound, at: number, gain: number, weight = gain) => { if (at >= 0) all.push({ kind, at, gain, weight, talk: e.talk, first: e.kind === 'grey' && !!e.hard }); };
  for (const e of effects) switch (e.kind) {
    case 'punch':
      if (e.rise) put(e, 'riser', e.at, .9, 2);
      // An ordinary kill has a hit or only a rush of air, so ten of them do not sound like a machine.
      if (e.why !== 'word') { if (e.power >= .8) put(e, 'boom', e.at, .75 + .25 * e.power, 3); else if (e.why === 'plain' && e.power < .42) put(e, 'whip', e.at, .6, 1.5); else put(e, 'slam', e.at, .35 + .6 * e.power, 1.5); }
      break;
    case 'shake': if (!effects.some(o => o.kind === 'punch' && Math.abs(o.at - e.at) < .02)) put(e, 'slam', e.at, .5, 1.2); break;
    // The word lands three frames after the hit.
    case 'stamp': put(e, e.power >= .8 ? 'slam' : 'tick', e.at + .085, e.power >= .8 ? .5 : .8, .9); break;
    case 'whip': put(e, 'whip', e.cut, .9, 2); break;
    case 'close': put(e, 'slam', e.at, .7, 1.5); break;
    case 'combo': put(e, (['up2', 'up3', 'up4'] as const)[e.count - 2] ?? 'up5', e.at + .03, 1, 1.6); break;
    case 'replay': put(e, 'rewind', e.at + .1, 1, 2.5); break;
    case 'freeze': put(e, 'shutter', e.at, 1, 2.8); break;
    case 'wipe': put(e, 'whip', e.cut - .16, 1, 2); put(e, 'slam', e.cut - .02, .9, 2); break;
    case 'comic': put(e, 'pop', e.at + .02, 1, 1); break;
    case 'road': put(e, 'pop', e.at + .02, .8, 1); put(e, 'tick', e.at + .5, .8, .8); break;
    case 'bars': if (e.beat && e.seconds > 1.2) put(e, 'heartbeat', e.at + .75, .8, 1); break;
    case 'grey': if (e.sound) put(e, e.sound, e.at, 1, 3); break;
    case 'ring': put(e, 'tick', e.at + .02, .8, 1); put(e, 'tick', e.at + .3, 1, 1); break;
    case 'goal': if (e.count === e.goal) put(e, 'cash', e.at + .16, 1, 2.5); else if (e.count * 2 === e.goal) put(e, 'ding', e.at + .16, .7, 1.1); break;
    case 'sticker': if (e.what === 'crown') put(e, 'ding', e.at, .6, .8); else put(e, 'tick', e.at, .7, .4); break;
  }
  const kept: typeof all = [];
  for (const cue of all.sort((a, b) => b.weight - a.weight || a.at - b.at)) {
    if (kept.some(k => k.kind === cue.kind && cue.kind !== 'tick' && Math.abs(k.at - cue.at) < CLOSE) || kept.filter(k => k.kind !== 'riser' && cue.kind !== 'riser' && Math.abs(k.at - cue.at) < .25).length >= TOGETHER) continue;
    kept.push(cue);
  }
  return kept.sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind)).map(({ kind, at, gain, talk, first }) => {
    const { sound, lead } = effectSound(kind), from = at - lead / RATE, to = from + sound.length / RATE, spoken = !first && (speech ? speech.some(s => s.at < to && s.at + s.seconds > from) : talk);
    return { kind, at, gain: gain * (spoken ? UNDER_SPEECH[kind] : 1) };
  });
}
