import type { AudioSample, AudioSampleSink, InputAudioTrack } from 'mediabunny';
import type { ReelShot } from '../auto/sound/contracts';
import { mapMusic, type MusicMap } from '../auto/sound/music-start';
import { playShots } from '../auto/sound/gunshots';
import type { Guns } from '../auto/sound/reel-sound';
import { shotSeconds, type Shot, type Spoken, type YouTubeProject } from './contracts';
import { balance, blend, createColour, createEar, createLimiter, createRoom, cueSound, edgeGain, gain, HOP, lay, LEVEL, loudness, oneShot, RATE, resamplerFor, silence, speaking, stretch, voice, type Levels, type Stereo, type Talk } from './mix';
import { effectCues, effectSound } from './effects-sound';
import { landHits, powerOfAll, stressOf, type Hit, type Placed } from './impact';
import { aheadOf, montageOf } from './montage';
import { dropsOf, follow, pieceGain, planMusic, rideOf, sidestep, songOf, turnsOf, type Piece, type Song } from './score';
import { framesOf, killMoments, type Place } from './timeline';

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
    if (Math.max(0, from) < (this.parts[0]?.at ?? Infinity) - 2 || from > this.next + 2 * this.rate) { await this.restart(at / RATE - .01); [from, to] = span(); }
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
/** A tune with its length in seconds. */
export type Track = { reader: SoundReader; seconds: number };
/** The beat of a tune is looked for in a small copy of it: every third sample, one channel, no more than five minutes. */
const SMALL = 3, MAPPED = 300;
/** Listens to a tune once: how loud it is, where it really begins and ends, its bars. Null when less than two seconds of it sound. */
async function learn({ reader, seconds }: Track, most: number, tell: (samples: number) => void): Promise<{ song: Song; level: number; ride: Float32Array; readers: SoundReader[] } | null> {
  const size = Math.floor(Math.min(seconds * RATE, most)), ear = createEar(size), small = new Float32Array(Math.floor(Math.min(size, MAPPED * RATE) / SMALL));
  for (let at = 0; at < size; at += BLOCK) {
    const count = Math.min(BLOCK, size - at), block = silence(count), [l, r] = block;
    await reader.read(at, count, block, 0); ear.hear(block); tell(count);
    for (let i = 0, k = at / SMALL; i + SMALL <= count && k < small.length; i += SMALL, k++) small[k] = (l[i] + l[i + 1] + l[i + 2] + r[i] + r[i + 1] + r[i + 2]) / 6;
  }
  const { power, peak } = ear.heard(), quiet = Math.max(1e-4, peak.reduce((m, v) => Math.max(m, v), 0) * .01), from = peak.findIndex(v => v > quiet);
  let to = peak.length, map: MusicMap | null = null;
  while (to && peak[to - 1] <= quiet) to--;
  if (from < 0 || (to - from) * HOP <= 2 * RATE) return null;
  // Some tunes hold their breath for seconds. Between two phrases that would be a hole in the film.
  const whole = loudness(power.subarray(from, to)), least = 10 ** ((whole - 26 + .691) / 10), wide = .3 * RATE / HOP, silent: { from: number; to: number }[] = [];
  for (let i = from, sum = 0; i < to; i++) { sum += power[i] - (i - from >= wide ? power[i - wide] : 0); if (i - from >= wide && sum / wide < least) { const at = (i - wide) * HOP / RATE, end = i * HOP / RATE, last = silent.at(-1); if (last && at - last.to < 4) last.to = end; else silent.push({ from: at, to: end }); } }
  // A tune without a beat simply goes round.
  try { map = mapMusic([small, small], RATE / SMALL); } catch { /* Too short for a map. */ }
  return { song: songOf(map, from * HOP / RATE, Math.min(size, to * HOP) / RATE, silent), level: gain(Math.min(16, Math.max(-30, LEVEL.music - whole))), ride: rideOf(power, whole), readers: [reader, reader.twin()] };
}
/** The shot that brought a kill down stands out, and the ones of a burst are never all alike. */
export function accents(shots: readonly { time: number; gain: number }[], kills: readonly number[]): number[] {
  const strong = new Set(kills.map(k => { let i = shots.length - 1; while (i >= 0 && shots[i].time > k + .12) i--; return i >= 0 && shots[i].time > k - .8 ? i : -1; }));
  let n = 0;
  return shots.map(({ time, gain: own }, i) => { n = i && time - shots[i - 1].time < .35 ? n + 1 : 0; return own * gain(strong.has(i) ? 3.5 : -Math.min(2.2, n * .35) + (n % 3 === 1 ? -.7 : 0)); });
}
/** What the game sounds like: the recordings as they are, or clean shots and nothing else. */
export type Game = ReadonlyMap<string, SoundReader | null> | { shots: readonly ReelShot[]; guns: Guns };

