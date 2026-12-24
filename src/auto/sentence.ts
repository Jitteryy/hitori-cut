import type { Box, Crop } from './plates';
import { median } from './shots';

export type Sentence = {
  kind: 'elimination' | 'knock';
  /** How well the worse of the two words was read, and the worst letter of the first one, 0..1. */
  sure: number; first: number;
  /** Where the line stands, in frame pixels, and its letters: the start of the line and of the verb, the size of a letter. */
  box: Box; start: number; verb: number; em: number;
  /** A small picture of the first letters of the name. */
  name: Uint8Array;
  /** In how many pictures right before this one the same words stood already, too faint or too covered to be read. */
  since: number;
};

/** Letters are compared on a grid of 12 cells a letter; both words have three of them. */
const EM = 12, WORD = 3 * EM;
/** The ink of a letter is a little lower than the letter itself. */
const INK = .886;
/** Letters without their brightness: the cells of a word sum up to nothing, and their squares to one. */
type Word = { letters: Float64Array; columns: number; rows: number };
function plain(cells: Float64Array, rows: number): Word {
  const mean = cells.reduce((a, b) => a + b) / cells.length, length = Math.sqrt(cells.reduce((a, b) => a + (b - mean) ** 2, 0));
  return { letters: cells.map(v => (v - mean) / length), columns: cells.length / rows, rows };
}
/** The same picture in cells twice as large. */
function halved(cells: Float64Array, columns: number, rows: number): Float64Array {
  const half = columns >> 1, out = new Float64Array(half * (rows >> 1));
  for (let r = 0, i = 0; r < rows; r += 2) for (let c = 0, p = r * columns; c < half; c++, i++, p += 2) out[i] = (cells[p] + cells[p + 1] + cells[p + columns] + cells[p + columns + 1]) / 4;
  return out;
}
/** Every word is kept twice, the second time in large cells: there its place is found much more quickly. */
const word = (text: string): { fine: Word; rough: Word } => {
  const cells = Float64Array.from(atob(text), c => c.charCodeAt(0));
  return { fine: plain(cells, EM), rough: plain(halved(cells, WORD, EM), EM / 2) };
};
type Letters = ReturnType<typeof word>;
const YOU = word('AQAQMR4mKAYAAAQDAAEaKgsAETAbAAAAAAAAAgIAAAEBAAAAAAA2qkKCfxAIBQYDAABEfUFBXJ5wQzghBBiZoJqrvaOdqYMBAAOBmzfRypiZmpswAACAVy09WatwQUImBCqwSAxbtDgOcKIDAD/RXWbCa3ltmdg3ADuqABg9VKZnNSoAACaz'
  + 'UBdfuj8dc6YBHKz9X5lpAHxLOnIKJaPHCYJ1U7VvXJwjACbUqIy4+aCQvbgFMrTaVDxSIaRuNzEASKyzBnorAIUhB4UjACjGQABPviwAZ7EHEDixRgCiTZluen8AGTOXAmaFf9CKeH4VACnZhV2S43VYm7UEABOySDe9MZ5kYbMVABClACVL'
  + 'RIwGAAAAAEXppIq2/5iJvrwAABWvUHmbAKFeL8U3AB23ABib1JMAAAAEAIiyFQBOxyUAasEYABarXlg/CaVdCXAkACCwGSev7LyPajgTFsmLAABJxR4IfLoZABeORAVDocxPABoHAB2ZcqmIKjGPzsREL7BIAAAvcimF2ZcOAAUzEwApWlgX'
  + 'AQICAAAwIy8HAAAMLT0QCS4IAQEIDwA2UiYA');
