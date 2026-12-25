import test from 'node:test';
import assert from 'node:assert/strict';
import { ranks } from '../src/youtube/cover-figures';
import { drawPoster, makePosters, MOST_TARGETS, postersFor, type PosterName } from '../src/youtube/cover-poster';
import { dice } from '../src/youtube/cover-pixels';
import { coverWords, type CoverFacts } from '../src/youtube/cover-words';
import { streakOf } from '../src/youtube/film-cover';
import type { Make } from '../src/youtube/cover-art';

const posters = (facts: CoverFacts, seed: number) => postersFor(facts, coverWords(facts, seed), seed), text = (p: { words: { top: string; bottom: string } }) => `${p.words.top} ${p.words.bottom}`;
/** A canvas that draws nothing, but takes no broken number and keeps what was written on it. */
function blank(said: string[] = []): Make {
  return ((width: number, height: number) => {
    assert.ok(width > 0 && height > 0 && Number.isInteger(width) && Number.isInteger(height), `${width} x ${height}`); const state: Record<string, unknown> = {}, stops = { addColorStop: (at: number, colour: string) => { assert.ok(at >= 0 && at <= 1); assert.doesNotMatch(colour, /NaN|undefined/); } }; let depth = 0;
    const own: Record<string, unknown> = { canvas: { width, height, convertToBlob: async () => new Blob([new Uint8Array(1000)]) }, save: () => { depth++; }, restore: () => assert.ok(--depth >= 0), measureText: (t: string) => ({ width: t.length * 300 }), createLinearGradient: () => stops, createRadialGradient: (...a: number[]) => { assert.ok(a.every(Number.isFinite) && a[2] >= 0 && a[5] >= 0); return stops; }, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), fillText: (t: string) => said.push(t) };
    const ctx = new Proxy(own, { get: (_, key: string) => key in own ? own[key] : key in state ? state[key] : (...args: unknown[]) => { for (const a of args) if (typeof a === 'number') assert.ok(Number.isFinite(a), `${key}(${args.join()})`); }, set: (_, key: string, value) => { assert.notEqual(key, 'filter', 'Safari has no filters'); if (typeof value === 'string') assert.doesNotMatch(value, /NaN|undefined/); state[key] = value; return true; } });
    return { width, height, getContext: () => ctx } as unknown as OffscreenCanvas;
  }) as unknown as Make;
}

test('covers of videos side by side are of another kind and say something else', () => {
  for (const facts of [{ kills: 52, streak: 6, sight: true }, { kills: 49, sight: true }, { kills: 59, streak: 6, sight: true, minutes: 11 }, { kills: 20, streak: 4 }] as CoverFacts[]) {
    const main = Array.from({ length: 20 }, (_, turn) => posters({ ...facts, turn }, 3 + turn * 17 % 5)), firsts = main.map(m => m[0]), few = !facts.sight || !facts.streak;
    for (let i = 1; i < firsts.length; i++) { assert.notEqual(firsts[i].name, firsts[i - 1].name, `${JSON.stringify(facts)} ${i}`); assert.notEqual(text(firsts[i]), text(firsts[i - 1])); }
    // The same words come back only after many videos.
    for (let i = 0; i < firsts.length; i++) for (let k = 1; k < (few ? 5 : 10) && i + k < firsts.length; k++) assert.notEqual(text(firsts[i]), text(firsts[i + k]), `${text(firsts[i])}: ${i} and ${i + k}`);
    for (const list of main) { assert.equal(new Set(list.map(p => p.name)).size, list.length); for (const p of list) { assert.ok(text(p).split(' ').length <= 4, text(p)); for (const n of text(p).match(/\d+/g) ?? []) assert.ok([String(facts.kills), String(facts.streak)].includes(n), text(p)); if (!facts.sight) assert.doesNotMatch(text(p), /СТЕН|ВИЖУ|ВИДИШЬ|ЗНАЮ/); } }
  }
});

