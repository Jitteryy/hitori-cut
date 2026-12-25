import test from 'node:test';
import assert from 'node:assert/strict';
import { areaOf, cameraAt, coverScale, FIGHT, gradeAt, keyAt, momentsOf, NEUTRAL, overlaysAt, PER_MINUTE, PLAIN, planEffects, retime, rhythm, slowParts, stampText, type Area, type Effect, type Facts, type Kind } from '../src/youtube/effects';
import { createEffectPainter, gradeFilter, moveCamera, paintEffects, releaseEffects, type Context } from '../src/youtube/effects-paint';
import { EFFECT_SOUNDS, effectCues, effectSound, UNDER_SPEECH } from '../src/youtube/effects-sound';
import { FAR, factsOf, montageOf } from '../src/youtube/montage';
import { place } from '../src/youtube/timeline';
import type { Shot, YouTubeProject } from '../src/youtube/contracts';

const ENERGIES = ['calm', 'normal', 'max'] as const, near = (a: number, b: number, by = 1e-9, why = '') => assert.ok(Math.abs(a - b) <= by, `${why} ${a} is not ${b}`);
const of = <K extends Kind>(effects: readonly Effect[], kind: K) => effects.filter(e => e.kind === kind) as Extract<Effect, { kind: K }>[];
const touch = (a: Area, b: Area) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const meet = (a: Effect, b: Effect) => a.at < b.at + b.seconds - 1e-9 && b.at < a.at + a.seconds - 1e-9;
/** A whole match of a quarter of an hour: single kills, streaks, sprays, a talking narrator, quiet stretches, fails. */
const KILLS = [25, 48, 92, 151, 152.8, 188, 251, 305, 306.4, 307.6, 309.5, 360, 407, 469, 470.7, 472, 549, 581, 640, 692, 746, 777, 834];
const MATCH: Facts = {
  seconds: 880, kills: KILLS, real: KILLS, goal: 20, fails: [215, 700], dull: [{ from: 100, to: 140 }, { from: 500, to: 540 }], cuts: Array.from({ length: 70 }, (_, i) => i * 12.5 + 6),
  shots: KILLS.flatMap((k, i) => Array.from({ length: 5 + i % 4 * 9 }, (_, n) => k - n * .1)), speech: Array.from({ length: 150 }, (_, i) => ({ at: i * 5.8 + 1, seconds: 2.6, loud: i % 7 === 0 })),
  words: [{ at: 251, seconds: 1.2 }, { at: 580.5, seconds: 1.5 }], aims: KILLS.map((_, i) => i % 3 ? { x: .35 + .03 * (i % 10), y: i % 5 ? .5 : .2 } : null), marks: [{ at: 60, x: .52, y: .48, label: 'ВОТ ОН' }, { at: 777.2, x: .85, y: .4, label: 'ОН ДУМАЕТ, ЧТО СПРЯТАЛСЯ' }],
};
const plans = () => ENERGIES.map(energy => ({ energy, plan: planEffects(MATCH, { seed: 5, energy }) }));

