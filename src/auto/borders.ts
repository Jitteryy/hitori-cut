import type { Rect } from '../picture';

/**
 * The game writes its version, the date and the ping in tiny letters at its lower edge. This share of the height goes in every reel and every long video.
 * Measured on 53 clips of the feed and 9 other recordings: the version ends 2.65 % above the edge, the ping 4.12 %.
 */
export const GAME_LINE = .042;
/**
 * A reel shows the middle of the picture only, and there the strength and the health of the player lie right above that line: two thin stripes that look like the bar of a video player.
 * On the same clips the upper one begins 5.7 % above the edge, and the ammunition ends above 6.2 %.
 */
export const STATUS_LINE = .059;

/** Four bytes a point to one. */
export const greyOf = (data: Uint8ClampedArray): Uint8Array => Uint8Array.from({ length: data.length / 4 }, (_, i) => (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8);
export type Borders = { left: number; top: number; right: number; bottom: number };
/** Black borders that are part of the recording, as shares of its size. Only what is black in every bright look counts; a dark tunnel is no border. */
export function blackBorders(looks: readonly Uint8Array[], width: number, height: number): Borders {
  const none = { left: 0, top: 0, right: 0, bottom: 0 }, bright = looks.filter(look => look.reduce((lit, v) => lit + (v > 50 ? 1 : 0), 0) > look.length * .08);
  if (bright.length < 3) return none;
  const black = (count: number, at: (i: number) => number) => bright.every(look => { let lit = 0; for (let i = 0; i < count; i++) if (look[at(i)] > 14) lit++; return lit <= count * .01; });
  const edge = (lines: number, test: (line: number) => boolean) => { let n = 0; while (n < lines / 2 && test(n)) n++; return n; };
  const top = edge(height, y => black(width, x => y * width + x)), bottom = edge(height, y => black(width, x => (height - 1 - y) * width + x));
  const left = edge(width, x => black(height, y => y * width + x)), right = edge(width, x => black(height, y => y * width + width - 1 - x));
  if (width - left - right < width * .2 || height - top - bottom < height * .2) return none;
  // One line more: the border and the picture are mixed on it.
  const share = (n: number, all: number) => n ? (n + 1) / all : 0;
  return { left: share(left, width), top: share(top, height), right: share(right, width), bottom: share(bottom, height) };
}
export function insideBorders(width: number, height: number, { left, top, right, bottom }: Borders): Rect {
  return { x: width * left, y: height * top, width: width * (1 - left - right), height: height * (1 - top - bottom) };
}
/** The game's picture without its lowest strip. */
export const aboveLine = (picture: Rect): Rect => ({ ...picture, height: picture.height * (1 - GAME_LINE) });
