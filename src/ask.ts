/** The lists of the feed lie on GitHub, which now and then answers with an error for a second or two. */
export const PAUSES: readonly number[] = [700, 2500, 6000];
const rest = (ms: number, signal: AbortSignal) => new Promise<void>(done => {
  if (signal.aborted) return done();
  const end = () => { clearTimeout(timer); signal.removeEventListener('abort', end); done(); }, timer = setTimeout(end, ms);
  signal.addEventListener('abort', end);
});
/** Asks again after a short rest, a longer one, and then gives up with the first error. Without a network at all, or after a stop, nobody waits. */
export async function patiently<T>(ask: () => Promise<T>, signal: AbortSignal, pauses: readonly number[] = PAUSES): Promise<T> {
  let first: unknown;
  for (let turn = 0; ; turn++) {
    try { return await ask(); } catch (error) { first ??= error; }
    if (turn >= pauses.length || signal.aborted || globalThis.navigator?.onLine === false) throw first;
    await rest(pauses[turn], signal);
    if (signal.aborted) throw first;
  }
}
