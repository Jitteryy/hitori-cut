import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioSampleSink } from 'mediabunny';
import type { ReelShot } from '../src/auto/sound/contracts';
import { playShots, type GunKit } from '../src/auto/sound/gunshots';
import { placeShown, type Seen } from '../src/auto/sound/place-shots';
import { createLoudness, type Loudness } from '../src/auto/gunfire';
import type { Shot, YouTubeProject } from '../src/youtube/contracts';
import { leadsOf, steady } from '../src/youtube/film';
import { learn, shotsOf, silentOnes, unread, type Fire, type Watched } from '../src/youtube/fire';
import { CEILING, createEar, HOP, loudness, oneShot, RATE, SHOTS, silence } from '../src/youtube/mix';
import { openMixer, pack, SoundReader } from '../src/youtube/sound';
import { place, sourceTime } from '../src/youtube/timeline';
import { rifle } from './fixtures/made-up-sound';

const near = (a: readonly number[], b: readonly number[], slack = 1e-6) => { assert.equal(a.length, b.length, `${a.map(v => v.toFixed(3))} against ${b.map(v => v.toFixed(3))}`); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= slack, `${v} against ${b[i]}`)); };
const shot = (from: number, to: number, more: Partial<Shot> = {}): Shot => ({ id: `${from}`, sourceId: 'a', from, to, speed: 1, sound: 1, ...more });
const seen = (...times: number[]): Seen => ({ from: 'counter', weapon: null, bursts: times.map(time => ({ period: 0, shots: [{ time, even: time, left: 20, confidence: 1 }] })) }), nothing: Seen = { from: null, bursts: [], weapon: null };
const watched = (start: number, end: number, ...times: number[]): Watched => ({ start, end, seen: seen(...times) });
const times = (shots: readonly ReelShot[]) => shots.map(s => s.time);
const inside = (all: ReturnType<typeof unread>, id = 'a') => (all.get(id) ?? []).map(({ start, end }) => [start, end].map(v => Math.round(v * 1000) / 1000));

test('only what is shown is read, and a moment that is shown twice is read once', () => {
  // The teaser shows a moment of the third shot. Under a held picture and in a silent piece nobody shoots.
  const shots = [shot(41, 43), shot(10, 12), shot(12, 14, { speed: .5 }), shot(14, 14, { hold: 1 }), shot(40, 45), shot(60, 70, { sound: 0 }), shot(0, 3, { sourceId: 'b' })];
  assert.deepEqual(inside(unread(shots, new Map())), [[9.95, 14.05], [39.95, 45.05]]); assert.deepEqual(inside(unread(shots, new Map()), 'b'), [[0, 3.05]]);
  // A long stretch is read in parts, so that the bar moves and stopping is quick.
  assert.deepEqual(inside(unread([shot(100, 150)], new Map())), [[99.95, 116.65], [116.65, 133.35], [133.35, 150.05]]);
  assert.equal(unread([shot(5, 5, { hold: 2 })], new Map()).size, 0);
});

test('a second video of the same recordings reads only what is new in it', () => {
  const known: Fire = new Map([['a', [watched(9.95, 14.05), watched(39.95, 45.05)]]]);
  assert.equal(unread([shot(10, 14), shot(41, 43)], known).size, 0);
  assert.deepEqual(inside(unread([shot(10, 14), shot(44, 47), shot(20, 21)], known)), [[19.95, 21.05], [43.95, 47.05]]);
  // Of a piece that became longer only the rest is read, but enough of it to find the counter again.
  assert.deepEqual(inside(unread([shot(40, 60)], known)), [[45.05, 60.05]]); assert.deepEqual(inside(unread([shot(40, 45.5)], known)), [[41.55, 45.55]]); assert.deepEqual(inside(unread([shot(39.8, 45)], known)), [[39.75, 43.75]]);
  // Two readings that touch cover a piece on their seam.
  assert.equal(unread([shot(14, 16)], new Map([['a', [watched(10, 15), watched(15, 17)]]])).size, 0); assert.equal(unread([shot(14, 16)], new Map([['a', [watched(10, 15), watched(15.1, 17)]]])).size, 1);
});

