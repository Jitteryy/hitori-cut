import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioSampleSink } from 'mediabunny';
import type { Shot, YouTubeProject } from '../src/youtube/contracts';
import { balance, blend, CEILING, createEar, createLimiter, createResampler, cueSound, EDGE, edgeGain, gain, HOP, lay, LEVEL, loopGain, loopPieces, loudness, ramp, RATE, silence, speaking, talks, tame, TAME_GAME, TAME_VOICE, voice, type Stereo } from '../src/youtube/mix';
import { gamePieces, openMixer, pack, SoundReader } from '../src/youtube/sound';
import { place } from '../src/youtube/timeline';

const tone = (seconds: number, height: number, frequency = 997, rate = RATE) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => height * Math.sin(2 * Math.PI * frequency * i / rate));
const both = (sound: Float32Array<ArrayBuffer>): Stereo => [sound, sound.slice()];
const heard = (sound: Stereo) => { const ear = createEar(sound[0].length); ear.hear(sound); return ear.heard(); };
const loud = (sound: Stereo) => loudness(heard(sound).power);
const near = (a: number, b: number, by: number, why = '') => assert.ok(Math.abs(a - b) <= by, `${why} ${a} is not ${b} +- ${by}`);
/** Runs a stream in blocks of uneven size. */
const inBlocks = (length: number, sizes: number[], run: (at: number, count: number) => void) => { for (let at = 0, i = 0; at < length; i++) { const count = Math.min(sizes[i % sizes.length], length - at); run(at, count); at += count; } };
const cut = ([l, r]: Stereo, at: number, count: number): Stereo => [l.slice(at, at + count), r.slice(at, at + count)];

