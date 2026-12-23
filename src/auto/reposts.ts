/**
 * The same fights under another ID, possibly trimmed at the start: the kills follow each other in the same rhythm.
 * `a` and `b` are the times of the results in two recordings.
 */
export function samePattern(a: readonly number[], b: readonly number[]): boolean {
  if (a.length < 4 || b.length < 4) return false;
  const need = Math.max(4, Math.ceil(Math.min(a.length, b.length) * .7));
  for (const x of a) for (const y of b) {
    const shift = x - y;
    let hits = 0, j = 0;
    for (const at of a) { while (j < b.length && b[j] + shift < at - .15) j++; if (j < b.length && Math.abs(b[j] + shift - at) <= .15) { hits++; j++; } }
    if (hits >= need) return true;
  }
  return false;
}
