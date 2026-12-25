import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_KIT } from '../src/auto/kit';
import { readMemory, writeMemory, type Memory } from '../src/auto/memory';
import { ScanProblem, type Scan } from '../src/auto/scan';
import type { Clip } from '../src/metro-feed';
import { LostProblem, type Spoken } from '../src/youtube/contracts';
import { addAside, readAside, readPast, readStock, writePast, writeStock, type Choice } from '../src/youtube/keep';
import { hashOf, recorded } from '../src/youtube/narrator';
import { estimate } from '../src/youtube/phrases';
import { createFilmRunner, type Deps } from '../src/youtube/runner';
import { lengthOf } from '../src/youtube/timeline';

const CHOICE: Choice = { narrator: true, music: null, quality: 'best' }, MINUTES = 60_000;
const ID = (n: number) => `3x${String(n).padStart(13, 'a')}`;
const scan = (id: string, seed: number): Scan => ({ duration: 90, width: 1600, height: 720, fps: 60, sound: null, clutter: 0, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: 90 }], cuts: [], jumps: [], light: Array.from({ length: 180 }, (_, i) => 90 + (i * (seed % 7 + 2)) % 23),
  events: [11, 27.4, 44.1, 45.9, 62.2, 78].map((t, i) => Math.round((t + (seed * (i + 3) * 1.7) % 5) * 10) / 10).map((at, i) => ({ id: `${id}-${i}`, sourceId: id, kind: 'elimination' as const, start: at - 1, action: at - .1, result: at, end: at + 1.5, calm: 3, confidence: 1, evidence: ['reward', 'shots'], own: true, area: null })) });
const clip = (id: string): Clip => ({ id, url: `https://www.kuaishou.com/short-video/${id}`, title: id, author: id, duration: 90, preview: 'https://a.kwimgs.com/upic/a.mp4', added: 1_700_000_000, clarity: .9, size: .8, coverage: .8, fight: .9, likeness: .8, ratio: 2.2, moments: [2, 8, 14, 20, 26], style: [] });
const ids = Array.from({ length: 40 }, (_, i) => ID(i + 1)), found = new Map(ids.map((id, i) => [id, scan(id, i + 1)])), file = (id: string) => new File([new Uint8Array(9)], `${id}.mp4`, { type: 'video/mp4', lastModified: 5 }), of = (f: File) => found.get(f.name.replace('.mp4', ''))!;
const speak: Deps['speak'] = async lines => lines.map((l): Spoken => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * 1000)) }));
const render: Deps['render'] = async project => ({ file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps });
/** A feed of forty clips. Every part of the browser is replaced, the runner is the real one. */
function world(change: Partial<Deps> = {}) {
  const data = new Map<string, string>(), disk = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } }, pauses: number[] = [], notes = new Set<string | undefined>();
  let memory: Memory = readMemory(disk), clock = 1_798_000_000_000, n = 0;
  const runner = createFilmRunner({
    kit: () => EMPTY_KIT, memory: () => memory, note: c => { memory = c(memory); writeMemory(memory, disk); }, library: async () => ids.map(clip), feedback: () => ({ approved: [], rejected: [] }), stock: () => readStock(disk), writeStock: s => writeStock(s, disk),
    pause: async ms => { pauses.push(ms); }, download: async c => file(c.id), scan: async f => of(f), watch: async jobs => jobs.map(() => null), speak, tune: async () => null, render, verify: async () => {}, archive: async () => ({ id: `video-${++n}` }),
    readPast: () => readPast(disk), writePast: f => writePast(f, disk), aside: () => readAside(disk), putAside: id => addAside(id, disk), url: () => `blob:${++n}`, revoke: () => {}, now: () => clock += 10, ...change,
  });
  runner.subscribe(() => notes.add(runner.get().job?.note));
  return { runner, pauses, notes, memory: () => memory };
}
/** The same part, but the first `times` calls meet a dead connection. */
const late = <A extends unknown[], T>(times: number, error: () => Error, work: (...args: A) => Promise<T>) => (...args: A): Promise<T> => times-- > 0 ? Promise.reject(error()) : work(...args);
const site = () => new ScanProblem('site', undefined, 'Не загрузилась часть сайта.'), lost = () => new LostProblem('Не загрузилась часть сайта.');
const PARTS: [string, (times: number) => Partial<Deps>][] = [['the look through a recording', times => ({ scan: late(times, site, async (f: File) => of(f)) })], ['the voice', times => ({ speak: late(times, lost, speak) })], ['the shots and the assembling', times => ({ render: late(times, lost, render) })]];

