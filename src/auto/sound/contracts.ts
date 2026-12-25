import type { Area } from '../events';
import type { Loudness } from '../gunfire';
import type { GunClass } from './gunshots';

/** Planar 48 kHz stereo. Everything about the reel's sound works on this. */
export type Stereo = readonly [Float32Array, Float32Array];
export const RATE = 48000;

/** One own shot on the time line of the finished reel. */
export type ReelShot = { time: number; gun: GunClass; /** Decibels. */ gain?: number; /** The recording's own shot, already cleaned and starting at its attack. Without it a clean gunshot of the kit is placed. */ original?: Stereo };
/** How the shots of the chosen pieces were found. */
export type ShotsFound = { shots: ReelShot[]; /** Where the times come from: the ammo counter, the light at the muzzle, both, or only the sound, which may be out of step with the picture. */ by: 'counter' | 'flash' | 'mixed' | 'sound' | 'none'; /** Where the numbers of rounds stand in the recordings: nothing should lie over them. */ rounds?: Area[] };

/** A piece of a recording as it stands in the reel. */
export type SoundPiece = { file: File; /** Seconds in the recording. */ start: number; duration: number; /** Seconds in the reel. */ at: number; /** Pictures a second in the reel. */ fps?: number; /** How fast the picture runs, 1 when it is left out. The shots come nearer together or further apart with it, each one sounds as always. */ speed?: number; /** The speed of the piece before, when the picture goes on from it without a cut. */ joined?: number; /** Of its shots, in decibels. */ gain?: number; /** Places where the recording itself was already cut, in its own time. */ joints?: readonly number[]; /** How loud the recording is, for pieces without a readable counter. It is only looked at and never gets into the reel. */ sound?: Loudness | null };

/** 1 is the automatic balance, 0 switches a track off, 2 is the loudest. */
export type TrackVolumes = { shots: number; music: number };
export type SoundRequest = {
  pieces: SoundPiece[]; voice: File; tune: { file: File; name: string } | null; /** Whole reel in seconds. */ seconds: number; volumes: TrackVolumes;
  /** Kills and cuts in reel time: the tune starts so that its drop falls on the first kill. */
  kills: number[]; cuts: number[]; words: { start: number; end: number }[];
  /** Shots that are already known, when only the tune or the volumes change. */
  known?: ShotsFound;
  signal: AbortSignal; onProgress?: (note: string, fraction: number | null) => void;
};
/** A finished track as a file, with the ID it would have in the sound library. */
export type SoundTrack = { file: File; soundId: string };
export type ReelSound = {
  /** The finished sound of the reel, one WAV. Narration, shots and music, nothing else. */ mix: File;
  /** The same as three separate tracks: together they give the mix. */ tracks: { voice: SoundTrack; shots: SoundTrack | null; music: SoundTrack | null };
  /** The untouched narration at this volume is the voice track. Null when it needs more than that, then the track itself has to be used. */ voiceVolume: number | null;
  /** Null when the shots are switched off and nobody has looked for them yet. */
  found: ShotsFound | null; /** Where the tune begins, in seconds. */ musicStart: number | null;
  report: { loudness: number; peak: number; /** Words that are less than 8 dB above the rest. */ unclear: number };
};