test('a new reading fills what was not known, and no shot is heard twice', () => {
  const all = learn([watched(10, 14, 11, 13.9), watched(40, 45, 41)], [watched(13, 20, 13.91, 15)]);
  assert.deepEqual(all.map(w => [w.start, w.end]), [[10, 14], [14, 20], [40, 45]]);
  near(times(shotsOf(place({ shots: [shot(10, 20)], fps: 60 }), 60, new Map([['a', all]])).shots), [1, 3.9, 5], .017);
  // A shot right on the border: one reading puts it before, the other one behind it, or both leave it to the other.
  for (const [before, after] of [[13.998, 14.003], [14.004, 13.997]]) near(times(shotsOf(place({ shots: [shot(10, 20)], fps: 60 }), 60, new Map([['a', learn([watched(10, 14, before)], [watched(13, 20, after)])]])).shots), [4], .021);
  assert.deepEqual(learn([watched(2, 3)], [watched(0, 10)]).map(w => [w.start, w.end]), [[0, 2], [2, 3], [3, 10]]);
  // A short reading that did not find the counter takes nothing away.
  near(times(shotsOf(place({ shots: [shot(10, 15)], fps: 60 }), 60, new Map([['a', learn([watched(10, 14, 11, 13)], [{ start: 11, end: 15, seen: nothing }])]])).shots), [1, 3], .017);
});

test('the shots follow the picture through slow motion, a held picture, a hurried piece and the repeated teaser', () => {
  const shots = [shot(12, 13), shot(10, 12), shot(12, 14, { speed: .5 }), shot(14, 14, { hold: 1.5 }), shot(14, 15), shot(15, 18, { speed: 3 })], fire: Fire = new Map([['a', [watched(9.95, 18.05, 10.5, 12.1, 12.4, 12.7, 13.5, 14.2, 15.3, 15.9, 17.4)]]]), places = place({ shots, fps: 60 });
  const { shots: all, by } = shotsOf(places, 60, fire); assert.equal(by, 'counter');
  const wanted = [.1, .4, .7, 1.5, /* twice as slow */ 3.2, 3.8, 4.4, 6, /* held from 7 to 8.5 */ 8.7, /* three times as fast */ 9.6, 9.8, 10.3];
  near(times(all), wanted, 1 / 60 + 1e-6); assert.ok(times(all).every((t, i) => t > wanted[i] - 1e-6), 'never before its picture');
  // The picture that is on the screen when a shot sounds is the first one that shows it.
  const source = [12.1, 12.4, 12.7, 10.5, 12.1, 12.4, 12.7, 13.5, 14.2, 15.3, 15.9, 17.4];
  all.forEach(({ time }, i) => { const spot = places.findLast(p => p.start <= time + 1e-6)!, at = (n: number) => sourceTime(spot, (Math.floor(time * 60 + 1e-3) + n) / 60); assert.ok(at(0) >= source[i] - 1e-6 && at(-1) < source[i] + 1e-6, `shot ${i} at ${time}`); });
});

test('a shot on a seam is heard once, whatever the speed on both sides', () => {
  const fire: Fire = new Map([['a', [watched(9, 15, 11.99, 12.001, 13.985)]]]);
  for (const fps of [30, 60]) for (const speed of [1, .5, 3]) for (const second of [1, .5]) {
    const { shots } = shotsOf(place({ shots: [shot(10, 12, { speed }), shot(12, 14, { speed: second }), shot(14, 15)], fps }), fps, fire), first = 2 / speed, last = first + 2 / second;
    assert.equal(shots.length, 2, `${fps} ${speed} ${second}: ${times(shots)}`); near(times(shots), [first, last], 2.1 / fps);
  }
  // Where another moment begins, the shot before it is not seen and not heard.
  assert.deepEqual(times(shotsOf(place({ shots: [shot(20, 21), shot(12.05, 13)], fps: 30 }), 30, fire).shots), []);
});

test('the pictures are read a little ahead, and the shots with them', () => {
  const places = place({ shots: [shot(10, 12), shot(12, 14, { speed: .5 })], fps: 60 }), fire: Fire = new Map([['a', [watched(9, 15, 10.5, 12.5)]]]);
  near(times(shotsOf(places, 60, fire).shots), [.5, 3]); near(times(shotsOf(places, 60, fire, [.011, .011]).shots), [.5, 3 - 1 / 60]);
  near(times(shotsOf(places, 60, fire, [.02, .02]).shots), [.5 - 1 / 60, 3 - 2 / 60]);
});

