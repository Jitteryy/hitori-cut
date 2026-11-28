import separate, { type Session } from '@audio/neural-separate';
import * as ort from 'onnxruntime-web/wasm';
import { encodeWav, normalizeEffects, validatePcm } from './audio-clean-dsp';

export type CleanupWorkerRequest = { channels: Float32Array[]; sampleRate: number; model: 'mrx' | 'tiger'; assetBase: string };
export type CleanupWorkerResponse =
  | { type: 'progress'; progress: number; message: string }
  | { type: 'result'; wav: ArrayBuffer; original: ArrayBuffer }
  | { type: 'error'; message: string };
const pins = {
  mrx: { bytes: 31287081, sha256: 'd876c92d224f5d8cd2207d528b23369da895a6de71fb24132416fcb16f9f8424' },
  tiger: { bytes: 7320735, sha256: '2189859ac7e89cf4d9d284c6f393e737aaa2b3233ed7ee424ad622012bce7bca' },
};
const send = (message: CleanupWorkerResponse, transfer: Transferable[] = []) => postMessage(message, { transfer });
let started = false;
onmessage = async ({ data }: MessageEvent<CleanupWorkerRequest>) => {
  if (started) return;
  started = true;
  let session: ort.InferenceSession | undefined;
  try {
    const { channels, sampleRate, model } = data;
    validatePcm(channels, sampleRate);
    if (model !== 'mrx' && model !== 'tiger') throw new Error('Unknown separation model.');
    const base = new URL(data.assetBase);
    if (base.origin !== location.origin) throw new Error('Only same-origin audio models are allowed.');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = new URL('onnx/', base).href;
    send({ type: 'progress', progress: 0, message: `Loading local ${model.toUpperCase()} model (${model === 'mrx' ? '31.3' : '7.3'} MB)…` });
    const response = await fetch(new URL(`audio-models/${model}/${model}.int8.onnx`, base), { credentials: 'same-origin', signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw new Error(`Local ${model} model is unavailable (${response.status}). Run scripts/vendor-audio.mjs before building.`);
    const declared = Number(response.headers.get('content-length'));
    if (declared > pins[model].bytes) throw new Error('Unexpected model size.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== pins[model].bytes) throw new Error('Incomplete or invalid local audio model.');
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
    if (hash !== pins[model].sha256) throw new Error('Audio model SHA-256 mismatch. Rebuild the local assets.');
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'], graphOptimizationLevel: 'all',
      enableCpuMemArena: false, enableMemPattern: false,
    });
    const engine = session;
    // A custom session prevents neural-runtime from fetching ANY hosted weights.
    // The library hears channels serially; stereo is never collapsed to mono.
    const adapter: Session = {
      inputs: engine.inputNames.map(name => ({ name })),
      outputs: engine.outputNames.map(name => ({ name })),
      async run(feeds) {
        const input: Record<string, ort.Tensor> = {};
        let output: ort.InferenceSession.ReturnType | undefined;
        try {
          for (const [name, t] of Object.entries(feeds)) input[name] = new ort.Tensor('float32', t.data, t.dims);
          output = await engine.run(input);
          const result: Record<string, { data: Float32Array; dims: number[] }> = {};
          for (const [name, t] of Object.entries(output)) {
            if (!(t.data instanceof Float32Array)) throw new Error('Unexpected model output type.');
            result[name] = { data: t.data, dims: [...t.dims] };
          }
          return result;
        } finally {
          // CPU arrays retain their own backing buffer; dispose releases tensor handles.
          Object.values(input).forEach(t => t.dispose());
          if (output) Object.values(output).forEach(t => t.dispose());
        }
      },
      // separate() calls free() synchronously. We await release in our outer finally.
      free() {},
    };
    send({ type: 'progress', progress: 0.08, message: `${model.toUpperCase()}: separating effects locally (single-thread CPU)…` });
    const result = await separate(channels, {
      sampleRate, model, targets: ['effects'], device: 'wasm',
      session: () => adapter,
      // MRX's reference-compatible 20 s/2 s overlap bounds its working set.
      // TIGER retains its own fixed 12 s segments, 4 s step, and zero padding.
      chunk: 20, overlap: 2,
      // The library announces each block BEFORE computing it, not after.
      progress: ({ chunk, totalChunks }) => send({ type: 'progress', progress: 0.08 + 0.84 * Math.min(1, Math.max(0, chunk - 1) / Math.max(1, totalChunks)), message: `${model.toUpperCase()}: effects block ${chunk}/${totalChunks}…` }),
    });
    const effects = result.stems.effects;
    validatePcm(effects, sampleRate);
    if (effects.length !== channels.length || effects.some((c, i) => c.length !== channels[i].length)) throw new Error('Model output channel count or duration changed.');
    const wav = encodeWav(normalizeEffects(effects).channels, sampleRate);
    const original = encodeWav(channels, sampleRate);
    // Release all inference memory before transferring the previews.
    await session.release(); session = undefined;
    send({ type: 'result', wav, original }, [wav, original]);
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  } finally {
    await session?.release();
    close();
  }
};
