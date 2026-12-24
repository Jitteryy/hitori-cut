import test from 'node:test';
import assert from 'node:assert/strict';
import type { Shot, YouTubeProject } from '../src/youtube/contracts';
import { checkProject, framesOf, goesOn, killMoments, lengthOf, place, sourceTime } from '../src/youtube/timeline';

const shot = (from: number, to: number, more: Partial<Shot> = {}): Shot => ({ id: `${from}`, sourceId: 'a', from, to, speed: 1, sound: 1, ...more });
const project = (shots: Shot[], more: Partial<YouTubeProject> = {}): YouTubeProject => ({
  version: 1, width: 1280, height: 720, fps: 60, shots, narration: [], cards: [], cues: [], chapters: [], music: null, gameUnder: .4, logoOpacity: .4, counter: true, outro: null, title: 'Проба', ...more,
});

test('twelve minutes of odd lengths stay on whole frames and do not drift', () => {
  const shots = Array.from({ length: 430 }, (_, i) => i % 9 === 4 ? shot(i, i, { hold: .7137 }) : shot(i, i + 1.6331 + (i % 7) * .0173, { speed: i % 5 === 2 ? 2.3 : i % 5 === 3 ? .5 : 1 }));
  for (const fps of [30, 60] as const) {
    const places = place({ shots, fps }), exact = shots.reduce((sum, s) => sum + (s.hold ?? (s.to - s.from) / s.speed), 0);
    places.forEach((p, i) => {
      assert.ok(Number.isInteger(p.first) && p.frames > 0); assert.equal(p.start, p.first / fps); assert.equal(p.seconds, p.frames / fps);
      if (i) assert.equal(p.first, places[i - 1].first + places[i - 1].frames, 'no frame is lost or shown twice between two shots');
      assert.ok(Math.abs(p.start - p.exact) <= .5 / fps + 1e-9);
    });
    assert.ok(Math.abs(lengthOf({ shots, fps }) - exact) <= .5 / fps + 1e-9); assert.equal(framesOf(places), Math.round(exact * fps));
  }
  assert.equal(lengthOf({ shots: [], fps: 30 }), 0);
});
test('a frame knows its moment of the recording, also in slow motion, sped up and held', () => {
  const [a, b, c, d] = place({ shots: [shot(10, 12.01), shot(12.01, 12.51, { speed: .5 }), shot(12.51, 12.51, { hold: .8 }), shot(12.51, 20.51, { speed: 4 })], fps: 30 });
  assert.equal(sourceTime(a, 1), 11);
  assert.ok(Math.abs(sourceTime(b, 2.51) - 12.26) < 1e-9); assert.equal(sourceTime(c, c.start + .3), 12.51);
  assert.ok(Math.abs(sourceTime(d, d.exact + 1) - 16.51) < 1e-9);
  // Never a frame outside of the shot, though borders are rounded.
  for (const p of [a, b, c, d]) for (let n = 0; n < p.frames; n++) { const t = sourceTime(p, (p.first + n) / 30); assert.ok(t >= p.shot.from && t <= p.shot.to); }
});
test('pieces of one recording that go on share one clock', () => {
  const shots = [shot(5.113, 7.777), shot(7.777, 9.001), shot(9.001, 11)], places = place({ shots, fps: 30 });
  assert.ok(goesOn(shots[0], shots[1])); assert.ok(goesOn(shot(3, 3, { hold: 1 }), shot(3, 5))); assert.ok(!goesOn(shots[0], shots[2])); assert.ok(!goesOn(shots[0], { ...shots[1], sourceId: 'b' })); assert.ok(!goesOn(undefined, shots[0]));
  let last = -1;
  for (const p of places) for (let n = p.first; n < p.first + p.frames; n++) { const t = sourceTime(p, n / 30); if (last >= 0) assert.ok(Math.abs(t - last - 1 / 30) < 1e-6 || n === p.first && t - last > .015); last = t; }
});
test('every elimination is counted once, at its own moment', () => {
  const at = (shots: Shot[]) => killMoments(place({ shots, fps: 60 })).map(t => +t.toFixed(3));
  assert.deepEqual(at([shot(10, 12, { kills: [11, 12, 13] }), shot(20, 24, { speed: 2, kills: [22] })]), [1, 3], 'a mark outside of its shot is not shown');
  assert.deepEqual(at([shot(11, 13), shot(10, 14, { kills: [12] })]), [4], 'the teaser carries no marks');
  assert.deepEqual(at([shot(11, 13, { kills: [12] }), shot(20, 21), shot(10, 14, { kills: [12] })]), [5], 'and should it carry one, the later showing counts');
  assert.deepEqual(at([shot(10, 12, { kills: [12] }), shot(12, 12, { hold: 1, kills: [12] }), shot(12, 13, { kills: [12, 12] })]), [2], 'a held picture and what follows are one showing');
  assert.deepEqual(at([shot(10, 12, { kills: [11] }), shot(10, 12, { sourceId: 'b', kills: [11] })]), [1, 3], 'the same second of two recordings');
});
test('a plan that cannot be made is refused before the work begins', () => {
  const seconds = new Map([['a', 60]]), good = project([shot(1, 30), shot(30, 30, { hold: 1 }), shot(30, 50, { speed: 2 })], { narration: [{ id: '1', spoken: '', shown: '', style: 'calm', at: 1, seconds: 3 }, { id: '2', spoken: '', shown: '', style: 'calm', at: 4, seconds: 2 }], cards: [{ kind: 'accent', at: 2, seconds: 1, text: 'Минус два' }], cues: [{ kind: 'hit', at: 5, gain: 1 }], chapters: [{ at: 0, title: 'Начало' }, { at: 20, title: 'Финал' }], music: { alone: .2, under: .1 } });
  checkProject(good, seconds);
  const bad: [string, Partial<YouTubeProject>][] = [
    ['size', { width: 1920 }], ['nothing', { shots: [] }], ['unknown recording', { shots: [shot(1, 9, { sourceId: 'z' })] }], ['after the end', { shots: [shot(1, 61)] }], ['speed', { shots: [shot(1, 9, { speed: 9 })] }],
    ['empty', { shots: [shot(4, 4)] }], ['no number', { shots: [shot(NaN, 9)] }], ['zoom', { shots: [shot(1, 30, { zoom: { from: .5, to: 1, x: .5, y: .5 } })] }], ['two voices', { narration: [{ ...good.narration[0] }, { ...good.narration[1], at: 2 }] }],
    ['voice after the end', { narration: [{ ...good.narration[0], at: 200 }] }], ['card after the end', { cards: [{ kind: 'accent', at: 99, seconds: 1, text: 'х' }] }], ['chapters', { chapters: [...good.chapters].reverse() }], ['music', { music: { alone: NaN, under: 0 } }],
    ['too long', { shots: Array.from({ length: 20 }, () => shot(1, 50)) }], ['less than a frame', { shots: [shot(1, 30), shot(2, 2.001)] }],
  ];
  for (const [name, change] of bad) assert.throws(() => checkProject({ ...good, ...change }, seconds), /План видео не сошёлся/, name);
});
