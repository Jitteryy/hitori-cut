import type { Input, Output, VideoSample, VideoEncodingAdditionalOptions } from 'mediabunny';
import { drawSubtitle, samePose, type CaptionStyle, type SubtitlePose, type SubtitleWord } from './subtitles';
import { loadSubtitleFont } from './subtitle-font';
import { frameSubtitle } from './subtitle-export';
import {drawBrandLogo,loadBrandBytes,logoOpacity} from './branding';
import {introTitleOpacity,introTitleStrip,paintIntroTitle} from './intro-title';
import {MAX_CUT,panCrop,panShift,pictureWindow,punchScale,type Rect} from './picture';
import {overlayKey,type OverlayPainter} from './overlay';
import type {OutputFps,Pan,Punch} from './contracts';
import {isOutputFps} from './edited-timing';
import {ENLARGED,type Clarity} from './clarity';
import {gradeFilter,type Grade} from './grade';

export type NativeFraming = { fit: 'blur' | 'contain' | 'crop'; cropX: number;
  /** Width / height of the sharp picture over the blurred fill; the whole frame when absent. */
  shape?: number;
  /** Shares of the height that are cut away at the top and at the bottom of the recording. */
  cutTop?: number; cutBottom?: number };
export type NativeVideoOptions = {
  width: number; height: number; duration: number; fps: OutputFps;
  /** Explicit renderer framing enables standard 720/1080 output and 30fps. Omission preserves the strict original converter. */
  framing?: NativeFraming;
  /** A piece of the editor, or its whole recording: render only these source frames, then hold the last one. Gameplay audio, whatever its codec, is decoded from the original by FFmpeg. */
  cut?: { start: number; sourceDuration: number; contentFrames: number; outputFrames: number };
  videoBitrate?: number;
  logoOpacity?: number;
  /** Middle of the logo as a share of the height. */
  logoY?: number;
  subtitles?: readonly SubtitleWord[];
  captions?: CaptionStyle;
  introText?: string;
  /** Middle of the title as a share of the height. */
  introY?: number;
  /** The heavy title, the kill counter and the invitation, on the clock of the whole output. */
  overlay?: Pick<OverlayPainter, 'at' | 'draw'>;
  /** One small push into the picture, at a time of the source. */
  punch?: Punch;
  /** The window goes after an enemy at the side, by times of the source. */
  pan?: Pan;
  /** Enlarges the picture on the graphics card. Without it the canvas does it, only softer. */
  clarity?: Clarity | null;
  /** The light of this piece. */
  grade?: Grade;
  firstOutputFrame?: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  /** The picture lies in the usual range of brightness, but the stream still says that it is the full one: see narrowRange(). */
  onNarrowed?: () => void;
};
export const NATIVE_OUTPUT_LIMIT = 242 * 1024 * 1024;
const INPUT_LIMIT = 250 * 1024 * 1024;
/** Editor-local Blob inputs are sliced, not copied wholesale; downloader limits stay unchanged. */
export const NATIVE_RENDER_INPUT_LIMIT = 1.5 * 1024 ** 3;
const MAX_SECONDS = 301;
const MAX_WALL_MS = 8 * 60 * 1000;
const STALL_MS = 45_000;
const FPS = 60;
const abortError = () => new DOMException('Конвертация видео отменена.', 'AbortError');

/** A recording that broke off still states the length it was meant to have. A piece that ends before the break can be made all the same. */
export function sourceLengthIssue(name: string, actual: number, stated: number, end: number): string | null {
  if (!Number.isFinite(actual) || actual > MAX_SECONDS || actual - stated > 0.25) return 'Длительность исходника изменилась или превышает 301 секунду.';
  if (stated - actual <= 0.25 || end <= actual) return null;
  const seconds = (value: number) => `${(Math.floor(value * 10) / 10).toFixed(1).replace('.', ',')} с`;
  return `Запись «${name}» оборвана: из ${seconds(stated)} целы только первые ${seconds(actual)}. Вырежи всё после этого места и собери ещё раз.`;
}

