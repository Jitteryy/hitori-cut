import { LIMITS, StoryProblem, type Line, type Progress, type Spoken } from './contracts';
import { recorded } from './narrator';

export type VoiceMessage = { type: 'progress'; progress: number; note: string } | { type: 'spoken'; spoken: Spoken } | { type: 'done' } | { type: 'problem'; text: string };
/** A phrase takes a fraction of a second; only a broken connection is silent for longer than this. */
const SILENT = 90_000;
const abortError = () => new DOMException('Озвучка остановлена.', 'AbortError');

/** A phrase the voice can read at all, not longer than the limit. Stress marks do not count. */
export function checkLines(lines: readonly Line[]): Line[] {
  const long = lines.findIndex(l => l.spoken.replaceAll('+', '').length > LIMITS.phrase);
  if (long >= 0) throw new StoryProblem(`Фраза ${long + 1} слишком длинная: ${lines[long].spoken.replaceAll('+', '').length} знаков. Сократи её до ${LIMITS.phrase} или раздели на две.`);
  return lines.filter(l => /[а-яёa-z0-9]/i.test(l.spoken));
}

/** The share of the bar for the recorded phrases when some others have to be made as well: those take much longer. */
const TAKEN = .15;
/** What the person reads while phrases outside of the recordings are made. */
export const otherVoice = (count: number, all: number): string => count === all ? '' : ` (${count === 1 ? 'этой фразы' : 'этих фраз'} нет в записи, ${count === 1 ? 'её' : 'их'} читает запасной голос)`;

/**
 * The narrator. Phrases that were recorded beforehand come from the pack of the site, with the time of every word (narrator.ts). What is not
 * recorded, or was changed by the person, is spoken by the model as before; without such phrases the model is not even loaded.
 * All phrases come back equally loud (-16 LUFS) and without silence at the ends. A phrase without a single word is left out.
 */
export async function speak(lines: readonly Line[], signal: AbortSignal, onProgress: Progress): Promise<Spoken[]> {
  if (signal.aborted) throw abortError();
  const said = checkLines(lines);
  if (!said.length) return [];
  let taken: Map<string, Spoken>;
  try { taken = await recorded(said, signal, (share, found) => onProgress(share * (found === said.length ? 1 : TAKEN), 'Беру записанный голос')); }
  catch (error) { throw signal.aborted ? abortError() : error; }
  const rest = said.filter(l => !taken.has(l.id));
  if (!rest.length) { onProgress(1, 'Голос готов'); return said.flatMap(l => taken.get(l.id) ?? []); }
  const note = otherVoice(rest.length, said.length);
  for (const made of await synthesize(rest, signal, (progress, text) => onProgress(TAKEN + (1 - TAKEN) * progress, text + (progress < 1 ? note : '')))) taken.set(made.id, made);
  return said.flatMap(l => taken.get(l.id) ?? []);
}
/** The small model: everything happens in a thread of its own, on this device; stopping kills it at once. */
function synthesize(said: readonly Line[], signal: AbortSignal, onProgress: Progress): Promise<Spoken[]> {
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined' || typeof DecompressionStream === 'undefined') throw new StoryProblem('Этот браузер не умеет озвучивать текст. Открой сайт в свежем Chrome или Edge на компьютере или выключи голос.');
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' }), done: Spoken[] = [];
    let timer: ReturnType<typeof setTimeout>;
    const finish = (run: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(abortError()));
    const watch = () => { clearTimeout(timer); timer = setTimeout(() => finish(() => reject(new Error('Голос не отвечает. Проверь интернет и попробуй ещё раз.'))), SILENT); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<VoiceMessage>) => {
      watch();
      if (data.type === 'progress') onProgress(data.progress, data.note);
      else if (data.type === 'spoken') done.push(data.spoken);
      else if (data.type === 'done') finish(() => { onProgress(1, 'Голос готов'); resolve(done); });
      else finish(() => reject(new Error(data.text)));
    };
    worker.onerror = event => finish(() => reject(new Error(event.message || 'Голос не запустился. Обнови страницу и попробуй ещё раз.')));
    watch();
    worker.postMessage(said.map(({ id, spoken, style }) => ({ id, spoken, style })));
  });
}
