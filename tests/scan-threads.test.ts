import test from 'node:test';
import assert from 'node:assert/strict';
import { CLEAN, type Names } from '../src/auto/names';
import { inspectPieces, scanVideo, type ScanProblem } from '../src/auto/scan';

const NAMES: Names = { cut: .1, left: false }, PIECES = [{ start: 1, end: 4 }], file = () => new File([new Uint8Array(10)], 'one.mp4', { type: 'video/mp4' });
type Fake = { onmessage: (event: { data: unknown }) => void; onerror: (event: { message?: string }) => void; ended?: true };
/** The threads of the page, played by the test, and a clock that it moves. */
async function played(t: import('node:test').TestContext, run: (threads: Fake[], tick: (seconds: number) => void) => Promise<void>): Promise<void> {
  t.mock.timers.enable({ apis: ['setTimeout'] }); t.mock.method(console, 'warn', () => {});
  const g = globalThis as Record<string, unknown>, before = [g.Worker, g.OffscreenCanvas, g.VideoDecoder], threads: Fake[] = [];
  g.OffscreenCanvas = g.VideoDecoder = class {}; g.Worker = class { constructor() { threads.push(this as unknown as Fake); } postMessage() {} terminate() { (this as unknown as Fake).ended = true; } };
  try { await run(threads, seconds => t.mock.timers.tick(seconds * 1000)); } finally { [g.Worker, g.OffscreenCanvas, g.VideoDecoder] = before; }
}

test('the look for names takes its time beside other work, only a silent one is given up', t => played(t, async (threads, tick) => {
  const look = () => inspectPieces(file(), PIECES, new AbortController().signal, true), slow = look();
  for (let i = 1; i < 5; i++) { tick(20); threads[0].onmessage({ data: { progress: i } }); }
  threads[0].onmessage({ data: { names: NAMES } }); assert.deepEqual(await slow, NAMES); assert.equal(threads[0].ended, true);
  const silent = look(); tick(30.001); assert.deepEqual(await silent, CLEAN);
  const broken = look(); threads[2].onmessage({ data: { problem: 'no picture' } }); assert.deepEqual(await broken, CLEAN);
}));
test('a thread that did not load says nothing about the recording', t => played(t, async (threads, tick) => {
  const scan = () => scanVideo(file(), 'a', new AbortController().signal, () => {}), said = (work: Promise<unknown>) => work.then(() => assert.fail('no answer expected'), (error: ScanProblem) => [error.kind, error.message] as const);
  // The browser tells of a script it could not fetch without a word.
  const lost = said(scan()); threads[0].onerror({}); const [kind, text] = await lost;
  assert.equal(kind, 'browser', 'nothing is put aside for it'); assert.ok(/не загрузилась/i.test(text) && !/файл|ролик|Chrome/i.test(text), text);
  const never = said(scan()); tick(45.001); assert.equal((await never)[0], 'browser', 'not a word since the beginning');
  // It worked and then fell over or went silent: that is the recording.
  const fell = said(scan()); threads[2].onmessage({ data: { type: 'progress', progress: 0 } }); threads[2].onerror({ message: 'out of memory' }); assert.equal((await fell)[0], 'damaged');
  const hung = said(scan()); threads[3].onmessage({ data: { type: 'progress', progress: 0 } }); tick(45.001); assert.equal((await hung)[0], 'damaged');
}));