const KNOCKED = word('AQEAAAAnPgYAAAEAAgAABwgHBwAAAC4UARIdICEjJSQiHhUFAAAFCABmnxQAAgAAAACCeIS2ilgIBHcUAE+3xcjLzcfO8KgbAR5woZ7M+p2akEULABadC02LKAAoYIkZACJKSkpHS2/H+4gQAAApQDuIwUI3NhIAAmCeAHhTS0M7c4kYAAcH'
  + 'AwAARJ69YQwADhohGhhtrBwNEgwOJbmmN8qQpZ1hcIcWAAYICAQvz5wzAgAALXukpp3Q/6KhpJFDR7uhCDV4PyBVcYkYAQcIBwJG4zsAAwAACRJZJgBfrgwAQDYHEkOWABefWwBQhZcmAwcGBQFJ3TIBAgAAACy4VABnuAAAjHYAAB+SNH/p'
  + 'uVhhfZgoAwgKBwNL4jYAAAAAADLUXQBrvgQApYwAAC2ZAACUWwQXNpYnAA4PCwBH4jIAAAEAAC3Osn3F84mF6ZQAAC+hPWHGvXYPBZsoAAoIDA9Z3zAAAQMBABh1o6GkqqCs2HsAACGIZX9eKQIbg6cNAAYGMJvo0CQAAwMCAAEHCQoIBwcK'
  + 'LSQBABQ9EQUAAAAbUVANAgQCFlZtSAYAAwMB');
const KILLED = word('AyQaACMrBAQAAQYAACAsAgAAE0AVAAAAAAoaGxgZGx0dGRQFCVBkAFd+Pzo4WVAAAEi0XAEAKKMxAAMABEONnZmZmpifsIEWAABFR3VZMicrXqUdAAJQWiciRrRKHScOBBc6QDo0NE6WwGwPFRMDJVheJw4CAIUfCT4tMY+ttP/EqJ5MCgMA'
  + 'AAAAL3eNTxABHXFZAl5zj1AkBn4ZFYOhLi42YvGSNDYcBAICAQMhln4pBQABAAMUC0YzfScAAIEbABQ+EAAAXPGbDQACAgAEAAA0qjoAAwIAAAAAAEtaoVZMGYMTAAA2IwETlpyrQAAAAgACAAAzpjACAwEAADdrES0BYgA8DXoHABqrVQBf'
  + 'rC6GiQ0AAQECAgAyqC8AAAEAAHNyGoFNk1WEMXUAAFLDKzq1bzNUs08IBAQEBAAxpy0AAAECH7hIAFBTZF9eTHIAEq2YSLKMGn5id7A2AQMABQ9DpCoBAQAANZ8zAA0BAEGkwXQAL6FRdIgdAD07IpJUAQAFI3qspiEAAQEAECgKAQIABRxL'
  + 'SxwAChgJGBAAAAAAAxgVAAABETlINQYAAAAB');

/** The longest sentences reach this far from the middle of the screen, as a share of its height. */
export const SENTENCE_REACH = .56;

type Row = { middle: number; height: number };
/** Rows of thin light strokes in the middle of the screen, where every such sentence has letters. */
function findRows({ data, width, height, x, y: top, frameWidth, frameHeight }: Crop): Row[] {
  const middle = frameWidth / 2 - x, left = Math.max(8, Math.round(middle - frameHeight * .2)), right = Math.min(width - 8, Math.round(middle + frameHeight * .2));
  const from = Math.max(8, Math.round(frameHeight * .58) - top), to = Math.min(height - 8, Math.round(frameHeight * .86) - top), side = Math.max(2, Math.round(frameHeight * .005)), across = side * 4, down = side * width * 4;
  const strokes = new Uint16Array(to - from), found: Row[] = [];
  for (let y = from; y < to; y++) {
    let count = 0;
    for (let p = (y * width + left) * 4, end = p + (right - left) * 4; p < end; p += 4) {
      // Lighter than the picture on both sides, or above and below. Red is the darkest of the three colours in these letters.
      const v = data[p] - 20;
      if (v < 80 || data[p + 1] < 100 || data[p + 2] < 100 || (v < data[p - across] || v < data[p + across]) && (v < data[p - down] || v < data[p + down])) continue;
      count++;
    }
    strokes[y - from] = count;
  }
  for (let n = 0; n < 2; n++) {
    let peak = 0, most = 0;
    for (let i = 1; i < strokes.length; i++) { const v = Math.min(strokes[i], strokes[i - 1]); if (v > most) { most = v; peak = i; } }
    if (most < 10) break;
    // Outwards for as long as it pays: a thin row inside a letter does not end the line, and the world around it does.
    const grow = (step: 1 | -1) => { let edge = peak, sum = 0, best = 0; for (let i = peak + step; i >= 0 && i < strokes.length && sum > best - most; i += step) { sum += strokes[i] - most * .5; if (sum > best) { best = sum; edge = i; } } return edge; };
    const a = grow(-1), b = grow(1), h = b - a + 1;
    // A stroke or two for every letter that fits in there.
    if (h >= frameHeight * .0145 && h <= frameHeight * .032 && most * h / INK >= (right - left) * 2) found.push({ middle: from + (a + b + 1) / 2, height: h });
    strokes.fill(0, a, b + 1);
  }
  return found;
}

