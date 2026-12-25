const STEP = 5000;
/**
 * Calls `over` when nothing was heard for `ms`. Counted in steps: a plain timer is due at the moment a laptop wakes up, and a decoder that slept
 * together with it would be taken for one that hangs. `heard` begins the time anew, from then on with another limit if one is given.
 */
export function silence(ms: number, over: () => void): { heard(limit?: number): void; end(): void } {
  let left = ms;
  const end = () => clearInterval(timer), timer = setInterval(() => { if ((left -= STEP) <= 0) { end(); over(); } }, STEP);
  return { heard(limit = ms) { left = limit; }, end };
}
