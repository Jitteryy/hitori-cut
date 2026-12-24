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
