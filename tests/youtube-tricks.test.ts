import test from 'node:test';
import assert from 'node:assert/strict';
import { areaOf, cameraAt, FIGHT, gradeAt, overlaysAt, planEffects, type Effect, type Facts, type Kind } from '../src/youtube/effects';
import { effectCues, UNDER_SPEECH } from '../src/youtube/effects-sound';
import { factsOf, montageOf } from '../src/youtube/montage';
import { checkProject, killMoments, lengthOf, place } from '../src/youtube/timeline';
import { withTricks } from '../src/youtube/tricks';
import type { Shot, YouTubeProject } from '../src/youtube/contracts';

const of = <K extends Kind>(effects: readonly Effect[], kind: K) => effects.filter(e => e.kind === kind) as Extract<Effect, { kind: K }>[];
const meet = (a: Effect, b: Effect) => a.at < b.at + b.seconds - 1e-6 && b.at < a.at + a.seconds - 1e-6;
/** Two matches: three kills in a row at 60, a pair at 150, single ones, and a window with things. */
const film = (kills: [number[], number[]] = [[20, 58.5, 59.4, 60, 150, 151], [40, 100]]): YouTubeProject => {
  const cut = (sourceId: string, own: number[], long: number) => Array.from({ length: long / 20 }, (_, i): Omit<Shot, 'id'> => { const inside = own.filter(k => k >= i * 20 && k < i * 20 + 20); return { sourceId, from: i * 20, to: i * 20 + 20, speed: 1, sound: 1, ...(inside.length ? { kills: inside } : {}) }; });
  return {
    version: 1, width: 1920, height: 1080, fps: 60, shots: [...cut('a', kills[0], 200), ...cut('b', kills[1], 160)].map((s, i) => ({ id: `s${i}`, ...s })), title: 'Две катки', whole: true, effects: 'normal', music: null, gameUnder: .4, logoOpacity: .5, counter: true, outro: null,
    narration: [{ id: 'one', spoken: 'а', shown: 'а', style: 'calm', at: 60, seconds: 4 }, { id: 'two', spoken: 'а', shown: 'а', style: 'calm', at: 70, seconds: 4 }, { id: 'next', spoken: 'а', shown: 'а', style: 'calm', at: 200.2, seconds: 2 }],
    cards: [{ kind: 'chapter', at: 200.3, seconds: 3, text: 'Катка 2' }], cues: [{ kind: 'whoosh', at: 200, gain: .6 }], chapters: [{ at: 0, title: 'Катка 1' }, { at: 200, title: 'Катка 2' }],
    calm: [{ from: 80, to: 92, what: 'way' }, { from: 93, to: 110, what: 'loot' }, { from: 210, to: 236, what: 'way' }],
  };
};

