// Evaluate in a fresh, foreground Hitori Cut editor (not a user's project), e.g.
// agent-browser eval --stdin < scripts/preview-continuity.browser.js
// Then: agent-browser wait --fn 'window.previewContinuity?.ready'
// agent-browser click .transport-toggle; agent-browser wait --fn 'window.previewContinuity?.done'
// agent-browser eval 'window.previewContinuity.assert()'  (trusted click unlocks audible playback)
// Serve these synthetic fixtures at the same origin root (or set window.previewFixtureBase):
// ffmpeg -f lavfi -i 'color=blue:s=160x96:r=30:d=2' -f lavfi -i 'color=red:s=160x96:r=30:d=2' -f lavfi -i 'color=lime:s=160x96:r=30:d=2' -filter_complex '[0:v][1:v][2:v]concat=n=3:v=1:a=0' -c:v libx264 preview-cut-colors.mp4
// ffmpeg -f lavfi -i 'color=yellow:s=160x96:r=30:d=3' -c:v libx264 continuity-yellow.mp4
// ffmpeg -f lavfi -i 'sine=frequency=440:duration=9' cut-test-9.wav
window.previewContinuity = {ready:false, done:false, assert(){
  if (this.error || !this.done) throw Error(this.error || 'Still running'); return this.result;
}};
void (async () => {
  const $ = s => document.querySelector(s);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const guard = () => {
    const recovery = $('.app-recovery');
    if (recovery || !$('#root')?.childElementCount) throw Error('Editor blank/recovery: ' + recovery?.innerText);
  };
  const wait = async (test, label) => {
    const end = performance.now() + 20000;
    do { guard(); if (test()) return; await sleep(20); } while (performance.now() < end);
    throw Error('Timeout: ' + label + '; ' + ($('[role=alert]')?.textContent || 'no alert'));
  };
  const input = (el, n) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(n));
    el.dispatchEvent(new Event('input', {bubbles:true}));
  };
  const upload = async (selector, names) => {
    const dt = new DataTransfer();
    for (const name of names) {
      const url = new URL(name, new URL(window.previewFixtureBase || '/', location.href));
      const res = await fetch(url); if (!res.ok) throw Error('Missing fixture: ' + url);
      dt.items.add(new File([await res.blob()], name, {type:name.endsWith('.wav')?'audio/wav':'video/mp4'}));
    }
    $(selector).files = dt.files; $(selector).dispatchEvent(new Event('change', {bubbles:true}));
  };
  if (!$('.empty-preview') || $('.cut-piece')) throw Error('Use an empty editor in an isolated browser.');
  await upload('#video-input', ['preview-cut-colors.mp4','continuity-yellow.mp4']);
  const pieces = () => document.querySelectorAll('.cut-piece').length;
  await wait(() => pieces() === 2 && !$('#sound-library-input').disabled, 'two sources');
  await upload('#sound-library-input', ['cut-test-9.wav']);
  await wait(() => $('.cut-sound-piece') && !$('.cut-remove').disabled, 'uncut audio');
  for (const [a,b] of [[2,4],[.6,1],[4.6,5.1]]) {
    const n = pieces();
    const [start,end] = document.querySelectorAll('.cut-exact input');
    input(start,a); input(end,b); $('.cut-remove').click();
    await wait(() => pieces() === n + 1, 'picture cut ' + a);
  }
  const slider = $('.montage-transport input'), play = $('.transport-toggle');
  input(slider,0);
  const video = $('.preview-stage video'), audio = $('.preview-panel audio');
  await wait(() => video.readyState >= 2 && !video.seeking && video.currentTime < .05, 'initial picture');
  if (Math.abs(Number(slider.max)-9)>.05) throw Error('Wrong uncut voice length: '+slider.max);
  const events = [], colors = [], held = new Set(); let started = false;
  const onEvent = e => {
    if (e.type === 'playing') started = true;
    if (started) events.push([e.type, +audio.currentTime.toFixed(3)]);
  };
  const types = ['playing','pause','seeking','waiting','ended'];
  types.forEach(t => audio.addEventListener(t,onEvent));
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const ctx = c.getContext('2d',{willReadFrequently:true});
  // Samples the center of decoded source/hold canvas, not compositor screenshots.
  const sample = () => {
    guard(); if ($('.preview-panel audio') !== audio) throw Error('Replaced voice element');
    const overlay = [...document.querySelectorAll('.video-screen canvas:not(.blur-backdrop)')].find(el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true}));
    const image = overlay || (video.readyState >= 2 ? video : null);
    let color = 'no-frame';
    if (image) {
      ctx.drawImage(image,0,0,1,1); const [r,g,b] = ctx.getImageData(0,0,1,1).data;
      color = r>150 && g>150?'yellow':b>150?'blue':g>90?'green':r>150?'red':'dark';
    }
    if (colors.at(-1)!==color) colors.push(color);
    if (audio.currentTime>6.5 && audio.currentTime<8.75) held.add(color);
    return started && audio.currentTime>=8.95 && play.getAttribute('aria-label')==='Смотреть монтаж';
  };
  try {
    window.previewContinuity.ready = true;
    await wait(() => play.getAttribute('aria-label')==='Пауза', 'trusted transport click');
    try { await wait(sample,'playback end'); }
    catch(e) { throw Error(`${e}; events=${JSON.stringify(events)} colors=${colors}`); }
    const interruptions = events.filter(([name,t]) => ['pause','seeking','waiting'].includes(name) && t<8.95);
    const result = {interruptions,colors,held:[...held],events};
    if (interruptions.length || colors.join()!=='blue,green,yellow' || [...held].join()!=='yellow') throw Error('Continuity regression: '+JSON.stringify(result));
    return result;
  } finally { types.forEach(t=>audio.removeEventListener(t,onEvent)); }
})().then(result=>{ window.previewContinuity.result=result; }, e=>{ window.previewContinuity.error=String(e); })
  .finally(()=>{ window.previewContinuity.done=true; });
