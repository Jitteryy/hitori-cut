/** Finds the places where the recording was already edited, so a highlight never contains a foreign transition. */
export type Range = { start: number; end: number };
export const LOOK = { width: 160, height: 90 } as const;
const GRID = { columns: 40, rows: 30 } as const;
/** The upper right corner, where the game keeps the mini-map. */
const CORNER = { x: 102, columns: 14, rows: 9 } as const;

/** A light look at one frame: about thirty a second for the whole recording. */
export type Look = {
  time: number;
  /** Difference to the previous frame, 0..255. */
  change: number;
  /** Difference between two frames before and two frames after. A flash returns, a cut does not. */
  jump: number;
  /** Amount of fine detail. Collapses inside a blurred transition. */
  sharp: number;
  light: number;
  corner: Uint8Array;
  /** How busy the corner is; empty sky says nothing about a cut. */
  texture: Uint8Array;
};

export const median = (values: ArrayLike<number>) => { const sorted = Array.from(values).sort((a, b) => a - b); return sorted.length ? sorted[sorted.length >> 1] : 0; };
const apart = (a: Uint8Array, b: Uint8Array) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };

/** Feed grey 160×90 frames in order. Memory stays constant: only five small grids are kept. */
export function createLooker() {
  const looks: Look[] = [], recent: Uint8Array[] = [];
  return {
    looks,
    add(time: number, grey: Uint8Array): void {
      const { width, height } = LOOK, grid = new Uint8Array(GRID.columns * GRID.rows), cw = width / GRID.columns, ch = height / GRID.rows;
      let total = 0, detail = 0;
      for (let row = 0; row < GRID.rows; row++) for (let column = 0; column < GRID.columns; column++) {
        let sum = 0;
        for (let y = row * ch; y < (row + 1) * ch; y++) for (let x = column * cw, at = y * width + x; x < (column + 1) * cw; x++, at++) sum += grey[at];
        total += sum; grid[row * GRID.columns + column] = sum / (cw * ch);
      }
      for (let y = 1; y < height - 1; y++) for (let x = 1, at = y * width + 1; x < width - 1; x++, at++) detail += Math.abs(4 * grey[at] - grey[at - 1] - grey[at + 1] - grey[at - width] - grey[at + width]);
      const corner = new Uint8Array(CORNER.columns * CORNER.rows), texture = new Uint8Array(corner.length);
      for (let row = 0; row < CORNER.rows; row++) for (let column = 0; column < CORNER.columns; column++) {
        let sum = 0, squares = 0;
        for (let y = row * 3; y < row * 3 + 3; y++) for (let x = CORNER.x + column * 4, at = y * width + x, end = at + 4; at < end; at++) { sum += grey[at]; squares += grey[at] * grey[at]; }
        corner[row * CORNER.columns + column] = sum / 12;
        texture[row * CORNER.columns + column] = Math.min(255, Math.sqrt(Math.max(0, squares / 12 - (sum / 12) ** 2)));
      }
      looks.push({ time, change: recent.length ? apart(grid, recent[recent.length - 1]) : 0, jump: 0, sharp: detail / ((width - 2) * (height - 2)), light: total / (width * height), corner, texture });
      recent.push(grid);
      if (recent.length > 5) recent.shift();
      if (recent.length === 5) looks[looks.length - 3].jump = apart(recent[0], recent[4]);
    },
  };
}

/**
 * How much of the place for the title is already taken by somebody else's words, 0..1.
 * Letters that stay for the whole recording leave their edges in the average picture, the moving world does not.
 */
export function createOverlay(ratio: number) {
  const { width, height } = LOOK, across = Math.min(1, 9 / 16 / ratio), top = Math.round(height * .12), bottom = Math.round(height * .42);
  const left = Math.max(2, Math.round(width * (.5 - across / 2))), right = Math.min(width - 2, Math.round(width * (.5 + across / 2)));
  const sums = new Float64Array((right - left) * (bottom - top)), squares = new Float64Array(sums.length);
  let count = 0;
  return {
    add(grey: Uint8Array): void {
      count++;
      for (let y = top, i = 0; y < bottom; y++) for (let x = left; x < right; x++, i++) {
        let around = 0;
        for (let row = y - 2; row <= y + 2; row++) for (let at = row * width + x - 2, end = at + 5; at < end; at++) around += grey[at];
        const edge = grey[y * width + x] - around / 25;
        sums[i] += edge; squares[i] += edge * edge;
      }
    },
    share(): number {
      if (count < 30) return 0;
      let steady = 0;
      for (let i = 0; i < sums.length; i++) {
        const mean = sums[i] / count, spread = Math.sqrt(Math.max(0, squares[i] / count - mean * mean));
        if (Math.abs(mean) > 2 && Math.abs(mean) > .6 * (spread + 2)) steady++;
      }
      return steady / sums.length;
    },
  };
}