test('a second look shows the last kills in a row again and counts none of them twice', () => {
  const plain = film(), project = withTricks(plain), places = place(project), again = places.filter(p => p.shot.again), long = lengthOf(project) - lengthOf(plain); checkProject(project, new Map([['a', 200], ['b', 160]]));
  assert.equal(killMoments(places).length, 8); assert.equal(again.length, 2); assert.deepEqual(again.map(p => [p.shot.speed, p.shot.hold !== undefined, p.shot.kills]), [[.5, false, undefined], [1, true, undefined]]);
  // The last two of the three are seen again, and the picture stands right after the hit.
  assert.ok(again[0].shot.from < 59.4 && again[0].shot.from > 57 && again[0].shot.to > 60 && again[0].shot.to < 60.3); assert.ok(Math.abs(again[0].start - 61.5) < .02);
  // The recording goes on where it was left, nothing is lost and nothing comes twice.
  const live = project.shots.filter(s => !s.again && s.hold === undefined); for (const id of ['a', 'b']) { const own = live.filter(s => s.sourceId === id); own.forEach((s, i) => { if (i) assert.ok(Math.abs(s.from - own[i - 1].to) < 1e-9); }); assert.ok(Math.abs(own.reduce((sum, s) => sum + s.to - s.from, 0) - (id === 'a' ? 200 : 160)) < 1e-6); }
  // A phrase that has begun stays, everything later moves by the same length.
  assert.equal(project.narration[0].at, 60); const first = again.reduce((sum, p) => sum + p.seconds, 0); assert.ok(Math.abs(project.narration[1].at - 70 - first) < .04); for (const [a, b] of [[project.cards[0].at, 200.9], [project.cues[0].at, 200], [project.chapters[1].at, 200], [project.calm![2].from, 210]]) assert.ok(Math.abs(a - b - long) < .04, `${a} ${b} ${long}`);
  assert.equal(place(project).find(p => p.shot.sourceId === 'b')!.start.toFixed(2), project.chapters[1].at.toFixed(2)); assert.equal(plain.shots.length, 18, 'the plan itself is not touched');
});
test('without kills in a row only the title of a match waits for the paint', () => { const plain = film([[20, 80], [40, 100]]), { cards, ...rest } = withTricks(plain), { cards: before, ...same } = plain; assert.deepEqual(rest, same); assert.deepEqual(cards, [{ ...before[0], at: before[0].at + .6, seconds: before[0].seconds - .3 }]); });
test('the plan: a frame around the second look, a cut-out at its end, a wipe between matches, a meter for a streak', () => {
  const project = withTricks(film()), places = place(project), plan = montageOf(project, places), facts = factsOf(project, places), [replay] = of(plan, 'replay'), wipes = of(plan, 'wipe'), combo = of(plan, 'combo');
  assert.equal(of(plan, 'replay').length, 1); assert.equal(replay.speed, .5); const cut = of(plan, 'freeze').find(f => f.why === 'replay')!; assert.ok(Math.abs(cut.at - replay.at - replay.still) < 1e-6 && Math.abs(cut.at + cut.seconds - replay.at - replay.seconds) < 1e-6);
  assert.ok(facts.slow!.length === 0, 'a second look is no slow kill'); assert.deepEqual(wipes.map(w => w.number), [2]); assert.ok(Math.abs(wipes[0].cut - project.chapters[1].at) < .02);
  assert.deepEqual(combo.map(c => c.count).slice(0, 2), [2, 3]); assert.ok(combo[1].at + combo[1].seconds <= replay.at, 'the meter goes before the second look');
  // Nothing else happens under them, and the camera only comes nearer until the picture stands.
  for (const e of plan) for (const o of [replay, ...wipes]) if (e !== o && !(o === replay && e.kind === 'freeze')) assert.ok(!meet(e, o), `${e.kind} at ${e.at} under ${o.kind}`);
  let before = 0; for (let t = replay.at; t < replay.at + replay.seconds - .01; t += 1 / 60) { const { scale } = cameraAt(plan, t); assert.ok(scale >= before - 1e-9 && scale < 1.3); before = scale; }
  // The paint hides the cut itself, and it is gone soon after.
  const x = (t: number) => { const pose = overlaysAt(wipes, t).find(p => p.kind === 'wipe'); return pose?.kind === 'wipe' ? pose.x : null; }; assert.equal(x(wipes[0].cut), 0); assert.equal(x(wipes[0].cut - 1 / 60), 0); assert.equal(x(wipes[0].cut + 1), null); assert.ok(Math.abs(x(wipes[0].at)!) > .9);
});
test('what stands before the film hits hard, is counted by nobody and does not move the numbers of the matches', () => {
  const plain = film(), later = <T extends { at: number }>(list: readonly T[]) => list.map(i => ({ ...i, at: i.at + 4 })), open: YouTubeProject = {
    ...plain, shots: [{ id: 'one', sourceId: 'b', from: 98, to: 101, speed: 1, sound: 1 }, { id: 'still', sourceId: 'a', from: 19.9, to: 19.9, speed: 1, hold: 1, sound: 1 }, ...plain.shots], narration: later(plain.narration), cards: later(plain.cards), cues: [], chapters: [{ at: 0, title: 'а' }, { at: 204, title: 'б' }], calm: [],
    opening: { kind: 'stop', seconds: 4, hits: [2], words: [{ at: 2, seconds: .9, text: 'ПЕРВЫЙ ПОШЁЛ' }, { at: 3.03, seconds: .97, text: 'СТОЙ СМИРНО', note: 'Я ЕЩЁ НЕ ПОЗДОРОВАЛСЯ' }], stop: { from: 3, to: 4, hush: true }, waits: { sourceId: 'a', at: 20 }, goal: 8 },
  };
  const project = withTricks(open), places = place(project), facts = factsOf(project, places), plan = montageOf(project, places); checkProject(project, new Map([['a', 200], ['b', 160]]));
  assert.equal(killMoments(places).length, 8); assert.deepEqual(facts.matches!.map(m => m.number), [2]); assert.deepEqual(of(plan, 'wipe').map(w => w.number), [2]); assert.deepEqual(facts.stills, [], 'the stop is no cut-out');
  // One scene of its own: nothing of the film comes into it, and its picture has no colour while it stands.
  const early = plan.filter(e => e.at < 4); assert.ok(early.every(e => e.why === 'ahead')); assert.deepEqual([...new Set(early.map(e => e.kind))].sort(), ['flash', 'grey', 'punch', 'shake', 'stamp']); assert.deepEqual(of(early, 'stamp').map(s => s.text), ['ПЕРВЫЙ ПОШЁЛ', 'СТОЙ СМИРНО']);
  assert.equal(gradeAt(plan, 2.9).grey, 0); assert.ok(gradeAt(plan, 3.2).grey > .9 && gradeAt(plan, 3.98).grey > .9); assert.equal(gradeAt(plan, 4.01).grey, 0);
  // Both promises are kept where they belong, and the first real kill keeps its place in the count.
  const words = of(plan, 'stamp').filter(s => s.why !== 'ahead'); assert.equal(words[0].text, 'ДОЖДАЛСЯ'); assert.ok(Math.abs(words[0].at - 24) < .02); const paid = words.find(w => w.note === 'КАНАЛ ОСТАЁТСЯ')!; assert.equal(paid.text, '8 ИЗ 8'); assert.equal(paid.at, killMoments(places)[7]);
  assert.ok(of(plan, 'goal').every(g => g.at > 4 && g.goal === 8) && of(plan, 'goal').some(g => g.count === 8)); assert.equal(of(plan, 'road').length, 0, 'nobody shows how the bet ends');
  assert.equal(factsOf(plain, place(plain)).ahead, undefined); assert.equal(factsOf(plain, place(plain)).goal, undefined);
});
test('comic cards come only where nobody falls, never twice the same, and their numbers are true', () => {
  const calm: Facts['calm'] = [{ from: 10, to: 60, what: 'way' }, { from: 61, to: 90, what: 'loot' }, { from: 100, to: 290, what: 'way' }], kills = [66, 95, 297], plan = planEffects({ seconds: 320, kills, calm }, { seed: 3, energy: 'normal' }), cards = of(plan, 'comic');
  assert.ok(cards.length > 5); for (const c of cards) { const area = areaOf(c)!; for (const [name, zone] of Object.entries(FIGHT)) assert.ok(area.right <= zone.left || area.left >= zone.right || area.bottom <= zone.top || area.top >= zone.bottom, `${c.text} over ${name}`); assert.ok(!kills.some(k => k > c.at - 2 && k < c.at + c.seconds)); for (const e of plan) if (e !== c && areaOf(e)) assert.ok(!meet(e, c)); }
  cards.forEach((c, i) => { if (i) assert.ok(c.at - cards[i - 1].at > 17); }); const said = cards.filter(c => !c.clock && c.until === undefined).map(c => c.text); assert.ok(said.slice(1).every((t, i) => t !== said[i]), said.join());
  const shown = (card: (typeof cards)[number], t: number) => { const pose = overlaysAt(plan, t).find(p => p.kind === 'comic'); return pose?.kind === 'comic' ? pose.count : null; };
  const clock = cards.find(c => c.clock)!; assert.equal(shown(clock, clock.at + .5), Math.floor(clock.at + .5)); const down = cards.find(c => c.until !== undefined)!; assert.ok(kills.includes(down.until!)); assert.equal(shown(down, down.at + .5), Math.ceil(down.until! - down.at - .5));
  assert.equal(of(planEffects({ seconds: 320, kills }, { seed: 3, energy: 'normal' }), 'comic').length, 0, 'nobody has looked, so nothing is said');
});
test('the line of the film counts what is behind and what is still to come', () => {
  const kills = [20, 40, 58, 140, 200, 260, 330, 380], calm: Facts['calm'] = [{ from: 70, to: 130, what: 'way' }, { from: 270, to: 320, what: 'way' }], facts = { seconds: 400, kills, calm }, plan = planEffects(facts, { seed: 3, energy: 'normal' }), roads = of(plan, 'road');
  assert.equal(roads.length, 2); assert.ok(roads[1].at - roads[0].at > 130); for (const r of roads) { assert.equal(r.count, kills.filter(k => k <= r.at).length); assert.ok(r.count > 2 && kills.length - r.count > 2); assert.deepEqual(r.marks, kills.map(k => k / 400)); assert.ok(Math.abs(r.share - r.at / 400) < 1e-9 && r.marks.filter(m => m <= r.share).length === r.count); const area = areaOf(r)!; assert.ok(area.bottom < FIGHT.crosshair.top && area.left > .2); assert.ok(!plan.some(e => e !== r && areaOf(e) && meet(e, r))); }
  assert.equal(of(planEffects({ ...facts, kills: [20, 380] }, { seed: 3, energy: 'normal' }), 'road').length, 0);
});
test('every kill gets an answer, and the sounds of the tricks stay under the voice', () => {
  const kills = Array.from({ length: 40 }, (_, i) => 12 + i * 15 + (i % 4 === 3 ? -12 : 0)), plan = planEffects({ seconds: 640, kills }, { seed: 9, energy: 'normal' }), silent = kills.filter(k => !plan.some(e => Math.abs(e.at - k) < .2)); assert.ok(silent.length <= 2, silent.join());
  for (const c of of(plan, 'close')) assert.ok(c.seconds >= .3 && c.seconds <= .5); const project = withTricks(film()), fx = montageOf(project, place(project)), quiet = effectCues(fx, []), under = effectCues(fx, [{ at: 0, seconds: 999 }]);
  for (const kind of ['rewind', 'shutter', 'pop', 'up2', 'up3'] as const) { const a = quiet.find(c => c.kind === kind)!, b = under.find(c => c.kind === kind)!; assert.ok(a && b, kind); assert.ok(b.gain <= a.gain * UNDER_SPEECH[kind] + 1e-9 && UNDER_SPEECH[kind] < .5); }
});
