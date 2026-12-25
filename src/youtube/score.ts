import type { MusicMap } from '../auto/sound/music-start';
import { gain, HOP, LOOP_FADE, RATE, soft } from './mix';

/*
 * The music of a film goes with the film: a quiet stretch has it low and dark, before a fight it swells, on a large moment its strongest
 * bar begins, and another match gets another tune or another part of the same one. Plain arithmetic on what was heard once; nothing is decoded here.
 */

/** Seconds of the finished film. */
export type Story = { seconds: number; /** Where another match begins. */ starts: readonly number[]; kills: readonly number[]; /** The largest moments, `power` 0..1. */ tops: readonly { at: number; power: number }[]; /** Where the greeting begins when something was shown before it. */ hello?: number; /** Second looks and held pictures: the film stops there, and so does the music. */ stops?: readonly { from: number; to: number }[] };
export type Bar = { at: number; /** How much happens in the eight bars from here on, 0..1. */ drive: number; /** How suddenly it begins, 0..1. */ rise: number };
/** A tune as it is used: it goes round from `to` to `from`, both of its own seconds. Without a steady beat there are no bars. */
export type Song = { from: number; to: number; beat: number; bars: readonly Bar[]; /** Breaks in which the tune itself is silent: it is left on the bar before one and entered on the bar behind it. */ breaks: readonly { from: number; to: number }[] };
/** A stretch of a tune at its place in the film. */
export type Piece = { song: number; at: number; from: number; seconds: number; fadeIn: number; fadeOut: number };

const LOOP = LOOP_FADE / RATE;
/** A part of a film without another match that is longer than this gets another tune in between, but never so near to a kill. */
const LONG = 170, AWAY = 6;
/** Drops lose their force when they come often, right after a new tune or at the very ends. */
const APART = 28, AFTER_TURN = 9, EDGES = { from: 10, to: 8 };
/** Seconds: a new tune may ring a moment longer than the old one is needed, a drop cuts it off. */
const TURN_OUT = .45, DROP_OUT = .05;

/** `from` and `to`: where the tune sounds. A tune that was cut to go round keeps its own ends, any other one goes round on its bars. */
export function songOf(map: MusicMap | null, from: number, to: number, silent: readonly { from: number; to: number }[] = []): Song {
  const { beats = [], drive = [], rise = [], bar = 0, steady = 0 } = map ?? {}, plain = { from, to, beat: 0, bars: [], breaks: [] };
  const firsts = beats.map((_, i) => i).filter(i => i % 4 === bar && beats[i] >= from && beats[i] < to), beat = beats.length > 8 ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0;
  if (steady < .25 || firsts.length < 12 || !beat) return plain;
  const mean = (i: number) => { const part = drive.slice(i, i + 32); return part.reduce((a, b) => a + b, 0) / part.length; };
  const bars = firsts.map(i => ({ at: beats[i], drive: mean(i), rise: rise[i] ?? 0 })), round = (to - LOOP - from) / beat, last = bars[bars.length - 1].at;
  const ready = Math.abs(round / 4 - Math.round(round / 4)) * 4 < .12;
  const breaks = silent.flatMap(s => { const before = bars.filter(b => b.at + LOOP <= s.from).at(-1), behind = bars.find(b => b.at >= s.to); return before && behind ? [{ from: before.at, to: behind.at }] : []; });
  return { breaks, ...(ready || last + LOOP > to ? { from, to } : { from: bars[0].at, to: last + LOOP }), beat, bars };
}

