import type { Input, InputVideoTrack, VideoSample, VideoSampleSink } from 'mediabunny';
import type { Area } from '../auto/events';
import { blackBorders, greyOf } from '../auto/borders';
import type { Guns } from '../auto/sound/reel-sound';
import { chooseEncoder } from '../native-video-quality';
import { StoryProblem, type RenderFiles, type YouTubeProject } from './contracts';
import { shotsOf } from './fire';
import { cameraAt as extraCameraAt, gradeAt } from './effects';
import { createEffectPainter } from './effects-paint';
import { RATE } from './mix';
import { montageOf } from './montage';
import { openPunches, type LookAhead } from './punch-paint';
import { LOOK } from './punch-sight';
import { cameraAt, createCamera, framingOf, openPainter, wordsUnder, type Framing } from './paint';
import { openMixer, SoundReader, type Track, type Said } from './sound';
import { checkProject, framesOf, goesOn, place, sourceTime, type Place } from './timeline';

export type FilmFiles = { recordings: readonly (readonly [string, File])[]; speech: readonly Said[]; music?: File; more?: readonly File[]; fire?: NonNullable<RenderFiles['fire']> & { guns: Guns } };
/** Takes the bytes of the file in any order. */
export type Sink = { write(position: number, data: Uint8Array<ArrayBuffer>): void };

export const AUDIO_BITRATE = 192_000;
/** What YouTube recommends, with a little more for the grass of this game. */
const best = ({ height, fps }: Pick<YouTubeProject, 'height' | 'fps'>): number => (height > 720 ? fps > 30 ? 12 : 8 : fps > 30 ? 7.5 : 5) * 1_000_000;
/** «Мои видео» takes 1 GB. A film that would grow over it gets less for every second, but never less than half. */
const ROOM = 940_000_000;
export const bitrateOf = (project: Pick<YouTubeProject, 'height' | 'fps'>, seconds = 0): number => Math.round(seconds ? Math.max(best(project) / 2, Math.min(best(project), (ROOM * 8 / seconds - AUDIO_BITRATE) / 1.05)) : best(project));
/** Bytes of the finished file, with room for a coder that takes more than it was given. */
export const sizeOf = (project: Pick<YouTubeProject, 'height' | 'fps'>, seconds: number): number => (bitrateOf(project, seconds) * 1.15 + AUDIO_BITRATE) * seconds / 8 + 4_000_000;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
/** `spent` seconds have passed since the first of these frames. */
export function buildingNote(done: number, total: number, spent: number): string {
  const left = done > 5 && spent > 8 ? spent / done * (total - done) : 0;
  return `Собираю видео: ${clock(done)} из ${clock(total)}${left > 90 ? `, осталось минут ${Math.round(left / 60)}` : left > 50 ? ', осталось около минуты' : left ? ', осталось меньше минуты' : ''}`;
}

/** Shots that one decoder reads in a row: it starts anew only for a jump back or far ahead. */
export function runsOf(places: readonly Place[]): number[] {
  let run = -1;
  return places.map(({ shot }, i) => {
    const before = places[i - 1]?.shot, ahead = before ? shot.from - (before.hold !== undefined ? before.from : before.to) : -1;
    return before?.sourceId === shot.sourceId && ahead > -.003 && ahead < 1.2 ? run : ++run;
  });
}
/**
 * How far to move the reading so that it falls between two frames of the recording. Read right at their borders,
 * tiny errors of the recording's clock would show one frame twice and drop the next one.
 */
export const steady = (frame: number, at: number, step: number, period: number): number => frame + Math.min(step, period) / 2 - at;
/** How far every place is read ahead. `shown` gives the time of the frame that a recording shows at a moment, `period` the length of its frames. */
export async function leadsOf(places: readonly Place[], fps: number, shown: (id: string, time: number) => Promise<number>, period: (id: string) => number): Promise<number[]> {
  const leads: number[] = [];
  for (const [i, { shot }] of places.entries()) {
    const before = places[i - 1]?.shot, on = goesOn(before, shot), last = leads[i - 1] ?? 0;
    // A held picture and the shots around it keep one reading, so nothing moves by a frame at the joint.
    leads.push(on && (shot.hold !== undefined || before!.speed === shot.speed) ? last : steady(await shown(shot.sourceId, shot.from + (on ? last : 0)), shot.from, shot.speed / fps, period(shot.sourceId)));
  }
  return leads;
}

