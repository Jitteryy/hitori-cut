import { execSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const sh = (command: string) => execSync(command, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e9 }).toString();
export type Case = { name: string; make: string; oldCore?: boolean; software?: boolean; heavy?: boolean; colour?: boolean; probe?: boolean; many?: [number, number]; short?: boolean; pieces?: [number, number][]; settings?: object };
/** Black until the second second, then white; the tone begins at the same moment. */
export const source = (seconds: number) => `-f lavfi -i "color=black:s=1280x720:r=30:d=${seconds},drawbox=color=white:t=fill:enable='gte(t,2)'" -f lavfi -i "aevalsrc='if(gte(t,2),0.5*sin(6283*t),0)':s=48000:d=${seconds}"`;
const PAGE = String.raw`async c => {
  const note = globalThis.LAB_AT = { name: c.name };
  try {
    const { exportVideo } = await import('/hitori-cut/src/render.ts');
    const file = new File([await (await fetch('/hitori-cut/lab/' + c.name)).blob()], c.name);
    if (c.probe) {
      const v = document.createElement('video'), seen = [], t0 = performance.now(), nap = ms => new Promise(r => setTimeout(r, ms)); v.muted = true; v.preload = 'auto';
      for (const e of ['loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough', 'error', 'stalled', 'suspend', 'waiting', 'ended', 'seeked']) v.addEventListener(e, () => seen.push(e + '@' + Math.round(performance.now() - t0) + '/' + v.readyState));
      v.src = URL.createObjectURL(file); await nap(3000); note.size = v.videoWidth + 'x' + v.videoHeight; note.length = v.duration; note.frames = v.getVideoPlaybackQuality().totalVideoFrames;
      note.bitmap = await createImageBitmap(v).then(() => 'yes', e => String(e).slice(0, 90)); seen.push('SEEK'); v.currentTime = 1; await nap(1500);
      note.events = seen.join(' '); note.err = v.error?.message; const { getVideoMetadata } = await import('/hitori-cut/src/analyze.ts');
      const t1 = performance.now(); note.meta = await getVideoMetadata(file).then(JSON.stringify, e => e.message) + ' in ' + Math.round(performance.now() - t1) + ' ms'; return note;
    }
    const load = src => new Promise((ok, no) => { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.onloadeddata = () => ok(v); v.onerror = () => no(new Error('video ' + v.error?.message)); v.src = src; });
    const video = await load(URL.createObjectURL(file)), stated = note.stated = video.duration;
    const canvas = new OffscreenCanvas(8, 8), g = canvas.getContext('2d', { willReadFrequently: true });
    const flash = async v => {
      const bright = async t => { const sought = new Promise((r, no) => { v.onseeked = r; setTimeout(() => no(new Error('no answer to a seek to ' + t)), 8000); }); v.currentTime = t; await sought; await new Promise(r => setTimeout(r, 40)); g.drawImage(v, 0, 0, 8, 8); return g.getImageData(4, 4, 1, 1).data[0] > 128; };
      let dark = 0, light = v.duration - .05; for (let i = 0; i < 11; i++) { const m = (dark + light) / 2; if (await bright(m)) light = m; else dark = m; }
      return +light.toFixed(3);
    };
    note.sourceFlash = await flash(video);
    note.step = 'export'; if (c.oldCore) globalThis.LAB_OLD = true;
    if (c.software) { delete globalThis.VideoEncoder; }
    const pieces = c.many ? Array.from({ length: c.many[0] }, (_, i) => [i * (stated - c.many[1]) / c.many[0], c.many[1]]) : c.pieces ?? [[0, stated]];
    const settings = { duration: 25, format: 'vertical', fit: 'blur', cropX: .5, resolution: 720, fps: 30, musicStart: 0, musicVolume: 0, gameVolume: 1, bpm: null, keepFullVideo: true, ...(c.pieces || c.many ? { videoCuts: true } : {}), ...c.settings };
    const started = performance.now(); let last = '';
    const result = await Promise.race([exportVideo({ sources: [{ id: 'a', file, url: '', name: c.name, duration: stated, width: video.videoWidth, height: video.videoHeight, candidates: [], analyzed: true, audioAvailable: true }],
      segments: pieces.map(([start, duration], i) => ({ id: 's' + i, sourceId: 'a', start, duration, score: 0, reason: 'manual' })), music: null, settings, ...(c.heavy ? { subtitles: Array.from({ length: 60 }, (_, i) => ({ start: i * .3, end: i * .3 + .28, text: 'слово' + i })) } : {}), onProgress: p => { last = note.at = p.message + ' ' + p.progress.toFixed(2); } }),
      new Promise((_, no) => setTimeout(() => no(new Error('more than 190 s, at ' + last)), 190000))]);
    note.took = Math.round((performance.now() - started) / 100) / 10; note.duration = result.duration; note.mb = +(result.blob.size / 2 ** 20).toFixed(1);
    if (c.colour) {
      const mb = await import('/hitori-cut/@id/mediabunny');
      const bars = async blob => {
        const input = new mb.Input({ formats: [mb.MP4], source: new mb.BlobSource(blob) }), track = await input.getPrimaryVideoTrack(), config = await track.getDecoderConfig();
        const f = (await new mb.VideoSampleSink(track).getSample(.5)).toVideoFrame(), w = f.codedWidth, h = f.codedHeight, buf = new Uint8Array(f.allocationSize()), plane = await f.copyTo(buf);
        const values = Array.from({ length: 8 }, (_, i) => { const x = Math.floor((i + .5) / 8 * w), y = h >> 1, half = (p, k) => buf[plane[p].offset + (y >> 1) * plane[p].stride + (x >> 1) * (f.format === 'NV12' ? 2 : 1) + k];
          return [buf[plane[0].offset + y * plane[0].stride + x], f.format === 'NV12' ? half(1, 0) : half(1, 0), f.format === 'NV12' ? half(1, 1) : half(2, 0)].join(); });
        const label = s => s ? [s.primaries, s.transfer, s.matrix, s.fullRange].join() : 'none', out = { format: f.format, file: label(config.colorSpace), frame: label(f.colorSpace), yuv: values.join(' ') };
        const page = new OffscreenCanvas(8, 1), g2 = page.getContext('2d'); g2.drawImage(f, 0, 0, w, h, 0, 0, 8, 1); f.close();
        out.shown = Array.from({ length: 8 }, (_, i) => [...g2.getImageData(i, 0, 1, 1).data.slice(0, 3)].join()).join(' '); return out;
      };
      note.step = 'reads the source'; note.source = await bars(file); note.step = 'reads the made'; note.made = await bars(result.blob); note.step = 'done'; return note;
    }
    if (c.many) return note;
    const sound = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(await result.blob.arrayBuffer());
    note.tone = +(sound.getChannelData(0).findIndex(v => Math.abs(v) > .05) / 48000).toFixed(3);
    note.flash = await flash(await load(URL.createObjectURL(result.blob)));
  } catch (error) { note.error = String(error?.message ?? error).slice(0, 400); }
  return note;
}`;

