import type { Grade } from '../grade';
import { GAME_LINE, STATUS_LINE, type Borders } from './borders';
import type { Area } from './events';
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
  /** Only a look at the whole width knows this: the middle alone, which is all a phone shows, is better than that. */
  beside?: true;
  /** Only from a look at the whole width: the edge with what stood there in a single piece as well. The game writes messages in the same place, so this is not sure. */
  lone?: number;
  /** Only from a look at the whole width: where somebody's words stay in the picture, as shares of the recording. */
  stays?: Area[];
  /** Only from a look at the whole width: small green lines of another cheat in a lower corner, as shares of the recording. They are small enough to be covered. */
  covers?: Area[];
  /** Black bars of the recording above and below the game, as shares of its height. Not part of a look at the whole width. */
  bars?: Bars;
  /** The light of every piece that was looked at, by the time it starts at. */
  light?: { sourceId?: string; start: number; grade: Grade }[];
};
export type Bars = Pick<Borders, 'top' | 'bottom'>;
export const CLEAN: Names = { cut: 0, left: false };
export type NamesMessage = { names: Names; problem?: undefined } | { names?: undefined; problem: string } | { /** Only a sign of life. */ progress: number; names?: undefined; problem?: undefined };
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
/** The long video takes no more than this off a recording, its black bar counted in, with a little air under the name: no rest of a letter stays at the edge. */
const DEEPEST = .25, AIR = .003;
/** The compass is above this line, the weapons and the health bar are below that one. These and all other heights are shares of the game: black bars of a recording move everything in it. */
const COMPASS = .066, BUTTONS = .86;
/** Down to here the game has nothing of its own but the map on the right. */
const UPPER = .35, MAP = .6;
/** A step between two neighbouring points that belongs to a letter. */
const EDGE = 28;
/** Something that is there in fewer pieces is a message of the game or a line of the story. */
const LASTING = .6;
/** Cheats write their status in pure green. The game has nothing of that colour but the sign of a way out right under the compass; grass and smoke are far from it. */
const GREEN = 50;
/** What is darker than this in every look is a black bar of the recording. */
const BLACK = 20;
/** With more than this standing still around the crosshair nobody moved, and the piece says nothing. */
const STILL = .05;

/** The place of the window in a recording, or null when nothing of the sides is lost: such a picture was made for a phone. */
export function windowOf(width: number, height: number): { x: number; width: number } | null {
  const seen = height * 9 / 16;
  return width < seen * .98 ? null : { x: Math.max(0, (width - seen) / 2), width: Math.min(width, seen) };
}
/** The same window three times next to each other, for a picture that is shown almost whole: the middle, the left and the right one. In a narrow picture they overlap. */
export function windowsOf(width: number, height: number): { x: number; width: number }[] {
  const middle = windowOf(width, height);
  return middle ? [middle, ...[middle.x - middle.width, middle.x + middle.width].map(x => ({ x: Math.min(width - middle.width, Math.max(0, x)), width: middle.width }))] : [];
}
/** The moments to look at inside one piece. */
export const momentsOf = ({ start, end }: Range): number[] => Array.from({ length: LOOKS_A_PIECE }, (_, i) => start + (end - start) * (i + .5) / LOOKS_A_PIECE);