/**
 * Hears everything once to know the loudness, then mixes block by block. Only the used seconds of the recordings are decoded,
 * and at no time more than about a second of them is kept. Clean shots are laid down block by block as well.
 */
export async function openMixer(project: YouTubeProject, places: readonly Place[], game: Game, said: readonly Said[], music: SoundReader | null, musicSeconds: number, onHeard: (share: number) => void, /** More tunes: another one for another match. */ more: readonly Track[] = []): Promise<Mixer> {
  const length = Math.round(framesOf(places) * RATE / project.fps), hops = Math.ceil(length / HOP), clean = 'shots' in game ? game : null, tracks = 'shots' in game ? new Map<string, SoundReader | null>() : game;
  const early = (aheadOf(places) ?? []).map(k => (k - places[0].shot.from) / places[0].shot.speed), hello = early.length ? places[1].start : 0;
  const pieces = gamePieces(places, project.fps).filter(p => tracks.get(p.place.shot.sourceId)), kills = [...early, ...killMoments(places)], fired = clean?.shots.map(({ time, gun, gain: own = 0 }) => ({ time, gun, gain: gain(own) }));
  if (fired) accents(fired, kills).forEach((g, i) => { fired[i].gain = g; });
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
  const tunes = music && project.music ? [{ reader: music, seconds: musicSeconds }, ...more] : [], most = length + 10 * RATE, total = length + tunes.reduce((sum, t) => sum + Math.min(most, t.seconds * RATE), 0), ear = createEar(length);
  for (let at = 0; at < length; at += BLOCK) {
    const count = Math.min(BLOCK, length - at), block = silence(count);
    await readGame(at, count, block); ear.hear(block); onHeard((at + count) / total);
  }
  const owner = new Int16Array(hops).fill(-1), wanted = new Float32Array(hops), sources = [...new Set(places.map(p => p.shot.sourceId))];
  for (const { place: { shot }, from, to } of pieces) for (let h = Math.floor(from / HOP); h < Math.min(hops, Math.ceil(to / HOP)); h++) { owner[h] = sources.indexOf(shot.sourceId); wanted[h] = shot.sound; }

  // The tunes, and where in the film which part of them sounds.
  const songs: NonNullable<Awaited<ReturnType<typeof learn>>>[] = [];
  let listened = length;
  for (const tune of tunes) { const song = await learn(tune, most, count => { listened += count; onHeard(Math.min(1, listened / total)); }); if (song) songs.push(song); }
  const film = length / RATE, effects = montageOf(project, places), starts = places.flatMap((p, i) => i && (p.shot.sourceId !== places[i - 1].shot.sourceId || p.start === hello) ? [p.start] : []);
  // The largest hits of the picture are the largest ones of the music, and without effects every kill may be one.
  const tops = effects.length ? effects.flatMap(e => e.kind === 'punch' && e.why !== 'word' ? [{ at: e.at, power: e.power }] : []) : kills.map((at, i) => ({ at, power: i && at - kills[i - 1] < 4 ? .9 : .7 }));
  const turns = turnsOf({ seconds: film, starts, kills }), drops = songs.length ? dropsOf({ seconds: film, tops }, turns) : [], stretches: { piece: Piece; reader: SoundReader }[] = [], turn = songs.map(() => 0);
  if (songs.length) for (const piece of planMusic({ seconds: film, hello }, songs.map(s => s.song), turns, drops)) stretches.push({ piece, reader: songs[piece.song].readers[turn[piece.song]++ % 2] });
  const readMusic = async (at: number, count: number, out: Stereo) => {
    for (const { piece, reader } of stretches) {
      const start = Math.round(piece.at * RATE), from = Math.max(at, start), to = Math.min(at + count, start + Math.round(piece.seconds * RATE)), { level, ride } = songs[piece.song], first = Math.round(piece.from * RATE) - start;
      if (from >= to) continue;
      const part = silence(to - from);
      await reader.read(first + from, to - from, part, 0);
      for (let i = 0; i < to - from; i++) { const h = (first + from + i) / HOP, n = Math.floor(h), a = ride[n] ?? 1, g = level * (a + ((ride[n + 1] ?? a) - a) * (h - n)) * pieceGain(piece, (from + i - start + .5) / RATE); out[0][from - at + i] += part[0][i] * g; out[1][from - at + i] += part[1][i] * g; }
    }
  };

  // Phrases are made ready one after another and forgotten; the second time they come out the same.
  const lines = project.narration.flatMap(line => { const own = said.find(s => s.id === line.id); return own?.pcm.size ? [{ start: Math.round(line.at * RATE), own }] : []; });
  const stress = new Map(lines.map(({ start, own }) => [own, gain(stressOf({ at: start / RATE, seconds: own.pcm.size / 4 / own.rate }, kills))]));
  const say = async (own: Said) => { const sound = voice(new Float32Array(await own.pcm.arrayBuffer()), own.rate), g = stress.get(own) ?? 1; for (let i = 0; i < sound.length; i++) sound[i] *= g; return sound; };
  const talk: Talk[] = [], speech = new Float32Array(hops);
  for (const { start, own } of lines) {
    const sound = await say(own), listener = createEar(sound.length);
    listener.hear([sound, sound]);
    const { power } = listener.heard(), first = Math.round(start / HOP);
    for (let i = 0; i < power.length && first + i < hops; i++) speech[first + i] += power[i];
    talk.push({ at: start / RATE, seconds: sound.length / RATE });
  }
  // One moment, one sound: where an effect brings its own, the plain one of the layout is left out.
  const extra = effectCues(effects, project.narration), near = (at: number, ...kinds: string[]) => extra.some(e => kinds.includes(e.kind) && Math.abs(e.at - at) < .35), speaks = (from: number, to: number) => talk.some(t => t.at < to && t.at + t.seconds > from);
  // A drop is led in when nobody speaks before it, and another match begins with something deep.
  const lead = drops.filter(at => !near(at, 'riser') && !speaks(at - 1.4, at)).map(at => ({ kind: 'riser' as const, at, gain: .8 })), deep = starts.filter(at => !near(at, 'boom', 'slam')).map(at => ({ kind: 'boom' as const, at, gain: speaks(at, at + .6) ? .4 : .7 }));
  const loose: Placed[] = [
    ...project.cues.filter(c => !(c.kind === 'whoosh' && near(c.at, 'whip')) && !(c.kind === 'hit' && near(c.at, 'boom', 'slam'))).map(({ kind, at, gain }) => ({ ...cueSound(kind), at, gain })),
    ...[...extra, ...lead, ...deep].map(({ kind, at, gain }) => ({ ...effectSound(kind), at, gain })),
  ].map(({ sound, lead, at, gain }) => ({ sound, start: Math.round(at * RATE) - lead, at, gain }));
  // How large a kill is says the picture; one that has nothing there is an ordinary one.
  const hits: Hit[] = kills.map(at => ({ at, power: Math.max(.3, ...effects.filter(e => Math.abs(e.at - at) < .1 && e.kind !== 'goal' && e.kind !== 'road').map(e => e.power)) }));
  let cues = loose;
  const heard = ear.heard(), share = speaking(talk, hops + 1), { level, dark } = follow({ seconds: film, kills, hello, stops: places.filter(p => p.shot.again || p.shot.hold !== undefined).map(p => ({ from: p.start, to: p.start + p.seconds })) }, drops, drops.map(at => { const p = stretches.find(s => Math.abs(s.piece.at - at) < .02); return p ? songs[p.piece.song].song.beat : 0; }), hops + 1);
  sidestep(level, [...[...extra, ...deep].filter(c => c.kind === 'boom' || c.kind === 'slam').map(c => ({ at: c.at, by: 5 * Math.min(1, c.gain + .3) })), ...(fired ?? []).map(s => ({ at: s.time, by: 2.5 }))]);
  const levels = balance({ hops, game: heard, owner, wanted, gameUnder: project.gameUnder, ...(fired ? { shot: oneShot(heard.power, fired) } : {}), music: songs.length && project.music ? { loudness: LEVEL.music, ...project.music, level } : null, talk, speech, short: under => powerOfAll(cues = landHits(hits, loose, under), hops) });

  const limiter = createLimiter(length), front = createLimiter(length), colour = createColour(share, dark), aside = createColour(share), room = createRoom(sample => starts.filter(s => s * RATE <= sample).length);
  const spoken = new Map<Said, Float32Array>();
  let position = 0;
  return {
    length, levels,
    async next() {
      if (position >= length) return silence(0);
      const at = position, count = Math.min(BLOCK, length - at), out = silence(count), raw = silence(count), voices = silence(count);
      await readGame(at, count, raw); blend(out, raw, levels.game, at);
      if (clean) room(out, at);
      for (const { sound, start, gain } of cues) lay(out, at, sound, start, gain);
      aside(out, at);
      if (levels.music) { raw[0].fill(0); raw[1].fill(0); await readMusic(at, count, raw); colour(raw, at); blend(out, raw, levels.music, at); }
      for (const [i, { start, own }] of lines.entries()) {
        if (start >= at + count || start + talk[i].seconds * RATE <= at) { if (start < at) spoken.delete(own); continue; }
        let sound = spoken.get(own);
        if (!sound) spoken.set(own, sound = await say(own));
        lay(voices, at, sound, start);
      }
      for (const channel of [...out, ...voices]) for (let i = 0; i < count; i++) channel[i] *= levels.whole;
      position += count;
      // First the rest makes room for the voice, then the sum is held under the ceiling.
      return limiter.push(front.push(out, voices));
    },
    async close() { for (const reader of [...tracks.values(), ...songs.flatMap(s => s.readers), ...more.map(t => t.reader)]) await reader?.close(); },
  };
}
