import test from 'node:test';
import assert from 'node:assert/strict';
import type { Facts } from '../src/auto/known';
import type { Clip } from '../src/metro-feed';
import type { Material } from '../src/youtube/contracts';
import { closeUp, plainWords } from '../src/youtube/cover-plain';
import { loadMatches } from '../src/youtube/matches';
import { arrange, brings, GATHER, lineUp, supposed } from '../src/youtube/picks';
import { filmTitle } from '../src/youtube/texts';

const facts = (id: string, kills: number[], extra: Partial<Facts> = {}): Facts => ({
  duration: 90, width: 1600, height: 720, fps: 60, clutter: 0, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: 90 }], jumps: [], light: [], score: 5, names: { cut: 0, left: false },
  events: kills.map((at, i) => ({ id: `${id}-${i}`, sourceId: id, kind: 'elimination', start: at - 1, action: at - .1, result: at, end: at + 1.5, calm: 3, confidence: 1, evidence: ['reward', 'shots'], own: true, area: null })), ...extra } as Facts);
const clip = (id: string, extra: Partial<Clip> = {}): Clip => ({ id, url: `https://www.kuaishou.com/short-video/${id}`, title: id, author: id, duration: 90, preview: '', added: 1, clarity: .9, size: .8, coverage: .8, fight: .9, likeness: .8, ratio: 2.2, moments: [], style: [], ...extra });
const row = (n: number, from = 8) => Array.from({ length: n }, (_, i) => from + i * 7);

test('a browser that knows only the number of the film begins with another strong recording and takes other clips than the films beside it', () => {
  const ids = Array.from({ length: 60 }, (_, i) => `c${i}`), known = new Map(ids.map((id, i) => [id, facts(id, row(3 + i % 8, 9 + i % 3))])), clips = ids.map(id => clip(id)); known.set('c7', facts('c7', Array.from({ length: 12 }, (_, i) => 10 + i * 3)));
  const film = (n: number, from = clips) => {
    const { used, opened, seed } = supposed(from, known, new Set(), n), hand: Material[] = []; let have = 0;
    for (const { clip: c } of lineUp(from, known, used, new Set(), seed).queue) { hand.push({ id: c.id, name: c.id, file: new File([], c.id), clip: c, scan: { ...known.get(c.id)!, sound: null, cuts: [] } } as unknown as Material); if ((have += brings(known.get(c.id)!)) >= GATHER) break; }
    return arrange(hand, seed, opened).map(m => m.id);
  };
  for (const from of [clips, clips.slice(0, 14)]) {
    const films = Array.from({ length: 12 }, (_, i) => film(i + 1, from));
    films.slice(1).forEach((f, i) => { assert.notEqual(f[0], films[i][0], `films ${i + 1} and ${i + 2}`); assert.notDeepEqual(f, films[i]); assert.ok(known.get(f[0])!.events.length >= 4, `${f[0]} is strong`); });
    if (from === clips) films.slice(1).forEach((f, i) => assert.ok(f.filter(id => films[i].includes(id)).length <= f.length * .35, `${f} / ${films[i]}`));
  }
  assert.deepEqual([...supposed(clips, known, new Set(), 5).opened], [...supposed(clips, known, new Set(), 5).opened], 'the same number, the same answer');
});

test('soft, foreign, upright and empty clips are never picked, nobody looks at a spoiled one again', () => {
  const known = new Map([['good', facts('good', row(6))], ['soft', facts('soft', row(9), { width: 960, height: 430 })], ['foreign', facts('foreign', row(9), { names: { cut: .19, left: true } })], ['none', facts('none', [])], ['tall', facts('tall', row(9), { width: 720, height: 1280 })], ['blink', facts('blink', row(1), { duration: 9 })], ['brisk', facts('brisk', [4.9, 8.7], { duration: 10.9 })], ['spoiled', facts('spoiled', row(9))]]);
  const { queue, aside } = lineUp([...known.keys(), 'new', 'newTall'].map(id => clip(id, id === 'newTall' ? { ratio: .5 } : {})), known, new Map(), new Set(['spoiled']), 1);
  assert.deepEqual([queue.map(q => q.clip.id).sort(), aside], [['brisk', 'good', 'new'], 2]);
});

test('clips no film has shown come first, then the ones shown longest ago, and the dice mix the rest', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `c${i}`), known = new Map(ids.map((id, i) => [id, facts(id, row(4 + i % 4))])), used = new Map([['c3', 300], ['c1', 100], ['c2', 200]]), order = (seed: number) => lineUp(ids.map(id => clip(id)), known, used, new Set(), seed).queue;
  for (const seed of [1, 2, 3]) { const queue = order(seed); assert.deepEqual(queue.slice(-3).map(q => [q.clip.id, q.last]), [['c1', 100], ['c2', 200], ['c3', 300]]); assert.ok(queue.slice(0, 9).every(q => q.last === undefined)); }
  assert.deepEqual(order(5), order(5)); assert.ok(new Set([1, 2, 3, 4, 5, 6].map(s => order(s)[0].clip.id)).size > 2, 'films begin with different clips');
});