test('loudness follows BS.1770: a full tone, both gates and blocks of any size', () => {
  near(loud(both(tone(5, .1))), -20, .1); near(loud([tone(5, .1), new Float32Array(5 * RATE)]), -23, .1); assert.equal(loudness([]), -120); assert.ok(loud(silence(RATE)) < -100);
  const talk = new Float32Array(20 * RATE); talk.set(tone(5, .1)); near(loud(both(talk)), -20, .2, 'silence is no part of it');
  talk.set(tone(5, .004), 8 * RATE); near(loud(both(talk)), -20, .2, 'and a whisper far below neither');
  const sound = both(tone(2.3, .3, 180)), ear = createEar(sound[0].length), whole = heard(sound); inBlocks(sound[0].length, [1, 700, 48_000, 333], (at, count) => ear.hear(cut(sound, at, count)));
  whole.power.forEach((v, i) => near(ear.heard().power[i], v, 1e-6)); assert.deepEqual(ear.heard().peak, whole.peak);
});
test('a quiet and a loud recording come out alike, and shots are held back before they reach the voice', () => {
  const scene = (level: number) => { const s = tone(8, .06 * level, 400); for (const at of [2, 4, 4.3, 6]) for (let i = 0; i < 2400; i++) s[Math.round(at * RATE) + i] += level * .6 * Math.exp(-i / 700) * Math.sin(i * .9); return both(s); };
  for (const level of [.5, 1.5]) {
    const sound = scene(level), held = ramp(tame(heard(sound), TAME_GAME)), out = silence(sound[0].length); blend(out, sound, held, 0);
    near(loud(out), LEVEL.game, .7, `level ${level}`);
    assert.ok(heard(out).peak.every(p => p <= TAME_GAME.peak * 1.02));
    // The quiet part between two shots is not pumped away for long.
    const calm = (at: number) => heard(cut(out, at * RATE, RATE / 10)).power.reduce((a, b) => a + b); near(10 * Math.log10(calm(2.6) / calm(3.5)), 0, .5);
  }
  assert.ok(tame(heard(silence(RATE)), TAME_GAME).every(g => g === 1), 'silence is not lifted');
  assert.ok(tame(heard(both(tone(2, .0005))), TAME_GAME).every(g => g <= gain(TAME_GAME.boost) + 1e-6), 'nor is noise turned into a storm');
});
test('music and game go down before the first word and stay down between close phrases', () => {
  const lines = [{ at: 2, seconds: 1 }, { at: 3.4, seconds: 1 }, { at: 8, seconds: 2 }];
  assert.deepEqual(talks(lines), [{ from: 2, to: 4.4 }, { from: 8, to: 10 }]);
  const share = speaking(lines, 12 * 200 + 1), at = (t: number) => share[Math.round(t * 200)];
  assert.equal(at(1.75), 0); assert.ok(at(1.93) > 0 && at(1.93) < 1); assert.equal(at(2), 1); assert.equal(at(3.2), 1, 'no pumping'); assert.equal(at(4.4), 1); assert.ok(at(4.8) > .3 && at(4.8) < .7); assert.ok(at(5.25) < 1e-9); assert.equal(at(8), 1);
  for (let i = 1; i < share.length; i++) assert.ok(Math.abs(share[i] - share[i - 1]) < .06, 'no step that could click');
  assert.equal(speaking([{ at: 0, seconds: 1 }], 400)[0], 1); assert.ok(speaking([], 9).every(v => v === 0));
});
test('blocks of a mix join without a difference', () => {
  const sound = both(tone(1.5, .5, 233)), borders = Float32Array.from({ length: 1.5 * 200 + 1 }, (_, i) => .5 + .5 * Math.sin(i / 9)), whole = silence(sound[0].length), parts = silence(sound[0].length), extra = tone(.4, .2, 90);
  blend(whole, sound, borders, 0); lay(whole, 0, extra, 11_111, .7);
  inBlocks(sound[0].length, [997, 48_000, 13, 7200], (at, count) => { const block = silence(count); blend(block, cut(sound, at, count), borders, at); lay(block, at, extra, 11_111, .7); parts[0].set(block[0], at); parts[1].set(block[1], at); });
  assert.deepEqual(parts, whole);
  near(whole[0][5000], sound[0][5000] * (borders[20] + (borders[21] - borders[20]) * (5000 - 20 * HOP) / HOP), 1e-6);
});
test('cuts are soft for fifteen milliseconds and short pieces keep a middle', () => {
  assert.ok(edgeGain(0, 48_000, true, true) < .01); assert.equal(edgeGain(EDGE, 48_000, true, true), 1); assert.equal(edgeGain(0, 48_000, false, true), 1); assert.ok(edgeGain(47_999, 48_000, false, true) < .01); assert.ok(edgeGain(100, 200, true, true) > .9);
  assert.ok(EDGE >= .01 * RATE && EDGE <= .02 * RATE);
});
test('a short track repeats without a gap and without a jump in loudness', () => {
  const length = 100_000, fade = 16_800, total = 400_000, heardAt = new Float64Array(total);
  inBlocks(total, [48_000, 31, 9999], (at, count) => { for (const p of loopPieces(at, count, length, fade)) for (let i = 0; i < p.count; i++) { assert.ok(p.from + i < length); heardAt[at + p.offset + i] += loopGain(p.pass, p.from + i, length, fade) ** 2; } });
  heardAt.subarray(0, total - fade).forEach(v => near(v, 1, 1e-3));
  assert.deepEqual(loopPieces(0, 100, length, fade), [{ pass: 0, from: 0, offset: 0, count: 100 }]); assert.equal(loopPieces(length - 10, 20, length, fade).length, 2);
});
test('other sample rates keep their pitch, their height and their place', () => {
  for (const rate of [44_100, 24_000, 22_050, 96_000]) {
    const r = createResampler(rate), input = tone(1, .5, 1000, rate), out = new Float32Array(RATE), wanted = tone(1, .5, 1000); r.run(input, 0, 0, out, 0, RATE);
    for (let i = 2000; i < RATE - 2000; i += 7) near(out[i], wanted[i], .003, `${rate} at ${i}`);
    // The same from a piece of the recording and in small blocks.
    const from = 4000, again = new Float32Array(3000); r.run(input.subarray(Math.floor(from * rate / RATE) - 40), Math.floor(from * rate / RATE) - 40, from, again, 0, 1000); r.run(input, 0, from + 1000, again, 1000, 2000);
    again.forEach((v, i) => near(v, out[from + i], 1e-6));
  }
  const same = new Float32Array(10); createResampler(RATE).run(Float32Array.of(1, 2, 3, 4), 100, 98, same, 0, 10); assert.deepEqual([...same], [0, 0, 1, 2, 3, 4, 0, 0, 0, 0]);
});
test('every phrase is equally loud, whatever the voice delivers', () => {
  const phrase = (level: number, rate: number) => Float32Array.from({ length: 2 * rate }, (_, i) => level * Math.sin(i * 2 * Math.PI * 170 / rate) * (.6 + .4 * Math.sin(i * 2 * Math.PI * 4 / rate)) + level * .4);
  for (const [level, rate] of [[.05, 44_100], [.6, 24_000]]) {
    const made = voice(phrase(level, rate), rate); assert.equal(made.length, 2 * RATE); near(loud(both(made)), LEVEL.speech, 1.2);
    assert.ok(made.every(v => Math.abs(v) <= TAME_VOICE.peak * 1.1)); assert.ok(Math.abs(made[0]) < .01 && Math.abs(made.at(-1)!) < .01); near(made.subarray(RATE / 2).reduce((a, b) => a + b) / made.length, 0, .003, 'no rumble');
  }
});
test('the limiter keeps the ceiling, leaves quiet sound alone and does not care about blocks', () => {
  const sound = both(tone(2, .3, 150)); for (const at of [9000, 30_000, 30_100, 95_990]) for (let i = 0; i < 9; i++) { sound[0][at + i] = 1.9; sound[1][at + i] = -2.4; }
  const run = (sizes: number[]) => { const limiter = createLimiter(sound[0].length), out: number[][] = [[], []]; inBlocks(sound[0].length, sizes, (at, count) => { const block = limiter.push(cut(sound, at, count)); for (const c of [0, 1]) for (const v of block[c]) out[c].push(v); }); return out; };
  const whole = run([96_000]); assert.equal(whole[0].length, sound[0].length); assert.ok(whole.flat().every(v => Math.abs(v) <= CEILING + 1e-6)); near(whole[0][60_000], sound[0][60_000], 2e-3); assert.equal(whole[0][2000], sound[0][2000]);
  for (const sizes of [[48_000], [7, 4801, 100], [240]]) assert.deepEqual(run(sizes), whole);
  assert.ok(20 * Math.log10(CEILING) <= -1.5);
});
test('built-in sounds are short, quiet, always the same and begin softly', () => {
  for (const kind of ['whoosh', 'hit', 'pop'] as const) {
    const { sound, lead } = cueSound(kind); assert.ok(sound.length < .6 * RATE && sound.every(Number.isFinite)); assert.ok(sound.every(v => Math.abs(v) <= .45)); assert.ok(Math.abs(sound[0]) < .02 && Math.abs(sound.at(-1)!) < .01); assert.equal(cueSound(kind).sound, sound);
    const high = sound.reduce((m, x) => Math.max(m, Math.abs(x)), 0), top = sound.findIndex(v => Math.abs(v) > .6 * high); if (kind === 'whoosh') assert.ok(top > 0 && Math.abs(top - lead) < .12 * RATE, 'it swells up to the cut'); else assert.equal(lead, 0);
  }
});
test('the gains put the voice over the game and the music, and the whole near the wanted loudness', () => {
  const hops = 40 * 200, flat = (units: number) => new Float32Array(hops).fill(10 ** ((units + .691) / 10)), talk = Array.from({ length: 6 }, (_, i) => ({ at: 1 + i * 6.4, seconds: 5 })), speech = new Float32Array(hops);
  for (const { at, seconds } of talk) speech.fill(10 ** ((LEVEL.speech + .691) / 10), at * 200, (at + seconds) * 200);
  const levels = balance({ hops, game: { power: flat(-9), peak: new Float32Array(hops).fill(.5) }, owner: new Int16Array(hops), wanted: new Float32Array(hops).fill(1), gameUnder: .4, music: { loudness: -12, alone: .16, under: .08 }, talk, speech });
  const units = (at: number, gains: ArrayLike<number>, own: number) => own + 20 * Math.log10(gains[at * 200]);
  near(units(3, levels.game, -9), -26, .5); near(units(6.7, levels.game, -9), -18, .5); near(units(3, levels.music!, -12), -35, .5); near(units(6.7, levels.music!, -12), -29, .3);
  assert.ok(levels.whole > 1 && levels.whole < 1.6); assert.equal(balance({ hops: 10, game: { power: new Float32Array(10), peak: new Float32Array(10) }, owner: new Int16Array(10).fill(-1), wanted: new Float32Array(10), gameUnder: 1, music: null, talk: [], speech: [] }).whole, 1, 'nothing to hear');
});