test('the same facts and seed give the same plan, another seed gives another one', () => {
  for (const { energy, plan } of plans()) { assert.deepEqual(plan, planEffects(MATCH, { seed: 5, energy })); assert.ok(plan.every((e, i) => !i || e.at >= plan[i - 1].at), 'sorted'); }
  assert.notDeepEqual(planEffects(MATCH, { seed: 5, energy: 'normal' }), planEffects(MATCH, { seed: 6, energy: 'normal' }));
  assert.deepEqual(planEffects({ seconds: 600, kills: [] }, { seed: 1, energy: 'max' }), [], 'nothing happens, so nothing is shown');
  assert.deepEqual(planEffects({ seconds: 0, kills: [1], shots: [1], cuts: [1], fails: [1], goal: 5 }, { seed: 1, energy: 'max' }), []);
  // Kills in any order, with a double entry and one behind the end.
  assert.deepEqual(momentsOf({ seconds: 50, kills: [30, 10, 10.001, 70] }).map(m => [m.at, m.kill, m.total]), [[10, 1, 1], [30, 0, 2]]);
});
test('every moment is what it really was: the words follow the true count', () => {
  const moments = momentsOf(MATCH), why = (at: number) => moments.find(m => m.at === at)!.why;
  assert.deepEqual([25, 48, 151, 152.8, 306.4, 307.6, 309.5, 472, 834].map(why), ['first', 'plain', 'step', 'double', 'double', 'triple', 'best', 'triple', 'last']);
  assert.deepEqual([[1, 1], [1, 7], [1, 12], [2, 5], [3, 5], [4, 9], [6, 9]].map(([streak, total]) => stampText({ streak, total })), ['МИНУС ОДИН', 'МИНУС СЕМЬ', 'МИНУС 12', 'ДВОЙНОЙ', 'ТРОЙНОЙ', 'ЧЕТВЕРНОЙ', 'ШЕСТЬ ПОДРЯД']);
  for (const { plan } of plans()) {
    for (const s of of(plan, 'stamp')) { const m = moments.find(k => k.at === s.at)!; assert.equal(s.text, stampText(m)); assert.equal(m.total, KILLS.filter(k => k <= s.at).length); if (s.note?.startsWith('ВСЕГО')) assert.equal(s.note, `ВСЕГО ${KILLS.length}`); }
    assert.equal(of(plan, 'stamp').find(s => s.at === 309.5)!.note, 'ЛУЧШАЯ СЕРИЯ'); assert.equal(of(plan, 'stamp').find(s => s.at === 834)!.note, 'ПОСЛЕДНИЙ');
    for (const g of of(plan, 'goal')) { assert.equal(g.count, KILLS.filter(k => k <= g.at).length); assert.equal(g.goal, 20); }
    assert.equal(of(plan, 'goal').length, KILLS.length + 1, 'once at the beginning and at every kill');
  }
  assert.equal(of(planEffects({ ...MATCH, goal: undefined }, { seed: 5, energy: 'max' }), 'goal').length, 0, 'no goal is invented');
  assert.equal(of(planEffects({ seconds: 60, kills: [20, 21, 40] }, { seed: 1, energy: 'normal' }), 'stamp').find(s => s.at === 21)!.note, undefined, 'the only streak is not called the best one');
});
test('the largest moments are treated largest, and each kind of kill differently', () => {
  for (const { plan } of plans()) {
    const at = (time: number) => plan.filter(e => Math.abs(e.at - time) < .2 && e.kind !== 'goal' && e.kind !== 'heat'), zoom = (time: number) => of(at(time), 'punch')[0]?.scale ?? 0, kinds = (time: number) => at(time).map(e => e.kind).join();
    assert.ok(zoom(309.5) >= zoom(834) && zoom(834) > zoom(25) && zoom(25) > zoom(48), 'zoom'); assert.ok(at(309.5).length > at(25).length && at(25).length > at(48).length);
    assert.equal(new Set([309.5, 834, 25, 48].map(kinds)).size, 4); assert.equal(of(at(309.5), 'sticker')[0]?.what, 'crown'); assert.equal(of(at(834), 'sticker')[0]?.what, 'skull');
  }
  // Two ordinary kills one after another never look the same.
  const single = Array.from({ length: 12 }, (_, i) => 30 + i * 61), plan = planEffects({ seconds: 800, kills: single }, { seed: 3, energy: 'normal' }), looks = single.slice(1, -1).filter((_, i) => (i + 2) % 5).map(k => plan.filter(e => e.at === k).map(e => e.kind).join());
  assert.ok(looks.every((look, i) => !i || look !== looks[i - 1] || !look), looks.join(' | '));
});
test('limits hold in every minute, nothing comes too close and nothing happens in a quiet stretch', () => {
  for (const { energy, plan } of plans()) {
    for (const kind of Object.keys(PER_MINUTE) as (keyof typeof PER_MINUTE)[]) { const times = of(plan, kind).map(e => e.at), most = PER_MINUTE[kind][energy]; times.forEach((t, i) => assert.ok(times[i + most] === undefined || times[i + most] - t >= 60, `${energy} ${kind} at ${t}`)); }
    const flashes = of(plan, 'flash'); flashes.forEach((f, i) => { assert.ok(f.alpha <= .5 && f.seconds < .3); if (i) assert.ok(f.at - flashes[i - 1].at > 1, 'far from a strobe'); });
    for (const s of of(plan, 'shake')) assert.ok(s.seconds < .35 && s.amount <= .018);
    for (const p of of(plan, 'punch')) assert.ok(p.scale >= .04 && p.scale <= .12);
    for (const kind of ['punch', 'stamp', 'shake', 'goal', 'sticker', 'whip', 'grey', 'bars', 'ring'] as const) { const same = of<Kind>(plan, kind); same.forEach((e, i) => { if (i) assert.ok(!meet(e, same[i - 1]), `${kind} twice at ${e.at}`); }); }
    for (const e of plan) { assert.ok(e.at >= 0 && e.at + e.seconds <= MATCH.seconds + 1e-9); for (const d of MATCH.dull!) if (e.at > d.from && e.at < d.to) assert.fail(`${e.kind} at ${e.at} in a quiet stretch`); }
    assert.ok(plan.filter(e => e.kind !== 'goal').length < 23 * 7, 'the film stays watchable');
  }
});
test('words never stand over the fight, over other words or over the enemy', () => {
  for (const { plan } of plans()) {
    for (const e of plan) { const area = areaOf(e); if (!area) continue; for (const [name, zone] of Object.entries(FIGHT)) assert.ok(!touch(area, zone), `${e.kind} at ${e.at} over ${name}`); assert.ok(area.left >= 0 && area.right <= 1 && area.top > .05 && area.bottom < .86); }
    for (const s of of(plan, 'stamp')) {
      assert.ok(!MATCH.words!.some(w => s.at < w.at + w.seconds && w.at < s.at + s.seconds)); const aim = MATCH.aims![KILLS.indexOf(s.at)]; if (aim) assert.ok(!touch(areaOf(s)!, { left: aim.x - .05, right: aim.x + .05, top: aim.y - .08, bottom: aim.y + .08 }), `enemy at ${s.at}`);
      assert.ok(!of(plan, 'ring').some(r => meet(r, s)) && !of(plan, 'grey').some(g => meet(g, s)));
    }
    const shown = plan.filter(e => areaOf(e)); for (const a of shown) for (const b of shown) if (a !== b && meet(a, b)) assert.ok(!touch(areaOf(a)!, areaOf(b)!), `${a.kind} and ${b.kind} at ${a.at}`);
    // Weapons and health may only go when nobody shoots and nobody falls.
    for (const b of of(plan, 'bars')) assert.ok(!KILLS.some(k => k > b.at && k < b.at + b.seconds) && !MATCH.shots!.some(s => s > b.at + .3 && s < b.at + b.seconds));
    assert.deepEqual(of(plan, 'ring').map(r => r.label), ['ВОТ ОН', 'ОН ДУМАЕТ, ЧТО СПРЯТАЛСЯ']);
  }
  assert.equal(of(planEffects({ ...MATCH, slow: [] }, { seed: 5, energy: 'normal' }), 'bars').length, 0, 'no slow motion, no cinema bars');
  assert.deepEqual(of(planEffects({ ...MATCH, slow: [{ from: 833.7, to: 835 }] }, { seed: 5, energy: 'normal' }), 'bars').map(b => [b.at, +b.seconds.toFixed(3)]), [[834, 1]]);
});
test('hits stand on the frame of the kill, and a cut is crossed at full speed', () => {
  const plan = planEffects({ seconds: 60, kills: [10.02, 40], cuts: [33] }, { seed: 2, energy: 'normal' });
  assert.equal(cameraAt(plan, 10.01), NEUTRAL); assert.ok(cameraAt(plan, 10.02).scale > 1.02, 'at once'); assert.ok(overlaysAt(plan, 10.02).some(p => p.kind === 'stamp' && p.word > .4)); assert.deepEqual(overlaysAt(plan, 10.019), []);
  // Two steps: up, a rest, up again.
  const [punch] = of(plan, 'punch'), zoom = (age: number) => cameraAt([punch], punch.at + age).scale - 1; assert.ok(zoom(.05) > punch.scale * .5 && Math.abs(zoom(.12) - zoom(.06)) < punch.scale * .02 && zoom(.2) > punch.scale * .9 && zoom(punch.seconds - .01) < .002);
  const [whip] = of(plan, 'whip'); assert.equal(whip.cut, 33); const a = cameraAt([whip], 32.999), b = cameraAt([whip], 33.001); assert.ok(a.smear > .1 && b.smear > .1); assert.ok(a.dx * b.dx < 0, 'out on one side, in from the other'); assert.ok(cameraAt([whip], 33 - 1 / 6 + .01).smear < .01);
});
test('a shake dies away and no moment shows an empty edge', () => {
  for (const { plan } of plans()) {
    for (const s of of(plan, 'shake')) { const far = (from: number, to: number) => Math.max(...Array.from({ length: 40 }, (_, i) => { const c = cameraAt([s], s.at + s.seconds * (from + (to - from) * i / 40)); return Math.hypot(c.dx * 16 / 9, c.dy); })); assert.ok(far(0, .2) > .5 * s.amount && far(.8, 1) < .1 * s.amount); }
    for (const e of plan) for (let t = e.at; t < e.at + e.seconds; t += 1 / 120) {
      const c = cameraAt(plan, t); assert.ok(c.scale <= 1.62 && c.scale >= 1 && c.x > 0 && c.x < 1 && c.y > 0 && c.y < 1);
      // Every corner of the frame comes from inside of the picture.
      const [w, h] = [1920, 1080]; for (const cx of [0, w]) for (const cy of [0, h]) for (const blur of [-c.smear / 2, c.smear / 2]) {
        const x = cx - w / 2 - (c.dx + blur) * w, y = cy - h / 2 - c.dy * h, u = Math.cos(c.turn) * x + Math.sin(c.turn) * y + w / 2, v = -Math.sin(c.turn) * x + Math.cos(c.turn) * y + h / 2, px = (u - c.x * w) / c.scale + c.x * w, py = (v - c.y * h) / c.scale + c.y * h;
        assert.ok(px >= -1e-6 && px <= w + 1e-6 && py >= -1e-6 && py <= h + 1e-6, `${e.kind} at ${t}: ${px} ${py}`);
      }
    }
  }
  assert.equal(coverScale({ x: .5, y: .5, turn: 0, dx: 0, dy: 0 }), 1); near(coverScale({ x: .5, y: .5, turn: 0, dx: .05, dy: 0 }), 1.1); near(coverScale({ x: .5, y: .5, turn: 0, dx: 0, dy: -.02 }), 1.04); assert.ok(coverScale({ x: .5, y: .5, turn: .01, dx: 0, dy: 0 }) > 1.017);
  // The camera has no jumps besides the hits and the cuts.
  const plan = planEffects({ seconds: 60, kills: [10, 40], speech: [{ at: 25, seconds: 2, loud: 1 }] }, { seed: 2, energy: 'normal' }), quiet = plan.filter(e => e.kind !== 'shake'); for (let t = 10.25; t < 39.9; t += 1 / 60) assert.ok(Math.abs(cameraAt(quiet, t + 1 / 60).scale - cameraAt(quiet, t).scale) < .0115, `${t}`);
  assert.ok(cameraAt(quiet, 26).scale > 1.03, 'a shouted phrase leans in');
});
test('a fail goes grey and nobody cheers, a spray warms the edge and cools down', () => {
  const plan = planEffects(MATCH, { seed: 5, energy: 'max' }), greys = of(plan, 'grey'); assert.deepEqual(greys.map(g => g.at), [215, 700]); assert.deepEqual(greys.map(g => g.sound), ['scratch', 'drop']);
  const g = gradeAt(plan, 215.6); assert.ok(g.grey > .85 && g.dim > .1 && g.contrast > 1.1); assert.equal(gradeAt(plan, 214.9), PLAIN); assert.equal(gradeAt(plan, 216.6), PLAIN); assert.ok(!plan.some(e => e.kind !== 'grey' && e.kind !== 'goal' && meet(e, greys[0])));
  assert.equal(gradeFilter(PLAIN), 'none'); assert.match(gradeFilter(g), /^grayscale\(0\.\d+\) contrast\(1\.\d+\) brightness\(0\.\d+\)$/);
  const spray = planEffects({ seconds: 60, kills: [], shots: [...Array.from({ length: 30 }, (_, i) => 10 + i * .1), 30, 30.1, 30.2] }, { seed: 1, energy: 'normal' }); assert.deepEqual(spray.map(e => e.kind), ['heat']);
  const warm = (t: number) => { const pose = overlaysAt(spray, t)[0]; return pose?.kind === 'heat' ? pose.alpha : 0; }; assert.ok(warm(10.8) < warm(11.6) && warm(11.6) < warm(12.8) && warm(13.15) < warm(12.85) && warm(13.5) === 0); assert.ok(gradeAt(spray, 12.8).warmth > .1);
});
test('the key changes exactly when the overlay does', () => {
  const plan = planEffects(MATCH, { seed: 5, energy: 'max' }); assert.equal(keyAt(plan, 0), ''); assert.equal(keyAt(plan, 120), '', 'nothing over a quiet stretch');
  const stamp = of(plan, 'stamp').find(s => s.at === 25)!, still = [stamp]; assert.equal(keyAt(still, 25.4), keyAt(still, 26)); assert.notEqual(keyAt(still, 25), keyAt(still, 25.034)); assert.notEqual(keyAt(still, 26), keyAt(still, stamp.at + stamp.seconds - .05));
  assert.notEqual(keyAt(plan, 834.5), keyAt(plan, 309.9)); let changes = 0, last = ''; for (let i = 0; i < 26_400; i++) { const key = keyAt(plan, i / 30); if (key !== last) changes++; last = key; } assert.ok(changes < 26_400 * .08, `${changes} of 26400 pictures`);
});
test('the rhythm hurries to the hit, slows into it and comes back, only for the moments that carry the film', () => {
  const shots = [830, 830.1, 833.8, 833.9, 834], r = rhythm(KILLS, { seed: 5, energy: 'normal', seconds: 880, shots }); assert.deepEqual(r, rhythm(KILLS, { seed: 5, energy: 'normal', seconds: 880, shots }));
  r.pace.forEach((p, i) => { assert.ok(p.to > p.from && p.speed >= .4 && p.speed <= 4 && p.from >= 0 && p.to <= 880); if (i) assert.ok(p.from >= r.pace[i - 1].to - 1e-9, 'no overlap'); });
  const speed = (t: number) => r.pace.find(p => t >= p.from && t < p.to)?.speed ?? 1; for (const k of [309.5, 834]) { assert.equal(speed(k), .5); assert.equal(speed(k + 1), 1); assert.ok(speed(k - .3) < 1); } assert.equal(speed(48), 1); assert.equal(speed(25), 1);
  assert.ok(speed(832) > 1.5, 'a fast approach'); for (const s of [...shots, ...KILLS]) assert.ok(speed(s) <= 1, 'but never over a shot or a kill');
  assert.deepEqual(r.stills.map(s => [s.kill, s.label]), [[0, 'МИНУС ОДИН'], [10, 'ЧЕТВЕРНОЙ'], [22, 'МИНУС 23']]); assert.ok(r.stills.every(s => s.seconds >= .3 && s.seconds <= .8));
  near(retime(880, r) - 880, r.added, 1e-6); assert.equal(retime(20, r), 20); for (let t = 0; t < 880; t += .37) assert.ok(retime(t + .37, r) > retime(t, r)); assert.ok(r.hush.length === 2 && r.hush.every(h => h.to - h.from <= .5));
  const slow = slowParts(r), at = retime(834, r); assert.equal(slow.length, 3, 'the best streak, a triple and the last kill'); assert.ok(slow[2].from < at && slow[2].to > at + 1); assert.ok(rhythm(KILLS, { seed: 5, energy: 'max' }).pace.length >= rhythm(KILLS, { seed: 5, energy: 'calm' }).pace.length); assert.deepEqual(rhythm([], { seed: 1, energy: 'max' }), { pace: [], stills: [], hush: [], added: 0 });
  // The film that follows the rhythm gets its bars exactly under the slow motion.
  const kills = KILLS.map(k => retime(k, r)), plan = planEffects({ seconds: retime(880, r), kills, slow }, { seed: 5, energy: 'normal' }); assert.deepEqual(of(plan, 'bars').map(b => b.at), [kills[10], kills[22]]); assert.ok(of(plan, 'bars').every((b, i) => b.at + b.seconds <= slow[i * 2].to + 1e-9 && b.seconds > 1));
});

