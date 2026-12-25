import { fightEvents, readNotices, type FightEvent, type Sample } from '../auto/events';
import { gunshots } from '../auto/gunfire';
import { EMPTY_READING, sameText, type PlateReading } from '../auto/plates';
import type { Scan } from '../auto/scan';
import { median, type Range } from '../auto/shots';

/**
 * A second, closer look at the results of one recording. The first one reads the game's line ten times a second: enough to find
 * a fight, but muzzle fire may date it half a second early, and a line that is replaced at once hides the kill before it.
 * A long video cuts and slows down by these moments, so they are read again at nearly every frame.
 */
export const CLOSE_READS = 30;
export type CloserMessage = { samples?: Sample[]; frame?: { width: number; height: number }; progress?: number; problem?: string };

const isResult = (e: Pick<FightEvent, 'kind'>) => e.kind === 'elimination' || e.kind === 'knock';
/** The game shows a line for 3.3 seconds. */
const LIFE = 3.8, BEFORE = 1.3, AFTER = 1.5;

/** Two readings of one line are at least this much alike. */
const SAME = .93;

/** Where to look: around the player's own results. */
export function closeWindows({ events, duration }: Pick<Scan, 'events' | 'duration'>): Range[] {
  const out: Range[] = [];
  for (const e of events.filter(e => e.own && isResult(e))) {
    const start = Math.max(0, e.result - BEFORE), end = Math.min(duration, Math.max(e.end + AFTER, e.result + LIFE)), last = out.at(-1);
    if (last && start <= last.end + .3) last.end = Math.max(last.end, end); else out.push({ start, end });
  }
  return out;
}

/** The game always writes in the same row. What stands elsewhere, or for a single frame, is fire, sky or a wall. */
function tidy(samples: readonly Sample[]): Sample[] {
  const sure = samples.flatMap(({ plates: p }) => p.notice && p.sign && p.badge ? [p.notice] : []), row = median(sure.map(n => n.y + n.height / 2)), tall = median(sure.map(n => n.height));
  const kept = samples.map(s => { const { notice, reward } = s.plates; return !notice && !reward || sure.length > 3 && notice && Math.abs(notice.y + notice.height / 2 - row) > tall * 1.2 ? { time: s.time, plates: EMPTY_READING } : s; });
  const shown = (i: number) => !!kept[i] && (!!kept[i].plates.notice || !!kept[i].plates.reward);
  return kept.map((s, i) => shown(i) && !shown(i - 1) && !(shown(i + 1) && shown(i + 2)) ? { time: s.time, plates: EMPTY_READING } : s);
}

/** The reading that agrees best with the others of one line. */
function typical(samples: readonly Sample[], e: Pick<FightEvent, 'result' | 'end'>): PlateReading | null {
  const lines = samples.flatMap(({ time, plates: p }) => time > e.result - .001 && time < e.end + .001 && p.text && p.sign && p.badge ? [p] : []), votes = lines.map(a => lines.reduce((sum, b) => sum + sameText(a.text, b.text), 0));
  return lines[votes.indexOf(Math.max(...votes))] ?? null;
}
/** The game takes a line away for about a quarter of a second before it writes the next one; a flash or a passing sign hides it for less. In seconds: a recording with few frames has fewer readings in that time. */
const HOLE = .2, NEAR = .6;
/** Names of one length look that much alike, the same name after a hole a little more. */
const TWINS = .92;
/**
 * A kill that follows at once: the reward stands on, only the line under it goes and another one comes. Two names of one length
 * would be read as one line, so the readings are parted there. A line without a reward may only have been covered.
 */