/** Only the thin light strokes around one row, whatever lies behind them. */
type Strokes = { light: Int16Array; width: number; height: number; top: number };
function strokesAround({ data, width, height }: Crop, middle: number, em: number): Strokes {
  // A stroke is thinner than this many blocks of two by two pixels: what is as light over so many of them, across and down, is the ground.
  const thick = Math.max(3, Math.min(4, Math.round(em * .21))), top = Math.max(0, Math.floor(middle - em * .7) - thick * 2), rows = (Math.min(height, Math.ceil(middle + em * .7) + thick * 2) - top) & ~1, half = width >> 1;
  const light = new Int16Array(width * rows), ground = new Int16Array(half * (rows >> 1)).fill(255);
  for (let y = 0, i = 0, p = top * width * 4; y < rows; y++) for (let x = 0, line = (y >> 1) * half; x < width; x++, i++, p += 4) {
    // The darkest of the three colours: white letters stay light, coloured things do not.
    const r = data[p], g = data[p + 1], b = data[p + 2], low = r < g ? r < b ? r : b : g < b ? g : b, q = line + (x >> 1);
    light[i] = low;
    if (x < half * 2 && low < ground[q]) ground[q] = low;
  }
  // The darkest and then the lightest of `thick` neighbours, gathered from pairs and one more step.
  const steps = [1, thick - 2, half, (thick - 2) * half];
  for (const step of steps) for (let i = 0, end = ground.length - step; i < end; i++) { const v = ground[i + step]; if (v < ground[i]) ground[i] = v; }
  for (const step of steps) for (let i = ground.length - 1; i >= step; i--) { const v = ground[i - step]; if (v > ground[i]) ground[i] = v; }
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0, line = (y >> 1) * half; x < width; x++, i++) light[i] -= ground[line + Math.min(half - 1, x >> 1)];
  return { light, width, height: rows, top };
}
type Strip = { cells: Float64Array; columns: number; left: number; size: number };
/** A part of the line on the grid. `left` is a pixel of the crop. */
function strip({ light, width, height, top }: Strokes, left: number, middle: number, em: number, columns: number): Strip {
  const size = em / EM, cells = new Float64Array(columns * EM), at = new Int32Array(columns), part = new Float64Array(columns);
  for (let c = 0; c < columns; c++) { const x = Math.min(width - 1.01, Math.max(0, left + (c + .5) * size - .5)); at[c] = x; part[c] = x - at[c]; }
  for (let r = 0, i = 0; r < EM; r++) {
    const y = Math.min(height - 1.01, Math.max(0, middle - top + (r + .5 - EM / 2) * size - .5)), row = Math.floor(y), f = y - row;
    for (let c = 0, p = row * width; c < columns; c++, i++) {
      const q = p + at[c], g = part[c], above = light[q] + (light[q + 1] - light[q]) * g, below = light[q + width] + (light[q + width + 1] - light[q + width]) * g;
      cells[i] = above + (below - above) * f;
    }
  }
  return { cells, columns, left, size };
}
/** The top of the curve through three neighbours: how far from the middle one, at most half a step, and how high. */
function peak(before: number, here: number, after: number): { by: number; top: number } {
  const bend = before - 2 * here + after;
  if (bend >= 0 || !before || !after) return { by: 0, top: here };
  const by = Math.max(-.5, Math.min(.5, (before - after) / (2 * bend)));
  return { by, top: here - (before - after) * by / 4 };
}
/** Where a word stands best, from column to column, and how much alike it is there. */
function find(cells: Float64Array, columns: number, { letters, columns: wide, rows }: Word, from = 0, to = columns - wide): { at: number; like: number } {
  let at = -1, like = 0, one = 0, two = 0, before = 0, left = 0, right = 0;
  const sums = new Float64Array(columns), squares = new Float64Array(columns), all = wide * rows;
  for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < columns; c++, i++) { sums[c] += cells[i]; squares[c] += cells[i] * cells[i]; }
  for (let c = from; c < from + wide - 1; c++) { one += sums[c]; two += squares[c]; }
  for (let c = from; c <= to; c++) {
    one += sums[c + wide - 1]; two += squares[c + wide - 1];
    const vary = two - one * one / all;
    let v = 0;
    if (vary > all * 40) {
      for (let r = 0, i = 0; r < rows; r++) for (let p = r * columns + c, end = p + wide; p < end; p++, i++) v += cells[p] * letters[i];
      v /= Math.sqrt(vary);
    }
    if (v > like) { like = v; at = c; left = before; right = 0; } else if (c === at + 1) right = v;
    before = v;
    one -= sums[c]; two -= squares[c];
  }
  // Letters stand between two columns as a rule.
  const { by, top } = peak(left, like, right);
  return { at: at + by, like: top };
}