test('a quiet piece has quiet shots', () => {
  const fire: Fire = new Map([['a', [watched(9, 15, 10.5, 12.5)]]]), { shots } = shotsOf(place({ shots: [shot(10, 12), shot(12, 14, { sound: .25 })], fps: 60 }), 60, fire);
  near(shots.map(s => s.gain!), [0, -12.04], .01);
});

test('only when nothing was seen in any recording the loud stretches decide, and silent recordings are named', () => {
  const samples = new Float32Array(48_000 * 20); let a = 7;
  for (let i = 0; i < samples.length; i++) { a = Math.imul(a, 1103515245) + 12345 | 0; const t = i / 48_000; samples[i] = a / 2147483648 * (t >= 4 && t < 5.2 ? .2 * Math.exp(-(t % .1) / .05) : .002); }
  const meter = createLoudness(48_000); meter.add(samples); const loud: ReadonlyMap<string, Loudness | null> = new Map([['a', meter.finish()], ['b', null]]);
  const places = place({ shots: [shot(3, 6), shot(3, 6, { sourceId: 'b' }), shot(5, 5, { hold: 1, sourceId: 'b' })], fps: 60 }), blind: Fire = new Map([['a', [{ start: 0, end: 20, seen: nothing }]]]);
  assert.deepEqual(shotsOf(places, 60, blind), { shots: [], by: 'none' });
  const found = shotsOf(places, 60, blind, [], loud); assert.equal(found.by, 'sound'); assert.ok(found.shots.length > 5 && found.shots.every(s => s.time > .9 && s.time < 2.3)); assert.deepEqual(silentOnes(places, found), ['b']);
  assert.equal(shotsOf(places, 60, new Map([...blind, ['b', [watched(0, 20, 4)]]]), [], loud).shots.length, 1);
  assert.deepEqual(silentOnes(places, { shots: [{ time: 1, gun: 'mk14' }, { time: 4, gun: 'mk14' }] }), []); assert.deepEqual(silentOnes(places, { shots: [] }), ['a', 'b']);
});

test('one reading ahead holds for all pieces that go on', async () => {
  const asked: number[] = [], shown = async (_: string, time: number) => { asked.push(time); return Math.floor(time * 60 + 1e-6) / 60; }, places = place({ shots: [shot(10.01, 12), shot(12, 14), shot(14, 14, { hold: 1 }), shot(14, 15), shot(15, 16, { speed: .5 }), shot(30, 31), shot(20.002, 21, { sourceId: 'b' })], fps: 60 });
  const leads = await leadsOf(places, 60, shown, id => id === 'a' ? 1 / 60 : 1 / 30);
  const first = steady(10, 10.01, 1 / 60, 1 / 60); near(leads.slice(0, 4), [first, first, first, first]); near([asked[0], asked[1]], [10.01, 15 + first]); assert.equal(asked.length, 4);
  // In slow motion every frame is seen twice: the reading stands in the later half of one already and stays there.
  near(leads.slice(4), [steady(Math.floor((15 + first) * 60) / 60, 15, .5 / 60, 1 / 60) + .5 / 60, steady(30, 30, 1 / 60, 1 / 60), steady(20, 20.002, 1 / 60, 1 / 30)]);
});

test('however often the speed changes, the picture stays within a frame of the sound', async () => {
  for (const other of [1.6, 2.35, .5]) for (const rate of [30, 60]) {
    let at = 10.004, joints = 0; const shots = Array.from({ length: 150 }, (_, i) => { const from = at; at += 1.1 + i * 7 % 13 * .0731; return shot(from, at, { speed: i % 2 ? other : 1 }); }), shown = async (_: string, time: number) => Math.floor(time * rate + 1e-6) / rate;
    const places = place({ shots, fps: 60 }), leads = await leadsOf(places, 60, shown, () => 1 / rate), frame = (i: number, time: number) => Math.floor((time + leads[i]) * rate + 1e-6);
    assert.ok(Math.max(...leads.map(Math.abs)) < 1 / rate + 1e-6, `${other} at ${rate}: ${Math.max(...leads.map(l => Math.abs(l) * rate)).toFixed(1)} frames`);
    // And it hardly ever jumps at a joint: the next piece goes on with the frame that comes after the last one.
    for (let i = 1; i < shots.length; i++) if (Math.abs(frame(i, shots[i].from) - frame(i - 1, shots[i].from)) > 0) joints++; assert.ok(joints < 25, `${other} at ${rate}: ${joints} jumps`);
  }
});

