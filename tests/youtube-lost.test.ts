import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_KIT } from '../src/auto/kit';
import { readMemory, writeMemory, type Memory } from '../src/auto/memory';
import { ScanProblem, type Scan } from '../src/auto/scan';
import type { Clip } from '../src/metro-feed';
import { LostProblem, type Spoken } from '../src/youtube/contracts';
import { addAside, readAside, readPast, readStock, writePast, writeStock, type Choice } from '../src/youtube/keep';
import { recorded } from '../src/youtube/narrator';
import { estimate } from '../src/youtube/phrases';
import { createFilmRunner, type Deps } from '../src/youtube/runner';
import { lengthOf } from '../src/youtube/timeline';
import { createEndurance } from '../src/wish';

const CHOICE: Choice = { narrator: true, music: null, quality: 'best' };
const ID = (n: number) => `3x${String(n).padStart(13, 'a')}`;
const scan = (id: string, seed: number): Scan => ({ duration: 90, width: 1600, height: 720, fps: 60, sound: null, clutter: 0, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: 90 }], cuts: [], jumps: [], light: Array.from({ length: 180 }, (_, i) => 90 + (i * (seed % 7 + 2)) % 23),
  events: [11, 27.4, 44.1, 45.9, 62.2, 78].map((t, i) => Math.round((t + (seed * (i + 3) * 1.7) % 5) * 10) / 10).map((at, i) => ({ id: `${id}-${i}`, sourceId: id, kind: 'elimination' as const, start: at - 1, action: at - .1, result: at, end: at + 1.5, calm: 3, confidence: 1, evidence: ['reward', 'shots'], own: true, area: null })) });
const clip = (id: string): Clip => ({ id, url: `https://www.kuaishou.com/short-video/${id}`, title: id, author: id, duration: 90, preview: 'https://a.kwimgs.com/upic/a.mp4', added: 1_700_000_000, clarity: .9, size: .8, coverage: .8, fight: .9, likeness: .8, ratio: 2.2, moments: [2, 8, 14, 20, 26], style: [] });
const ids = Array.from({ length: 40 }, (_, i) => ID(i + 1)), found = new Map(ids.map((id, i) => [id, scan(id, i + 1)]));
/** A feed of forty clips. Every part of the browser is replaced, the runner is the real one. */
function world(change: Partial<Deps> = {}) {
  const data = new Map<string, string>(), disk = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } }, pauses: number[] = [];
  let memory: Memory = readMemory(disk), clock = 1_798_000_000_000, n = 0, locks = 0;
  const runner = createFilmRunner({
    kit: () => EMPTY_KIT, memory: () => memory, note: c => { memory = c(memory); writeMemory(memory, disk); }, library: async () => ids.map(clip), feedback: () => ({ approved: [], rejected: [] }), stock: () => readStock(disk), writeStock: s => writeStock(s, disk),
    pause: async ms => { pauses.push(ms); }, download: async c => new File([new Uint8Array(9)], `${c.id}.mp4`, { type: 'video/mp4', lastModified: 5 }), scan: async f => found.get(f.name.replace('.mp4', ''))!, watch: async jobs => jobs.map(() => null), claim: async () => { locks++; let held = true; return () => { if (held) { held = false; locks--; } }; },
    speak: async lines => lines.map((l): Spoken => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * 1000)) })), tune: async () => null,
    render: async project => ({ file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }), verify: async () => {}, archive: async () => ({ id: `video-${++n}` }),
    readPast: () => readPast(disk), writePast: f => writePast(f, disk), aside: () => readAside(disk), putAside: id => addAside(id, disk), url: () => `blob:${++n}`, revoke: () => {}, now: () => clock += 10, ...change,
  });
  return { runner, pauses, disk, memory: () => memory, locks: () => locks };
}