/** A recording made of numbers: a sink that hands out samples like the real one and remembers what was asked. */
function fakeSink(sound: Stereo, rate: number, asked: [number, number][], size = 1024) {
  return { async *samples(start = 0) {
    const mine: [number, number] = [start, start]; asked.push(mine);
    for (let at = Math.max(0, Math.floor(start * rate / size) * size); at < sound[0].length; at += size) {
      const count = Math.min(size, sound[0].length - at); mine[1] = (at + count) / rate;
      // Times come rounded to microseconds, as from a decoder.
      yield { timestamp: Math.round(at / rate * 1e6) / 1e6, sampleRate: rate, numberOfFrames: count, numberOfChannels: 2, copyTo: (to: Float32Array, { planeIndex }: { planeIndex: number }) => to.set(sound[planeIndex].subarray(at, at + count)), close() {} };
    }
  } } as unknown as AudioSampleSink;
}
const shot = (from: number, to: number, more: Partial<Shot> = {}): Shot => ({ id: `${from}`, sourceId: 'a', from, to, speed: 1, sound: 1, ...more });

test('a reader gives any place of a recording, joined from blocks or after a jump', async () => {
  const rate = 44_100, sound = both(tone(20, .5, 311, rate)), asked: [number, number][] = [], reader = new SoundReader(fakeSink(sound, rate, asked)), out = silence(3 * RATE), at = Math.round(5.123 * RATE);
  let done = 0; for (const count of [48_000, 7, 30_000, 65_993]) { await reader.read(at + done, count, out, done); done += count; }
  for (let i = 0; i < out[0].length; i += 13) near(out[0][i], .5 * Math.sin(2 * Math.PI * 311 * (at + i) / RATE), .002, `at ${i}`);
  assert.equal(asked.length, 1, 'going on needs no new start');
  await reader.read(RATE, 100, out, 0); near(out[1][50], .5 * Math.sin(2 * Math.PI * 311 * (RATE + 50) / RATE), .002); assert.equal(asked.length, 2);
  const end = silence(RATE); await reader.read(19.5 * RATE, RATE, end, 0); near(end[0][1000], .5 * Math.sin(2 * Math.PI * 311 * (19.5 * RATE + 1000) / RATE), .002); assert.ok(end[0].subarray(RATE / 2 + 40).every(v => v === 0), 'silence after the end');
});
test('the game is heard under every picture, and a piece that goes on is not faded', () => {
  const pieces = gamePieces(place({ shots: [shot(3, 5), shot(5, 7), shot(7, 8, { speed: .5 }), shot(8, 8, { hold: 1 }), shot(8, 9), shot(20, 21, { sound: 0 }), shot(21, 22), shot(22, 28, { speed: 3, sound: .25 }), shot(28, 29)], fps: 30 }), 30);
  assert.deepEqual(pieces.map(p => [p.from / RATE, p.to / RATE, p.pace, p.fadeIn, p.fadeOut]), [[0, 2, 1, true, false], [2, 4, 1, false, false], [4, 6, .5, false, false], [6, 7, 1, false, true], [7, 8, 1, true, true], [9, 10, 1, true, false], [10, 12, 1, false, true], [12, 13, 1, true, true]]);
  assert.equal(pieces[0].shift, pieces[1].shift); assert.equal(pieces[0].shift, 3 * RATE);
});
test('slow motion lowers a tone and joins its neighbours without a click', async () => {
  const shots = [shot(2, 3), shot(3, 4, { speed: .5 }), shot(4, 5)], project = { version: 1, width: 1280, height: 720, fps: 30, shots, narration: [], cards: [], cues: [], chapters: [], music: null, gameUnder: .4, logoOpacity: 0, counter: false, outro: null, title: '' } as YouTubeProject;
  const mixer = await openMixer(project, place(project), new Map([['a', new SoundReader(fakeSink(both(tone(8, .2, 400)), RATE, []))]]), [], null, 0, () => {}), out: number[] = [];
  while (out.length < mixer.length) out.push(...(await mixer.next())[0]);
  const waves = (a: number, b: number) => { let n = 0; for (let i = a * RATE + 1; i < b * RATE; i++) if (out[i - 1] < 0 && out[i] >= 0) n++; return n / (b - a); };
  near(waves(.2, .9), 400, 4); near(waves(1.2, 2.8), 200, 3); near(waves(3.1, 3.9), 400, 4);
  const step = out.slice(RATE / 2, 3.5 * RATE).reduce((most, v, i, all) => i ? Math.max(most, Math.abs(v - all[i - 1])) : 0, 0), high = out.reduce((most, v) => Math.max(most, Math.abs(v)), 0); assert.ok(step < high * 2 * Math.PI * 400 / RATE * 1.2, `no click: ${step} of ${high}`);
});
test('a whole video is mixed from parts, reading only what is shown', async () => {
  const rate = 44_100, game = tone(120, .3, 700, rate), asked: [number, number][] = [], song: [number, number][] = [], shots = [shot(100, 104), shot(104, 105, { speed: .5 }), shot(105, 111), shot(20, 28)];
  const project: YouTubeProject = { version: 1, width: 1280, height: 720, fps: 30, shots, narration: [{ id: 'x', spoken: '', shown: '', style: 'calm', at: 7, seconds: 3 }, { id: 'lost', spoken: '', shown: '', style: 'calm', at: 15, seconds: 1 }], cards: [], cues: [{ kind: 'hit', at: 5, gain: 1 }], chapters: [], music: { alone: .16, under: .08 }, gameUnder: .4, logoOpacity: 0, counter: false, outro: null, title: '' };
  const mixer = await openMixer(project, place(project), new Map([['a', new SoundReader(fakeSink(both(game), rate, asked))]]), pack([{ id: 'x', pcm: tone(3, .2, 180, 24_000), rate: 24_000 }]), new SoundReader(fakeSink(both(tone(6, .4, 90)), RATE, song)), 6, () => {});
  const out: number[] = []; for (let b = await mixer.next(); out.length < mixer.length; b = await mixer.next()) out.push(...b[0]);
  assert.equal(out.length, 20 * RATE); assert.equal((await mixer.next())[0].length, 0); assert.ok(out.every(v => Math.abs(v) <= CEILING + 1e-6));
  assert.ok(asked.reduce((sum, [a, b]) => sum + b - a, 0) < 2 * 18 + 8, 'two minutes, eighteen seconds of them used, heard twice');
  const piece = (a: number, b: number) => { const s = Float32Array.from(out.slice(a * RATE, b * RATE)); return loud([s, s]); };
  assert.ok(piece(7.5, 9.5) > piece(2, 3.5), 'the voice leads'); near(piece(4.3, 5.7), piece(2, 3.5), 2.5, 'slow motion is heard as well');
  for (let i = 0; i + .15 * RATE < out.length; i += .05 * RATE) assert.ok(out.slice(i, i + .15 * RATE).some(v => Math.abs(v) > .001), `silence at ${(i / RATE).toFixed(2)}`);
  near(piece(15, 16), piece(17, 18), .5, 'a phrase without sound pushes nothing down');
  await mixer.close();
});
test('music and game are heard from their first sample, also when the sound was read further on before', async () => {
  const sound = both(tone(8, .3, 400)), reader = new SoundReader(fakeSink(sound, RATE, [])), start = silence(RATE / 10);
  await reader.read(5 * RATE, RATE / 10, silence(RATE / 10), 0); await reader.read(0, RATE / 10, start, 0); for (const i of [30, 1000, 4000]) near(start[0][i], sound[0][i], .002, 'after a jump back to the start'); await reader.close();
  const project = { version: 1, width: 1280, height: 720, fps: 30, shots: [shot(20, 44, { sound: 0 })], narration: [], cards: [], cues: [], chapters: [], music: { alone: .16, under: .08 }, gameUnder: .4, logoOpacity: 0, counter: false, outro: null, title: '' } as YouTubeProject, song: [number, number][] = [];
  const mixer = await openMixer(project, place(project), new Map([['a', new SoundReader(fakeSink(both(tone(60, .2, 400)), RATE, []))]]), [], new SoundReader(fakeSink(both(tone(7, .4, 90)), RATE, song)), 7, () => {}), out: number[] = [];
  for (let b = await mixer.next(); out.length < mixer.length; b = await mixer.next()) out.push(...b[0]);
  await mixer.close(); for (let i = .1 * RATE; i < 21 * RATE; i += .02 * RATE) assert.ok(out.slice(i, i + .02 * RATE).some(v => Math.abs(v) > .001), `no music at ${(i / RATE).toFixed(2)} s`);
});
