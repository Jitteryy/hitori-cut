import type { ShotsFound, SoundPiece } from './contracts';
import { arrange, type Seen } from './place-shots';

/** So much is read on both sides of a piece, in seconds: the rhythm of a burst is clearer when all of it is seen. */
export const AROUND = .25;
export type ShotsOrder = { jobs: { file: File; pieces: { start: number; end: number }[]; joints: readonly number[] }[] };
export type ShotsMessage = { type: 'progress'; progress: number } | { type: 'job'; index: number; seen: Seen[] | null } | { type: 'done'; problem?: undefined };

const abortError = () => new DOMException('Звук остановлен.', 'AbortError');

/** Runs in its own thread. Without an answer the reel is made without these shots: that is better than no reel. */
export function readCounter(jobs: ShotsOrder['jobs'], signal: AbortSignal, progress: (value: number) => void): Promise<(Seen[] | null)[]> {
  const seen: (Seen[] | null)[] = jobs.map(() => null);
  if (signal.aborted) return Promise.reject(abortError());
  if (!jobs.length || typeof VideoDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return Promise.resolve(seen);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./shots.worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout>;
    const finish = (run: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(abortError()));
    const give = () => finish(() => resolve(seen));
    // A decoder can hang on a broken file without an error.
    const watch = () => { clearTimeout(timer); timer = setTimeout(() => { console.warn('Счётчик патронов не отвечает.'); give(); }, 45_000); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<ShotsMessage>) => {
      watch();
      if (data.type === 'progress') progress(data.progress); else if (data.type === 'job') seen[data.index] = data.seen; else give();
    };
    worker.onerror = event => { event.preventDefault(); console.warn('Счётчик патронов:', event.message); give(); };
    watch(); worker.postMessage({ jobs } satisfies ShotsOrder);
  });
}

/** Every own shot of the reel. The picture decides the time: the sound of a recording is late or early, in every fight differently. */
export async function findShots(pieces: readonly SoundPiece[], signal: AbortSignal, progress: (value: number) => void): Promise<ShotsFound> {
  const files = [...new Set(pieces.map(p => p.file))], order = files.map(file => pieces.map((p, i) => ({ ...p, i })).filter(p => p.file === file).sort((a, b) => a.start - b.start));
  const answers = await readCounter(files.map((file, f) => ({ file, pieces: order[f].map(({ start, duration }) => ({ start, end: start + duration })), joints: order[f][0].joints ?? [] })), signal, progress);
  return arrange(pieces, order.map((own, f) => ({ own: own.map(p => p.i), seen: answers[f] })));
}