/** Seconds behind one value of the brightness curve. */
export const LIGHT_STEP = .5;
/** How bright the recording is over time. */
export function brightness(looks: readonly Look[], duration: number): number[] {
  const sums = new Float64Array(Math.max(1, Math.ceil(duration / LIGHT_STEP))), counts = new Uint32Array(sums.length);
  for (const { time, light } of looks) { const i = Math.min(sums.length - 1, Math.max(0, Math.floor(time / LIGHT_STEP))); sums[i] += light; counts[i]++; }
  // Where no frame was looked at, the picture before it still stands.
  let last = 0;
  return Array.from(sums, (sum, i) => last = counts[i] ? Math.round(sum / counts[i]) : last);
}

/** What is left of the stretches when some moments are taken out, with a little air around them. */
export function without(shots: readonly Range[], hidden: readonly Range[], air = .05): Range[] {
  let left = shots.map(s => ({ ...s }));
  for (const { start, end } of hidden) left = left.flatMap(s => start - air >= s.end || end + air <= s.start ? [s] : [{ start: s.start, end: start - air }, { start: end + air, end: s.end }].filter(part => part.end - part.start >= .25));
  return left;
}

export type Cut = { time: number; kind: 'hard' | 'blur' | 'dark' };
/**
 * Continuous stretches of the recording, and what separates them.
 * `jumps` are all moments when the whole picture changed at once: cuts, but also a scope or a flash.
 */
export function findShots(looks: readonly Look[], duration: number): { shots: Range[]; cuts: Cut[]; jumps: number[] } {
  const count = looks.length;
  if (count < 8) return { shots: [{ start: 0, end: duration }], cuts: [], jumps: [] };
  const step = (looks[count - 1].time - looks[0].time) / (count - 1), around = Math.max(6, Math.round(1.5 / step));
  const kinds: (Cut['kind'] | null)[] = looks.map((look, i) => {
    if (look.light < 9) return 'dark';
    const near = looks.slice(Math.max(0, i - around), i + around + 1).filter(l => l.light >= 9);
    return look.sharp < median(near.map(l => l.sharp)) * .5 ? 'blur' : null;
  });
  const sudden: number[] = [], faint: number[] = [];
  for (let i = 2; i < count - 2; i++) {
    const look = looks[i], beside = Math.max(looks[i - 2].change, looks[i - 1].change, looks[i + 1].change, looks[i + 2].change), dim = Math.min(looks[i - 1].light, looks[i + 1].light);
    if (kinds[i] || look.change <= beside * 1.9) continue;
    if (look.change > 14 && look.jump > 12) sudden.push(i);
    // In a dark place a weaker change is just as plain, such as the bag. A piece keeps its edges away from it, but it is never a cut.
    else if (look.change > Math.max(7, dim * .45) && look.jump > Math.max(6, dim * .4)) faint.push(i);
  }
  // Leaving the scope also replaces the whole picture in one frame, but the map stays.
  const { map, still } = findMap(looks), replaced = (map.length ? map : still).map(c => sudden.map(i => Math.min(Math.abs(looks[i - 2].corner[c] - looks[i + 1].corner[c]), Math.abs(looks[Math.max(0, i - 3)].corner[c] - looks[Math.min(count - 1, i + 3)].corner[c])) > 12));
  const moved = map.length ? sudden.map((_, n) => replaced.filter(c => c[n]).length >= map.length * .3) : mapChanges(replaced);
  // A shot in a dark place lights everything up and goes out again: the picture before and after is the same.
  const flash = (i: number) => sudden.some(j => j !== i && Math.abs(j - i) <= 4 && looks.slice(Math.min(i, j) + 1, Math.max(i, j)).some(l => l.jump <= 12));
  for (const [n, i] of sudden.entries()) if (moved[n] && !flash(i)) kinds[i] = 'hard';
  const shots: Range[] = [], cuts: Cut[] = [];
  let start = 0;
  for (let i = 0; i < count; i++) {
    const kind = kinds[i];
    if (!kind) continue;
    let last = i;
    // A transition flickers between sharp and blurred for a few frames.
    for (let j = i + 1; j < count && looks[j].time - looks[last].time <= .14; j++) if (kinds[j]) last = j;
    const end = Math.max(start, looks[i].time - (kind === 'hard' ? step * .5 : .05));
    if (end - start >= .25) shots.push({ start, end });
    // Where the recording has no steady frame rate, one black frame may stand for seconds: it ends where the next one begins.
    start = Math.min(duration, last === i && kind === 'hard' ? looks[last].time : Math.max(looks[last].time + step, looks[last + 1]?.time ?? duration) + .05);
    cuts.push({ time: looks[i].time, kind });
    i = last;
  }
  if (duration - start >= .25) shots.push({ start, end: duration });
  return { shots, cuts, jumps: [...sudden, ...faint].sort((a, b) => a - b).map(i => looks[i].time) };
}

