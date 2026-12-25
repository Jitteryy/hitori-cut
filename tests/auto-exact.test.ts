import test from 'node:test';
import assert from 'node:assert/strict';
import { EXACT, packExact, readExact, type Exact } from '../src/auto/exact';
import type { FightEvent } from '../src/auto/events';

const event = (over: Partial<FightEvent>): FightEvent => ({ id: 'e', sourceId: 'clip-3xabc', kind: 'elimination', start: 1, action: 1.2333333333333334, result: 2.0166666666666666, end: 4, confidence: .93, own: true, evidence: ['sign', 'reward', 'notice'], area: { left: .4, top: .7, right: .6, bottom: .74 }, ...over });
const whole = (): Exact => {
  const events = [event({ calm: .5, seen: 1.25, gaps: [[.3, .7]], visible: .91 }), event({ kind: 'knock', result: 9.5, start: 8, action: 9, end: 11, area: null, own: false })];
  const scan: Exact['scan'] = { duration: 28.8, width: 1600, height: 720, fps: 60, sound: { rate: 100, all: new Float32Array(3), sharp: Float32Array.of(-100, -40.2, -12) }, clutter: .01, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: 12.35 }, { start: 12.4, end: 28.8 }], cuts: [12.4], jumps: [12.4, 20], light: [90, 91, 8], events, loot: [{ start: 20, end: 22 }], marks: [{ time: .125, inside: false }, { time: .25, x: -.12, all: [-.12, .4], inside: true }] };
  return {
    size: 9790795, scan, dated: { ...scan, shots: [{ start: 0, end: 28.8 }], cuts: [], events: [{ ...events[0], result: 2.05, seen: undefined, gaps: undefined }, events[1]] }, names: { cut: .1, left: false, lone: .12, stays: [{ left: .1, top: .2, right: .3, bottom: .25 }], covers: [{ left: 0, top: .9, right: .12, bottom: .95 }] }, still: [{ start: 20, end: 24 }],
    watched: [{ start: 0, end: 14.4, seen: { from: 'counter', weapon: { kind: 'rifle', sure: .8 }, rounds: { left: .5, top: .9, right: .55, bottom: .95 }, bursts: [{ period: .1, shots: [{ time: 1.5, even: 1.502, left: 29, confidence: .9 }, { time: 1.6, even: 1.602, left: 28, confidence: .2 }] }] } }, { start: 14.4, end: 28.8, seen: { from: null, weapon: null, bursts: [] } }],
  };
};
const travelled = (value: Exact) => readExact(JSON.parse(JSON.stringify(packExact(value))), 'clip-3xabc');

test('everything about a clip survives the way to the page', () => {
  const was = whole(), now = travelled(was), plain = ({ id: _, ...e }: FightEvent) => JSON.parse(JSON.stringify(e));
  assert.deepEqual(now.scan.events.map(plain), was.scan.events.map(e => ({ ...plain(e), action: Math.round(e.action * 1e6) / 1e6, result: Math.round(e.result * 1e6) / 1e6 })));
  assert.equal(now.dated.events[0].result, 2.05); assert.equal(now.dated.events[0].seen, undefined);
  // An event the closer look left alone is written once.
  assert.equal(now.dated.events[1], now.scan.events[1]);
  assert.deepEqual([now.names, now.still, now.watched, now.scan.shots, now.dated.shots, now.scan.loot, now.scan.marks, now.scan.light, now.size], [was.names, was.still, was.watched, was.scan.shots, was.dated.shots, was.scan.loot, was.scan.marks, was.scan.light, was.size]);
  // The loudness only travels where no shot was seen.
  assert.equal(now.scan.sound?.sharp.length, 0);
  assert.deepEqual([...travelled({ ...was, watched: [was.watched[1]] }).scan.sound!.sharp], [-100, -40, -12]);
  assert.equal(travelled({ ...was, scan: { ...was.scan, sound: null } }).scan.sound, null);
});

test('a file of other rules or a damaged one is not used', () => {
  const good = JSON.parse(JSON.stringify(packExact(whole())));
  assert.throws(() => readExact({ ...good, v: EXACT + 1 }, 'a')); assert.throws(() => readExact(null, 'a')); assert.throws(() => readExact({ ...good, g: 5 }, 'a'));
  assert.throws(() => readExact({ ...good, e: [[9, 0, 0, 0, 0, 1, 1, 0, 0, -1, -1, -1]] }, 'a')); assert.throws(() => readExact({ ...good, d: 'long' }, 'a'));
});
