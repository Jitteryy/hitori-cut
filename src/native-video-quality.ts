import type { Input, Output, VideoSample, VideoEncodingAdditionalOptions } from 'mediabunny';

export type NativeVideoOptions = {
  width: number; height: number; duration: number; fps: 60;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
};
export const NATIVE_OUTPUT_LIMIT = 242 * 1024 * 1024;
const INPUT_LIMIT = 250 * 1024 * 1024;
const MAX_SECONDS = 301;
const MAX_WALL_MS = 8 * 60 * 1000;
const STALL_MS = 45_000;
const FPS = 60;
const abortError = () => new DOMException('Конвертация видео отменена.', 'AbortError');

export function nativeFrameCount(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_SECONDS) {
    throw new Error('Допустима полная запись длительностью до 301 секунды.');
  }
  // Ignore only floating-point noise at an exact frame boundary. Never floor away a real final frame.
  return Math.max(1, Math.ceil(duration * FPS - 1e-9));
}

/** Rational seconds are retained by Mediabunny, rather than accumulating rounded 16667us durations. */
export function nativeFrameTiming(index: number): { timestamp: number; duration: number } {
  if (!Number.isSafeInteger(index) || index < 0 || index >= MAX_SECONDS * FPS) throw new Error('Некорректный номер кадра.');
  return { timestamp: index / FPS, duration: 1 / FPS };
}

export function validateNativeGeometry(width: number, height: number): void {
  if (![width, height].every(n => Number.isSafeInteger(n) && n >= 1080 && n <= 3840 && n % 2 === 0)
    || Math.min(width, height) !== 1080) throw new Error('Ожидаются чётные размеры полного кадра 1080p, длинная сторона до 3840.');
}

/** Reserve the actual copied audio bytes, MP4 tables and 12% rate-control overshoot. */
export function nativeVideoBitrate(duration: number, audioBytes = 0): number {
  const seconds = nativeFrameCount(duration) / FPS;
  if (!Number.isSafeInteger(audioBytes) || audioBytes < 0) throw new Error('Некорректный размер аудиопотока.');
  const bitrate = Math.min(12_000_000, Math.floor((NATIVE_OUTPUT_LIMIT - 4 * 1024 * 1024 - audioBytes) * 8 / seconds / 1.12));
  if (bitrate < 1_000_000) throw new Error('Звук и полная запись не помещаются в лимит 242 МиБ.');
  return bitrate;
}

type Segment = { start: number; blob: Blob };
/** Random-write Blob collector: supports the MP4 mdat/header patches without a giant contiguous ArrayBuffer. */
export class NativeVideoParts {
  private parts: Segment[] = [];
  size = 0;
  write(position: number, data: Uint8Array<ArrayBuffer>): void {
    const end = position + data.byteLength;
    if (!Number.isSafeInteger(position) || position < 0 || end > NATIVE_OUTPUT_LIMIT) {
      throw new Error('Достигнут предел размера MP4 (242 МиБ); неполный файл не будет выдан.');
    }
    if (!data.byteLength) return;
    const next: Segment[] = [];
    for (const part of this.parts) {
      const partEnd = part.start + part.blob.size;
      if (partEnd <= position || part.start >= end) next.push(part);
      else {
        if (part.start < position) next.push({ start: part.start, blob: part.blob.slice(0, position - part.start) });
        if (partEnd > end) next.push({ start: end, blob: part.blob.slice(end - part.start) });
      }
    }
    next.push({ start: position, blob: new Blob([data]) });
    this.parts = next.sort((a, b) => a.start - b.start);
    this.size = Math.max(this.size, end);
  }
  finish(name: string): File {
    let end = 0;
    for (const part of this.parts) {
      if (part.start !== end) throw new Error('Неполный MP4: пропущен блок данных.');
      end += part.blob.size;
    }
    if (!end) throw new Error('Конвертер создал пустое видео.');
    return new File(this.parts.map(part => part.blob), name, { type: 'video/mp4' });
  }
  clear(): void { this.parts = []; this.size = 0; }
}

