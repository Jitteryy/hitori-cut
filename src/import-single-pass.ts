import { buildClipCommand, buildFinalCommand } from './render';

/** Software fallback for a single premixed import. Keep raw clip frames and
 * float PCM inside FFmpeg instead of encoding and reading an intermediate. */
export function buildImportSinglePassCommand(options: Parameters<typeof buildClipCommand>[0], duration: number): string[] {
  const { settings, outputPath } = options;
  if (!settings.keepFullVideo || !settings.douyinExport || options.subtitleLayer || options.introLayer || options.originalAudioPath ||
      duration !== options.frames / settings.fps) {
    throw new Error('Single-pass export requires one complete premixed TikTok clip.');
  }
  const clip = buildClipCommand(options);
  const final = buildFinalCommand({ listPath: 'unused', outputPath, musicPath: null, settings, duration });
  const inputsEnd = clip.indexOf('-filter_complex_threads');
  const clipGraph = clip[clip.indexOf('-filter_complex') + 1];
  const finalStart = final.indexOf('-filter_complex_threads');
  const finalGraphIndex = final.indexOf('-filter_complex') + 1;
  // Fail closed if either builder changes its interface; never accidentally
  // feed the final filters unframed source video or bypass the watermark.
  if (inputsEnd < 0 || finalStart < 0 || !clipGraph.includes('[v]') || !clipGraph.includes('[a]') ||
      !final[finalGraphIndex].includes('[0:v:0]') || !final[finalGraphIndex].includes('[0:a:0]')) {
    throw new Error('Unexpected single-pass filter layout.');
  }
  const inputs = clip.slice(0, inputsEnd);
  // Input seek/limit for the recording come from the clip builder. Bound the
  // looped logo and generated silence independently on the original clip clock.
  let first = true;
  for (let i = 0; i < inputs.length; i++) {
    if (inputs[i] !== '-i') continue;
    if (!first) { inputs.splice(i, 0, '-t', duration.toFixed(6)); i += 2; }
    first = false;
    i++; // skip path
  }
  // Namespace clip-local labels, leaving numeric input stream selectors alone.
  const clipLabels = clipGraph.replace(/\[([a-zA-Z]\w*)\]/g, '[clip_$1]');
  const effects = final[finalGraphIndex].replace('[0:v:0]', '[clip_v]').replace('[0:a:0]', '[clip_a]');
  return [...inputs, ...final.slice(finalStart, finalGraphIndex), `${clipLabels};${effects}`, ...final.slice(finalGraphIndex + 1)];
}
