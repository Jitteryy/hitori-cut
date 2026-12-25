import type { EditSettings } from '../contracts';
import { brandGeometry, LOGO_Y } from '../branding';
import { MAX_CUT, pictureWindow } from '../picture';
import { STATUS_LINE } from './borders';
import type { Area } from './events';
import type { Bars } from './names';

/** Three digits are kept, and never less than what has to go. */
const up = (share: number): number => Math.min(MAX_CUT, Math.ceil(share * 1000 - 1e-6) / 1000);

export type FrameChoice = 'auto' | 'fill' | 'whole';
export type Look = Pick<EditSettings, 'fit' | 'cropX' | 'pictureShape' | 'cutTop' | 'cutBottom' | 'captions' | 'logoY'> & { titleY: number };
const WIDTH = 1080, HEIGHT = 1920;
/** Beyond this even a careful enlargement turns to mush; the blurred fill takes the rest of the screen. 720 lines without a name at the top and without the lowest strip still fill it. */
const MAX_UPSCALE = 3.45;
/** The words like the third quarter best. Below four fifths the phone app writes the name and the description over the video, so before that they rather come a little closer to the fight. To leave the rounds of the weapon readable they never go above HIGHEST: there the enemies fall. */
const HIGHEST = .6;
const WORDS = [.75, .745, .74, .735, .73, .725, .72, .765, .775, .785, .71, .7, .69, .68, .67, .66, .65, .64, .63, .62, .61, .6, .795, .805, .815, .82, .825, .83, .835, .84, .845, .59, .58, .57, .56, .87, .88, .89];
/** Around the crosshair nothing is written, in heights of the picture. */
const AIM = .02;
/** The mark gives way to the words and to the line that tells who fell. */
const MARKS = [LOGO_Y, .81, .82, .83, .84, .85, .855, .86, .865, .87, .875, .88, .785, .78, .775, .765, .7, .69, .68, .67, .66, .65, .64, .62, .6, .58];
/** Two lines from here end above the names over the enemies and begin below the counter. */
const TITLE = .19;

/** What stands in the picture, and how much closer that is by then: a push moves it away from the middle. */
export type Placed = Area & { zoom?: number };
/** How the recording sits in 9:16, and where the words go so that they cover neither the result, nor somebody's subtitles, nor the logo. `counted` leaves the top to the kill counter, `cut` is the share of the height that goes away at the top. The game's own small line at the bottom and the stripes of health above it always go, and `bars` with them. `rounds` are the numbers next to the weapon. */
export function chooseLook(recorded: readonly { width: number; height: number }[], areas: readonly Placed[], choice: FrameChoice = 'auto', foreign: readonly { top: number; bottom: number; zoom?: number }[] = [], counted = false, cut = 0, bars: Bars = { top: 0, bottom: 0 }, rounds: readonly Placed[] = []): Look {
  // What stays is laid out like a whole recording. The thin strip at the bottom does not decide about the shape, the frame only gets a little closer.
  const game = 1 - bars.top - bars.bottom, top = up(Math.max(cut, bars.top)), bottom = up(bars.bottom + game * STATUS_LINE), stays = 1 - top - bottom, row = (y: number) => (y - top) / stays;
  const sources = recorded.map(s => ({ width: s.width, height: s.height * (1 - top - bars.bottom) }));
  const low = Math.min(...recorded.map(s => s.height)) * stays, full = WIDTH / HEIGHT;
  const portrait = sources.every(s => s.width / s.height <= full * 1.02);
  let shape = choice === 'whole' ? undefined : full;
  if (choice === 'auto' && !portrait) {
    shape = Math.max(full, WIDTH / (MAX_UPSCALE * low));
    // The middle of the line tells who did what; a long name may lose its edge, the result may not. A closer picture may take a little more of it.
    const wide = Math.max(0, ...areas.map(a => Math.max(.5 - a.left, a.right - .5) * 2)) * Math.max(...sources.map(s => s.width / s.height)) * (cut ? .72 : .78);
    if (wide > shape) shape = Math.min(1, wide);
  }
  const fill = shape !== undefined && shape <= full * 1.03, fit = fill ? 'crop' : 'blur';
  const window = pictureWindow(WIDTH, HEIGHT, recorded[0].width, recorded[0].height * stays, fit, fill ? undefined : shape);
  // How wide the whole recording lies in the output; the sides of a line may be outside of it.
  const across = Math.max(window.width, window.height * recorded[0].width / (recorded[0].height * stays)), column = (x: number, zoom: number) => .5 + (x - .5) * zoom * across / WIDTH, line = (y: number, zoom: number) => (window.y + Math.min(1, Math.max(0, .5 + (row(y) - .5) * zoom)) * window.height) / HEIGHT;
  const shown = ({ left, right, top, bottom, zoom = 1 }: Placed) => ({ left: column(left, zoom), right: column(right, zoom), top: line(top, zoom), bottom: line(bottom, zoom) });
  // The middle of the game, where the crosshair and the one in it are. Without the lowest strip it lies a little below the middle of the picture.
  const aim = (window.y + row(bars.top + game / 2) * window.height) / HEIGHT;
  const spots = [...areas, ...foreign.map(f => ({ left: 0, right: 1, ...f }))].map(shown), numbers = rounds.map(shown);
  const open = WORDS.filter(y => y - .042 > aim + AIM && spots.every(s => y + .016 < s.top || y - .042 > s.bottom)), y = open.find(y => y >= HIGHEST && numbers.every(n => y + .01 < n.top || y - .027 > n.bottom)) ?? open[0] ?? .75;
  const marks = MARKS.filter(at => { const box = brandGeometry(WIDTH, HEIGHT, at), top = box.y / HEIGHT - .004, bottom = (box.y + box.height) / HEIGHT + .004; return bottom < y - .042 || top > y + .016; });
  const covered = (at: number) => { const box = brandGeometry(WIDTH, HEIGHT, at); return [...spots, ...numbers].filter(s => box.y / HEIGHT < s.bottom + .003 && (box.y + box.height) / HEIGHT > s.top - .003 && box.x / WIDTH < s.right + .01 && (box.x + box.width) / WIDTH > s.left - .01).length; };
  // Where no place is free of all of them, the one that covers the fewest.
  const logoY = marks.reduce((best, at) => covered(at) < covered(best) ? at : best, marks[0]);
  const above = window.y / HEIGHT;
  return { fit, cropX: .5, ...(fit === 'blur' && shape !== undefined ? { pictureShape: Math.round(shape * 1000) / 1000 } : {}), ...(top ? { cutTop: top } : {}), cutBottom: bottom, captions: { y }, ...(logoY === LOGO_Y ? {} : { logoY }), titleY: above > .16 && !counted ? Math.max(.1, Math.round(above * .62 * 1000) / 1000) : TITLE };
}