/** The same for a long strip. */
function search({ cells, columns }: Strip, { fine, rough }: Letters, from = 0): { at: number; like: number } {
  const at = 2 * Math.round(find(halved(cells, columns, EM), columns >> 1, rough, from >> 1).at);
  return find(cells, columns, fine, Math.max(from, at - 2), Math.min(columns - WORD, at + 2));
}

/** How well the worst of the three letters fits. Two of them stand in other sentences as well: "using a first-aid kit", "somebody using this weapon knocked you". */
function worst({ cells, columns }: Strip, { fine: { letters } }: Letters, at: number): number {
  let least = 1;
  for (let from = 0; from < WORD; from += EM) {
    let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (let r = 0; r < EM; r++) for (let c = from, p = r * columns + Math.round(at) + from, i = r * WORD + from; c < from + EM; c++, p++, i++) { const a = cells[p], b = letters[i]; sa += a; sb += b; aa += a * a; bb += b * b; ab += a * b; }
    const n = EM * EM;
    least = Math.min(least, (n * ab - sa * sb) / Math.sqrt((n * aa - sa * sa) * (n * bb - sb * sb) + 1e-9));
  }
  return least;
}

/** The picture of the first letters of a name; a cell is this share of the height of the screen. */
const NAME = { columns: 32, rows: 8, cell: .0025 } as const;
/** Reads the sentence of the Chinese client, "you with this weapon knocked (or eliminated) that name". */
export function readSentence(crop: Crop): Sentence | null {
  const { x, y, width, frameWidth, frameHeight } = crop, middle = frameWidth / 2 - x, edge = Math.max(0, middle - frameHeight * SENTENCE_REACH);
  let best: Sentence | null = null;
  for (const row of findRows(crop)) {
    const tall = row.height / INK, strokes = strokesAround(crop, row.middle, tall);
    let you = { like: 0, left: 0, em: 0, middle: 0 };
    const keep = ({ at, like }: { at: number; like: number }, part: Strip, em: number, middle: number) => { if (like > you.like) you = { like, left: part.left + at * part.size, em, middle }; };
    // Small letters are only a few rows tall, so their size is not certain at first.
    for (const k of [1, 1.07, .93, 1.15, .87]) if (you.like < .75) {
      const em = tall * k, part = strip(strokes, edge, row.middle, em, Math.floor((middle - edge - em * 3) / em * EM));
      if (part.columns > WORD + 2) keep(search(part, YOU), part, em, row.middle);
    }
    if (you.like < .4) continue;
    // The size and the height of the letters, closer and closer.
    for (const step of [.045, .02, .01]) for (const [taller, lower] of [[-step, 0], [step, 0], [0, -step], [0, step]]) {
      const em = you.em * (1 + taller), middle = you.middle + lower * you.em, part = strip(strokes, you.left - you.em * .3, middle, em, WORD + 7);
      keep(find(part.cells, part.columns, YOU.fine), part, em, middle);
    }
    if (you.like < .55) continue;
    const { left, em } = you, rest = strip(strokes, left, you.middle, em, Math.floor((Math.min(width, 2 * middle - left + em * 9) - left) / em * EM)), from = WORD + EM;
    if (rest.columns < from + WORD + EM) continue;
    const down = search(rest, KNOCKED, from), dead = search(rest, KILLED, from), verb = dead.like > down.like ? dead : down, sure = Math.min(you.like, verb.like), first = worst(rest, YOU, 0);
    if (sure < .55 || Math.abs(dead.like - down.like) < .1 || best && best.sure > sure || first < .45 || worst(rest, verb === dead ? KILLED : KNOCKED, verb.at) < .45) continue;
    // Its own steps do not follow the size of a letter: that one is measured anew every time and is never quite the same.
    const name = new Uint8Array(NAME.columns * NAME.rows), step = frameHeight * NAME.cell / rest.size, begin = verb.at + WORD + (verb === dead ? 42 : 2);
    for (let r = 0, i = 0; r < NAME.rows; r++) for (let c = 0; c < NAME.columns; c++, i++) {
      let sum = 0;
      for (const v of [-.25, .25, .75, 1.25]) for (const u of [.25, .75]) {
        const x = begin + (c + u) * step - .5, y = EM / 2 + (r + v - NAME.rows / 2) * step - .5, x0 = Math.floor(x), y0 = Math.max(0, Math.min(EM - 2, Math.floor(y))), f = x - x0, g = Math.min(1, Math.max(0, y - y0)), p = y0 * rest.columns + x0;
        if (x0 + 1 < rest.columns) sum += (rest.cells[p] * (1 - f) + rest.cells[p + 1] * f) * (1 - g) + (rest.cells[p + rest.columns] * (1 - f) + rest.cells[p + rest.columns + 1] * f) * g;
      }
      name[i] = Math.min(255, sum / 8);
    }
    // The game centres the line, with a cheer in front of it and all that follows the name.
    const half = Math.max(middle - left, left + (verb.at + WORD) * rest.size + em * (verb === dead ? 7 : 4) - middle);
    best = { kind: verb === dead ? 'elimination' : 'knock', sure, first, start: left + x, verb: left + verb.at * rest.size + x, em, name, since: 0, box: { x: middle - half + x, y: you.middle - em / 2 + y, width: 2 * half, height: em } };
  }
  return best;
}