/** With several `windows` the picture is shown almost whole, and nothing is cut away on the word of a single piece. */
export function createNames(windows = 1) {
  const { width, height } = WINDOW, wide = windows > 1, seen: Uint8Array[] = [], held = Array.from({ length: windows }, () => new Uint8Array(width * height));
  /** How often a point was not green in this piece, and the green lines of every piece, by window. */
  const pale = held.map(sum => new Uint8Array(sum.length)), green: Group[][][] = [];
  /** Black in every look, by window. */
  const dark = held.map(sum => new Uint8Array(sum.length).fill(1));
  /** How much of a row is set, over all windows. */
  const share = (all: readonly Uint8Array[], y: number) => all.reduce((sum, points) => points.subarray(y * width, (y + 1) * width).reduce((n, v) => n + v, sum), 0) / all.length / width, blackness = (y: number) => share(dark, y);
  /** Bars that nobody measured before: rows without a light point from the edge on. A picture that is black almost everywhere has none. */
  const barsOf = (): Bars => {
    const [top, bottom] = [(n: number) => n, (n: number) => height - 1 - n].map(row => { let n = 0; while (n < height / 2 && blackness(row(n)) > .99) n++; return n && (n + 1) / height; });
    return top + bottom < .8 ? { top, bottom } : { top: 0, bottom: 0 };
  };
  /** Words in a bar end it for the eye. Around them it stays black down to the game, which begins with an edge that never moves, here or on the other side: bars are equally high. `still` are the points that keep still, by window. */
  const behindWords = (bars: Bars, still: readonly Uint8Array[]): Bars => {
    const row = (side: number, n: number) => blackness(side ? height - 1 - n : n), from = [bars.top, bars.bottom].map(v => Math.max(0, Math.round(v * height) - 1));
    const deep = from.map((start, side) => { let end = start; for (let n = start; n < height * .4 && n < end + height * .05; n++) if (row(side, n) > .4) end = n + 1; return end; });
    const hard = deep.map((end, side) => [-2, -1, 0, 1].some(n => end + n >= 0 && share(still, side ? height - 1 - end - n : end + n) > .5));
    const [top, bottom] = from.map((start, side) => {
      // The black of a dark sky or a tunnel ends now here, now there, and it is no bar, whatever the game writes on it.
      const own = deep[side], other = deep[1 - side], end = hard[side] || hard[1 - side] && Math.abs(own - other) <= 5 ? own : hard[1 - side] ? Math.min(own, other) : start;
      // The bar begins above the words, and they begin where it seemed to end. Or they stand beside the windows. The long video cannot take a very high bar away: there only the words go.
      const words = start >= 5 && end >= start + 5 && !(wide && !side && (end + 1) / height > DEEPEST) && (Array.from({ length: end - start }, (_, n) => row(side, start + n)).every(v => v > .99) || still.flatMap(groups).some(g => written(g) && Math.abs((side ? 1 - g.bottom : g.top) * height - start) <= 3));
      return words ? (end + 1) / height : side ? bars.bottom : bars.top;
    });
    return { top, bottom };
  };
  let steady: Uint8Array[] | null = null, looks = 0, pieces = 0;
  /** What stood still in the piece that is over now. */
  const close = () => {
    const middle = steady?.[0].subarray(width * height * .3, width * height * .7);
    if (!steady || !middle || looks < 5 || middle.reduce((n, v) => n + v, 0) > middle.length * STILL) { steady = null; return; }
    pieces++;
    for (const [n, sum] of held.entries()) for (let i = 0; i < sum.length; i++) sum[i] += steady[n][i];
    seen.push(steady[0]);
    // One look may be a flash or a cut.
    green.push(pale.map(misses => groups(misses.map(n => Number(n <= 1)))));
    steady = null;
  };
  return {
    /** From here on the looks belong to another piece. */
    piece(): void { close(); steady = held.map(() => new Uint8Array(width * height).fill(1)); looks = 0; for (const misses of pale) misses.fill(0); },
    /** WINDOW.width by WINDOW.height points, four bytes each. Every look begins with the middle window, the first one. */
    add(data: Uint8ClampedArray, window = 0): void {
      const still = steady?.[window];
      if (!still) return;
      if (!window) looks++;
      const row = width * 4, misses = pale[window], black = dark[window], step = (at: number, next: number) => Math.max(Math.abs(data[at] - data[next]), Math.abs(data[at + 1] - data[next + 1]), Math.abs(data[at + 2] - data[next + 2])) > EDGE;
      for (let y = 0, i = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, i++, at += 4) if (still[i] && !(x < width - 1 && step(at, at + 4) || y < height - 1 && step(at, at + row))) still[i] = 0;
      for (let i = 0, at = 0; i < misses.length; i++, at += 4) { const other = Math.max(data[at], data[at + 2]); if (data[at + 1] - other <= GREEN) misses[i]++; if (other > BLACK || data[at + 1] > BLACK) black[i] = 0; }
    },
    /** `bars` are the black ones above and below the game: they are only known when everything was looked at. Whoever saw the whole width measured them better than the windows can. */
    finish(measured: Bars = barsOf()): Names {
      close();
      if (!pieces) return CLEAN;
      const most = held.map(sum => sum.map(n => Number(n >= pieces * LASTING))), bars = behindWords(measured, most), { top } = bars, game = 1 - top - bars.bottom, reach = wide ? Math.min(REACH, (DEEPEST - AIR - top) / game) : REACH, inside = (list: Group[]) => list.map(g => ({ ...g, top: (g.top - top) / game, bottom: (g.bottom - top) / game, width: g.width / game, height: g.height / game, points: g.points / game ** 2 })), row = (y: number) => top + y * game;
      // The edge of a bar keeps still as well. The map, the counter of kills and the compass touch it and would be one thing with it, as wide as the picture.
      const from = top && (Math.round(top * height) + 1) * width, to = (height - (bars.bottom && Math.round(bars.bottom * height) + 1)) * width, still = (points: Uint8Array) => { const rest = new Uint8Array(points.length); rest.set(points.subarray(from, to), from); return inside(groups(rest)); };
      // Thin lines stay as thick as they are in a smaller game: a button of the game is denser there and would pass for a logo.
      const thin = (g: Group): Group => ({ ...g, points: g.points * game, dense: g.dense * Math.sqrt(game) }), logo = (g: Group) => badge(thin(g));
      const [lasting, ...sides] = most.map(still), beside = sides.flat().filter(logo);
      // With words in it the whole bar goes, and so does what is left of them below its edge.
      const words = top > measured.top, last = (Math.round(top * height) - 4) * width, through = words ? Math.max(0, ...[lasting, ...sides].flatMap((list, n) => list.filter(g => g.top < .01 && g.bottom <= Math.min(COMPASS, reach) && dark[n].subarray(last + g.left * width, last + g.right * width).includes(0)).map(g => g.bottom))) : 0;
      // The numbers of the compass keep still too while nobody turns, so that part is judged by all pieces together.
      const lists = seen.map(points => still(points).filter(g => g.bottom > COMPASS && !(wide && marker(g)))), lone = Math.max(through, ...lists.map(list => below(list, reach)));
      // In the place of the compass only what is there in most of at least three pieces is a name: nobody looks in the same direction for so long.
      const cut = wide ? Math.max(through, repeated(lists, reach), below(lasting.filter(g => pieces > (g.bottom > COMPASS ? 1 : 2) && !marker(g)), reach)) : Math.max(lone, below(lasting));
      const airy = (edge: number) => edge ? Math.round((row(edge) + AIR) * 1000) / 1000 : words ? Math.round(top * 1000) / 1000 : 0, low = lasting.filter(g => g.bottom > reach && g.bottom <= BUTTONS && (g.top < UPPER ? menu(g) : foreign(thin(g))));
      // A line of a cheat is there in most of the pieces. Now and then it jumps, so every place of it counts. At the top and at the lower edge it is cut away.
      const lines = green.map(all => all.map(list => inside(list).filter(g => lettered(g) && g.top > REACH && g.top + g.bottom < 2 * (1 - (wide ? GAME_LINE : STATUS_LINE))))), told = lines.filter(all => all.some(list => list.length)).length >= Math.max(2, pieces * LASTING) ? lines : [];
      const middle: Names = { cut: airy(cut), left: low.length > 0, ...(!wide && (words || bars.bottom > measured.bottom) ? { bars } : {}) };
      // A phone shows the middle only, and there nothing can be covered.
      if (!wide) return told.length ? { ...middle, left: true } : middle;
      // Every window has its own shares; the worker knows where the windows stand.
      const stays = [low, ...sides.map(side => side.filter(g => logo(g) && g.bottom > reach))].flatMap((list, window) => list.map(({ left, top, right, bottom }) => ({ left: left + window * 2, top: row(top), right: right + window * 2, bottom: row(bottom) })));
      const covers = told.flatMap(all => all.flatMap((list, window) => list.map(({ left, top, right, bottom }) => ({ left: left + window * 2, top: row(top), right: right + window * 2, bottom: row(bottom) }))));
      Object.assign(middle, { lone: airy(lone), ...(stays.length ? { stays } : {}), ...(covers.length ? { covers } : {}) });
      if (!beside.length) return middle;
      const whole: Names = { ...middle, cut: airy(Math.max(cut, ...beside.filter(g => g.bottom <= reach).map(g => g.bottom))), left: middle.left || beside.some(g => g.bottom > reach) };
      return nameless(middle) && !nameless(whole) ? { ...whole, beside: true } : whole;
    },
  };
}

