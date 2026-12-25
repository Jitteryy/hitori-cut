/** Free music that is part of the site, for the long video. A song of the person's own collection may bring a claim on YouTube, these do not. */
export type SiteTune = { id: `site-${string}`; name: string; /** Where it fits. */ mood: 'fight' | 'road'; file: string; seconds: number; /** Author and licence, as they stand in the description. */ credit: string };
export const SITE_TUNES: readonly SiteTune[] = [];
export const isSiteTune = (id: string | null | undefined): id is SiteTune['id'] => !!id && id.startsWith('site-');
/** Another one for every film. Null as long as there are none. */
export const tuneFor = (seed: number): SiteTune | null => SITE_TUNES.length ? SITE_TUNES[Math.abs(Math.floor(seed)) % SITE_TUNES.length] : null;
export async function loadSiteTune(id: string, signal?: AbortSignal): Promise<File> {
  const tune = SITE_TUNES.find(t => t.id === id);
  if (!tune) throw new Error('Этой мелодии на сайте больше нет.');
  const response = await fetch(new URL(`music/${tune.file}`, document.baseURI), { signal });
  if (!response.ok) throw new Error(`Мелодия «${tune.name}» не загрузилась.`);
  return new File([await response.blob()], tune.file, { type: response.headers.get('content-type') ?? 'audio/ogg' });
}
