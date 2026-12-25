import type {CaptionStyle, SubtitleWord, VoiceSubtitles} from './subtitles';
import type {IntroTitle} from './intro-title';
import type {KillCounter} from './kill-counter';
import type {Outro} from './outro';
import type {Grade} from './grade';
export type FitMode = 'blur' | 'crop' | 'contain';
export type OutputFormat = 'vertical' | 'landscape';
export type Candidate = { time: number; score: number; reason: 'audio' | 'motion' | 'manual' | 'fallback' };
export type VideoSource = {
  id: string;
  file: File;
  url: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  candidates: Candidate[];
  analyzed: boolean;
  audioAvailable: boolean | null;
};
export type MusicAnalysis = { bpm: number | null; confidence: number; beats: number[]; waveform: number[]; duration: number };
export type MusicSource = { file: File; url: string; name: string; duration: number; analysis: MusicAnalysis | null };
/** A short push towards the middle of the picture. `at` is a source time, so splitting or trimming the piece keeps it in place. */
export type Punch = { at: number; scale: number };
export type Pan = readonly (readonly [at: number, x: number])[];
export type Segment = { id: string; sourceId: string; start: number; duration: number; score: number; reason: Candidate['reason']; punch?: Punch;
  /** The narrow window goes after an enemy at the side: source times and how far it stands from the middle, in heights of what is seen. */
  pan?: Pan;
  /** Source times of confirmed eliminations, counted aloud on the picture. */
  kills?: number[];
  /** The light of the whole piece, corrected once. */
  grade?: Grade };
export type AudioRange = { start: number; duration: number };
export type SoundLayer = { soundId: string; name: string; start: number; volume: number };
export type ExportSoundLayer = Omit<SoundLayer, 'name'> & { file: File };
/** 48 keeps the even motion of recordings made at 38 to 49 frames a second. */
export type OutputFps = 30 | 48 | 60;
export type EditSettings = {
  /** Additional overlapping audio, positioned in seconds on the composed edit timeline. */
  soundLayers?: SoundLayer[];
  /** Full-length timeline rather than a highlight montage. */
  keepFullVideo?: boolean;
  /** Explicit opt-in to ordered cuts in a full-length timeline. */
  videoCuts?: boolean;
  /** Source-timed transcript bound to the content hash of the selected sound. */
  voiceSubtitles?: VoiceSubtitles;
  /** Optional title burned into the center of the opening two seconds. */
  introTitle?: IntroTitle;
  /** Height and motion of the captions. Absent keeps the original look. */
  captions?: CaptionStyle;
  /** Width / height of the sharp picture over the blurred fill. Absent shows the whole frame. */
  pictureShape?: number;
  /** Share of the height that is cut away at the top of every recording: somebody's channel or the name of another cheat. The rest is the picture. */
  cutTop?: number;
  /** The same at the bottom, where the game writes its version. */
  cutBottom?: number;
  /** Counts the eliminations marked in the pieces. Absent shows no counter. */
  killCounter?: KillCounter;
  /** An invitation over the last seconds of the video. */
  outro?: Outro;
  /** Zero disables the supplied transparent hsoftt corner branding. */
  logoOpacity?: number;
  /** Middle of that mark in an upright video as a share of the height. Absent keeps the usual place. */
  logoY?: number;
  duration: number;
  format: OutputFormat;
  fit: FitMode;
  cropX: number;
  resolution: 720 | 1080;
  fps: OutputFps;
  musicStart: number;
  /** Kept spans of selected music in absolute source seconds, in playback order. */
  musicRanges?: AudioRange[];
  musicVolume: number;
  gameVolume: number;
  bpm: number | null;
};
export type TaskProgress = { progress: number; message: string };
export type ProgressCallback = (state: TaskProgress) => void;
export type AnalyzeOptions = { signal?: AbortSignal; onProgress?: ProgressCallback };
export type ExportRequest = {
  sources: VideoSource[];
  segments: Segment[];
  music: MusicSource | null;
  soundLayers?: ExportSoundLayer[];
  /** Requested burn-in words in output seconds. */
  subtitles?: SubtitleWord[];
  /** Export-only: trim the audio mix at the picture end instead of holding the last frame. */
  endWithVideo?: boolean;
  settings: EditSettings;
  signal?: AbortSignal;
  onProgress?: ProgressCallback;
};
export type ExportResult = { blob: Blob; fileName: string; width: number; height: number; duration: number };