/** Reads one picture after another and finds in which of them a line began: it comes out of nothing, or somebody runs behind it. */
export function createSentenceReader(): (crop: Crop) => Sentence | null {
  /** The pictures since the last sentence, the newest first. */
  const past: Crop[] = [];
  return crop => {
    const now = readSentence(crop);
    if (!now) {
      // The picture itself belongs to the caller, who may use its memory again.
      const data = past.length > 7 ? past.pop()!.data : new Uint8ClampedArray(crop.data.length);
      data.set(crop.data); past.unshift({ ...crop, data });
      return null;
    }
    const middle = now.box.y + now.em / 2 - crop.y, words = [[now.start, YOU], [now.verb, now.kind === 'knock' ? KNOCKED : KILLED]] as const;
    const stood = (before: Crop) => { const strokes = strokesAround(before, middle, now.em); return words.every(([at, word]) => find(strip(strokes, at - crop.x - now.em / EM, middle, now.em, WORD + 2).cells, WORD + 2, word.fine).like >= .5); };
    while (now.since < past.length && stood(past[now.since])) now.since++;
    past.length = 0;
    return now;
  };
}

/** One line from its first picture to its last. */
export type Line = { from: number; until: number; readings: Sentence[] };
/** How long a line may be out of sight and still be the same one. The game takes every line away after 4.7 seconds. */
const AWAY = 2.5, LIFE = 5.2;
/** The game centres every line, so another weapon or a longer name moves both words. In a line that stays they keep their place within .06 of a letter. */
const inPlace = ({ readings }: Line, now: Sentence): boolean => now.kind === readings[0].kind
  && (['start', 'verb'] as const).every(word => Math.abs(median(readings.slice(-9).map(r => r[word])) - now[word]) < now.em * .08);