test('at another speed a shot stands where that speed shows it', () => {
  const burst = (...list: number[]) => [seen(...list).bursts], one = (extra: object, ...list: number[]) => times(placeShown([{ start: 10, duration: 2, at: 5, ...extra }], burst(...list), ['mk14']));
  near(one({}, 10.5, 11), [5.5, 6]); near(one({ speed: .5 }, 10.5, 11), [6, 7]); near(one({ speed: 2 }, 10.5, 11, 12.1), [5.25, 5.5]);
  // In slow motion a picture of the recording stays longer, so a shot 10 ms before the piece is 20 ms old in its first one.
  near(one({ speed: .5 }, 9.99), [5]); near(one({ speed: .5 }, 9.98), []); near(one({ fps: 30, joined: 1 }, 9.97), [5]); near(one({ fps: 30 }, 9.97), []);
});

/* ---------- the sound itself ---------- */

/** Three made-up shots for every kind of weapon. */
const sprite = new Float32Array(72_000); [1, 2, 3].forEach((seed, i) => sprite.set(rifle(seed)[0], 480 + i * 24_000));
const kit: GunKit = { sampleRate: RATE, play: { neverRepeatWithin: 1, gainJitterDb: .8, rateJitter: .012, firstShotDb: .8, tailWhenNextShotComesDb: -9, tailFallSeconds: .014 }, classes: Object.fromEntries((['mk14', 'rifle', 'silenced', 'smg', 'sniper', 'shotgun', 'pistol'] as const).map(c => [c, { gainDb: 0, shots: [0, 1, 2].map(i => ({ start: 480 + i * 24_000, length: 20_000 })) }])) as GunKit['classes'] };
const project = (shots: Shot[], extra: Partial<YouTubeProject> = {}): YouTubeProject => ({ version: 1, width: 1280, height: 720, fps: 30, shots, narration: [], cards: [], cues: [], chapters: [], music: null, gameUnder: .4, logoOpacity: 0, counter: false, outro: null, title: '', ...extra });
const talking = (seconds: number) => Float32Array.from({ length: seconds * 24_000 }, (_, i) => .2 * Math.sin(i * 2 * Math.PI * 180 / 24_000) * (.7 + .3 * Math.sin(i * 2 * Math.PI * 4 / 24_000)));
const said = (at: number, seconds: number) => ({ id: `${at}`, spoken: '', shown: '', style: 'calm' as const, at, seconds });
const every = (step: number, from: number, to: number): ReelShot[] => Array.from({ length: Math.round((to - from) / step) }, (_, i) => ({ time: from + i * step, gun: 'mk14' }));
/** The room behind the shots makes the two sides differ a little. They are never compared sample by sample: for 48 000 of them that comparison alone fills ten gigabytes when it fails. */
async function mixed(p: YouTubeProject, shots: readonly ReelShot[]) {
  const mixer = await openMixer(p, place(p), { shots, guns: { sprite, kit } }, pack(p.narration.map(l => ({ id: l.id, pcm: talking(l.seconds), rate: 24_000 }))), null, 0, () => {}), out = new Float32Array(mixer.length), other = new Float32Array(mixer.length);
  for (let at = 0; at < mixer.length;) { const [left, right] = await mixer.next(); assert.ok(left.length > 0 && left.length === right.length && left.length <= 2 * RATE); out.set(left, at); other.set(right, at); at += left.length; }
  const ear = createEar(out.length); ear.hear([out, other]); return { out, levels: mixer.levels, power: ear.heard().power };
}
const units = (power: number) => 10 * Math.log10(power) - .691, loud = (power: Float32Array, at: number) => units(oneShot(power, [{ time: at, gain: 1 }]));