test('a poster shows only what is known about the video', () => {
  for (let seed = 0; seed < 60; seed++) {
    const none = posters({}, seed); assert.deepEqual(none.map(p => p.name), ['crowd']); assert.doesNotMatch(text(none[0]), /\d|СТЕН|ВИЖУ|СПРЯТ|КАТК|ОДИН|СОЛО/);
    for (const p of posters({ kills: 43, streak: 7, sight: true }, seed)) { for (const n of text(p).match(/\d+/g) ?? []) assert.ok(['43', '7'].includes(n), text(p)); assert.ok(text(p).split(' ').length <= 4, text(p)); assert.doesNotMatch(text(p), /КАТКУ|БЕСПЛАТН|БАН/); }
    for (const p of posters({ kills: 20, streak: 4 }, seed)) assert.ok(p.name !== 'split' && p.name !== 'aim', 'no look through walls that the video does not show');
  }
  assert.equal(text(posters({ kills: 21 }, 1)[0]), '21 КИЛЛ С ЧИТАМИ'); assert.equal(text(posters({ kills: 43, whole: true }, 1)[0]), '43 ЗА КАТКУ'); assert.ok(posters({ solo: true }, 1).some(p => text(p) === 'ОДИН ПРОТИВ ВСЕХ'));
  assert.ok(!posters({ kills: 3, streak: 2 }, 1).some(p => /\d/.test(text(p)))); assert.ok(!posters({ kills: Number.NaN, streak: Infinity }, 1).some(p => /\d|NaN|Inf/.test(text(p))));
});
test('three posters of one video are of three kinds', () => {
  for (let seed = 0; seed < 40; seed++) for (const facts of [{ kills: 43, sight: true }, { kills: 12, streak: 6, sight: true }, { sight: true }, { kills: 9, streak: 5 }]) { const names = posters(facts, seed).slice(0, 3).map(p => p.name); assert.equal(names.length, 3, JSON.stringify([facts, names])); assert.equal(new Set(names).size, 3); }
  assert.ok(posters({ kills: 40, streak: 5, sight: true }, 2).slice(0, 3).some(p => p.name === 'board')); assert.ok(!posters({ kills: 40, streak: MOST_TARGETS + 1 }, 2).some(p => p.name === 'board'));
});
test('a row of eliminations is counted by the clock of one recording', () => {
  const shot = (sourceId: string, ...kills: number[]) => ({ sourceId, kills }) as unknown as Parameters<typeof streakOf>[0][number];
  assert.equal(streakOf([shot('a', 10, 15, 20), shot('a', 60, 65)]), 3); assert.equal(streakOf([shot('a', 10), shot('b', 12), shot('c', 14)]), 1, 'cuts between recordings make no row');
  assert.equal(streakOf([shot('a', 15), shot('a', 10), shot('a', 15)]), 2, 'a repeated moment counts once'); assert.equal(streakOf([shot('a')]), 0);
});
test('every poster is drawn without a recording, says its words and shows as many targets as it claims', async () => {
  for (const name of ['number', 'split', 'crowd', 'board', 'aim'] as PosterName[]) for (const top of name === 'number' ? ['7', '43', '128'] : name === 'board' ? ['МИНУС 3', 'МИНУС 10'] : ['БЕЗ ЧИТА']) {
    const said: string[] = [], make = blank(said), { real, enemies } = drawPoster(make(1280, 720).getContext('2d') as never, { name, words: { top, bottom: 'С ЧИТАМИ' } }, undefined, 5, make); assert.equal(real, false); assert.ok(said.includes(top) && said.includes('С ЧИТАМИ')); assert.ok(enemies >= 3); if (name === 'board') assert.equal(enemies, Number(top.slice(6)));
  }
  let steps = 0; const made = await makePosters([], { kills: 12, sight: true }, 3, { make: blank(), onCover: () => steps++ }); assert.equal(made.length, 3); assert.equal(steps, 3); assert.equal(new Set(made.map(m => m.name)).size, 3);
  await assert.rejects(makePosters([], {}, 1, { make: blank(), signal: AbortSignal.abort() }));
});
test('a crowd stands in rows, the far ones first and small', () => {
  const all = ranks(4, 9, { left: 300, right: 1280, far: 500, near: 730 }, { far: 120, near: 340 }, dice(3)); assert.ok(all.length > 20); for (let i = 1; i < all.length; i++) assert.ok(all[i].depth >= all[i - 1].depth); assert.ok(all[0].size < all.at(-1)!.size / 2);
});
