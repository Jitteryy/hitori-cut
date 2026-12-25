import test from 'node:test';
import assert from 'node:assert/strict';
import { silence } from '../src/silence';

test('a decoder that hangs is noticed, a laptop that slept is not taken for one', () => {
  let clock = 0, over = 0, step = () => {}, ended = 0; const run = (ms: number) => silence(ms, () => { over++; }, { now: () => clock, every: work => { step = work; return () => { ended++; }; } }), pass = (ms: number) => { clock += ms; step(); };
  const s = run(45_000); for (let i = 0; i < 8; i++) pass(5000); assert.equal(over, 0); s.heard(); for (let i = 0; i < 8; i++) pass(5000); assert.equal(over, 0); pass(5000); assert.deepEqual([over, ended], [1, 1]);
  const slept = run(30_000); pass(5000); pass(3_600_000); assert.equal(over, 1, 'an hour of sleep'); slept.heard(); pass(5000); assert.equal(over, 1);
  run(45_000); pass(60_000); pass(60_000); assert.equal(over, 1); pass(60_000); assert.equal(over, 2, 'a tab in the background');
});