/** Frames of one recording in order, from one moment on. Opened a little early, so the first frame is ready at the cut. */
class Reel {
  private readonly iterator: AsyncGenerator<VideoSample, void, unknown>;
  private current?: VideoSample; private upcoming?: VideoSample;
  readonly opened: Promise<void>;
  constructor(sink: VideoSampleSink, from: number, private readonly name: string) {
    this.iterator = sink.samples(from);
    this.opened = this.step().then(() => this.step());
    this.opened.catch(() => {});
  }
  private async step(): Promise<void> {
    if (this.current && !this.upcoming) { const next = await this.iterator.next(); this.upcoming = next.done ? undefined : next.value; return; }
    if (this.upcoming) { this.current?.close(); this.current = this.upcoming; this.upcoming = undefined; await this.step(); return; }
    const first = await this.iterator.next();
    this.current = first.done ? undefined : first.value;
  }
  /** The frame seen at a time that never goes back. After the last frame the last one stays. */
  async at(time: number): Promise<VideoSample> {
    await this.opened;
    if (!this.current) throw new StoryProblem(`Запись «${this.name}» обрывается на ${clock(time)}. Убери её или скачай заново.`);
    while (this.upcoming && this.upcoming.timestamp <= time + 1e-7) await this.step();
    return this.current;
  }
  async close(): Promise<void> {
    await this.opened.catch(() => {});
    this.current?.close(); this.upcoming?.close(); this.current = this.upcoming = undefined;
    await this.iterator.return();
  }
}

type Footage = { name: string; input: Input; track: InputVideoTrack; sink: VideoSampleSink; sound: SoundReader | null; seconds: number; period: number; width: number; height: number };

/** Looks at some bright moments that will be shown and finds out how to cut this recording to the frame. */
async function measure({ sink, width, height }: Footage, times: readonly number[], project: YouTubeProject, trim: number): Promise<Framing> {
  const w = Math.min(480, width), h = Math.max(16, Math.round(w * height / width)), ctx = new OffscreenCanvas(w, h).getContext('2d', { alpha: false, willReadFrequently: true })!, looks: Uint8Array[] = [];
  for await (const sample of sink.samplesAtTimestamps(times)) {
    if (!sample) continue;
    try { sample.draw(ctx, 0, 0, w, h); } finally { sample.close(); }
    looks.push(greyOf(ctx.getImageData(0, 0, w, h).data));
  }
  return framingOf(project, { width, height }, blackBorders(looks, w, h), trim);
}

