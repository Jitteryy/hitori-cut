const STEP = 5000;
/**
 * Calls `over` when nothing was heard for `ms`. Time is counted in steps, and a late one counts for no more than four of them: after an hour of sleep
 * the first step comes at once, and a worker that wakes up together with the laptop still has its time. A tab in the background gets one step a minute.
 */
export function silence(ms: number, over: () => void, { now = () => performance.now(), every = (work: () => void) => { const timer = setInterval(work, STEP); return () => clearInterval(timer); } } = {}): { heard(): void; end(): void } {
  let left = ms, last = now();
  const end = every(() => { const at = now(); left -= Math.min(at - last, 4 * STEP); last = at; if (left <= 0) { end(); over(); } });
  return { heard() { left = ms; last = now(); }, end };
}
