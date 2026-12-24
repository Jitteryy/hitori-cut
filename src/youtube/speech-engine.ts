import type * as Ort from 'onnxruntime-web/wasm';
import type { Line } from './contracts';
import { ACCENT_MAX, accentInput, accentuate, finished, placeAccent, readDictionary, splitClause, splitSentences, tokenize, wordsToLookUp, type Dictionary, type Tokens } from './speech-text';
import { readable } from './speech-words';

export const RATE = 24_000;
/** Voice M of the model, a little faster than it was taught: like that it sounds awake. */
const VOICE = 1, MANNER: Record<Line['style'], { speed: number; range: number }> = { calm: { speed: 1.12, range: 1.25 }, lively: { speed: 1.14, range: 1.5 } };
const MOST_TOKENS = 500;
/** Every phrase leaves with this loudness (BS.1770) and with peaks under this level, so the mix can use one gain for all of them. */
export const LOUDNESS = -16, PEAK = .85;

/* ---- the sound of one phrase ---- */

/** One second-order filter over a copy of the sound. */
function biquad(x: Float32Array, [b0, b1, b2, a1, a2]: readonly number[]): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
/** The two filters of BS.1770 for any sample rate. */
function weighted(x: Float32Array, rate: number): Float32Array {
  const shelf = () => { const g = 10 ** (3.999843853973347 / 40), w = 2 * Math.PI * 1681.974450955533 / rate, a = Math.sin(w) / (2 * .7071752369554196), c = Math.cos(w), r = 2 * Math.sqrt(g) * a, d = g + 1 - (g - 1) * c + r; return [g * (g + 1 + (g - 1) * c + r) / d, -2 * g * (g - 1 + (g + 1) * c) / d, g * (g + 1 + (g - 1) * c - r) / d, 2 * (g - 1 - (g + 1) * c) / d, (g + 1 - (g - 1) * c - r) / d]; };
  const pass = () => { const w = 2 * Math.PI * 38.13547087602444 / rate, a = Math.sin(w) / (2 * .5003270373238773), c = Math.cos(w), d = 1 + a; return [(1 + c) / 2 / d, -(1 + c) / d, (1 + c) / 2 / d, -2 * c / d, (1 - a) / d]; };
  return biquad(biquad(x, shelf()), pass());
}
/** Loudness of one channel in LUFS. Pauses do not count. */
export function loudnessOf(x: Float32Array, rate: number): number {
  const y = weighted(x, rate), block = Math.min(y.length, Math.round(.4 * rate)), step = Math.max(1, Math.round(.1 * rate)), powers: number[] = [];
  for (let from = 0; from + block <= y.length; from += step) { let sum = 0; for (let i = from; i < from + block; i++) sum += y[i] * y[i]; powers.push(sum / block); }
  const level = (p: number) => -.691 + 10 * Math.log10(p), mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length, heard = powers.filter(p => level(p) > -70);
  if (!heard.length) return -Infinity;
  const gate = level(mean(heard)) - 10;
  return level(mean(heard.filter(p => level(p) >= gate)));
}
const STEP = .005, AIR = .025;
/** Cuts the silence at both ends off. The softest consonants at the edges stay. */
export function trimSilence(x: Float32Array, rate: number): Float32Array {
  const size = Math.round(STEP * rate), levels: number[] = [];
  for (let from = 0; from < x.length; from += size) { let sum = 0; const end = Math.min(x.length, from + size); for (let i = from; i < end; i++) sum += x[i] * x[i]; levels.push(Math.sqrt(sum / (end - from))); }
  const floor = Math.max(...levels, 0) * .012, first = levels.findIndex(v => v > floor);
  if (first < 0) return new Float32Array();
  let last = levels.length - 1; while (levels[last] <= floor) last--;
  const air = Math.round(AIR * rate), out = x.slice(Math.max(0, first * size - air), Math.min(x.length, (last + 1) * size + air)), fade = Math.min(Math.round(.008 * rate), out.length >> 1);
  for (let i = 0; i < fade; i++) { const v = i / fade; out[i] *= v; out[out.length - 1 - i] *= v; }
  return out;
}
/** Brings a phrase to the common loudness. Loud vowels are held back smoothly instead of being cut. */
export function level(x: Float32Array, rate: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(x), now = loudnessOf(x, rate);
  if (!Number.isFinite(now)) return out;
  let gain = 10 ** ((LOUDNESS - now) / 20);
  // Holding the peaks back makes the phrase a little softer, so the gain is corrected once.
  for (let round = 0; round < 3; round++) {
    limit(x, out, gain, rate);
    const off = LOUDNESS - loudnessOf(out, rate);
    if (Math.abs(off) < .1) break;
    gain *= 10 ** (off / 20);
  }
  return out;
}
function limit(x: Float32Array, out: Float32Array, gain: number, rate: number): void {
  const ahead = Math.round(.004 * rate), back = Math.exp(-1 / (.06 * rate)), need = new Float32Array(x.length);
  // The least gain of the next milliseconds, reached before the peak and left slowly after it.
  let hold = 1;
  for (let i = x.length - 1; i >= 0; i--) { const v = Math.min(1, PEAK / Math.max(1e-9, Math.abs(x[i] * gain))); hold = Math.min(v, hold + (1 - hold) / ahead); need[i] = hold; }
  let g = need[0] ?? 1;
  for (let i = 0; i < x.length; i++) { g = Math.min(need[i], 1 - (1 - g) * back); out[i] = x[i] * gain * g; }
}

