import type { Range } from '../auto/shots';

/**
 * Loading pictures and frozen moments of a long recording. Nobody watches them, and nothing else is cut out of a whole match.
 * Only key frames are opened first: a picture that stays the same from one to the next is looked at more closely.
 */
export type StillsMessage = { progress?: number; still?: Range[]; problem?: string };
export const GRID = { width: 64, height: 36 } as const;
/** Two looks at one picture: a bar that grows or a line of text may differ, the rest may not. */
const DIFFERENT = 6, SHARE = .03;
export const same = (a: Uint8Array, b: Uint8Array): boolean => { let off = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > DIFFERENT) off++; return off < a.length * SHARE; };

export type Look = { time: number; grid: Uint8Array };
/** Neighbours that show the same picture, for at least so many seconds. */
export function stillRanges(looks: readonly Look[], least = 3): Range[] {
  const out: Range[] = [];
  let from = 0;
  for (let i = 1; i <= looks.length; i++) {
    if (i < looks.length && same(looks[i - 1].grid, looks[i].grid)) continue;
    if (looks[i - 1] && looks[i - 1].time - looks[from].time >= least) out.push({ start: looks[from].time, end: looks[i - 1].time });
    from = i;
  }
  return out;
}

/** Seconds between two close looks, and between two key frames when a recording has hardly any. */
const STEP = .5, RARE = 4;
/** The search itself. `keys` are the times of the key frames, `look` opens the pictures at some moments. */
export async function searchStills(keys: readonly number[], duration: number, look: (times: readonly number[]) => Promise<Look[]>): Promise<Range[]> {
  if (duration / keys.length > 12) keys = Array.from({ length: Math.ceil(duration / RARE) }, (_, i) => i * RARE);
  const rough = await look(keys), still: Range[] = [], reach = Math.max(4, 2 * duration / keys.length);
  for (let i = 1; i < rough.length; i++) {
    if (!same(rough[i - 1].grid, rough[i].grid) || still.some(s => s.start < rough[i].time && s.end > rough[i - 1].time)) continue;
    // From here on in small steps, as far to both sides as the picture stands still.
    let from = Math.max(0, rough[i - 1].time - reach), to = Math.min(duration, rough[i].time + reach), found: Range[] = [];
    for (let round = 0; round < 20; round++) {
      const times = Array.from({ length: Math.floor((to - from) / STEP) + 1 }, (_, k) => from + k * STEP);
      found = stillRanges(await look(times));
      const more = found.some(s => s.end > to - 1.5 * STEP) && to < duration - STEP, less = found.some(s => s.start < from + 1.5 * STEP) && from > STEP;
      if (!more && !less) break;
      if (more) to = Math.min(duration, to + reach); if (less) from = Math.max(0, from - reach);
    }
    still.push(...found);
  }
  return still.sort((a, b) => a.start - b.start);
}

/** Never an error: a recording that cannot be looked at this way simply keeps its loading pictures. */
export function findStills(file: File, signal: AbortSignal): Promise<Range[]> {
  const aborted = () => new DOMException('Разбор остановлен.', 'AbortError');
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./stills.worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout>;
    const finish = (run: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(aborted())), leave = (why: string) => { console.warn('Заставки:', why); finish(() => resolve([])); };
    const watch = () => { clearTimeout(timer); timer = setTimeout(() => leave('нет ответа'), 30_000); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<StillsMessage>) => { if (data.still) { const { still } = data; finish(() => resolve(still)); } else if (data.problem) leave(data.problem); else watch(); };
    worker.onerror = event => leave(event.message);
    watch();
    worker.postMessage({ file });
  });
}