/* A canvas that only keeps books: which sheets are made, which words are written, and whether every save has its restore. */
type Books = { made: number; words: string[]; open: number; copies: number };
function paper(books: Books) {
  (globalThis as { Path2D?: unknown }).Path2D ??= class {};
  return (width: number, height: number) => {
    const canvas = { width, height } as { width: number; height: number; getContext(): unknown }; books.made++;
    const ctx = new Proxy({ canvas } as Record<string, unknown>, { get: (own, name: string) => name in own ? own[name] : name === 'measureText' ? (text: string) => ({ width: text.length * 60 }) : /^create/.test(name) ? () => ({ addColorStop() {} })
      : (...args: unknown[]) => { if (name === 'save') books.open++; if (name === 'restore') books.open--; if (name === 'fillText') books.words.push(String(args[0])); if (name === 'drawImage') { books.copies++; for (const v of args.slice(1)) assert.ok(Number.isFinite(v), 'a place is a number'); } } });
    canvas.getContext = () => ctx; return canvas as unknown as OffscreenCanvas;
  };
}
test('expensive drawings are made once, and only the true words are written', () => {
  for (const [width, height] of [[1920, 1080], [1280, 720]]) {
    const books: Books = { made: 0, words: [], open: 0, copies: 0 }, make = paper(books), plan = planEffects(MATCH, { seed: 5, energy: 'max' }), painter = createEffectPainter(plan, width, height, make), ctx = make(width, height).getContext('2d') as Context;
    painter.draw(ctx, 24); assert.equal(books.copies, 0, 'nothing happens, nothing is drawn');
    for (let i = 0; i <= 60; i++) painter.draw(ctx, 25 + i / 60); const after = books.made; assert.ok(after < 12); for (let i = 0; i <= 60; i++) painter.draw(ctx, 25 + i / 60); assert.equal(books.made, after, 'the second time nothing is made');
    for (let t = 0; t < 880; t += .05) if (painter.key(t)) painter.draw(ctx, t); assert.equal(books.open, 0, 'every save has its restore');
    const allowed = new Set(of(plan, 'stamp').flatMap(s => [s.text, s.note ?? '', ...s.text.split(/(?<= )/)]).concat(of(plan, 'ring').flatMap(r => [r.label, 'ОН ДУМАЕТ,', 'ЧТО СПРЯТАЛСЯ']), of(plan, 'goal').map(g => String(g.count)), ['ЦЕЛЬ', ' / 20'])); assert.deepEqual([...new Set(books.words)].filter(w => !allowed.has(w)), []);
    painter.dispose(); paintEffects(ctx, plan, 25.3, width, height, make); releaseEffects(); assert.equal(books.open, 0);
  }
});
test('the picture is drawn through the extra camera, blurred only on the way through a cut', () => {
  const books: Books = { made: 0, words: [], open: 0, copies: 0 }, make = paper(books), plan = planEffects({ seconds: 60, kills: [40], cuts: [35] }, { seed: 1, energy: 'normal' }), painter = createEffectPainter(plan, 1280, 720, make), ctx = make(1280, 720).getContext('2d') as Context; let drawn = 0;
  const show = (t: number) => { books.copies = 0; painter.picture(ctx, cameraAt(plan, t), gradeAt(plan, t), () => { drawn++; }); return books.copies; };
  assert.equal(show(10), 0); assert.equal(drawn, 1); assert.ok(show(35) > 8, 'doubled again and again'); assert.equal(drawn, 2, 'the frame itself is decoded and drawn once'); assert.equal(show(40.1), 0); assert.equal(books.open, 0);
  // The matrix does what cameraAt promises: the point of a zoom stays where it is.
  let m = [1, 0, 0, 1, 0, 0]; const mul = (a: number, b: number, c: number, d: number, e: number, f: number) => { const [A, B, C, D, E, F] = m; m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F]; };
  moveCamera({ translate: (x: number, y: number) => mul(1, 0, 0, 1, x, y), scale: (x: number, y: number) => mul(x, 0, 0, y, 0, 0), rotate: (a: number) => mul(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0) } as unknown as Context, { ...NEUTRAL, scale: 1.1, x: .6, y: .4 }, 1000, 500);
  near(m[0] * 600 + m[4], 600, 1e-9); near(m[3] * 200 + m[5], 200, 1e-9); near(m[0], 1.1);
});

