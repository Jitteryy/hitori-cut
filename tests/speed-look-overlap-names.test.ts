import test from 'node:test';
import assert from 'node:assert/strict';
import { CLEAN, type Names } from '../src/auto/names';
import { inspectPieces } from '../src/auto/scan';

const NAMES: Names = { cut: .1, left: false }, file = (name: string) => new File([new Uint8Array(10)], `${name}.mp4`, { type: 'video/mp4' });

test('the look for names takes its time beside other work, only a silent one is given up', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }); t.mock.method(console, 'warn', () => {});
  const workers: { onmessage?: (event: { data: unknown }) => void; ended?: true }[] = [], real = globalThis.Worker;
  globalThis.Worker = class { constructor() { workers.push(this); } postMessage() {} terminate() { (this as { ended?: true }).ended = true; } } as unknown as typeof Worker;
  try {
    const slow = inspectPieces(file('one'), [{ start: 1, end: 4 }], new AbortController().signal, true); for (let i = 1; i < 5; i++) { t.mock.timers.tick(20_000); workers[0].onmessage!({ data: { progress: i } }); }
    workers[0].onmessage!({ data: { names: NAMES } }); assert.deepEqual(await slow, NAMES); assert.equal(workers[0].ended, true);
    const silent = inspectPieces(file('one'), [{ start: 1, end: 4 }], new AbortController().signal, true); workers[1].onmessage!({ data: { progress: 0 } }); t.mock.timers.tick(30_001); assert.deepEqual(await silent, CLEAN);
    const broken = inspectPieces(file('one'), [{ start: 1, end: 4 }], new AbortController().signal, true); workers[2].onmessage!({ data: { problem: 'no picture' } }); assert.deepEqual(await broken, CLEAN);
  } finally { globalThis.Worker = real; }
});
