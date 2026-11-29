import type { Session } from '@audio/neural-separate';
import type { InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import type { CleanupMixSource } from './import-contracts';
import { encodeWav, MAX_PCM_BYTES, validatePcm } from './audio-clean-dsp';
import {decodeStemWav,encodeStemWav} from './audio-stem-cache';
import { mixGameAudio, normalizeGameAudioMix, type GameAudioMixSettings } from './game-audio-mix';

export type CleanupWorkerRequest =
  | { type: 'separate'; channels: Float32Array[]; sampleRate: number; model: 'mrx' | 'tiger'; assetBase: string; mix?: Partial<GameAudioMixSettings> }
  | { type: 'remix'; source: CleanupMixSource; mix?: Partial<GameAudioMixSettings> };
export type CleanupWorkerResult = {
  type: 'result'; wav: ArrayBuffer; original?: ArrayBuffer; dialogue?: ArrayBuffer; music?: ArrayBuffer; effects?: ArrayBuffer;
  sampleRate: number; channelCount: number; frames: number; mixSettings: GameAudioMixSettings;
};
export type CleanupWorkerResponse =
  | { type: 'progress'; progress: number; message: string }
  | CleanupWorkerResult
  | { type: 'error'; message: string };
const pins = {
  mrx: { bytes: 31287081, sha256: 'd876c92d224f5d8cd2207d528b23369da895a6de71fb24132416fcb16f9f8424' },
  tiger: { bytes: 7320735, sha256: '2189859ac7e89cf4d9d284c6f393e737aaa2b3233ed7ee424ad622012bce7bca' },
};
const send = (message: CleanupWorkerResponse, transfer: Transferable[] = []) => postMessage(message, { transfer });
const stemNames = ['original', 'dialogue', 'music', 'effects'] as const;
type Pcm = { channels: Float32Array[]; sampleRate: number };

/** Strict retained-source boundary: no decoder resampling, downmix or truncation. */
export async function decodeMixSource(source: CleanupMixSource): Promise<Record<typeof stemNames[number], Pcm>> {
  if (!source || typeof source !== 'object') throw new Error('Missing retained audio stems. Run cleanup first.');
  const result = {} as Record<typeof stemNames[number], Pcm>;
  for (const name of stemNames) {
    const blob = source[name];
    if (!(blob instanceof Blob) || !['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'].includes(blob.type) || blob.size < 46 || blob.size > MAX_PCM_BYTES + 65536) {
      throw new Error(`Invalid ${name} stem: expected bounded Float32/PCM16 WAV audio.`);
    }
    const pcm = decodeStemWav(await blob.arrayBuffer());
    const original = result.original;
    if (original && (pcm.sampleRate !== original.sampleRate || pcm.channels.length !== original.channels.length || pcm.channels[0].length !== original.channels[0].length)) {
      throw new Error('Retained stems must have identical sample rate, channel count and frame count. Run cleanup again.');
    }
    result[name] = pcm;
  }
  return result;
}

let started = false;
globalThis.onmessage = async ({ data }: MessageEvent<CleanupWorkerRequest>) => {
  if (started) return;
  started = true;
  let session: InferenceSession | undefined;
  try {
    const mixSettings = normalizeGameAudioMix(data.mix);
    if (data.type === 'remix') {
      send({ type: 'progress', progress: 0, message: 'Reading retained PCM stems (no model reload)…' });
      const source = await decodeMixSource(data.source);
      const { channels, sampleRate } = source.original;
      const mixed = mixGameAudio(channels, { dialogue: source.dialogue.channels, music: source.music.channels, effects: source.effects.channels }, sampleRate, mixSettings);
      const wav = encodeWav(mixed.channels, sampleRate);
      send({ type: 'result', wav, sampleRate, channelCount: channels.length, frames: channels[0].length, mixSettings }, [wav]);
      return;
    }
    if (data.type !== 'separate') throw new Error('Unknown audio worker operation.');
    const { channels, sampleRate, model } = data;
    validatePcm(channels, sampleRate);
    if (channels.some(c => !(c instanceof Float32Array))) throw new Error('Expected Float32 PCM channels.');
    if (model !== 'mrx' && model !== 'tiger') throw new Error('Unknown separation model.');
    const base = new URL(data.assetBase);
    if (base.origin !== location.origin) throw new Error('Only same-origin audio models are allowed.');
    // The remix branch never imports or initializes the neural runtime.
    const [{ default: separate }, ort] = await Promise.all([import('@audio/neural-separate'), import('onnxruntime-web/wasm')]);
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
    const adapter: Session = {
      inputs: engine.inputNames.map(name => ({ name })),
      outputs: engine.outputNames.map(name => ({ name })),
      async run(feeds) {
        const input: Record<string, Tensor> = {};
        let output: InferenceSession.ReturnType | undefined;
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
          Object.values(input).forEach(t => t.dispose());
          if (output) Object.values(output).forEach(t => t.dispose());
        }
      },
      free() {},
    };
    send({ type: 'progress', progress: 0.08, message: `${model.toUpperCase()}: separating dialogue, music and effects together…` });
    const result = await separate(channels, {
      sampleRate, model, targets: ['dialogue', 'music', 'effects'], device: 'wasm', session: () => adapter,
      chunk: 20, overlap: 2,
      progress: ({ chunk, totalChunks }) => send({ type: 'progress', progress: 0.08 + 0.84 * Math.min(1, Math.max(0, chunk - 1) / Math.max(1, totalChunks)), message: `${model.toUpperCase()}: three-stem block ${chunk}/${totalChunks}…` }),
    });
    const { dialogue, music, effects } = result.stems;
    for (const stem of [dialogue, music, effects]) {
      validatePcm(stem, sampleRate);
      if (stem.length !== channels.length || stem.some((c, i) => c.length !== channels[i].length)) throw new Error('Model output channel count or duration changed.');
    }
    const mixed = mixGameAudio(channels, { dialogue, music, effects }, sampleRate, mixSettings);
    const wav = encodeWav(mixed.channels, sampleRate);
    const original = encodeStemWav(channels, sampleRate);
    const dialogueWav = encodeStemWav(dialogue, sampleRate), musicWav = encodeStemWav(music, sampleRate), effectsWav = encodeStemWav(effects, sampleRate);
    // ORT must be released before transferring any retained previews to the UI.
    await session.release(); session = undefined;
    send({ type: 'result', wav, original, dialogue: dialogueWav, music: musicWav, effects: effectsWav,
      sampleRate, channelCount: channels.length, frames: channels[0].length, mixSettings }, [wav, original, dialogueWav, musicWav, effectsWav]);
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  } finally {
    await session?.release();
    close();
  }
};
