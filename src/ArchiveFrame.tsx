import {useEffect, useRef, useState} from 'react';
import {loadVideo} from './video-archive';

// Keep a single decoder for the contact sheet, not one player per archive entry.
let pending = Promise.resolve();
async function frame(id: string, signal: AbortSignal) {
  const blob = await loadVideo(id);
  if (signal.aborted) return;
  const video = document.createElement('video');
  const url = URL.createObjectURL(blob);
  video.muted = true;
  video.playsInline = true;
  try {
    await new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        video.onloadeddata = video.onerror = null;
        resolve();
      };
      const timer = window.setTimeout(finish, 5000);
      signal.addEventListener('abort', finish, {once: true});
      video.onerror = video.onloadeddata = finish;
      video.src = url;
    });
    if (signal.aborted || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / video.videoWidth, 480 / video.videoHeight);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .8);
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export default function ArchiveFrame({id}: {id: string}) {
  const target = useRef<HTMLSpanElement>(null);
  const [image, setImage] = useState<string>();
  useEffect(() => {
    if (!target.current || !('IntersectionObserver' in window)) return;
    let request: AbortController | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      request?.abort();
      if (!entry.isIntersecting) return;
      request = new AbortController();
      const {signal} = request;
      pending = pending.then(async () => {
        if (signal.aborted) return;
        const src = await frame(id, signal);
        if (signal.aborted) return;
        observer.disconnect();
        setImage(src);
      }).catch(() => { /* A missing poster never blocks playback or download. */ });
    }, {rootMargin: '180px'});
    observer.observe(target.current);
    return () => { request?.abort(); observer.disconnect(); };
  }, [id]);
  return <span ref={target} className="va-frame">{image && <img src={image} alt=""/>}</span>;
}
