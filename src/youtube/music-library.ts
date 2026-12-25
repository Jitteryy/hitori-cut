/** Free music that is part of the site, for the long video. A song of the person's own collection may bring a claim on YouTube, these do not. */
export type SiteTune = { id: `site-${string}`; name: string; /** Where it fits. */ mood: 'fight' | 'road'; file: string; seconds: number; /** Author and licence, as they stand in the description. */ credit: string };
const tune = (id: string, name: string, mood: SiteTune['mood'], seconds: number, title: string, author: string): SiteTune => ({ id: `site-${id}`, name, mood, file: `${id}.ogg`, seconds, credit: `${title}, ${author}, CC0 1.0` });
/** All of them are given to everybody by their authors (CC0 1.0): the pages with the proof are in public/licenses/music-CC0.txt. Neighbours differ in mood or author, so films one after another do too. Made by scripts/build-tunes.py, cut so that the end leads to the beginning. */
export const SITE_TUNES: readonly SiteTune[] = [
  tune('hard-mode', 'Жёсткий режим', 'fight', 102.8, 'Hard Mode', 'HoliznaCC0'),
  tune('system-overload', 'Перегрузка', 'fight', 112.6, 'System Overload', 'Alexander Ehlers (T&T)'),
  tune('tension', 'Напряжение', 'road', 149.7, 'Tension In The Air', 'HoliznaCC0'),
  tune('the-hunt', 'Охота', 'fight', 124.3, 'The Hunt', 'Sudocolon'),
  tune('wicked-beast', 'Злой зверь', 'fight', 91.7, 'Wicked Beast', 'Alexander Ehlers (T&T)'),
  tune('nocturnal', 'Ночная катка', 'road', 107, 'Nocturnal', 'HoliznaCC0'),
  tune('ninth-circle', 'Девятый круг', 'fight', 136.4, 'The 9th Circle', 'Joth'),
  tune('ai-fight', 'Бой машин', 'fight', 128.4, 'AI Fight', 'Alexander Ehlers (T&T)'),
];
export const isSiteTune = (id: string | null | undefined): id is SiteTune['id'] => !!id && id.startsWith('site-');
/** Another one for every film. Null as long as there are none. */
export const tuneFor = (seed: number): SiteTune | null => SITE_TUNES.length ? SITE_TUNES[Math.abs(Math.floor(seed)) % SITE_TUNES.length] : null;
/** A tune that takes longer is not worth waiting for. */
const LOADING = 20_000;
export async function loadSiteTune(id: string, signal?: AbortSignal): Promise<File> {
  const tune = SITE_TUNES.find(t => t.id === id);
  if (!tune) throw new Error('Этой мелодии на сайте больше нет.');
  const response = await fetch(new URL(`music/${tune.file}`, document.baseURI), { signal: AbortSignal.any([AbortSignal.timeout(LOADING), ...(signal ? [signal] : [])]) });
  if (!response.ok) throw new Error(`Мелодия «${tune.name}» не загрузилась.`);
  return new File([await response.blob()], tune.file, { type: response.headers.get('content-type') ?? 'audio/ogg' });
}