/** Makes the whole MP4 in one go. Runs in a worker; stopping it means ending the worker. */
export async function makeFilm(project: YouTubeProject, files: FilmFiles, sink: Sink, tell: (share: number, note: string) => void): Promise<{ seconds: number }> {
  const mb = await import('mediabunny'), { width, height, fps } = project, places = place(project), total = framesOf(places), seconds = total / fps;
  const open = (file: File) => new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  tell(0, 'Открываю записи');
  const footage = new Map<string, Footage>();
  for (const [id, file] of files.recordings) {
    if (!project.shots.some(shot => shot.sourceId === id)) continue;
    const input = open(file), broken = (why: string): never => { throw new StoryProblem(`Запись «${file.name}» ${why}. Убери её или возьми другую.`); };
    try {
      const track = await input.canRead() ? await input.getPrimaryVideoTrack() ?? broken('без картинки') : broken('не открывается');
      if (!await track.canDecode()) broken('в формате, который этот браузер не читает');
      const rate = (await track.computePacketStats(240)).averagePacketRate;
      footage.set(id, {
        name: file.name, input, track, sink: new mb.VideoSampleSink(track), sound: files.fire ? null : await SoundReader.open(await input.getPrimaryAudioTrack()).catch(() => null),
        seconds: await input.computeDuration([track]), period: 1 / Math.min(240, Math.max(10, rate || 30)), width: await track.getDisplayWidth(), height: await track.getDisplayHeight(),
      });
    } catch (error) { if (error instanceof StoryProblem) throw error; console.warn('Запись:', error); broken('повреждена или скачалась не полностью'); }
  }
  checkProject(project, new Map([...footage].map(([id, f]) => [id, f.seconds])));
  const framings = new Map<string, Framing>();
  for (const [id, f] of footage) {
    const mine = places.filter(p => p.shot.sourceId === id), step = Math.max(1, mine.length / 8);
    framings.set(id, await measure(f, [...new Set(Array.from({ length: Math.max(4, Math.min(8, mine.length)) }, (_, i) => { const p = mine[Math.floor(i * step) % mine.length]; return Math.min(p.shot.to, p.shot.from + (i % 3) * .3); }))].sort((a, b) => a - b), project, project.trims?.[id] ?? 0));
  }

  // Known before the first frame is drawn, because the shots have to sound with the very pictures that show them.
  const clocks = new Map([...footage].map(([id, f]) => [id, new mb.EncodedPacketSink(f.track)])), only = { metadataOnly: true };
  const leads = await leadsOf(places, fps, async (id, time) => { const clock = clocks.get(id)!; return (await clock.getPacket(time + 1e-7, only) ?? await clock.getFirstPacket(only))?.timestamp ?? time; }, id => footage.get(id)!.period);

  const HEARD = .07;
  tell(.01, 'Слушаю звук и выравниваю громкость');
  const songInput = files.music && project.music ? open(files.music) : undefined, songTrack = songInput && await songInput.canRead() ? await songInput.getPrimaryAudioTrack() : null;
  const song = await SoundReader.open(songTrack);
  if (songInput && !song) throw new StoryProblem('Музыка не открывается. Возьми другой файл, лучше всего MP3 или M4A.');
  const game = files.fire ? { shots: shotsOf(places, fps, files.fire.seen, leads, files.fire.loud).shots, guns: files.fire.guns } : new Map([...footage].map(([id, f]) => [id, f.sound]));
  // A second tune that does not open is no reason to stop: the film has the first one.
  const others: Track[] = [], otherInputs: Input[] = [];
  if (song) for (const file of files.more ?? []) try {
    const input = open(file), track = (otherInputs.push(input), await input.getPrimaryAudioTrack()), reader = await SoundReader.open(track);
    if (reader) others.push({ reader, seconds: await input.computeDuration([track!]) });
  } catch (error) { console.warn('Музыка:', error); }
  const mixer = await openMixer(project, places, game, files.speech, song, songTrack ? await songInput!.computeDuration([songTrack]) : 0,
    share => tell(.01 + (HEARD - .01) * share, 'Слушаю звук и выравниваю громкость'), others);

  const pixels = (id: string, list: readonly Area[] = []) => { const { width: w, height: h } = footage.get(id)!; return list.map(({ left, top, right, bottom }) => ({ left: left * w, right: right * w, top: top * h, bottom: bottom * h })); };
  const seenAs = new Map([...footage.keys()].map(id => [id, { framing: framings.get(id)!, marks: pixels(id, project.marks?.[id]) }])), covers = new Map([...footage.keys()].map(id => [id, pixels(id, project.covers?.[id])]));
  const painter = await openPainter(project, places, card => wordsUnder(card, places, width, height, seenAs)), camera = createCamera(width, height), canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const effects = montageOf(project, places), extras = effects.length ? createEffectPainter(effects, width, height) : null;
  /** Reads ahead in every recording: small pictures as the film will show them, before anything is written on them. */
  const lookAhead: LookAhead = async (times, take) => {
    const small = new OffscreenCanvas(LOOK.width, LOOK.height).getContext('2d', { alpha: false, willReadFrequently: true })!, eye = createCamera(width, height), wanted = times.map(time => { const index = places.findIndex(p => time < p.start + p.seconds - 1e-6); return { time, index, source: index < 0 ? 0 : sourceTime(places[index], time) }; }).filter(w => w.index >= 0);
    small.scale(LOOK.width / width, LOOK.height / height); let done = 0;
    for (const [id, { sink }] of footage) {
      const mine = wanted.filter(w => places[w.index].shot.sourceId === id).sort((a, b) => a.source - b.source); let i = 0;
      for await (const sample of sink.samplesAtTimestamps(mine.map(w => w.source))) {
        const { time, index } = mine[i++]; if (++done % 20 === 0) tell(HEARD, 'Ищу место для надписей');
        if (!sample) continue;
        try { eye.draw(small, sample, framings.get(id)!, cameraAt(places, index, time), covers.get(id)!); } finally { sample.close(); }
        take(time, small.getImageData(0, 0, LOOK.width, LOOK.height).data);
      }
    }
    eye.dispose();
  };
  // A film without its written jokes is still a film.
  const jokes = await openPunches(project, effects, punch => wordsUnder(punch, places, width, height, seenAs), lookAhead).catch(error => { console.warn('Надписи:', error); return null; });
  const bitrate = bitrateOf(project, seconds), choice = await chooseEncoder(width, height, bitrate, fps, promise => promise);
  if (!choice) throw new StoryProblem('Этот браузер не умеет записывать видео такого размера. Выбери 720p или открой сайт в свежем Chrome или Edge на компьютере.');
  const output = new mb.Output({
    // The index goes to the beginning, where players and YouTube look for it first; its size is known beforehand.
    format: new mb.Mp4OutputFormat({ fastStart: 'reserve' }),
    target: new mb.StreamTarget(new WritableStream({ write: ({ position, data }: { position: number; data: Uint8Array<ArrayBuffer> }) => sink.write(position, data) }), { chunked: true, chunkSize: 4 * 1024 * 1024 }),
  });
  const written = new Uint8Array(total);
  let packets = 0, trouble: Error | undefined;
  const picture = new mb.VideoSampleSource({
    codec: 'avc', quality: new mb.Quality({ bitrate, bitrateMode: choice.bitrateMode }), hardwareAcceleration: choice.hardwareAcceleration, fullCodecString: choice.fullCodecString,
    latencyMode: 'quality', alpha: 'discard', keyFrameInterval: 2,
    onEncodedPacket({ timestamp }) {
      const index = Math.round(timestamp * fps);
      if (index < 0 || index >= total || Math.abs(timestamp - index / fps) > 2e-6 || written[index]) trouble ??= new Error('Видеокодек перепутал кадры. Обнови браузер и попробуй ещё раз.');
      else { written[index] = 1; packets++; }
    },
  });
  const sound = new mb.AudioSampleSource({ codec: 'aac', quality: new mb.Quality({ bitrate: AUDIO_BITRATE }) });
  output.addVideoTrack(picture, { frameRate: fps, maximumPacketCount: total });
  output.addAudioTrack(sound, { maximumPacketCount: Math.ceil(mixer.length / 1024) + 16 });
  await output.start();

  let given = 0;
  const addSound = async (until: number) => {
    while (given < mixer.length && given < until * RATE) {
      const [left, right] = await mixer.next(), data = new Float32Array(left.length * 2);
      if (!left.length) continue;
      data.set(left); data.set(right, left.length);
      const sample = new mb.AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: RATE, timestamp: given / RATE });
      given += left.length;
      try { await sound.add(sample); } finally { sample.close(); }
    }
  };

  const runs = runsOf(places), reels = new Map<number, Reel>(), begun = performance.now();
  const reel = (index: number) => {
    let r = reels.get(runs[index]);
    if (!r) { const { shot } = places[index], f = footage.get(shot.sourceId)!; reels.set(runs[index], r = new Reel(f.sink, shot.from, f.name)); }
    return r;
  };
  let drawn: VideoSample | undefined, drawnKey = '', told = 0;
  for (const [index, spot] of places.entries()) {
    const { shot, first, frames } = spot, framing = framings.get(shot.sourceId)!, hidden = covers.get(shot.sourceId)!, next = runs.indexOf(runs[index] + 1);
    if (index && runs[index] !== runs[index - 1]) { await reels.get(runs[index - 1])?.close(); reels.delete(runs[index - 1]); drawn = undefined; }
    for (let n = first; n < first + frames; n++) {
      const time = n / fps, sample = await reel(index).at(sourceTime(spot, time) + leads[index]), eye = cameraAt(places, index, time), push = extraCameraAt(effects, time, width / height), grade = gradeAt(effects, time);
      const key = `${eye.scale.toFixed(5)} ${eye.x} ${eye.y} ${painter.key(time)}${extras ? ` ${Object.values(push).map(v => v.toFixed(5))} ${Object.values(grade).map(v => v.toFixed(3))} ${extras.key(time)}` : ''}${jokes ? ` ${jokes.key(time)}` : ''}`;
      if (sample !== drawn || key !== drawnKey) {
        if (extras) extras.picture(ctx, push, grade, to => camera.draw(to as OffscreenCanvasRenderingContext2D, sample, framing, eye, hidden)); else camera.draw(ctx, sample, framing, eye, hidden);
        // The counter, the cards and the channel lie on top: rays and cinema bars would darken or cut them.
        extras?.draw(ctx, time); jokes?.draw(ctx, time); painter.draw(ctx, time); drawn = sample; drawnKey = key;
      }
      if (n % fps === 0) await addSound(time + 1);
      if (next >= 0 && places[next].first - n < fps / 2) reel(next);
      const out = new mb.VideoSample(canvas, { timestamp: time, duration: 1 / fps });
      // Waiting here keeps the queue of the encoder short.
      try { await picture.add(out); } finally { out.close(); }
      if (trouble) throw trouble;
      const now = performance.now();
      if (now - told > 250) { told = now; tell(HEARD + (.985 - HEARD) * (n + 1) / total, buildingNote((n + 1) / fps, seconds, (now - begun) / 1000)); }
    }
  }
  await addSound(Infinity);
  picture.close(); sound.close();
  tell(.985, 'Дописываю файл');
  await output.finalize();
  if (trouble) throw trouble;
  if (packets !== total) throw new Error('Видеокодек потерял часть кадров. Обнови браузер и попробуй ещё раз.');
  for (const r of reels.values()) await r.close();
  await mixer.close(); camera.dispose(); painter.dispose(); extras?.dispose(); jokes?.dispose();
  for (const { input } of footage.values()) input.dispose();
  songInput?.dispose(); for (const input of otherInputs) input.dispose();
  return { seconds };
}
