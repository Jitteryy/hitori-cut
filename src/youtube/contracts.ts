import type { Outro } from '../outro';
import type { Clip } from '../metro-feed';
import type { Area } from '../auto/events';
import type { Scan } from '../auto/scan';
import type { Loudness } from '../auto/gunfire';
import type { Range } from '../auto/shots';
import type { Pace } from './bragger';
import type { Fire } from './fire';

/**
 * A long horizontal video for YouTube: whole matches in their own order, a Russian narrator, music and a cover.
 * Everything in this folder stands beside the short vertical reel and shares only its detector and its drawing.
 *
 *   recordings -> scan -> outline (what is told and shown) -> speech -> layout (seconds) -> render
 */

/** One recording that was looked through. */
export type Material = { id: string; name: string; file: File; scan: Scan; /** Known when it came from the feed. */ clip?: Clip;
  /** Loading pictures and frozen moments, and the moments of the player's own shots. Absent when nobody has looked. */
  still?: readonly Range[]; fired?: readonly number[] };

/** Seconds of one recording at one speed. Slow motion and a held picture are pieces of their own, so neighbours join without a jump. */
export type Shot = {
  id: string; sourceId: string;
  /** Source seconds. For a held picture both are the same moment. */
  from: number; to: number;
  /** .4 to 4. */
  speed: number;
  /** Seconds to hold the picture at `from`. Absent for moving pictures. */
  hold?: number;
  /** A slow camera: scale at the first and the last frame, and the point it goes to as shares of the picture. */
  zoom?: { from: number; to: number; x: number; y: number };
  /** Source times of confirmed eliminations of the player. They are counted on the picture. */
  kills?: number[];
  /** A second look at what was just seen (tricks.ts). Nothing in it is counted again. */
  again?: true;
  /** Gain of the game's sound, 0..1.5. Slow motion plays the sound of a recording slower, under a held picture and a hurried piece it runs on at its own speed. Clean shots follow the picture (fire.ts). */
  sound: number;
};

/** One phrase of the narrator. */
export type Line = {
  id: string;
  /** What is spoken. A plus stands before a stressed vowel, numbers are written as words. */
  spoken: string;
  /** The same phrase for the subtitles file, with normal numbers and without marks. */
  shown: string;
  style: 'calm' | 'lively';
  /** These words are heard inside a recorded phrase: its marked text, their first word and the one after the last. */
  cut?: { of: string; from: number; to: number };
};
/** Speech of one phrase, one channel, -1..1, silence at both ends cut off. */
export type Spoken = { id: string; pcm: Float32Array<ArrayBuffer>; rate: number; /** Only for recorded phrases: when every word sounds, in seconds from the first sample. */ words?: readonly Word[] };
/** A word as it is written, with its punctuation. */
export type Word = { word: string; from: number; to: number };

/** A phrase at its place in the finished video. */
export type Narration = Line & { at: number; seconds: number };
/** Big words over the picture. `chapter` is a title in the lower left, `accent` two or three words above the crosshair: lower down stand the kill notice and the weapons. */
export type Card = { kind: 'chapter' | 'accent'; at: number; seconds: number; text: string; /** A smaller line under a chapter title. */ note?: string };
/** Quiet built-in sounds, made in code. */
export type Cue = { kind: 'whoosh' | 'hit' | 'pop'; at: number; gain: number };
export type Calm = { from: number; to: number; what: 'loot' | 'way' };
export type Chapter = { at: number; title: string };
/** What stands before the film itself (opening.ts). Its pieces are the first shots, without kills of their own: those count where they are told. Times are seconds of the film. */
export type Opening = {
  kind: 'stop' | 'bet' | 'run';
  /** Here the film itself begins. */
  seconds: number;
  /** Eliminations shown in advance. */
  hits: number[];
  /** Painted words. `big`: for them alone the picture stands. */
  words: { at: number; seconds: number; text: string; note?: string; big?: true }[];
  /** The picture stands and has no colour. `hush`: there is no sound either. */
  stop?: { from: number; to: number; hush: boolean };
  /** The fight that was stopped: its recording and the second of the kill. It is shown to its end later. */
  waits?: { sourceId: string; at: number };
  /** So many eliminations are promised. */
  goal?: number;
};