/**
 * The mini-map: busy cells in one block that hardly change from frame to frame and still differ over the whole recording.
 * Everybody places it differently. When it cannot be told from the rest, `map` is empty and `still` is all that keeps quiet there.
 */
function findMap(looks: readonly Look[]): { map: number[]; still: number[] } {
  const usual = median(looks.map(l => l.change)), part = (values: number[], share: number) => values[Math.floor(share * (values.length - 1))] ?? 0, up = (a: number, b: number) => a - b;
  const cells = Array.from(looks[0].corner, (_, c) => {
    const moves: number[] = [], busy: number[] = [], light: number[] = [];
    for (let i = 1; i < looks.length; i += 2) { moves.push(Math.abs(looks[i].corner[c] - looks[i - 1].corner[c])); busy.push(looks[i].texture[c]); light.push(looks[i].corner[c]); }
    light.sort(up);
    return { c, usually: median(moves), move: moves.reduce((sum, m) => sum + Math.min(9, m), 0) / moves.length, busy: median(busy), spread: part(light, .85) - part(light, .15) };
  }).filter(cell => cell.busy > 6).sort((a, b) => a.move - b.move);
  const still = cells.filter(cell => cell.usually <= Math.max(1, usual * .28)).map(cell => cell.c);
  const living = cells.filter(cell => cell.spread >= 12);
  if (living.length < 8) return { map: [], still };
  const quiet = living.filter(cell => cell.move <= living[5].move * 1.7 + .05), spread = part(quiet.map(cell => cell.spread).sort(up), .75);
  const group = quiet.filter(cell => cell.spread >= spread * .3).map(cell => cell.c), left = new Set(group);
  let map: number[] = [];
  for (const first of group) {
    if (!left.delete(first)) continue;
    const block = [first];
    for (const c of block) for (const next of [c - CORNER.columns, c + CORNER.columns, ...(c % CORNER.columns ? [c - 1] : []), ...((c + 1) % CORNER.columns ? [c + 1] : [])]) if (left.delete(next)) block.push(next);
    if (block.length > map.length) map = block;
  }
  const long = (of: number[]) => Math.max(...of) - Math.min(...of) + 1, wide = long(map.map(c => c % CORNER.columns)), high = long(map.map(c => Math.floor(c / CORNER.columns)));
  return { map: map.length >= 8 && map.length >= group.length * .7 && wide > 1 && high > 1 && map.length >= wide * high * .6 ? map : [], still };
}

/**
 * Which of the sudden changes also replaced the map, when it is not known where the map is. `replaced[cell][change]` covers
 * everything that keeps still in the corner: buttons and sky react to every scope, a picture glued over the corner never reacts.
 * The map is what reacts seldom, and then as a whole.
 */
function mapChanges(replaced: readonly (readonly boolean[])[]): boolean[] {
  const changes = replaced[0]?.length ?? 0, part = (cells: typeof replaced, n: number) => cells.length ? cells.filter(c => c[n]).length / cells.length : 0;
  const all = Array.from({ length: changes }, (_, n) => replaced.length >= 5 && part(replaced, n) >= .88);
  const rate = (cell: readonly boolean[]) => cell.filter(Boolean).length / changes, alive = replaced.filter(c => c.includes(true)).sort((a, b) => rate(a) - rate(b));
  if (alive.length < 6 || changes < 6) return all;
  const limit = rate(alive[4]) + .1, map = alive.filter(c => rate(c) <= limit), rest = alive.slice(map.length);
  const shares = all.map((_, n) => part(map, n)), calm = shares.filter(s => s < .44);
  // Proof that these cells are the map: at least twice everything around them changed and they did not.
  const proven = map.length >= 6 && shares.filter((s, n) => s < .44 && part(rest, n) >= .3).length >= 2 && calm.reduce((a, b) => a + b, 0) <= calm.length * .2;
  return proven ? shares.map(s => s >= .44) : all;
}
