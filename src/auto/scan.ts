import type { FightEvent } from './events';
import type { Loudness } from './gunfire';
import { CLEAN, type Names, type NamesMessage } from './names';
import type { Words } from './screen';
import type { Range } from './shots';
import type { Seen } from './sight';

/** What one recording contains. Plain data: it can be cached and sent between threads. */
export type Scan = {
  duration: number; width: number; height: number;
  /** Real frames a second, counted, not read from a header. */
  fps: number;
  sound: Loudness | null;
  /** Share of the place for the title that is covered by somebody else's burned-in words. */
  clutter: number;
  /** Somebody's subtitles low in the picture. */
  words: Words;
  /** Stretches without a transition, a menu or a picture over the game, and the transitions somebody already made. */
  shots: Range[]; cuts: number[];
  /** Every moment when the whole picture changed at once: cuts, but also a scope or a flash. */
  jumps: number[];
  /** Average brightness of every half second, 0..255. */
  light: number[];
  events: FightEvent[];
  /** Where the marks of the cheat stand, SIGHTS times a second. */
  marks?: Seen[];
  /** When a window with things to take covers the middle. Only the long video looks at it: it needs calm footage. */
  loot?: Range[];
};
export type ScanTrouble = 'codec' | 'damaged' | 'empty' | 'browser';
export type ScanMessage = { type: 'progress'; progress: number } | { type: 'done'; scan: Scan } | { type: 'problem'; kind: ScanTrouble; codec?: string; detail?: string };

export class ScanProblem extends Error {
  constructor(readonly kind: ScanTrouble, codec?: string, said?: string) {
    super(said ?? (kind === 'codec' ? `Браузер не читает видео в формате ${codec ? codec.toUpperCase() : 'этого файла'}. Пересохрани ролик в H.264 (обычный MP4) или выбери другой.`
      : kind === 'browser' ? 'Этот браузер не умеет разбирать видео. Открой сайт в свежем Chrome или Edge на компьютере.'
        : kind === 'empty' ? 'В этом файле нет видео.' : 'Файл повреждён или скачался не полностью. Попробуй ещё раз или выбери другой ролик.'));
    this.name = 'ScanProblem';
  }
}

/** The script of the thread did not come: the connection went, or the site was renewed since the page was opened. */
const NOT_LOADED = 'Не загрузилась часть сайта, которая разбирает видео. Проверь интернет и обнови страницу.';
const abortError = () => new DOMException('Разбор остановлен.', 'AbortError');
/** Asked before the button is pressed, and once more before a file is opened. */
export const canScan = (): boolean => ![typeof VideoDecoder, typeof OffscreenCanvas, typeof Worker].includes('undefined');
/** Seconds until a script that did not come is asked for again. */
const AGAIN = [3, 10];
/** A connection lost for a moment does not end a series of videos: a thread that did not come is begun again. */
async function begun<T>(signal: AbortSignal, once: () => Promise<T>): Promise<T> {
  for (let time = 0; ; time++) try { return await once(); } catch (error) {
    if (!(error instanceof ScanProblem) || error.message !== NOT_LOADED || time >= AGAIN.length) throw error;
    await new Promise<void>((resolve, reject) => {
      const stop = () => { clearTimeout(timer); reject(abortError()); }, timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, AGAIN[time] * 1000);
      signal.addEventListener('abort', stop, { once: true });
    });
  }
}
/** Runs in its own thread, so the page stays quick; stopping kills the thread at once. */
export const scanVideo = (file: File, id: string, signal: AbortSignal, onProgress: (progress: number) => void): Promise<Scan> => begun(signal, () => scanOnce(file, id, signal, onProgress));
function scanOnce(file: File, id: string, signal: AbortSignal, onProgress: (progress: number) => void): Promise<Scan> {
  if (signal.aborted) return Promise.reject(abortError());
  if (!canScan()) return Promise.reject(new ScanProblem('browser'));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout>, heard = false;
    const finish = (run: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(abortError()));
    // The thread speaks as soon as it runs. One that never did says nothing about the recording.
    const failed = () => finish(() => reject(heard ? new ScanProblem('damaged') : new ScanProblem('browser', undefined, NOT_LOADED)));
    // A decoder can hang on a broken file without an error.
    const watch = () => { clearTimeout(timer); timer = setTimeout(failed, 45_000); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<ScanMessage>) => {
      heard = true;
      if (data.type === 'progress') { watch(); onProgress(data.progress); }
      else if (data.type === 'done') finish(() => resolve(data.scan));
      else { if (data.detail) console.warn('Разбор видео:', data.detail); finish(() => reject(new ScanProblem(data.kind, data.codec))); }
    };
    worker.onerror = event => { console.warn('Разбор видео:', event.message); failed(); };
    watch();
    worker.postMessage({ file, id });
  });
}

/** What somebody laid over these pieces: in the middle that a phone shows, or over the whole width. A recording that cannot be looked at closely counts as clean. Only a look that never began is an error: it knows nothing, and somebody's name would be shown. */
export const inspectPieces = (file: File, pieces: readonly Range[], signal: AbortSignal, wide = false): Promise<Names> => begun(signal, () => inspectOnce(file, pieces, signal, wide));
function inspectOnce(file: File, pieces: readonly Range[], signal: AbortSignal, wide: boolean): Promise<Names> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./names.worker.ts', import.meta.url), { type: 'module' });
    const finish = (run: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(abortError()));
    let timer: ReturnType<typeof setTimeout>, heard = false;
    const unknown = (why: string) => { console.warn('Проверка надписей:', why); finish(() => heard ? resolve(CLEAN) : reject(new ScanProblem('browser', undefined, NOT_LOADED))); };
    // Beside other work it takes longer. Only a thread that says nothing is given up, or somebody's name would stay in the video on a slow computer.
    const watch = () => { clearTimeout(timer); timer = setTimeout(() => unknown('нет ответа'), heard ? 30_000 : 45_000); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data: { names, problem } }: MessageEvent<NamesMessage>) => { heard = true; if (names) finish(() => resolve(names)); else if (problem !== undefined) unknown(problem); else watch(); };
    worker.onerror = event => unknown(event.message);
    watch();
    worker.postMessage({ file, pieces, wide });
  });
}
