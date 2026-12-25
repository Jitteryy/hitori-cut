import test from 'node:test';
import assert from 'node:assert/strict';
import { CLEAN, type Names } from '../src/auto/names';
import { inspectPieces, scanVideo, type Scan, type ScanProblem } from '../src/auto/scan';

const SCAN = { duration: 4 } as Scan, NAMES: Names = { cut: .1, left: false }, PIECES = [{ start: 1, end: 4 }], file = () => new File([new Uint8Array(10)], 'one.mp4', { type: 'video/mp4' });
type Fake = { onmessage: (event: { data: unknown }) => void; onerror: (event: { message?: string }) => void; ended?: true };
/** The threads of the page, played by the test, and a clock that it moves. */
async function played(t: import('node:test').TestContext, run: (threads: Fake[], tick: (seconds: number) => void) => Promise<void>): Promise<void> {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }); t.mock.method(console, 'warn', () => {});
  const g = globalThis as Record<string, unknown>, before = [g.Worker, g.OffscreenCanvas, g.VideoDecoder], threads: Fake[] = [];
  g.OffscreenCanvas = g.VideoDecoder = class {}; g.Worker = class { constructor() { threads.push(this as unknown as Fake); } postMessage() {} terminate() { (this as unknown as Fake).ended = true; } };
  try { await run(threads, seconds => t.mock.timers.tick(seconds * 1000)); } finally { [g.Worker, g.OffscreenCanvas, g.VideoDecoder] = before; }
}

test('the look for names takes its time beside other work, only a silent one is given up', t => played(t, async (threads, tick) => {
  const look = () => inspectPieces(file(), PIECES, new AbortController().signal, true), slow = look();
  for (let i = 1; i < 5; i++) { tick(20); threads[0].onmessage({ data: { progress: i } }); }
  threads[0].onmessage({ data: { names: NAMES } }); assert.deepEqual(await slow, NAMES); assert.equal(threads[0].ended, true);
  const silent = look(); threads[1].onmessage({ data: { progress: 0 } }); tick(30.001); assert.deepEqual(await silent, CLEAN);
  const broken = look(); threads[2].onmessage({ data: { problem: 'no picture' } }); assert.deepEqual(await broken, CLEAN);
}));
test('a look for names that did not load does not call the recording clean', t => played(t, async (threads, tick) => {
  const look = (signal = new AbortController().signal) => inspectPieces(file(), PIECES, signal), settled = () => new Promise(resolve => setImmediate(resolve)), said = (work: Promise<unknown>) => work.then(names => assert.fail(`an answer: ${JSON.stringify(names)}`), (error: ScanProblem) => [error.kind, error.message] as const);
  const back = look(); threads[0].onerror({}); await settled(); tick(3.001); await settled(); assert.equal(threads.length, 2, 'the script is asked for again'); threads[1].onmessage({ data: { names: NAMES } }); assert.deepEqual(await back, NAMES); threads.length = 0;
  const lost = said(look()); for (const [i, pause] of [3, 10, 0].entries()) { threads[i].onerror({}); await settled(); tick(pause + .001); await settled(); } const [kind, text] = await lost; assert.equal(kind, 'site'); assert.match(text, /^Не загрузилась/); assert.equal(threads.length, 3); threads.length = 0;
  const never = said(look()); for (const pause of [3, 10, 0]) { tick(45.001); await settled(); tick(pause + .001); await settled(); } assert.equal((await never)[0], 'site', 'not a word since the beginning'); assert.ok(threads.every(t => t.ended)); threads.length = 0;
  const stop = new AbortController(), left = look(stop.signal).then(() => 'done', (error: Error) => error.name); threads[0].onerror({}); await settled(); stop.abort(); assert.equal(await left, 'AbortError'); assert.equal(threads.length, 1);
  // It ran and then fell over: that is the recording, as before.
  threads.length = 0; const fell = look(); threads[0].onmessage({ data: { progress: 0 } }); threads[0].onerror({ message: 'out of memory' }); assert.deepEqual(await fell, CLEAN);
}));
test('a thread that did not load says nothing about the recording', t => played(t, async (threads, tick) => {
  const scan = () => scanVideo(file(), 'a', new AbortController().signal, () => {}), said = (work: Promise<unknown>) => work.then(() => assert.fail('no answer expected'), (error: ScanProblem) => [error.kind, error.message] as const);
  // The browser tells of a script it could not fetch without a word. The connection may be back in a moment, so the script is asked for again.
  const settled = () => new Promise(resolve => setImmediate(resolve)), back = scanVideo(file(), 'a', new AbortController().signal, () => {});
  threads[0].onerror({}); await settled(); assert.equal(threads.length, 1); tick(3.001); await settled(); threads[1].onmessage({ data: { type: 'done', scan: SCAN } }); assert.equal(await back, SCAN); assert.ok(threads.every(t => t.ended));
  const stop = new AbortController(), left = scanVideo(file(), 'a', stop.signal, () => {}).then(() => 'done', (error: Error) => error.name); threads[2].onerror({}); await settled(); stop.abort(); assert.equal(await left, 'AbortError'); assert.equal(threads.length, 3, 'nothing is begun after a stop');
  threads.length = 0;
  const lost = said(scan()); for (const [i, pause] of [3, 10, 0].entries()) { threads[i].onerror({}); await settled(); tick(pause + .001); await settled(); } const [kind, text] = await lost; assert.equal(threads.length, 3); threads.length = 0;
  assert.equal(kind, 'site', 'nothing is put aside for it'); assert.ok(/не загрузилась/i.test(text) && !/файл|ролик|Chrome/i.test(text), text);
  const never = said(scan()); for (const pause of [3, 10, 0]) { tick(45.001); await settled(); tick(pause + .001); await settled(); } assert.equal((await never)[0], 'site', 'not a word since the beginning'); threads.length = 0;
  // It worked and then fell over or went silent: that is the recording.
  const fell = said(scan()); threads[0].onmessage({ data: { type: 'progress', progress: 0 } }); threads[0].onerror({ message: 'out of memory' }); assert.equal((await fell)[0], 'damaged');
  const hung = said(scan()); threads[1].onmessage({ data: { type: 'progress', progress: 0 } }); tick(45.001); assert.equal((await hung)[0], 'damaged');
}));
