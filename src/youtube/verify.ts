import { StoryProblem } from './contracts';

/** What the plan promised. */
export type Promised = { seconds: number; width: number; height: number; fps: number };
/** What is wrong with the finished file, or null. Only numbers, so the rules can be tested without a browser. */
export function filmFault(wanted: Promised, found: { seconds: number; width: number; height: number; sound: number; first: number | null; last: number | null }): string | null {
  const near = 1.5 / wanted.fps + .05;
  if (found.width !== wanted.width || found.height !== wanted.height) return `размер картинки ${found.width}×${found.height} вместо ${wanted.width}×${wanted.height}`;
  if (Math.abs(found.seconds - wanted.seconds) > near) return `длится ${found.seconds.toFixed(1)} с вместо ${wanted.seconds.toFixed(1)}`;
  if (!found.sound) return 'в нём нет звука';
  if (Math.abs(found.sound - wanted.seconds) > near + .1) return `звук длится ${found.sound.toFixed(1)} с вместо ${wanted.seconds.toFixed(1)}`;
  if (found.first === null || found.first > near) return 'первый кадр не открывается';
  if (found.last === null || found.last < wanted.seconds - near) return 'последний кадр не открывается';
  return null;
}

/** Opens the finished file the way a player does. A file that does not keep the promise is never given away. */
export async function checkFilm(file: Blob, wanted: Promised, signal: AbortSignal): Promise<void> {
  const mb = await import('mediabunny'), input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) }), bad = (why: string) => new StoryProblem(`Готовый файл не прошёл проверку: ${why}. Такой не отдаю, собери ещё раз.`);
  try {
    signal.throwIfAborted();
    const video = await input.canRead() ? await input.getPrimaryVideoTrack() : null, audio = video && await input.getPrimaryAudioTrack();
    if (!video || !await video.canDecode()) throw bad('видео не открывается');
    const sink = new mb.VideoSampleSink(video), seconds = await input.computeDuration([video]);
    const shown = async (time: number) => { const sample = await sink.getSample(time); try { return sample ? sample.timestamp : null; } finally { sample?.close(); } };
    signal.throwIfAborted();
    const heard = audio && await audio.canDecode() ? await new mb.AudioSampleSink(audio).getSample(seconds / 2) : null, sound = heard && audio ? await input.computeDuration([audio]) : 0;
    heard?.close(); signal.throwIfAborted();
    const fault = filmFault(wanted, { seconds, width: await video.getDisplayWidth(), height: await video.getDisplayHeight(), sound, first: await shown(await video.getFirstTimestamp()), last: await shown(Math.max(0, seconds - .5 / wanted.fps)) });
    signal.throwIfAborted();
    if (fault) throw bad(fault);
  } finally { input.dispose(); }
}