function parted(samples: readonly Sample[]): Sample[][] {
  const out: Sample[][] = [], dark = (i: number) => i < samples.length && !samples[i].plates.text;
  let from = 0;
  for (let i = 0; i < samples.length; i++) {
    if (!dark(i)) continue;
    const start = i;
    while (dark(i)) i++;
    if (start === from || i >= samples.length || samples[i].time - samples[start].time < HOLE - .005 || samples.slice(start - 1, i + 1).some(s => !s.plates.reward)) continue;
    const one = typical(samples, { result: samples[start].time - NEAR, end: samples[start].time }), two = typical(samples, { result: samples[i].time, end: samples[i].time + NEAR });
    if (one && two && sameText(one.text, two.text) < TWINS) { out.push(samples.slice(from, start)); from = i; }
  }
  // A line that is there from the first reading on would count as one that began earlier.
  return [...out, samples.slice(from)].map((part, i) => i ? [...Array.from({ length: Math.ceil(.7 * CLOSE_READS) }, (_, k, n = Math.ceil(.7 * CLOSE_READS)) => ({ time: part[0].time - (n - k) / CLOSE_READS, plates: EMPTY_READING })), ...part] : part);
}
/**
 * Letters of the world behind a line make another name of it for a moment. A real new line comes after a moment without any, and it reads differently for good.
 * A line whose end was covered most of the time still shows itself whole now and then.
 */
function sameLine(samples: readonly Sample[], a: FightEvent, b: FightEvent): boolean {
  const one = typical(samples, a), two = typical(samples, b), alike = one && two ? sameText(one.text, two.text) : 0;
  const whole = two ? samples.filter(({ time, plates: p }) => time > a.result - .001 && time < a.end + .001 && p.text && sameText(p.text, two.text) >= SAME).length : 0;
  // The reward comes a moment before its line: that is no hole in it.
  const from = samples.find(s => s.time > a.result - .001 && s.plates.text)?.time ?? a.result;
  let hole = 0, run = 0;
  for (const { time, plates } of samples) if (time > Math.max(from, b.result - .5) && time < b.result + .3) { run = plates.text ? 0 : run + 1; hole = Math.max(hole, run); }
  return a.kind === b.kind && b.result - a.end < .6 && (alike >= SAME || hole < 2 && (alike >= .8 || whole > 1));
}
/** The picture jumped, but the same reward stands on both sides: the game went on, and so did the row of kills. */
const goesOn = (samples: readonly Sample[], cut: number) => { const near = (from: number, to: number) => samples.some(s => s.time > from && s.time < to && s.plates.reward); return near(cut - .15, cut) && near(cut, cut + .15); };

const overlap = (a: Range, b: Range) => Math.min(a.end, b.end) - Math.max(a.start, b.start);
const shown = (e: Pick<FightEvent, 'result' | 'end'>): Range => ({ start: e.result - .2, end: e.end + .2 });

