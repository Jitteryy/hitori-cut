import { LostProblem, type Line, type Spoken, type Word } from './contracts';
import side from './narrator-ids.json';

/**
 * The recorded narrator. Every saying of bragger.ts was spoken beforehand by a lively voice, chosen out of several takes and brought to one
 * loudness, so a film needs neither the model nor time for it. The sounds lie in public/narrator, one Opus stream after another in files of
 * about a megabyte; a stream is cut out by its bytes and decoded alone, so its first sample is exactly where it was put.
 * Made by scripts/build-narrator.py.
 */
export const RATE = 48_000;
type Entry = readonly [/** Of the marked text. */ hash: string, file: number, at: number, bytes: number, samples: number, /** Begin and length of every word, in hundredths of a second. */ words: readonly number[]];
export type NarratorPack = { files: readonly { name: string; size: number }[]; lines: Readonly<Record<string, Entry>> };

/** Sayings that never came out right. A film without them has one voice from the beginning to the end. */
export const LEFT_OUT: ReadonlySet<string> = new Set(side.left);
const counted: Readonly<Record<string, readonly number[]>> = side.counted;
/** Whether a saying of the bragger can be heard in the recorded voice. `total`: the number of kills, for the sayings that name it. */
export const isRecorded = (id: string, total = 0): boolean => !LEFT_OUT.has(id) && (counted[id]?.includes(total) ?? true);

/** Two halves of 32 bits: enough to tell some hundred phrases and everything a person may type apart. */
export function hashOf(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0');
}
/** The words of a phrase as they are written, with the punctuation that belongs to them. A lone dash is not a word. */
export const wordsOf = (text: string): string[] => text.replaceAll('+', '').split(/\s+/).filter(w => /[а-яёa-z0-9]/i.test(w));
/** The times of a recorded phrase next to its words. */
export const timesOf = (text: string, times: readonly number[]): Word[] => wordsOf(text).map((word, i) => ({ word, from: times[i * 2] / 100, to: (times[i * 2] + times[i * 2 + 1]) / 100 }));

export type NarratorParts = {
  pack(): Promise<NarratorPack>;
  /** One file of the pack. `moved` is called whenever a part of it has come. */
  load(name: string, signal: AbortSignal, moved: () => void): Promise<ArrayBuffer>;
  /** One Ogg Opus stream as 48 kHz mono. */
  decode(bytes: ArrayBuffer): Promise<Float32Array>;
  wait(ms: number): Promise<void>;
};
/** How many files come down at once, and how long to wait before asking again. */
const AT_ONCE = 3, AGAIN = [1000, 4000];
/** A file of which nothing has come for so long will not come: a slow connection still brings a part now and then. */
const SILENCE = 20_000;
let ear: BaseAudioContext | undefined;
const parts: NarratorParts = {
  pack: async () => (await import('./narrator-pack.json')).default as unknown as NarratorPack,
  // The name of a file changes with its content, so the copy the browser keeps is always the right one.
  load: async (name, signal, moved) => {
    const response = await fetch(new URL(`narrator/${name}`, document.baseURI), { signal, cache: 'force-cache' }), reader = response.body?.getReader(), came: Uint8Array<ArrayBuffer>[] = [];
    if (!response.ok || !reader) throw new Error(`HTTP ${response.status}`);
    for (let part = await reader.read(); !part.done; part = await reader.read()) { moved(); came.push(part.value); }
    return new Blob(came).arrayBuffer();
  },
  decode: async bytes => (await (ear ??= new OfflineAudioContext(1, 1, RATE)).decodeAudioData(bytes)).getChannelData(0),
  wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
};

/**
 * The phrases of these lines that are recorded, by the id of the line. A line counts as recorded only when its text is the recorded one to the
 * letter: words the person has changed must be heard changed. Throws when a file does not come down; a phrase that cannot be decoded is left out.
 */
export async function recorded(lines: readonly Line[], signal: AbortSignal, onProgress: (share: number, found: number) => void = () => {}, { pack, load, decode, wait } = parts): Promise<Map<string, Spoken>> {
  const { files, lines: all } = await pack().catch(() => { throw new LostProblem('Голос не загрузился. Проверь интернет, обнови страницу и попробуй ещё раз.'); }), known = new Map(Object.values(all).map(e => [e[0], e])), out = new Map<string, Spoken>();
  signal.throwIfAborted();
  const wanted = new Map<number, { line: Line; entry: Entry }[]>();
  for (const line of lines) {
    const entry = known.get(hashOf(line.spoken));
    if (entry) wanted.set(entry[1], [...wanted.get(entry[1]) ?? [], { line, entry }]);
  }
  const total = [...wanted.values()].reduce((sum, w) => sum + w.length, 0), queue = [...wanted], stop = new AbortController(), either = AbortSignal.any([signal, stop.signal]);
  let done = 0;
  const get = async ({ name, size }: NarratorPack['files'][number]): Promise<ArrayBuffer> => {
    for (let round = 0; ; round++) {
      const silent = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
      const moved = () => { clearTimeout(timer); timer = setTimeout(() => silent.abort(new Error('файл завис')), SILENCE); };
      try {
        moved(); const bytes = await load(name, AbortSignal.any([either, silent.signal]), moved);
        if (bytes.byteLength !== size) throw new Error('файл пришёл не полностью');
        return bytes;
      } catch (error) {
        either.throwIfAborted();
        if (round >= AGAIN.length) throw new LostProblem(`Голос не загрузился. Проверь интернет и попробуй ещё раз. (${error instanceof Error ? error.message : String(error)})`);
        await wait(AGAIN[round]); either.throwIfAborted();
      } finally { clearTimeout(timer); }
    }
  };
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const bytes = await get(files[next[0]]);
      for (const { line, entry: [, , at, count, samples, times] } of next[1]) {
        const sound = await decode(bytes.slice(at, at + count)).catch(() => null);
        either.throwIfAborted();
        // The decoder may give a few samples more or less at the end; the phrase is as long as it was made.
        if (sound && Math.abs(sound.length - samples) < RATE / 20) { const pcm = new Float32Array(samples); pcm.set(sound.subarray(0, samples)); out.set(line.id, { id: line.id, pcm, rate: RATE, words: timesOf(line.spoken, times) }); }
        onProgress(++done / total, total);
      }
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, work)); }
  catch (error) { stop.abort(); throw error; }
  return out;
}