test('a connection that is gone for a minute costs no clips and makes no short film', async () => {
  let asked = 0; const w = world({ download: async c => { if (++asked > 4 && asked < 12) throw new TypeError('Failed to fetch'); return new File([new Uint8Array(9)], `${c.id}.mp4`, { type: 'video/mp4', lastModified: 5 }); } });
  assert.equal(await w.runner.make(CHOICE), true); const film = w.runner.get().film!;
  assert.ok(film.seconds >= 600, `${film.seconds} s`); assert.ok(!film.notes.some(n => /хватило/.test(n)), film.notes.join()); assert.ok(w.pauses.length > 1); assert.deepEqual(w.memory().unsuitable, []);
});
test('a connection that does not come back ends the search with its reason instead of a film of three minutes, and what was downloaded comes first in the next try', async () => {
  let asked = 0, back = false; const got: string[] = [], w = world({ download: async c => { if (++asked > 3 && !back) throw new TypeError('Failed to fetch'); got.push(c.id); return new File([new Uint8Array(9)], `${c.id}.mp4`, { type: 'video/mp4', lastModified: 5 }); } });
  assert.equal(await w.runner.make(CHOICE), false); assert.deepEqual([w.runner.get().film, w.runner.get().problem!.kind, w.runner.get().problem!.offers], [null, 'download', ['retry']]); assert.match(w.runner.get().problem!.text, /интернет/);
  assert.ok(asked < 18, `${asked} downloads`); assert.ok(w.pauses.reduce((a, b) => a + b, 0) > 120_000); assert.deepEqual(w.memory().unsuitable, []);
  back = true; assert.equal(await w.runner.retry(), true); assert.equal(new Set(got).size, got.length, 'nothing is downloaded twice'); assert.ok(got.slice(0, 3).every(id => w.runner.get().film!.ready.material.some(m => m.clip!.id === id)));
});
test('the big button after an outage goes on with the clips that are here, only a film that broke puts its clips aside', async () => {
  for (const [error, twice] of [[new LostProblem('нет связи'), false], [new Error('broken'), true]] as const) {
    let broken = true; const got: string[] = [], w = world({ download: async c => { got.push(c.id); return new File([new Uint8Array(9)], `${c.id}.mp4`, { type: 'video/mp4', lastModified: 5 }); }, render: async project => { if (broken) throw error; return { file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }; } });
    assert.equal(await w.runner.make(CHOICE), false); const first = got.length; broken = false;
    assert.equal(await w.runner.make(CHOICE), true); assert.equal(got.length > first, twice, `${error.message}: ${first}, then ${got.length}`);
  }
});
test('a clip that stood still is asked again soon, only one that is refused is left alone for a day', async () => {
  const slow = new Set<string>(); let n = 0; const w = world({ download: async c => { if (++n === 3) { slow.add(c.id); throw new DOMException('Ролик перестал скачиваться.', 'TimeoutError'); } if (n === 5) throw new Error('403'); return new File([new Uint8Array(9)], `${c.id}.mp4`, { type: 'video/mp4', lastModified: 5 }); } });
  assert.equal(await w.runner.make(CHOICE), true); assert.deepEqual(w.memory().unsuitable.map(u => [slow.has(u.id), u.why]).sort(), [[false, 'file'], [true, 'busy']]);
});
test('parts of the site that do not load are no broken clips: a chain waits and goes on', async () => {
  let gone = 3; const w = world({ scan: async f => { if (gone-- > 0) throw new ScanProblem('site'); return found.get(f.name.replace('.mp4', ''))!; } });
  assert.equal(await w.runner.make(CHOICE, 2), true); assert.deepEqual([w.runner.get().past.length, w.memory().unsuitable.length], [2, 0]);
});
test('a chosen tune of the site that does not load ends no chain', async () => {
  let gone = 3; const w = world({ tune: async id => { if (gone-- > 0) throw new TypeError('Failed to fetch'); return { id, file: new File(['x'], 'a.ogg') }; } });
  assert.equal(await w.runner.make({ ...CHOICE, music: 'site-tension' }, 2), true); assert.equal(w.runner.get().past.length, 2); assert.equal(w.pauses.length, 3);
  const own = world({ tune: async () => { throw new Error('gone'); } }); await own.runner.make({ ...CHOICE, music: `sound-${'a'.repeat(64)}` }, 2); assert.equal(own.runner.get().problem!.kind, 'music');
});
test('a stopped job that never answers does not keep the button locked', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); const tick = async () => { for (let i = 0; i < 60; i++) { await Promise.resolve(); t.mock.timers.tick(0); } };
  let hangs = true; const w = world({ scan: async f => hangs ? new Promise<never>(() => {}) : found.get(f.name.replace('.mp4', ''))! });
  let begun = 0; const endurance = createEndurance({ store: w.disk, now: () => 1, run: ({ of }) => { begun++; return w.runner.make(CHOICE, of as 0 | 1); }, made: () => [], hand: () => [], avoid: () => {}, subscribe: (_kind, listener) => w.runner.subscribe(listener), claim: async () => () => {}, elsewhere: async () => false, busy: () => false, working: () => !!w.runner.get().job || !!w.runner.get().chain, folder: async () => null, allow: async () => true, every: () => () => {} });
  void endurance.start({ kind: 'film', of: 0 }); await tick(); assert.equal(w.runner.get().job?.stage, 'scan');
  w.runner.cancel(); t.mock.timers.tick(8001); await tick(); assert.deepEqual([w.runner.get().job, w.disk.getItem('hitori-cut:wish:v1')], [null, null], 'what was stopped does not begin again by itself'); assert.equal(w.locks(), 0, 'another tab may work');
  hangs = false; void endurance.start({ kind: 'film', of: 1 }); await tick(); assert.equal(begun, 2, 'the next press works');
});
test('a voice file that stands still is asked for again', async t => {
  const real = AbortSignal.timeout.bind(AbortSignal); t.mock.method(AbortSignal, 'timeout', () => real(20));
  let asked = 0; const { hashOf } = await import('../src/youtube/narrator'), line = { id: 'a', spoken: 'Раз', shown: 'Раз', style: 'lively' as const };
  const work = recorded([line], new AbortController().signal, () => {}, { pack: async () => ({ files: [{ name: 'a.ogg', size: 4 }], lines: { a: [hashOf('Раз'), 0, 0, 4, 100, [0, 1]] } }), decode: async () => new Float32Array(100), wait: async () => {},
    load: (_name, signal) => ++asked === 1 ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })) : Promise.resolve(new ArrayBuffer(4)) });
  assert.equal(await Promise.race([work.then(m => m.size), new Promise(r => setTimeout(() => r('hangs'), 1500))]), 1); assert.equal(asked, 2);
});
test('a stop during the last steps is answered at once, the film is kept and no other begins', async () => {
  let drawn = () => {}, begun = () => {}; const drawing = new Promise<void>(r => { begun = r; }), w = world({ cover: () => { begun(); return new Promise(r => { drawn = () => r([new Blob(['jpg'])]); }); } }), work = w.runner.make(CHOICE, 0);
  await drawing; assert.equal(w.runner.get().job!.saving, true); w.runner.cancel(); assert.match(w.runner.get().job!.note, /остановлюсь/);
  drawn(); assert.equal(await work, true); assert.deepEqual([w.runner.get().past.length, w.runner.get().chain, w.runner.get().job], [1, null, null]); assert.match(w.runner.get().notice, /Готово: 1/);
});
