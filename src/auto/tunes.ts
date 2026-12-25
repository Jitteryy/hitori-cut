import { withTune, type Kit, type Tune } from './kit';
import type { Reel } from './runner';

type Heard = Reel['sound'];

/** The middle of a slider is the automatic balance. */
export const volumeLabel = (volume: number): string => volume === 1 ? 'Авто' : volume > 0 ? `${Math.round(volume * 100)}%` : 'Выключено';

/** Says honestly how the shots found their places. */
export function shotsNote({ shots, by, volumes }: Pick<Heard, 'shots' | 'by' | 'volumes'>): string {
  if (!volumes.shots) return 'Выстрелы выключены';
  if (by === 'none' || !shots) return 'Выстрелы не нашлись, в ролике их нет';
  return `Выстрелы: ${shots}, ${by === 'counter' ? 'по счётчику патронов' : by === 'flash' ? 'по вспышкам на экране' : by === 'mixed' ? 'по счётчику патронов, часть по вспышкам' : 'найдены по звуку. Проверь, совпадают ли с картинкой'}`;
}

/** What the person wants to hear in the finished reel. No tune is null. */
export type Wish = { tuneId: string | null; shots: number; music: number };
export const wishOf = ({ tune, volumes }: Pick<Heard, 'tune' | 'volumes'>): Wish => ({ tuneId: tune?.soundId ?? null, shots: volumes.shots, music: volumes.music });
export type SoundChange = { tuneId?: string | null; volumes?: { shots?: number; music?: number } };
/** Only what differs from the reel, or nothing. How loud the music is does not matter while there is none. */
export function soundChange(have: Wish, want: Wish): SoundChange | null {
  const volumes = { ...(want.shots !== have.shots ? { shots: want.shots } : {}), ...(want.tuneId !== null && want.music !== have.music ? { music: want.music } : {}) };
  const change: SoundChange = { ...(want.tuneId !== have.tuneId ? { tuneId: want.tuneId } : {}), ...(Object.keys(volumes).length ? { volumes } : {}) };
  return Object.keys(change).length ? change : null;
}
/** What was changed under a reel stays for the next ones. Everything else in the settings is left alone. */
export function keepChange(kit: Kit, { tuneId, volumes }: SoundChange, tunes: readonly Tune[]): Kit {
  const tune = tuneId ? [...kit.tunes, ...tunes].find(t => t.soundId === tuneId) : undefined;
  let next = tune ? withTune(kit, tune) : tuneId === null ? { ...kit, music: { ...kit.music, on: false } } : kit;
  if (volumes?.shots !== undefined) next = { ...next, shots: { on: volumes.shots > 0, volume: volumes.shots } };
  if (volumes?.music !== undefined) next = { ...next, music: { ...next.music, volume: volumes.music } };
  return next;
}

/** About tunes that are gone from the browser: what plays instead. */
export const lostNote = (lost: readonly string[], instead?: string): string =>
  `${lost.length > 1 ? 'Мелодий' : 'Мелодии'} ${lost.map(name => `«${name}»`).join(', ')} больше нет в браузере. ${instead ? `Вместо ${lost.length > 1 ? 'них' : 'неё'} играет «${instead}».` : 'Ролик выйдет без музыки.'}`;
