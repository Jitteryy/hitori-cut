import { ENTRY, list, need, short } from './known';
import type { Evidence, FightEvent, FightKind } from './events';
import type { Loudness } from './gunfire';
import type { Names } from './names';
import type { Scan } from './scan';
import type { Range } from './shots';
import type { Seen as Mark } from './sight';
import type { Seen } from './sound/place-shots';
import type { WeaponKind } from './sound/weapon';

/**
 * Everything the page finds out about one clip, found out beforehand on GitHub by the same code (scripts/metro-exact.ts). A film or a reel of such
 * a clip begins without looking through it. One small file for every clip, fetched together with the clip itself. It speaks of the very bytes
 * that were looked at: a file of another length is looked through here, like a clip that nobody knows.
 */
export type Exact = {
  /** Bytes of the file. */ size: number;
  /** The first look, and the same after the closer look at every result. */ scan: Scan; dated: Scan;
  /** What somebody laid over the picture, looked for in its whole width. */ names: Names;
  still: Range[];
  /** The player's own shots, read from the first to the last frame. */ watched: (Range & { seen: Seen })[];
};
/** Raise it when any of the rules behind these numbers change. Every clip is looked through again, and until then the page does it itself. */
export const EXACT = 1;

const KINDS: readonly FightKind[] = ['elimination', 'knock', 'action', 'unclear'], SIGNS: readonly Evidence[] = ['sign', 'reward', 'notice', 'counter', 'badge', 'shots'];
const WEAPONS: readonly WeaponKind[] = ['rifle', 'marksman', 'machinegun', 'smg', 'sniper', 'shotgun'], WAYS = [null, 'counter', 'flash'] as const;
const LIBRARY = 'https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-fights/clips/';
/** Frame times stay good to a millionth: a cut must fall on the same frame. */
const time = (v: number) => short(v, 6), share = (v: number) => short(v, 4);

const packRanges = (all: readonly Range[]) => all.map(r => [time(r.start), time(r.end)]);
function packEvent(e: FightEvent): unknown[] {
  const { area: a } = e;
  return [KINDS.indexOf(e.kind), time(e.start), time(e.action), time(e.result), time(e.end), short(e.confidence, 3), Number(e.own), SIGNS.reduce((n, s, i) => e.evidence.includes(s) ? n | 1 << i : n, 0), a ? [a.left, a.top, a.right, a.bottom].map(share) : 0,
    e.calm === undefined ? -1 : short(e.calm, 3), e.seen === undefined ? -1 : short(e.seen, 3), e.visible === undefined ? -1 : short(e.visible), ...(e.gaps ? [e.gaps] : [])];
}
const bytes = (all: ArrayLike<number>, of: (v: number) => number) => btoa(Array.from(all, v => String.fromCharCode(Math.min(255, Math.max(0, Math.round(of(v)))))).join(''));
/** One clip as short lists of numbers. */
export function packExact({ size, scan, dated, names, still, watched }: Exact): unknown {
  const events = scan.events.map(packEvent), same = events.map(e => JSON.stringify(e)), shot = watched.some(w => w.seen.bursts.length);
  return {
    v: EXACT, size, d: time(scan.duration), w: scan.width, h: scan.height, f: short(scan.fps, 4), c: short(scan.clutter, 4), o: [packRanges(scan.words.times), share(scan.words.top), share(scan.words.bottom)],
    s: packRanges(scan.shots), u: scan.cuts.map(time), j: scan.jumps.map(time), l: bytes(scan.light, v => v), t: packRanges(scan.loot ?? []), e: events,
    // Every look at the marks of the cheat: its time, whether one is inside of what a phone shows, and where they all stand.
    m: (scan.marks ?? []).map(m => [time(m.time), Number(m.inside), ...(m.all ?? []).map(x => Math.round(x * 1000))]),
    // What the closer look left alone is only named.
    x: { s: packRanges(dated.shots), u: dated.cuts.map(time), e: dated.events.map(packEvent).map(e => { const n = same.indexOf(JSON.stringify(e)); return n < 0 ? e : n; }) },
    n: [names.cut, Number(names.left), Number(!!names.beside), names.lone ?? -1, ...[names.stays, names.covers].map(list => (list ?? []).map(a => [a.left, a.top, a.right, a.bottom].map(share)))], i: packRanges(still),
    // How loud a recording is matters only where not a single shot was seen.
    a: scan.sound ? shot ? 1 : bytes(scan.sound.sharp, v => (v + 100) * 2) : 0,
    g: watched.map(({ start, end, seen: { from, bursts, weapon, rounds } }) => [time(start), time(end), WAYS.indexOf(from), weapon ? [WEAPONS.indexOf(weapon.kind), short(weapon.sure)] : 0, rounds ? [rounds.left, rounds.top, rounds.right, rounds.bottom].map(share) : 0,
      bursts.map(b => [short(b.period, 5), b.shots.map(s => time(s.time)), b.shots.map(s => short(s.even - s.time, 4)), b.shots.map(s => short(s.confidence)), b.shots.map(s => s.left)])]),
  };
}