/* ---- the model ---- */

export type VoiceFiles = { model: Uint8Array; /** Unpacked stress dictionary. */ dictionary: string; /** Asked for only when a word is in no dictionary. */ accent: () => Promise<Uint8Array> };
export type Voice = { say(text: string, style: Line['style']): Promise<Float32Array<ArrayBuffer> | null>; tokens(text: string): Promise<Tokens[]>; release(): Promise<void> };
/** Sentences of a phrase as clean words. */
const sentencesOf = (text: string): string[] => splitSentences(finished(text)).flatMap(s => splitSentences(readable(s)));

/** `texts` are all phrases that will be said: only their words are taken out of the dictionary. */
export async function createVoice(ort: typeof Ort, files: VoiceFiles, texts: readonly string[]): Promise<Voice> {
  const options = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' } as const;
  const dictionary: Dictionary = readDictionary(files.dictionary, new Set(texts.flatMap(sentencesOf).flatMap(s => [...wordsToLookUp(s)])));
  const session = await ort.InferenceSession.create(files.model, options), guessed = new Map<string, string | null>();
  let accent: Promise<Ort.InferenceSession> | undefined;
  const whole = (values: readonly number[]) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, values.length]), one = (value: number) => new ort.Tensor('float32', Float32Array.of(value), [1]);
  const guess = async (word: string): Promise<string | null> => {
    if (guessed.has(word)) return guessed.get(word)!;
    let found: string | null = null;
    if (word.length <= ACCENT_MAX) {
      accent ??= files.accent().then(bytes => ort.InferenceSession.create(bytes, options));
      const ids = accentInput(word), answer = await (await accent).run({ input_ids: whole(ids), attention_mask: whole(ids.map(() => 1)), token_type_ids: whole(ids.map(() => 0)) });
      found = placeAccent(word, answer.logits.data as Float32Array);
    }
    guessed.set(word, found);
    return found;
  };
  const read = async (sentence: string): Promise<Tokens[]> => {
    const tokens = tokenize(await accentuate(sentence, dictionary, guess));
    if (!tokens) return [];
    if (tokens.ids.length <= MOST_TOKENS) return [tokens];
    const out: Tokens[] = [];
    for (const part of splitClause(sentence)) out.push(...await read(part));
    return out;
  };
  const tokens = async (text: string) => { const out: Tokens[] = []; for (const s of sentencesOf(text)) out.push(...await read(s)); return out; };
  return {
    tokens,
    async say(text, style) {
      const { speed, range } = MANNER[style], parts: Float32Array[] = [];
      for (const { ids, stress } of await tokens(text)) {
        const { audio } = await session.run({ tokens: whole(ids), stress: whole(stress), voice: new ort.Tensor('int64', BigInt64Array.of(BigInt(VOICE)), [1]), speed: one(speed), pitch_shift: one(0), pitch_range: one(range) }, ['audio']);
        parts.push((audio.data as Float32Array).slice()); audio.dispose();
      }
      const joined = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
      parts.reduce((at, p) => { joined.set(p, at); return at + p.length; }, 0);
      const heard = trimSilence(joined, RATE);
      return heard.length ? level(heard, RATE) : null;
    },
    async release() { await session.release(); await (await accent)?.release(); },
  };
}
