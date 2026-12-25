import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { SAYINGS } from '../src/youtube/bragger';
import type { Line } from '../src/youtube/contracts';
import { loadSiteTune, SITE_TUNES, tuneFor } from '../src/youtube/music-library';
import { hashOf, isRecorded, LEFT_OUT, RATE, recorded, timesOf, wordsOf, type NarratorPack, type NarratorParts } from '../src/youtube/narrator';
import pack from '../src/youtube/narrator-pack.json';
import side from '../src/youtube/narrator-ids.json';
import { kills } from '../src/youtube/phrases';
import { speak } from '../src/youtube/speech';

const data = pack as unknown as NarratorPack, folder = new URL('../public/narrator/', import.meta.url), files = data.files.map(f => readFileSync(new URL(f.name, folder)));
/** Every text the bragger can say, as it fills the number of kills in. */
const sayings = Object.values(SAYINGS).flat(), filled = (text: string, n: number) => text.replace(/\{(k)ills\}/gi, (_, k: string) => k === 'k' ? kills(n)[0] : kills(n)[0].replace(/^(\+?)(.)/, (_, plus: string, c: string) => plus + c.toUpperCase()));
const texts = new Map(sayings.flatMap(s => s.text.includes('{') ? Array.from({ length: 19 }, (_, i): [string, string] => [`${s.id}@${i + 2}`, filled(s.text, i + 2)]) : [[s.id, s.text] as [string, string]]));
/** Samples of an Ogg Opus stream: the position of its last page without the ones the encoder needs at the start. */
function samplesOf(bytes: Buffer): number {
  const last = bytes.lastIndexOf('OggS'), head = bytes.indexOf('OpusHead');
  assert.equal(bytes.toString('latin1', 0, 4), 'OggS'); assert.ok(head > 0 && head < 60 && bytes[last + 5] & 4, 'one whole stream'); assert.equal(bytes[head + 9], 1, 'one channel');
  return Number(bytes.readBigInt64LE(last + 6)) - bytes.readUInt16LE(head + 10);
}

test('every recorded phrase says what the bragger says now, lies where the index points and has the time of each word', () => {
  const ends = files.map(() => 0);
  for (const [id, [hash, file, at, bytes, samples, words]] of Object.entries(data.lines)) {
    const text = texts.get(id);
    assert.ok(text, `${id} is still a saying`); assert.equal(hashOf(text), hash, `${id} was recorded with these words`);
    assert.equal(at, ends[file], `${id} follows the one before`); ends[file] += bytes;
    assert.equal(samplesOf(files[file].subarray(at, at + bytes)), samples, id);
    assert.equal(words.length, wordsOf(text).length * 2, `${id}: a time for every word`);
    const seconds = samples / RATE; let last = -1;
    for (const { from, to } of timesOf(text, words)) { assert.ok(from > last && to > from && to <= seconds + .001, `${id}: ${from}..${to} of ${seconds}`); last = from; }
    const letters = text.replace(/[^а-яё]/gi, '').length; assert.ok(letters / seconds > 7 && letters / seconds < 21, `${id}: ${letters / seconds} letters a second`);
  }
  data.files.forEach((f, i) => { assert.equal(files[i].length, f.size); assert.equal(ends[i], f.size); });
  assert.deepEqual(readdirSync(folder).sort(), data.files.map(f => f.name).sort(), 'nothing else is in the folder');
});
test('the pack is whole and light, and what is missing is known by name', () => {
  assert.ok(data.files.reduce((sum, f) => sum + f.size, 0) < 24e6); assert.ok(data.files.every(f => f.size < 1.6e6));
  for (const s of sayings) if (!s.text.includes('{')) assert.equal(isRecorded(s.id), s.id in data.lines, s.id);
  for (const [id, numbers] of Object.entries(side.counted as Record<string, number[]>)) for (let n = 2; n <= 30; n++) { assert.equal(isRecorded(id, n), `${id}@${n}` in data.lines, `${id} with ${n}`); assert.equal(numbers.includes(n), `${id}@${n}` in data.lines); }
  assert.ok(LEFT_OUT.size < sayings.length * .05, `${LEFT_OUT.size} sayings are missing`);
  assert.ok(!isRecorded('sum-1', 0));
});

