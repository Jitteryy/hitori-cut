import { getVideoMetadata } from '../analyze';
import { loadFeedback, recordImported } from '../discovery';
import { downloadClip, importClip } from '../kuaishou-api';
import { fetchLibrary } from '../metro-feed';
import { announce, claim, occupied } from '../one-job';
import { cancelEncoder, exportVideo, replaceSound } from '../render';
import { NEED, roomFor, tighter } from '../room';
import { saveFolder } from '../save-folder';
import { listSounds, loadSound } from '../sound-library';
import { linkVideo, saveVideo, shelfRoom } from '../video-archive';
import { folder } from '../youtube/render';
import { keepAwake } from './awake';
import { deliver } from './deliver';
import { openKit, readKit } from './kit';
import { fetchFacts } from './known';
import { readMemory, writeMemory } from './memory';
import { createRunner } from './runner';
import { inspectPieces, scanVideo } from './scan';
import { makeReelSound } from './sound/reel-sound';

/** The clips of the feed as they are now. */
export const freshClips = async (signal: AbortSignal) => (await fetchLibrary(AbortSignal.any([signal, AbortSignal.timeout(20_000)]))).clips;

/** One runner for the page. It lives outside the screens, so switching tabs does not stop the work. */
export const runner = createRunner({
  kit: readKit, open: (kit, turns) => openKit(kit, loadSound, turns),
  library: freshClips,
  known: fetchFacts, feedback: loadFeedback,
  download: downloadClip,
  fetch: async (clip, signal, report) => (await importClip(clip, signal, (message, _canStop, progress) => report(message, progress))).file,
  scan: scanVideo, inspect: inspectPieces, render: exportVideo, stopRender: cancelEncoder,
  sound: makeReelSound, swap: (video, sound, duration, signal, progress) => replaceSound(video, sound, duration, { signal, onProgress: state => progress(state.progress) }),
  tune: async id => ({ file: await loadSound(id), name: readKit().tunes.find(t => t.soundId === id)?.name ?? (await listSounds()).find(s => s.id === id)?.name ?? 'Музыка' }),
  verify: getVideoMetadata, archive: saveVideo, deliver, link: linkVideo, claim,
  room: async () => { const own = await saveFolder.open(), { video, originals } = NEED.reel; return tighter(await roomFor(video, originals, folder, own), own ? null : await shelfRoom(video).catch(() => null)); },
  readMemory, writeMemory,
  used: clips => { for (const clip of clips) recordImported(clip.url, clip.title); },
  url: blob => URL.createObjectURL(blob), revoke: url => URL.revokeObjectURL(url),
  now: () => Date.now(), occupied: () => occupied('reel'),
});
announce('reel', () => !!runner.get().job);
keepAwake(runner.subscribe, () => !!runner.get().job);
