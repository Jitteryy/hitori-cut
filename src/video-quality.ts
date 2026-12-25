import type { FFmpeg, LogEvent, ProgressEvent } from '@ffmpeg/ffmpeg';

export type QualityFormat = 'original' | '1080p60';
export type VideoProbe = {
  width: number; height: number; sar: number; fps: number | null;
  duration: number; hasAudio: boolean; rotation: number;
};
type QualityOptions = { signal?: AbortSignal; onProgress?: (state: { progress: number; message: string }) => void };
type QualityResult = {
  file: File; width: number; height: number; fps: number; duration: number;
  sourceWidth: number; sourceHeight: number; sourceFps: number | null;
  upscaled: boolean; duplicatedFrames: boolean;
};
const MAX_BYTES = 250 * 1024 * 1024;
const OUTPUT_LIMIT = MAX_BYTES - 8 * 1024 * 1024;
const MAX_SECONDS = 301;
const MAX_WALL_MS = 30 * 60 * 1000;
const INPUT = '/quality-input/source';
const OUTPUT = '/quality.mp4';
const positive = (n: number) => Number.isFinite(n) && n > 0;

/** Read the INPUT section, never the synthetic null-muxer output stream. */
export function parseVideoProbe(log: string | readonly string[]): VideoProbe {
  const text = typeof log === 'string' ? log : log.join('\n');
  const input = text.slice(text.indexOf('Input #0,')).split(/(?:Output #\d+,|Stream mapping:)/)[0];
  if (!text.includes('Input #0,')) throw new Error('FFmpeg не смог прочитать параметры исходного видео.');
  const time = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(input);
  const duration = time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : NaN;
  if (!positive(duration) || !time || Number(time[2]) >= 60 || Number(time[3]) >= 60) throw new Error('Не удалось определить длительность видео.');
  // Attached pictures are not playable video; map the first actual video stream.
  const lines = input.split(/\r?\n/);
  const video = lines.find(line => /Stream #0:\d+.*?: Video:/.test(line) && !/\(attached pic\)/.test(line));
  const dimensions = video && /(?:^|[,\s])([1-9]\d*)x([1-9]\d*)(?=[\s,\[]|$)/.exec(video);
  if (!video || !dimensions) throw new Error('Не удалось определить размеры видеопотока.');
  const width = Number(dimensions[1]); const height = Number(dimensions[2]);
  const sarMatch = /\bSAR\s+([^\s\]]+)/.exec(video);
  let sar = 1;
  if (sarMatch) {
    const ratio = /^(\d+):(\d+)$/.exec(sarMatch[1]);
    sar = ratio ? Number(ratio[1]) / Number(ratio[2]) : NaN;
    if (!positive(sar)) throw new Error('Некорректное соотношение сторон пикселя (SAR).');
  }
  const fpsMatch = /(?:^|[,\s])(-?\d+(?:\.\d+)?(?:\/-?\d+(?:\.\d+)?)?)\s+fps\b/.exec(video);
  let fps: number | null = null;
  if (fpsMatch) {
    const [n, d] = fpsMatch[1].split('/').map(Number);
    fps = n / (d ?? 1);
    if (!positive(fps) || fps > 1000) throw new Error('Некорректная частота кадров исходного видео.');
  }
  const videoIndex = lines.indexOf(video);
  const following = lines.slice(videoIndex + 1).join('\n').split(/(?:^|\n)\s*Stream #/)[0];
  const rotationMatch = /rotation of\s+(-?\d+(?:\.\d+)?)\s+degrees|\brotate\s*:\s*(-?\d+(?:\.\d+)?)/.exec(following);
  const rotation = rotationMatch ? Number(rotationMatch[1] ?? rotationMatch[2]) : 0;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || !Number.isFinite(rotation) || rotation % 90 !== 0) throw new Error('Неподдерживаемая геометрия видео.');
  return { width, height, sar, fps, duration, rotation, hasAudio: /Stream #0:\d+.*?: Audio:/.test(input) };
}

/** Square pixels, full image/HUD preserved. Extreme panoramas are rejected, never cropped. */
export function getQualityDimensions(width: number, height: number, sar = 1, rotation = 0): { width: number; height: number } {
  if (![width, height, sar].every(positive) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || !Number.isFinite(rotation) || rotation % 90 !== 0) throw new Error('Некорректные размеры видео или SAR.');
  let aspect = width * sar / height;
  if (Math.abs(rotation % 180) === 90) aspect = 1 / aspect;
  if (!positive(aspect)) throw new Error('Некорректное соотношение сторон видео.');
  const long = 1080 * Math.max(aspect, 1 / aspect);
  if (long > 3840) throw new Error('Слишком вытянутое видео: длинная сторона 1080p превысит 3840 пикселей. Кадрирование не выполняется.');
  const even = Math.round(long / 2) * 2;
  return aspect >= 1 ? { width: even, height: 1080 } : { width: 1080, height: even };
}

/** Full source duration, not the editor's 20–30 second montage. No interpolation or cropping. */
export function buildQualityCommand(source: VideoProbe): string[] {
  if (!positive(source.duration) || source.duration > MAX_SECONDS) throw new Error('Допустима полная запись длительностью до 301 секунды.');
  if (source.fps !== null && (!positive(source.fps) || source.fps > 1000)) throw new Error('Некорректная частота кадров исходного видео.');
  const size = getQualityDimensions(source.width, source.height, source.sar, source.rotation);
  const duration = source.duration.toFixed(6);
  const audioRate=source.hasAudio?192_000:0;
  const maxrate=Math.max(1_000_000,Math.min(16_000_000,Math.floor((OUTPUT_LIMIT-8*1024**2)*8/source.duration*.9-audioRate)));
  return ['-hide_banner', '-threads', '1', '-filter_threads', '1', '-i', INPUT,
    '-map', '0:V:0', '-map', '0:a:0?',
    '-vf', `scale=${size.width}:${size.height}:flags=lanczos,setsar=1,fps=60,tpad=stop_mode=clone:stop_duration=${duration}`,
    '-c:v', 'libx264', '-preset', 'superfast', '-crf', '18', '-maxrate', String(maxrate), '-bufsize', String(maxrate*2), '-pix_fmt', 'yuv420p', '-threads', '1',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-t', duration,
    // Reserve headroom for MP4 finalization/index tables; verify length after encoding.
    '-fs', String(OUTPUT_LIMIT), '-movflags', '+faststart', '-map_metadata', '-1',
    '-metadata:s:v:0', 'rotate=0', OUTPUT];
}

type Job = { controller: AbortController; ff?: FFmpeg };
let active: Job | undefined;
const abortError = () => new DOMException('Конвертация видео отменена.', 'AbortError');
function check(job: Job): void { if (job.controller.signal.aborted) throw job.controller.signal.reason; }
function stop(job: Job, reason: Error): void {
  if (!job.controller.signal.aborted) job.controller.abort(reason);
  const ff = job.ff; job.ff = undefined;
  try { ff?.terminate(); } catch { /* Worker may already have stopped. */ }
}
/** Does not affect audio cleanup, montage rendering or any other FFmpeg instance. */
export function cancelVideoQuality(): void { if (active) stop(active, abortError()); }

function wait<T>(job: Job, promise: Promise<T>, timeoutMs = 90000): Promise<T> {
  if (job.controller.signal.aborted) { void promise.catch(() => {}); return Promise.reject(job.controller.signal.reason); }
  return new Promise<T>((resolve, reject) => {
    const signal = job.controller.signal;
    const clean = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
    const abort = () => { clean(); reject(signal.reason); };
    const timer = setTimeout(() => stop(job, new Error('Превышено время обработки видео. Попробуйте более короткую запись на компьютере.')), timeoutMs);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(value => { clean(); if (signal.aborted) reject(signal.reason); else resolve(value); }, error => {
      clean(); reject(signal.aborted ? signal.reason : error);
    });
  });
}

async function exec(job: Job, args: string[], duration = 1, onProgress?: (fraction: number) => void): Promise<string[]> {
  check(job);
  const ff = job.ff!;
  const logs: string[] = [];
  let lastTime=0;
  const log = ({ message }: LogEvent) => { logs.push(message); if (logs.length > 400) logs.shift(); };
  const progress = ({ time }: ProgressEvent) => {
    if (Number.isFinite(time)){lastTime=Math.max(lastTime,time/1_000_000);onProgress?.(Math.min(0.99, Math.max(0, lastTime / duration)));}
  };
  ff.on('log', log); ff.on('progress', progress);
  try {
    const status = await wait(job, ff.exec(args), onProgress ? MAX_WALL_MS : 90000);
    if (status !== 0){
      const memory=/out of memory|memory access out of bounds|Cannot enlarge memory/i.test(logs.join('\n'));
      throw new Error(memory?'Видеокодеру не хватило памяти. Исходник сохранён.':`Программный видеокодер остановился (код ${status}, обработано ${lastTime.toFixed(1)} из ${duration.toFixed(1)} с). Исходник сохранён.`);
    }
    return logs;
  } finally { ff.off('log', log); ff.off('progress', progress); }
}

async function mount(job: Job, file: File, report: (progress: number, message: string) => void, directory = '/quality-input', name = 'source'): Promise<string> {
  const ff = job.ff!;
  await wait(job, ff.createDir(directory));
  let mounted = false;
  try {
    mounted = await wait(job, ff.mount('WORKERFS' as Parameters<FFmpeg['mount']>[0], { blobs: [{ name, data: file }] }, directory));
  } catch { check(job); }
  if (!mounted) {
    if (file.size > 64 * 1024 * 1024) throw new Error('Браузер не поддерживает WORKERFS. Резервное копирование в память ограничено 64 МиБ; откройте запись в настольном Chrome.');
    report(0.04, 'WORKERFS недоступен: резервная копия файла в память (не более 64 МиБ).');
    const buffer = await wait(job, file.arrayBuffer());
    await wait(job, ff.writeFile(`${directory}/${name}`, new Uint8Array(buffer)));
  }
  return `${directory}/${name}`;
}

function probe(job: Job, path: string): Promise<string[]> {
  // ffprobe in the vendored wrapper is broken. Successful ff.exec includes reliable input headers.
  return exec(job, ['-hide_banner', '-threads', '1', '-i', path, '-map', '0:V:0', '-map', '0:a:0?', '-t', '0', '-f', 'null', '-']);
}

export function validateQualityOutput(result: VideoProbe, source: VideoProbe, dimensions: {width:number;height:number}): void {
  if (!positive(result.duration) || !positive(result.sar) || !positive(result.fps ?? 0)
    || result.width !== dimensions.width || result.height !== dimensions.height || Math.abs(result.sar - 1) > 0.00001
    || result.fps === null || Math.abs(result.fps - 60) > 0.001 || result.rotation % 360 !== 0
    || Math.abs(result.duration - source.duration) > 0.25 || result.hasAudio !== source.hasAudio) {
    throw new Error(`MP4 не прошёл проверку: ожидалось ${dimensions.width}×${dimensions.height}, 60 fps, ${source.duration.toFixed(2)} с, звук ${source.hasAudio?'есть':'нет'}; получено ${result.width}×${result.height}, ${result.fps??'неизвестно'} fps, ${result.duration.toFixed(2)} с, звук ${result.hasAudio?'есть':'нет'}. Неполный результат не выдан.`);
  }
}

/** Local conversion, native WebCodecs first, bounded WASM fallback. No detail/motion restoration. */
export async function convertVideoQuality(file: File, options: QualityOptions = {}): Promise<QualityResult> {
  if (options.signal?.aborted) throw abortError();
  if (active) throw new Error('Конвертация видео уже выполняется. Дождитесь завершения или отмените её.');
  if (!file || !file.size || file.size > MAX_BYTES) throw new Error('Выберите непустой видеофайл размером не более 250 МиБ.');
  const job: Job = { controller: new AbortController() }; active = job;
  const abort = () => stop(job, abortError());
  options.signal?.addEventListener('abort', abort, { once: true });
  const deadline = setTimeout(() => stop(job, new Error('Конвертация превысила 30 минут. Используйте более короткую запись или быстрый компьютер.')), MAX_WALL_MS);
  let last = 0;
  const report = (progress: number, message: string) => {
    if (job.controller.signal.aborted) return;
    last = Math.max(last, Math.max(0, Math.min(1, progress)));
    try { options.onProgress?.({ progress: last, message }); } catch { /* UI callbacks cannot break encoding. */ }
  };
  try {
    report(0, 'Загрузка локального видеоконвертера…');
    const { FFmpeg } = await wait(job, import('@ffmpeg/ffmpeg'));
    check(job);
    const ff = new FFmpeg(); job.ff = ff;
    const base = new URL(import.meta.env.BASE_URL, location.origin).href;
    await wait(job, ff.load({
      classWorkerURL: new URL('ffmpeg/ffmpeg/worker.js', base).href,
      coreURL: new URL('ffmpeg/core/ffmpeg-core.js', base).href,
      wasmURL: new URL('ffmpeg/core/ffmpeg-core.wasm', base).href,
    }));
    await mount(job, file, report);
    report(0.05, 'Проверка размеров, длительности и частоты кадров исходника…');
    const source = parseVideoProbe(await probe(job, INPUT));
    if (source.fps === null) throw new Error('Не удалось определить FPS исходника: конвертация без проверки частоты кадров небезопасна.');
    const dimensions = getQualityDimensions(source.width, source.height, source.sar, source.rotation);
    const command = buildQualityCommand(source);
    const message = `Конвертация всей записи в ${dimensions.width}×${dimensions.height}, 60 fps. Масштабирование не восстанавливает детали; недостающие кадры повторяются. Это может занять несколько минут…`;
    report(0.07, 'Проверка быстрого видеокодирования браузера…');
    let converted:File|undefined,result:VideoProbe|undefined;
    try {
      const {nativeEncodeVideo}=await wait(job,import('./native-video-quality'));
      const native=await wait(job,nativeEncodeVideo(file,{...dimensions,duration:source.duration,fps:60,signal:job.controller.signal,
        onProgress:p=>report(.07+.87*p,'Быстрое кодирование полной записи в 1080p / 60 fps…')}),MAX_WALL_MS);
      if(native){
        if(!native.size||native.size>=OUTPUT_LIMIT)throw new Error('Быстрый конвертер превысил допустимый размер файла.');
        const path=await mount(job,native,report,'/quality-native','video.mp4');
        report(.95,'Проверка быстрого MP4: размеры, 60 fps, звук и полная длительность…');
        result=parseVideoProbe(await probe(job,path));validateQualityOutput(result,source,dimensions);converted=native;
      }
    } catch(error) {
      check(job);
      report(last,`Быстрое кодирование не завершилось: ${error instanceof Error?error.message:'неизвестная ошибка'}. Запускаю резервный программный режим…`);
    }
    if(!converted){
      report(last,message);
      await exec(job, command, source.duration, p => report(0.07 + p * 0.87, message));
      report(0.95, 'Проверка готового MP4: разрешение, 60 fps, звук и полная длительность…');
      result = parseVideoProbe(await probe(job, OUTPUT));validateQualityOutput(result,source,dimensions);
      const output = await wait(job, ff.readFile(OUTPUT));
      if (!(output instanceof Uint8Array) || !output.byteLength) throw new Error('Конвертер создал пустое видео.');
      if (output.byteLength >= OUTPUT_LIMIT) throw new Error('Достигнут предел размера MP4 (250 МиБ с резервом для индекса). Видео могло быть обрезано; файл не будет выдан.');
      converted = new File([output as Uint8Array<ArrayBuffer>], `${file.name.replace(/\.[^.]+$/, '') || 'video'}-1080p60.mp4`, { type: 'video/mp4' });
    }
    const verified=result!;
    check(job);
    const rotated = Math.abs(source.rotation % 180) === 90;
    const displayWidth = rotated ? source.height : source.width * source.sar;
    const displayHeight = rotated ? source.width * source.sar : source.height;
    report(1, 'MP4 готов: полная запись, 1080p / 60 fps. Детали и движение исходника не восстанавливаются.');
    check(job);
    return { file: converted, ...dimensions, fps: verified.fps!, duration: verified.duration,
      sourceWidth: source.width, sourceHeight: source.height, sourceFps: source.fps,
      upscaled: dimensions.width > displayWidth || dimensions.height > displayHeight,
      duplicatedFrames: source.fps < 60 };
  } catch (error) {
    if (job.controller.signal.aborted) throw job.controller.signal.reason;
    if (error instanceof Error && /[А-Яа-яЁё]/.test(error.message)) throw error;
    throw new Error('Не удалось конвертировать видео. Возможно, формат не поддерживается или браузеру не хватает памяти. Попробуйте настольный Chrome.');
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener('abort', abort);
    try { job.ff?.terminate(); } catch { /* Already terminated. */ }
    if (active === job) active = undefined;
  }
}
