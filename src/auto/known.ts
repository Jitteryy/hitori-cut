import type { Evidence, FightEvent, FightKind } from './events';
import type { Names } from './names';
import type { Scan } from './scan';
import type { Range } from './shots';
import { patiently } from '../ask';

/**
 * Kills counted beforehand. A job on GitHub looks through the clips of the feed with the very rules of this page and
 * publishes plain numbers, never a picture. They decide which clip to download first: after the download the page looks for itself.
 */
export type Facts = Pick<Scan, 'duration' | 'width' | 'height' | 'fps' | 'clutter' | 'words' | 'shots' | 'jumps' | 'light' | 'events'> & {
  /** How good the best edit for a voice of the usual length is; 0 when there is none. */
  score: number;
  /** What somebody laid over the pieces of that edit. */
  names?: Names };
/** Raise it when the rules change: every clip is then looked through again, and until then older numbers still help to choose. */
export const RULES = 6;
const KINDS: readonly FightKind[] = ['elimination', 'knock', 'action', 'unclear'];
const LIBRARY = 'https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-fights/fights.json';

const short = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;
/** One clip as short lists of numbers. */
export function packFacts({ duration, width, height, fps, clutter, words, shots, jumps, light, events, score, names }: Facts): unknown {
  const ranges = (list: readonly Range[]) => list.map(r => [short(r.start), short(r.end)]);
  return {
    d: short(duration), w: width, h: height, f: short(fps, 1), c: short(clutter, 3), q: short(score), ...(names ? { n: [short(names.cut, 3), Number(names.left)] } : {}), o: words.times.length ? [ranges(words.times), short(words.top, 3), short(words.bottom, 3)] : 0,
    s: ranges(shots), j: jumps.map(t => short(t)), l: btoa(String.fromCharCode(...light.map(v => Math.min(255, Math.max(0, Math.round(v)))))),
    e: events.map(e => [KINDS.indexOf(e.kind), short(e.start), short(e.action), short(e.result), short(e.end), short(e.confidence), Number(e.own), e.evidence.includes('reward') ? 1 : 0, ...(e.area ? [e.area.left, e.area.top, e.area.right, e.area.bottom].map(v => short(v, 3)) : [])]),
    ...(events.some(e => e.calm !== undefined) ? { b: events.map(e => e.calm === undefined ? -1 : short(e.calm)) } : {}),
    ...(events.some(e => e.visible !== undefined) ? { v: events.map(e => e.visible === undefined ? -1 : Math.round(e.visible * 100)) } : {}),
  };
}
/** The page dates and counts the fights itself. How clearly the cheat is drawn was judged beforehand, and is found again by the time. */
export function withSight(scan: Scan, facts: Facts | undefined): Scan {
  const judged = facts?.events.filter(e => e.visible !== undefined) ?? [];
  if (!judged.length) return scan;
  return { ...scan, events: scan.events.map(e => {
    const near = judged.reduce((a, b) => Math.abs(b.result - e.result) < Math.abs(a.result - e.result) ? b : a);
    return Math.abs(near.result - e.result) < .45 ? { ...e, visible: near.visible } : e;
  }) };
}
/** The same recording dated by the numbers counted beforehand, provided that the page has just seen the same kills in it. The two looks differ by up to a tenth of a second. */
export function asCounted(scan: Scan, facts: Facts | undefined): Scan | undefined {
  if (!facts || !scan.events.length || Math.abs(facts.duration - scan.duration) > .1) return undefined;
  const twin = (e: FightEvent) => scan.events.find(o => o.own && o.kind === e.kind && Math.abs(o.result - e.result) < .3);
  const sure = facts.events.filter(e => e.own && (e.kind === 'elimination' || e.kind === 'knock')), met = sure.filter(twin).length;
  if (met < 2 || met < sure.length * .8) return undefined;
  // A kill is as sure as the better of the two looks at it.
  return { ...scan, shots: facts.shots, jumps: facts.jumps, events: facts.events.map(e => ({ ...e, sourceId: scan.events[0].sourceId, confidence: Math.max(e.confidence, e.own && twin(e)?.confidence || 0) })) };
}

