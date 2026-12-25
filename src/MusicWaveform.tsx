import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {AudioRange} from './contracts';
import {loadWaveform, MAX_COLUMNS, waveformColumns} from './music-waveform';

type Props = {file: File; ranges: readonly AudioRange[]; duration: number};

function createWorker() {
  return new Worker(new URL('./music-waveform.worker.ts', import.meta.url), {type: 'module'});
}

/** Bars like on the desk of the montage page, in the colour of the track. */
function draw(canvas: HTMLCanvasElement, peaks: Uint8Array, ranges: readonly AudioRange[], duration: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const density = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.width = Math.min(MAX_COLUMNS, Math.round(canvas.clientWidth * density));
  const height = canvas.height = Math.min(128, Math.round(canvas.clientHeight * density));
  const {high, end, max} = waveformColumns(peaks, ranges, duration, width);
  const bar = Math.max(1, Math.round(density * 1.5)), step = bar + Math.max(1, Math.round(density));
  ctx.fillStyle = getComputedStyle(canvas).color;
  for (let x = 0; x + bar <= end; x += step) {
    let peak = 0;
    for (let i = x; i < Math.min(end, x + step); i++) peak = Math.max(peak, high[i]);
    const tall = Math.max(density, max ? Math.round(height * peak / max) : 0);
    ctx.fillRect(x, (height - tall) / 2, bar, tall);
  }
}

export default function MusicWaveform({file, ranges, duration}: Props) {
  const [result, setResult] = useState<{file: File; peaks: Uint8Array}>();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    setResult(undefined);
    return loadWaveform(file, createWorker, peaks => setResult({file, peaks}));
  }, [file]);
  const peaks = result?.file === file ? result.peaks : undefined;
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || !peaks) return;
    const paint = () => draw(canvas, peaks, ranges, duration);
    paint();
    // The colour comes with the theme.
    const size = new ResizeObserver(paint), theme = new MutationObserver(paint);
    size.observe(canvas);
    theme.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
    return () => { size.disconnect(); theme.disconnect(); };
  }, [peaks, ranges, duration]);
  return peaks && ranges.length && duration > 0 ? <canvas ref={ref} className="music-waveform" aria-hidden="true"/> : null;
}