test('a part of the site that does not load for some minutes costs a film nothing but the wait', async () => {
  for (const [name, part] of PARTS) {
    const w = world(part(5)); assert.equal(await w.runner.make(CHOICE), true, `${name}: ${w.runner.get().problem?.text}`);
    assert.deepEqual(w.pauses, [5_000, 15_000, 30_000, 60_000, 120_000], name); assert.ok(w.notes.has('Нет связи, жду, пока вернётся'), name); assert.deepEqual([w.memory().unsuitable, w.runner.get().past.length], [[], 1], name);
  }
});
test('a film that waited long enough says that the connection is gone, and the next press goes on', async () => {
  for (const [name, part] of PARTS) {
    const w = world(part(6)); assert.equal(await w.runner.make(CHOICE), false, name); const { problem } = w.runner.get();
    assert.deepEqual([problem!.kind, problem!.offers], ['offline', name === 'the voice' ? ['retry', 'silent'] : ['retry']], name); assert.match(problem!.text, /Не загрузилась часть сайта/, name); assert.ok(w.pauses.reduce((a, b) => a + b, 0) < 4 * MINUTES, name);
    assert.deepEqual(w.memory().unsuitable, [], name); assert.equal(await w.runner.retry(), true, name);
  }
  const own = world(PARTS[0][1](6)); assert.equal(await own.runner.files([file(ids[0]), file(ids[1])], CHOICE), false); assert.deepEqual([own.runner.get().problem!.kind, own.runner.get().problem!.offers], ['offline', ['retry']], 'the person\'s own recordings are not called broken');
});
test('a night of films waits for a part of the site as for any other lost connection', async () => {
  for (const [name, part] of PARTS) {
    // Once the wait of a film is not enough, then the chain waits, and the clips that are here already are not fetched again.
    const got: string[] = [], w = world({ ...part(8), download: async c => { got.push(c.id); return file(c.id); } }), waiting = new Set<string | undefined>(); w.runner.subscribe(() => waiting.add(w.runner.get().chain?.waiting));
    assert.equal(await w.runner.make(CHOICE, 2), true, `${name}: ${w.runner.get().problem?.text}`); assert.deepEqual([w.runner.get().past.length, w.runner.get().notice, w.memory().unsuitable], [2, 'Готово: 2 видео.', []], name);
    assert.deepEqual(w.pauses, [5_000, 15_000, 30_000, 60_000, 120_000, 15_000, 5_000, 15_000], name); assert.ok([...waiting].some(w => w?.startsWith('Нет связи, попробую ещё раз в ')), name); assert.equal(new Set(got).size, got.length, `${name}: nothing is downloaded twice`);
  }
  const once = world(PARTS[0][1](1)); assert.equal(await once.runner.make(CHOICE, 2), true); assert.deepEqual([once.runner.get().past.length, once.pauses], [2, [5_000]]);
});
test('what really breaks is not waited for', async () => {
  const w = world({ speak: async () => { throw new Error('Голос не отвечает.'); } }); assert.equal(await w.runner.make(CHOICE), false); assert.deepEqual([w.runner.get().problem!.kind, w.pauses], ['voice', []]);
  const old = world({ scan: async () => { throw new ScanProblem('browser'); } }); assert.equal(await old.runner.make(CHOICE, 0), false); assert.deepEqual([old.runner.get().problem!.kind, old.pauses], ['codec', []]);
  const torn = world({ render: async () => { throw new Error('Видеокарта занята.'); } }); assert.equal(await torn.runner.make(CHOICE), false); assert.deepEqual([torn.runner.get().problem!.kind, torn.pauses], ['render', []]);
});
test('a stop ends the wait at once', async () => {
  const w = world({ scan: async () => { throw site(); }, pause: undefined }), work = w.runner.make(CHOICE, 0), begun = Date.now();
  while (!w.runner.get().job?.note.startsWith('Нет связи')) await new Promise(resolve => setTimeout(resolve, 5));
  w.runner.cancel(); assert.equal(await work, false); assert.ok(Date.now() - begun < 4000); assert.deepEqual([w.runner.get().job, w.runner.get().chain, w.runner.get().notice], [null, null, 'Остановлено.']);
});
test('a recorded voice that does not come is a lost connection, not a broken voice', async () => {
  const line = { id: 'a', spoken: 'Раз', shown: 'Раз', style: 'lively' as const }, pack = async () => ({ files: [{ name: 'a.ogg', size: 4 }], lines: { a: [hashOf('Раз'), 0, 0, 4, 100, [0, 1]] as const } }), rest = { decode: async () => new Float32Array(100), wait: async () => {} };
  for (const parts of [{ pack: async () => { throw new TypeError('Failed to fetch'); }, load: async () => new ArrayBuffer(4), ...rest }, { pack, load: async () => { throw new TypeError('Failed to fetch'); }, ...rest }])
    await assert.rejects(recorded([line], new AbortController().signal, () => {}, parts), (error: Error) => error instanceof LostProblem && /^Голос не загрузился/.test(error.message));
});
