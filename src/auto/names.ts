/**
 * Somebody's channel, the name of another cheat or a sticker at the top of the picture. A viewer must not be sent there.
 * Such words stand in one place while the world and the compass move, so their edges are found in nearly every frame.
 */
export type Names = {
  /** Share of the height that has to go at the top; 0 when it is clean. */
  cut: number;
  /** Such words also stand lower, where they cannot be cut away. */
  left: boolean;
};
export const CLEAN: Names = { cut: 0, left: false };
/** Nobody else is advertised, and enough of the picture is left. Otherwise another recording is better. */
export const nameless = (names?: Names): boolean => !names || !names.left && names.cut <= GOOD;
/** The upper part of the visible middle, small. `share` of the height of the recording. */
export const STRIP = { width: 270, height: 144, share: .3 } as const;
/** So many looks over the whole recording, but not more than one a second. */
export const STRIPS = 40;
/** More than this is not cut away: the crosshair would come under the title. */
const REACH = .2;
/** Beyond this a recording of 720 lines gets visibly softer. */
const GOOD = .15;
/** A step between two neighbouring points that belongs to a letter. */
const EDGE = 28;

/** The place of the strip in a recording, or null when nothing of the sides is lost: such a picture was made for a phone. */
export function stripOf(width: number, height: number): { x: number; y: number; width: number; height: number } | null {
  const seen = height * 9 / 16;
  return width < seen * .98 ? null : { x: Math.max(0, (width - seen) / 2), y: 0, width: Math.min(width, seen), height: height * STRIP.share };
}

export function createNames() {
  const { width, height } = STRIP, seen = new Uint16Array(width * height);
  let count = 0;
  return {
    /** STRIP.width by STRIP.height points, four bytes each. */
    add(data: Uint8ClampedArray): void {
      count++;
      const row = width * 4, step = (at: number, next: number) => Math.max(Math.abs(data[at] - data[next]), Math.abs(data[at + 1] - data[next + 1]), Math.abs(data[at + 2] - data[next + 2])) > EDGE;
      for (let y = 0, i = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, i++, at += 4) if (x < width - 1 && step(at, at + 4) || y < height - 1 && step(at, at + row)) seen[i]++;
    },
    finish(): Names {
      if (count < 8) return CLEAN;
      // The numbers of the compass pass the same places again and again, so there more is asked for.
      const steady = Uint8Array.from(seen, (n, i) => Number(n >= count * ((i / width | 0) / height * STRIP.share < .064 ? .85 : .6)));
      let cut = 0, below = false;
      for (const { left, right, top, bottom, points } of groups(steady)) {
        const from = left / width, high = bottom / height * STRIP.share, dense = points / ((right - left) * (bottom - top));
        // The map, its frame and its buttons are on the right; only a dense logo there is somebody's.
        if (from >= .68 ? points < 700 || dense < .4 : points < 230) continue;
        if (high <= REACH) cut = Math.max(cut, high); else below = true;
      }
      // A little air, so that no rest of a letter stays at the edge.
      return { cut: cut && Math.round((cut + .003) * 1000) / 1000, left: below };
    },
  };
}

type Group = { left: number; right: number; top: number; bottom: number; points: number };
/** Letters that stand close to each other are one line. */
function groups(steady: Uint8Array): Group[] {
  const { width, height } = STRIP, wide = new Uint8Array(steady.length), grown = new Uint8Array(steady.length), found: Group[] = [];
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) if (steady[i]) wide.fill(1, i - Math.min(5, x), i + Math.min(5, width - 1 - x) + 1);
  for (let i = 0; i < wide.length; i++) grown[i] = wide[i] | (i >= width ? wide[i - width] : 0) | (i + width < wide.length ? wide[i + width] : 0);
  for (let first = 0; first < grown.length; first++) {
    if (!grown[first]) continue;
    const group: Group = { left: width, right: 0, top: height, bottom: 0, points: 0 }, open = [first];
    grown[first] = 0;
    for (let i = open.pop(); i !== undefined; i = open.pop()) {
      const x = i % width, y = (i - x) / width;
      group.left = Math.min(group.left, x); group.right = Math.max(group.right, x + 1); group.top = Math.min(group.top, y); group.bottom = Math.max(group.bottom, y + 1); group.points += steady[i];
      for (const next of [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (next >= 0 && grown[next]) { grown[next] = 0; open.push(next); }
    }
    found.push(group);
  }
  return found;
}
