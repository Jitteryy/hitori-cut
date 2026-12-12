import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {AudioRange} from './contracts';
import {loadWaveform, MAX_COLUMNS, waveformColumns} from './music-waveform';
import './music-waveform.css';

type Props = {file: File; ranges: readonly AudioRange[]; duration: number};

function createWorker() {
  return new Worker(new URL('./music-waveform.worker.ts', import.meta.url), {type: 'module'});
}

function draw(canvas: HTMLCanvasElement, peaks: Uint8Array, ranges: readonly AudioRange[], duration: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const density = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.width = Math.min(MAX_COLUMNS, Math.round(canvas.clientWidth * density));
  const height = canvas.height = Math.min(128, Math.round(canvas.clientHeight * density));
  const {high, mean, end, max} = waveformColumns(peaks, ranges, duration, width);
  // A fine line denotes scored silence. Fainter outer peaks keep short
  // transients visible even when most of the track is heavily compressed.
  ctx.fillStyle = '#ffffff80';
  ctx.fillRect(0, Math.floor(height / 2), end, 1);
  if (!max) return;
  for (const values of [high, mean]) {
    ctx.fillStyle = values === high ? '#ffffff69' : '#fff';
    for (let x = 0; x < end; x++) {
      const size = Math.round(height * values[x] / max);
      ctx.fillRect(x, Math.floor((height - size) / 2), 1, size);
    }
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
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [peaks, ranges, duration]);
  return peaks && ranges.length && duration > 0 ? <canvas ref={ref} className="music-waveform" aria-hidden="true"/> : null;
}
