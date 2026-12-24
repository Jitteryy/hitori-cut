import type { EditSettings } from '../contracts';
import { brandGeometry } from '../branding';
import { pictureWindow } from '../picture';
import type { Area } from './events';

export type FrameChoice = 'auto' | 'fill' | 'whole';
export type Look = Pick<EditSettings, 'fit' | 'cropX' | 'pictureShape' | 'cutTop' | 'captions'> & { titleY: number };
const WIDTH = 1080, HEIGHT = 1920;
/** Beyond this a small recording turns to mush; the blurred fill takes the rest of the screen. */
const MAX_UPSCALE = 2.75;

/** How the recording sits in 9:16, and where the words go so that they cover neither the result, nor somebody's subtitles, nor the logo. `counted` leaves the top to the kill counter, `cut` is the share of the height that goes away at the top. */
export function chooseLook(recorded: readonly { width: number; height: number }[], areas: readonly Area[], choice: FrameChoice = 'auto', foreign: readonly { top: number; bottom: number }[] = [], counted = false, cut = 0): Look {
  // What stays is laid out like a whole recording.
  const sources = cut ? recorded.map(s => ({ width: s.width, height: s.height * (1 - cut) })) : recorded, row = (y: number) => (y - cut) / (1 - cut);
  const low = Math.min(...recorded.map(s => s.height)), full = WIDTH / HEIGHT;
  const portrait = sources.every(s => s.width / s.height <= full * 1.02);
  let shape = choice === 'whole' ? undefined : full;
  if (choice === 'auto' && !portrait) {
    shape = Math.max(full, WIDTH / (MAX_UPSCALE * low));
    // The middle of the line tells who did what; a long name may lose its edge, the result may not. A closer picture may take a little more of it.
    const wide = Math.max(0, ...areas.map(a => Math.max(.5 - a.left, a.right - .5) * 2)) * Math.max(...sources.map(s => s.width / s.height)) * (cut ? .72 : .78);
    if (wide > shape) shape = Math.min(1, wide);
  }
  const fill = shape !== undefined && shape <= full * 1.03, fit = fill ? 'crop' : 'blur';
  const window = pictureWindow(WIDTH, HEIGHT, sources[0].width, sources[0].height, fit, fill ? undefined : shape);
  const spots = [...areas, ...foreign].map(a => ({ top: (window.y + row(a.top) * window.height) / HEIGHT, bottom: (window.y + row(a.bottom) * window.height) / HEIGHT }));
  const logo = brandGeometry(WIDTH, HEIGHT);
  const taken = [...spots, { top: logo.y / HEIGHT, bottom: (logo.y + logo.height) / HEIGHT }];
  const free = (y: number) => taken.every(t => y + .016 < t.top || y - .042 > t.bottom);
  // Lower than .8 the phone app writes the name and the description over the video.
  const captionY = [.75, .745, .74, .735, .73, .72, .71, .7, .69, .68, .67, .66, .65, .64, .63, .62, .61, .6, .59, .58, .765, .78, .795, .57, .56, .87, .88, .89].find(free) ?? .75;
  const above = window.y / HEIGHT;
  return { fit, cropX: .5, ...(fit === 'blur' && shape !== undefined ? { pictureShape: Math.round(shape * 1000) / 1000 } : {}), ...(cut ? { cutTop: cut } : {}), captions: { y: captionY }, titleY: above > .16 && !counted ? Math.round(above * .62 * 1000) / 1000 : cut ? .25 : .27 };
}
