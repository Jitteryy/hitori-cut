import type * as Ort from 'onnxruntime-web/wasm';
import {GigaCtcDecoder, logMel, planChunks} from './gigaam-dsp';
import manifest from './gigaam-assets.json';

const status = (message: string) => self.postMessage({type:'status', message});
const models = new URL(`${import.meta.env.BASE_URL}models/`, self.location.origin);
const modelRoot = new URL(`gigaam-${manifest.revision}/`, models);
const ortRoot = new URL('ort-1.31.1/', models);

async function loadWeights() {
  const {size, parts, chunkSize} = manifest;
  const model = new Uint8Array(size);
  for (let i=0; i<parts.length; i++) {
    status(`Загрузка GigaAM: ${Math.round(100*i/parts.length)}% (214 МиБ)…`);
    // The application's offline SW stores all parts. Otherwise allow HTTP cache
    // reuse of these revision-addressed files; never cache user audio or words.
    const response = await fetch(new URL(`${i}.part`, modelRoot), {cache:'force-cache', mode:'same-origin', credentials:'omit', redirect:'error'});
    if (!response.ok) throw new Error(`Не удалось загрузить часть модели ${i+1}: HTTP ${response.status}.`);
    const data = await response.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    if (data.byteLength !== Math.min(chunkSize,size-i*chunkSize) || Array.from(hash, x => x.toString(16).padStart(2,'0')).join('') !== parts[i]) {
      throw new Error('Нарушена целостность модели GigaAM. Обновите офлайн-копию.');
    }
    model.set(new Uint8Array(data),i*chunkSize);
  }
  return model;
}

async function recognize(pcm: Float32Array) {
  const chunks = planChunks(pcm);
  if (!chunks.length) return [];
  const ort: typeof Ort = await import(/* @vite-ignore */ new URL('ort.wasm.min.mjs',ortRoot).href);
  ort.env.wasm.wasmPaths = ortRoot.href;
  ort.env.wasm.numThreads = 1; // works without cross-origin isolation on Pages
  ort.env.wasm.proxy = false;
  const makeSession = async () => {
    const model = await loadWeights();
    status('Подготовка локальной модели GigaAM…');
    return ort.InferenceSession.create(model, {executionProviders:['wasm'],graphOptimizationLevel:'basic'});
  };
  const session = await makeSession();
  const decoder = new GigaCtcDecoder();
  try {
    for (const chunk of chunks) {
      status(`Распознавание речи: ${Math.floor(chunk.coreStart/pcm.length*100)}%`);
      const {data, frames} = logMel(pcm.subarray(chunk.start,chunk.end));
      const features = new ort.Tensor('float32',data,[1,64,frames]);
      const lengths = new ort.Tensor('int64',BigInt64Array.of(BigInt(frames)),[1]);
      try {
        const {log_probs: logits} = await session.run({features,feature_lengths:lengths},['log_probs']);
        try {
          if (!(logits.data instanceof Float32Array) || logits.dims.at(-1)!==34) throw new Error('Неизвестный формат ответа GigaAM.');
          decoder.accept(logits.data,chunk);
        } finally { logits.dispose(); }
      } finally { features.dispose(); lengths.dispose(); }
    }
    const words = decoder.finish();
    if (words.length > 6000) throw new Error('Слишком много слов. Выберите более короткую запись.');
    return words;
  } finally { await session.release(); }
}
self.onmessage = async ({data}: MessageEvent<Float32Array>) => {
  try { self.postMessage({type:'done', words: await recognize(data)}); }
  catch (e) { self.postMessage({type:'error',message:e instanceof Error ? e.message : String(e)}); }
};