test('shots laid down in blocks are the same samples as in one go', () => {
  const list = [...every(.09, .3, 1.6), ...every(.31, 2, 5)].map((s, i) => ({ ...s, gun: i % 5 ? s.gun : 'sniper' as const })), whole = new Float32Array(6 * RATE), parts = new Float32Array(6 * RATE); playShots(whole, list, sprite, kit);
  for (const size of [RATE, 7777]) { parts.fill(0); for (let at = 0; at < parts.length; at += size) playShots(parts.subarray(at, Math.min(parts.length, at + size)), list, sprite, kit, 1, at); near([...parts].filter((_, i) => i % 11 === 0), [...whole].filter((_, i) => i % 11 === 0), 1e-6); }
});

test('with clean shots the recording is never listened to, and nothing sounds between them', async () => {
  const p = project([shot(3, 13)]), { out } = await mixed(p, [{ time: 2, gun: 'mk14' }, { time: 6, gun: 'mk14' }]);
  const heard = (a: number, b: number) => out.subarray(a * RATE, b * RATE).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  // The room behind a shot dies away: 55 dB down after .7 s, 90 dB down after 1.4 s.
  assert.equal(heard(0, 1.99), 0); assert.ok(heard(2, 2.05) > .1); assert.ok(heard(2.7, 5.99) < .0018); assert.ok(heard(3.4, 5.99) < .00003); assert.ok(heard(6, 6.05) > .1); assert.ok(heard(6.7, 10) < .0018);
  // The old way still reads it.
  let opened = 0; const sink = { async *samples() { opened++; } } as unknown as AudioSampleSink; await openMixer(p, place(p), new Map([['a', new SoundReader(sink)]]), [], null, 0, () => {}); assert.ok(opened > 0);
});

test('a shot is equally loud in a storm and alone: over the voice between phrases, far under it while somebody speaks', async () => {
  const p = project([shot(0, 40)], { narration: [said(2, 8), said(20, 8)] }), few = await mixed(p, [{ time: 5, gun: 'mk14' }, { time: 15, gun: 'mk14' }]), many = await mixed(p, every(.125, 1, 39));
  for (const { power, levels, out } of [few, many]) {
    const voice = units(power.subarray(21 * 200, 27 * 200).reduce((a, b) => a + b) / 1200), at = Math.round(15 * RATE / HOP), under = levels.game[5 * 200] / levels.game[at];
    assert.ok(loud(power, 15) - voice > 1 && loud(power, 15) - voice < 5.5, `${loud(power, 15)} against ${voice}`); assert.ok(Math.abs(20 * Math.log10(under / (p.gameUnder * SHOTS.under))) < .1, `${20 * Math.log10(under)} dB`);
    // Eight shots a second without a pause cost up to 2 dB: the peaks between the samples stay under the ceiling.
    assert.ok(loudness(power) > -16 && loudness(power) < -13, `${loudness(power)}`); assert.ok(out.every(v => Math.abs(v) <= CEILING + 1e-6));
  }
  assert.ok(Math.abs(few.levels.game[15 * 200] / many.levels.game[15 * 200] - 1) < .1);
});

test('without a narrator lone shots are not blown up to the loudness of a burst', async () => {
  const p = project([shot(0, 40)]), { levels, out } = await mixed(p, [{ time: 5, gun: 'mk14' }, { time: 30, gun: 'sniper' }]), top = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(20 * Math.log10(levels.whole) <= 6 + 1e-6); assert.ok(top <= CEILING + 1e-6 && top > .3);
  assert.equal((await mixed(p, [])).out.every(v => v === 0), true, 'no shots, no sound');
  assert.equal(oneShot(new Float32Array(10), []), 0); assert.ok(silence(1)[0].length);
});

test('a quiet piece does not decide how loud the others are', async () => {
  const p = project([shot(0, 40)]), plain = every(.5, 1, 10), quiet = every(.5, 12, 39).map(s => ({ ...s, gain: -12 })), a = await mixed(p, plain), b = await mixed(p, [...plain, ...quiet]);
  assert.ok(Math.abs(a.levels.game[400] / b.levels.game[400] - 1) < .12); assert.ok(loud(b.power, 5) - loud(b.power, 20) > 9);
});
