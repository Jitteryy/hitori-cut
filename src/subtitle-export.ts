import { drawSubtitle, subtitleAt, type SubtitleWord } from './subtitles';

/** Integer output frame numbers avoid drift across cuts and continue ticking while the source frame is held. */
export function frameSubtitle(words: readonly SubtitleWord[] | undefined, frame: number, fps: number): string {
  return words?.length ? subtitleAt(words, frame / fps) : '';
}

export function subtitleRuns(words: readonly SubtitleWord[], firstFrame: number, count: number, fps: number) {
  const runs: { text: string; start: number; end: number }[] = [];
  for (let i = 0; i < count; i++) {
    const text = frameSubtitle(words, firstFrame + i, fps);
    const prev = runs.at(-1);
    if (prev && prev.text === text) prev.end++;
    else runs.push({ text, start: i, end: i + 1 });
  }
  return runs;
}

export type SubtitleLayer = { path: string; y: number };
const MAX_TRACK_BYTES = 32 * 1024 * 1024;

/** One concat demuxer input per clip, never one FFmpeg input/filter per word. Only generated numeric filenames enter the list. */
export async function prepareSubtitleLayer(words: readonly SubtitleWord[] | undefined, firstFrame: number,
  frames: number, fps: number, width: number, height: number, root: string,
  write: (path: string, data: string | Uint8Array<ArrayBuffer>) => Promise<void>, signal: AbortSignal): Promise<SubtitleLayer | undefined> {
  if (!words?.length) return;
  const runs = subtitleRuns(words, firstFrame, frames, fps);
  if (!runs.some(run => run.text)) return;
  // Crop only transparent margins. An even Y origin also aligns the 4:2:0 overlay chroma grid.
  const short = Math.min(width, height);
  const y = 2 * Math.floor((0.90 * height - 0.14 * short) / 2);
  const bottom = 2 * Math.ceil((0.90 * height + 0.055 * short) / 2);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = bottom - y;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Не удалось создать слой субтитров.');
    const names = new Map<string, string>();
    const lines = ['ffconcat version 1.0'];
    let bytes = 0;
    for (const run of runs) {
      signal.throwIfAborted();
      let name = names.get(run.text);
      if (!name) {
        name = `sub-${names.size}.png`;
        ctx.clearRect(0, 0, width, canvas.height);
        ctx.save();
        try {
          ctx.translate(0, -y);
          if (run.text) drawSubtitle(ctx, width, height, run.text);
        } finally { ctx.restore(); }
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Не удалось сохранить слой субтитров.')), 'image/png'));
        bytes += blob.size;
        if (bytes > MAX_TRACK_BYTES) throw new Error('Слой субтитров превышает лимит памяти (32 МиБ на фрагмент).');
        const data = new Uint8Array(await blob.arrayBuffer());
        signal.throwIfAborted();
        await write(`${root}/${name}`, data);
        names.set(run.text, name);
      }
      // ffconcat stores microseconds: difference the rounded boundaries so tiny errors never accumulate.
      const us = Math.round(run.end * 1e6 / fps) - Math.round(run.start * 1e6 / fps);
      lines.push(`file ${name}`, `option framerate ${fps}`, `duration ${(us / 1e6).toFixed(6)}`);
    }
    const path = `${root}/subtitles.txt`;
    await write(path, lines.join('\n') + '\n');
    return { path, y };
  } finally { canvas.width = canvas.height = 1; }
}
