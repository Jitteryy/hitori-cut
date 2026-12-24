import type { EditSettings, ExportRequest, MusicSource, OutputFps, VideoSource } from '../contracts';
import type { SubtitleWord } from '../subtitles';
import { DEFAULT_KILL_COUNTER, MAX_MARKS } from '../kill-counter';
import type { Outro } from '../outro';
import { DEFAULT_SETTINGS } from '../project';
import { loudnessBetween } from './gunfire';
import { chooseLook, type FrameChoice } from './layout';
import { confirmed, type AutoEdit } from './plan';
import type { Scan } from './scan';
import { covered } from './screen';
import { titleLines } from './titles';

/** The narration plus a short live ending, in whole frames. */
export function reelSeconds(voice: number, fps: OutputFps): number { return Math.round((voice + .4) * fps) / fps; }
/**
 * The rate of the recording itself: sixty frames only when it really has them, so nothing is shown twice to look smoother.
 * A few recordings have 39 to 48. Thirty would throw every third frame away and the camera would turn in jerks.
 */
export const outputFps = (scans: readonly Pick<Scan, 'fps'>[]): OutputFps => { const rate = Math.min(...scans.map(s => s.fps)); return rate >= 50 ? 60 : rate >= 38 ? 48 : 30; };

/** Game sound that stays under the voice whatever the recording's own level was. */
export function gameVolume(edit: AutoEdit, scans: ReadonlyMap<string, Scan>, voiceLevel: number): number {
  let energy = 0, seconds = 0;
  for (const piece of edit.segments) {
    const level = loudnessBetween(scans.get(piece.sourceId)?.sound ?? null, piece.start, piece.start + piece.duration);
    if (level > -90) { energy += 10 ** (level / 10) * piece.duration; seconds += piece.duration; }
  }
  if (!seconds || voiceLevel < -60) return .2;
  const wanted = 10 ** ((voiceLevel - 15 - 10 * Math.log10(energy / seconds)) / 20);
  return Math.round(Math.min(.3, Math.max(.12, wanted)) * 100) / 100;
}

export type Voice = { soundId: string; name: string; duration: number; words: SubtitleWord[]; /** Average level of the speech itself, in decibels. */ level: number };
export type Style = { logoOpacity: number; frame: FrameChoice; volume: number | 'auto'; music?: { soundId: string; name: string; volume: number } | null; /** Counts the marked kills on the picture. */ counter?: boolean; outro?: Outro; /** Share of the height with somebody else's name, it goes away at the top. */ cut?: number };

/** The confirmed eliminations of every piece, at the moment the game shows them. Their sum is the number in the title. */
export const markKills = (edit: AutoEdit): AutoEdit => ({ ...edit, segments: edit.segments.map((piece, i) => {
  const kills = edit.scenes[i].events.filter(e => confirmed(e) && e.result >= piece.start && e.result < piece.start + piece.duration).map(e => Math.round(e.result * 1000) / 1000).slice(0, MAX_MARKS);
  return kills.length ? { ...piece, kills } : piece;
}) });

/** The settings of an ordinary project. The editor opens the same edit, so nothing here is special to this mode. */
export function reelSettings(edit: AutoEdit, scans: ReadonlyMap<string, Scan>, voice: Voice, style: Style, title: string, fps: OutputFps): EditSettings {
  const used = [...new Set(edit.segments.map(s => s.sourceId))].map(id => scans.get(id)!);
  // Somebody's subtitles that stay in the picture need their place too.
  const foreign = [...new Set(edit.segments.map(s => s.sourceId))].flatMap(id => { const { words } = scans.get(id)!; return covered(words, edit.segments.filter(s => s.sourceId === id).map(s => ({ start: s.start, end: s.start + s.duration }))) > .1 ? [words] : []; });
  const counted = !!style.counter && edit.segments.some(s => s.kills?.length);
  const { titleY, captions, ...look } = chooseLook(used, edit.scenes.flatMap(s => s.events).flatMap(e => e.area ? [e.area] : []), style.frame, foreign, counted, style.cut);
  // Three lines move up, off the first target.
  const heading = titleLines(title), above = heading.split('\n').length > 2 && titleY > .2 ? .025 : 0;
  return {
    ...DEFAULT_SETTINGS, keepFullVideo: true, videoCuts: true, format: 'vertical', resolution: 1080, fps,
    ...look, captions: { ...captions!, pairs: true }, logoOpacity: style.logoOpacity, introTitle: { enabled: !!title.trim(), text: heading, y: Math.round((titleY - above) * 1000) / 1000, look: 'heavy' },
    ...(counted ? { killCounter: { ...DEFAULT_KILL_COUNTER } } : {}), ...(style.outro ? { outro: style.outro } : {}),
    musicStart: 0, musicVolume: 1, gameVolume: style.volume === 'auto' ? gameVolume(edit, scans, voice.level) : style.volume, bpm: null,
    voiceSubtitles: { soundId: voice.soundId, words: voice.words, model: 'gigaam-v3-ctc-int8' },
    ...(style.music ? { soundLayers: [{ soundId: style.music.soundId, name: style.music.name, start: 0, volume: style.music.volume }] } : {}),
  };
}

export function exportRequest(edit: AutoEdit, sources: VideoSource[], settings: EditSettings, voice: Voice, files: { voice: File; music?: File }): Omit<ExportRequest, 'signal' | 'onProgress'> {
  const used = new Set(edit.segments.map(s => s.sourceId));
  const music: MusicSource = { file: files.voice, url: '', name: voice.name, duration: voice.duration, analysis: null };
  return {
    sources: sources.filter(s => used.has(s.id)), segments: edit.segments, music, settings, subtitles: voice.words,
    soundLayers: settings.soundLayers?.map(({ soundId, start, volume }) => ({ soundId, start, volume, file: files.music! })) ?? [],
  };
}