test('every sound begins and ends at zero, has a sensible level and nothing near the edge of hearing', () => {
  const peaks = { boom: .5, slam: .42, riser: .2, whip: .24, ding: .16, scratch: .22, drop: .26, tick: .12, cash: .19, heartbeat: .4, rewind: .2, shutter: .42, pop: .16, up2: .17, up3: .17, up4: .17, up5: .17 };
  for (const kind of EFFECT_SOUNDS) {
    const { sound, lead } = effectSound(kind), peak = sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0); near(peak, peaks[kind], 1e-6, kind); assert.ok(sound[0] === 0); near(sound.at(-1)!, 0, 1e-6, kind); assert.ok(sound.length <= 1.5 * 48_000 && sound.length >= .04 * 48_000 && lead >= 0 && lead <= sound.length); assert.equal(effectSound(kind), effectSound(kind));
    for (let i = 1; i < sound.length; i++) assert.ok(Math.abs(sound[i] - sound[i - 1]) < peak * .8, `${kind} clicks at ${i}`); near(sound.reduce((a, b) => a + b, 0) / sound.length, 0, .012, `${kind} is not pushed to one side`);
    // Power above 18 kHz, from the second difference of what a steep filter leaves: tones are nowhere near it.
    if (['ding', 'drop', 'tick', 'heartbeat'].includes(kind)) { let high = 0, all = 0; for (let f = 18_000; f < 24_000; f += 97) { let c = 0, s = 0; const w = 2 * Math.PI * f / 48_000; for (let i = 0; i < sound.length; i += 1) { c += sound[i] * Math.cos(w * i); s += sound[i] * Math.sin(w * i); } high = Math.max(high, Math.hypot(c, s) / sound.length); } for (const v of sound) all += v * v; assert.ok(high < 2e-4 * Math.sqrt(all / sound.length) + 1e-5, `${kind} folds back: ${high}`); }
  }
  // A riser ends on the hit and a whip is loudest on the cut.
  assert.equal(effectSound('riser').lead, effectSound('riser').sound.length); const { sound, lead } = effectSound('whip'), loud = (from: number) => sound.slice(from, from + 960).reduce((a, v) => a + v * v, 0); assert.ok(loud(lead - 480) > 4 * loud(960) && loud(lead - 480) > 4 * loud(sound.length - 1920));
});
test('sounds follow the plan and go down while somebody speaks', () => {
  const quiet = planEffects({ seconds: 60, kills: [20, 40], cuts: [35], fails: [50], goal: 2 }, { seed: 4, energy: 'normal' }), cues = effectCues(quiet); assert.ok(cues.every((c, i) => !i || c.at >= cues[i - 1].at)); const find = (kind: string, at: number) => cues.find(c => c.kind === kind && Math.abs(c.at - at) < .01);
  assert.ok(find('boom', 20) && find('riser', 40) && find('boom', 40) && find('whip', 35) && find('scratch', 50) && cues.some(c => c.kind === 'cash')); assert.ok(find('boom', 40)!.gain > .9);
  const talked = planEffects({ seconds: 60, kills: [20, 40], cuts: [35], fails: [50], goal: 2, speech: [{ at: 0, seconds: 59 }] }, { seed: 4, energy: 'normal' }), under = effectCues(talked); assert.ok(!under.some(c => c.kind === 'riser'), 'no riser over words'); for (const c of under) { const same = find(c.kind, c.at); if (same) near(c.gain, same.gain * UNDER_SPEECH[c.kind], 1e-9, c.kind); }
  assert.deepEqual(effectCues(quiet, [{ at: 0, seconds: 59 }]).map(c => c.gain), cues.map(c => c.gain * UNDER_SPEECH[c.kind])); assert.deepEqual(effectCues([]), []);
  for (const { plan } of plans()) { const all = effectCues(plan, MATCH.speech); for (const c of all) { assert.ok(c.gain > 0 && c.gain <= 1.05 && c.at >= 0 && c.at < MATCH.seconds); assert.ok(all.filter(o => Math.abs(o.at - c.at) < .12 && o.kind !== 'riser').length <= 3, `a heap at ${c.at}`); } }
  // Under speech the loudest 50 ms of any sound stay at least 10 dB below a voice at -16 LUFS in the range that carries words.
  for (const kind of EFFECT_SOUNDS) { const { sound } = effectSound(kind); let low = 0, base = 0, most = 0; const band = sound.map(v => { base += .0385 * (v - base); const above = v - base; low += .41 * (above - low); return low * UNDER_SPEECH[kind]; }); for (let i = 0; i < band.length; i += 480) { let sum = 0; for (let k = i; k < i + 2400; k++) sum += (band[k] ?? 0) ** 2; most = Math.max(most, sum / 2400); } assert.ok(10 * Math.log10(most) < -24, `${kind} ${(10 * Math.log10(most)).toFixed(1)}`); }
});
test('a streak is counted by the clock of the match: what a cut has brought together was not one after the other', () => {
  const kills = [10, 12, 20, 21], real = [100, 102, 400, 401], lengths = (facts: Partial<Parameters<typeof momentsOf>[0]>) => momentsOf({ seconds: 60, kills, ...facts }).map(m => m.length);
  assert.deepEqual(lengths({}), [2, 2, 2, 2]);
  assert.deepEqual(lengths({ real: [100, 140, 400, 401] }), [1, 1, 2, 2], 'forty seconds of the match are missing between the first two');
  assert.deepEqual(lengths({ cuts: [11] }), [1, 1, 2, 2], 'without the clock a cut decides');
  assert.deepEqual(lengths({ real, cuts: [11] }), [2, 2, 2, 2], 'with the clock a cut of a moment changes nothing');
  assert.deepEqual(momentsOf({ seconds: 60, kills: [10, 16], real: [100, 104] }).map(m => m.length), [2, 2], 'slow motion does not end one');
  const words = planEffects({ seconds: 60, kills, real: [100, 140, 400, 440] }, { seed: 1, energy: 'max' }).flatMap(e => e.kind === 'stamp' ? [e.text] : []);
  assert.ok(words.length && words.every(w => w.startsWith('МИНУС')), words.join());
});
test('the layout of a video tells the plan what it needs, and nothing that is not there', () => {
  let n = 0; const shot = (sourceId: string, from: number, to: number, kills: number[] = [], speed = 1): Shot => ({ id: `s${n++}`, sourceId, from, to, speed, kills });
  const project = (shots: Shot[], more: Partial<YouTubeProject> = {}) => ({ width: 1280, height: 720, fps: 30, shots, narration: [], cards: [], outro: null, title: 'УНИЖАЮ', effects: 'normal', ...more }) as unknown as YouTubeProject;
  // Two eliminations a second apart in the video, but of two recordings: no «ДВОЙНОЙ».
  const two = project([shot('a', 10, 20, [19.5]), shot('b', 50, 60, [50.5])]), facts = factsOf(two, place(two)); assert.equal(facts.kills.length, 2); near(facts.kills[1] - facts.kills[0], 1, .05); assert.ok(facts.real![1] - facts.real![0] > 1000); assert.deepEqual(facts.cuts!.map(Math.round), [10]);
  assert.ok(!montageOf(two, place(two)).some(e => e.kind === 'stamp' && e.text === 'ДВОЙНОЙ'));
  const one = project([shot('a', 10, 20, [19.5]), shot('a', 20, 24, [20.5])]); assert.ok(montageOf(one, place(one)).some(e => e.kind === 'stamp' && e.text === 'ДВОЙНОЙ')); assert.deepEqual(factsOf(one, place(one)).cuts, [], 'the recording goes on');
  // A breath that was taken out is no cut, a leap is one.
  const cuts = (gap: number) => { const p = project([shot('a', 0, 10), shot('a', 10 + gap, 30 + gap)]); return factsOf(p, place(p)).cuts!.length; }; assert.equal(cuts(FAR - 1), 0); assert.equal(cuts(FAR + 1), 1);
  const slow = project([shot('a', 0, 10, [9.9]), shot('a', 10, 10.5, [], .5), shot('a', 10.5, 20)], { outro: { seconds: 4 } as YouTubeProject['outro'] }), told = factsOf(slow, place(slow)); near(told.slow![0].from, 10, .05); near(told.slow![0].to, 11, .05); assert.equal(told.goal, undefined); assert.equal(told.fails, undefined); assert.equal(told.words!.at(-1)!.seconds, 4, 'under the invitation nothing else is read');
  assert.deepEqual(montageOf({ ...one, effects: undefined }, place(one)), [], 'a video without the setting stays as it was');
});
