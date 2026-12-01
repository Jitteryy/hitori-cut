// istupakov/gigaam-v3-onnx @ 322c3b29492673eb7d0b434bfa9dfb8653e34d02:
// v3_ctc.yaml + v3_vocab.txt. Upstream gigaam/preprocess.py uses torchaudio's
// periodic Hann, unnormalized power, unnormalized HTK mel filters and natural log.
const SR = 16000, N = 320, HOP = 160, MELS = 64, STEP = HOP * 4;
const CORE = 16 * SR, CONTEXT = 2 * SR;
const alphabet = ' абвгдежзийклмнопрстуфхцчшщъыьэюя';
const BLANK = alphabet.length, CLASSES = BLANK + 1;

export interface GigaChunk { start: number; end: number; coreStart: number; coreEnd: number }
export interface GigaWord { text: string; start: number; end: number }

// All seams live on the same global encoder grid. Minimize 160 ms of energy
// in the last 2 s of each core; prefer the latest seam on ties. No VAD gate:
// quiet words are still inferred. Each side can see 2 s across the seam.
export function planChunks(pcm: Float32Array): GigaChunk[] {
  const chunks: GigaChunk[] = [];
  if (pcm.length < N) return chunks;
  for (let coreStart = 0; coreStart < pcm.length;) {
    let coreEnd = pcm.length;
    if (coreEnd - coreStart > CORE + CONTEXT) {
      const last = coreStart + CORE, first = last - 2 * SR;
      coreEnd = last;
      let energy = 0, best = Infinity;
      for (let i = first - 2 * STEP; i < first + 2 * STEP; i++) energy += pcm[i] ** 2;
      for (let pos = first; pos <= last; pos += STEP) {
        if (energy <= best) { coreEnd = pos; best = energy; }
        if (pos < last) {
          for (let k = 0; k < STEP; k++) energy += pcm[pos + 2 * STEP + k] ** 2 - pcm[pos - 2 * STEP + k] ** 2;
        }
      }
    }
    chunks.push({ start: Math.max(0, coreStart - CONTEXT), end: Math.min(pcm.length, coreEnd + CONTEXT), coreStart, coreEnd });
    coreStart = coreEnd;
  }
  return chunks;
}

const table = (n: number, f: (i: number) => number) => Float64Array.from({length:n}, (_,i) => f(i));
const hann = table(N, i => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
const cos = table(N, i => Math.cos(-2 * Math.PI * i / N));
const sin = table(N, i => Math.sin(-2 * Math.PI * i / N));
const rev = Uint8Array.from({length:64}, (_, i) => {
  let r = 0;
  for (let b = 0; b < 6; b++) { r = 2*r + (i & 1); i >>= 1; }
  return r;
});
const melEdges = table(MELS + 2, i => 700 * (Math.pow(1 + SR / (2 * 700), i / (MELS + 1)) - 1));
const filters = Array.from({length:MELS}, (_, m) => {
  const lo = melEdges[m], mid = melEdges[m+1], hi = melEdges[m+2];
  const start = Math.ceil(lo*N/SR), end = Math.min(N/2, Math.floor(hi*N/SR));
  return {start, weights:table(end-start+1, k => {
    const hz = (k + start)*SR/N;
    return Math.min((hz-lo)/(mid-lo), (hi-hz)/(hi-mid));
  })};
});

// Exact 320-point DFT (not a zero-padded 512-point FFT): factor 320 into
// five interleaved 64-point radix-2 transforms followed by radix-5 combines.
function powerSpectrum(pcm: Float32Array, offset: number, re: Float64Array, im: Float64Array, power: Float64Array) {
  im.fill(0);
  for (let r = 0; r < 5; r++) {
    const base = r * 64;
    for (let j = 0; j < 64; j++) {
      const n = 5*j + r;
      re[base + rev[j]] = pcm[offset + n] * hann[n];
    }
    for (let width = 2; width <= 64; width *= 2) {
      const half = width/2, stride = N/width;
      for (let g = base; g < base + 64; g += width) {
        for (let k = 0; k < half; k++) {
          const a = g+k, b = a+half, t = k*stride;
          const x = re[b]*cos[t] - im[b]*sin[t], y = re[b]*sin[t] + im[b]*cos[t];
          re[b] = re[a]-x; im[b] = im[a]-y; re[a] += x; im[a] += y;
        }
      }
    }
  }
  for (let k = 0; k < power.length; k++) {
    const j = k % 64;
    let x = re[j], y = im[j];
    for (let r = 1; r < 5; r++) {
      const i = 64*r + j, t = r*k % N;
      x += re[i]*cos[t] - im[i]*sin[t]; y += re[i]*sin[t] + im[i]*cos[t];
    }
    power[k] = x*x + y*y;
  }
}

/** Contiguous [1,64,T] features for a single 16 kHz mono float PCM window. */
export function logMel(pcm: Float32Array): { data: Float32Array; frames: number } {
  const frames = Math.max(0, Math.floor((pcm.length - N) / HOP) + 1);
  const data = new Float32Array(MELS * frames);
  const re = new Float64Array(N), im = new Float64Array(N), power = new Float64Array(1 + N/2);
  for (let t = 0; t < frames; t++) {
    powerSpectrum(pcm, t * HOP, re, im, power);
    for (let m = 0; m < MELS; m++) {
      const {start, weights} = filters[m];
      let s = 0;
      for (let i = 0; i < weights.length; i++) s += power[start+i] * weights[i];
      data[m*frames + t] = Math.log(Math.max(1e-9, Math.min(1e9, s)));
    }
  }
  return {data, frames};
}

/** Crop context logits BEFORE CTC collapse. Carry the previous label and
 * unfinished word over seams; decoding each chunk into text separately can
 * duplicate words and drop doubled letters. Times are CTC emission bounds,
 * not forced alignments. */
export class GigaCtcDecoder {
  private previous = BLANK;
  private words: GigaWord[] = [];
  private word?: GigaWord;
  private nextCore = 0;

  accept(logProbs: Float32Array, chunk: GigaChunk) {
    const {start, end, coreStart, coreEnd} = chunk;
    const frames = Math.floor((end-start-N)/HOP) + 1;
    const steps = Math.ceil(frames/4);
    if (logProbs.length !== steps*CLASSES) throw new Error('Unexpected GigaAM v3 CTC output shape');
    if (coreStart !== this.nextCore) throw new Error('Non-contiguous GigaAM chunks');
    this.nextCore = coreEnd;
    for (let t = 0; t < steps; t++) {
      const sample = start + t * STEP;
      if (sample < coreStart || sample >= coreEnd) continue;
      const offset = t*CLASSES;
      let id = 0;
      for (let j = 1; j < CLASSES; j++) if (logProbs[offset+j] > logProbs[offset+id]) id = j;
      if (id === 0) this.flushWord();
      else if (id !== BLANK) {
        this.word ??= {text:'', start:sample/SR, end:sample/SR};
        if (id !== this.previous) this.word.text += alphabet[id];
        this.word.end = Math.min(sample + STEP, coreEnd)/SR;
      }
      this.previous = id;
    }
  }

  private flushWord() {
    if (this.word) this.words.push(this.word);
    this.word = undefined;
  }

  finish(): GigaWord[] { this.flushWord(); return this.words; }
}
