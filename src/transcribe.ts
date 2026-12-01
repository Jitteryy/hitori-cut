import type { SubtitleWord } from './subtitles';

const RATE = 16_000;
const CHUNK = RATE; // One acknowledged second at a time; never queue the entire file.
const MODEL = 'models/vosk-small-ru-0.22.tar.gz';

type Reply = {result?: {result?: {word: string; start: number; end: number}[]}};

/** Word times are recognizer alignments in seconds relative to the ORIGINAL voice file. */
export async function transcribeVoice(file: File, signal: AbortSignal, progress: (message: string) => void): Promise<SubtitleWord[]> {
  signal.throwIfAborted();
  const abort = new DOMException('Распознавание отменено.', 'AbortError');
  // Keep one pending operation, including during browser decoding (which has no abort API).
  let pending: ((reply: Reply) => void) | undefined;
  let rejectPending: ((reason: unknown) => void) | undefined;
  let fatal: Error | undefined;
  function fail(error: Error) { fatal ??= error; rejectPending?.(fatal); }
  function wait<T>(operation: Promise<T>): Promise<T> {
    if (fatal) return Promise.reject(fatal);
    return new Promise<T>((resolve, reject) => {
      rejectPending = reject;
      operation.then(resolve, reject);
    }).finally(() => { rejectPending = undefined; });
  }
  const stop = () => fail(abort);
  signal.addEventListener('abort', stop, {once: true});
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    progress('Декодирование аудио…');
    const context = new OfflineAudioContext(1, 1, RATE);
    const bytes = await wait(file.arrayBuffer());
    const audio = await wait(context.decodeAudioData(bytes)); // resampled to RATE; retains channels
    if (audio.duration > 3600) throw new Error('Для субтитров выберите аудио не длиннее часа.');
    const channels = Array.from({length: audio.numberOfChannels}, (_, i) => audio.getChannelData(i));
    progress('Загрузка локальной русской модели…');
    const { Model } = await wait(import('vosk-browser'));
    const url = new URL(import.meta.env.BASE_URL + MODEL, location.href).href;
    const model = new Model(url, -1);
    // Pinned vosk-browser 0.0.8 exposes only an asynchronous terminate *message*;
    // before load it calls delete on an uninitialized model. Hard-stop its worker on
    // all exits, including startup failure/abort, and surface native worker crashes.
    worker = (model as unknown as {worker: Worker}).worker;
    worker.addEventListener('error', event => fail(new Error(event.message || 'Ошибка локального распознавания.')));
    worker.addEventListener('messageerror', () => fail(new Error('Не удалось прочитать результат распознавания.')));
    const onError = (e: Event) => fail(new Error((e as CustomEvent).detail?.error || 'Ошибка русской модели.'));
    model.addEventListener('error', onError);
    timer = setTimeout(() => fail(new Error('Истекло время загрузки русской модели.')), 180_000);
    await wait(new Promise<void>((resolve, reject) => model.addEventListener('load', () => model.ready ? resolve() : reject(new Error('Русская модель недоступна.')), {once: true})));
    clearTimeout(timer);
    const rec = new model.KaldiRecognizer(RATE);
    rec.addEventListener('error', onError);
    rec.setWords(true);
    const words: SubtitleWord[] = [];
    const onReply = (event: Event) => pending?.((event as CustomEvent<Reply>).detail);
    rec.addEventListener('result', onReply);
    rec.addEventListener('partialresult', onReply);
    async function process(send: () => void) {
      timer = setTimeout(() => fail(new Error('Распознавание не отвечает.')), 90_000);
      const reply = await wait(new Promise<Reply>((resolve) => {
        pending = resolve;
        send();
      }));
      clearTimeout(timer);
      pending = undefined;
      // Partial hypotheses have no reliable boundaries. Only accept Vosk word records.
      for (const w of reply.result?.result ?? []) {
        if (typeof w.word === 'string' && w.word.length > 0 && w.word.length <= 96 && !/[\s\x00-\x1f]/u.test(w.word)
            && Number.isFinite(w.start) && Number.isFinite(w.end) && w.start >= (words.at(-1)?.end ?? 0)
            && w.end > w.start && w.end <= 3601) {
          words.push({text: w.word, start: w.start, end: w.end});
          if (words.length > 6000) throw new Error('Слишком много слов. Выберите более короткую запись.');
        }
      }
    }
    let last = -1;
    for (let start = 0; start < audio.length; start += CHUNK) {
      signal.throwIfAborted();
      const percent = Math.floor(100 * start / audio.length);
      if (percent !== last) { progress(`Распознавание речи: ${percent}%`); last = percent; }
      const mono = new Float32Array(Math.min(CHUNK, audio.length - start));
      for (const samples of channels) {
        for (let i = 0; i < mono.length; i++) mono[i] += samples[start + i] / channels.length;
      }
      await process(() => rec.acceptWaveformFloat(mono, RATE));
    }
    // This is a separate, acknowledged request: it cannot race the last regular chunk.
    await process(() => rec.retrieveFinalResult());
    signal.throwIfAborted();
    progress('Распознавание завершено.');
    return words;
  } finally {
    clearTimeout(timer);
    worker?.terminate();
    signal.removeEventListener('abort', stop);
  }
}
