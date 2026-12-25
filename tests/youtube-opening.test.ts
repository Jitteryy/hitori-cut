import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FightEvent } from '../src/auto/events';
import { DEFAULT_OUTRO } from '../src/outro';
import type { Line, Material, Spoken, StoryOptions } from '../src/youtube/contracts';
import { montageOf, toldOf } from '../src/youtube/montage';
import { hashOf, isRecorded, LEFT_OUT, RATE, timesOf, wordsIn, wordsOf, type NarratorPack } from '../src/youtube/narrator';
import { goalOf, goodOnes, turnOf, type Kind } from '../src/youtube/opening';
import { estimate } from '../src/youtube/phrases';
import { checkProject, killMoments, lengthOf, place } from '../src/youtube/timeline';
import { withTricks } from '../src/youtube/tricks';
import { filmOf, filmTime, layOutWhole, outlineWhole } from '../src/youtube/whole';

const pack = JSON.parse(readFileSync('src/youtube/narrator-pack.json', 'utf8')) as NarratorPack, heard = new Map(Object.values(pack.lines).map(e => [e[0], e]));
/** The recorded voice as it really is: the length of every phrase and the time of its words. */
const voice = (lines: readonly Line[]): Spoken[] => lines.map(l => {
  const entry = heard.get(hashOf(l.cut?.of ?? l.spoken)); if (!entry) return { id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * 1000)) };
  const whole = new Float32Array(entry[4]), { pcm, words } = l.cut ? wordsIn(whole, entry[5], l.cut.from, l.cut.to) : { pcm: whole, words: entry[5] }; return { id: l.id, rate: RATE, pcm, words: timesOf(l.spoken, words) };
});
/** Clips like those of the feed, with a cheat that is seen and a player who aims before he shoots. */
const clips = (n: number, kills: (i: number) => number[] = i => [11, 24.5, 38, 51].slice(0, 2 + i % 3), change: Partial<FightEvent> = {}): Material[] => Array.from({ length: n }, (_, i) => {
  const id = `clip${i}`, duration = 70 + i, own = kills(i);
  return {
    id, name: `${id}.mp4`, file: new File([], `${id}.mp4`), clip: { url: `https://www.kuaishou.com/short-video/${id}` } as Material['clip'], still: [], fired: own.flatMap(k => [-.6, -.4, -.2, 0].map(d => k + d)),
    scan: { duration, width: 1600, height: 720, fps: 30, sound: null, clutter: 0, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: duration }], cuts: [], jumps: [], light: Array.from({ length: duration * 2 + 1 }, () => 95), loot: [],
      events: own.map((k, j): FightEvent => ({ id: `${id}-${j}`, sourceId: id, kind: 'elimination', start: k - 1, action: k - .1, result: k, end: k + 1.5, calm: 2, confidence: 1, evidence: ['reward', 'shots'], own: true, area: null, visible: .8 + .02 * j, ...change })) },
  };
});
const all: Kind[] = ['stop', 'bet', 'run'], others = (kind: Kind) => all.filter(k => k !== kind).map(k => `${k}-hello`);
function make(list: readonly Material[], kind: Kind, seed = 5, change: Partial<StoryOptions> = {}) {
  const options: StoryOptions = { narrator: true, look: 1, logoOpacity: .5, counter: true, outro: DEFAULT_OUTRO, music: true, whole: { recorded: false, before: others(kind), voice: { says: isRecorded } }, ...change };
  const outline = outlineWhole(list, options, seed), project = withTricks({ ...layOutWhole(outline, list, voice(outline.lines), options), effects: 'normal' }), places = place(project), told = toldOf(project, places);
  checkProject(project, new Map(list.map(m => [m.id, m.scan.duration])));
  return { outline, project, places, told, film: filmOf(list), opening: project.opening!, shown: places.slice(0, places.length - told.length), kills: killMoments(places), said: project.narration, plan: montageOf(project, places) };
}
const SEEDS = [1, 2, 3, 4, 5, 6];

