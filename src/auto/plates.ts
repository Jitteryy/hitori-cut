/** Reads the game's own kill notices from a crop of the lower middle of the screen.
 *
 * PUBG Mobile draws two rows there, whatever the language or the HUD size:
 *   [orange tag] Honor Obtained: +83        only after an elimination that counts for the player
 *   [team badge] name  weapon  icon  name   light blue text for the squad's knocks and eliminations,
 *                                           red text when a team mate goes down (never a highlight)
 * and a red kill counter below them, which only follows the player's own elimination.
 * Everything here is plain pixel counting, so it runs in a worker, in tests and in the evaluation script. */

export type Crop = {
  data: Uint8ClampedArray; width: number; height: number;
  /** Position of the crop and the size of the whole picture, in the same pixels. */
  x: number; y: number; frameWidth: number; frameHeight: number;
};
export type Badge = 'yellow' | 'orange' | 'blue' | 'green';
export type Box = { x: number; y: number; width: number; height: number };
export type PlateReading = {
  /** The orange tag of the reward row, in frame pixels. */
  reward: Box | null;
  /** The light blue notice itself. */
  notice: Box | null;
  badge: Badge | null;
  /** Red kill counter under the notice: share of red pixels where it is drawn. */
  counter: number;
  /** Which text is on screen; compare with sameText(). */
  text: Uint8Array | null;
  /** The first name of the line: who did it. */
  name: Uint8Array | null;
};
export const EMPTY_READING: PlateReading = { reward: null, notice: null, badge: null, counter: 0, text: null, name: null };

/** The part of the picture where the notices can appear. */
export const NOTICE_AREA = { left: .22, right: .78, top: .5, bottom: .94 } as const;

const ORANGE = 1, CYAN = 2, RED = 4, WHITE = 8, YELLOW = 16;

function classify(crop: Crop): Uint8Array {
  const { data, width, height } = crop, out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    let kind = 0;
    if (r > 170 && g > 95 && g < 226 && b < 150 && r - b > 70 && r - g > 15 && r - g < 120) kind = ORANGE;
    else if (g > 85 && b > 85 && Math.min(g, b) - r > 18 && Math.abs(g - b) < 62) kind = CYAN;
    else if (r > 135 && r - g > 62 && r - b > 62) kind = RED;
    else if (r > 178 && g > 178 && b > 165 && Math.max(r, g, b) - Math.min(r, g, b) < 46) kind = WHITE;
    if (r > 150 && g > 140 && b < 110 && Math.abs(r - g) < 45 && Math.min(r, g) - b > 60) kind |= YELLOW;
    out[i] = kind;
  }
  return out;
}

type Blob = { x0: number; y0: number; x1: number; y1: number; count: number };
/** Connected groups of one colour. Gaps of up to two pixels (the glyphs inside the tag) are bridged. */
function blobs(kind: Uint8Array, width: number, height: number, colour: number): Blob[] {
  const seen = new Uint8Array(kind.length), found: Blob[] = [], stack: number[] = [];
  for (let start = 0; start < kind.length; start++) {
    if (!(kind[start] & colour) || seen[start]) continue;
    const blob: Blob = { x0: width, y0: height, x1: 0, y1: 0, count: 0 };
    seen[start] = 1; stack.push(start);
    while (stack.length) {
      const at = stack.pop()!, x = at % width, y = (at - x) / width;
      blob.count++;
      if (x < blob.x0) blob.x0 = x; if (x > blob.x1) blob.x1 = x;
      if (y < blob.y0) blob.y0 = y; if (y > blob.y1) blob.y1 = y;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -3; dx <= 3; dx++) {
          const nx = x + dx, next = ny * width + nx;
          if (nx < 0 || nx >= width || seen[next] || !(kind[next] & colour)) continue;
          seen[next] = 1; stack.push(next);
        }
      }
    }
    found.push(blob);
  }
  return found;
}

function share(kind: Uint8Array, width: number, height: number, colour: number, x0: number, y0: number, x1: number, y1: number): number {
  const left = Math.max(0, Math.round(x0)), right = Math.min(width, Math.round(x1));
  const top = Math.max(0, Math.round(y0)), bottom = Math.min(height, Math.round(y1));
  let hits = 0;
  for (let y = top; y < bottom; y++) for (let x = left, at = y * width + left; x < right; x++, at++) if (kind[at] & colour) hits++;
  const area = (right - left) * (bottom - top);
  return right > left && bottom > top ? hits / area : 0;
}

