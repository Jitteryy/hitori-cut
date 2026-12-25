import test from 'node:test';
import assert from 'node:assert/strict';
import { clarity, loudness, measure, mixdown, RATE, TARGET, truePeak, type MixResult, type Stereo } from '../src/auto/sound/mixdown';
import { chooseStart, mapMusic, placeMusic, type Mark } from '../src/auto/sound/music-start';
import { killing } from '../src/auto/sound/produce';
import { SHOT_TIMES, shotTrack, song, speech } from './fixtures/made-up-sound';

const LENGTH = 18.4667;
const near = (a: number, b: number, by: number, text = '') => assert.ok(Math.abs(a - b) <= by, `${text} ${a} is not within ${by} of ${b}`);
const voice = speech(), shots = shotTrack(LENGTH), music = song(LENGTH, 135, 0);
const usual = mixdown({ voice: voice.sound, shots, music, seconds: LENGTH });

test('the narration keeps every sample: one gain, no shift, nothing cut', () => {
  const gain = 10 ** (usual.gains.voice / 20);
  assert.equal(usual.limited.voice, 0);
  for (const c of [0, 1] as const) for (let i = 0; i < voice.sound[c].length; i++) if (Math.abs(usual.voice[c][i] - voice.sound[c][i] * gain) > 1e-6) assert.fail(`sample ${i} changed`);
  assert.throws(() => mixdown({ voice: voice.sound, shots, music, seconds: 17 }), /обрезать/);
});
test('the three tracks add up to the mix, twice the same, and stay under the ceiling', () => {
  for (const c of [0, 1] as const) for (let i = 0; i < usual.mix[c].length; i++) assert.ok(Math.abs(usual.mix[c][i] - usual.voice[c][i] - usual.shots[c][i] - usual.music[c][i]) < 1e-6 && Number.isFinite(usual.mix[c][i]));
  assert.deepEqual(mixdown({ voice: voice.sound, shots, music, seconds: LENGTH }).mix[0], usual.mix[0]);
  assert.ok(truePeak(usual.mix) <= TARGET.peak + .1, `true peak ${truePeak(usual.mix)}`);
  assert.equal(usual.mix[0].length, Math.round(LENGTH * RATE));
});
test('every word stays clear of shots and music, and the tune stays at a distance', () => {
  const report = measure(usual, voice.words);
  assert.ok(Math.min(...report.words.map(w => w.clear)) >= 8, `worst word ${Math.min(...report.words.map(w => w.clear))}`);
  assert.ok(Math.min(...report.words.map(w => w.over)) >= 2, `worst word over all ${Math.min(...report.words.map(w => w.over))}`);
  assert.ok(report.voice - report.music > 9 && report.voice - report.music < 20, `music ${report.music}, voice ${report.voice}`);
});
test('shots stay where they were and stand high above the tune', () => {
  for (const at of SHOT_TIMES) {
    const from = Math.round((at - .004) * RATE), top = (s: Stereo, a: number, b: number) => { let high = 0; for (let i = Math.max(0, a); i < b; i++) high = Math.max(high, Math.abs(s[0][i])); return high; };
    const peak = top(usual.shots, from, from + 1400), first = usual.shots[0].subarray(from, from + 1400).findIndex(v => Math.abs(v) > peak * .35), before = shots[0].subarray(from, from + 1400), source = before.findIndex(v => Math.abs(v) > top(shots, from, from + 1400) * .35);
    near(first / 48, source / 48, 1.5, `shot at ${at}, ms`);
    const over = peak / top(usual.music, from, from + 1400); // Even when a kick lands on the same moment.
    assert.ok(over > 1.5, `shot at ${at} is only ${over} times the tune`);
  }
});
test('the shot that brings somebody down is felt, and no word pays for it', () => {
  const kills = [SHOT_TIMES[2], SHOT_TIMES[SHOT_TIMES.length - 1]].map(t => t + .12), hits = killing(SHOT_TIMES.map(time => ({ time })), kills), felt = mixdown({ voice: voice.sound, shots, music, seconds: LENGTH, hits });
  assert.deepEqual(hits, kills.map(k => Math.max(...SHOT_TIMES.filter(t => t <= k + .04))));
  assert.deepEqual(killing([{ time: 1 }, { time: 9 }], [2, 5]), [], 'a kill without a shot of ours has no accent');
  const energy = (s: Stereo, from: number, to: number) => { let sum = 0; for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) sum += s[0][i] ** 2; return 10 * Math.log10(sum + 1e-9); };
  for (const hit of hits) assert.ok(energy(felt.shots, hit, hit + .1) - energy(usual.shots, hit, hit + .1) > 1.5, `shot at ${hit}`);
  const report = measure(felt, voice.words);
  assert.ok(Math.min(...report.words.map(w => w.clear)) >= 8 && Math.min(...report.words.map(w => w.over)) >= 2); assert.ok(truePeak(felt.mix) <= TARGET.peak + .1);
  for (const c of [0, 1] as const) for (let i = 0; i < voice.sound[c].length; i++) if (felt.voice[c][i] !== usual.voice[c][i]) assert.fail('the narration changed');
});
test('the level of the files does not matter', () => {
  const scale = (s: Stereo, g: number) => s.map(c => c.map(v => v * g)) as unknown as Stereo, words = voice.words;
  const other = measure(mixdown({ voice: scale(voice.sound, .1), shots: scale(shots, .03), music: scale(music, .02), seconds: LENGTH }), words), same = measure(usual, words);
  for (const key of ['voice', 'shots', 'music', 'loudness'] as const) near(other[key], same[key], .3, key);
});
test('volumes: off, quieter, louder, and the words stay readable even then', () => {
  const at = (volumes: object) => mixdown({ voice: voice.sound, shots, music, seconds: LENGTH, volumes });
  assert.ok(at({ music: 0 }).music[0].every(v => v === 0));
  assert.ok(at({ shots: 0 }).shots[1].every(v => v === 0));
  const loud = at({ music: 2, shots: 1.5 }), quiet = at({ music: .5 });
  assert.ok(loudness(loud.music) > loudness(usual.music) + 2, 'louder'); near(loudness(quiet.music), loudness(usual.music) - 5, 2, 'quieter');
  assert.ok(Math.min(...measure(loud, voice.words).words.map(w => w.clear)) > 4);
  assert.throws(() => at({ music: 9 }));
});
test('a damaged sample in any file does not spread', () => {
  const broken = (s: Stereo) => { const copy = s.map(c => c.slice()) as [Float32Array, Float32Array]; copy[0][100000] = NaN; copy[1][200000] = Infinity; return copy; };
  const { mix } = mixdown({ voice: broken(voice.sound), shots: broken(shots), music: broken(music), seconds: LENGTH });
  assert.ok(mix.every(c => c.every(Number.isFinite)));
});
test('works without a tune, without shots, and with a voice full of wild peaks', () => {
  assert.ok(Math.abs(loudness(mixdown({ voice: voice.sound, shots: null, music: null, seconds: LENGTH }).mix) - TARGET.voice) < 1);
  const wild = speech(6, .1).sound;
  for (const c of wild) for (let i = 9000; i < c.length; i += 30011) c[i] = .95;
  const result: MixResult = mixdown({ voice: wild, shots: null, music, seconds: 6.4 });
  assert.ok(truePeak(result.mix) < TARGET.peak + .3); assert.ok(result.limited.voice < 0);
});
test('meters: a full-scale 1 kHz sine has the loudness of the standard, and a peak between two samples is found', () => {
  const sine = Float32Array.from({ length: RATE * 3 }, (_, i) => Math.sin(2 * Math.PI * 997 * i / RATE) * .1);
  near(loudness([sine, sine]), -20, .1, 'LUFS');
  const quarter = Float32Array.from({ length: RATE }, (_, i) => Math.sin(Math.PI / 2 * i + Math.PI / 4) * .5);
  near(truePeak([quarter, quarter]), 20 * Math.log10(.5), .15, 'true peak');
  const same = clarity([sine, sine], [sine, sine], [{ start: 1, end: 2 }])[0]; near(same.clear, 0, 1e-6); near(same.over, 0, 1e-6);
});

