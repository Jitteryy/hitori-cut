/**
 * One device carries one long job: the short reel, the long video and the export of the editor take the same coder and the same
 * memory. Everybody who makes videos says here when it is busy, and asks the others before it begins.
 */
export type Work = 'reel' | 'film' | 'editor';
const names: Record<Work, string> = { reel: 'автомонтаж для ТикТока', film: 'видео для YouTube', editor: 'видео в редакторе' };
const running = new Map<Work, () => boolean>();
/** Returns the way to take it back. */
export function announce(work: Work, busy: () => boolean): () => void {
  running.set(work, busy);
  return () => { if (running.get(work) === busy) running.delete(work); };
}
/** What another one is making, in words for the person, or null when the way is free. */
export function occupied(me: Work): string | null {
  for (const [work, busy] of running) if (work !== me && busy()) return `Сейчас собирается ${names[work]}. Дождись или останови, потом нажми ещё раз.`;
  return null;
}

const LOCK = 'hitori-cut-work';
let holders = 0, mine: Promise<boolean> | null = null, free = () => {};
/**
 * The whole browser makes one long thing at a time: a second tab would take the same clips and the same coder. The lock belongs to this
 * page as long as anybody here holds it, and the browser takes it back by itself when the page dies. Null when another tab is at work.
 */
export async function claim(locks: Pick<LockManager, 'request'> | undefined = globalThis.navigator?.locks): Promise<(() => void) | null> {
  holders++;
  mine ??= locks ? new Promise<boolean>(done => {
    // The page may have let go of it a moment ago, so a no is asked twice. Where locks do not work at all the work must go on.
    const ask = (again: boolean) => void locks.request(LOCK, { ifAvailable: true }, lock => {
      if (lock) { done(true); return new Promise<void>(release => { free = release; }); }
      if (again) setTimeout(() => ask(false), 200); else done(false);
    }).catch(() => done(true));
    ask(true);
  }) : Promise.resolve(true);
  const got = await mine;
  let held = true;
  const release = () => { if (!held) return; held = false; if (!--holders) { mine = null; free(); free = () => {}; } };
  if (!got) { release(); return null; }
  return release;
}
export const ELSEWHERE = 'Видео уже собирается в другой вкладке. Открой её или закрой, потом нажми ещё раз.';
/** Whether another tab holds the lock right now. */
export async function busyElsewhere(locks: Pick<LockManager, 'query'> | undefined = globalThis.navigator?.locks): Promise<boolean> {
  if (holders) return false;
  try { return !!(await locks?.query())?.held?.some(l => l.name === LOCK); } catch { return false; }
}