/** The moments where the tune changes: every new match, and once in a while in a long one, as far from its kills as there is. */
export function turnsOf({ seconds, starts, kills }: Pick<Story, 'seconds' | 'starts' | 'kills'>): number[] {
  const all = [0, ...starts.filter(t => t > 1 && t < seconds - EDGES.to)].sort((a, b) => a - b), out: number[] = [];
  all.forEach((from, i) => {
    out.push(from);
    const to = all[i + 1] ?? seconds, parts = Math.ceil((to - from) / LONG), step = (to - from) / parts;
    for (let n = 1; n < parts; n++) {
      let best = 0, free = -1;
      for (let t = from + (n - .3) * step; t <= from + (n + .3) * step; t += .5) { const near = Math.min(AWAY * 2, ...kills.map(k => k > t ? k - t : (t - k) * 1.5)); if (near > free + .01) { free = near; best = t; } }
      out.push(best);
    }
  });
  return out;
}
/** Which of the large moments get a drop: the largest first, and only with room around them. */
export function dropsOf({ seconds, tops }: Pick<Story, 'seconds' | 'tops'>, turns: readonly number[]): number[] {
  const out: number[] = [];
  for (const { at } of [...tops].filter(t => t.power >= .7).sort((a, b) => b.power - a.power || a.at - b.at))
    if (at > EDGES.from && at < seconds - EDGES.to && !turns.some(t => at >= t && at - t < AFTER_TURN || t > at && t - at < 5) && !out.some(o => Math.abs(o - at) < APART)) out.push(at);
  return out.sort((a, b) => a - b);
}

/** The whole film as stretches of its tunes, in order. Only neighbours overlap, for the length of a fade. */
export function planMusic({ seconds, hello }: Pick<Story, 'seconds' | 'hello'>, songs: readonly Song[], turns: readonly number[], drops: readonly number[]): Piece[] {
  const marks = [...turns.map((at, i) => ({ at, song: i % songs.length, drop: i === 0 || at === hello })), ...drops.map(at => ({ at, song: -1, drop: true }))].sort((a, b) => a.at - b.at), out: Piece[] = [], used = songs.map(() => new Map<number, number>());
  let song = 0;
  marks.forEach((mark, i) => {
    if (mark.song >= 0) song = mark.song;
    const own = songs[song], end = marks[i + 1]?.at ?? seconds, next = marks[i + 1], need = Math.min(end - mark.at, 16);
    // The strongest beginning for a drop, a calm one for a new match, and the one that was heard least of all.
    const worth = (b: Bar) => (mark.drop ? b.drive + .6 * b.rise : 1 - b.drive) - 1.2 * (used[song].get(b.at) ?? 0), open = own.bars.filter(b => b.at + need < own.to - LOOP && !own.breaks.some(s => s.from < b.at + need && s.to > b.at)), bar = open.reduce<Bar | null>((a, b) => !a || worth(b) > worth(a) + 1e-9 ? b : a, null);
    if (bar) for (const b of own.bars) { const far = Math.abs(b.at - bar.at); if (far < 16) used[song].set(b.at, (used[song].get(b.at) ?? 0) + 1 - far / 16); }
    let at = mark.at, from = bar?.at ?? own.from, fadeIn = !i ? .03 : bar || mark.drop ? .006 : LOOP;
    const tail = !next ? 0 : next.drop && next.at ? DROP_OUT : TURN_OUT;
    for (;;) {
      const pause = own.breaks.find(s => s.from > from), left = (pause ? pause.from + LOOP : own.to) - from, last = at + left >= end + tail || !pause && left < 2 * LOOP;
      // A drop falls on silence, a turn lets the old tune ring out behind the cut.
      if (last) { const stop = next?.drop ? end : end + tail; out.push({ song, at, from, seconds: Math.min(stop, seconds) - at, fadeIn, fadeOut: next ? tail : 0 }); break; }
      out.push({ song, at, from, seconds: left, fadeIn, fadeOut: LOOP }); at += left - LOOP; from = pause?.to ?? own.from; fadeIn = LOOP;
    }
  });
  return out.filter(p => p.seconds > .02);
}
/** Loudness units under the whole tune that its soft parts may stay, and the most they are lifted. Under a film they would be holes. */
const SOFT = 3, LIFT = 12;
/** A slow hand on the tune's own soft parts: a gain for every hop of it. `power`: its loudness power, `whole`: its loudness. */
export function rideOf(power: ArrayLike<number>, whole: number): Float32Array {
  const n = power.length, reach = Math.round(1.5 * RATE / HOP), sums = new Float64Array(n + 1), least = 10 ** ((whole - SOFT + .691) / 10);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + power[i];
  return Float32Array.from({ length: n }, (_, i) => { const from = Math.max(0, i - reach), to = Math.min(n, i + reach + 1), here = (sums[to] - sums[from]) / (to - from); return here >= least ? 1 : Math.min(gain(LIFT), Math.sqrt(least / Math.max(here, 1e-12))); });
}
/** Gain of a stretch at `time` seconds from its beginning. Two different places add up like noise, so their powers are kept. */
export const pieceGain = ({ seconds, fadeIn, fadeOut }: Piece, time: number): number =>
  (time < fadeIn ? Math.sin(Math.PI / 2 * Math.max(0, time) / fadeIn) : 1) * (time > seconds - fadeOut ? Math.cos(Math.PI / 2 * Math.min(1, (time - seconds + fadeOut) / fadeOut)) : 1);