test('the drop of any song falls on the first kill, and other kills get hits', () => {
  for (const [bpm, drop] of [[120, 16], [135, 14.2222], [92, 20.8696]]) {
    const map = mapMusic(song(60, bpm, drop), RATE);
    near(map.bpm, bpm, .6, 'tempo');
    const marks: Mark[] = [1.37, 4.2, 8.05, 12.6].map(time => ({ time, weight: 1 })), plan = chooseStart(map, LENGTH, marks);
    near(plan.start + 1.37, drop, .03, `drop at ${bpm}`); near(plan.drop!, 1.37, .03);
    assert.ok(plan.onHits.some(h => h.time === 1.37));
    assert.ok(LENGTH - plan.lastBeat > .1 && LENGTH - plan.lastBeat < 60 / bpm + .15);
  }
});
test('without kills the song starts full, and a late kill does not cost a quiet beginning', () => {
  const map = mapMusic(song(60, 128, 15), RATE);
  assert.ok(chooseStart(map, LENGTH).start >= 14.9);
  assert.ok(chooseStart(map, LENGTH, [{ time: 9, weight: 1 }]).start >= 14.9);
});
test('the piece of the song keeps its place, rings out, and a short song goes on in time', () => {
  const tune = song(40, 120, 0), map = mapMusic(tune, RATE), plan = chooseStart(map, LENGTH, [{ time: 2, weight: 1 }]), piece = placeMusic(tune, RATE, map, plan, LENGTH);
  const from = Math.round(plan.start * RATE);
  for (let i = 5000; i < 40000; i += 777) assert.equal(piece[0][i], tune[0][from + i]);
  assert.ok(piece[0][0] === 0); assert.ok(Math.abs(piece[0][piece[0].length - 1]) < 1e-3);
  const short = song(9, 120, 0), shortMap = mapMusic(short, RATE), long = placeMusic(short, RATE, shortMap, chooseStart(shortMap, LENGTH), LENGTH), energy = (a: number) => { let s = 0; for (let i = a * RATE; i < (a + 1) * RATE; i++) s += long[0][i] ** 2; return s; };
  for (let s = 0; s < 17; s++) assert.ok(energy(s) > energy(1) * .4, `silence at ${s}`);
});
