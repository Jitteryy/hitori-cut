import test from 'node:test';
import assert from 'node:assert/strict';
import type { MusicMap } from '../src/auto/sound/music-start';
import { createColour, createLimiter, createRoom, gain, HISS, HOP, LOOP_FADE, RATE, silence, soften, type Stereo } from '../src/youtube/mix';
import { dropsOf, follow, MOOD, pieceGain, planMusic, rideOf, sidestep, songOf, turnsOf, type Song } from '../src/youtube/score';
import { accents } from '../src/youtube/sound';

const LOOP = LOOP_FADE / RATE;
/** 120 beats a minute, two seconds a bar: the first half is calm, the second one drives, with a sudden beginning at 64 s. */
const map = (seconds: number, steady = .9): MusicMap => { const beats = Array.from({ length: seconds * 2 }, (_, i) => i / 2); return { duration: seconds, bpm: 120, steady, beats, drive: beats.map(t => t < 64 ? .2 : .9), rise: beats.map(t => t === 64 ? 1 : 0), words: beats.map(() => 0), bar: 0, hits: [] }; };
const song = (): Song => songOf(map(120), 0, 120 + LOOP);

test('a tune goes round on its bars, and one that was cut for it keeps its ends', () => {
  assert.deepEqual([song().from, song().to, song().beat], [0, 120 + LOOP, .5]); assert.equal(song().bars.length, 60);
  const odd = songOf(map(120), .7, 118.9); assert.equal(odd.from, 2); assert.ok(Math.abs((odd.to - LOOP - odd.from) / 2 % 1) < 1e-9, 'a whole number of bars');
  assert.deepEqual(songOf(map(120, .1), 3, 90), { from: 3, to: 90, beat: 0, bars: [], breaks: [] }); assert.deepEqual(songOf(null, 3, 90).bars, []);
});
test('another match gets another tune, a long one too, but not in the middle of a fight', () => {
  assert.deepEqual(turnsOf({ seconds: 200, starts: [80], kills: [] }), [0, 80]);
  const kills = [150, 155, 160, 165, 170, 340], turns = turnsOf({ seconds: 500, starts: [], kills }); assert.equal(turns.length, 3); assert.ok(turns.every(t => !t || kills.every(k => Math.abs(k - t) > 6)), String(turns));
});
test('drops come on the largest moments and never close together', () => {
  const tops = [{ at: 3, power: 1 }, { at: 50, power: .8 }, { at: 60, power: 1 }, { at: 120, power: .4 }, { at: 141, power: .9 }, { at: 200, power: .7 }, { at: 295, power: 1 }];
  assert.deepEqual(dropsOf({ seconds: 300, tops }, [0, 140]), [60, 200]);
});
test('the music never stops, a drop begins on a strong bar at its very moment, and a loop joins on the beat', () => {
  const songs = [song(), song()], turns = [0, 90, 300], drops = [60, 200], plan = planMusic({ seconds: 600 }, songs, turns, drops), end = (p: (typeof plan)[number]) => p.at + p.seconds;
  plan.slice(1).forEach((p, i) => assert.ok(end(plan[i]) >= p.at - 1e-6 && (i < 1 || end(plan[i - 1]) <= p.at + 1e-6), `no hole and never three at once at ${p.at}`)); assert.equal(end(plan[plan.length - 1]), 600);
  for (const at of drops) { const p = plan.find(p => p.at === at)!; assert.ok(p.from >= 64 && p.from % 2 === 0 && p.fadeIn < .02); assert.ok(Math.abs(end(plan[plan.indexOf(p) - 1]) - at) < 1e-6, 'the old part ends there'); }
  for (const at of turns.slice(1)) assert.ok(plan.find(p => p.at === at)!.from < 64, 'a new match begins calm');
  assert.deepEqual(turns.map(at => plan.find(p => p.at === at)!.song), [0, 1, 0]); assert.equal(plan[0].from, 64, 'the film begins with force');
  for (const p of plan) { const i = plan.indexOf(p), before = plan[i - 1]; assert.ok(p.from + p.seconds <= songs[p.song].to + 1e-6); if (before && Math.abs(p.fadeIn - LOOP) < 1e-9) assert.ok(Math.abs((p.at - before.at + before.from) % 2 - p.from % 2) < 1e-6, 'the beat goes on'); }
  assert.notEqual(plan.find(p => p.at === 60)!.from, plan[0].from, 'not the same part again');
  const plain = planMusic({ seconds: 300 }, [songOf(null, 1, 81)], [0], []); assert.equal(plain.length, 4); assert.ok(plain.every(p => p.from === 1));
  const p = { song: 0, at: 0, from: 0, seconds: 10, fadeIn: 1, fadeOut: 1 }; assert.ok(Math.abs(pieceGain(p, .5) ** 2 + pieceGain(p, 9.5) ** 2 - 1) < 1e-9); assert.equal(pieceGain(p, 5), 1);
});
test('a break of the tune is jumped over on the bar and never begins a match', () => {
  const s = songOf(map(120), 0, 120 + LOOP, [{ from: 21, to: 26.5 }]); assert.deepEqual(s.breaks, [{ from: 20, to: 28 }]);
  const plan = planMusic({ seconds: 400 }, [s], [0, 150], []); assert.ok(plan.length > 3); for (const p of plan) assert.ok(p.from + p.seconds <= 21 || p.from >= 26.5, `${p.from} ${p.seconds}`); plan.slice(1).forEach((p, i) => assert.ok(plan[i].at + plan[i].seconds >= p.at - 1e-6));
});
test('the music is low and dark where nothing happens, swells before a kill, holds its breath and drops', () => {
  const { level, dark } = follow({ seconds: 120, kills: [60] }, [60], [.5], 120 * 200 + 1), at = (t: number) => Math.round(t * 200), db = (t: number) => 20 * Math.log10(level[at(t)]);
  assert.ok(Math.abs(db(40) - MOOD.calm) < .01 && dark[at(40)] === 1); assert.ok(db(57) > db(56) && db(59) > db(57)); assert.ok(db(59.8) < -12); assert.ok(Math.abs(db(60) - MOOD.drop) < .1 && dark[at(60)] < .01); assert.ok(Math.abs(db(90) - MOOD.calm) < .01); assert.ok(level[at(120)] === 0 && level[at(118.7)] < level[at(117)]);
  const steps = level.reduce((most, v, i) => i ? Math.max(most, Math.abs(v - level[i - 1])) : 0, 0); assert.ok(steps < 1.3, 'only a drop jumps');
  const flat = new Float32Array(400).fill(1); sidestep(flat, [{ at: 1, by: 6 }]); assert.equal(flat[150], 1); assert.ok(Math.abs(20 * Math.log10(Math.min(...flat)) + 6) < .3); assert.ok(flat[260] > .97);
});
test('the soft parts of a tune are lifted slowly, the loud ones stay as they are', () => {
  const power = Float32Array.from({ length: 60 * 200 }, (_, i) => i > 20 * 200 && i < 40 * 200 ? 1e-4 : 1e-2), ride = rideOf(power, -20.7), db = (t: number) => 20 * Math.log10(ride[t * 200]);
  assert.equal(db(10), 0); assert.ok(Math.abs(db(30) - 12) < .1, String(db(30))); assert.equal(db(50), 0); for (let i = 1; i < ride.length; i++) assert.ok(Math.abs(20 * Math.log10(ride[i] / ride[i - 1])) < .5, 'no step');
});
test('peaks between the samples stay under the ceiling as well', () => {
  // A quarter of the rate, shifted by an eighth: every sample is 3 dB under the wave itself.
  const n = RATE, sound: Stereo = [0, 1].map(() => Float32Array.from({ length: n }, (_, i) => .78 * Math.SQRT2 * Math.sin(Math.PI / 2 * i + Math.PI / 4))) as Stereo; const l = createLimiter(n), parts: number[] = []; for (let at = 0; at < n; at += 7000) parts.push(...l.push([sound[0].slice(at, at + 7000), sound[1].slice(at, at + 7000)])[0]);
  const wave = Math.max(...parts.slice(5000, 40_000).map(Math.abs)) * Math.SQRT2; assert.ok(wave < gain(-1.7) && wave > gain(-2.6), String(20 * Math.log10(wave)));
});
test('under a second look the music goes down and comes back at once', () => {
  const { level, dark } = follow({ seconds: 60, kills: [20], stops: [{ from: 22, to: 26 }] }, [], [], 60 * 200 + 1), db = (t: number) => 20 * Math.log10(level[Math.round(t * 200)]); assert.ok(db(24) < db(21.9) - 7 && dark[24 * 200] === 1); assert.ok(db(26.05) > db(25.9) + 7);
});
test('the shot of a kill stands out and no two of a burst are alike', () => {
  const shots = Array.from({ length: 8 }, (_, i) => ({ time: 5 + i * .1, gain: 1 })), out = accents(shots, [5.9]); assert.equal(out.indexOf(Math.max(...out)), 7); assert.ok(Math.abs(20 * Math.log10(out[7]) - 3.5) < 1e-6); out.slice(1).forEach((g, i) => assert.notEqual(g, out[i]));
});
test('a voice is not pushed by what is under it', () => {
  const n = RATE, voice = silence(n), bed = silence(n); for (let i = 0; i < n; i++) voice[0][i] = voice[1][i] = .5 * Math.sin(i * .05); for (let i = 20_000; i < 24_000; i++) bed[0][i] = bed[1][i] = .9 * Math.sin(i * .3);
  const run = (over: boolean) => { const l = createLimiter(n), parts: Float32Array[] = []; for (let at = 0; at < n; at += 9600) { const cut = (s: Stereo): Stereo => [s[0].slice(at, at + 9600), s[1].slice(at, at + 9600)], b = cut(bed), v = cut(voice); if (!over) for (const c of [0, 1]) b[c].forEach((x, i) => { b[c][i] = x + v[c][i]; }); parts.push((over ? l.push(b, v) : l.push(b))[0]); } return Float32Array.from(parts.flatMap(p => [...p])); };
  // What is left of the voice, found by its own wave.
  const left = (x: Float32Array) => { let a = 0, b = 0; for (let i = 20_000; i < 24_000; i++) { a += x[i] * voice[0][i]; b += voice[0][i] ** 2; } return a / b; };
  assert.ok(left(run(false)) < .8); assert.ok(left(run(true)) > .97); assert.equal(run(true).length, n);
});
test('walls answer a shot in stereo, die away, and blocks make no difference', () => {
  const play = (sizes: number[]) => { const room = createRoom(at => at < 3 * RATE ? 0 : 1), out = silence(6 * RATE); out[0][1000] = out[1][1000] = 1; for (let at = 0, i = 0; at < 6 * RATE; at += sizes[i++ % sizes.length]) room([out[0].subarray(at, at + sizes[i % sizes.length]), out[1].subarray(at, at + sizes[i % sizes.length])], at); return out; }, [l, r] = play([RATE]);
  const power = (x: Float32Array, a: number, b: number) => x.subarray(a * RATE, b * RATE).reduce((s, v) => s + v * v, 0); assert.equal(l[1000], 1); assert.ok(power(l, .025, .2) > 1e-3 && l.some((v, i) => Math.abs(v - r[i]) > .01)); assert.ok(power(l, 1.5, 3) < power(l, .05, .5) * 1e-4); assert.deepEqual(play([480]), [l, r]);
});
test('music makes room for the consonants of a voice only while it speaks', () => {
  const level = (f: number, speech: number, dark: number) => { const n = RATE / 2, s = silence(n); for (let i = 0; i < n; i++) s[0][i] = s[1][i] = Math.sin(2 * Math.PI * f * i / RATE); const hops = n / HOP + 1; createColour(new Float32Array(hops).fill(speech), new Float32Array(hops).fill(dark))(s, 0); return 20 * Math.log10(Math.sqrt(s[0].subarray(n / 2).reduce((a, v) => a + v * v, 0) / (n / 2)) * Math.SQRT2); };
  assert.ok(Math.abs(level(2200, 0, 0)) < .01); assert.ok(level(2200, 1, 0) < -5 && level(120, 1, 0) > -.5); assert.ok(level(9000, 0, 1) < -6 && level(150, 0, 1) > -.3);
});
test('a hiss is held back and the rest of a voice stays as it is', () => {
  const n = RATE, x = Float32Array.from({ length: n }, (_, i) => .2 * Math.sin(i * .02) + (i > 20_000 && i < 26_000 ? .3 * Math.sin(i * .9) : 0)), was = x.slice(), power = (s: Float32Array) => s.subarray(21_000, 25_000).reduce((a, v) => a + v * v, 0); soften(x);
  assert.ok(power(x) < power(was) * .6, 'the hiss'); assert.ok(x.subarray(0, 19_000).every((v, i) => Math.abs(v - was[i]) < 1e-4)); assert.ok(HISS.most < 0 && gain(0) === 1); const quiet = new Float32Array(1000); soften(quiet); assert.ok(quiet.every(v => v === 0));
});
