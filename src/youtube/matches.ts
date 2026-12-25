import { MAX_IMPORT_BYTES } from '../kuaishou-api';
import { patiently } from '../ask';
import { parseLibrary, type Clip } from '../metro-feed';

// scripts/metro_matches.py looks for whole matches and publishes this list next to the library of short clips. Rows have the same fields and `b`, the size in megabytes.
const MATCHES = 'https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-index/matches.json';
/** Eight minutes and longer: a shorter recording is a clip. */
export const SHORTEST_MATCH = 480, LONGEST_MATCH = 2400;
export type Match = Clip & { /** Zero when nobody has measured the file. */ bytes: number };

/** Kuaishou gives long recordings only in full size, 115 to 490 MB in December 2026. What the editor would refuse to load is of no use here, so it never gets on the list. */
export function parseMatches(value: unknown, heaviest = MAX_IMPORT_BYTES): Match[] {
  const rows = (value as { items?: unknown } | null)?.items, weight = new Map<unknown, number>();
  if (Array.isArray(rows)) for (const row of rows as ({ id?: unknown; b?: unknown } | null)[]) if (typeof row?.b === 'number' && row.b > 0) weight.set(row.id, row.b * 1024 ** 2);
  return parseLibrary(value, LONGEST_MATCH).clips.map(clip => ({ ...clip, bytes: weight.get(clip.id) ?? 0 }))
    .filter(clip => clip.duration >= SHORTEST_MATCH && clip.ratio >= 1.2 && clip.bytes <= heaviest);
}
/** Whole matches of the feed. Empty as long as nobody has found one: then the film is made out of several clips. */
export async function loadMatches(signal: AbortSignal, pauses?: readonly number[]): Promise<Match[]> {
  // All tries together: a server that says nothing is not waited for again.
  const limit = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  return patiently(async () => {
    const response = await fetch(MATCHES, { signal: limit, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' });
    if (response.status === 404) return [];
    if (!response.ok) throw new Error('Список целых каток недоступен.');
    return parseMatches(await response.json());
  }, limit, pauses);
}