/** The scan with every own result where its line is really drawn, and with the kills whose lines followed too quickly. What the closer look cannot tell stays as it was. */
export function refine(scan: Scan, samples: readonly Sample[], frame: { width: number; height: number }): Scan {
  const shots = gunshots(scan.sound), results = scan.events.filter(isResult), torn: number[] = [], found = new Map<FightEvent, FightEvent[]>(), taken: FightEvent[] = [];
  for (const { start, end } of closeWindows(scan)) {
    const part = tidy(samples.filter(s => s.time >= start - .02 && s.time <= end + .02));
    if (part.length < 12) continue;
    torn.push(...scan.shots.slice(1).filter((s, i) => s.start - scan.shots[i].end < .1 && goesOn(part, s.start)).map(s => s.start));
    const cuts = scan.cuts.filter(cut => !goesOn(part, cut)), whole = mended(scan.shots, torn);
    const lines = parted(part), badges = new Map(lines.flatMap(l => readNotices(l, [...cuts, ...whole.map(s => s.start)])).map(n => [n.time, n.badge])), read: FightEvent[] = [];
    for (const event of lines.flatMap(l => fightEvents(results[0]?.sourceId ?? '', { samples: l, shots: whole, cuts, gunshots: shots, ...frame }).filter(isResult))) {
      const last = read.at(-1);
      if (last && sameLine(part, last, event)) read[read.length - 1] = { ...last, end: event.end, confidence: Math.max(last.confidence, event.confidence), evidence: [...new Set([...last.evidence, ...event.evidence])] };
      else read.push(event);
    }
    let before: { event: FightEvent; owner: FightEvent } | null = null;
    for (const event of read) {
      const nearest = results.reduce<FightEvent | null>((best, r) => overlap(shown(r), shown(event)) > (best ? overlap(shown(best), shown(event)) : 0) ? r : best, null);
      // The next line under the same number, right after the player's own one.
      const owner: FightEvent | null = nearest ?? (before && event.result - before.event.end <= .6 ? before.owner : null);
      if (!owner) continue;
      const list = found.get(owner) ?? [], first = list[0], badge = badges.get(event.result);
      if (first && badge && badges.get(first.result) && badge !== badges.get(first.result)) continue;
      found.set(owner, [...list, event]); taken.push(event); before = { event, owner };
    }
  }
  if (!found.size) return scan;
  const events = scan.events.flatMap((e): FightEvent[] => {
    if (!e.own || !isResult(e)) return [e];
    const list = found.get(e);
    // The same line was dated twice: a new one needs longer to come.
    if (!list) return taken.some(t => t.kind === e.kind && e.result > t.result - .35 && e.result <= t.end && [...found].some(([o, l]) => o.own && l.includes(t))) ? [] : [e];
    const seen = e.visible === undefined ? {} : { visible: e.visible };
    // One look saw a kill and the other one only a knock: what was sure stays.
    if (list.length === 1 && list[0].kind !== e.kind) return [{ ...list[0], ...seen, kind: list[0].confidence > e.confidence ? list[0].kind : e.kind, confidence: Math.max(list[0].confidence, e.confidence), evidence: list[0].confidence > e.confidence ? list[0].evidence : e.evidence, own: true }];
    return list.map(event => ({ ...event, ...seen, own: true, confidence: event.kind === e.kind ? Math.max(event.confidence, list.length === 1 ? e.confidence : 0) : event.confidence }));
  });
  return { ...scan, shots: mended(scan.shots, torn), cuts: scan.cuts.filter(cut => !torn.some(t => Math.abs(t - cut) < .1)), events: events.sort((a, b) => a.result - b.result) };
}
/** Pieces that belong together although the picture jumped between them. */
function mended(shots: readonly Range[], torn: readonly number[]): Range[] {
  const out: Range[] = [];
  for (const s of shots) { const last = out.at(-1); if (last && torn.includes(s.start)) last.end = s.end; else out.push({ ...s }); }
  return out;
}

/** Never an error: a recording that cannot be read a second time keeps the first dates. */
export function lookCloser(file: File, scan: Scan, signal: AbortSignal, onProgress: (progress: number) => void): Promise<Scan> {
  const windows = closeWindows(scan), aborted = () => new DOMException('Разбор остановлен.', 'AbortError');
  if (signal.aborted) return Promise.reject(aborted());
  if (!windows.length) return Promise.resolve(scan);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./closer.worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout>;
    const finish = (run: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', stop); worker.terminate(); run(); };
    const stop = () => finish(() => reject(aborted())), keep = (why: string) => { console.warn('Точное время киллов:', why); finish(() => resolve(scan)); };
    const watch = () => { clearTimeout(timer); timer = setTimeout(() => keep('нет ответа'), 30_000); };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<CloserMessage>) => {
      if (data.progress !== undefined) { watch(); onProgress(data.progress); }
      else if (data.samples && data.frame) { const { samples, frame } = data; finish(() => resolve(refine(scan, samples, frame))); }
      else keep(data.problem ?? 'пусто');
    };
    worker.onerror = event => keep(event.message);
    watch();
    worker.postMessage({ file, windows });
  });
}
