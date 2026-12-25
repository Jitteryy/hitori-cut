import { VideoSample } from 'mediabunny';

/** Points behind the part that the smoothing may still look at, and the least step of the edge. */
const MARGIN = 8, STEP = 16;
/** So many drawings of a picture with something in it have to come out the same before the short way is trusted, and how far its points have to lie apart: on a dark screen every way is the same. */
export const TRIALS = 8;
const DETAIL = 48;
/** Later the two ways are compared after 1, 2, 4 and at last this many drawings: a decoder or a graphics card may change its mind in the middle of a recording. */
export const LONGEST = 256;
export type To = readonly [x: number, y: number, width: number, height: number];

/**
 * How much of a frame has to be looked at to draw a part of it, or null for all of it. It always begins in the corner of the frame:
 * beginning at the part it would be smaller still, but with other coordinates the browser rounds differently, and some points change by up to 7 of 255.
 */
export function reachOf(width: number, height: number, [x, y, w, h]: To, [, , toWidth, toHeight]: To): { width: number; height: number } | null {
  // The browser halves a picture as often as it can before it draws it much smaller. Halves of an odd size are not the halves of a part, and near a half, a quarter or an eighth it may stop one step earlier.
  const near = (v: number) => Math.abs(Math.log2(v) - Math.round(Math.log2(v))) < .03, halves = 2 ** Math.max(0, Math.floor(-Math.log2(Math.min(toWidth / w, toHeight / h)))), step = Math.max(STEP, halves);
  if (width % halves || height % halves || near(toWidth / w) || near(toHeight / h)) return null;
  const end = (v: number, most: number) => Math.min(most, Math.ceil((v + MARGIN) / step) * step), reach = { width: end(x + w, width), height: end(y + h, height) };
  return reach.width * reach.height < width * height * .9 ? reach : null;
}
/** The browser's own frame behind a sample. Null when it is turned, stretched, see-through or no frame of the browser's decoder at all. */
function frameOf(sample: VideoSample): VideoFrame | null {
  const frame = sample.toCanvasImageSource();
  if (!(frame instanceof VideoFrame) || !frame.visibleRect || sample.rotation || sample.flip) return null;
  // Newer browsers can turn a frame by themselves.
  const { rotation, flip } = frame as VideoFrame & { rotation?: number; flip?: boolean };
  return rotation || flip || frame.format?.includes('A') || frame.displayWidth !== frame.visibleRect.width || frame.displayHeight !== frame.visibleRect.height ? null : frame;
}
/** Everything that decides how the browser turns a frame into colours. */
const kindOf = ({ format, codedWidth, codedHeight, visibleRect: r, colorSpace: c }: VideoFrame) => [format, codedWidth, codedHeight, r!.x, r!.y, r!.width, r!.height, c.primaries, c.transfer, c.matrix, c.fullRange].join();

/**
 * Draws one part of every frame onto a sheet, with the same points as `sample.draw`. Without a graphics card the browser turns all of a frame into colours for every drawing, however small the part is;
 * a view that ends behind the part spares it the rest, without copying anything. A graphics card may smooth such a view a little differently, so the first drawings are made both ways and later one now and then:
 * one point that differs, or an error, and the old way stays for good. Every part of every sheet needs a drawer of its own.
 * Firefox and Safari turn only what they need into colours, with a view they are 1 to 3 % slower. So only Chrome and its relatives, which alone have `userAgentData`, get the short way.
 */
export function partDrawer(sheet: OffscreenCanvasRenderingContext2D): (sample: VideoSample, from: To, to: To) => void {
  /** `equal` is -1 when the short way is given up. `wait` drawings are left until the two ways are compared again, `pause` were there the last time. */
  let equal = 'userAgentData' in navigator ? 0 : -1, wait = 0, pause = 0, kind = '';
  return (sample, from, to) => {
    let short: Uint8ClampedArray | null = null;
    if (equal >= 0) try {
      const frame = frameOf(sample), rect = frame?.visibleRect, reach = rect && reachOf(rect.width, rect.height, from, to);
      if (frame && rect && reach) {
        const now = kindOf(frame);
        if (now !== kind) { kind = now; equal = wait = pause = 0; }
        const compare = !wait; if (wait) wait--;
        if (compare || equal === TRIALS) {
          const view = new VideoSample(new VideoFrame(frame, { visibleRect: { x: rect.x, y: rect.y, ...reach } }));
          try {
            const before = compare && sheet.getImageData(...to);
            view.draw(sheet, ...from, ...to);
            if (!before) return;
            // The place gets back what stood there: a browser that mixes the edges of a drawing with what lies below must not mix them with the short one.
            short = sheet.getImageData(...to).data; sheet.putImageData(before, to[0], to[1]);
          } finally { view.close(); }
        }
      }
    } catch { equal = -1; }
    // On the same sheet: another one might be drawn by somebody else, the graphics card instead of the processor. Of the two drawings the sheet always keeps the old one.
    sample.draw(sheet, ...from, ...to);
    if (!short) return;
    const old = sheet.getImageData(...to).data; let low = 255, high = 0;
    for (let i = 0; i < old.length; i++) { if (old[i] !== short[i]) { equal = -1; return; } if ((i & 3) === 1) { if (old[i] < low) low = old[i]; if (old[i] > high) high = old[i]; } }
    // A dark picture proves nothing, but reading it back costs time as well. So that is tried more and more seldom too.
    const proof = equal < TRIALS && high - low >= DETAIL;
    if (proof) equal++;
    wait = pause = proof ? 0 : Math.min(LONGEST, pause * 2 || 1);
  };
}
