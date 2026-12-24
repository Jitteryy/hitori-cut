import { getVideoMetadata } from '../analyze';
import { loadFeedback, recordImported } from '../discovery';
import { downloadClip, importClip } from '../kuaishou-api';
import { fetchLibrary } from '../metro-feed';
import { cancelEncoder, exportVideo } from '../render';
import { saveVideo } from '../video-archive';
import { openKit, readKit } from './kit';
import { fetchFacts } from './known';
import { readMemory, writeMemory } from './memory';
import { createRunner } from './runner';
import { inspectPieces, scanVideo } from './scan';

/** One runner for the page. It lives outside the screens, so switching tabs does not stop the work. */
export const runner = createRunner({
  kit: readKit, open: openKit,
  library: async signal => (await fetchLibrary(AbortSignal.any([signal, AbortSignal.timeout(20_000)]))).clips,
  known: fetchFacts, feedback: loadFeedback,
  download: downloadClip,
  fetch: async (clip, signal, report) => (await importClip(clip, signal, (message, _canStop, progress) => report(message, progress))).file,
  scan: scanVideo, inspect: inspectPieces, render: exportVideo, stopRender: cancelEncoder,
  verify: getVideoMetadata, archive: saveVideo,
  readMemory, writeMemory,
  used: clips => { for (const clip of clips) recordImported(clip.url, clip.title); },
  url: blob => URL.createObjectURL(blob), revoke: url => URL.revokeObjectURL(url),
  now: () => Date.now(),
});
