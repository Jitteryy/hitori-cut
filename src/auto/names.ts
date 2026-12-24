import type { Range } from './shots';

/**
 * Somebody's channel, the name of another cheat, a sticker or a face over the game. A viewer must not be sent there.
 * Only the pieces that will be shown are looked at, several times each: in a fight the world never keeps still, so whatever
 * has the same edges in every look was laid over the picture. The game's own buttons are told apart by their place and shape.
 */
export type Names = {
  /** Share of the height that has to go at the top; 0 when it is clean. */
  cut: number;
  /** Something of that kind also stands lower, where it cannot be cut away. */
  left: boolean;
};
export const CLEAN: Names = { cut: 0, left: false };
export type NamesMessage = { names: Names; problem?: undefined } | { names?: undefined; problem: string };
/** Nobody else is advertised, and enough of the picture is left. Otherwise another recording is better. */
export const nameless = (names?: Names): boolean => !names || !names.left && names.cut <= GOOD;
/** The visible middle of the recording, small. */
export const WINDOW = { width: 270, height: 480 } as const;
/** So many looks at every piece. */
export const LOOKS_A_PIECE = 9;
/** More than this is not cut away: the crosshair would come under the title. */
const REACH = .2;
/** Beyond this a recording of 720 lines gets visibly softer. */
const GOOD = .175;
/** The compass is above this line, the weapons and the health bar are below that one. */
const COMPASS = .066, BUTTONS = .86;
/** Down to here the game has nothing of its own but the map on the right. */
const UPPER = .35, MAP = .6;
/** A step between two neighbouring points that belongs to a letter. */
const EDGE = 28;
/** Something that is there in fewer pieces is a message of the game or a line of the story. */
const LASTING = .6;
/** With more than this standing still around the crosshair nobody moved, and the piece says nothing. */
const STILL = .05;

/** The place of the window in a recording, or null when nothing of the sides is lost: such a picture was made for a phone. */
export function windowOf(width: number, height: number): { x: number; width: number } | null {
  const seen = height * 9 / 16;
  return width < seen * .98 ? null : { x: Math.max(0, (width - seen) / 2), width: Math.min(width, seen) };
}
/** The moments to look at inside one piece. */
export const momentsOf = ({ start, end }: Range): number[] => Array.from({ length: LOOKS_A_PIECE }, (_, i) => start + (end - start) * (i + .5) / LOOKS_A_PIECE);

export function createNames() {
  const { width, height } = WINDOW, held = new Uint8Array(width * height);
  let steady: Uint8Array | null = null, looks = 0, pieces = 0, cut = 0;
  /** What stood still in the piece that is over now. */
  const close = () => {
    const middle = steady?.subarray(width * height * .3, width * height * .7);
    if (!steady || !middle || looks < 5 || middle.reduce((n, v) => n + v, 0) > middle.length * STILL) { steady = null; return; }
    pieces++;
    for (let i = 0; i < held.length; i++) held[i] += steady[i];
    // The numbers of the compass keep still too while nobody turns, so that part is judged by all pieces together.
    cut = Math.max(cut, below(groups(steady).filter(g => g.bottom > COMPASS)));
    steady = null;
  };
  return {
    /** From here on the looks belong to another piece. */
    piece(): void { close(); steady = new Uint8Array(width * height).fill(1); looks = 0; },
    /** WINDOW.width by WINDOW.height points, four bytes each. */
    add(data: Uint8ClampedArray): void {
      if (!steady) return;
      looks++;
      const row = width * 4, step = (at: number, next: number) => Math.max(Math.abs(data[at] - data[next]), Math.abs(data[at + 1] - data[next + 1]), Math.abs(data[at + 2] - data[next + 2])) > EDGE;
      for (let y = 0, i = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, i++, at += 4) if (steady[i] && !(x < width - 1 && step(at, at + 4) || y < height - 1 && step(at, at + row))) steady[i] = 0;
    },
    finish(): Names {
      close();
      if (!pieces) return CLEAN;
      const lasting = groups(held.map(n => Number(n >= pieces * LASTING)));
      cut = Math.max(cut, below(lasting));
      // A little air, so that no rest of a letter stays at the edge.
      return { cut: cut && Math.round((cut + .003) * 1000) / 1000, left: lasting.some(g => g.bottom > REACH && g.bottom <= BUTTONS && (g.top < UPPER ? menu(g) : foreign(g))) };
    },
  };
}

/** Everything as shares of the window, `width` and `height` in points. */
type Group = { left: number; right: number; top: number; bottom: number; width: number; height: number; points: number; dense: number };
/** Words at the top. The map, its frame and its buttons are on the right; only a dense logo there is somebody's. */
const written = (g: Group): boolean => g.left >= MAP ? g.points >= 700 && g.dense >= .4 : g.points >= 230;
/** The lower edge of the words at the top, with the number that belongs to them. */
function below(list: readonly Group[]): number {
  let edge = Math.max(0, ...list.filter(g => g.bottom <= REACH && written(g)).map(g => g.bottom));
  // A number in the very middle right under a name counts the enemies. Next to the counter of kills it would only confuse.
  if (edge) for (const g of [...list].sort((a, b) => a.top - b.top)) if (g.bottom > edge && g.bottom <= REACH && g.top < edge + .045 && g.points >= 45 && g.left > .4 && g.right < .6) edge = g.bottom;
  return edge;
}
/** The menu of another cheat that hangs below. */
const menu = (g: Group): boolean => g.left < .7 && g.points >= 180 && g.dense >= .3 || g.left < MAP && g.points >= 230;
/** Lower down the game has buttons, weapons and a list of the squad, all drawn in thin lines. Large letters are dense, a face or a badge is about as wide as it is high. */
const foreign = (g: Group): boolean => g.points >= 450 && g.dense >= .36 && g.height >= 14 || g.points >= 350 && g.dense >= .23 && g.height >= 28 && g.width < g.height * 1.7 && g.height < g.width * 1.7;

/** Letters that stand close to each other are one line. */
export function groups(steady: Uint8Array): Group[] {
  const { width, height } = WINDOW, wide = new Uint8Array(steady.length), grown = new Uint8Array(steady.length), found: Group[] = [];
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) if (steady[i]) wide.fill(1, i - Math.min(5, x), i + Math.min(5, width - 1 - x) + 1);
  for (let i = 0; i < wide.length; i++) grown[i] = wide[i] | (i >= width ? wide[i - width] : 0) | (i + width < wide.length ? wide[i + width] : 0);
  const across = new Uint16Array(height);
  for (let first = 0; first < grown.length; first++) {
    if (!grown[first]) continue;
    const open = [first];
    let left: number = width, right = 0, points = 0;
    across.fill(0); grown[first] = 0;
    for (let i = open.pop(); i !== undefined; i = open.pop()) {
      const x = i % width, y = (i - x) / width;
      if (steady[i]) { left = Math.min(left, x); right = Math.max(right, x + 1); across[y]++; points++; }
      for (const next of [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (next >= 0 && grown[next]) { grown[next] = 0; open.push(next); }
    }
    // The upright line of a frame that touches a word does not make the word taller.
    const top = across.findIndex(n => n > 4), bottom = height - [...across].reverse().findIndex(n => n > 4);
    if (top >= 0) found.push({ left: left / width, right: right / width, top: top / height, bottom: bottom / height, width: right - left, height: bottom - top, points, dense: points / ((right - left) * (bottom - top)) });
  }
  return found;
}
