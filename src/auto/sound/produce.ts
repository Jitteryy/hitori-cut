import { RATE, type ReelShot, type Stereo, type TrackVolumes } from './contracts';
import { playShots, type GunKit } from './gunshots';
import { measure, mixdown } from './mixdown';
import { chooseStart, mapMusic, placeMusic, type MusicMap } from './music-start';

/** Everything the sound of a reel is made of, already decoded. There is no place for the recording's own sound here. */
export type Parts = {
  voice: Stereo; tune: Stereo | null; /** What is already known about this tune. */ map?: MusicMap;
  shots: readonly ReelShot[]; guns: { sprite: Float32Array; kit: GunKit } | null;
  seconds: number; volumes: TrackVolumes; kills: readonly number[]; cuts: readonly number[]; words: readonly { start: number; end: number }[];
};
export type Produced = {
  mix: Stereo; voice: Stereo; shots: Stereo | null; music: Stereo | null; map?: MusicMap; musicStart: number | null;
  /** The narration as it came, multiplied by this, is the voice track. Null when it has to be louder than its file, its peaks were tamed or it was mended. */ voiceVolume: number | null;
  report: { loudness: number; peak: number; unclear: number };
};
/** A word is clear when its consonants stand this far above everything else. */
const CLEAR = 8;

/** The shots on their own track. The attack of every one lies on the sample of its time, the tails ring on over a cut. */
export function shotTrack(shots: readonly ReelShot[], guns: Parts['guns'], seconds: number): Stereo | null {
  const length = Math.round(seconds * RATE), heard = shots.filter(s => s.time >= 0 && s.time * RATE < length - 1);
  if (!heard.length) return null;
  const placed = heard.filter(s => !s.original), one = new Float32Array(length);
  if (placed.length) {
    if (!guns) throw new Error('Звуки выстрелов не загрузились.');
    playShots(one, placed.map(({ time, gun, gain = 0 }) => ({ time, gun, gain: 10 ** (gain / 20) })), guns.sprite, guns.kit);
  }
  const out: [Float32Array, Float32Array] = [one, one.slice()];
  for (const { time, gain = 0, original } of heard) if (original) for (const c of [0, 1] as const) {
    const at = Math.round(time * RATE), k = 10 ** (gain / 20), n = Math.min(original[c].length, length - at);
    for (let i = 0; i < n; i++) out[c][at + i] += original[c][i] * k;
  }
  return out;
}

/** Every sample of the narration, from the first to the last, at one volume. */
export function checkVoice(before: Stereo, after: Stereo, volume: number): void {
  for (const c of [0, 1] as const) for (let i = 0; i < before[c].length; i++) {
    // Only silence may lie behind the end of the reel.
    if (i < after[c].length ? Math.abs(after[c][i] - before[c][i] * volume) > 1e-5 : Math.abs(before[c][i]) > 1e-3) throw new Error('Озвучка легла в ролик не целиком. Такой звук не выдаю, попробуй ещё раз.');
  }
}

/** A damaged spot of a file decodes to samples that are no numbers or are far beyond full scale. One of them is enough to silence all the rest, so the sample before it stands in. A sound without them comes back as it is. */
export function mended(sound: Stereo): Stereo {
  const broken = (v: number) => !(v > -4 && v < 4);
  const side = (samples: Float32Array) => {
    let out = samples;
    for (let i = 0; i < samples.length; i++) if (broken(samples[i])) { if (out === samples) out = samples.slice(); out[i] = i ? out[i - 1] : 0; }
    return out;
  };
  const left = side(sound[0]), right = side(sound[1]);
  return left === sound[0] && right === sound[1] ? sound : [left, right];
}

export function produce({ voice: given, tune: song, map, shots, guns, seconds, volumes, kills, cuts, words }: Parts): Produced {
  const voice = mended(given), tune = song && mended(song), fire = volumes.shots > 0 ? shotTrack(shots, guns, seconds) : null;
  let music: Stereo | null = null, musicStart: number | null = null;
  if (tune && volumes.music > 0) {
    map ??= mapMusic(tune, RATE);
    const plan = chooseStart(map, seconds, [...kills.map(time => ({ time, weight: 1 })), ...cuts.map(time => ({ time, weight: .3 }))]);
    music = placeMusic(tune, RATE, map, plan, seconds); musicStart = plan.start;
  }
  const mixed = mixdown({ voice, shots: fire, music, seconds, volumes }), { loudness, peak, words: heard } = measure(mixed, words), volume = 10 ** (mixed.gains.voice / 20);
  // A narration full of wild peaks is the only one that may change by more than its volume.
  if (!mixed.limited.voice) checkVoice(voice, mixed.voice, volume);
  return {
    mix: mixed.mix, voice: mixed.voice, shots: fire && mixed.shots, music: music && mixed.music, ...(map ? { map } : {}), musicStart,
    voiceVolume: volume <= 1 && !mixed.limited.voice && voice === given ? volume : null,
    report: { loudness, peak, unclear: heard.filter(w => w.clear < CLEAR).length },
  };
}
