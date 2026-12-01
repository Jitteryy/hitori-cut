import type { FFmpeg } from '@ffmpeg/ffmpeg';

// Match complete libavfilter diagnostics, never a substring of an input tag.
const black = /^\[blackdetect @ 0x[\da-f]+\] black_start:(\S+) black_end:(\S+) black_duration:(\S+)$/;
const quietStart = /^\[silencedetect @ (0x[\da-f]+)\] silence_start: (\S+)$/;
const quietEnd = /^\[silencedetect @ (0x[\da-f]+)\] silence_end: (\S+) \| silence_duration: (\S+)$/;

export async function detectOpeningTrim(ff: Pick<FFmpeg, 'on' | 'off' | 'exec'>, path: string, hasAudio: boolean,
  duration: number, fps: 30 | 60, signal: AbortSignal): Promise<number> {
  signal.throwIfAborted();
  if (!Number.isFinite(duration) || duration <= 1) return 0;
  let blackEnd = 0, silentEnd = 0, silentFilter = '';
  function log({ message }: { message: string }) {
    const b = black.exec(message);
    if (b && Number(b[1]) === 0) blackEnd = Math.min(Number(b[2]), Number(b[3]));
    const s = quietStart.exec(message);
    if (s) silentFilter = Number(s[2]) === 0 ? s[1] : '';
    const e = quietEnd.exec(message);
    if (e && e[1] === silentFilter) {
      silentEnd = Math.min(Number(e[2]), Number(e[3]));
      silentFilter = '';
    }
  }
  ff.on('log', log);
  try {
    const status = await ff.exec(['-hide_banner', '-nostats', '-xerror', '-t', '1.5', '-i', path,
      '-map', '0:v:0', '-vf', 'blackdetect=d=0.3:pic_th=0.999:pix_th=0.01',
      ...(hasAudio ? ['-map', '0:a:0', '-af', 'silencedetect=n=-60dB:d=0.3'] : ['-an']),
      '-map_metadata', '-1', '-f', 'null', '-'], 30_000, { signal });
    signal.throwIfAborted();
    const end = hasAudio ? Math.min(blackEnd, silentEnd) : blackEnd;
    if (status !== 0 || !Number.isFinite(end) || end < 0.3) return 0;
    return Math.floor(Math.min(1, duration - 1, end - 0.08) * fps) / fps;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && error.name === 'AbortError') throw error;
    return 0;
  } finally {
    ff.off('log', log);
  }
}