/** Everything as shares of the window, or of the game in it; `width` and `height` in points. Between black bars the game is smaller, and its sizes are given as if it filled the window. */
type Group = { left: number; right: number; top: number; bottom: number; width: number; height: number; points: number; dense: number };
/** Words at the top. The map, its frame and its buttons are on the right; only a dense logo there is somebody's. */
const written = (g: Group): boolean => g.left >= MAP ? g.points >= 700 && g.dense >= .4 : g.points >= 230;
/** The lower edge of the words at the top, with the number that belongs to them. `parts` of a line are not enough where a single piece decides nothing. */
function below(all: readonly Group[], reach = REACH, parts = true): number {
  const list = all.filter(g => g.bottom <= reach);
  let edge = Math.max(0, ...list.filter(written).map(g => g.bottom));
  // Thin letters lose their edges where the world behind them is as bright, and a second line right under a name falls apart. Its parts on one row count together.
  if (edge && parts) for (const g of list) if (loose(g) && g.top < edge + .045) { const row = list.filter(o => loose(o) && Math.abs(o.top - g.top) < .01 && Math.abs(o.bottom - g.bottom) < .01); if (row.length > 1 && row.reduce((n, o) => n + o.points, 0) >= 230) edge = Math.max(edge, ...row.map(o => o.bottom)); }
  // A number in the very middle right under a name counts the enemies. Next to the counter of kills it would only confuse.
  if (edge) for (const g of [...list].sort((a, b) => a.top - b.top)) if (g.bottom > edge && g.top < edge + .045 && g.points >= 45 && g.left > .4 && g.right < .6) edge = g.bottom;
  return edge;
}
/** A part of a flat line of letters, wider than the sign of a way out. */
const loose = (g: Group): boolean => g.left < MAP && g.width > 32 && g.height <= 16 && g.points >= 45;
/** The green sign of a way out slides along the compass, with its number and the way to it. While nobody turns, it stands still like a name. The number of the compass itself is as small. */
const marker = (g: Group): boolean => g.width <= 32 && g.height <= 26 && g.bottom < .125;
/** The lower edge of what stands at the same place in at least two pieces. A message of the game is there once. */
function repeated(pieces: readonly (readonly Group[])[], reach: number): number {
  const again = (g: Group, i: number) => Math.max(0, ...pieces.flatMap((list, k) => k === i ? [] : list.filter(o => written(o) && Math.min(o.bottom, g.bottom) - Math.max(o.top, g.top) > .5 * Math.min(o.bottom - o.top, g.bottom - g.top) && Math.min(o.right, g.right) > Math.max(o.left, g.left)).map(o => o.bottom)));
  return Math.max(0, ...pieces.map((list, i) => below(list.flatMap(g => { if (!written(g)) return [g]; const bottom = Math.min(g.bottom, again(g, i)); return bottom > g.top ? [{ ...g, bottom }] : []; }), reach, false)));
}
/** A line of small letters, or a few of them that touch: no round badge, no thin bar and no patch of one colour. */
const lettered = (g: Group): boolean => g.width >= 24 && g.height >= 5 && g.height <= 64 && g.points >= 40 && g.dense <= .8;
/** The crosshair, the notices and the weapons are between these; what is covered stays beside and below. */
const SIDES = { left: .34, right: .66 }, CORNER = { width: .34, height: .32 }, AROUND = { x: .012, y: .016 };
/** Lines in a lower corner become one small box each. In any other place they cannot be hidden, and the recording counts as one with a foreign name. All in shares of the recording. */
export function covering({ covers: lines = [], ...names }: Names): Names {
  if (!lines.length) return names;
  const boxes: Area[] = [];
  for (const line of lines) {
    let box = { ...line };
    for (let i = boxes.length - 1; i >= 0; i--) { const b = boxes[i]; if (b.left < box.right + .02 && b.right > box.left - .02 && b.top < box.bottom + .04 && b.bottom > box.top - .04) { box = { left: Math.min(b.left, box.left), top: Math.min(b.top, box.top), right: Math.max(b.right, box.right), bottom: Math.max(b.bottom, box.bottom) }; boxes.splice(i, 1); i = boxes.length; } }
    boxes.push(box);
  }
  const small = boxes.filter(b => (b.right <= SIDES.left || b.left >= SIDES.right) && b.top >= UPPER && b.right - b.left <= CORNER.width && b.bottom - b.top <= CORNER.height), hidden = (a: Area) => small.some(b => a.left > b.left - .02 && a.right < b.right + .02 && a.top > b.top - .02 && a.bottom < b.bottom + .02);
  const covers = small.map(b => ({ left: Math.max(0, b.left - AROUND.x), top: b.top - AROUND.y, right: Math.min(1, b.right + AROUND.x), bottom: Math.min(1, b.bottom + AROUND.y) }));
  return { ...names, left: boxes.length > small.length || names.left && !(names.stays?.length && names.stays.every(hidden)), ...(covers.length ? { covers } : {}) };
}
/** The menu of another cheat that hangs below. */
const menu = (g: Group): boolean => g.left < .7 && g.points >= 180 && g.dense >= .3 || g.left < MAP && g.points >= 230;
/** Lower down the game has buttons, weapons and a list of the squad, all drawn in thin lines. Large letters are dense, a face or a badge is about as wide as it is high. */
const foreign = (g: Group): boolean => g.points >= 450 && g.dense >= .36 && g.height >= 14 || g.points >= 350 && g.dense >= .23 && g.height >= 28 && g.width < g.height * 1.7 && g.height < g.width * 1.7;
/** At the sides the game has its line of kills and its own name at the very top, the map with one small line under it, and round buttons in thin lines. A foreign logo is far denser, foreign letters are larger. */
const badge = (g: Group): boolean => g.bottom > COMPASS && g.bottom <= BUTTONS && (g.dense >= .5 && g.points >= 400
  || g.dense >= .34 && (g.top < UPPER ? g.points >= 900 && (g.height >= 25 || g.width >= 130) : g.points >= (g.width > g.height * 2 ? 450 : 600)));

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
