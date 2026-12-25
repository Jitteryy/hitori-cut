import { getVideoMetadata } from '../analyze';
import { readKit } from '../auto/kit';
import { fetchFacts } from '../auto/known';
import { freshClips, runner } from '../auto/live';
import { inspectPieces, scanVideo } from '../auto/scan';
import { readCounter } from '../auto/sound/shots';
import { loadFeedback } from '../discovery';
import { downloadClip } from '../kuaishou-api';
import { announce, occupied } from '../one-job';
import { loadSound } from '../sound-library';
import { saveVideo } from '../video-archive';
import { lookCloser } from './closer';
import { addAside, readAside, readPast, writePast } from './keep';
import { filmTrouble, renderYouTube } from './render';
import { createFilmRunner } from './runner';
import { speak } from './speech';
import { findStills } from './stills';
import { checkFilm } from './verify';

/** One runner for the page. It lives outside the screens, so switching tabs does not stop the work. */
export const filmRunner = createFilmRunner({
  kit: readKit, memory: () => runner.get().memory, note: runner.note,
  library: freshClips, known: fetchFacts, feedback: loadFeedback, download: downloadClip,
  seconds: async (file, signal) => (await getVideoMetadata(file, signal)).duration,
  scan: scanVideo, stills: findStills, closer: lookCloser, inspect: (file, pieces, signal) => inspectPieces(file, pieces, signal, true), watch: readCounter, speak, song: loadSound,
  trouble: filmTrouble, render: renderYouTube, verify: checkFilm, archive: saveVideo,
  readPast, writePast, aside: readAside, putAside: id => addAside(id),
  url: blob => URL.createObjectURL(blob), revoke: url => URL.revokeObjectURL(url),
  now: () => Date.now(), occupied: () => occupied('film'),
});
announce('film', () => !!filmRunner.get().job);
