import { fightEvents, type FightEvent, type Sample } from './events';
import { createGame, GAME_LOOKS, within } from './game';
import { gunshots, type Loudness } from './gunfire';
import { createPanels } from './panels';
import { NOTICE_AREA, readPlates, type Crop } from './plates';
import type { Scan } from './scan';
import { createScreen } from './screen';
import { createSight, withSeen } from './sight';
import { createSentenceReader, SENTENCE_REACH } from './sentence';
import { brightness, createLooker, createOverlay, findShots, median, without } from './shots';

/** Small grey pictures and readings of the game's own lines, a second. */
export const LOOKS = 30, READS = 10;
/**
 * Puts together what is seen in one recording. The page feeds it frames from the browser's decoder,
 * the search service on GitHub feeds it frames from FFmpeg, so both judge a clip by the same rules.
 */
export function createObserver(id: string, width: number, height: number) {
  const scale = Math.min(1, 720 / height), frame = { width: Math.round(width * scale), height: Math.round(height * scale) };
  const notice = { x: Math.round(frame.width * NOTICE_AREA.left), y: Math.round(frame.height * NOTICE_AREA.top), width: Math.round(frame.width * (NOTICE_AREA.right - NOTICE_AREA.left)), height: Math.round(frame.height * (NOTICE_AREA.bottom - NOTICE_AREA.top)) };
  /** The part of the frame that `read` wants. The size of the letters follows the height, so in a narrow picture a long sentence takes more of the width. */
  const left = Math.min(notice.x, Math.max(0, Math.round(frame.width / 2 - frame.height * SENTENCE_REACH))), right = Math.max(notice.x + notice.width, Math.min(frame.width, Math.round(frame.width / 2 + frame.height * SENTENCE_REACH)));
  const crop = { x: left, y: notice.y, width: right - left, height: notice.height };
  const looker = createLooker(), overlay = createOverlay(width / height), screen = createScreen(width / height), panels = createPanels(width / height), readSentence = createSentenceReader(), sight = createSight(width, height), game = createGame(), samples: Sample[] = [];
  return {
    frame, crop,
    /** The whole frame small, the part of it that `mark` wants. */
    sight: { frame: sight.whole, crop: sight.crop },
    /** Colours of the cheats, SIGHTS times a second. Without them nothing is known about when an enemy can be seen. */
    mark(time: number, data: Uint8ClampedArray): void { sight.add(time, data); },
    /** A grey picture of the whole frame, LOOK.width by LOOK.height. */
    look(time: number, grey: Uint8Array): void {
      if (looker.looks.length % 3 === 0) { overlay.add(grey); screen.add(time, grey); panels.add(time, grey); }
      if (looker.looks.length % (LOOKS / GAME_LOOKS) === 0) game.add(time, grey);
      looker.add(time, grey);
    },
    read(time: number, data: Uint8ClampedArray): void {
      const seen: Crop = { ...crop, data, frameWidth: frame.width, frameHeight: frame.height };
      samples.push({ time, plates: readPlates(middle(seen, notice.x, notice.width)), sentence: readSentence(seen) });
    },
    /** Null when there was nothing to look at. */
    finish(duration: number, fps: number, sound: Loudness | null): Scan | null {
      if (!samples.length) return null;
      const { shots: whole, cuts, jumps } = findShots(looker.looks, duration), seen = without(whole, screen.hidden());
      const loot = panels.open(), marks = sight.finish(), noticed = fightEvents(id, { samples, shots: seen, cuts: cuts.map(c => c.time), gunshots: gunshots(sound), width: frame.width, height: frame.height }), words = screen.words(usualRows(noticed));
      // A line of the game that shows up in an advert is nobody's kill in this clip.
      const played = game.played(noticed, seen, jumps, duration, words.times), events = noticed.filter(e => !played || played.some(g => e.result > g.start - .1 && e.result < g.end + .1)), shots = within(seen, played);
      return {
        duration, width, height, fps, sound, clutter: overlay.share(),
        shots, cuts: cuts.map(c => c.time), jumps, light: brightness(looker.looks, duration),
        events: withSeen(events, marks), ...(marks.length ? { marks } : {}), words, game: played, ...(loot.length ? { loot } : {}),
      };
    },
  };
}

/** A narrower part of a crop. */
function middle(crop: Crop, x: number, width: number): Crop {
  if (crop.x === x && crop.width === width) return crop;
  const data = new Uint8ClampedArray(width * crop.height * 4);
  for (let y = 0; y < crop.height; y++) { const from = (y * crop.width + x - crop.x) * 4; data.set(crop.data.subarray(from, from + width * 4), y * width * 4); }
  return { ...crop, data, x, width };
}

/** Where the game wrote most of its results. */
function usualRows(events: readonly FightEvent[]): { top: number; bottom: number }[] {
  const areas = events.flatMap(e => e.area ?? []);
  return areas.length ? [{ top: median(areas.map(a => a.top)), bottom: median(areas.map(a => a.bottom)) }] : [];
}