test('nobody dies under the hello, and the goodbye has room after the last kill', () => {
  const material = [['early', [2, 30, 88]], ['late', [12, 40, 86]], ['calm', [3, 20, 60]], ['full', [4, 50, 87]]].map(([id, kills]) => ({ id, scan: facts(id as string, kills as number[]) }) as unknown as Material), openings = new Set<string>();
  for (let seed = 1; seed < 30; seed++) { const order = arrange(material, seed).map(m => m.id); assert.deepEqual([order[0], order[3], [...order].sort()], ['late', 'calm', ['calm', 'early', 'full', 'late']]); openings.add(order.join()); }
  assert.equal(openings.size, 2); assert.equal(arrange(material.slice(0, 1), 1).length, 1);
});

test('clips of one author stand side by side, the strongest is the last one, and the weakest never comes right after the first', () => {
  const clip = (id: string, author: string, kills: number[]) => ({ id, clip: { author }, scan: facts(id, kills) }) as unknown as Material, spread = (n: number) => Array.from({ length: n }, (_, i) => 12 + i * 60 / n);
  const material = [clip('a1', 'a', spread(4)), clip('b1', 'b', spread(5)), clip('weak', 'c', [20]), clip('a2', 'a', spread(5)), clip('d', 'd', spread(6)), clip('best', 'e', [12, 30, 32, 34, 36, 38, 50, 52, 54, 56])];
  for (let seed = 1; seed < 30; seed++) { const order = arrange(material, seed).map(m => m.id); assert.equal(Math.abs(order.indexOf('a1') - order.indexOf('a2')), 1, order.join()); assert.ok(order[0] === 'best' || order[5] === 'best', order.join()); assert.notEqual(order[1], 'weak', order.join()); assert.equal(new Set(order).size, 6); }
});

test('no title is given twice, every number in it is true, and it fits', () => {
  const taken: string[] = [];
  for (let seed = 1; seed <= 120; seed++) {
    const kills = seed % 4 ? 20 + seed % 30 : 0, title = filmTitle({ kills, seconds: 660, recordings: 8 }, seed, taken);
    assert.ok(title.length <= 80 && !taken.includes(title), title); assert.doesNotMatch(title, /без бан|не банят|безопасн|целая катка|\+/i); const n = /(\d+)\s*КИЛЛ/i.exec(title); if (n) assert.equal(Number(n[1]), kills, title); taken.push(title);
  }
});

test('the words of a cover are two short lines, and a number is only there when it is true', () => {
  const seen = new Set<string>(); for (let seed = 1; seed < 80; seed++) { const [a, b] = plainWords({ eliminations: 37 }, seed); assert.ok(a.length <= 12 && b.length <= 12, `${a} / ${b}`); seen.add(a + b); const n = /\d+/.exec(`${a} ${b}`); if (n) assert.equal(n[0], '37'); assert.doesNotMatch(plainWords({ eliminations: 1 }, seed).join(' '), /\d/); }
  assert.ok(seen.size > 8);
  // The simple cover holds to the same rule as the good ones: walls are only named when the cheat was seen.
  const lines = (sight?: boolean) => Array.from({ length: 200 }, (_, i) => plainWords({ eliminations: 7 }, i, sight).join(' ')); assert.ok(!lines().some(l => /СТЕН|ВИЖУ|ПРЯТАТЬСЯ/.test(l))); assert.ok(lines(true).some(l => /СТЕН/.test(l)));
  for (const [w, h] of [[1600, 720], [1920, 1080], [960, 720]]) { const v = closeUp(w, h, .1); assert.ok(v.x >= 0 && v.y >= h * .1 && v.x + v.width <= w + .01 && v.y + v.height <= h, `${w}x${h}`); assert.ok(Math.abs(v.width / v.height - 16 / 9) < .01); }
});

test('a list of whole matches that never arrives does not hold the search', async t => {
  const real = AbortSignal.timeout.bind(AbortSignal); t.mock.method(AbortSignal, 'timeout', () => real(20));
  t.mock.method(globalThis, 'fetch', (_url: string, { signal }: RequestInit) => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason), { once: true })));
  const waiting = new Promise<string>(done => setTimeout(() => done('still waiting'), 1500));
  assert.equal(await Promise.race([loadMatches(new AbortController().signal).then(() => 'answer', () => 'given up'), waiting]), 'given up');
});