const text = (v: unknown, most: number): number[] => { if (typeof v !== 'string' || v.length > most) throw new Error('text'); return Array.from(atob(v), c => c.charCodeAt(0)); };
/** Throws when anything is not as it was written: then the page looks for itself. `sourceId` is the name the recording has on the page. */
export function readExact(value: unknown, sourceId: string): Exact {
  const v = value as Record<string, unknown>;
  if (v?.v !== EXACT) throw new Error('version');
  const duration = need(v.d, 1, 700), at = (x: unknown) => need(x, 0, duration + 1), ranges = (x: unknown): Range[] => list(x, 2000).map(r => { const [start, end] = list(r, 2); return { start: at(start), end: at(end) }; });
  const area = (x: unknown) => { const [left, top, right, bottom] = list(x, 4).map(n => need(n, -.1, 1.1)); return { left, top, right, bottom }; };
  const event = (x: unknown, i: number): FightEvent => {
    const [kind, start, action, result, end, confidence, own, signs, where, calm, seen, visible, gaps] = list(x, 13), mask = need(signs, 0, 63);
    return { id: `${sourceId}-${i}`, sourceId, kind: KINDS[need(kind, 0, 3)], start: at(start), action: at(action), result: at(result), end: at(end), confidence: need(confidence, 0, 1), evidence: SIGNS.filter((_, n) => mask & 1 << n), own: own === 1, area: where ? area(where) : null,
      ...(need(calm, -1, 700) >= 0 ? { calm: calm as number } : {}), ...(need(seen, -1, 60) >= 0 ? { seen: seen as number } : {}), ...(need(visible, -1, 1) >= 0 ? { visible: visible as number } : {}), ...(gaps ? { gaps: list(gaps, 60).map(g => list(g, 2).map(n => need(n, -1, 60)) as [number, number]) } : {}) };
  };
  const marks = list(v.m, 6000).map((x): Mark => { const [t, inside, ...places] = list(x, 10), all = places.map(p => need(p, -2000, 2000) / 1000); return { time: at(t), ...(all.length ? { x: all[0], all } : {}), inside: inside === 1 }; });
  const words = list(v.o, 3), events = list(v.e, 900).map(event), loot = ranges(v.t), x = v.x as Record<string, unknown>, names = list(v.n, 6), [stays, covers] = [names[4], names[5]].map(l => list(l, 60).map(area)), lone = need(names[3], -1, 1);
  const quiet = new Float32Array(), sound: Loudness | null = v.a === 0 ? null : { rate: 100, all: quiet, sharp: v.a === 1 ? quiet : Float32Array.from(text(v.a, 100_000), n => n / 2 - 100) };
  const scan: Scan = { duration, width: need(v.w, 16, 8192), height: need(v.h, 16, 8192), fps: need(v.f, 0, 240), sound, clutter: need(v.c, 0, 1), words: { times: ranges(words[0]), top: need(words[1], 0, 1), bottom: need(words[2], 0, 1) }, shots: ranges(v.s), cuts: list(v.u, 3000).map(at), jumps: list(v.j, 6000).map(at), light: text(v.l, 4000), events, ...(marks.length ? { marks } : {}), ...(loot.length ? { loot } : {}) };
  return {
    size: need(v.size, 1, 2 ** 31), scan, dated: { ...scan, shots: ranges(x.s), cuts: list(x.u, 3000).map(at), events: list(x.e, 900).map((e, i) => typeof e === 'number' ? events[need(e, 0, events.length - 1)] : event(e, 1000 + i)) },
    names: { cut: need(names[0], 0, 1), left: names[1] === 1, ...(names[2] ? { beside: true as const } : {}), ...(lone >= 0 ? { lone } : {}), ...(stays.length ? { stays } : {}), ...(covers.length ? { covers } : {}) }, still: ranges(v.i),
    watched: list(v.g, 100).map(row => {
      const [start, end, way, weapon, rounds, bursts] = list(row, 6), arm = weapon ? list(weapon, 2) : null;
      return { start: at(start), end: at(end), seen: { from: WAYS[need(way, 0, 2)], weapon: arm && { kind: WEAPONS[need(arm[0], 0, 5)], sure: need(arm[1], 0, 1) }, ...(rounds ? { rounds: area(rounds) } : {}), bursts: list(bursts, 900).map(b => {
        const [period, times, evens, sures, left] = list(b, 5), rest = [evens, sures, left].map(l => list(l, 900));
        return { period: need(period, 0, 9), shots: list(times, 900).map((t, i) => ({ time: at(t), even: at(t) + need(rest[0][i], -1, 1), confidence: need(rest[1][i], 0, 1), left: need(rest[2][i], -1, 999) })) };
      }) } };
    }),
  };
}
/** Never an error: null, and the page looks for itself. */
export async function fetchExact(id: string, sourceId: string, signal: AbortSignal): Promise<Exact | null> {
  if (!ENTRY.test(id)) return null;
  try {
    const answer = await fetch(`${LIBRARY}${id}.json`, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
    return answer.ok ? readExact(await answer.json(), sourceId) : null;
  } catch { return null; }
}