/** The last moment that is still in the file, to a twentieth of a second. */
export async function wholePart(stated: number, readable: (time: number) => Promise<boolean>): Promise<number> {
  let whole = 0, broken = stated;
  while (broken - whole > 0.05) {
    const middle = (whole + broken) / 2;
    if (await readable(middle)) whole = middle; else broken = middle;
  }
  return whole;
}

function validateFPS(fps: number): void {
  if (!isOutputFps(fps)) throw new Error('Ожидается 30, 48 или 60 fps.');
}

export function nativeFrameCount(duration: number, fps: OutputFps = FPS): number {
  validateFPS(fps);
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_SECONDS) {
    throw new Error('Допустима полная запись длительностью до 301 секунды.');
  }
  // Ignore only floating-point noise at an exact frame boundary. Never floor away a real final frame.
  return Math.max(1, Math.ceil(duration * fps - 1e-9));
}

/** Rational seconds are retained by Mediabunny, rather than accumulating rounded 16667us durations. */
export function nativeFrameTiming(index: number, fps: OutputFps = FPS): { timestamp: number; duration: number } {
  validateFPS(fps);
  if (!Number.isSafeInteger(index) || index < 0 || index >= MAX_SECONDS * fps) throw new Error('Некорректный номер кадра.');
  return { timestamp: index / fps, duration: 1 / fps };
}