/** Orange tag, white letters right after it, the whole row centred on the screen. */
function findReward(crop: Crop, kind: Uint8Array): Blob | null {
  const { width, height, frameHeight, frameWidth } = crop, middle = frameWidth / 2 - crop.x;
  let best: Blob | null = null, bestScore = 0;
  for (const blob of blobs(kind, width, height, ORANGE)) {
    const w = blob.x1 - blob.x0 + 1, h = blob.y1 - blob.y0 + 1;
    if (h < frameHeight * .011 || h > frameHeight * .05 || w < h * 1.15 || w > h * 2.35) continue;
    const fill = blob.count / (w * h);
    if (fill < .38 || fill > .97) continue;
    const offset = ((blob.x0 + blob.x1) / 2 - middle) / w;
    if (offset < -3.1 || offset > -1.35) continue;
    // Letters take the next two tag widths. A plain orange object has none.
    const letters = share(kind, width, height, WHITE, blob.x1 + w * .15, blob.y0, blob.x1 + w * 2, blob.y1 + 1);
    if (letters < .07 || letters > .62) continue;
    const score = fill * Math.min(1, letters * 4);
    if (score > bestScore) { bestScore = score; best = blob; }
  }
  return best;
}

/** A row of light blue letters: dense, short, with calm rows above and below. */
function findNotice(crop: Crop, kind: Uint8Array, reward: Blob | null): Blob | null {
  const { width, height, frameWidth, frameHeight } = crop, middle = frameWidth / 2 - crop.x;
  const reach = Math.min(width / 2, frameHeight * .34), left = Math.max(0, Math.round(middle - reach)), right = Math.min(width, Math.round(middle + reach));
  const rows = new Float32Array(height), runs = new Uint16Array(height);
  for (let y = 0; y < height; y++) {
    let count = 0, changes = 0, before = 0;
    for (let x = left, at = y * width + left; x < right; x++, at++) {
      const on = kind[at] & CYAN ? 1 : 0;
      count += on; if (on && !before) changes++; before = on;
    }
    rows[y] = count; runs[y] = changes;
  }
  const minHeight = Math.max(5, Math.round(frameHeight * .011)), maxHeight = Math.round(frameHeight * .04);
  const enough = frameHeight * .024;
  let from = 0, to = height;
  if (reward) {
    const h = reward.y1 - reward.y0 + 1;
    from = reward.y1 + 1; to = Math.min(height, Math.round(reward.y1 + h * 2.1));
  }
  let best: Blob | null = null, bestScore = 0;
  for (let y0 = from; y0 < to; y0++) {
    if (rows[y0] < enough || (y0 > from && rows[y0 - 1] >= enough)) continue;
    let y1 = y0, changes = runs[y0];
    while (y1 + 1 < to && rows[y1 + 1] >= enough * .7) changes += runs[++y1];
    const h = y1 - y0 + 1;
    // Letters switch on and off many times along a row; a patch of sky or water does not.
    if (h < minHeight || h > maxHeight || changes < h * 5) continue;
    // Horizontal extent of the letters, ignoring stray pixels.
    const columns = new Uint8Array(right - left);
    let ink = 0;
    for (let y = y0; y <= y1; y++) for (let x = left, at = y * width + left; x < right; x++, at++) if (kind[at] & CYAN) { columns[x - left] = Math.min(255, columns[x - left] + 1); ink++; }
    let x0 = -1, x1 = -1, runStart = -1, last = -1, bestInk = 0, sum = 0;
    const gap = h * 4.2;
    const close = () => { if (runStart >= 0 && sum > bestInk) { bestInk = sum; x0 = runStart; x1 = last; } };
    for (let i = 0; i < columns.length; i++) {
      if (columns[i] < 2) continue;
      if (last < 0 || i - last > gap) { close(); runStart = i; sum = 0; }
      sum += columns[i]; last = i;
    }
    close();
    if (x0 < 0) continue;
    const w = x1 - x0 + 1, density = bestInk / (w * h), centre = left + (x0 + x1) / 2 - middle;
    if (w < h * 5 || w > h * 42 || density < .1 || density > .8 || Math.abs(centre) > frameHeight * .115) continue;
    const above = share(kind, width, height, CYAN, left + x0, y0 - h * .7, left + x1 + 1, y0 - 1), below = share(kind, width, height, CYAN, left + x0, y1 + 2, left + x1 + 1, y1 + 1 + h * .7);
    if (Math.max(above, below) > density * .45) continue;
    const score = density * Math.min(1, w / (h * 12)) * (1 - Math.max(above, below) / density);
    if (score > bestScore) { bestScore = score; best = { x0: left + x0, x1: left + x1, y0, y1, count: bestInk }; }
  }
  return best;
}

