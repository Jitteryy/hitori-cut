import assert from 'node:assert/strict';
import test from 'node:test';
import { createLoudness, type Loudness } from '../src/auto/gunfire';
import type { SoundPiece } from '../src/auto/sound/contracts';
import { arrange, gunsOf, loudStretches, merged, placeShown, type Seen } from '../src/auto/sound/place-shots';
import type { Burst } from '../src/auto/sound/shotcounter';

const near = (a: readonly number[], b: readonly number[], slack = 1e-6) => { assert.equal(a.length, b.length, `${a.map(v => v.toFixed(3))} against ${b.map(v => v.toFixed(3))}`); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= slack, `${v} against ${b[i]}`)); };
const row = (start: number, count: number, step = .1) => Array.from({ length: count }, (_, i) => start + i * step);
const burst = (start: number, count: number, period = .1, left = 24): Burst => ({ period: count > 3 ? period : 0, shots: row(start, count, period).map((time, i) => ({ time, even: time, left: left - i, confidence: 1 })) });
const seen = (...bursts: Burst[]): Seen => ({ from: 'counter', bursts, weapon: null }), flashed = (...bursts: Burst[]): Seen => ({ from: 'flash', bursts, weapon: null }), covered: Seen = { from: null, bursts: [], weapon: null };
const holding = (kind: NonNullable<Seen['weapon']>['kind'], sure: number, ...bursts: Burst[]): Seen => ({ ...seen(...bursts), weapon: { kind, sure } });
const file = new File(['a'], 'a.mp4'), other = new File(['b'], 'b.mp4');
const piece = (start: number, duration: number, at: number, extra: Partial<SoundPiece> = {}): SoundPiece => ({ file, start, duration, at, ...extra });

test('a shot sounds where its picture is shown, and only there', () => {
  // The first burst began before the cut and goes on after it; the second piece shows only what lies in it.
  const { shots, by } = arrange([piece(10, 1, 0), piece(30, 2, 1), piece(5, 1, 3)], [{ own: [2, 0, 1], seen: [seen(), seen(burst(9.75, 14)), seen(burst(30.5, 3))] }]);
  near(shots.map(s => s.time), [...row(.05, 10), 1.5, 1.6, 1.7]);
  assert.equal(by, 'counter'); assert.ok(shots.every(s => s.gun === 'mk14' && !s.original));
});

test('a shot whose picture opens the piece is kept, and pieces that touch do not play it twice', () => {
  // One take cut into two pieces of the reel; the shot at 10.995 stands on the seam.
  const take = [burst(10.795, 5)];
  near(placeShown([piece(10, 1, 0), piece(11, 1, 1)], [take, take], ['mk14', 'mk14']).map(s => s.time), [.795, .895, .995, 1.095, 1.195]);
  // Ten milliseconds before the first picture of the piece: it is that picture that shows the shot.
  near(placeShown([piece(11, 1, 4)], [[burst(10.99, 1)]], ['mk14']).map(s => s.time), [4]);
  near(placeShown([piece(11, 1, 4)], [[burst(10.95, 1)]], ['mk14']).map(s => s.time), []);
  near(merged([{ time: 1.02, gun: 'mk14' }, { time: 1, gun: 'mk14' }, { time: 1.06, gun: 'mk14' }]).map(s => s.time), [1, 1.06]);
});

test('a shot sounds with the frame of the reel that shows it', () => {
  // The cut lies between two pictures of the recording, so every one of them waits two thirds of a frame.
  const shown = (start: number, fps: number, pace: number) => placeShown([{ ...piece(start, 1, 2), fps }], [[burst(10.2, 5, pace)]], ['mk14']).map(s => s.time);
  near(shown(10 + 2 / 90, 30, .1), row(2.2, 5));
  // On the frame nothing waits, and the rhythm of the weapon stays even when the reel has fewer pictures than the recording.
  near(shown(10, 60, .1), row(2.2, 5));
  const slower = shown(10, 30, 7 / 60); slower.slice(1).forEach((t, i) => assert.ok(Math.abs(t - slower[i] - 7 / 60) < 1e-9)); assert.ok(slower[0] > 2.2 && slower[0] < 2.217);
});

