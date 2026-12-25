import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioSampleSink } from 'mediabunny';
import type { Shot, YouTubeProject } from '../src/youtube/contracts';
import { RATE, type Stereo } from '../src/youtube/mix';
import { openMixer, SoundReader } from '../src/youtube/sound';
import { place } from '../src/youtube/timeline';

const tone = (seconds: number, height: number, frequency = 440, rate = RATE) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => height * Math.sin(2 * Math.PI * frequency * i / rate));
const both = (sound: Float32Array<ArrayBuffer>): Stereo => [sound, sound.slice()];
function fakeSink(sound: Stereo, rate: number, size = 1024) {
  return { async *samples(start = 0) {
    for (let at = Math.max(0, Math.floor(start * rate / size) * size); at < sound[0].length; at += size) {
      const count = Math.min(size, sound[0].length - at);
      yield { timestamp: Math.round(at / rate * 1e6) / 1e6, sampleRate: rate, numberOfFrames: count, numberOfChannels: 2, copyTo: (to: Float32Array, { planeIndex }: { planeIndex: number }) => to.set(sound[planeIndex].subarray(at, at + count)), close() {} };
    }
  } } as unknown as AudioSampleSink;
}
const shot = (from: number, to: number, more: Partial<Shot> = {}): Shot => ({ id: `${from}`, sourceId: 'a', from, to, speed: 1, sound: 1, ...more });
const project = (shots: Shot[], more: Partial<YouTubeProject> = {}): YouTubeProject => ({ version: 1, width: 1280, height: 720, fps: 30, shots, narration: [], cards: [], cues: [], chapters: [], music: null, gameUnder: .4, logoOpacity: 0, counter: false, outro: null, title: '', ...more });
const rms = (x: ArrayLike<number>, a: number, b: number) => { let s = 0; for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) s += x[i] ** 2; return Math.sqrt(s / ((b - a) * RATE)); };
const envelope = (x: ArrayLike<number>, step = .25) => { const all: string[] = []; for (let t = 0; t + step <= x.length / RATE + 1e-9; t += step) all.push(rms(x, t, t + step).toFixed(3)); return all.join(' '); };
const render = async (p: YouTubeProject, game: Map<string, SoundReader | null>, music: SoundReader | null, seconds: number) => { const mixer = await openMixer(p, place(p), game, [], music, seconds, () => {}), out: number[] = []; for (let b = await mixer.next(); b[0].length || out.length < mixer.length; b = await mixer.next()) { for (const v of b[0]) out.push(v); if (out.length >= mixer.length) break; } return out; };

for (const rate of [48_000, 44_100]) test(`music that begins at once is heard from the first second, ${rate}`, async () => {
  const p = project([shot(0, 20, { sound: 0 })], { music: { alone: .16, under: .08 } });
  const out = await render(p, new Map([['a', null]]), new SoundReader(fakeSink(both(tone(6, .4, 440, rate)), rate)), 6);
  console.log(rate, 'music 6 s, film 20 s, rms by .25 s:', envelope(out));
  assert.ok(rms(out, .1, .9) > .5 * rms(out, 2, 3), `first second ${rms(out, .1, .9)} against ${rms(out, 2, 3)}`);
});
for (const rate of [48_000, 44_100]) test(`a recording shown from its beginning is heard from the first second, ${rate}`, async () => {
  const p = project([shot(0, 5)]);
  const out = await render(p, new Map([['a', new SoundReader(fakeSink(both(tone(10, .3, 440, rate)), rate))]]), null, 0);
  console.log(rate, 'recording from 0, rms by .25 s:', envelope(out));
  assert.ok(rms(out, .1, .9) > .5 * rms(out, 2, 3), `first second ${rms(out, .1, .9)} against ${rms(out, 2, 3)}`);
});
test('a recording shown from its beginning after another one', async () => {
  const p = project([shot(3, 5.5, { sourceId: 'b' }), shot(0, 5)]);
  const out = await render(p, new Map([['a', new SoundReader(fakeSink(both(tone(10, .3)), RATE))], ['b', new SoundReader(fakeSink(both(tone(10, .3)), RATE))]]), null, 0);
  console.log('second recording from 0 at 2.5 s:', envelope(out));
  assert.ok(rms(out, 2.6, 2.95) > .5 * rms(out, 4, 5));
});
test('the first piece lies behind the end of the sound', async () => {
  const p = project([shot(8, 9), shot(1, 5)]);
  const out = await render(p, new Map([['a', new SoundReader(fakeSink(both(tone(7, .3)), RATE))]]), null, 0);
  console.log('teaser behind the end of the sound:', envelope(out));
  assert.ok(rms(out, 2, 4) > .01);
});
