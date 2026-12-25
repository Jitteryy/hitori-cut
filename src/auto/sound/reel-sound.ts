import { RATE, type ReelSound, type ShotsFound, type SoundRequest, type Stereo } from './contracts';
import type { GunKit } from './gunshots';
import type { MixMessage, Mixed, MixOrder } from './mix.worker';
import type { MusicMap } from './music-start';
import { findShots } from './shots';

const abortError = () => new DOMException('Звук остановлен.', 'AbortError');
/** Longer than this a tune takes half a gigabyte once it is decoded. */
const LONGEST_TUNE = 12 * 60;

/**
 * The browser decodes to 48 kHz. Chrome and FFmpeg both drop the empty start that an MP3 encoder adds, sample for sample,
 * so the words of the narration stand where the captions expect them.
 */
async function decode(file: Blob): Promise<{ sound: Stereo; mono: boolean }> {
  const audio = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await file.arrayBuffer()), mono = audio.numberOfChannels < 2;
  // Copies: they go to another thread as a whole.
  return { sound: [audio.getChannelData(0).slice(), audio.getChannelData(mono ? 0 : 1).slice()], mono };
}
async function decodeTune({ file, name }: NonNullable<SoundRequest['tune']>): Promise<Stereo> {
  const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny'), input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) }), seconds = await input.computeDuration().catch(() => 0).finally(() => input.dispose());
  if (seconds > LONGEST_TUNE) throw new Error(`Мелодия «${name}» длиннее ${LONGEST_TUNE / 60} минут. Выбери покороче.`);
  try { return (await decode(file)).sound; } catch { throw new Error(`Мелодия «${name}» не открывается. Выбери другую или сохрани её в MP3.`); }
}

export type Guns = { sprite: Float32Array; kit: GunKit };
let guns: Promise<Guns> | null = null;
/** The clean gunshots of the site, read once. */
export function loadGuns(): Promise<Guns> {
  // Without a limit a connection that stands still would hold the video for ever.
  const asset = async (name: string) => { const answer = await fetch(`${import.meta.env.BASE_URL}sounds/${name}`, { signal: AbortSignal.timeout(60_000) }); if (!answer.ok) throw new Error(String(answer.status)); return answer; };
  guns ??= (async () => {
    const [kit, sound] = await Promise.all([asset('gunshots.json').then(a => a.json() as Promise<GunKit>), asset('gunshots.ogg').then(a => a.blob())]);
    return { kit, sprite: (await decode(sound)).sound[0] };
  })().catch(error => { guns = null; console.warn('Звуки выстрелов:', error); throw new Error('Звуки выстрелов не загрузились. Проверь интернет и нажми ещё раз.'); });
  return guns;
}

/** What was learned about the last tunes: another reel with the same one is ready a second earlier. */
const maps = new Map<string, MusicMap>();
const keyOf = (file: File) => `${file.name}|${file.size}|${file.lastModified}`;

function mix(order: MixOrder, signal: AbortSignal): Promise<Mixed> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./mix.worker.ts', import.meta.url), { type: 'module' });
    const finish = (run: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(abortError()));
    const timer = setTimeout(() => finish(() => reject(new Error('Звук сводится слишком долго. Закрой тяжёлые вкладки и попробуй ещё раз.'))), 120_000);
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<MixMessage>) => finish(() => data.done ? resolve(data.done) : reject(new Error(data.problem)));
    worker.onerror = event => { event.preventDefault(); finish(() => reject(new Error(`Звук не свёлся. ${event.message}`))); };
    const { voice, tune, shots } = order;
    worker.postMessage(order, [...new Set([...voice, ...tune ?? [], ...shots.flatMap(s => s.original ?? [])].map(c => c.buffer as ArrayBuffer))]);
  });
}

/** The whole sound of a reel: the narration in front, the player's own shots, the tune behind them. Nothing else of the recording gets in. */
export async function makeReelSound({ pieces, voice, tune, seconds, volumes, kills, cuts, words, known, signal, onProgress }: SoundRequest): Promise<ReelSound> {
  let found: ShotsFound | null = known ?? null;
  if (!found && volumes.shots > 0) found = await findShots(pieces, signal, fraction => onProgress?.('Ловлю выстрелы', fraction));
  signal.throwIfAborted();
  onProgress?.('Свожу звук', null);
  const shots = volumes.shots > 0 ? found?.shots ?? [] : [], played = volumes.music > 0 ? tune : null;
  const [speech, melody, fire] = await Promise.all([
    decode(voice).catch(() => { throw new Error('Озвучка не открывается. Выбери её файл ещё раз.'); }),
    played && decodeTune(played), shots.some(s => !s.original) ? loadGuns() : null,
  ]);
  signal.throwIfAborted();
  const key = played && keyOf(played.file);
  // Shots stay as they are here: the next change of the volumes needs them again.
  const { map, voiceVolume, ...done } = await mix({
    voice: speech.sound, tune: melody, map: key ? maps.get(key) : undefined, shots: shots.map(s => s.original ? { ...s, original: [s.original[0].slice(), s.original[1].slice()] as const } : s), guns: fire,
    seconds, volumes, kills, cuts, words, names: { mix: 'Звук ролика', voice: 'Озвучка', shots: 'Выстрелы', music: played?.name ?? 'Музыка' },
  }, signal);
  if (key && map) { maps.delete(key); maps.set(key, map); if (maps.size > 8) maps.delete(maps.keys().next().value!); }
  // FFmpeg makes a mono file quieter when it spreads it over two channels, a player does not. The ready track is the same everywhere.
  return { ...done, voiceVolume: speech.mono ? null : voiceVolume, found };
}
