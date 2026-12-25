import { parseLibrary, type Clip } from '../metro-feed';

// scripts/metro_matches.py looks for whole matches and publishes this list next to the library of short clips. Rows have the same fields.
const MATCHES = 'https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-index/matches.json';
/** Whole matches of the feed, eight minutes and longer. Empty as long as nobody has found one: then the film is made out of several clips. */
export async function loadMatches(signal: AbortSignal): Promise<Clip[]> {
  const response = await fetch(MATCHES, { signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('Список целых каток недоступен.');
  return parseLibrary(await response.json(), 2400).clips;
}
