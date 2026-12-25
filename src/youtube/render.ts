import { loadGuns } from '../auto/sound/reel-sound';
import { chooseEncoder } from '../native-video-quality';
import { LostProblem, RoomProblem, StoryProblem, type Progress, type Rendered, type RenderFiles, type YouTubeProject } from './contracts';
import { AUDIO_BITRATE, bitrateOf, sizeOf } from './film';
import { RATE } from './mix';
import type { FilmJob, FilmMessage } from './render.worker';
import { pack } from './sound';
import { lengthOf } from './timeline';

const abortError = () => new DOMException('Сборка видео остановлена.', 'AbortError');
/** Does not wait for work that nobody needs any more. */
function orStopped<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(abortError());
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
const COMPUTER = 'Открой сайт в обычном Chrome или Edge на компьютере и попробуй ещё раз.';

/** What is missing in this browser, in words for the person, or null. Worth asking before the long preparations. */
export async function filmTrouble(project: Pick<YouTubeProject, 'width' | 'height' | 'fps'>): Promise<string | null> {
  if ([typeof Worker, typeof OffscreenCanvas, typeof VideoDecoder, typeof VideoEncoder].includes('undefined')) return `Этот браузер не умеет собирать видео. ${COMPUTER}`;
  const { canEncodeAudio, Quality } = await import('mediabunny');
  if (typeof AudioEncoder === 'undefined' || !await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, quality: new Quality({ bitrate: AUDIO_BITRATE }) })) return `Этот браузер не умеет записывать звук для MP4: так бывает в Firefox и в урезанных сборках Chromium. ${COMPUTER}`;
  if (!await chooseEncoder(project.width, project.height, bitrateOf(project), project.fps, promise => promise)) return `Этот браузер не умеет записывать видео H.264 такого размера. Выбери 720p, а если не поможет: ${COMPUTER[0].toLowerCase()}${COMPUTER.slice(1)}`;
  return null;
}

