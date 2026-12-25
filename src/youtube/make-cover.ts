import type { Part } from './cover';
import type { CoverFacts } from './cover-words';

/** What the covers of a finished video are made from. Times are seconds, places are shares of the picture (0..1). */
export type CoverInput = {
  film: Blob; seconds: number;
  /** Eliminations by the clock of the film. */
  kills: readonly number[];
  width: number; height: number;
  /** Only what is known for sure: a number that is not here stands on no cover. */
  facts: CoverFacts;
  seed: number;
  /** How many covers, 3 when left out. */
  count?: number;
  /** Where our own words, the counter and the channel stand in the film. */
  avoid?: readonly Part[];
  /** The recordings themselves, the better material: nothing of ours is drawn on them yet. `at`: eliminations by the clock of the recording. `trim`: share of the height that goes at the top, `marks`: words of somebody else, both like in the project. */
  sources?: readonly { file: File; at: readonly number[]; trim?: number; marks?: readonly Part[] }[];
};
export type CoverJob = Omit<CoverInput, 'count'> & { count: number };
export type CoverMessage = { type: 'step' } | { type: 'done'; covers: { file: Blob; words: string }[] } | { type: 'problem'; text: string };

const aborted = () => new DOMException('Обложки остановлены.', 'AbortError');
/** The whole work may take so long, and so long may pass without a sign of life. A film never waits longer for its covers. */
const LONGEST = 180_000, QUIET = 60_000;

/**
 * Three different thumbnails of 1280 x 720 for a finished video, JPEG under 2 MB. Runs in a thread of its own that is closed afterwards with
 * everything it has loaded. Never fails because of a cover: without the network, a clean hero or a readable file there are simpler covers or
 * none. Only `signal` ends it with an error.
 */
export function coversOf({ count = 3, ...input }: CoverInput, signal: AbortSignal): Promise<{ file: Blob; words: string }[]> {
  if (signal.aborted) return Promise.reject(aborted());
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof VideoDecoder === 'undefined') return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./cover.worker.ts', import.meta.url), { type: 'module' });
    let quiet: ReturnType<typeof setTimeout>;
    const finish = (run: () => void) => { clearTimeout(quiet); clearTimeout(end); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(aborted())), leave = (why: string) => { console.warn('Обложки:', why); finish(() => resolve([])); };
    const watch = () => { clearTimeout(quiet); quiet = setTimeout(() => leave('нет ответа'), QUIET); }, end = setTimeout(() => leave('слишком долго'), LONGEST);
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<CoverMessage>) => { if (data.type === 'done') finish(() => resolve(data.covers)); else if (data.type === 'problem') leave(data.text); else watch(); };
    worker.onerror = event => leave(event.message);
    watch();
    worker.postMessage({ ...input, count } satisfies CoverJob);
  });
}
