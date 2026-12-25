import { useSyncExternalStore } from 'react';
import { runner } from './auto/live';
import { busyElsewhere, claim, occupied } from './one-job';
import { saveFolder } from './save-folder';
import type { Series } from './series';
import { createEndurance } from './wish';
import { readChoice } from './youtube/keep';
import { filmRunner } from './youtube/live';
import { cleanOldFilms } from './youtube/render';

/** The long work of this page: started here it survives a crash, a closed tab and a computer that switched off. */
export const endurance = createEndurance({
  now: () => Date.now(), claim, elsewhere: busyElsewhere, busy: () => !!(occupied('reel') || occupied('film')),
  // Otherwise a nearly full disk may cost the site everything it keeps: the browser clears what nobody asked it to hold.
  run: ({ kind, of, made, choice }) => { void navigator.storage?.persist?.().catch(() => {}); return kind === 'reel' ? runner.series(of, made) : filmRunner.make(choice ?? readChoice(), of as Series, made.length); },
  working: kind => kind === 'reel' ? !!runner.get().job || !!runner.get().series?.running : !!filmRunner.get().job || !!filmRunner.get().chain,
  made: (kind, since) => (kind === 'reel' ? runner.get().memory.reels : filmRunner.get().past).flatMap(v => v.at >= since ? v.id : []),
  hand: kind => (kind === 'reel' ? runner : filmRunner).hand(), avoid: (kind, clips) => (kind === 'reel' ? runner : filmRunner).avoid(clips),
  subscribe: (kind, listener) => (kind === 'reel' ? runner : filmRunner).subscribe(listener),
  folder: () => saveFolder.state(), allow: async () => { const ready = await saveFolder.allow(); if (ready) await saveFolder.sweep().catch(() => {}); return ready; },
  discarded: !!(globalThis.document as { wasDiscarded?: boolean } | undefined)?.wasDiscarded,
  every: (ms, work) => { const timer = setInterval(work, ms); return () => clearInterval(timer); },
});
export const useEndurance = () => useSyncExternalStore(endurance.subscribe, endurance.get);

/** Once, when the page opens: what a crash left lying about goes away, and the work goes on. */
let opened = false;
export function openPage(): void {
  if (opened) return;
  opened = true;
  void cleanOldFilms();
  void busyElsewhere().then(other => other ? undefined : saveFolder.sweep()).catch(() => {}).then(endurance.look);
}