/** Groups readings into lines. A line that stays, or comes back from behind something, is one; another victim makes another one. */
export function sentenceLines(samples: readonly { time: number; sentence?: Sentence | null }[]): Line[] {
  const runs: Line[] = [], lines: Line[] = [];
  for (const [i, { time, sentence }] of samples.entries()) {
    if (!sentence) continue;
    const run = runs[runs.length - 1];
    if (run && time - run.until <= .35 && inPlace(run, sentence) && run.readings.slice(-9).some(r => sameName(r.name, sentence.name, false))) { run.until = time; run.readings.push(sentence); }
    else runs.push({ from: samples[i - sentence.since].time, until: time, readings: [sentence] });
  }
  for (const [i, run] of runs.entries()) {
    const next = runs[i + 1], last = lines[lines.length - 1], [first, second] = run.readings;
    if (!second) {
      // One odd look proves nothing. But the first picture of a line may stand aside, before the game has centred it.
      const wide = (s: Sentence) => s.verb - s.start;
      if (next && next.from - run.until <= .25 && next.readings[0].kind === first.kind && Math.abs(wide(next.readings[0]) - wide(first)) < first.em * .25 && !(last && run.from - last.until <= .35 && inPlace(last, first))) next.from = run.from;
      continue;
    }
    // Back to the line that had this name, over everything read in its place in between: something stood in front of it.
    const name = typical(run.readings.slice(0, 9));
    const goesOn = (line: Line | undefined): line is Line => !!line && inPlace(line, first) && (run.from - line.until <= .35 || run.from - line.until <= AWAY && run.until - line.from <= LIFE);
    let k = lines.length - 1;
    while (goesOn(lines[k]) && !sameName(typical(lines[k].readings.slice(-9)), name, true)) k--;
    const line = lines[k];
    if (goesOn(line)) { line.readings.push(...lines.splice(k + 1).flatMap(l => l.readings), ...run.readings); line.until = run.until; }
    else lines.push(run);
  }
  // Somebody's own words may begin with "you" and end with the verb. Their second and third letters never fit well, and those of the game do now and then even in a poor picture.
  return lines.filter(line => line.readings.some(r => r.first >= .6));
}
/** The picture of the name that most readings agree on. */
const typical = (readings: readonly Sentence[]): Uint8Array => readings[0].name.map((_, i) => median(readings.map(r => r.name[i])));
/** The same letters, up to a cell aside. `behind`: also when all of them are still there and something shines through behind them. */
function sameName(a: Uint8Array, b: Uint8Array, behind: boolean): boolean {
  const { columns, rows } = NAME, ink = [a, b].map(v => v.reduce((sum, c) => sum + c, 0)), [brightA, brightB] = [a, b].map(v => [...v].sort((p, q) => q - p)[Math.floor(v.length * .06)] * .5);
  // Without letters something only stands in front of the name.
  if (Math.min(...ink) < Math.max(...ink) * .35) return true;
  for (let down = -1; down <= 1; down++) for (let aside = -1; aside <= 1; aside++) {
    let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, inA = 0, inB = 0, lostA = 0, lostB = 0;
    for (let r = Math.max(0, -down); r < Math.min(rows, rows - down); r++) for (let c = Math.max(0, -aside); c < Math.min(columns, columns - aside); c++) {
      const p = a[r * columns + c], q = b[(r + down) * columns + c + aside];
      n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q;
      if (p > brightA) { inA++; if (q < p * .5) lostA++; }
      if (q > brightB) { inB++; if (p < q * .5) lostB++; }
    }
    const alike = (n * ab - sa * sb) / Math.sqrt((n * aa - sa * sa) * (n * bb - sb * sb) + 1e-9);
    if (alike >= (behind ? .6 : .76) || behind && alike >= .3 && (lostA <= inA * .02 || lostB <= inB * .02)) return true;
  }
  return false;
}