type EncoderChoice = {
  fullCodecString: string;
  hardwareAcceleration: NonNullable<VideoEncodingAdditionalOptions['hardwareAcceleration']>;
  bitrateMode: 'constant' | 'variable';
};
async function chooseEncoder(width: number, height: number, bitrate: number, wait: <T>(p: Promise<T>) => Promise<T>): Promise<EncoderChoice | null> {
  // Unlike Mediabunny's automatic AVC level selection, account for macroblocks *per second* at 60fps.
  const blocksPerSecond = Math.ceil(width / 16) * Math.ceil(height / 16) * FPS;
  const level = blocksPerSecond <= 522_240 ? '2a' : '33'; // level 4.2 / 5.1
  for (const hardwareAcceleration of ['prefer-hardware', 'prefer-software'] as const) {
    for (const bitrateMode of ['constant', 'variable'] as const) {
      // High/Main/Baseline AVC are 8-bit 4:2:0 profiles; never request High 4:4:4.
      for (const profile of ['6400', '4d00', '4240']) {
        const fullCodecString = `avc1.${profile}${level}`;
        let support;
        try {
          support = await wait(VideoEncoder.isConfigSupported({
            codec: fullCodecString, width, height, displayWidth: width, displayHeight: height,
            framerate: FPS, bitrate, bitrateMode, latencyMode: 'quality', hardwareAcceleration,
            alpha: 'discard', avc: { format: 'avc' },
          }));
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') throw error;
          // Browsers can reject instead of returning supported:false for an unavailable profile.
          continue;
        }
        if (support.supported) return { fullCodecString, hardwareAcceleration, bitrateMode };
      }
    }
  }
  return null;
}

/**
 * Local native WebCodecs H.264 encoding. Null means unavailable native encoding/decoding or AAC-copy capability.
 * All operational/validation errors reject. Cancellation always rejects with AbortError (never null).
 * Exactly ceil(duration*60) real samples are submitted; low-FPS input is explicitly repeated, never interpolated.
 */
