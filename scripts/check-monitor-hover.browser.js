// After loading a video, hover the monitor hit target with real browser input before evaluating.
(() => {
  const hit = document.querySelector('.monitor-hit');
  if (!hit || !hit.matches(':hover')) throw Error('Move the pointer over the preview first');
  const color = getComputedStyle(hit).backgroundColor;
  if (!['rgba(0, 0, 0, 0)', 'transparent'].includes(color)) throw Error(`Monitor covered by ${color}`);
  const video = document.querySelector('.preview-stage video');
  if (!video || video.readyState < 2 || video.getBoundingClientRect().width < 10) throw Error('No decoded picture');
  return {overlay:color, videoReady:video.readyState};
})()