/** Everything the renderer needs besides the files. Plain data. */
export type YouTubeProject = {
  version: 1;
  width: 1920 | 1280; height: 1080 | 720; fps: 30 | 60;
  shots: Shot[];
  /** Share of the height that goes at the top of a recording, by its id: somebody else's name stands there. */
  trims?: Record<string, number>;
  /** Where somebody's words stay in the picture of a recording, by its id, as shares of it. Accents keep away from them. */
  marks?: Record<string, Area[]>;
  /** Small lines of another cheat in a corner of a recording, as shares of it: they are blurred all the time. */
  covers?: Record<string, Area[]>;
  narration: Narration[];
  cards: Card[]; cues: Cue[]; chapters: Chapter[];
  /** Gain of the music alone and under speech, null without music. The track repeats when it is shorter than the video. */
  music: { alone: number; under: number } | null;
  /** Gain of the game under speech relative to its own gain. */
  gameUnder: number;
  logoOpacity: number; counter: boolean;
  /** The invitation over the last seconds. */
  outro: Outro | null;
  title: string;
  /** Whole recordings in their own order: one match or several. */
  whole?: true;
  opening?: Opening;
  /** Seconds of the film in which nobody is fought: a window with things to take, or the way to the next one. Little comic cards go there. */
  calm?: Calm[];
  /** Montage effects on kills, cuts and slow motion (montage.ts), and how many of them. Absent without them. */
  effects?: 'calm' | 'normal' | 'max';
};

export type Outline = {
  title: string;
  /** Every phrase in order. The person may change the words before the video is made. */
  lines: Line[];
  /** Private to whole.ts: which pictures belong to which phrases. */
  beats: readonly unknown[];
  /** Facts for the panel. */
  facts: { eliminations: number; knocks: number; recordings: number; /** The length of the video with guessed lengths of speech. */ seconds: number };
};
export type StoryOptions = { narrator: boolean; look: number; logoOpacity: number; counter: boolean; outro: Outro | null; music: boolean;
  /** `recorded`: the game is heard as it was recorded. `before`: lines of the films made earlier, the latest last. `titles`: the titles they had. `voice`: how long lines really take, known from the films before. */
  whole: { recorded: boolean; before: readonly string[]; titles?: readonly string[]; voice?: Pace } };

export type Progress = (progress: number, note: string) => void;
export type RenderFiles = {
  recordings: ReadonlyMap<string, File>; speech: readonly Spoken[]; music?: File; /** Other tunes for the matches after the first one. */ more?: readonly File[];
  /** With this the game is made of clean shots at these moments, and the sound of the recordings is not even opened. Without it the recordings are heard as they are. */
  fire?: { seen: Fire; loud?: ReadonlyMap<string, Loudness | null> };
};
export type Rendered = { file: Blob; seconds: number; width: number; height: number; fps: number };

/** The limits of this mode. */
export const LIMITS = { recordings: 16, recordingSeconds: 40 * 60, minimum: 45, maximum: 25 * 60, phrase: 260 } as const;
/** A whole match: the film is at least so long when the recording has enough to show, and a recording from this length on is taken for a whole match. */
export const WHOLE = { film: 10 * 60, recording: 8 * 60 } as const;
/** What may be said about the recordings of a film: one match from its first to its last minute, and a cheat that is seen in the picture. The feed only has clips with one. */
export const proven = (used: readonly Material[]): { whole: boolean; sight: boolean } => ({ whole: used.length === 1 && used[0].scan.duration >= WHOLE.recording, sight: used.length > 0 && used.every(m => !!m.clip) });
/** The person has to do something. The text says what. */
/** The disk is full. Another try would only meet the same. */
export class RoomProblem extends Error {}
export class StoryProblem extends Error {}
/** The length of a shot in the finished video. */
export const shotSeconds = (shot: Pick<Shot, 'from' | 'to' | 'speed' | 'hold'>): number => shot.hold ?? (shot.to - shot.from) / shot.speed;

/* Signatures the parts agree on:
 *   whole.ts     outlineWhole(material: readonly Material[], options: StoryOptions, seed?: number): Outline      throws StoryProblem
 *                layOutWhole(outline: Outline, material: readonly Material[], spoken: readonly Spoken[], options: StoryOptions): YouTubeProject
 *   texts.ts     srt(project): string; chapterList(project): string; description(project, material): string
 *   speech.ts    speak(lines: readonly Line[], signal: AbortSignal, onProgress: Progress): Promise<Spoken[]>
 *   timeline.ts  place(project): { shot: Shot; start: number; seconds: number }[]; lengthOf(project): number; checkProject(project, seconds of every recording): void (throws)
 *   render.ts    renderYouTube(project, files: RenderFiles, options: { signal: AbortSignal; onProgress: Progress }): Promise<Rendered>
 */