export function validateNativeGeometry(width: number, height: number, framing?: NativeFraming): void {
  if (framing) {
    if (!['blur', 'contain', 'crop'].includes(framing.fit) || !Number.isFinite(framing.cropX)
      || framing.cropX < 0 || framing.cropX > 1 || (framing.shape !== undefined && !(framing.shape >= .4 && framing.shape <= 4))
      || [framing.cutTop, framing.cutBottom].some(cut => cut !== undefined && !(cut >= 0 && cut <= MAX_CUT))) throw new Error('Некорректное кадрирование.');
    if (![[720, 1280], [1280, 720], [1080, 1920], [1920, 1080]].some(([w, h]) => width === w && height === h)) {
      throw new Error('Ожидаются стандартные размеры 720p или 1080p.');
    }
    return;
  }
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

export function nativeDrawRect(width: number, height: number, sourceWidth: number, sourceHeight: number,
  fit: 'contain' | 'crop', cropX = 0.5) {
  const scale = (fit === 'contain' ? Math.min : Math.max)(width / sourceWidth, height / sourceHeight);
  const w = sourceWidth * scale, h = sourceHeight * scale;
  return { x: (width - w) * (fit === 'crop' ? cropX : 0.5), y: (height - h) / 2, width: w, height: h };
}

const inside = (rect: Rect, width: number, height: number): Rect => { const x = Math.max(0, rect.x), y = Math.max(0, rect.y); return { x, y, width: Math.min(width, rect.x + rect.width) - x, height: Math.min(height, rect.y + rect.height) - y }; };
/** sample.draw, unlike drawImage(VideoFrame), preserves rotation, mirroring and sample aspect ratio. */
export function drawNativeFrame(sample: Pick<VideoSample, 'draw'>,
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  width: number, height: number, sourceWidth: number, sourceHeight: number, framing?: NativeFraming, zoom = 1,
  { clarity, grade }: Pick<NativeVideoOptions, 'clarity' | 'grade'> = {}, shift = 0): void {
  // Everything is laid out for what stays of the recording; the rest is drawn above and below that place and never seen.
  const cut = framing?.cutTop ?? 0, stays = 1 - cut - (framing?.cutBottom ?? 0), seen = sourceHeight * stays;
  const light = gradeFilter(grade);
  const put = (x: number, y: number, w: number, h: number) => sample.draw(context, x, y - h * cut / stays, w, h / stays);
  /** The sharp picture: `window` is the part of the output it may fill. */
  const show = (x: number, y: number, w: number, h: number, window: Rect) => {
    if (clarity && w > sourceWidth * ENLARGED && clarity.draw(sample, context, sourceWidth, sourceHeight, { x, y: y - h * cut / stays, width: w, height: h / stays }, window, grade)) return;
    if (light) context.filter = light;
    put(x, y, w, h);
  };
  context.save();
  try {
    context.filter = 'none';
    context.fillStyle = 'black';
    context.fillRect(0, 0, width, height);
    if (!framing) { sample.draw(context, 0, 0, width, height); return; }
    if (framing.fit === 'blur') {
      context.filter = light ? `blur(24px) ${light}` : 'blur(24px)';
      const fill = nativeDrawRect(width + 96, height + 96, sourceWidth, seen, 'crop'); // Extend the background beyond the canvas so blur cannot reveal black edges.
      put(fill.x - 48, fill.y - 48, fill.width, fill.height);
      context.filter = 'none';
    }
    if (zoom === 1 && (framing.fit === 'crop' || stays === 1 && (framing.fit !== 'blur' || framing.shape === undefined))) {
      const rect = nativeDrawRect(width, height, sourceWidth, seen, framing.fit === 'crop' ? 'crop' : 'contain', panCrop(framing.cropX, shift, sourceWidth / seen, width / height));
      show(rect.x, rect.y, rect.width, rect.height, inside(rect, width, height));
    } else {
      // The window stays, the picture inside it moves closer.
      const window = pictureWindow(width, height, sourceWidth, seen, framing.fit, framing.shape);
      const rect = nativeDrawRect(window.width, window.height, sourceWidth, seen, 'crop', panCrop(framing.cropX, shift, sourceWidth / seen, window.width / window.height));
      context.beginPath(); context.rect(window.x, window.y, window.width, window.height); context.clip();
      const x = window.x + rect.x - (window.width / 2 - rect.x) * (zoom - 1), y = window.y + rect.y - (window.height / 2 - rect.y) * (zoom - 1);
      show(x, y, rect.width * zoom, rect.height * zoom, window);
    }
  } finally { context.restore(); }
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
export async function chooseEncoder(width: number, height: number, bitrate: number, fps: OutputFps,
  wait: <T>(p: Promise<T>) => Promise<T>): Promise<EncoderChoice | null> {
  // Unlike Mediabunny's automatic AVC level selection, account for macroblocks *per second* at 60fps.
  const blocksPerSecond = Math.ceil(width / 16) * Math.ceil(height / 16) * fps;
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
            framerate: fps, bitrate, bitrateMode, latencyMode: 'quality', hardwareAcceleration,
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

/** Recorders keep the clock of a picture in whole milliseconds, so a frame is read at its middle, as in the long video:
 * read at its very edge, every third frame of 60 was lost and its neighbour shown twice. Never moves the picture by a whole output frame. */
export function nativeFrameLead(shown: number, next: number | undefined, start: number, fps: number): number {
  const step = 1 / fps, half = Math.min(step, next !== undefined && next > shown ? next - shown : step) / 2;
  // A picture that begins later than the cut keeps its own time.
  return half - Math.max(0, start - shown) % step;
}

/** Whether this browser writes a canvas in the full range of brightness. Its first picture tells. */
let writesFullRange = false;
const OTHER_RANGE = new Error('Другой диапазон яркости.');
/** Phones and players take a video for one of the usual range, 16 to 235: written in the full one, its dark places drown in black and its light ones burn out.
 * 36 parts of 255 of this grey over the finished picture leave exactly that range. */
export function narrowRange(context: Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'fillRect' | 'globalAlpha' | 'fillStyle'>, width: number, height: number): void {
  context.save();
  context.globalAlpha = 36 / 255; context.fillStyle = 'rgb(113,113,113)'; context.fillRect(0, 0, width, height);
  context.restore();
}

/**
 * Local native WebCodecs H.264 encoding. Null means unavailable native encoding/decoding or AAC-copy capability.
 * All operational/validation errors reject. Cancellation always rejects with AbortError (never null).
 * Exactly ceil(duration*fps) real samples are submitted; low-FPS input is explicitly repeated, never interpolated.
 */
export async function nativeEncodeVideo(file: File, options: NativeVideoOptions): Promise<File | null> {
  if (options.signal?.aborted) throw abortError();
  validateNativeGeometry(options.width, options.height, options.framing);
  const fps = options.fps;
  const opacity=logoOpacity(options.logoOpacity);
  const ceiling = nativeFrameCount(options.duration, fps);
  const cut = options.cut;
  const contentFrames = cut?.contentFrames ?? ceiling;
  const frameCount = cut?.outputFrames ?? contentFrames;
  if (cut && (!options.framing || !Number.isFinite(cut.start) || cut.start < 0 || !Number.isFinite(cut.sourceDuration)
    || cut.sourceDuration > MAX_SECONDS || cut.start + options.duration > cut.sourceDuration + 0.001
    || !Number.isSafeInteger(contentFrames) || contentFrames < Math.max(1, ceiling - 1) || contentFrames > ceiling
    || !Number.isSafeInteger(frameCount) || frameCount < contentFrames || frameCount > 3600 * fps)) {
    throw new Error('Некорректные границы видеофрагмента.');
  }
  if (!options.framing && fps !== FPS) throw new Error('Нативный конвертер поддерживает только 60 fps.');
  if (options.videoBitrate !== undefined && (!Number.isSafeInteger(options.videoBitrate)
    || options.videoBitrate < 1_000_000 || options.videoBitrate > 12_000_000)) throw new Error('Некорректный видеобитрейт.');
  const inputLimit=options.framing?NATIVE_RENDER_INPUT_LIMIT:INPUT_LIMIT;
  if(!file?.size||file.size>inputLimit)throw new Error(options.framing?'Выберите непустой видеофайл размером не более 1,5 ГиБ.':'Выберите непустой видеофайл размером не более 250 МиБ.');
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined' || typeof VideoFrame === 'undefined'
    || (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined')
    || (opacity>0&&typeof createImageBitmap==='undefined')) return null;

  const controller = new AbortController();
  let input: Input | undefined;
  let output: Output | undefined;
  let iterator: AsyncGenerator<VideoSample, void, unknown> | undefined;
  let current: VideoSample | undefined;
  let upcoming: VideoSample | undefined;
  let canvas: OffscreenCanvas | HTMLCanvasElement | undefined;
  let logo:ImageBitmap|undefined;
  const parts = new NativeVideoParts(), narrow = !!options.framing && writesFullRange;
  const check = () => { if (controller.signal.aborted) throw controller.signal.reason; };
  const stop = (reason: unknown) => { if (!controller.signal.aborted) controller.abort(reason); };
  const release = () => {
    input?.dispose();
    if (output && output.state !== 'finalized') void output.cancel().catch(() => {});
  };
  controller.signal.addEventListener('abort', release, { once: true });
  const abort = () => stop(abortError());
  options.signal?.addEventListener('abort', abort, { once: true });
  // A step that hangs is noticed by `wait`. A long recording of the editor may take a weak computer longer than eight minutes.
  const deadline = options.framing ? undefined : setTimeout(() => stop(new Error('Нативная конвертация превысила 8 минут.')), MAX_WALL_MS);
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
    // Local files only, never HLS/network sources. The converter of downloads copies AAC and stays with MP4. The editor takes
    // everything a browser plays: without this encoder a longer MKV, MOV or WebM is never finished.
    input = new mb.Input({ formats: options.framing ? [mb.MP4, mb.QTFF, mb.MATROSKA, mb.WEBM] : [mb.MP4], source: new mb.BlobSource(file, {
      maxCacheSize: 4 * 1024 * 1024,
      handleUnhandledError: error => stop(error),
    }) });
    if (!await wait(input.canRead())) return null;
    const video = await wait(input.getPrimaryVideoTrack());
    if (!video) throw new Error('В файле нет видеопотока.');
    if (!await wait(video.canDecode())) return null;
    const sourceAudio = await wait(input.getPrimaryAudioTrack());
    const audio = cut ? null : sourceAudio;
    if (audio && await wait(audio.getCodec()) !== 'aac') return null;
    const audioConfig = audio ? await wait(audio.getDecoderConfig()) : null;
    if (audio && !audioConfig) return null;
    const actualDuration = await wait(input.computeDuration(sourceAudio ? [video, sourceAudio] : [video]));
    const own = [video, ...(sourceAudio ? [sourceAudio] : [])], tracks = own.map(track => new mb.EncodedPacketSink(track));
    const container = await wait(input.getFormat()), whole = !cut || cut.start === 0 && options.duration >= cut.sourceDuration - 0.001;
    let statedDuration = cut?.sourceDuration ?? options.duration;
    // The browser plays an MP4 that begins later by the same clock as here, but leaves the time before its beginning out of the length.
    if (cut && !whole && container === mb.MP4 && actualDuration - statedDuration > 0.25
      && Math.abs(actualDuration - Math.min(...await Promise.all(own.map(track => wait(track.getFirstTimestamp())))) - statedDuration) <= 0.25) statedDuration = actualDuration;
    // Only FFmpeg follows an edit list that leaves a part out, and counts a recording that begins later from its first picture.
    // Such a file goes to it as a whole, and what is not MP4 went there before in pieces too.
    if (options.framing && actualDuration - statedDuration > 0.25 && (whole || container !== mb.MP4)) return null;
    // Behind the break nothing can be looked up, and the length of the whole file reads as nothing. Matroska keeps no table of its
    // pictures: there the length is what is in the file, and a look behind the break finds the last picture before it.
    const wholeDuration = statedDuration - actualDuration > 0.25 ? Math.max(actualDuration, container === mb.MATROSKA || container === mb.WEBM ? await wait(input.computeDuration())
      : await wholePart(statedDuration, async time => (await Promise.all(tracks.map(sink => wait(sink.getPacket(time, { metadataOnly: true }))))).every(Boolean))) : actualDuration;
    const lengthIssue = sourceLengthIssue(file.name, wholeDuration, statedDuration, (cut?.start ?? 0) + options.duration);
    if (lengthIssue) throw new Error(lengthIssue);
    const displayWidth = await wait(video.getDisplayWidth());
    const displayHeight = await wait(video.getDisplayHeight());
    if (!options.framing && Math.abs(displayWidth / displayHeight / (options.width / options.height) - 1) > 1 / 540) {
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
    const bitrate = Math.min(nativeVideoBitrate(options.duration, audioBytes), options.videoBitrate ?? 12_000_000);
    const choice = await chooseEncoder(options.width, options.height, bitrate, fps, wait);
    check();
    if (!choice) return null;
    canvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(options.width, options.height) : document.createElement('canvas');
    canvas.width = options.width; canvas.height = options.height;
    const context = canvas.getContext('2d', { alpha: false }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!context) return null;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    if(opacity>0){
      const bytes=await wait(loadBrandBytes(controller.signal));
      logo=await wait(createImageBitmap(new Blob([bytes],{type:'image/png'})).then(bitmap=>{
        if(controller.signal.aborted){bitmap.close();throw controller.signal.reason;}return bitmap;
      }));
    }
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
      onEncodedPacket(packet, meta) {
        const full = meta?.decoderConfig?.colorSpace?.fullRange;
        if (options.framing && typeof full === 'boolean' && full !== narrow) { writesFullRange = full; stop(OTHER_RANGE); return; }
        // Catch missing, duplicate or shifted native timestamps before returning a falsely labelled CFR file.
        const index = Math.round(packet.timestamp * fps);
        if (index < 0 || index >= frameCount || Math.abs(packet.timestamp - index / fps) > 0.000002
          || Math.abs(packet.duration - 1 / fps) > 0.000002 || encodedFrames[index]) {
          stop(new Error(`Нативный кодек нарушил временные метки ${fps} fps.`));
          return;
        }
        encodedFrames[index] = 1; encodedCount++;
      },
    });
    output.addVideoTrack(videoSource, { frameRate: fps });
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
    iterator = new mb.VideoSampleSink(video).samples(cut?.start); // Mediabunny bounds the decoder queue to four samples.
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
    const lead = nativeFrameLead(current.timestamp, upcoming?.timestamp, cut?.start ?? 0, fps);
    if (options.subtitles?.length) await wait(loadSubtitleFont());
    const firstOutputFrame=options.firstOutputFrame??0;
    const titleY=introTitleStrip(options.height,options.introY).y;
    let titleCanvas:HTMLCanvasElement|undefined;
    if(options.introText&&introTitleOpacity(firstOutputFrame/fps)>0){
      titleCanvas=document.createElement('canvas');
      paintIntroTitle(titleCanvas,options.introText,options.width,options.height,options.introY);
    }
    let drawn: VideoSample | undefined;
    let drawnSubtitle: SubtitlePose | undefined;
    let drawnTitleAlpha=0,drawnZoom=1,drawnShift=0,drawnOverlay='';
    const message = `Быстрый локальный H.264: ${options.width}×${options.height}, ${fps} fps, вся запись. Недостающие кадры повторяются.`;
    for (let index = 0; index < frameCount; index++) {
      check();
      const timing = { timestamp: index / fps, duration: 1 / fps };
      const sourceTime = (cut?.start ?? 0) + Math.min(index, contentFrames - 1) / fps;
      while (upcoming && upcoming.timestamp <= sourceTime + lead + 1e-7) {
        current.close(); current = upcoming; upcoming = undefined;
        const next = await readSample();
        upcoming = next.done ? undefined : next.value;
      }
      const outputFrame=firstOutputFrame+index;
      const caption = frameSubtitle(options.subtitles, outputFrame, fps, options.captions);
      const zoom = punchScale(options.punch, sourceTime), shift = panShift(options.pan, sourceTime);
      const titleAlpha=titleCanvas?introTitleOpacity(outputFrame/fps):0;
      const over=options.overlay?.at(outputFrame/fps),overKey=over?overlayKey(over):'';
      if (drawn !== current || !samePose(drawnSubtitle, caption) || drawnTitleAlpha!==titleAlpha || drawnZoom!==zoom || drawnShift!==shift || drawnOverlay!==overKey) {
        drawNativeFrame(current, context, options.width, options.height, displayWidth, displayHeight, options.framing, zoom, options, shift);
        drawnZoom=zoom;drawnShift=shift;
        if(logo)drawBrandLogo(context,logo,options.width,options.height,opacity,options.logoY);
        if(titleCanvas&&titleAlpha>0){
          context.save();context.globalAlpha=titleAlpha;context.drawImage(titleCanvas,0,titleY);context.restore();
        }else if(titleCanvas){titleCanvas.width=titleCanvas.height=1;titleCanvas=undefined;}
        drawnTitleAlpha=titleAlpha;
        if(over)options.overlay!.draw(context,over);
        drawnOverlay=overKey;
        drawSubtitle(context, options.width, options.height, caption, 1, options.captions);
        if (narrow) narrowRange(context, options.width, options.height);
        drawnSubtitle = caption;
        drawn = current;
      }
      const sample = new mb.VideoSample(canvas, timing);
      try {
        // Awaiting add() caps native encodeQueueSize at four and propagates mux/writer backpressure.
        await wait(videoSource.add(sample));
      } finally { sample.close(); }
      await copyAudioUntil((index + 1) / fps);
      if (index % 30 === 0) report(0.03 + 0.92 * (index + 1) / frameCount, message);
    }
    await copyAudioUntil(options.duration);
    if (audioNext && !audioNext.done && audioNext.value.timestamp < options.duration - 0.025) {
      throw new Error('Не удалось скопировать весь аудиопоток.');
    }
    if (audioIterator) await wait(audioIterator.return());
    videoSource.close(); audioSource?.close();
    report(0.96, `Завершение MP4 и проверка всех временных меток ${fps} fps…`);
    await wait(output.finalize());
    if (encodedCount !== frameCount) throw new Error('Нативный кодек пропустил кадры; неполный файл не будет выдан.');
    const result = parts.finish(`${file.name.replace(/\.[^.]+$/, '') || 'video'}-${options.framing ? `${options.height}p${fps}` : '1080p60'}.mp4`);
    check();
    report(1, `Полная запись ${options.width}×${options.height} / ${fps} fps готова.`);
    if (narrow) options.onNarrowed?.();
    return result;
  } catch (error) {
    // Only the first picture of a browser can say this. The piece begins anew with what is known now.
    if (controller.signal.reason === OTHER_RANGE) return nativeEncodeVideo(file, options);
    if (controller.signal.aborted) throw controller.signal.reason;
    throw error;
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener('abort', abort);
    controller.signal.removeEventListener('abort', release);
    // Dispose before iterator.return(): a blocked decoder pump must be woken before waiting for its generator.
    input?.dispose();
    current?.close(); upcoming?.close();logo?.close();
    if (iterator) void iterator.return().catch(() => {});
    if (output && output.state !== 'finalized') void output.cancel().catch(() => {});
    if (canvas) { canvas.width = 1; canvas.height = 1; }
    parts.clear();
  }
}