const number = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
const list = (v: unknown, most: number): unknown[] => { if (!Array.isArray(v) || v.length > most) throw new Error('list'); return v; };
const need = (v: unknown, min: number, max: number): number => { if (!number(v, min, max)) throw new Error('number'); return v; };
function readFacts(id: string, value: unknown): Facts {
  const { d, w, h, f, c, q, n, o, s, j, l, e, v, b } = value as Record<string, unknown>, duration = need(d, 1, 700), at = (v: unknown) => need(v, 0, duration + 1);
  const ranges = (v: unknown): Range[] => list(v, 400).map(r => { const [start, end] = list(r, 2); return { start: at(start), end: at(end) }; });
  const words = o ? list(o, 3) : null, names = n === undefined ? null : list(n, 2), sights = v === undefined ? [] : list(v, 600).map(x => need(x, -1, 100)), calms = b === undefined ? [] : list(b, 600).map(x => need(x, -1, 9));
  return {
    duration, width: need(w, 16, 8192), height: need(h, 16, 8192), fps: need(f, 0, 240), clutter: need(c, 0, 1), score: need(q, 0, 100), ...(names ? { names: { cut: need(names[0], 0, 1), left: names[1] === 1 } } : {}),
    words: words ? { times: ranges(words[0]), top: need(words[1], 0, 1), bottom: need(words[2], 0, 1) } : { times: [], top: 0, bottom: 0 },
    shots: ranges(s), jumps: list(j, 3000).map(at), light: typeof l === 'string' && l.length < 4000 ? [...atob(l)].map(x => x.charCodeAt(0)) : [],
    events: list(e, 600).map((row, i): FightEvent => {
      const [kind, start, action, result, end, confidence, own, reward, ...area] = list(row, 12), evidence: Evidence[] = kind === 2 ? ['shots'] : reward ? ['notice', 'reward'] : ['notice'];
      return { id: `${id}-${i}`, sourceId: id, kind: KINDS[need(kind, 0, 3)], start: at(start), action: at(action), result: at(result), end: at(end), confidence: need(confidence, 0, 1), evidence, own: own === 1,
        area: area.length === 4 ? { left: need(area[0], 0, 1), top: need(area[1], 0, 1), right: need(area[2], 0, 1), bottom: need(area[3], 0, 1) } : null, ...(sights[i] >= 0 ? { visible: sights[i] / 100 } : {}), ...(calms[i] >= 0 ? { calm: calms[i] } : {}) };
    }),
  };
}
/** A damaged clip is left out: the page then simply knows nothing about it. */
export function parseFacts(value: unknown): Map<string, Facts> {
  const found = new Map<string, Facts>(), clips = (value as { version?: unknown; clips?: unknown } | null)?.version === 1 ? (value as { clips?: unknown }).clips : null;
  if (clips && typeof clips === 'object') for (const [id, row] of Object.entries(clips).slice(-3000)) {
    if (!/^3x[a-z0-9]{13}$/.test(id) || !row || typeof row !== 'object' || !('e' in row)) continue;
    try { found.set(id, readFacts(id, row)); } catch { /* The clip stays unknown. */ }
  }
  return found;
}
/** Never an error: without these numbers the search works as before, only longer. */
export async function fetchFacts(signal: AbortSignal, pauses?: readonly number[]): Promise<Map<string, Facts>> {
  // The films start only when all lists are here, so nobody waits long for this one.
  const limit = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  try {
    return await patiently(async () => {
      const answer = await fetch(LIBRARY, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache', signal: limit });
      if (!answer.ok) throw new Error(String(answer.status));
      return parseFacts(await answer.json());
    }, limit, pauses);
  } catch { return new Map(); }
}
