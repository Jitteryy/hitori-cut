import type { EditSettings, Segment } from './contracts';
import { activeIntroText, introTitleOpacity, introTitleStrip, paintHeavyTitle } from './intro-title';
import { counterAt, counterRoom, drawCounter, HIDDEN, killTimes, type CounterPose } from './kill-counter';
import { drawOutro, OUTRO_AVATAR_PATH, OUTRO_STILL, outroPlace, type Outro } from './outro';
import { loadSubtitleFont, loadTextFont } from './subtitle-font';

/** What lies over the picture besides the logo, the plain title and the captions. The preview and both exporters draw it from this one description. */
export type Overlay = {
  title?: { text: string; y?: number };
  counter?: { times: readonly number[]; y: number };
  outro?: { from: number; look: Outro };
};
export function planOverlay(settings: Pick<EditSettings, 'introTitle' | 'killCounter' | 'outro'>, segments: readonly Pick<Segment, 'start' | 'duration' | 'kills'>[], duration: number): Overlay | null {
  const { introTitle, killCounter, outro } = settings, text = introTitle?.look === 'heavy' ? activeIntroText(introTitle) : '';
  const times = killCounter ? killTimes(segments) : [], plan: Overlay = {};
  if (text) plan.title = { text, y: introTitle!.y };
  if (times.length) plan.counter = { times, y: killCounter!.y };
  if (outro && duration > 0) plan.outro = { from: Math.max(0, duration - outro.seconds), look: outro };
  return Object.keys(plan).length ? plan : null;
}

/** Everything that changes from frame to frame. `outro` is the age of the invitation, below zero before it begins. */
export type OverlayPose = Readonly<{ title: number; scale: number; counter: CounterPose; outro: number }>;
/** The title settles like a caption, only slower, and is there from the very first frame: that one becomes the cover. */
const SETTLE = [.95, .97, .99, 1.01, 1.025, 1.03, 1.022, 1.012, 1.004], SETTLE_SECONDS = .24;
export function overlayAt({ title, counter, outro }: Overlay, time: number): OverlayPose {
  const step = Math.floor(time / SETTLE_SECONDS * SETTLE.length + 1e-7), age = outro ? time - outro.from + 1e-7 : -1;
  return {
    title: title && age < 0 ? introTitleOpacity(time) : 0, scale: title && step >= 0 && step < SETTLE.length ? SETTLE[step] : 1,
    counter: counter ? counterAt(counter.times, time) : HIDDEN, outro: age < 0 ? -1 : Math.min(OUTRO_STILL, age),
  };
}
/** Equal for two frames that look the same. */
export const overlayKey = ({ title, scale, counter, outro }: OverlayPose): string => [title.toFixed(3), title ? scale : 1, counter.count, counter.phase, counter.alpha, outro.toFixed(3)].join();
export const overlayVisible = ({ title, counter, outro }: OverlayPose): boolean => title > 0 || counter.count > 0 || outro >= 0;

/** The rows the overlay can touch, on the chroma grid of FFmpeg. */
export function overlayStrip({ title, counter, outro }: Overlay, width: number, height: number): { y: number; height: number } {
  const rows: [number, number][] = [], room = counterRoom(width, height);
  if (title) { const strip = introTitleStrip(height, title.y); rows.push([strip.y, strip.y + strip.height]); }
  if (counter) rows.push([counter.y * height - room, counter.y * height + room]);
  if (outro) rows.push([0, outroPlace(width, height).bottom]);
  const y = Math.max(0, 2 * Math.floor(Math.min(...rows.map(r => r[0])) / 2));
  return { y, height: Math.min(height, 2 * Math.ceil(Math.max(...rows.map(r => r[1])) / 2)) - y };
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type OverlayPainter = {
  strip: { y: number; height: number };
  at(time: number): OverlayPose;
  draw(ctx: Context, pose: OverlayPose): void;
  dispose(): void;
};
async function loadAvatar(signal?: AbortSignal): Promise<ImageBitmap> {
  const response = await fetch(new URL(import.meta.env.BASE_URL + OUTRO_AVATAR_PATH, location.origin), { signal });
  if (!response.ok) throw new Error('Не удалось загрузить картинку для призыва в конце. Обнови страницу или офлайн-копию.');
  return createImageBitmap(await response.blob());
}
/** Fonts and pictures are loaded once; after that drawing never waits. */
export async function openOverlay(plan: Overlay, width: number, height: number, signal?: AbortSignal): Promise<OverlayPainter> {
  const [avatar] = await Promise.all([plan.outro ? loadAvatar(signal) : undefined, loadSubtitleFont(), plan.outro ? loadTextFont() : undefined]);
  if (signal?.aborted) { avatar?.close(); throw signal.reason; }
  const { title, counter, outro } = plan;
  let raster: HTMLCanvasElement | undefined;
  if (title) { raster = document.createElement('canvas'); paintHeavyTitle(raster, title.text, width, height, title.y); }
  const top = introTitleStrip(height, title?.y).y;
  return {
    strip: overlayStrip(plan, width, height),
    at: time => overlayAt(plan, time),
    draw(ctx, pose) {
      if (outro && pose.outro >= 0) drawOutro(ctx, width, height, outro.look, pose.outro, avatar);
      if (raster && pose.title > 0) {
        ctx.save();
        ctx.globalAlpha = pose.title; ctx.translate(width / 2, top + raster.height / 2); ctx.scale(pose.scale, pose.scale);
        ctx.drawImage(raster, -width / 2, -raster.height / 2); ctx.restore();
      }
      if (counter) drawCounter(ctx, width, height, pose.counter, counter);
    },
    dispose() { avatar?.close(); if (raster) raster.width = raster.height = 1; },
  };
}
