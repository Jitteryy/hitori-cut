export const FULL_INTERMEDIATE_LIMIT = 250 * 1024 * 1024;
export const ceilingFrame = (seconds: number, fps: number) => Math.ceil(seconds * fps - 1e-9);

/** Count PCM only for the gameplay; held frames need no PCM intermediate. */
export function fullVideoBitrate(duration: number, gameplayDuration = duration): number {
  const reserve = gameplayDuration * 48_000 * 2 * 4 + 12 * 1024 * 1024;
  const bitrate = Math.min(12_000_000, Math.floor((FULL_INTERMEDIATE_LIMIT - reserve) * 8 / duration / 1.15));
  if (!Number.isFinite(duration) || duration < 0.2 || !Number.isFinite(bitrate) || bitrate < 1_000_000) {
    throw new Error('Музыка и видео не помещаются в лимит 250 МиБ. Выберите более короткую дорожку.');
  }
  return bitrate;
}

/** Same preflight as the renderer. musicSeconds is the selected track duration minus its start. */
export function editedOutputIssue(videoSeconds: number, musicSeconds: number, fps: 30 | 60): string | null {
  const video = ceilingFrame(videoSeconds, fps) / fps;
  const output = Math.max(video, ceilingFrame(musicSeconds, fps) / fps);
  try { fullVideoBitrate(output, video); return null; }
  catch (error) { return (error as Error).message; }
}
