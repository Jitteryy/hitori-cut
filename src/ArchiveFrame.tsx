import {useEffect, useRef, useState} from 'react';
import {loadVideo} from './video-archive';

// Keep a single decoder for the contact sheet, not one player per archive entry.
let pending = Promise.resolve();
/** Frames of this visit: going back to a page must not decode everything again. */
const known = new Map<string, {src: string; shape: number}>();
/** Width to height, as soon as the frame has been seen once. */
export const frameShape = (id: string) => known.get(id)?.shape;
function bright(picture: HTMLCanvasElement) {
  const probe = document.createElement('canvas'), context = probe.getContext('2d', {willReadFrequently: true});
  probe.width = probe.height = 12;
  if (!context) return true;
  context.drawImage(picture, 0, 0, 12, 12);
  const {data} = context.getImageData(0, 0, 12, 12);
  let light = 0;
  for (let i = 0; i < data.length; i += 4) light += data[i] + data[i + 1] + data[i + 2];
  return light / (144 * 3) > 6;
}
async function frame(id: string, signal: AbortSignal) {
  const blob = await loadVideo(id);
  if (signal.aborted) return;
  const video = document.createElement('video');
  const url = URL.createObjectURL(blob);
  video.muted = true;
  video.playsInline = true;
  const next = (event: 'loadeddata' | 'seeked', begin: () => void) => new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      video.removeEventListener(event, finish);
      video.removeEventListener('error', finish);
      resolve();
    };
    const timer = window.setTimeout(finish, 5000);
    signal.addEventListener('abort', finish, {once: true});
    video.addEventListener(event, finish);
    video.addEventListener('error', finish);
    begin();
  });
  try {
    await next('loadeddata', () => { video.src = url; });
    if (signal.aborted || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    // The very first frame is often black or a half-shown title, and without a seek the browser may not draw at all.
    await next('seeked', () => { video.currentTime = Math.min(1.5, video.duration / 4); });
    if (signal.aborted || video.readyState < 2) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / video.videoWidth, 640 / video.videoHeight);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    // After a seek the browser may still hold a black picture for a moment.
    for (let tries = 0; context && tries < 8 && !signal.aborted; tries++) {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (bright(canvas)) break;
      await new Promise(go => setTimeout(go, 80));
    }
    const found = {src: canvas.toDataURL('image/jpeg', .8), shape: video.videoWidth / video.videoHeight};
    known.set(id, found);
    return found;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export default function ArchiveFrame({id, onShape}: {id: string; onShape?: (shape: number) => void}) {
  const target = useRef<HTMLSpanElement>(null), told = useRef(onShape);
  const [image, setImage] = useState(() => known.get(id)?.src);
  told.current = onShape;
  useEffect(() => {
    const had = known.get(id);
    setImage(had?.src);
    if (had) { told.current?.(had.shape); return; }
    if (!target.current || !('IntersectionObserver' in window)) return;
    let request: AbortController | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      request?.abort();
      if (!entry.isIntersecting) return;
      request = new AbortController();
      const {signal} = request;
      pending = pending.then(async () => {
        if (signal.aborted) return;
        const found = known.get(id) ?? await frame(id, signal);
        if (signal.aborted) return;
        observer.disconnect();
        setImage(found?.src);
        if (found) told.current?.(found.shape);
      }).catch(() => { /* A missing poster never blocks playback or download. */ });
    }, {rootMargin: '180px'});
    observer.observe(target.current);
    return () => { request?.abort(); observer.disconnect(); };
  }, [id]);
  return <span ref={target} className="va-frame">{image && <img src={image} alt="" draggable={false}/>}</span>;
}
