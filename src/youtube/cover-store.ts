/** Covers of the finished films, for the list and for a second download. They lie in a cache of their own: small pictures, only the newest ones. */
const NAME = 'hitori-cut-covers', MOST = 16, keyOf = (id: string) => new Request(`${location.origin}/hitori-cut-cover/${encodeURIComponent(id)}`);
export async function keepCover(id: string, cover: Blob): Promise<void> {
  const cache = await caches.open(NAME);
  await cache.put(keyOf(id), new Response(cover, { headers: { 'content-type': 'image/jpeg' } }));
  const keys = await cache.keys();
  for (const key of keys.slice(0, -MOST)) await cache.delete(key);
}
/** Null when there is none any more. */
export const loadCover = async (id: string): Promise<Blob | null> => { try { return await (await (await caches.open(NAME)).match(keyOf(id)))?.blob() ?? null; } catch { return null; } };