test('every kind: good kills of later on, the hello within five seconds, and only recorded words', () => {
  for (const kind of all) for (const seed of SEEDS) {
    const { opening, project, shown, told, film, kills, said, places, plan } = make(clips(10), kind, seed), name = `${kind}, seed ${seed}`, hello = said.find(l => l.id === `${kind}-hello`)!;
    assert.equal(opening.kind, kind, name); assert.ok(opening.seconds > 3.5 && opening.seconds < 10, `${name}: ${opening.seconds}`); assert.ok(Math.abs(shown.reduce((sum, p) => sum + p.seconds, 0) - opening.seconds) < .02, name);
    assert.equal(hello.shown, 'Всем привет! Сегодня унижаю с читами в Метро Рояль.'); assert.ok(hello.at < 5, `${name}: ${hello.at}`); assert.ok(said[0].at < .9, name);
    for (const l of said) if (l.at < opening.seconds + 1) assert.ok(heard.has(hashOf(make(clips(10), kind, seed).outline.lines.find(o => o.id === l.id)!.cut?.of ?? l.spoken)), `${name}: ${l.id}`);
    // Two or three fall in advance, from different recordings. The film counts none of them and shows them later, not in its first minute, and never its very last one.
    assert.ok(opening.hits.length >= 2 && opening.hits[0] < 1.1, name); assert.equal(kills.length, film.kills.length, name); assert.ok(shown.every(p => !p.shot.kills));
    const offset = new Map(film.parts.map(p => [p.material.id, p.offset])), last = film.kills[film.kills.length - 1];
    for (const { shot } of shown) { const at = shot.from + offset.get(shot.sourceId)!; assert.ok(filmTime(film, at) > 57, name); assert.ok(told.some(p => p.shot.sourceId === shot.sourceId && p.shot.from <= shot.from + 1e-6 && p.shot.to >= shot.to - 1e-6), name); assert.ok(last < at || last > shot.to + offset.get(shot.sourceId)!, name); }
    assert.ok(new Set(shown.map(p => p.shot.sourceId)).size >= 3, name);
    // The film goes on right behind it, a fight comes soon, and the words of the opening stand alone.
    assert.ok(kills[0] - opening.seconds < 11 && kills[0] - opening.seconds > 3, `${name}: ${kills[0] - opening.seconds}`); assert.ok(plan.filter(e => e.at < opening.seconds - .01).every(e => e.why === 'ahead'), name);
    opening.words.forEach((w, i) => { const next = opening.words[i + 1]; assert.ok(w.seconds >= .3 && (!next || w.at + w.seconds <= next.at + 1e-3), `${name}: ${w.text}`); });
    said.forEach((l, i) => assert.ok(!i || l.at >= said[i - 1].at + said[i - 1].seconds + .03, `${name}: ${l.id}`)); assert.equal(place(project)[shown.length].start, places[shown.length].start);
  }
});

test('stop: the third one is stopped before he falls, the hello comes instead, and he falls much later in his own place', () => {
  for (const seed of SEEDS) {
    const { opening: { waits, stop, seconds, hits, words }, shown, told, said, plan } = make(clips(10), 'stop', seed), halt = shown[shown.length - 1], at = (id: string) => said.find(l => l.id === id)!, hello = at('stop-hello');
    assert.equal(hits.length, 2); assert.equal(halt.shot.hold !== undefined, true); assert.equal(halt.shot.sourceId, waits!.sourceId); assert.ok(shown.every(p => p.shot.sourceId !== waits!.sourceId || p.shot.to < waits!.at), 'his end is not shown');
    assert.deepEqual([stop!.from, stop!.to, stop!.hush].map(v => typeof v === 'number' ? v.toFixed(2) : v), [halt.start.toFixed(2), seconds.toFixed(2), true]); assert.ok(seconds - stop!.from > 1.2 && seconds - stop!.from < 2.4);
    // Every call answers its kill, and the picture runs on with «Сегодня».
    assert.ok(Math.abs(at('stop-one').at - hits[0]) < .1 && Math.abs(at('stop-two').at - hits[1]) < .1); assert.ok(at('stop-halt').at > stop!.from && at('stop-halt').at < stop!.from + .3); assert.ok(seconds - hello.at > .6 && seconds - hello.at < 1.05, `${seconds - hello.at}`);
    assert.deepEqual(words.slice(-2).map(w => w.text), ['СТОЙ СМИРНО', 'ВСЕМ ПРИВЕТ']);
    const own = told.find(p => p.shot.sourceId === waits!.sourceId && p.shot.kills?.some(k => Math.abs(k - waits!.at) < 1e-6))!, falls = own.exact + waits!.at - own.shot.from; assert.ok(falls > 60);
    assert.equal(plan.filter(e => e.kind === 'stamp' && e.text === 'ДОЖДАЛСЯ' && Math.abs(e.at - falls) < .05).length, 1); assert.match(said.find(l => Math.abs(l.at - falls) < .06)!.shown, /^Третий/);
  }
});

test('bet: a number that is reached near the end, never more than there are, and paid with the kill of this number', () => {
  for (const seed of SEEDS) {
    const { opening, kills, plan, project, shown } = make(clips(12), 'bet', seed), goal = opening.goal!, total = lengthOf(project);
    assert.ok(goal <= kills.length && goal >= 10 && goal % 5 === 0, `${goal} of ${kills.length}`); assert.ok(kills[goal - 1] > total * .75 && kills[goal - 1] < total - 10); assert.equal(opening.hits.length, 3); assert.equal(shown.length, 4);
    const [number] = opening.words.slice(-1); assert.equal(number.text, `${goal} КИЛЛОВ`); assert.equal(number.note, 'ИЛИ УДАЛЯЮ КАНАЛ'); assert.ok(number.seconds > 1.5);
    const paid = plan.filter(e => e.kind === 'stamp' && e.note === 'КАНАЛ ОСТАЁТСЯ'); assert.equal(paid.length, 1); assert.ok(Math.abs(paid[0].at - kills[goal - 1]) < .02);
    const panel = plan.filter(e => e.kind === 'goal'); assert.ok(panel[0].kind === 'goal' && panel[0].count === 0 && panel[0].at > opening.seconds && panel[0].at < opening.seconds + 1);
  }
  // Nobody bets on a handful, and a round number wins.
  const film = (n: number) => ({ kills: Array.from({ length: n }, (_, i) => i * 10 + 5), pieces: [{ from: 0, to: n * 10 + 5, speed: 1, at: 0 }], seconds: n * 10 + 5 });
  assert.deepEqual([9, 44, 47, 62].map(n => goalOf(film(n))), [null, 40, 40, 60]);
});

