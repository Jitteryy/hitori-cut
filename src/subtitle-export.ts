import { drawSubtitle, samePose, subtitlePoseAt, subtitleStrip, type CaptionStyle, type SubtitlePose, type SubtitleWord } from './subtitles';
import { loadSubtitleFont } from './subtitle-font';
import { overlayKey, overlayVisible, type OverlayPainter, type OverlayPose } from './overlay';

/** Integer output frame numbers avoid drift across cuts and continue ticking while the source frame is held. */
export function frameSubtitle(words: readonly SubtitleWord[] | undefined, frame: number, fps: number, style?: CaptionStyle): SubtitlePose {
  return subtitlePoseAt(words ?? [], frame / fps, style);
}

type Run<T> = { pose: T; start: number; end: number };
/** Neighbouring frames that look the same become one still. */
function runsOf<T>(count: number, at: (frame: number) => T, same: (a: T, b: T) => boolean): Run<T>[] {
  const runs: Run<T>[] = [];
  for (let i = 0; i < count; i++) {
    const pose = at(i), prev = runs.at(-1);
    if (prev && same(prev.pose, pose)) prev.end++;
    else runs.push({ pose, start: i, end: i + 1 });
  }
  return runs;
}
export const subtitleRuns = (words: readonly SubtitleWord[], firstFrame: number, count: number, fps: number, style?: CaptionStyle) =>
  runsOf(count, i => frameSubtitle(words, firstFrame + i, fps, style), samePose);
export const overlayRuns = (painter: Pick<OverlayPainter, 'at'>, firstFrame: number, count: number, fps: number) =>
  runsOf<OverlayPose>(count, i => painter.at((firstFrame + i) / fps), (a, b) => overlayKey(a) === overlayKey(b));

export type StillsLayer = { path: string; y: number; upscale?: {width:number;height:number} };
export type SubtitleLayer = StillsLayer;
type Write = (path: string, data: string | Uint8Array<ArrayBuffer>) => Promise<void>;
const poseKey=({text,phase,accent}:SubtitlePose)=>JSON.stringify([text,phase,accent]);
const MAX_TRACK_BYTES = 32 * 1024 * 1024;

/** One concat demuxer input per clip, never one FFmpeg input/filter per word. Only generated numeric filenames enter the list. */
export async function prepareSubtitleLayer(words: readonly SubtitleWord[] | undefined, firstFrame: number,
  frames: number, fps: number, width: number, height: number, root: string,
  write: Write, signal: AbortSignal, style?: CaptionStyle): Promise<StillsLayer | undefined> {
  if (!words?.length) return;
  const runs = subtitleRuns(words, firstFrame, frames, fps, style);
  if (!runs.some(run => run.pose.text)) return;
  await loadSubtitleFont();
  signal.throwIfAborted();
  return writeStills(runs, { name: 'sub', list: 'subtitles', strip: subtitleStrip(width,height,style), key: poseKey,
    draw: (ctx, pose, scale) => drawSubtitle(ctx, width, height, pose, scale, style) }, fps, width, height, root, write, signal);
}

/** The heavy title, the counter and the invitation as one more input of the same kind. */
export async function prepareOverlayLayer(painter: OverlayPainter | undefined, firstFrame: number, frames: number, fps: number,
  width: number, height: number, root: string, write: Write, signal: AbortSignal): Promise<StillsLayer | undefined> {
  if (!painter) return;
  const runs = overlayRuns(painter, firstFrame, frames, fps);
  if (!runs.some(run => overlayVisible(run.pose))) return;
  return writeStills(runs, { name: 'top', list: 'overlay', strip: painter.strip, key: overlayKey,
    draw: (ctx, pose) => painter.draw(ctx, pose) }, fps, width, height, root, write, signal);
}

type Stills<T> = { name: string; list: string; strip: { y: number; height: number }; key: (pose: T) => string;
  draw: (ctx: CanvasRenderingContext2D, pose: T, scale: number) => void };
async function writeStills<T>(runs: readonly Run<T>[], { name: prefix, list, strip, key: keyOf, draw }: Stills<T>, fps: number,
  width: number, height: number, root: string, write: Write, signal: AbortSignal): Promise<StillsLayer> {
  const {y} = strip, poses = new Set(runs.map(({pose})=>keyOf(pose))).size;
  // Native export draws at full size. Keep the fallback's animated stills within
  // a similar heap budget to the old static PNG layer, even for long narration.
  const rasterShort = poses<=600 ? 720 : poses<=1500 ? 540 : poses<=3000 ? 360 : 264;
  const scale = Math.min(1,rasterShort/Math.min(width,height));
  const even=(value:number)=>Math.max(2,2*Math.round(value/2));
  const canvas = document.createElement('canvas');
  canvas.width = even(width*scale); canvas.height = even(strip.height*scale);
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Не удалось создать слой субтитров.');
    const names = new Map<string, string>();
    const lines = ['ffconcat version 1.0'];
    let bytes = 0;
    for (const run of runs) {
      signal.throwIfAborted();
      const key = keyOf(run.pose);
      let name = names.get(key);
      if (!name) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        try {
          ctx.scale(canvas.width/width, canvas.height/strip.height);
          ctx.translate(0, -y);
          draw(ctx, run.pose, scale);
        } finally { ctx.restore(); }
        // Alpha stays lossless in canvas WebP; RGB compression cuts the size of motion trails.
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Не удалось сохранить слой субтитров.')), 'image/webp', .85));
        name = `${prefix}-${names.size}.${blob.type==='image/webp'?'webp':'png'}`;
        bytes += blob.size;
        if (bytes > MAX_TRACK_BYTES) throw new Error('Слой субтитров превышает лимит памяти (32 МиБ на фрагмент).');
        const data = new Uint8Array(await blob.arrayBuffer());
        signal.throwIfAborted();
        await write(`${root}/${name}`, data);
        names.set(key, name);
      }
      // ffconcat stores microseconds: difference the rounded boundaries so tiny errors never accumulate.
      const us = Math.round(run.end * 1e6 / fps) - Math.round(run.start * 1e6 / fps);
      lines.push(`file ${name}`, `option framerate ${fps}`, `duration ${(us / 1e6).toFixed(6)}`);
    }
    const path = `${root}/${list}.txt`;
    await write(path, lines.join('\n') + '\n');
    return { path, y, ...(scale<1?{upscale:{width,height:strip.height}}:{}) };
  } finally { canvas.width = canvas.height = 1; }
}
