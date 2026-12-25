import type { Line, Spoken, Word } from './contracts';
import side from './narrator-ids.json';

/**
 * The recorded narrator. Every saying of bragger.ts was spoken beforehand by a lively voice, chosen out of several takes and brought to one
 * loudness, so a film needs neither the model nor time for it. The sounds lie in public/narrator, one Opus stream after another in files of
 * about a megabyte; a stream is asked for and decoded alone, so its first sample is exactly where it was put and a film loads only what it says.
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
/** The letters of some words, to compare them without their punctuation. */
const letters = (words: readonly string[]): string => words.join(' ').toLowerCase().replace(/[^а-яёa-z0-9 ]/g, '');
/** The recorded phrase in which a line is heard: the line itself, or a longer one when it is only a few words of that. Words the person has changed belong to no other phrase. */
const behind = ({ spoken, cut }: Line): string => cut && letters(wordsOf(cut.of).slice(cut.from, cut.to)) === letters(wordsOf(spoken)) ? cut.of : spoken;
/** Seconds that stay around some words of a phrase, but never more than half of the pause there, and how long both ends take. */
const AROUND = { before: .05, after: .09, into: .004, out: .03 };
/** Some words of a recorded phrase as a phrase of their own, taken out in the pauses beside them. */
export function wordsIn(pcm: Float32Array, times: readonly number[], from: number, to: number): { pcm: Float32Array<ArrayBuffer>; words: number[] } {
  const start = (i: number) => times[i * 2] / 100, end = (i: number) => (times[i * 2] + times[i * 2 + 1]) / 100, last = times.length / 2;
  const a = from ? Math.max(start(from) - AROUND.before, (end(from - 1) + start(from)) / 2) : 0, b = to < last ? Math.min(end(to - 1) + AROUND.after, (end(to - 1) + start(to)) / 2) : pcm.length / RATE;
  const out = new Float32Array(pcm.subarray(Math.round(a * RATE), Math.round(b * RATE))), into = AROUND.into * RATE, away = AROUND.out * RATE;
  if (from) for (let i = 0; i < Math.min(into, out.length); i++) out[i] *= i / into;
  if (to < last) for (let i = 0; i < Math.min(away, out.length); i++) out[out.length - 1 - i] *= i / away;
  return { pcm: out, words: times.slice(from * 2, to * 2).map((t, i) => i % 2 ? t : t - a * 100) };
}
/** The times of a recorded phrase next to its words. */
export const timesOf = (text: string, times: readonly number[]): Word[] => wordsOf(text).map((word, i) => ({ word, from: times[i * 2] / 100, to: (times[i * 2] + times[i * 2 + 1]) / 100 }));

export type NarratorParts = {
  pack(): Promise<NarratorPack>;
  /** These bytes of one file of the pack, or the whole file from a server that does not cut. */
  load(name: string, signal: AbortSignal, from: number, to: number): Promise<ArrayBuffer>;
  /** One Ogg Opus stream as 48 kHz mono. */
  decode(bytes: ArrayBuffer): Promise<Float32Array>;
  wait(ms: number): Promise<void>;
};
/** How many files are open at once, how long to wait before asking again, and how many unneeded bytes between two phrases are cheaper than one more question. */
const AT_ONCE = 6, AGAIN = [1000, 4000], BETWEEN = 40_000;
let ear: BaseAudioContext | undefined;
const parts: NarratorParts = {
  pack: async () => (await import('./narrator-pack.json')).default as unknown as NarratorPack,
  // The name of a file changes with its content, so the copy the browser keeps is always the right one.
  load: async (name, signal, from, to) => { const response = await fetch(new URL(`narrator/${name}`, document.baseURI), { signal, cache: 'force-cache', headers: { Range: `bytes=${from}-${to - 1}` } }); if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.arrayBuffer(); },
  decode: async bytes => (await (ear ??= new OfflineAudioContext(1, 1, RATE)).decodeAudioData(bytes)).getChannelData(0),
  wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
};

/**
 * The phrases of these lines that are recorded, by the id of the line. A line counts as recorded only when its text is the recorded one to the
 * letter: words the person has changed must be heard changed. Throws when a file does not come down; a phrase that cannot be decoded is left out.
 */
export async function recorded(lines: readonly Line[], signal: AbortSignal, onProgress: (share: number, found: number) => void = () => {}, { pack, load, decode, wait } = parts): Promise<Map<string, Spoken>> {
  const { files, lines: all } = await pack().catch(() => { throw new Error('Голос не загрузился. Проверь интернет, обнови страницу и попробуй ещё раз.'); }), known = new Map(Object.values(all).map(e => [e[0], e])), out = new Map<string, Spoken>();
  signal.throwIfAborted();
  const wanted = new Map<number, { line: Line; entry: Entry }[]>();
  for (const line of lines) {
    const entry = known.get(hashOf(behind(line)));
    if (entry) wanted.set(entry[1], [...wanted.get(entry[1]) ?? [], { line, entry }]);
  }
  const total = [...wanted.values()].reduce((sum, w) => sum + w.length, 0), queue = [...wanted], stop = new AbortController(), either = AbortSignal.any([signal, stop.signal]);
  let done = 0;
  const get = async ({ name, size }: NarratorPack['files'][number], from: number, to: number): Promise<ArrayBuffer> => {
    for (let round = 0; ; round++) {
      try {
        const bytes = await load(name, either, from, to);
        if (bytes.byteLength !== to - from && bytes.byteLength !== size) throw new Error('файл пришёл не полностью');
        return bytes;
      } catch (error) {
        either.throwIfAborted();
        if (round >= AGAIN.length) throw new Error(`Голос не загрузился. Проверь интернет и попробуй ещё раз. (${error instanceof Error ? error.message : String(error)})`);
        await wait(AGAIN[round]); either.throwIfAborted();
      }
    }
  };
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const file = files[next[0]];
      let bytes = new ArrayBuffer(0), from = 0;
      const rest = next[1].sort((a, b) => a.entry[2] - b.entry[2]);
      for (const [i, { line, entry: [, , at, count, samples, times] }] of rest.entries()) {
        if (at + count > from + bytes.byteLength) {
          // Neighbours come together.
          let to = at + count; for (const { entry } of rest.slice(i + 1)) if (entry[2] - to <= BETWEEN) to = Math.max(to, entry[2] + entry[3]); else break;
          bytes = await get(file, at, to); from = bytes.byteLength === file.size ? 0 : at;
        }
        const sound = await decode(bytes.slice(at - from, at - from + count)).catch(() => null);
        either.throwIfAborted();
        // The decoder may give a few samples more or less at the end; the phrase is as long as it was made.
        if (sound && Math.abs(sound.length - samples) < RATE / 20) {
          const whole = new Float32Array(samples); whole.set(sound.subarray(0, samples));
          const { pcm, words } = behind(line) === line.spoken ? { pcm: whole, words: times } : wordsIn(whole, times, line.cut!.from, line.cut!.to);
          out.set(line.id, { id: line.id, pcm, rate: RATE, words: timesOf(line.spoken, words) });
        }
        onProgress(++done / total, total);
      }
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, work)); }
  catch (error) { stop.abort(); throw error; }
  return out;
}