export async function lab(cases: Case[]): Promise<unknown[]> {
  sh('sudo apt-get install -y -qq ffmpeg');
  mkdirSync('public/lab', { recursive: true });
  writeFileSync('public/lab/page.html', `<!doctype html><title>lab</title><style>@font-face{font-family:"Unbounded Captions";src:url(/hitori-cut/fonts/unbounded-900-cyrillic.woff2) format('woff2');font-weight:900;unicode-range:U+0400-04FF}@font-face{font-family:"Unbounded Captions";src:url(/hitori-cut/fonts/unbounded-900-latin.woff2) format('woff2');font-weight:900;unicode-range:U+0000-00FF}@font-face{font-family:Manrope;src:url(/hitori-cut/fonts/manrope-cyrillic.woff2) format('woff2');font-weight:200 800;unicode-range:U+0400-04FF}@font-face{font-family:Manrope;src:url(/hitori-cut/fonts/manrope-latin.woff2) format('woff2');font-weight:200 800;unicode-range:U+0000-00FF}</style>`);
  for (const c of cases) sh(`ffmpeg -hide_banner -loglevel error -y ${c.make} public/lab/${c.name}`);
  for (const c of cases) if (c.name.startsWith('broken')) sh(`truncate -s $(( $(stat -c %s public/lab/${c.name}) / 2 )) public/lab/${c.name}`);
  for (const c of cases) if (c.name.startsWith('empty')) {
    const bytes = readFileSync(`public/lab/${c.name}`); let at = 0;
    while (bytes.toString('latin1', at + 4, at + 8) !== 'mdat') at += bytes.readUInt32BE(at);
    writeFileSync(`public/lab/${c.name}`, bytes.subarray(0, at + 24));
  }
  const server = await createServer({ server: { port: 5199, strictPort: true, host: '127.0.0.1' }, logLevel: 'error', optimizeDeps: { include: ['mediabunny'] } });
  await server.listen();
  const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--remote-debugging-port=9333', '--user-data-dir=/tmp/chrome-lab', 'about:blank'], { stdio: 'ignore' });
  try {
    let target: any;
    for (let i = 0; i < 60 && !target; i++) { await new Promise(r => setTimeout(r, 500)); try { target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t: any) => t.type === 'page'); } catch { /* not yet */ } }
    const socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => { socket.onopen = r; });
    let id = 0; const waiting = new Map<number, (m: any) => void>(), logs: string[] = [];
    socket.onmessage = e => { const m = JSON.parse(String(e.data)); if (m.id) { waiting.get(m.id)!(m); waiting.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') logs.push(String(m.params.exceptionDetails.exception?.description).slice(0, 300)); else if (m.method === 'Inspector.targetCrashed') logs.push('THE PAGE CRASHED'); };
    const send = (method: string, params = {}) => new Promise<any>(r => { waiting.set(++id, r); socket.send(JSON.stringify({ id, method, params })); });
    await send('Runtime.enable'); await send('Inspector.enable'); await send('Page.enable');
    await send('Page.navigate', { url: 'http://127.0.0.1:5199/hitori-cut/lab/page.html' });
    await new Promise(r => setTimeout(r, 1500));
    await send('Runtime.evaluate', { expression: `import('/hitori-cut/src/render.ts').then(() => 1, String)`, awaitPromise: true, returnByValue: true });
    await new Promise(r => setTimeout(r, 2500));
    const out: unknown[] = [];
    for (const c of cases) {
      const work = send('Runtime.evaluate', { expression: `(${PAGE})(${JSON.stringify(c)})`, awaitPromise: true, returnByValue: true, userGesture: true });
      const quiet = new Promise<any>(r => setTimeout(async () => {
        const at = await Promise.race([send('Runtime.evaluate', { expression: 'JSON.stringify(globalThis.LAB_AT ?? null)', returnByValue: true }), new Promise<any>(no => setTimeout(() => no({ result: { result: { value: 'the page itself is silent' } } }), 4000))]);
        r({ result: { result: { value: { name: c.name, error: 'no answer in 60 s', at: at.result?.result?.value } } } });
      }, 60000));
      const answer = await Promise.race([work, quiet]);
      out.push(answer.result?.result?.value ?? JSON.stringify(answer).slice(0, 600));
    }
    return [...out, ...logs.slice(0, 5)];
  } finally { chrome.kill('SIGKILL'); await server.close(); }
}
