import type { AudioSample, AudioSampleSink, InputAudioTrack } from 'mediabunny';
import type { ReelShot } from '../auto/sound/contracts';
import { playShots } from '../auto/sound/gunshots';
import type { Guns } from '../auto/sound/reel-sound';
import { shotSeconds, type Shot, type Spoken, type YouTubeProject } from './contracts';
import { balance, blend, createEar, createLimiter, cueSound, edgeGain, gain, HOP, lay, loopGain, loopPieces, loudness, oneShot, RATE, resamplerFor, silence, stretch, voice, type Levels, type Stereo, type Talk } from './mix';
import { effectCues, effectSound } from './effects-sound';
import { montageOf } from './montage';
import { framesOf, type Place } from './timeline';

/** Reads any place of a sound track as 48 kHz stereo and keeps only what the next block needs. Going on where the last block ended costs no new start. */
export class SoundReader {
  private iterator?: AsyncGenerator<AudioSample, void, unknown>;
  private parts: { at: number; sound: Stereo }[] = [];
  private rate = 0; private next = 0; private ended = false;
  constructor(private readonly sink: AudioSampleSink) {}
  static async open(track: InputAudioTrack | null): Promise<SoundReader | null> {
    if (!track || !await track.canDecode()) return null;
    const { AudioSampleSink } = await import('mediabunny');
    return new SoundReader(new AudioSampleSink(track));
  }
  /** Another reader of the same track, with a place of its own. */
  twin(): SoundReader { return new SoundReader(this.sink); }
  private async pull(): Promise<void> {
    const { done, value } = await this.iterator!.next();
    if (done) { this.ended = true; return; }
    try {
      const { sampleRate, numberOfFrames: length, numberOfChannels } = value;
      if (sampleRate !== this.rate) { this.rate = sampleRate; this.parts = []; this.next = -1; }
      // Times are rounded to microseconds; samples that follow each other must not lose or repeat one.
      const stated = Math.round(value.timestamp * sampleRate), at = this.next >= 0 && Math.abs(stated - this.next) <= 2 ? this.next : stated, sound = silence(length);
      value.copyTo(sound[0], { planeIndex: 0, format: 'f32-planar' });
      if (numberOfChannels > 1) value.copyTo(sound[1], { planeIndex: 1, format: 'f32-planar' }); else sound[1].set(sound[0]);
      this.parts.push({ at, sound }); this.next = at + length;
    } finally { value.close(); }
  }
  private async restart(seconds: number): Promise<void> {
    await this.iterator?.return();
    this.parts = []; this.next = -1; this.ended = false;
    this.iterator = this.sink.samples(Math.max(0, seconds));
    while (!this.parts.length && !this.ended) await this.pull();
  }
  /** Writes `count` samples that begin at sample `at` of the track's 48 kHz clock. Before the start and after the end is silence. */
  async read(at: number, count: number, out: Stereo, offset: number): Promise<void> {
    if (!count) return;
    const span = () => { const reach = resamplerFor(this.rate).reach + 1, k = this.rate / RATE; return [Math.floor(at * k) - reach, Math.ceil((at + count) * k) + reach]; };
    if (!this.iterator) await this.restart(at / RATE - .01);
    if (!this.rate) return;
    let [from, to] = span();
    if (from < (this.parts[0]?.at ?? Infinity) - 2 && from > 0 || from > this.next + 2 * this.rate) { await this.restart(at / RATE - .01); [from, to] = span(); }
    while (!this.ended && this.next < to) {
      await this.pull();
      while (this.parts.length > 1 && this.parts[1].at <= from) this.parts.shift();
    }
    const near = silence(to - from), run = resamplerFor(this.rate).run;
    for (const { at: start, sound } of this.parts) for (const c of [0, 1]) {
      const skip = Math.max(0, from - start), room = to - Math.max(from, start);
      if (skip < sound[c].length && room > 0) near[c].set(sound[c].subarray(skip, skip + room), Math.max(0, start - from));
    }
    run(near[0], from, at, out[0], offset, count); run(near[1], from, at, out[1], offset, count);
    while (this.parts.length > 1 && this.parts[1].at <= to - 2 * resamplerFor(this.rate).reach - 4) this.parts.shift();
  }
  async close(): Promise<void> { this.parts = []; await this.iterator?.return(); this.iterator = undefined; }
}

