import test from 'node:test';
import assert from 'node:assert/strict';
import type { FightEvent } from '../src/auto/events';
import { createGame, GAME_LOOKS, outside, strange, within } from '../src/auto/game';
import { LOOK, type Range } from '../src/auto/shots';

const W = LOOK.width, H = LOOK.height;
const noise = (x: number, y: number, n: number) => ((Math.imul(Math.imul(x * 73856093 ^ y * 19349663 ^ n * 83492791, 0x5bd1e995) >>> 13 ^ n, 0x5bd1e995) >>> 16) & 255);
/** The game: a world that moves and round the edges its buttons, which never do. */
const buttons = (x: number, y: number) => (x < 40 || x > 118 || y > 74) && x % 5 < 2 && y % 5 < 2 ? 240 : null;
const world = (x: number, y: number, n: number) => 60 + (noise((x + n * 3) >> 2, (y + n) >> 2, 7) >> 2);
/** An advert: a window on a desktop that keeps still, with large letters under it. */
const advert = (x: number, y: number) => x > 20 && x < 70 && y > 15 && y < 45 ? 200 + noise(x >> 1, y >> 1, 3) % 50 : y > 62 && y < 78 && noise(x >> 2, y >> 2, 5) > 120 ? 250 : 25;
const hit = (at: number, own = true): FightEvent => ({ id: `e${at}`, sourceId: 'a', kind: 'elimination', start: at - 1, action: at - .1, result: at, end: at + 1.5, confidence: 1, evidence: ['reward'], own, area: null });
/** `over` tells what is seen instead of the game at a second. */
function clip(duration: number, over: (time: number) => ((x: number, y: number, n: number) => number) | null) {
  const game = createGame();
  for (let n = 0; n < duration * GAME_LOOKS; n++) { const g = new Uint8Array(W * H), other = over(n / GAME_LOOKS); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) g[i] = other ? other(x, y, n) : buttons(x, y) ?? world(x, y, n); game.add(n / GAME_LOOKS, g); }
  return (hits: readonly number[], shots: readonly Range[] = [{ start: 0, end: duration }], words: readonly Range[] = []) => game.played(hits.map(t => hit(t)), shots, [], duration, words);
}
const near = (found: readonly Range[] | null, wanted: readonly (readonly [number, number])[]) => { assert.ok(found, 'known'); assert.equal(found.length, wanted.length, JSON.stringify(found)); found.forEach((r, i) => assert.ok(Math.abs(r.start - wanted[i][0]) <= .3 && Math.abs(r.end - wanted[i][1]) <= .3, JSON.stringify(found))); };

test('an advert in front of the game goes to the last second, even when most of the clip is an advert', () => {
  near(clip(40, t => t < 18 ? advert : null)([22, 26, 33]), [[18, 40]]);
  near(clip(40, t => t < 26 ? advert : null)([30, 35]), [[26, 40]]);
});
test('a loading picture, results and a test picture in the middle and at the end are no game', () => {
  near(clip(60, t => t >= 25 && t < 30 || t >= 55 ? (x, y) => (x * 3 + y) % 200 : null)([10, 20, 40, 50]), [[0, 25], [30, 55]]);
});
test('what stands between two parts of an advert is the advert too, and so is everything behind the last picture of it', () => {
  // The cheat's menu over the game, a little game, a price list, and then the fight.
  near(clip(60, t => t >= 4 && t < 9 || t >= 16 && t < 19 ? advert : null)([25, 40]), [[19, 60]]);
  near(clip(60, t => t >= 50 && t < 54 ? advert : null)([25, 40]), [[0, 50]]);
});
test('a kill made under a strange picture does not hold the advert in the clip', () => near(clip(60, t => t >= 16 && t < 19 ? advert : null)([18.4, 19.5, 40]), [[19, 60]]));
test('subtitles that begin at once are an advert, later ones are not cut here', () => {
  const plain = clip(60, () => null);
  near(plain([25, 40], undefined, [{ start: .4, end: 2.5 }, { start: 3, end: 7 }, { start: 30, end: 33 }]), [[7.1, 60]]);
  near(plain([25, 40], undefined, [{ start: 12, end: 14 }]), [[0, 60]]);
});
test('a flash, a button that is covered for a moment and an open bag stay in the game', () => {
  near(clip(40, t => Math.abs(t - 20) < .05 ? () => 255 : null)([10, 30]), [[0, 40]]);
  // The bag covers the right half for five seconds.
  near(clip(40, t => t >= 20 && t < 25 ? (x, y, n) => x > 100 ? 40 : buttons(x, y) ?? world(x, y, n) : null)([10, 30]), [[0, 40]]);
});
test('a channel name over the whole clip is no button: the results under it are found', () => {
  const name = (x: number, y: number) => y > 3 && y < 14 && x % 4 < 2 ? 250 : null;
  const game = createGame();
  for (let n = 0; n < 200; n++) { const g = new Uint8Array(W * H); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) g[i] = name(x, y) ?? (n >= 160 ? 50 + (x + y) % 3 : buttons(x, y) ?? world(x, y, n)); game.add(n / 5, g); }
  near(game.played([hit(10), hit(25)], [{ start: 0, end: 40 }], [], 40), [[0, 32]]);
});
test('without buttons nothing is claimed', () => {
  const game = createGame();
  for (let n = 0; n < 200; n++) { const g = new Uint8Array(W * H); for (let i = 0; i < g.length; i++) g[i] = world(i % W, Math.floor(i / W), n); game.add(n / 5, g); }
  assert.equal(game.played([hit(10)], [{ start: 0, end: 40 }], [], 40), null);
});
test('the last question counts the seconds that are no game', () => {
  const game = [{ start: 18, end: 40 }];
  assert.ok(Math.abs(strange([{ start: 0, end: 20 }, { start: 30, end: 35 }], game) - 18) < 1e-9); assert.equal(strange([{ start: 18, end: 25 }], game), 0);
  assert.equal(strange([{ start: 0, end: 20 }], undefined), 0); assert.ok(strange([{ start: 1, end: 2 }], []) === 1);
  assert.deepEqual(outside(game, 50), [{ start: 0, end: 18 }, { start: 40, end: 50 }]);
  assert.deepEqual(within([{ start: 0, end: 20 }, { start: 21, end: 50 }], game), [{ start: 18, end: 20 }, { start: 21, end: 40 }]); assert.deepEqual(within([{ start: 0, end: 5 }], null), [{ start: 0, end: 5 }]);
});
