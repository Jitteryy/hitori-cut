import { browserStorage } from './browser-storage';

/** How many videos one press makes. Zero means: one after another until the person stops it. */
export const SERIES = [1, 3, 5, 10, 0] as const;
export type Series = typeof SERIES[number];
export const seriesName = (n: Series): string => n ? String(n) : 'Без остановки';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
export function readSeries(key: string, store: Store | undefined = browserStorage()): Series {
  try { const n = Number(store?.getItem(key) ?? 1); return SERIES.find(s => s === n) ?? 1; } catch { return 1; }
}
export function writeSeries(key: string, n: Series, store: Store | undefined = browserStorage()): void { try { store?.setItem(key, String(n)); } catch { /* Only not remembered. */ } }