/* The finished video lies in the browser's own disk space, not in the memory. A lock with its name says that a living page still needs it. */
const FOLDER = 'youtube-video', LOCK = 'hitori-cut-video:', holds = new Map<string, () => void>();
export const folder = async (): Promise<FileSystemDirectoryHandle> => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true });
const hold = (name: string) => { void navigator.locks?.request(LOCK + name, () => new Promise<void>(release => holds.set(name, release))).catch(() => {}); };
/** The finished video lies somewhere else by now, and the page shows it from there. */
export const letGo = (file: Blob): void => { if (file instanceof File && holds.has(file.name)) void forget(file.name); };
async function forget(name: string): Promise<void> {
  holds.get(name)?.(); holds.delete(name);
  // A stopped worker lets go of its file a moment later.
  for (const wait of [0, 60, 250, 1000]) {
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    try { await (await folder()).removeEntry(name); return; } catch (error) { if ((error as DOMException).name === 'NotFoundError') return; }
  }
}
/** Removes videos that no open page needs any more: after a crash, a closed tab or a stopped job. */
export async function cleanOldFilms(): Promise<void> {
  try {
    if (!navigator.locks) return;
    const place = await folder(), { held = [], pending = [] } = await navigator.locks.query(), needed = new Set([...held, ...pending].map(lock => lock.name));
    const names: string[] = [];
    for await (const name of (place as unknown as { keys(): AsyncIterable<string> }).keys()) if (!needed.has(LOCK + name) && !holds.has(name)) names.push(name);
    for (const name of names) await place.removeEntry(name).catch(() => {});
  } catch { /* No such storage in this browser: then nothing is lying there. */ }
}
/** Without disk space of its own a video is gathered from pieces in the memory, which only a shorter one survives. */
const IN_MEMORY = 700_000_000;
async function newFile(need: number): Promise<FileSystemFileHandle | null> {
  let room = Infinity;
  try {
    const { quota = Infinity, usage = 0 } = await navigator.storage.estimate(); room = quota - usage;
    if (room > need) {
      const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`, handle = await (await folder()).getFileHandle(name, { create: true });
      hold(name); return handle;
    }
  } catch { /* A private window or an old browser. */ }
  if (need > IN_MEMORY) throw new (room < need ? RoomProblem : StoryProblem)(`${room < need ? 'На диске мало места' : 'Браузер не даёт место на диске'}: для такого видео нужно около ${(need / 1e9).toFixed(1).replace('.', ',')} ГБ. ${room < need ? 'Освободи место' : 'Открой сайт в обычном окне'} или выбери 720p.`);
  return null;
}
const FULL = 'На диске кончилось место. Освободи его или выбери 720p и собери видео ещё раз.';

/**
 * Makes one MP4 from the original files. Works in its own thread, so the page stays quick and stopping is immediate.
 * The file can be read until the page is closed or lets go of it.
 */
export async function renderYouTube(project: YouTubeProject, files: RenderFiles, { signal, onProgress }: { signal: AbortSignal; onProgress: Progress }): Promise<Rendered> {
  const check = () => { if (signal.aborted) throw abortError(); };
  check();
  // A browser that has just been started may need seconds to look up its codecs.
  onProgress(0, 'Проверяю, что умеет браузер');
  const trouble = await orStopped(signal, filmTrouble(project));
  if (trouble) throw new StoryProblem(trouble);
  const guns = files.fire && await orStopped(signal, loadGuns().catch((error: Error) => { throw new LostProblem(error.message); }));
  await orStopped(signal, cleanOldFilms());
  const handle = await newFile(sizeOf(project, lengthOf(project)));
  // Otherwise the screen goes dark in the middle of a long job and the laptop falls asleep.
  const awake = await navigator.wakeLock?.request('screen').catch(() => undefined);
  try {
    check();
    const { seconds, file } = await work({ project, files: { recordings: [...files.recordings], speech: pack(files.speech), music: files.music, more: files.more, ...(guns ? { fire: { ...files.fire!, guns } } : {}) }, handle }, signal, onProgress);
    const done = file ?? await handle!.getFile();
    check();
    if (!done.size) throw new Error('Файл получился пустым. Попробуй ещё раз.');
    // In the memory after all: the prepared file is not needed.
    if (file && handle) void forget(handle.name);
    onProgress(1, 'Видео готово');
    return { file: done, seconds, width: project.width, height: project.height, fps: project.fps };
  } catch (error) { if (handle) void forget(handle.name); throw error; } finally { void awake?.release().catch(() => {}); }
}

function work(job: FilmJob, signal: AbortSignal, onProgress: Progress): Promise<{ seconds: number; file: Blob | null }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
    let quiet = 0, heard = false;
    const finish = (run: () => void) => { clearInterval(watch); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(abortError()));
    // A codec can hang without an error. Counted in steps, so a laptop that slept for an hour is not taken for one.
    const watch = setInterval(() => { if (++quiet > 18) finish(() => reject(new Error('Видеокодек перестал отвечать. Закрой лишние вкладки и попробуй ещё раз.'))); }, 5000);
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<FilmMessage>) => {
      quiet = 0; heard = true;
      if (data.type === 'progress') onProgress(data.share, data.note);
      else if (data.type === 'done') finish(() => resolve(data));
      else finish(() => reject(data.full ? new RoomProblem(FULL) : new (data.known ? StoryProblem : Error)(data.text)));
    };
    // The browser tells of a script it could not fetch without a word.
    worker.onerror = event => { console.warn('Сборка видео:', event.message); finish(() => reject(event.message || heard ? new Error('Сборка видео сломалась. Обнови страницу и попробуй ещё раз.') : new LostProblem('Не загрузилась часть сайта, которая собирает видео. Проверь интернет и обнови страницу.'))); };
    worker.postMessage(job);
  });
}
