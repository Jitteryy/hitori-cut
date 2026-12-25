import type { EditSettings, ExportRequest, MusicSource, OutputFps, SoundLayer, VideoSource } from '../contracts';
import { ceilingFrame } from '../edited-timing';
import type { SubtitleWord } from '../subtitles';
import { DEFAULT_KILL_COUNTER, MAX_MARKS } from '../kill-counter';
import type { Outro } from '../outro';
import { DEFAULT_SETTINGS } from '../project';
import type { Area } from './events';
import { follow } from './follow';
import { chooseLook, type FrameChoice } from './layout';
import type { Bars, Names } from './names';
import { confirmed, type AutoEdit } from './plan';
import type { Scan } from './scan';
import { covered, type Words } from './screen';
import type { ReelSound, SoundPiece } from './sound/contracts';
import { titleLines } from './titles';

/** The narration plus a short live ending, in whole frames. */
export function reelSeconds(voice: number, fps: OutputFps): number { return Math.round((voice + .4) * fps) / fps; }
/**
 * The rate of the recording itself: sixty frames only when it really has them, so nothing is shown twice to look smoother.
 * A few recordings have 39 to 48. Thirty would throw every third frame away and the camera would turn in jerks.
 */
export const outputFps = (scans: readonly Pick<Scan, 'fps'>[]): OutputFps => { const rate = Math.min(...scans.map(s => s.fps)); return rate >= 50 ? 60 : rate >= 38 ? 48 : 30; };

export type Voice = { soundId: string; name: string; duration: number; words: SubtitleWord[]; /** Average level of the speech itself, in decibels. */ level: number };
export type Style = { logoOpacity: number; frame: FrameChoice; /** Counts the marked kills on the picture. */ counter?: boolean; outro?: Outro; /** Share of the height with somebody else's name, it goes away at the top. */ cut?: number; /** Black bars of the recordings, they go too. */ bars?: Bars; /** Where the weapons show their rounds. */ rounds?: readonly Area[] };

/** The confirmed eliminations of every piece, at the moment the game shows them. Their sum is the number in the title. */
export const markKills = (edit: AutoEdit): AutoEdit => ({ ...edit, segments: edit.segments.map((piece, i) => {
  const kills = edit.scenes[i].events.filter(e => confirmed(e) && e.result >= piece.start && e.result < piece.start + piece.duration).map(e => Math.round(e.result * 1000) / 1000).slice(0, MAX_MARKS);
  return kills.length ? { ...piece, kills } : piece;
}) });

/** Longer than this between two kills a number that stands still looks broken, when enemies go down meanwhile. */
const STALE = 6;
/** A knock is no kill and is never counted as one. Three kills and more than there are knocks are worth counting, also when the number rests for a while. Where most of what is seen are knocks, no number is better than one that stops. */
export function keepsCounting(edit: AutoEdit, length: number): boolean {
  const kills: number[] = [], knocks: number[] = [];
  let passed = 0;
  for (const [i, { start, duration }] of edit.segments.entries()) {
    for (const e of edit.scenes[i].events) if (e.kind !== 'action' && e.result >= start && e.result < start + duration) (confirmed(e) ? kills : knocks).push(passed + e.result - start);
    passed += duration;
  }
  if (kills.length >= 3 && kills.length > knocks.length) return true;
  if (!kills.length || kills.length < .6 * (kills.length + knocks.length)) return false;
  kills.sort((a, b) => a - b);
  return kills.every((at, i) => { const next = kills[i + 1] ?? length; return next - at <= STALE || !knocks.some(k => k > at && k < next); });
}

/** Every piece keeps the light that was measured for it. */
export const lit = (edit: AutoEdit, light: Names['light']): AutoEdit => light?.length ? { ...edit, segments: edit.segments.map(piece => { const found = light.find(l => l.sourceId === piece.sourceId && Math.abs(l.start - piece.start) < 1e-3); return found ? { ...piece, grade: found.grade } : piece; }) } : edit;

/** The window goes after an enemy who stands at the side before he falls. Only where a phone shows a part of the width. */
export const followed = (edit: AutoEdit, scans: ReadonlyMap<string, Pick<Scan, 'marks'>>, { fit, pictureShape, cutTop = 0, cutBottom = 0 }: Pick<EditSettings, 'fit' | 'pictureShape' | 'cutTop' | 'cutBottom'>): AutoEdit => fit !== 'crop' && pictureShape === undefined ? edit : { ...edit, segments: edit.segments.map((piece, i) => {
  const marks = scans.get(piece.sourceId)?.marks, pan = marks && follow(piece, marks, edit.scenes[i].events.filter(e => e.kind !== 'action'), 1 - cutTop - cutBottom);
  return pan ? { ...piece, pan } : piece;
}) };

/** The game writes more than one line about a result, some for a few seconds and lower than usual. What begins right after one is taken for its own, nobody's subtitles. */
const NOTICE = 3.3;
const othersWords = (words: Words, events: Scan['events']): Words => ({ ...words, times: words.times.filter(w => !events.some(e => e.own && e.kind !== 'action' && w.start > e.result - .3 && w.start < e.result + NOTICE)) });