/** Decibels: how low the music goes where nothing happens, how far it rises on a drop, and the breath before one. */
/** `stop`: under a second look and a held picture. */
export const MOOD = { calm: -3, drop: 3, breath: -15, stop: -9 } as const;
/** Seconds in which it swells before a kill and sinks again behind it, how long a drop stays, how long the end takes. */
const SWELL = 4.5, SINK = 8, STAY = 9, OPENING = 6, FINISH = 2.6;
/** How the music follows: a gain at every border of a hop, and how dark it is there, 0 open to 1. `beats`: seconds of a beat at every drop. */
export function follow({ seconds, kills, hello = 0, stops = [] }: Pick<Story, 'seconds' | 'kills' | 'hello' | 'stops'>, drops: readonly number[], beats: readonly number[], borders: number): { level: Float32Array; dark: Float32Array } {
  const level = new Float32Array(borders), dark = new Float32Array(borders), strong = new Float32Array(borders), at = (t: number) => t * RATE / HOP;
  const paint = (out: Float32Array, from: number, to: number, value: (t: number) => number) => { for (let i = Math.max(0, Math.ceil(at(from))); i < Math.min(borders, at(to)); i++) out[i] = Math.max(out[i], value(i * HOP / RATE)); };
  paint(dark, 0, hello + OPENING, t => soft((hello + OPENING - t) / 3));
  for (const k of kills) { paint(dark, k - SWELL, k, t => soft((t - k) / SWELL + 1)); paint(dark, k, k + SINK, t => soft(1.4 - 1.4 * (t - k) / SINK)); }
  for (const d of drops) paint(strong, d, d + STAY, t => soft((STAY - t + d) / 4));
  for (let i = 0; i < borders; i++) { const e = dark[i]; level[i] = gain(MOOD.calm * (1 - e) + MOOD.drop * strong[i]) * soft((seconds - i * HOP / RATE) / FINISH); dark[i] = 1 - e; }
  // Like under water while the film stands, and all of it back at once when it goes on.
  for (const { from, to } of stops) for (let i = Math.max(0, Math.ceil(at(from))); i < Math.min(borders, at(to)); i++) { const t = i * HOP / RATE, s = soft((t - from) / .15) * soft((to - t) / .05); level[i] *= gain(MOOD.stop * s); dark[i] = Math.max(dark[i], s); }
  drops.forEach((d, n) => { const long = Math.min(.6, Math.max(.3, beats[n] || .45)), low = gain(MOOD.breath); for (let i = Math.max(0, Math.ceil(at(d - long))); i < Math.min(borders, at(d)); i++) { const t = (d - i * HOP / RATE); level[i] *= low + (1 - low) * soft((t - long + .08) / .08); } });
  return { level, dark };
}
/** A kick of an effect or a shot pushes the music aside for a moment, so both are heard. */
export function sidestep(level: Float32Array, hits: readonly { at: number; by: number }[]): void {
  const push = new Float32Array(level.length);
  for (const { at, by } of hits) for (let i = Math.max(0, Math.floor((at - .01) * RATE / HOP)), n = 0; n < .22 * RATE / HOP && i < level.length; i++, n++) push[i] = Math.max(push[i], by * Math.min(1, (n + 1) / 2) * Math.exp(-Math.max(0, n - 4) / 14));
  for (let i = 0; i < level.length; i++) if (push[i]) level[i] *= gain(-push[i]);
}
