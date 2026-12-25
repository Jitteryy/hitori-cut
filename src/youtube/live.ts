import { getVideoMetadata } from '../analyze';
import { readKit } from '../auto/kit';
import { fetchFacts } from '../auto/known';
import { freshClips, runner } from '../auto/live';
import { inspectPieces, scanVideo } from '../auto/scan';
import { readCounter } from '../auto/sound/shots';
import { loadFeedback } from '../discovery';
import { downloadClip } from '../kuaishou-api';
import { announce, claim, occupied } from '../one-job';
import { NEED, roomFor, tighter } from '../room';
import { saveFolder } from '../save-folder';
import { loadSound } from '../sound-library';
import { deleteVideo, linkVideo, loadVideo, saveVideo, shelfRoom } from '../video-archive';
import { lookCloser } from './closer';
import { keepCover } from './cover-store';
import { filmCovers } from './film-cover';
import { addAside, readAside, readPast, readStock, writePast, writeStock } from './keep';
import { loadMatches } from './matches';
import { isSiteTune, loadSiteTune, SITE_TUNES, tuneFor } from './music-library';
import { isRecorded } from './narrator';
import { filmTrouble, folder, letGo, renderYouTube } from './render';
import { createFilmRunner, type Tune } from './runner';
import { speak } from './speech';
import { findStills } from './stills';
import { checkFilm } from './verify';

const MORE = [3, 5];
/** With 'auto' every film gets the next tune of the site. As long as there is none, the tunes of the person take turns, and without them the film has no music. */
async function tune(wish: string, turn: number, signal: AbortSignal): Promise<Tune | null> {
  if (wish !== 'auto') return isSiteTune(wish) ? site(wish, signal) : { id: wish, file: await loadSound(wish) };
  const next = tuneFor(turn);
  if (next) try {
    const first = await site(next.id, signal);
    // Eleven minutes of one tune are too long: the matches after the first one get two others, not the ones of the films before and after.
    const more = (await Promise.all(MORE.map(step => site(tuneFor(turn + step)!.id, signal).catch(() => null)))).filter((t, i, all) => !!t && t.id !== first.id && all.findIndex(o => o?.id === t.id) === i) as Tune[];
    signal.throwIfAborted();
    return { ...first, credit: [first, ...more].map(t => t.credit).join('; '), more: more.map(t => t.file) };
  } catch (error) { if (signal.aborted) throw error; }
  const { tunes } = readKit();
  for (let i = 0; i < tunes.length; i++) { const { soundId } = tunes[(turn + i) % tunes.length]; try { return { id: soundId, file: await loadSound(soundId) }; } catch { /* The next one. */ } }
  return null;
}
const site = async (id: string, signal: AbortSignal): Promise<Tune> => ({ id, file: await loadSiteTune(id, signal), credit: SITE_TUNES.find(t => t.id === id)?.credit });

/* The laptop must not fall asleep in the middle of a film. The browser lets the lock go when another tab is opened, so it is asked for again. */
let needed = 0, lock: Promise<WakeLockSentinel | undefined> | null = null;
const light = () => { if (needed && document.visibilityState === 'visible') lock = navigator.wakeLock?.request('screen').catch(() => undefined) ?? null; };
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', light);
function awake(): () => void {
  let on = true;
  if (!needed++) light();
  return () => { if (!on) return; on = false; if (!--needed) { void lock?.then(l => l?.release()).catch(() => {}); lock = null; } };
}

/** One runner for the page. It lives outside the screens, so switching tabs does not stop the work. */
export const filmRunner = createFilmRunner({
  kit: readKit, memory: () => runner.get().memory, note: runner.note, stock: readStock, writeStock,
  library: freshClips, matches: loadMatches, known: fetchFacts, feedback: loadFeedback, download: downloadClip,
  seconds: async (file, signal) => (await getVideoMetadata(file, signal)).duration,
  scan: scanVideo, stills: findStills, closer: lookCloser, inspect: (file, pieces, signal) => inspectPieces(file, pieces, signal, true), watch: readCounter, speak, says: isRecorded, tune,
  trouble: filmTrouble, render: renderYouTube, verify: checkFilm, cover: filmCovers, keepCover,
  archive: saveVideo, drop: deleteVideo, save: async (files, inside) => await saveFolder.state() ? saveFolder.place(files, inside) : null, link: linkVideo, copy: loadVideo, letGo, claim,
  room: async quality => { const own = await saveFolder.open(), video = NEED.film[quality]; return tighter(await roomFor(video, NEED.film.originals, folder, own), own ? null : await shelfRoom(video).catch(() => null)); },
  readPast, writePast, aside: readAside, putAside: id => addAside(id),
  url: blob => URL.createObjectURL(blob), revoke: url => URL.revokeObjectURL(url),
  now: () => Date.now(), occupied: () => occupied('film'), awake,
});
announce('film', () => { const { job, chain } = filmRunner.get(); return !!job || !!chain; });
