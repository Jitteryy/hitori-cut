/**
 * Which weapon is in the hand: the white shape in the yellow frame, compared with a few known ones.
 * The rate of fire and the magazine say the kind when the shape is not known.
 */
import type { Burst } from './shotcounter';

/** What matters for the sound. */
export type WeaponKind = 'rifle' | 'marksman' | 'machinegun' | 'smg' | 'sniper' | 'shotgun';
export type Weapon = { /** Name of the shape, '' when it is not known. */ name: string; kind: WeaponKind; /** 0..1 */ sure: number; likeness: number };

/** The whole panel, brought to one size. */
export const SHAPE = { width: 64, height: 20 } as const;
const COUNT = SHAPE.width * SHAPE.height;
/** Without the frame, its yellow corner and the numbers in the lower left. */
const seen = (x: number, y: number) => x > 7 && x < 62 && y > 1 && y < 18 && !(x < 27 && y > 9);

/** Mean of a few looks, four bytes a point, as one picture with mean zero and length one. */
export function shapeOf(looks: readonly (Uint8ClampedArray | Uint8Array)[], dx = 0, dy = 0): Float32Array {
  const out = new Float32Array(COUNT);
  let mean = 0, n = 0, energy = 0;
  for (let y = 0; y < SHAPE.height; y++) for (let x = 0; x < SHAPE.width; x++) {
    if (!seen(x, y)) continue;
    const u = Math.min(SHAPE.width - 1, Math.max(0, x + dx)), v = Math.min(SHAPE.height - 1, Math.max(0, y + dy)), p = (v * SHAPE.width + u) * 4;
    let sum = 0;
    for (const d of looks) sum += Math.min(d[p], d[p + 1], d[p + 2]);
    out[y * SHAPE.width + x] = sum; mean += sum; n++;
  }
  for (let y = 0, i = 0; y < SHAPE.height; y++) for (let x = 0; x < SHAPE.width; x++, i++) if (seen(x, y)) { out[i] -= mean / n; energy += out[i] ** 2; }
  if (energy > 0) for (let i = 0; i < COUNT; i++) out[i] /= Math.sqrt(energy);
  return out;
}
/** Two bits a point would do; four are kept. */
export function pack(shape: Float32Array): string {
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < COUNT; i++) if (seen(i % SHAPE.width, i / SHAPE.width | 0)) { low = Math.min(low, shape[i]); high = Math.max(high, shape[i]); }
  let text = '';
  for (let i = 0; i < COUNT; i += 2) { const q = [i, i + 1].map(k => seen(k % SHAPE.width, k / SHAPE.width | 0) ? Math.round((shape[k] - low) / (high - low) * 15) : 0); text += String.fromCharCode(q[0] * 16 + q[1]); }
  return btoa(text);
}
export function unpack(text: string): Float32Array {
  const bytes = atob(text), data = new Uint8Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) { const b = bytes.charCodeAt(i >> 1); data.fill((i & 1 ? b & 15 : b >> 4) * 17, i * 4, i * 4 + 4); }
  return shapeOf([data]);
}
/** Likeness of two shapes, -1..1. */
export const alikeness = (a: Float32Array, b: Float32Array): number => { let sum = 0; for (let i = 0; i < COUNT; i++) sum += a[i] * b[i]; return sum; };

export type Known = { name: string; kind: WeaponKind; shape: Float32Array };
/** The shape that fits best, with a shift of one point in every direction. */
export function nearest(looks: readonly (Uint8ClampedArray | Uint8Array)[], known: readonly Known[]): { known: Known; likeness: number; second: number } | null {
  const best = known.map(() => -1);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const shape = shapeOf(looks, dx, dy); known.forEach((k, i) => { best[i] = Math.max(best[i], alikeness(shape, k.shape)); }); }
  const order = [...best.keys()].sort((a, b) => best[b] - best[a]);
  return known.length ? { known: known[order[0]], likeness: best[order[0]], second: best[order[1]] ?? 0 } : null;
}
/** Without a known shape: what fires that fast from such a magazine. */
export function kindByFire(bursts: readonly Burst[], most: number): { kind: WeaponKind; sure: number } {
  const periods = bursts.filter(b => b.period && b.shots.length >= 5).map(b => b.period), shots = bursts.flatMap(b => b.shots), gaps = shots.slice(1).map((s, i) => s.time - shots[i].time);
  if (periods.length) { const p = periods.sort((a, b) => a - b)[periods.length >> 1]; return p < .064 ? { kind: most > 60 ? 'machinegun' : 'smg', sure: .5 } : most > 60 ? { kind: 'machinegun', sure: .5 } : { kind: 'rifle', sure: most > 26 ? .7 : .5 }; }
  if (most && most <= 10 && shots.length && gaps.every(g => g > .4)) return { kind: most <= 5 ? 'sniper' : 'marksman', sure: .4 };
  return { kind: most <= 25 && most > 5 ? 'marksman' : 'rifle', sure: .3 };
}
/** The weapon of one piece: by its shape when it is known, else by the way it fires. `most` is the highest number that was read. */
export function weaponOf(looks: readonly (Uint8ClampedArray | Uint8Array)[], known: readonly Known[], bursts: readonly Burst[], most: number): Weapon {
  const near = looks.length ? nearest(looks, known) : null;
  if (near && near.likeness >= .8 && near.likeness - near.second >= .04) return { name: near.known.name, kind: near.known.kind, sure: near.likeness >= .88 ? .95 : .8, likeness: near.likeness };
  return { name: '', ...kindByFire(bursts, most), likeness: near?.likeness ?? 0 };
}