/** The numbered square in front of the name. Its colour tells whose kill it is within the squad. */
function readBadge(crop: Crop, notice: Blob): Badge | null {
  const { data, width } = crop, h = notice.y1 - notice.y0 + 1;
  const votes: Record<Badge, number> = { yellow: 0, orange: 0, blue: 0, green: 0 };
  const from = Math.max(0, Math.round(notice.x0 - h * 2.4)), to = Math.min(width, Math.round(notice.x0 + h * .4));
  let total = 0;
  for (let y = notice.y0; y <= notice.y1; y++) for (let x = from; x < to; x++) {
    const p = (y * width + x) * 4, r = data[p], g = data[p + 1], b = data[p + 2];
    const high = Math.max(r, g, b), low = Math.min(r, g, b);
    if (high < 110 || high - low < 55) continue;
    total++;
    if (b === low && r > g * .82 && r < g * 1.28) votes.yellow++;
    else if (b === low && r >= g * 1.28 && g > b * 1.1) votes.orange++;
    else if (r === low && b > g * 1.12) votes.blue++;
    else if (g === high && g > b * 1.25 && g > r * 1.25) votes.green++;
  }
  const [name, count] = (Object.entries(votes) as [Badge, number][]).sort((a, b) => b[1] - a[1])[0];
  return count >= h * h * .28 && count > total * .5 ? name : null;
}

const TEXT_COLUMNS = 96, NAME_COLUMNS = 22;
/** Letters of one colour as columns between two edges, the upper and the lower half separately. */
function letters(kind: Uint8Array, width: number, blob: Blob, colour: number, from: number, to: number, columns: number): Uint8Array {
  const out = new Uint8Array(columns * 2), h = blob.y1 - blob.y0 + 1, split = blob.y0 + h / 2;
  const counts = new Float32Array(out.length), cell = (to - from) / columns * h / 2;
  for (let y = blob.y0; y <= blob.y1; y++) for (let x = Math.max(0, blob.x0); x <= Math.min(width - 1, blob.x1); x++) {
    if (!(kind[y * width + x] & colour)) continue;
    const column = Math.floor((x - from) / (to - from) * columns);
    if (column >= 0 && column < columns) counts[column + (y < split ? 0 : columns)]++;
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.min(255, Math.round(counts[i] / cell * 255));
  return out;
}

/** 1 for the same line of text, near 0 for another one. A new victim's name shifts the centred line. */
export function sameText(a: Uint8Array | null, b: Uint8Array | null): number {
  if (!a || !b || a.length !== b.length) return 0;
  let both = 0, first = 0, second = 0;
  for (let i = 0; i < a.length; i++) { both += a[i] * b[i]; first += a[i] * a[i]; second += b[i] * b[i]; }
  return first && second ? both / Math.sqrt(first * second) : 0;
}

/** One of the two readings may be partly hidden: the letters seen in both still agree, on the left and on the right. */
export function sameLetters(a: Uint8Array, b: Uint8Array): boolean {
  const least = Math.max(...a, ...b) / 4, sides = [{ apart: 0, all: 0, columns: 0 }, { apart: 0, all: 0, columns: 0 }];
  for (let i = 0; i < a.length; i++) if (a[i] > least && b[i] > least) {
    const side = sides[i % TEXT_COLUMNS < TEXT_COLUMNS / 2 ? 0 : 1];
    side.apart += Math.abs(a[i] - b[i]); side.all += Math.max(a[i], b[i]); side.columns++;
  }
  const seen = sides.filter(side => side.columns >= 7);
  return seen.length > 0 && seen.every(side => side.apart <= side.all * .27);
}

export function readPlates(crop: Crop): PlateReading {
  const kind = classify(crop), { width, height } = crop;
  const reward = findReward(crop, kind), notice = findNotice(crop, kind, reward);
  if (!reward && !notice) return EMPTY_READING;
  const box = (b: Blob): Box => ({ x: b.x0 + crop.x, y: b.y0 + crop.y, width: b.x1 - b.x0 + 1, height: b.y1 - b.y0 + 1 });
  const middle = crop.frameWidth / 2 - crop.x;
  // The counter sits under the notice (or where the notice would be), about as wide as the reward text.
  const unit = reward ? reward.y1 - reward.y0 + 1 : (notice!.y1 - notice!.y0 + 1) * 1.2;
  const base = notice ? notice.y1 : reward!.y1 + unit * 1.5;
  const counter = share(kind, width, height, RED, middle - unit * 3.2, base + unit * .25, middle + unit * 3.2, base + unit * 1.75);
  return {
    reward: reward && box(reward), notice: notice && box(notice), badge: notice ? readBadge(crop, notice) : null, counter,
    text: notice ? letters(kind, width, notice, CYAN, middle - crop.frameHeight * .3, middle + crop.frameHeight * .3, TEXT_COLUMNS) : null,
    name: notice ? letters(kind, width, notice, CYAN, notice.x0, notice.x0 + (notice.y1 - notice.y0 + 1) * 5.5, NAME_COLUMNS) : null,
  };
}