/** Slow motion sounds slow and low, like in every game. Under a held or a hurried picture the sound runs on as it was: chipmunks help nobody, and silence sounds like a fault. */
const paceOf = ({ hold, speed }: Shot) => hold !== undefined || speed > 1 ? 1 : speed;
/** Where the sound of a shot stops in the recording. */
const quietAt = (shot: Shot) => shot.from + shotSeconds(shot) * paceOf(shot);
/** The places where the game is heard, in samples of the finished video. */
export function gamePieces(places: readonly Place[], fps: number): { place: Place; from: number; to: number; shift: number; pace: number; fadeIn: boolean; fadeOut: boolean }[] {
  const joined = (a?: Place, b?: Place) => !!a && !!b && a.shot.sound > 0 && b.shot.sound > 0 && a.shot.sourceId === b.shot.sourceId && Math.abs(b.shot.from - quietAt(a.shot)) < .003;
  return places.flatMap((place, i) => place.shot.sound > 0 ? [{
    place, from: Math.round(place.first * RATE / fps), to: Math.round((place.first + place.frames) * RATE / fps),
    // Sample of the recording minus sample of the video: the same number for pieces that go on.
    shift: Math.round((place.shot.from - place.exact) * RATE), pace: paceOf(place.shot),
    fadeIn: !joined(places[i - 1], place), fadeOut: !joined(place, places[i + 1]),
  }] : []);
}

/** Speech stays outside of the memory until its phrase comes. */
export type Said = { id: string; rate: number; pcm: Blob };
export const pack = (spoken: readonly Spoken[]): Said[] => spoken.map(({ id, rate, pcm }) => ({ id, rate, pcm: new Blob([pcm]) }));

export type Mixer = { /** Samples of the whole sound. */ length: number; levels: Levels; /** The next block, finished. Empty when everything has been given. */ next(): Promise<Stereo>; close(): Promise<void> };
export const BLOCK = RATE;
/** What the game sounds like: the recordings as they are, or clean shots and nothing else. */
export type Game = ReadonlyMap<string, SoundReader | null> | { shots: readonly ReelShot[]; guns: Guns };

/**
 * Hears everything once to know the loudness, then mixes block by block. Only the used seconds of the recordings are decoded,
 * and at no time more than about a second of them is kept. Clean shots are laid down block by block as well.
 */
