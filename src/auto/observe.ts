import { fightEvents, type FightEvent, type Sample } from './events';
import { gunshots, type Loudness } from './gunfire';
import { createNames, stripOf } from './names';
import { NOTICE_AREA, readPlates } from './plates';
import type { Scan } from './scan';
import { createScreen } from './screen';
import { brightness, createLooker, createOverlay, findShots, median, without } from './shots';

/** Small grey pictures and readings of the game's own lines, a second. */
export const LOOKS = 30, READS = 10;
/**
 * Puts together what is seen in one recording. The page feeds it frames from the browser's decoder,
 * the search service on GitHub feeds it frames from FFmpeg, so both judge a clip by the same rules.
 */
export function createObserver(id: string, width: number, height: number) {
  const scale = Math.min(1, 720 / height), frame = { width: Math.round(width * scale), height: Math.round(height * scale) };
  /** The part of the frame that `read` wants. */
  const crop = { x: Math.round(frame.width * NOTICE_AREA.left), y: Math.round(frame.height * NOTICE_AREA.top), width: Math.round(frame.width * (NOTICE_AREA.right - NOTICE_AREA.left)), height: Math.round(frame.height * (NOTICE_AREA.bottom - NOTICE_AREA.top)) };
  const looker = createLooker(), overlay = createOverlay(width / height), screen = createScreen(width / height), names = createNames(), samples: Sample[] = [];
  return {
    frame, crop,
    /** The part of the recording that `top` wants, in its own points. */
    strip: stripOf(width, height),
    /** A grey picture of the whole frame, LOOK.width by LOOK.height. */
    look(time: number, grey: Uint8Array): void {
      if (looker.looks.length % 3 === 0) { overlay.add(grey); screen.add(time, grey); }
      looker.add(time, grey);
    },
    /** Now and then a small coloured picture of that part, STRIP.width by STRIP.height. */
    top(data: Uint8ClampedArray): void { names.add(data); },
    read(time: number, data: Uint8ClampedArray): void { samples.push({ time, plates: readPlates({ data, width: crop.width, height: crop.height, x: crop.x, y: crop.y, frameWidth: frame.width, frameHeight: frame.height }) }); },
    /** Null when there was nothing to look at. */
    finish(duration: number, fps: number, sound: Loudness | null): Scan | null {
      if (!samples.length) return null;
      const { shots: whole, cuts, jumps } = findShots(looker.looks, duration), shots = without(whole, screen.hidden());
      const events = fightEvents(id, { samples, shots, cuts: cuts.map(c => c.time), gunshots: gunshots(sound), width: frame.width, height: frame.height });
      return {
        duration, width, height, fps, sound, clutter: overlay.share(),
        shots, cuts: cuts.map(c => c.time), jumps, light: brightness(looker.looks, duration),
        events, words: screen.words(usualRows(events)), names: names.finish(),
      };
    },
  };
}

/** Where the game wrote most of its results. */
function usualRows(events: readonly FightEvent[]): { top: number; bottom: number }[] {
  const areas = events.flatMap(e => e.area ?? []);
  return areas.length ? [{ top: median(areas.map(a => a.top)), bottom: median(areas.map(a => a.bottom)) }] : [];
}