test('a doubtful change of the number makes no sound', () => {
  const row = burst(10.2, 5), shots = row.shots.map((s, i) => i === 2 ? { ...s, confidence: .1 } : s);
  near(placeShown([piece(10, 1, 0)], [[{ ...row, shots }]], ['mk14']).map(s => s.time), [.2, .3, .5, .6]);
});

test('the weapon is a marksman rifle unless another one was recognised', () => {
  assert.deepEqual(gunsOf([seen(), null, covered]), ['mk14', 'mk14', 'mk14']);
  // Two pieces show the rifle and one a sniper rifle; where the weapon was not clear, it is the usual one of this recording.
  assert.deepEqual(gunsOf([holding('sniper', .95), holding('rifle', .95), holding('rifle', .8), holding('marksman', .3), covered]), ['sniper', 'rifle', 'rifle', 'rifle', 'rifle']);
  assert.deepEqual(gunsOf([holding('rifle', .5)]), ['mk14'], 'a guess is not enough'); assert.deepEqual(gunsOf([holding('smg', .5)]), ['smg'], 'nothing else fires that fast'); assert.deepEqual(gunsOf([holding('machinegun', .9)]), ['rifle']);
  // Every recording has its own weapon.
  const { shots } = arrange([piece(0, 3, 0), piece(0, 3, 3, { file: other })], [{ own: [0], seen: [holding('smg', .9, burst(1, 10, .055))] }, { own: [1], seen: [seen(burst(1, 4))] }]);
  assert.deepEqual([...new Set(shots.map(s => `${s.time < 3} ${s.gun}`))], ['true smg', 'false mk14']);
});

test('it is said how the shots were found', () => {
  const pieces = [piece(0, 2, 0), piece(5, 2, 2)], by = (...list: Seen[]) => arrange(pieces, [{ own: [0, 1], seen: list }]).by;
  assert.equal(by(seen(burst(1, 5)), seen()), 'counter'); assert.equal(by(flashed(burst(1, 6)), covered), 'flash');
  assert.equal(by(seen(burst(1, 5)), flashed(burst(5.5, 6))), 'mixed'); assert.equal(by(seen(), seen()), 'none');
  assert.deepEqual(arrange(pieces, [{ own: [0, 1], seen: null }]), { shots: [], by: 'none' });
});

/** A quiet recording with stretches of loud crackling. */
function recording(loud: readonly [number, number][], seconds = 20, base = .002): Loudness {
  const rate = 48000, samples = new Float32Array(rate * seconds), meter = createLoudness(rate);
  let a = 7;
  for (let i = 0; i < samples.length; i++) { a = Math.imul(a, 1103515245) + 12345 | 0; const t = i / rate; samples[i] = a / 2147483648 * (loud.some(([s, e]) => t >= s && t < e) ? .2 * Math.exp(-(t % .1) / .05) : base); }
  meter.add(samples); return meter.finish();
}

test('when nothing at all is seen, clear automatic fire is laid over the loud stretches', () => {
  const sound = recording([[4, 5.2], [12, 12.2], [15, 16]]), [first, second, ...more] = loudStretches(sound);
  near([first.start, first.end, second.start, second.end], [4, 5.2, 15, 16], .08); assert.equal(more.length, 0, 'a short noise is no burst');
  const found = arrange([piece(4.5, 2, 0, { sound }), piece(10, 3, 2, { sound })], [{ own: [0, 1], seen: [covered, covered] }]);
  assert.equal(found.by, 'sound'); assert.ok(found.shots.length >= 6 && found.shots.length <= 9, `${found.shots.length}`); assert.ok(found.shots.every(s => s.time < .8));
});

test('the sound alone never adds shots to a reel that has seen ones, nor to a piece whose counter stands still', () => {
  const sound = recording([[4, 5.2], [10, 11]]), pieces = [piece(4, 1.5, 0, { sound }), piece(10, 1, 1.5, { sound })];
  const mixed = arrange(pieces, [{ own: [0, 1], seen: [covered, seen(burst(10.2, 5))] }]);
  assert.equal(mixed.by, 'counter'); assert.equal(mixed.shots.length, 5);
  assert.deepEqual(arrange(pieces, [{ own: [0, 1], seen: [seen(), seen()] }]), { shots: [], by: 'none' });
  // Under a song nothing stands out.
  assert.deepEqual(loudStretches(recording([[4, 5.2]], 20, .1)), []);
});