export async function openMixer(project: YouTubeProject, places: readonly Place[], game: Game, said: readonly Said[], music: SoundReader | null, musicSeconds: number, onHeard: (share: number) => void): Promise<Mixer> {
  const length = Math.round(framesOf(places) * RATE / project.fps), hops = Math.ceil(length / HOP), clean = 'shots' in game ? game : null, tracks = 'shots' in game ? new Map<string, SoundReader | null>() : game;
  const pieces = gamePieces(places, project.fps).filter(p => tracks.get(p.place.shot.sourceId)), fired = clean?.shots.map(({ time, gun, gain: own = 0 }) => ({ time, gun, gain: gain(own) }));
  const readGame = async (at: number, count: number, out: Stereo) => {
    if (clean) { playShots(out[0], fired!, clean.guns.sprite, clean.guns.kit, 1, at); out[1].set(out[0]); return; }
    for (const p of pieces) {
      const from = Math.max(at, p.from), to = Math.min(at + count, p.to), size = p.to - p.from;
      if (from >= to) continue;
      const track = tracks.get(p.place.shot.sourceId)!;
      if (p.pace === 1) await track.read(from + p.shift, to - from, out, from - at);
      else {
        const spot = (i: number) => p.place.shot.from * RATE + (i - p.place.exact * RATE) * p.pace, first = Math.floor(spot(from)) - 1, near = silence(Math.floor(spot(to - 1)) + 3 - first);
        await track.read(first, near[0].length, near, 0);
        for (const c of [0, 1]) stretch(near[c], out[c], from - at, to - from, spot(from) - first, p.pace);
      }
      for (let i = from; i < to; i++) { const g = edgeGain(i - p.from, size, p.fadeIn, p.fadeOut); if (g < 1) { out[0][i - at] *= g; out[1][i - at] *= g; } }
    }
  };

  // The game, as it will be cut.
  const total = length + (music ? Math.min(length, musicSeconds * RATE) : 0), ear = createEar(length);
  for (let at = 0; at < length; at += BLOCK) {
    const count = Math.min(BLOCK, length - at), block = silence(count);
    await readGame(at, count, block); ear.hear(block); onHeard((at + count) / total);
  }
  const owner = new Int16Array(hops).fill(-1), wanted = new Float32Array(hops), sources = [...new Set(places.map(p => p.shot.sourceId))];
  for (const { place: { shot }, from, to } of pieces) for (let h = Math.floor(from / HOP); h < Math.min(hops, Math.ceil(to / HOP)); h++) { owner[h] = sources.indexOf(shot.sourceId); wanted[h] = shot.sound; }

  // The track: how loud it is and where it really begins and ends.
  let track: { from: number; length: number; loudness: number; readers: SoundReader[] } | null = null;
  if (music && project.music) {
    const size = Math.floor(Math.min(musicSeconds * RATE, length + 10 * RATE)), listener = createEar(size), first = music;
    for (let at = 0; at < size; at += BLOCK) { const count = Math.min(BLOCK, size - at), block = silence(count); await first.read(at, count, block, 0); listener.hear(block); onHeard(Math.min(1, (length + at) / total)); }
    const { power, peak } = listener.heard(), quiet = Math.max(1e-4, peak.reduce((m, v) => Math.max(m, v), 0) * .01), from = peak.findIndex(v => v > quiet);
    let to = peak.length;
    while (to && peak[to - 1] <= quiet) to--;
    // Less than two seconds of sound is not a track.
    if (from >= 0 && (to - from) * HOP > 2 * RATE) track = { from: from * HOP, length: Math.min(size, to * HOP) - from * HOP, loudness: loudness(power.subarray(from, to)), readers: [first, first.twin()] };
  }
  const readMusic = async (at: number, count: number, out: Stereo) => {
    const { from, length: size, readers } = track!, fade = 1.2 * RATE;
    for (const piece of loopPieces(at, count, size)) {
      const part = silence(piece.count);
      await readers[piece.pass % 2].read(from + piece.from, piece.count, part, 0);
      for (let i = 0; i < piece.count; i++) {
        const now = at + piece.offset + i, g = loopGain(piece.pass, piece.from + i, size) * Math.min(1, (now + .5) / 1440, (length - now) / fade);
        out[0][piece.offset + i] += part[0][i] * g; out[1][piece.offset + i] += part[1][i] * g;
      }
    }
  };

  // Phrases are made ready one after another and forgotten; the second time they come out the same.
  const lines = project.narration.flatMap(line => { const own = said.find(s => s.id === line.id); return own?.pcm.size ? [{ start: Math.round(line.at * RATE), own }] : []; });
  const say = async ({ rate, pcm }: Said) => voice(new Float32Array(await pcm.arrayBuffer()), rate);
  const talk: Talk[] = [], speech = new Float32Array(hops);
  for (const { start, own } of lines) {
    const sound = await say(own), listener = createEar(sound.length);
    listener.hear([sound, sound]);
    const { power } = listener.heard(), first = Math.round(start / HOP);
    for (let i = 0; i < power.length && first + i < hops; i++) speech[first + i] += power[i];
    talk.push({ at: start / RATE, seconds: sound.length / RATE });
  }
  const heard = ear.heard();
  const levels = balance({ hops, game: heard, owner, wanted, gameUnder: project.gameUnder, ...(fired ? { shot: oneShot(heard.power, fired) } : {}), music: track && project.music ? { loudness: track.loudness, ...project.music } : null, talk, speech });

  // One moment, one sound: where an effect brings its own, the plain one of the layout is left out.
  const extra = effectCues(montageOf(project, places), project.narration), near = (at: number, ...kinds: string[]) => extra.some(e => kinds.includes(e.kind) && Math.abs(e.at - at) < .35);
  const limiter = createLimiter(length), cues = [
    ...project.cues.filter(c => !(c.kind === 'whoosh' && near(c.at, 'whip')) && !(c.kind === 'hit' && near(c.at, 'boom', 'slam'))).map(({ kind, at, gain }) => ({ ...cueSound(kind), at, gain })),
    ...extra.map(({ kind, at, gain }) => ({ ...effectSound(kind), at, gain })),
  ].map(({ sound, lead, at, gain }) => ({ sound, start: Math.round(at * RATE) - lead, gain }));
  const spoken = new Map<Said, Float32Array>();
  let position = 0;
  return {
    length, levels,
    async next() {
      if (position >= length) return silence(0);
      const at = position, count = Math.min(BLOCK, length - at), out = silence(count), raw = silence(count);
      await readGame(at, count, raw); blend(out, raw, levels.game, at);
      if (track && levels.music) { raw[0].fill(0); raw[1].fill(0); await readMusic(at, count, raw); blend(out, raw, levels.music, at); }
      for (const [i, { start, own }] of lines.entries()) {
        if (start >= at + count || start + talk[i].seconds * RATE <= at) { if (start < at) spoken.delete(own); continue; }
        let sound = spoken.get(own);
        if (!sound) spoken.set(own, sound = await say(own));
        lay(out, at, sound, start);
      }
      for (const { sound, start, gain } of cues) lay(out, at, sound, start, gain);
      for (const channel of out) for (let i = 0; i < count; i++) channel[i] *= levels.whole;
      position += count;
      return limiter.push(out);
    },
    async close() { for (const reader of [...tracks.values(), ...track?.readers ?? []]) await reader?.close(); },
  };
}