export async function nativeEncodeVideo(file: File, options: NativeVideoOptions): Promise<File | null> {
  if (options.signal?.aborted) throw abortError();
  validateNativeGeometry(options.width, options.height);
  const frameCount = nativeFrameCount(options.duration);
  if (options.fps !== FPS) throw new Error('Нативный конвертер поддерживает только 60 fps.');
  if (!file?.size || file.size > INPUT_LIMIT) throw new Error('Выберите непустой видеофайл размером не более 250 МиБ.');
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined' || typeof VideoFrame === 'undefined'
    || (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined')) return null;

  const controller = new AbortController();
  let input: Input | undefined;
  let output: Output | undefined;
  let iterator: AsyncGenerator<VideoSample, void, unknown> | undefined;
  let current: VideoSample | undefined;
  let upcoming: VideoSample | undefined;
  let canvas: OffscreenCanvas | HTMLCanvasElement | undefined;
  const parts = new NativeVideoParts();
  const check = () => { if (controller.signal.aborted) throw controller.signal.reason; };
  const stop = (reason: unknown) => { if (!controller.signal.aborted) controller.abort(reason); };
  const release = () => {
    input?.dispose();
    if (output && output.state !== 'finalized') void output.cancel().catch(() => {});
  };
  controller.signal.addEventListener('abort', release, { once: true });
  const abort = () => stop(abortError());
  options.signal?.addEventListener('abort', abort, { once: true });
  const deadline = setTimeout(() => stop(new Error('Нативная конвертация превысила 8 минут.')), MAX_WALL_MS);
  const wait = <T>(promise: Promise<T>): Promise<T> => {
    // Observe the promise even if cancellation happened just before this call.
    return new Promise<T>((resolve, reject) => {
      const signal = controller.signal;
      const clean = () => { clearTimeout(timer); signal.removeEventListener('abort', canceled); };
      const canceled = () => { clean(); reject(signal.reason); };
      const timer = setTimeout(() => stop(new Error('Нативный видеокодек не отвечает более 45 секунд.')), STALL_MS);
      signal.addEventListener('abort', canceled, { once: true });
      promise.then(value => { clean(); signal.aborted ? reject(signal.reason) : resolve(value); }, error => {
        clean(); reject(signal.aborted ? signal.reason : error);
      });
      if (signal.aborted) canceled();
    });
  };
  let lastProgress = 0;
  const report = (progress: number, message: string) => {
    check();
    lastProgress = Math.max(lastProgress, Math.min(1, Math.max(0, progress)));
    try { options.onProgress?.(lastProgress); } catch { /* UI is not part of the encoding pipeline. */ }
    void message; // The caller owns localized progress text.
    check();
  };
  try {
    report(0, 'Проверка быстрого локального H.264-кодека…');
    const mb = await wait(import('mediabunny'));
    input = new mb.Input({ formats: [mb.MP4], source: new mb.BlobSource(file, {
      maxCacheSize: 4 * 1024 * 1024,
      handleUnhandledError: error => stop(error),
    }) });
    // This helper deliberately handles local MP4, never HLS/network sources.
    if (!await wait(input.canRead())) return null;
    const video = await wait(input.getPrimaryVideoTrack());
    if (!video) throw new Error('В файле нет видеопотока.');
    if (!await wait(video.canDecode())) return null;
    const audio = await wait(input.getPrimaryAudioTrack());
    if (audio && await wait(audio.getCodec()) !== 'aac') return null;
    const audioConfig = audio ? await wait(audio.getDecoderConfig()) : null;
    if (audio && !audioConfig) return null;
    const actualDuration = await wait(input.computeDuration(audio ? [video, audio] : [video]));
    if (!Number.isFinite(actualDuration) || actualDuration > MAX_SECONDS || Math.abs(actualDuration - options.duration) > 0.25) {
      throw new Error('Длительность исходника изменилась или превышает 301 секунду.');
    }
    const displayWidth = await wait(video.getDisplayWidth());
    const displayHeight = await wait(video.getDisplayHeight());
    if (Math.abs(displayWidth / displayHeight / (options.width / options.height) - 1) > 1 / 540) {
      throw new Error('Размеры 1080p не сохраняют полное соотношение сторон исходника.');
    }
    let audioBytes = 0;
    if (audio) {
      let packets = 0;
      // Exact metadata-only byte count: reserve copied AAC, including encoder priming, without loading audio into RAM.
      const metadata = new mb.EncodedPacketSink(audio).packets(undefined, undefined, { metadataOnly: true });
      try {
        while (true) {
          const next = await wait(metadata.next());
          if (next.done) break;
          audioBytes += next.value.byteLength;
          if (++packets > 100_000 || audioBytes > INPUT_LIMIT) throw new Error('Некорректный аудиопоток.');
        }
      } finally { void metadata.return().catch(() => {}); }
    }
    const bitrate = nativeVideoBitrate(options.duration, audioBytes);
    const choice = await chooseEncoder(options.width, options.height, bitrate, wait);
    check();
    if (!choice) return null;
    canvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(options.width, options.height) : document.createElement('canvas');
    canvas.width = options.width; canvas.height = options.height;
    const context = canvas.getContext('2d', { alpha: false }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!context) return null;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    const target = new mb.StreamTarget(new WritableStream({
      write(chunk: { position: number; data: Uint8Array<ArrayBuffer> }) { check(); parts.write(chunk.position, chunk.data); },
    }), { chunked: true, chunkSize: 1024 * 1024 });
    target.on('write', ({ end }) => {
      if (end > NATIVE_OUTPUT_LIMIT) stop(new Error('Достигнут предел размера MP4 (242 МиБ).'));
    });
    output = new mb.Output({ target, format: new mb.Mp4OutputFormat({ fastStart: false }) });
    const encodedFrames = new Uint8Array(frameCount);
    let encodedCount = 0;
    const videoSource = new mb.VideoSampleSource({
      codec: 'avc', quality: new mb.Quality({ bitrate, bitrateMode: choice.bitrateMode }),
      hardwareAcceleration: choice.hardwareAcceleration, fullCodecString: choice.fullCodecString,
      latencyMode: 'quality', alpha: 'discard', keyFrameInterval: 2,
      onEncodedPacket(packet) {
        // Catch missing, duplicate or shifted native timestamps before returning a falsely labelled CFR file.
        const index = Math.round(packet.timestamp * FPS);
        if (index < 0 || index >= frameCount || Math.abs(packet.timestamp - index / FPS) > 0.000002
          || Math.abs(packet.duration - 1 / FPS) > 0.000002 || encodedFrames[index]) {
          stop(new Error('Нативный кодек нарушил временные метки 60 fps.'));
          return;
        }
        encodedFrames[index] = 1; encodedCount++;
      },
    });
    output.addVideoTrack(videoSource, { frameRate: FPS });
    const audioSource = audio ? new mb.EncodedAudioPacketSource('aac') : undefined;
    if (audioSource) output.addAudioTrack(audioSource);
    await wait(output.start());
    const audioIterator = audio ? new mb.EncodedPacketSink(audio).packets() : undefined;
    let audioNext = audioIterator ? await wait(audioIterator.next()) : undefined;
    let firstAudio = true;
    const copyAudioUntil = async (until: number) => {
      while (audioSource && audioNext && !audioNext.done && audioNext.value.timestamp < until) {
        const packet = audioNext.value;
        await wait(audioSource.add(packet, firstAudio ? { decoderConfig: audioConfig! } : undefined));
        firstAudio = false;
        audioNext = await wait(audioIterator!.next());
      }
    };
    iterator = new mb.VideoSampleSink(video).samples(); // Mediabunny bounds the decoder queue to four samples.
    const readSample = () => wait(iterator!.next().then(result => {
      // A frame handed out concurrently with abort no longer belongs to the decoder's cleanup queue.
      if (controller.signal.aborted && !result.done) result.value.close();
      return result;
    }));
    const first = await readSample();
    if (first.done) throw new Error('Видеопоток не содержит кадров.');
    current = first.value;
    const second = await readSample();
    upcoming = second.done ? undefined : second.value;
    let drawn: VideoSample | undefined;
    const message = `Быстрый локальный H.264: ${options.width}×${options.height}, 60 fps, вся запись. Недостающие кадры повторяются.`;
    for (let index = 0; index < frameCount; index++) {
      check();
      const timing = nativeFrameTiming(index);
      while (upcoming && upcoming.timestamp <= timing.timestamp + 1e-7) {
        current.close(); current = upcoming; upcoming = undefined;
        const next = await readSample();
        upcoming = next.done ? undefined : next.value;
      }
      if (drawn !== current) {
        current.draw(context, 0, 0, options.width, options.height); // Full image, SAR/rotation/flip applied; no crop.
        drawn = current;
      }
      const sample = new mb.VideoSample(canvas, timing);
      try {
        // Awaiting add() caps native encodeQueueSize at four and propagates mux/writer backpressure.
        await wait(videoSource.add(sample));
      } finally { sample.close(); }
      await copyAudioUntil((index + 1) / FPS);
      if (index % 30 === 0) report(0.03 + 0.92 * (index + 1) / frameCount, message);
    }
    await copyAudioUntil(options.duration);
    if (audioNext && !audioNext.done && audioNext.value.timestamp < options.duration - 0.025) {
      throw new Error('Не удалось скопировать весь аудиопоток.');
    }
    if (audioIterator) await wait(audioIterator.return());
    videoSource.close(); audioSource?.close();
    report(0.96, 'Завершение MP4 и проверка всех временных меток 60 fps…');
    await wait(output.finalize());
    if (encodedCount !== frameCount) throw new Error('Нативный кодек пропустил кадры; неполный файл не будет выдан.');
    const result = parts.finish(`${file.name.replace(/\.[^.]+$/, '') || 'video'}-1080p60.mp4`);
    check();
    report(1, 'Полная запись 1080p / 60 fps готова.');
    return result;
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason;
    throw error;
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener('abort', abort);
    controller.signal.removeEventListener('abort', release);
    // Dispose before iterator.return(): a blocked decoder pump must be woken before waiting for its generator.
    input?.dispose();
    current?.close(); upcoming?.close();
    if (iterator) void iterator.return().catch(() => {});
    if (output && output.state !== 'finalized') void output.cancel().catch(() => {});
    if (canvas) { canvas.width = 1; canvas.height = 1; }
    parts.clear();
  }
}
