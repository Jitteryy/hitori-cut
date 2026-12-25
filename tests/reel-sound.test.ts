import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ReelShot } from '../src/auto/sound/contracts';
import { playShots, type GunClass, type GunKit } from '../src/auto/sound/gunshots';
import { checkVoice, mended, produce, shotTrack } from '../src/auto/sound/produce';
import { RATE, rifle, song, speech } from './fixtures/made-up-sound';

const SECONDS = 6, voice = speech(5.6), tune = song(40, 135, 14.2222);
/** Three made-up shots for every class of weapon. */
const table = (length: number): GunKit['classes'][GunClass] => ({ gainDb: 0, shots: [0, 1, 2].map(i => ({ start: 480 + i * 24000, length })) });
const sprite = new Float32Array(72000);
[1, 2, 3].forEach((seed, i) => sprite.set(rifle(seed)[0], 480 + i * 24000));
const kit: GunKit = { sampleRate: RATE, play: { neverRepeatWithin: 1, gainJitterDb: .8, rateJitter: .012, firstShotDb: .8, tailWhenNextShotComesDb: -9, tailFallSeconds: .014 }, classes: Object.fromEntries((['mk14', 'rifle', 'silenced', 'smg', 'sniper', 'shotgun', 'pistol'] as const).map(c => [c, table(20000)])) as GunKit['classes'] };
const guns = { sprite, kit }, at = (...times: number[]): ReelShot[] => times.map(time => ({ time, gun: 'mk14' }));
const parts = { voice: voice.sound, tune, shots: at(1.2, 1.3, 1.4, 3.5), guns, seconds: SECONDS, volumes: { shots: 1, music: 1 }, kills: [1.4, 3.6], cuts: [2.5], words: voice.words };
const usual = produce(parts);
const loud = (x: Float32Array, from: number, to: number) => { let top = 0; for (let i = Math.max(0, Math.round(from * RATE)); i < Math.min(x.length, to * RATE); i++) top = Math.max(top, Math.abs(x[i])); return top; };