/** The settings of an ordinary project. The editor opens the same edit, so nothing here is special to this mode. */
export function reelSettings(edit: AutoEdit, scans: ReadonlyMap<string, Scan>, voice: Voice, style: Style, title: string, fps: OutputFps): EditSettings {
  const used = [...new Set(edit.segments.map(s => s.sourceId))].map(id => scans.get(id)!);
  // Somebody's subtitles that stay in the picture need their place too.
  const foreign = [...new Set(edit.segments.map(s => s.sourceId))].flatMap(id => { const { words, events } = scans.get(id)!; return covered(othersWords(words, events), edit.segments.filter(s => s.sourceId === id).map(s => ({ start: s.start, end: s.start + s.duration }))) > .1 ? [words] : []; });
  const counted = !!style.counter && edit.segments.some(s => s.kills?.length);
  // The line about a kill comes when the picture is already closer. Everything else is seen before that as well.
  const zoom = Math.max(1, ...edit.segments.map(s => s.punch?.scale ?? 1)), both = <T extends object>(list: readonly T[]) => zoom > 1 ? list.flatMap(a => [a, { ...a, zoom }]) : list;
  const lines = edit.scenes.flatMap((s, i) => s.events.flatMap(e => e.area ? [{ ...e.area, zoom: edit.segments[i].punch?.scale }] : []));
  const { titleY, captions, ...look } = chooseLook(used, lines, style.frame, both(foreign), counted, style.cut, style.bars, both(style.rounds ?? []));
  return {
    ...DEFAULT_SETTINGS, keepFullVideo: true, videoCuts: true, format: 'vertical', resolution: 1080, fps,
    ...look, captions: { ...captions!, pairs: true }, logoOpacity: style.logoOpacity, introTitle: { enabled: !!title.trim(), text: titleLines(title), y: titleY, look: 'heavy' },
    ...(counted ? { killCounter: { ...DEFAULT_KILL_COUNTER } } : {}), ...(style.outro ? { outro: style.outro } : {}),
    // Nothing of the recording's own sound: its shots come back on a track of their own.
    musicStart: 0, musicVolume: 1, gameVolume: 0, bpm: null,
    voiceSubtitles: { soundId: voice.soundId, words: voice.words, model: 'gigaam-v3-ctc-int8' },
  };
}

/** What the reel's sound has to know about the edit: where every piece stands, when somebody falls, and where the picture jumps. */
export function soundPlan(edit: AutoEdit, sources: readonly Pick<VideoSource, 'id' | 'file'>[], scans: ReadonlyMap<string, Pick<Scan, 'cuts' | 'sound'>>, fps: OutputFps): { pieces: SoundPiece[]; kills: number[]; cuts: number[] } {
  const files = new Map(sources.map(s => [s.id, s.file])), pieces: SoundPiece[] = [], kills: number[] = [], cuts: number[] = [];
  let passed = 0;
  for (const [i, { sourceId, start, duration }] of edit.segments.entries()) {
    // The same whole frames as in the export.
    const at = ceilingFrame(passed, fps) / fps, before = edit.segments[i - 1];
    pieces.push({ file: files.get(sourceId)!, start, duration, at, fps, joints: scans.get(sourceId)?.cuts, sound: scans.get(sourceId)?.sound });
    if (before && !(before.sourceId === sourceId && Math.abs(before.start + before.duration - start) < .02)) cuts.push(at);
    for (const e of edit.scenes[i].events) if (e.kind !== 'action' && e.result >= start && e.result < start + duration) kills.push(at + e.result - start);
    passed += duration;
  }
  return { pieces, kills: kills.sort((a, b) => a - b), cuts };
}

/** The same three tracks for the editor: the narration as the main sound, the shots and the tune as layers over it. Together they sound like the reel. */
export function withTracks(settings: EditSettings, voiceId: string, { tracks, voiceVolume }: Pick<ReelSound, 'tracks' | 'voiceVolume'>, tune: string | null): EditSettings {
  const { soundLayers: _, ...rest } = settings, layers: SoundLayer[] = [];
  if (tracks.shots) layers.push({ soundId: tracks.shots.soundId, name: 'Выстрелы', start: 0, volume: 1 });
  if (tracks.music) layers.push({ soundId: tracks.music.soundId, name: tune ?? 'Музыка', start: 0, volume: 1 });
  return {
    ...rest, gameVolume: 0, musicVolume: voiceVolume ?? 1, ...(layers.length ? { soundLayers: layers } : {}),
    voiceSubtitles: { ...settings.voiceSubtitles!, soundId: voiceVolume === null ? tracks.voice.soundId : voiceId },
  };
}

/** The picture with one finished sound. The recording itself stays silent. */
export function exportRequest(edit: AutoEdit, sources: VideoSource[], settings: EditSettings, voice: Voice, mix: File, seconds: number): Omit<ExportRequest, 'signal' | 'onProgress'> {
  const used = new Set(edit.segments.map(s => s.sourceId)), { soundLayers: _, ...plain } = settings;
  const music: MusicSource = { file: mix, url: '', name: voice.name, duration: seconds, analysis: null };
  return { sources: sources.filter(s => used.has(s.id)), segments: edit.segments, music, settings: { ...plain, musicVolume: 1, gameVolume: 0 }, subtitles: voice.words, soundLayers: [] };
}