const line = (id: string, spoken: string): Line => ({ id, spoken, shown: spoken.replaceAll('+', ''), style: 'lively' }), of = (id: string) => line(id, texts.get(id)!);
const some = Object.keys(data.lines).filter((_, i) => i % 9 === 0);
const parts = (change: Partial<NarratorParts> = {}): { parts: NarratorParts; loads: string[] } => {
  const loads: string[] = [];
  return { loads, parts: { pack: async () => data, load: async name => { loads.push(name); const b = files[data.files.findIndex(f => f.name === name)]; return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; }, decode: async bytes => new Float32Array(samplesOf(Buffer.from(bytes)) + 7).fill(.5), wait: async () => {}, ...change } };
};
test('recorded phrases come with their words, and every file is loaded once', async () => {
  const { parts: p, loads } = parts(), shares: number[] = [], got = await recorded([...some.map(of), line('new', 'Т+акого он не говор+ил.'), line('calm-1', 'П+равил ег+о слов+а.')], new AbortController().signal, (share, found) => { shares.push(share); assert.equal(found, some.length); }, p);
  assert.deepEqual([...got.keys()].sort(), [...some].sort(), 'changed and new words are not in the pack'); assert.equal(new Set(loads).size, loads.length); assert.equal(shares.at(-1), 1);
  for (const id of some) { const { pcm, rate, words } = got.get(id)!; assert.equal(rate, RATE); assert.equal(pcm.length, data.lines[id][4]); assert.equal(words!.map(w => w.word).join(' '), texts.get(id)!.replaceAll('+', '').split(/\s+/).filter(w => /[а-яё]/i.test(w)).join(' ')); }
});
test('a file that came down badly is asked for again; without a connection the person is told what to do', async () => {
  let calls = 0;
  const flaky = parts(), good = flaky.parts.load, got = await recorded([of(some[0])], new AbortController().signal, undefined, { ...flaky.parts, load: async (name, signal) => { calls++; if (calls === 1) throw new TypeError('Failed to fetch'); const b = await good(name, signal); return calls === 2 ? b.slice(5) : b; } });
  assert.equal(calls, 3); assert.equal(got.size, 1);
  await assert.rejects(recorded([of(some[0])], new AbortController().signal, undefined, parts({ load: async () => { throw new TypeError('Failed to fetch'); } }).parts), /Голос не загрузился. Проверь интернет/);
});
test('a voice file that stands still is given up and asked for again, a slow one may take its time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); let asked = 0; const pass = async (ms: number) => { for (let i = 0; i < 30; i++) await Promise.resolve(); t.mock.timers.tick(ms); for (let i = 0; i < 30; i++) await Promise.resolve(); };
  const mute = recorded([of(some[0])], new AbortController().signal, undefined, parts({ load: (_, signal) => { asked++; return new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))); } }).parts).then(() => 'came', (e: Error) => e.message);
  for (let i = 0; i < 3; i++) await pass(20_000); assert.equal(asked, 3); assert.match(await mute, /^Голос не загрузился\. Проверь интернет/);
  const flow = parts(), good = flow.parts.load; let alive = () => {}, come = () => {}; const slow = recorded([of(some[0])], new AbortController().signal, undefined, { ...flow.parts, load: async (name, signal, moved) => { alive = moved; await new Promise<void>((yes, no) => { come = yes; signal.addEventListener('abort', () => no(signal.reason)); }); return good(name, signal, moved); } });
  for (let i = 0; i < 6; i++) { await pass(15_000); alive(); } come(); assert.equal((await slow).size, 1); assert.equal(flow.loads.length, 1);
});
test('stopping ends the loading at once, and a phrase that cannot be decoded is left to the other voice', async () => {
  const stop = new AbortController(), waiting = recorded(some.map(of), stop.signal, undefined, parts({ load: (_, signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))) }).parts);
  setTimeout(() => stop.abort(), 5); await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal((await recorded([of(some[0]), of(some[1])], new AbortController().signal, undefined, parts({ decode: async () => { throw new Error('EncodingError'); } }).parts)).size, 0);
});
test('a film whose lines are all recorded never starts the model', async () => {
  const page = globalThis as unknown as Record<string, unknown>, before = { document: page.document, fetch: page.fetch, OfflineAudioContext: page.OfflineAudioContext, Worker: page.Worker }, asked: string[] = [];
  Object.assign(page, {
    document: { baseURI: 'https://example.org/hitori-cut/' }, Worker: class { constructor() { throw new Error('the model was started'); } },
    fetch: async (url: URL) => { asked.push(url.pathname); return new Response(readFileSync(new URL('../public/' + url.pathname.replace('/hitori-cut/', ''), import.meta.url)) as unknown as BodyInit); },
    OfflineAudioContext: class { async decodeAudioData(bytes: ArrayBuffer) { return { getChannelData: () => new Float32Array(samplesOf(Buffer.from(bytes))) }; } },
  });
  try {
    const notes: string[] = [], lines = some.slice(0, 12).map(of), said = await speak([lines[0], line('dash', '— … —'), ...lines.slice(1)], new AbortController().signal, (_, note) => notes.push(note));
    assert.deepEqual(said.map(s => s.id), lines.map(l => l.id), 'in the order of the film'); assert.ok(said.every(s => s.words?.length)); assert.equal(notes.at(-1), 'Голос готов'); assert.ok(asked.every(a => a.startsWith('/hitori-cut/narrator/')));
    await assert.rejects(speak([lines[0], line('new', 'Т+акого он не говор+ил.')], new AbortController().signal, () => {}), /the model was started|не умеет озвучивать/);
    const tune = await loadSiteTune(SITE_TUNES[0].id); assert.equal(tune.size, statSync(new URL(`../public/music/${SITE_TUNES[0].file}`, import.meta.url)).size);
  } finally { Object.assign(page, before); }
});
test('a tune that never comes is given up, and a stop ends the waiting at once', async t => {
  const page = globalThis as unknown as Record<string, unknown>, before = { document: page.document, fetch: page.fetch }, real = AbortSignal.timeout.bind(AbortSignal), asked: number[] = [];
  Object.assign(page, { document: { baseURI: 'https://example.org/' }, fetch: (_: URL, { signal }: { signal: AbortSignal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))) });
  let limit = 20; t.mock.method(AbortSignal, 'timeout', (ms: number) => { asked.push(ms); return real(limit); }); const awake = setInterval(() => {}, 1000);
  try {
    await assert.rejects(loadSiteTune(SITE_TUNES[0].id, new AbortController().signal), { name: 'TimeoutError' }); assert.deepEqual(asked, [20_000]);
    limit = 60_000; const stop = new AbortController(), waiting = loadSiteTune(SITE_TUNES[0].id, stop.signal); stop.abort(); await assert.rejects(waiting, { name: 'AbortError' });
  } finally { clearInterval(awake); Object.assign(page, before); }
});
test('the free tunes are there, light, as long as they say, and their authors are named', () => {
  const notice = readFileSync(new URL('../public/licenses/music-CC0.txt', import.meta.url), 'utf8'); let size = 0;
  assert.ok(SITE_TUNES.length >= 6 && new Set(SITE_TUNES.map(t => t.id)).size === SITE_TUNES.length); assert.ok(SITE_TUNES.some(t => t.mood === 'road') && SITE_TUNES.some(t => t.mood === 'fight'));
  for (const { id, file, seconds, credit, name } of SITE_TUNES) {
    const path = new URL(`../public/music/${file}`, import.meta.url); assert.ok(existsSync(path), file);
    const bytes = readFileSync(path), long = (Number(bytes.readBigInt64LE(bytes.lastIndexOf('OggS') + 6)) - bytes.readUInt16LE(bytes.indexOf('OpusHead') + 10)) / 48000; size += bytes.length;
    assert.ok(Math.abs(long - seconds) < .1, `${id}: ${long} s`); assert.ok(long > 60 && long < 185); assert.match(name, /^[А-ЯЁ]/);
    assert.ok(notice.includes(file) && notice.includes(`"${credit.split(', ')[0]}"`), `${file} is in the notice`); assert.match(credit, /CC0 1\.0$/);
  }
  assert.ok(size < 10e6, `${size} bytes`); assert.equal(readdirSync(new URL('../public/music/', import.meta.url)).length, SITE_TUNES.length);
  assert.notEqual(tuneFor(1), tuneFor(2)); assert.equal(tuneFor(3), tuneFor(3 + SITE_TUNES.length));
});
