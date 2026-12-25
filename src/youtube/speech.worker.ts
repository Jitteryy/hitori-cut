import type * as Ort from 'onnxruntime-web/wasm';
import type { Line } from './contracts';
import { createVoice, RATE } from './speech-engine';
import type { VoiceMessage } from './speech';
import assets from './voice-assets.json';

// Speaks on this device. The model comes from this site; neither the texts nor the voice leave the page.
const post = (message: VoiceMessage, move: Transferable[] = []) => (self as unknown as { postMessage(m: VoiceMessage, move: Transferable[]): void }).postMessage(message, move);
const models = new URL(`${import.meta.env.BASE_URL}models/`, self.location.origin), voiceRoot = new URL(`voice-${assets.revision}/`, models), ortRoot = new URL('ort-1.31.1/', models);
/** The share of the bar for the download: the first time it is the longest part, later it comes from the browser's memory. */
const LOADING = .4;

async function load(name: keyof typeof assets.files, onBytes: (bytes: number) => void = () => {}): Promise<Uint8Array> {
  const { size, sha256 } = assets.files[name], response = await fetch(new URL(name, voiceRoot), { cache: 'force-cache', mode: 'same-origin', credentials: 'omit', redirect: 'error' });
  if (!response.ok || !response.body) throw new Error(`Не удалось загрузить голос: HTTP ${response.status}. Проверь интернет и попробуй ещё раз.`);
  const bytes = new Uint8Array(size), reader = response.body.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) { at = Infinity; break; }
    bytes.set(value, at); at += value.length; onBytes(value.length);
  }
  const hash = at === size ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), x => x.toString(16).padStart(2, '0')).join('') : '';
  if (hash !== sha256) throw new Error('Голос загрузился не полностью. Обнови страницу и попробуй ещё раз.');
  return bytes;
}

onmessage = async ({ data: lines }: MessageEvent<Pick<Line, 'id' | 'spoken' | 'style'>[]>) => {
  try {
    const whole = assets.files['model.onnx'].size + assets.files['stress.bin'].size;
    let loaded = 0;
    const count = (bytes: number) => { loaded += bytes; post({ type: 'progress', progress: LOADING * loaded / whole, note: `Готовлю голос: ${Math.floor(100 * loaded / whole)} % (${Math.round(whole / 1048576)} МБ скачиваются один раз)` }); };
    const [model, packed] = await Promise.all([load('model.onnx', count), load('stress.bin', count)]);
    const dictionary = await new Response(new Blob([packed as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    const ort: typeof Ort = await import(/* @vite-ignore */ new URL('ort.wasm.min.mjs', ortRoot).href);
    ort.env.wasm.wasmPaths = ortRoot.href;
    ort.env.wasm.numThreads = 1; // works without cross-origin isolation on Pages
    ort.env.wasm.proxy = false;
    const voice = await createVoice(ort, { model, dictionary, accent: () => load('accent.onnx') }, lines.map(l => l.spoken));
    for (const [i, { id, spoken, style }] of lines.entries()) {
      post({ type: 'progress', progress: LOADING + (1 - LOADING) * i / lines.length, note: `Озвучиваю: фраза ${i + 1} из ${lines.length}` });
      const pcm = await voice.say(spoken, style);
      if (pcm) post({ type: 'spoken', spoken: { id, pcm, rate: RATE } }, [pcm.buffer]);
    }
    post({ type: 'done' });
  } catch (error) { post({ type: 'problem', text: error instanceof Error ? error.message : String(error) }); }
};