test('the narration is in the reel to the last sample, at one volume, and three tracks are all there is', () => {
  assert.equal(usual.mix[0].length, SECONDS * RATE);
  for (const c of [0, 1] as const) {
    const gain = usual.voice[c].reduce((n, v, i) => n + v * (voice.sound[c][i] ?? 0), 0) / voice.sound[c].reduce((n, v) => n + v * v, 0);
    for (let i = 0; i < voice.sound[c].length; i++) if (Math.abs(usual.voice[c][i] - voice.sound[c][i] * gain) > 1e-5) assert.fail(`sample ${i}`);
    for (let i = 0; i < usual.mix[c].length; i++) if (Math.abs(usual.mix[c][i] - usual.voice[c][i] - usual.shots![c][i] - usual.music![c][i]) > 1e-6) assert.fail(`sample ${i} has something else in it`);
  }
  assert.throws(() => produce({ ...parts, seconds: 5 }), /обрезать/);
});
test('a narration that lost, moved or changed a sample is not handed out', () => {
  const [left, right] = voice.sound, copy = () => [left.slice(), right.slice()] as const, spoil = (change: (s: readonly [Float32Array, Float32Array]) => void) => { const s = copy(); change(s); return s; };
  checkVoice(voice.sound, copy(), 1);
  for (const broken of [spoil(s => { s[0][50000] += .01; }), spoil(s => s[1].fill(0, 100000, 101000)), spoil(s => s[0].copyWithin(1, 0)), [left.subarray(0, 200000), right.subarray(0, 200000)] as const]) assert.throws(() => checkVoice(voice.sound, broken, 1), /не целиком/);
});
test('a few broken samples in a file neither stop the reel nor silence the voice nor hide the drop', () => {
  const spoiled = (sound: readonly [Float32Array, Float32Array], ...bad: number[]) => { const out = [sound[0].slice(), sound[1].slice()] as const; for (const [i, value] of bad.entries()) for (const c of [0, 1] as const) out[c][60_001 + i * 7000] = value; return out; };
  for (const [spoken, played] of [[[NaN, -Infinity], [Infinity]], [[5000], [NaN, -9000]]]) {
    const made = produce({ ...parts, voice: spoiled(voice.sound, ...spoken), tune: spoiled(tune, ...played) });
    assert.ok(Math.abs(made.report.loudness - usual.report.loudness) < .3, `${spoken}: ${made.report.loudness}`); assert.equal(made.musicStart, usual.musicStart);
    for (const track of [made.mix, made.voice, made.music!]) assert.ok(track.every(side => side.every(Number.isFinite)));
  }
  assert.equal(mended(voice.sound), voice.sound, 'a whole sound is not touched');
});
test('the drop of the tune falls on the first kill, and the same tune is not measured twice', () => {
  assert.ok(Math.abs(usual.musicStart! + 1.4 - 14.2222) < .04, `${usual.musicStart}`);
  const again = produce({ ...parts, map: usual.map });
  assert.deepEqual(again.mix[0], usual.mix[0]); assert.equal(again.map, usual.map);
});
test('every shot stands on its sample, and between them the track is silent', () => {
  const [track] = shotTrack(at(1.2, 3.5), guns, SECONDS)!, first = (from: number) => { const top = loud(track, from, from + .02); for (let i = Math.round(from * RATE); ; i++) if (Math.abs(track[i]) > top * .1) return i; };
  for (const time of [1.2, 3.5]) assert.ok(first(time - .01) - time * RATE >= 0 && first(time - .01) - time * RATE < 48, `${first(time - .01) / RATE}`);
  assert.equal(loud(track, 0, 1.1999), 0); assert.equal(loud(track, 2, 3.4999), 0);
  // Before the start and behind the end nothing is played.
  assert.equal(shotTrack(at(-.1, 6.2), guns, SECONDS), null); assert.equal(shotTrack([], guns, SECONDS), null);
});
test('a shot of the recording is taken as it is, at its own volume', () => {
  const own = [new Float32Array(480).fill(.5), new Float32Array(480).fill(-.25)] as const, [l, r] = shotTrack([{ time: 2, gun: 'mk14', gain: -6.0206, original: own }], null, SECONDS)!;
  assert.ok(Math.abs(l[2 * RATE] - .25) < 1e-5 && Math.abs(r[2 * RATE + 479] + .125) < 1e-5); assert.equal(l[2 * RATE - 1], 0); assert.equal(l[2 * RATE + 480], 0);
  assert.throws(() => shotTrack(at(1), null, SECONDS), /не загрузились/);
});
test('a track that is off, or a reel without shots or a tune, is simply not there', () => {
  const silent = produce({ ...parts, volumes: { shots: 0, music: 0 } });
  assert.deepEqual([silent.shots, silent.music, silent.musicStart], [null, null, null]); assert.ok(silent.mix[0].every((v, i) => v === silent.voice[0][i]));
  const plain = produce({ ...parts, shots: [], tune: null });
  assert.deepEqual([plain.shots, plain.music], [null, null]); assert.ok(plain.report.peak <= -1);
});
test('the untouched narration serves as a track only while it needs no more than its own volume', () => {
  assert.ok(usual.voiceVolume === null || usual.voiceVolume <= 1);
  const scaled = (k: number) => produce({ ...parts, tune: null, shots: [], voice: voice.sound.map(c => c.map(v => v * k)) as unknown as typeof voice.sound }).voiceVolume;
  assert.ok(scaled(1.9)! < 1 && scaled(1.9)! > .1); assert.equal(scaled(.05), null, 'a whisper has to be made louder');
});
test('the shipped gunshots fit their table, never repeat at once, and all of them are free', () => {
  const bytes = readFileSync(new URL('../public/sounds/gunshots.ogg', import.meta.url)), shipped = JSON.parse(readFileSync(new URL('../public/sounds/gunshots.json', import.meta.url), 'utf8'));
  assert.equal(bytes.length, shipped.bytes); assert.equal(createHash('sha256').update(bytes).digest('hex'), shipped.sha256); assert.equal(shipped.sampleRate, RATE);
  const notice = readFileSync(new URL('../public/licenses/gunshots-CC0.txt', import.meta.url), 'utf8');
  for (const source of shipped.sources) { assert.equal(source.licence, 'CC0 1.0'); assert.ok(notice.includes(source.page) && notice.includes(source.title), source.id); }
  for (const { shots } of Object.values((shipped as GunKit).classes)) { assert.ok(shots.length >= 4); for (const s of shots) assert.ok(s.start >= 0 && s.start + s.length <= shipped.samples); }
  // With a sprite that only counts, the output tells which take was played.
  const marks = new Float32Array(shipped.samples), out = new Float32Array(3 * RATE); (shipped as GunKit).classes.mk14.shots.forEach((s, i) => { marks[s.start] = i + 1; });
  playShots(out, Array.from({ length: 20 }, (_, i) => ({ time: .1 * i, gun: 'mk14' })), marks, shipped);
  const takes = Array.from({ length: 20 }, (_, i) => Math.round(out[Math.round(.1 * i * RATE)]));
  assert.ok(takes.every((t, i) => t >= 1 && t <= 6 && !takes.slice(Math.max(0, i - 3), i).includes(t)), takes.join(' '));
});
