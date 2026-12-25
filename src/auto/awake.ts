type Lock = { release(): Promise<void>; addEventListener(type: 'release', listener: () => void): void };
export type AwakeWorld = { request?: () => Promise<Lock>; visible: () => boolean; onVisible: (listener: () => void) => void };
const browser = (): AwakeWorld => {
  const lock = (globalThis.navigator as (Navigator & { wakeLock?: { request(type: 'screen'): Promise<Lock> } }) | undefined)?.wakeLock;
  return {
    request: lock && (() => lock.request('screen')), visible: () => globalThis.document?.visibilityState === 'visible',
    onVisible: listener => globalThis.document?.addEventListener('visibilitychange', listener),
  };
};
/**
 * While something is being made the screen stays on: a laptop that falls asleep stops the work. The browser takes this away
 * when the page is hidden and may refuse it on a low battery, so it is asked for again as soon as the page is seen.
 */
export function keepAwake(subscribe: (listener: () => void) => unknown, busy: () => boolean, world: AwakeWorld = browser()): void {
  const { request } = world;
  if (!request) return;
  let lock: Lock | null = null, asking = false;
  const update = () => {
    if (!busy()) { void lock?.release().catch(() => {}); lock = null; return; }
    if (lock || asking || !world.visible()) return;
    asking = true;
    void request().then(got => { lock = got; got.addEventListener('release', () => { if (lock === got) lock = null; }); }, () => { /* The work goes on without it. */ }).finally(() => { asking = false; if (!busy()) update(); });
  };
  subscribe(update);
  world.onVisible(update);
  update();
}
