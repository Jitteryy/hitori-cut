import type {AudioRange} from './contracts';

export const MAX_WAVEFORM_BYTES = 96 * 1024 * 1024;
export const MAX_WAVEFORM_SECONDS = 15 * 60;
export const PEAKS_PER_SECOND = 1000;
export const MAX_COLUMNS = 4096;

// The editor remounts on every cut. Cache one envelope without keeping its
// source file alive. Two files with the same name need not sound the same.
let cache = new WeakMap<File, Uint8Array>();

export function loadWaveform(file: File, createWorker: () => Worker, publish: (peaks: Uint8Array) => void) {
  const cached = cache.get(file);
  if (cached) { publish(cached); return; }
  if (!file.size || file.size > MAX_WAVEFORM_BYTES) return;
  let worker: Worker | undefined;
  const timeout = setTimeout(stop, 30000);
  function stop() {
    clearTimeout(timeout);
    worker?.terminate();
    worker = undefined;
  }
  try {
    worker = createWorker();
    worker.onerror = worker.onmessageerror = stop;
    worker.onmessage = ({data}: MessageEvent<Uint8Array | null>) => {
      if (worker && data?.length) {
        cache = new WeakMap([[file, data]]);
        publish(data);
      }
      stop();
    };
    worker.postMessage(file);
  } catch { stop(); }
  return stop;
}

/** Source peaks are in absolute audio time. Concatenate only retained intervals
 * on the output clock, leaving the unscored video tail entirely transparent. */
export function waveformColumns(peaks: Uint8Array, ranges: readonly AudioRange[], duration: number, width: number) {
  const columns = Number.isFinite(width) ? Math.min(MAX_COLUMNS, Math.max(0, Math.floor(width))) : 0;
  const high = new Uint8Array(columns), mean = new Uint8Array(columns);
  let end = 0, max = 0;
  if (Number.isFinite(duration) && duration > 0 && columns > 0) {
    let offset = 0;
    for (const range of ranges) {
      if (offset >= duration || !Number.isFinite(range.start) || range.start < 0 ||
          !Number.isFinite(range.duration) || range.duration <= 0) break;
      const length = Math.min(duration - offset, range.duration);
      const right = Math.min(columns, Math.round((offset + length) / duration * columns));
      const first = Math.round(range.start * PEAKS_PER_SECOND);
      const last = Math.round((range.start + length) * PEAKS_PER_SECOND);
      // Round shared boundaries once so even a one-sample transient at a cut
      // isn't accidentally carried across from the previous piece.
      const boundary = (x: number) => first + Math.floor((x - end) * (last - first) / (right - end));
      for (let x = end; x < right; x++) {
        const from = boundary(x);
        const to = Math.min(peaks.length, last, Math.max(from + 1, boundary(x + 1)));
        let sum = 0, peak = 0;
        for (let i = from; i < to; i++) {
          peak = Math.max(peak, peaks[i]);
          sum += peaks[i];
        }
        high[x] = peak;
        if (to > from) mean[x] = Math.round(sum / (to - from));
        max = Math.max(max, peak);
      }
      end = right;
      offset += length;
    }
  }
  return {high, mean, end, max};
}
