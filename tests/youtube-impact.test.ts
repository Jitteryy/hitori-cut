import test from 'node:test';
import assert from 'node:assert/strict';
import { effectSound } from '../src/youtube/effects-sound';
import { landHits, OVER, powerOfAll, STRESS, stressOf, thump, type Placed } from '../src/youtube/impact';
import { HOP, LEVEL, RATE } from '../src/youtube/mix';

const hops = 20 * RATE / HOP, power = (units: number) => 10 ** ((units + .691) / 10), units = (p: number) => 10 * Math.log10(p) - .691;
const flat = (level: number) => new Float32Array(hops).fill(power(level));
/** Loudness of everything together in the .4 s behind a moment. */
const at = (time: number, under: Float32Array, placed: readonly Placed[]) => { const all = powerOfAll(placed, hops), from = Math.round(time * RATE / HOP); let sum = 0; for (let i = from; i < from + 80; i++) sum += under[i] + all[i]; return units(sum / 80); };
const cue = (kind: Parameters<typeof effectSound>[0], time: number, gain: number): Placed => { const { sound, lead } = effectSound(kind); return { sound, start: Math.round(time * RATE) - lead, at: time, gain }; };

test('a kill is louder than the talk by as much as the moment is large, with a voice over it and without', () => {
  // A blow all alone stops before it distorts; in a film there are always shots and music beside it.
  for (const [level, slack] of [[-60, 1.2], [-24, .7], [LEVEL.speech, .5], [LEVEL.speech + 2, 1]] as const) {
    const under = flat(level), placed = landHits([{ at: 3, power: .3 }, { at: 9, power: 1 }], [], under), wanted = (p: number) => LEVEL.speech + OVER.least + (OVER.most - OVER.least) * p;
    assert.ok(Math.abs(at(3, under, placed) - wanted(.3)) < slack, `${level}: ${at(3, under, placed)}`); assert.ok(Math.abs(at(9, under, placed) - wanted(1)) < slack, `${level}: ${at(9, under, placed)}`);
    assert.ok(at(15, under, placed) < level + .01, 'nothing where nobody falls');
  }
});
test('the sounds of the effects do not add up with the blow, and what belongs to no kill stays as it is', () => {
  const under = flat(-30), full = [cue('boom', 5, 1), cue('slam', 5, 1), cue('up3', 5.03, 1), cue('riser', 5, .9), cue('whip', 12, .7)], placed = landHits([{ at: 5, power: .5 }], full, under), wanted = LEVEL.speech + OVER.least + (OVER.most - OVER.least) * .5;
  assert.ok(Math.abs(at(5, under, placed) - wanted) < 1, String(at(5, under, placed))); assert.equal(placed.find(p => p.at === 12)!.gain, .7); assert.equal(full[0].gain, 1, 'the given list is not changed');
  assert.equal(placed[3].gain, .9, 'a riser is heard before the hit'); assert.ok(placed.length > full.length);
});
test('three kills in one second are no tower', () => {
  const under = flat(-30), placed = landHits([{ at: 4, power: .5 }, { at: 4.3, power: .5 }, { at: 4.6, power: .9 }], [], under); for (const t of [4, 4.3, 4.6]) assert.ok(at(t, under, placed) < LEVEL.speech + OVER.most + 1.2, `${t} ${at(t, under, placed)}`);
});
test('blows differ, begin at once and hide no consonants', () => {
  const sounds = [0, 1, 2, 3, 4].map(n => thump(n).sound); assert.equal(new Set(sounds).size, 5); assert.equal(thump(5), thump(0));
  for (const s of sounds) {
    const high = s.reduce((m, v) => Math.max(m, Math.abs(v)), 0); assert.ok(Math.abs(high - .55) < 1e-3 && Math.abs(s[0]) < .01 && Math.abs(s[s.length - 1]) < 1e-3); assert.ok(s.findIndex(v => Math.abs(v) > .5 * high) < .012 * RATE);
    // A simple difference of neighbours over 1 kHz: the energy above it against all of it.
    let low = 0, top = 0, all = 0; for (const v of s) { low += .123 * (v - low); top += (v - low) ** 2; all += v * v; } assert.ok(top / all < .06, String(top / all));
  }
});
test('a kill is shouted, a quiet stretch is told', () => {
  const kills = [30, 60]; assert.equal(stressOf({ at: 30.05, seconds: 2 }, kills), STRESS.kill); assert.equal(stressOf({ at: 29.8, seconds: 2 }, kills), STRESS.kill); assert.equal(stressOf({ at: 26, seconds: 2 }, kills), STRESS.near); assert.equal(stressOf({ at: 45, seconds: 3 }, kills), STRESS.calm); assert.equal(stressOf({ at: 27, seconds: 5 }, kills), STRESS.near, 'a sentence that runs over a kill does not change');
});
