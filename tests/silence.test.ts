import assert from 'node:assert/strict';
import test from 'node:test';
import type { FightEvent } from '../src/auto/events';
import type { Names } from '../src/auto/names';
import { inspectPieces, scanVideo, type Scan } from '../src/auto/scan';
import { readCounter } from '../src/auto/sound/shots';
import { silence } from '../src/silence';
import { lookCloser } from '../src/youtube/closer';
import { findStills } from '../src/youtube/stills';

/** The clock of the browser, moved by the test. After a sleep of any length a repeated timer makes one step, and every plain one is due at once. */
function clock(t: import('node:test').TestContext) {
  const steps = new Set<() => void>(), plain = new Set<() => void>(), run = (all: Set<() => void>) => { for (const work of [...all]) work(); };
  for (const [name, all] of [['Interval', steps], ['Timeout', plain]] as const) { t.mock.method(globalThis, `set${name}`, (work: () => void) => { all.add(work); return work; }); t.mock.method(globalThis, `clear${name}`, (work: () => void) => { all.delete(work); }); }
  return { steps, pass: (count: number) => { for (let i = 0; i < count; i++) run(steps); }, wake: () => { run(plain); run(steps); } };
}
test('a thread that hangs is noticed after its time, and whatever is heard begins it anew', t => {
  const { steps, pass } = clock(t); let over = 0; const quiet = silence(45_000, () => { over++; });
  pass(8); assert.equal(over, 0); quiet.heard(); pass(8); assert.equal(over, 0); pass(1); assert.deepEqual([over, steps.size], [1, 0], 'nine quiet steps, and it is told once');
  const shorter = silence(45_000, () => { over++; }); pass(1); shorter.heard(30_000); pass(5); assert.equal(over, 1); pass(1); assert.equal(over, 2);
  const ended = silence(45_000, () => { over++; }); pass(8); ended.end(); pass(9); assert.deepEqual([over, steps.size], [2, 0]);
});
test('a laptop that slept does not make a thread one that hangs', async t => {
  const { steps, wake } = clock(t), g = globalThis as Record<string, unknown>, before = [g.Worker, g.OffscreenCanvas, g.VideoDecoder], threads: { onmessage(event: { data: unknown }): void }[] = []; t.mock.method(console, 'warn', () => {});
  g.OffscreenCanvas = g.VideoDecoder = class {}; g.Worker = class { constructor() { threads.push(this as never); } postMessage() {} terminate() {} };
  const file = new File(['x'], 'one.mp4'), { signal } = new AbortController(), said = () => {}, names: Names = { cut: .1, left: false }, still = [{ start: 1, end: 5 }], seen = { from: 'counter', weapon: null, bursts: [] };
  const found = { duration: 40, shots: [{ start: 0, end: 40 }], cuts: [], events: [{ id: 'a', sourceId: 'a', kind: 'elimination', start: 9, action: 9.8, result: 10, end: 11.5, calm: 3, confidence: 1, evidence: ['reward'], own: true, area: null } satisfies FightEvent] } as unknown as Scan;
  try {
    for (const [what, begin, answers, wanted] of [
      ['the fights', () => scanVideo(file, 'a', signal, said), [{ type: 'done', scan: found }], found],
      ['a foreign name', () => inspectPieces(file, still, signal), [{ names }], names],
      ['the shots', () => readCounter([{ file, pieces: still, joints: [] }], signal, said), [{ type: 'job', index: 0, seen: [seen] }, { type: 'done' }], [[seen]]],
      ['the loading pictures', () => findStills(file, signal), [{ still }], still],
    ] as const) {
      threads.length = 0; const work = begin(); threads[0].onmessage({ data: { type: 'progress', progress: .3 } });
      // The lid was closed for an hour, and the thread goes on a moment after the clock.
      wake(); for (const data of answers) threads[0].onmessage({ data }); assert.deepEqual(await work, wanted, what); assert.equal(steps.size, 0, what);
    }
    threads.length = 0; let done = false; const closer = lookCloser(file, found, signal, said).finally(() => { done = true; }); threads[0].onmessage({ data: { progress: .3 } });
    wake(); await new Promise(resolve => setImmediate(resolve)); assert.equal(done, false, 'the exact times'); threads[0].onmessage({ data: { problem: 'the end of the test' } }); assert.equal(await closer, found);
  } finally { [g.Worker, g.OffscreenCanvas, g.VideoDecoder] = before; }
});
