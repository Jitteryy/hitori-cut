import type { VideoSample } from 'mediabunny';
import type { Clarity } from './clarity';
import { brighter, countLight, graded, gradeOf, type Grade } from './grade';
import type { Rect } from './picture';

/** What a whole recording needs: one light and one colour correction from its first frame to its last, so nothing flickers. */
export type Look = Grade & { /** What red, green and blue are multiplied by, so that white is white. */ tint: readonly [number, number, number] };
export type Seen = { data: Uint8ClampedArray; width: number; height: number };
/** What a camera has to know about a recording to draw it well. */
export type Clear = { width: number; height: number; look?: Look };

/** Half of a colour cast goes, never more than this: evening light and the fog of the game belong to the picture. */
const CAST = { share: .5, most: .04 } as const;
/** Points this close to grey tell what white looks like, and so many of a picture have to do it. */
const GREY = { apart: .16, dark: 60, share: .06 } as const;
const middle = (list: readonly number[]) => { const s = [...list].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

/** Red and blue against green on what should be grey. Null for a picture in coloured fog: it says nothing about the recording. */
export function castOf({ data }: Pick<Seen, 'data'>): readonly [number, number] | null {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const most = Math.max(data[i], data[i + 1], data[i + 2]);
    if (most < GREY.dark || most - Math.min(data[i], data[i + 1], data[i + 2]) > most * GREY.apart) continue;
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
  }
  return n >= data.length / 4 * GREY.share ? [r / g, b / g] : null;
}
/** Of a few small pictures of a recording, `part` being the shares of the picture where the game is seen. */
export function lookOf(pictures: readonly Seen[], part: { top: number; bottom: number } = { top: 0, bottom: 1 }): Look | undefined {
  const counts = new Uint32Array(256), casts: (readonly [number, number])[] = [];
  for (const { data, width, height } of pictures) {
    // The compass and the buttons say nothing about the light of a scene.
    const tall = part.bottom - part.top, scene = data.subarray(width * 4 * Math.round(height * (part.top + tall * .08)), width * 4 * Math.round(height * (part.top + tall * .86))), cast = castOf({ data: scene });
    countLight(scene, counts); if (cast) casts.push(cast);
  }
  const grade = gradeOf(counts);
  if (!grade) return undefined;
  const back = (at: 0 | 1) => casts.length ? Math.min(CAST.most, Math.max(-CAST.most, (1 / middle(casts.map(c => c[at])) - 1) * CAST.share)) : 0, tint = [1 + back(0), 1, 1 + back(1)], even = tint[0] * .2126 + .7152 + tint[2] * .0722;
  // Tunnels and fields follow each other in one recording. The card lifts dark places by themselves, so all of it together only gets the usual brightness.
  return { ...grade, gamma: brighter(counts, grade), tint: tint.map(v => Math.round(v / even * 1000) / 1000) as unknown as Look['tint'] };
}

/** A recording that is hardly enlarged still gets its light from the card. Made smaller than this, the plain way is better. */
const NEAR = .95;
/** How much of the way to its square root a middle brightness goes. Laid over the picture as «soft light» this is a curve that leaves black black and white white. */
export const softLight = (look: Grade): number => { const v = .4; return Math.min(1, Math.max(0, (graded(look, v) - v) / (Math.sqrt(v) - v))); };
/**
 * Draws the seen part of a recording into `box` as clearly as this browser can. Without the card it is the plain way with one bright sheet over it:
 * that costs the processor a quarter of what a filter does (10 ms against 45 at 1080 lines), and a film has tens of thousands of frames.
 */
export function drawClear(ctx: OffscreenCanvasRenderingContext2D, sample: Pick<VideoSample, 'draw'>, { width, height, look }: Clear, seen: Rect, box: Rect, clarity?: Clarity | null): void {
  const across = box.width / seen.width, down = box.height / seen.height;
  if (clarity && across >= NEAR && clarity.draw(sample, ctx, width, height, { x: box.x - seen.x * across, y: box.y - seen.y * down, width: width * across, height: height * down }, box, look)) return;
  sample.draw(ctx, seen.x, seen.y, seen.width, seen.height, box.x, box.y, box.width, box.height);
  const light = look ? Math.round(127.5 + 127.5 * softLight(look)) : 0;
  if (light < 132) return;
  ctx.save(); ctx.filter = 'none'; ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = `rgb(${light},${light},${light})`; ctx.fillRect(box.x, box.y, box.width, box.height); ctx.restore();
}