test('run: an enemy who is seen gets three seconds, and it does not help him', () => {
  for (const seed of SEEDS) {
    const { opening: { stop, words, hits, seconds }, shown } = make(clips(10), 'run', seed), [aim, still, fight] = shown.slice(-3);
    assert.ok(still.shot.hold! > 2 && still.shot.hold! < 4); assert.equal(aim.shot.to, still.shot.from); assert.equal(fight.shot.from, still.shot.from); assert.deepEqual([stop!.from.toFixed(2), stop!.hush], [still.start.toFixed(2), true]);
    assert.deepEqual(words.slice(-5).map(w => w.text), ['БЕГИ', '3', '2', '1', 'НЕ УСПЕЛ']); assert.ok(Math.abs(words[words.length - 1].at - hits[hits.length - 1]) < .02); assert.ok(hits[hits.length - 1] > stop!.to && hits[hits.length - 1] < seconds - .5); assert.equal(hits.length, 3);
  }
  // Nobody is told to run whom the viewer cannot see, or who falls at the first shot.
  for (const change of [{ visible: undefined }, { calm: .2 }, { gaps: [[1.4, .9]] as [number, number][] }]) assert.ok(!goodOnes(filmOf(clips(10, undefined, change))).some(g => g.runs));
});

test('the kinds take turns from film to film', () => {
  for (const seed of SEEDS) { let before: string[] = []; const row = Array.from({ length: 7 }, (_, i) => { const [kind] = turnOf(before, seed * 31 + i * 7); before = [...before, 'cheat-1', `${kind}-hello`, 'end-2']; return kind; }); for (let i = 2; i < row.length; i++) assert.equal(new Set(row.slice(i - 2, i + 1)).size, 3, row.join(' ')); }
  assert.equal(new Set(SEEDS.map(seed => turnOf([], seed)[0])).size, 3, 'and without a memory the seed decides');
  // What the clips cannot give is left out: without an enemy who can be seen running the other two take turns.
  const list = clips(10, undefined, { calm: .3 }); assert.notEqual(make(list, 'run').opening.kind, 'run');
});

test('without good kills the film begins with the hello, as it always did', () => {
  const plain = (list: Material[]) => { const { project, said } = make(list, 'stop'); assert.equal(project.opening, undefined); assert.match(said[0].id, /^helloMany-/); assert.ok(said[0].at < .5); assert.equal(project.cues.filter(c => c.at < 5).length, 0); };
  plain(clips(10, undefined, { visible: .3 })); plain(clips(10).map(m => ({ ...m, scan: { ...m.scan, light: m.scan.light.map(() => 30) } }))); plain(clips(10, undefined, { confidence: .74 })); plain(clips(2));
  // Without a narrator it is the same scene, only silent.
  const { said, opening, places } = make(clips(10), 'stop', 3, { narrator: false }); assert.equal(said.length, 0); assert.equal(opening.kind, 'stop'); assert.ok(opening.seconds > 3.5 && opening.seconds < 6); assert.ok(places.length > 10);
});

test('a few words of a recorded phrase begin and end in its pauses', () => {
  const times = [2, 30, 32, 40, 90, 50, 150, 40], whole = new Float32Array(Math.round(2.1 * RATE)).fill(.5), { pcm, words } = wordsIn(whole, times, 2, 3);
  assert.ok(Math.abs(pcm.length / RATE - .64) < .002, `${pcm.length / RATE}`); assert.deepEqual(words.map(Math.round), [5, 50]); assert.ok(Math.abs(pcm[0]) < .01 && Math.abs(pcm[pcm.length - 1]) < .01 && pcm[4000] === .5);
  const from = wordsIn(whole, times, 0, 2); assert.equal(from.pcm[0], .5); assert.ok(Math.abs(from.pcm.length / RATE - .81) < .002); const end = wordsIn(whole, times, 3, 4); assert.equal(end.pcm[end.pcm.length - 1], .5);
  // The words that every kind borrows are where the plan says, and there is a pause on both sides.
  for (const kind of all) for (const seed of SEEDS) for (const line of make(clips(12), kind, seed).outline.lines) if (line.cut) {
    const { of, from, to } = line.cut, entry = heard.get(hashOf(of))!, t = entry[5], words = wordsOf(of); assert.equal(words.slice(from, to).join(' ').replace(/[,:]$/, '!'), line.shown);
    if (from) assert.ok(t[from * 2] - t[from * 2 - 2] - t[from * 2 - 1] >= 8, line.shown); if (to < words.length) assert.ok(t[to * 2] - t[to * 2 - 2] - t[to * 2 - 1] >= 8, line.shown);
  }
  assert.ok([...LEFT_OUT].length < 30);
});
