import test from 'node:test';
import assert from 'node:assert/strict';
import type { FightEvent } from '../src/auto/events';
import type { Scan } from '../src/auto/scan';
import { DEFAULT_OUTRO } from '../src/outro';
import { createBragger, SAYINGS, WAY, type Saying } from '../src/youtube/bragger';
import { LIMITS, StoryProblem, WHOLE, type Line, type Material, type Spoken, type StoryOptions } from '../src/youtube/contracts';
import { kindFor, readChoice, readPast, writeChoice, writePast } from '../src/youtube/keep';
import { estimate, unmarked } from '../src/youtube/phrases';
import { same, stillRanges } from '../src/youtube/stills';
import { layOut, outlineStory } from '../src/youtube/story';
import { chapterList, description, srt, TAGS, wholeTitle } from '../src/youtube/texts';
import { checkProject, killMoments, lengthOf, place, sourceTime } from '../src/youtube/timeline';
import { filmOf, filmTime } from '../src/youtube/whole';

const event = (at: number, kind: FightEvent['kind'] = 'elimination'): FightEvent => ({ id: `e${at}`, sourceId: 'match', kind, start: at - 1, action: at - .1, result: at, end: at + 1.5, calm: 3, confidence: kind === 'unclear' ? .4 : 1, evidence: kind === 'unclear' ? [] : ['reward', 'shots'], own: true, area: null });
const burst = (at: number, n = 6) => Array.from({ length: n }, (_, i) => at + i * .1);
/** A match like a real one: a loading picture near the beginning and near the end, five kills, a knock, and shots that hit nobody. */
const KILLS = [106.4, 216, 409.9, 567, 751.8], LOADING = [{ start: 20, end: 53 }, { start: 955, end: 965.5 }];
function match(duration = 987, kills: readonly number[] = KILLS, extra: Partial<Scan> = {}, more: Partial<Material> = {}): Material {
  const scan: Scan = { duration, width: 1280, height: 576, fps: 30, sound: null, clutter: 0, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: duration }], cuts: [], jumps: [], light: Array.from({ length: Math.ceil(duration * 2) }, () => 90), loot: [{ start: 604, end: 636 }, { start: 812, end: 839 }].filter(l => l.end < duration), events: kills.map(k => event(k)), ...extra };
  return { id: 'match', name: 'match.mp4', file: new File([], 'match.mp4'), scan, still: LOADING.filter(l => l.end < duration), fired: [...kills.flatMap(k => burst(k - .5)), ...burst(292, 5)].sort((a, b) => a - b), ...more };
}
const OPTIONS: StoryOptions = { length: 300, narrator: true, look: 1, logoOpacity: .5, counter: true, outro: DEFAULT_OUTRO, music: true, whole: { recorded: false, before: [] } };
const voiced = (lines: readonly Line[], pace = 1): Spoken[] => lines.filter(l => l.spoken).map(l => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * pace * 1000)) }));
function make(material: Material, seed = 1, change: Partial<StoryOptions> = {}, pace = 1) {
  const options = { ...OPTIONS, ...change }, outline = outlineStory([material], options, seed), project = layOut(outline, [material], voiced(outline.lines, pace), options);
  checkProject(project, new Map([[material.id, material.scan.duration]]));
  return { outline, project, total: lengthOf(project), said: project.narration };
}
const SEEDS = [1, 2, 3, 7, 11, 23];

test('a whole match keeps its own order, only the loading pictures go, and the film has at least ten minutes', () => {
  const { project, total } = make(match()), { shots } = project;
  assert.ok(total >= WHOLE.film && total <= .8 * 987 && total >= .65 * 987, `${total} s`);
  shots.forEach((s, i) => { assert.ok(!i || s.from >= shots[i - 1].to - 1e-6, 'in its own order'); assert.ok(s.speed >= 1 && s.speed <= 2 && s.hold === undefined && s.zoom === undefined); });
  // Everything that is missing is a loading picture or the last frame.
  const holes = shots.flatMap((s, i) => i && s.from - shots[i - 1].to > .01 ? [[shots[i - 1].to, s.from]] : []);
  assert.equal(holes.length, 2); holes.forEach(([from, to], i) => assert.ok(Math.abs(from - LOADING[i].start) < .8 && Math.abs(to - LOADING[i].end) < .8, `${from}–${to}`));
  assert.ok(shots[0].from < .1 && shots[shots.length - 1].to > 986.5);
  assert.deepEqual([project.cards, project.cues, project.whole], [[], [], true]);
  // Fights run as they were, from four seconds before the first shot to two seconds after the kill.
  for (const k of KILLS) for (const t of [k - 4.3, k - 1, k, k + 1.9]) assert.equal(shots.find(s => t >= s.from && t < s.to)!.speed, 1, `${t}`);
});

test('the length follows the match: never under ten minutes when there is enough, never faster than it has to be', () => {
  const long = (d: number) => make(match(d, KILLS.filter(k => k < d - 5))).total;
  assert.ok(long(700) >= WHOLE.film && long(700) < 612, `${long(700)}`); assert.ok(long(800) >= WHOLE.film); assert.ok(long(1500) > 975 && long(1500) < 1200); assert.ok(long(2390) <= LIMITS.maximum + .1 && long(2390) > 1400);
  // Too short for ten minutes: all of it, at its own speed.
  const short = make(match(500, [106.4, 216])); assert.ok(short.total > 460 && short.total < 468, `${short.total}`); assert.ok(short.project.shots.every(s => s.speed === 1));
  assert.throws(() => make(match(40, [])), (e: unknown) => e instanceof StoryProblem && /45 секунд/.test(e.message));
  // Wild shooting all the time: the limit still holds, and won fights keep their pace.
  const wild = match(2390, KILLS, {}, { fired: Array.from({ length: 1190 }, (_, i) => i * 2) }), film = make(wild); assert.ok(film.total <= LIMITS.maximum + 1, `${film.total}`);
});

test('the first words are the hello, he talks most of the time, and nothing is said twice', () => {
  for (const seed of SEEDS) for (const pace of [.9, 1, 1.12]) {
    const { said, total } = make(match(), seed, {}, pace), share = said.reduce((n, l) => n + l.seconds, 0) / total, name = `seed ${seed}, pace ${pace}`;
    assert.match(said[0].shown, /^Всем привет! Сегодня унижаю с читами в Метро Рояль\. \S/, name); assert.ok(said[0].at < .6);
    assert.ok(share > .62 && share < .9, `${name}: ${share}`);
    assert.equal(new Set(said.map(l => l.shown)).size, said.length, name); assert.equal(new Set(said.map(l => l.id)).size, said.length, name);
    said.forEach((l, i) => { const end = said[i - 1] ? said[i - 1].at + said[i - 1].seconds : 0; assert.ok(l.at >= end + .05, `${name}: ${l.id} begins too early`); assert.ok(l.at - end < 5.6, `${name}: ${(l.at - end).toFixed(1)} s of silence before ${l.id}`); });
    const last = said[said.length - 1]; assert.ok(last.at + last.seconds <= total - .3 && last.at + last.seconds > total - 3, `${name}: the end`);
    assert.match(last.id, /^end-/); assert.match(last.shown, /[Тт]елеграм/); assert.equal(said.filter(l => /^channel-/.test(l.id)).length, 1);
  }
});

test('a kill is called at its very frame, by its own number', () => {
  for (const seed of SEEDS) {
    const { project, said } = make(match(), seed), hits = killMoments(place(project));
    assert.equal(hits.length, KILLS.length);
    hits.forEach((at, i) => { const call = said.find(l => Math.abs(l.at - at) < .05); assert.ok(call, `kill ${i + 1}`); assert.match(call.id, /^(?:kill|count\d+)-/); const n = /^count(\d+)-/.exec(call.id); if (n) assert.equal(Number(n[1]), i + 1); });
    assert.equal(said.filter(l => /^(?:kill|count\d+|multi|more|knock)-/.test(l.id)).length, KILLS.length, 'and nobody calls a kill that was none');
  }
  // One may have been missed: nobody counts any more.
  const doubtful = match(987, KILLS, { events: [...KILLS.map(k => event(k)), event(300, 'unclear')] }, { fired: [...KILLS.flatMap(k => burst(k - .5)), ...burst(299.5)].sort((a, b) => a - b) });
  for (const seed of SEEDS) assert.ok(!make(doubtful, seed).said.some(l => /^(?:count[3-9]|sum)/.test(l.id)));
  // Three at once, and somebody who was only knocked down.
  const quick = make(match(987, [106.4, 108.2, 110.1], { events: [106.4, 108.2, 110.1].map(k => event(k)).concat(event(300, 'knock')) })).said.map(l => l.id.replace(/-.*/, ''));
  assert.ok(quick.includes('knock')); assert.ok(quick.some(id => id === 'multi' || id === 'more'));
});

test('he speaks only about what was seen: no loot without a window, no fight without a shot', () => {
  const calm = make(match(987, [], { loot: [] }, { fired: [] }));
  assert.ok(!calm.said.some(l => /^(?:loot|kill|count|multi|more|knock|quiet|shots|duel|before|tense|sum)-/.test(l.id))); assert.ok(calm.total >= WHOLE.film); assert.deepEqual(calm.project.chapters.map(c => c.title), ['Начало катки']);
  for (const seed of SEEDS) {
    const material = match(), { said, project } = make(material, seed), places = place(project);
    for (const l of said.filter(l => /^loot-/.test(l.id))) assert.ok(places.some(p => { const t = sourceTime(p, l.at); return l.at >= p.start - 1 && l.at < p.start + p.seconds && material.scan.loot!.some(w => t > w.start - 2 && t < w.end + 1); }), l.id);
  }
});

test('two films made one after another hardly share a line', () => {
  let before: string[] = [];
  for (const seed of SEEDS) {
    const ids = make(match(), seed, { whole: { recorded: false, before } }).outline.lines.map(l => l.id), again = ids.filter(id => before.includes(id)).length;
    assert.ok(again <= 8, `${again} of ${ids.length}`); before = ids;
  }
});

test('without a narrator the same picture runs, with the sound of the game its pieces are short', () => {
  const silent = make(match(), 1, { narrator: false }); assert.deepEqual([silent.outline.lines, silent.said], [[], []]); assert.ok(silent.total >= WHOLE.film);
  const loud = make(match(), 1, { whole: { recorded: true, before: [] } }); assert.ok(Math.abs(loud.total - silent.total) < .5); assert.ok(loud.project.shots.filter(s => s.speed > 1).every(s => s.to - s.from < 8)); assert.ok(loud.project.shots.length > silent.project.shots.length * 5);
});

test('words the person has changed or taken away are obeyed', () => {
  const material = match(), outline = outlineStory([material], OPTIONS, 3), lines = outline.lines.map((l, i) => i === 4 ? { ...l, spoken: 'Мо+и слов+а.', shown: 'Мои слова.' } : i === 6 ? { ...l, spoken: '', shown: '' } : l);
  const { narration } = layOut({ ...outline, lines }, [material], voiced(lines), OPTIONS); assert.ok(narration.some(l => l.shown === 'Мои слова.')); assert.ok(!narration.some(l => l.id === lines[6].id));
});

test('title, description, times and tags of a whole match', () => {
  for (let seed = 1; seed < 60; seed++) for (const n of [0, 1, 5, 12]) { const title = wholeTitle(n, seed); assert.ok(title.length <= 70, title); assert.match(title, /МЕТРО РОЯЛЬ/); assert.match(title, /ЧИТАМИ/); }
  const material = match(), { project } = make(material), text = description(project, [material]), times = project.chapters.slice(1).map(c => c.at);
  assert.match(text, /^Всем привет! Сегодня унижаю с читами в Метро Рояль\./); assert.match(text, /https:\/\/t\.me\/\w+/); assert.match(text, /Киллы по времени:\n0?0:00 Начало катки\n\d+:\d\d Первый килл/);
  assert.equal(times.length, KILLS.length); times.forEach((t, i) => assert.ok(Math.abs(t - filmTime(filmOf(material), KILLS[i])) < .01));
  assert.match(chapterList(project), /Пятый килл/); assert.match(srt(project), /^1\n00:00:00,\d{3} --> .*\nВсем привет!/); assert.ok(TAGS.length <= 500);
  // Subtitles: at most two rows, and no last word that only flashes.
  for (const cue of srt(project).trim().split('\n\n')) { const [, time, ...rows] = cue.split('\n'), [from, to] = time.split(' --> ').map(s => s.split(':').reduce((n, v) => n * 60 + Number(v.replace(',', '.')), 0)); assert.ok(rows.length <= 2 && to - from > .7, cue); }
});

test('every line is marked once in every word, fits, and promises nothing', () => {
  const all: Saying[] = Object.values(SAYINGS).flat();
  assert.ok(all.length >= 170, `${all.length} lines`); assert.ok(WAY.reduce((n, t) => n + SAYINGS[t].length, 0) >= 90); assert.equal(new Set(all.map(s => unmarked(s.text))).size, all.length);
  for (const { id, text } of all) {
    assert.ok(text.length <= LIMITS.phrase, `${id}: ${text.length} letters`);
    for (const word of text.replace(/\{\w+\}/g, '').match(/[а-яё+]+(?:-[а-яё+]+)*/gi) ?? []) for (const part of word.split('-')) {
      const vowels = part.match(/[аеёиоуыэюя]/gi)?.length ?? 0, marks = part.match(/\+/g)?.length ?? 0;
      assert.ok(!/\+(?![аеёиоуыэюя])/i.test(part), `${id}: ${word}`); assert.ok(marks <= 1 && !(marks && /ё/i.test(part)), `${id}: ${word}`);
      if (vowels > 1) assert.ok(marks === 1 || /ё/i.test(part) || part.length < 5 && word.includes('-'), `${id}: ${word} has no stress`);
    }
    const plain = unmarked(text);
    assert.doesNotMatch(plain, /(?:не|никогда не|нельзя) (?:за)?бан|без бан|не блокир|безопасн|100 ?%|гаранти/i, id); assert.doesNotMatch(text, /ч\+итам|ч\+иты\b/i, `${id}: читы, читами`);
    assert.doesNotMatch(plain, /следующая станция|осторожно, двери/i, id);
  }
  assert.ok(SAYINGS.hello.every(s => unmarked(s.text).startsWith('Всем привет! Сегодня унижаю с читами в Метро Рояль. ')));
});

test('the teller leaves out what was heard, and takes it back only when nothing else is left', () => {
  const ids = SAYINGS.knock.map(s => s.id), teller = createBragger(1, ids.slice(0, -1));
  assert.equal(teller.say(['knock'])!.id, ids[ids.length - 1]); assert.ok(teller.say(['knock']));
  for (let i = 0; i < ids.length; i++) teller.say(['knock']);
  assert.equal(teller.say(['knock']), null); assert.equal(teller.say(['cheat'], { room: .5 }), null);
});

test('one long recording is a whole match by itself, a clear choice counts more and is remembered', () => {
  assert.deepEqual([kindFor(undefined, [987]), kindFor(undefined, [300]), kindFor(undefined, [987, 900]), kindFor('fights', [987]), kindFor('whole', [200])], ['whole', 'fights', 'fights', 'fights', 'whole']);
  const data = new Map<string, string>(), disk = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  assert.ok(!('kind' in readChoice(null, disk))); writeChoice({ ...readChoice(null, disk), kind: 'whole' }, disk); assert.equal(readChoice(null, disk).kind, 'whole');
  data.set('hitori-cut:youtube-choice:v1', '{"kind":"other"}'); assert.ok(!('kind' in readChoice(null, disk)));
  const film = { id: 'f', at: 1, title: 't', name: 'n.mp4', seconds: 60, description: 'd', chapters: '', subtitles: '', tags: 'метро', said: ['hello-1', 'cheat-2'] }; writePast([film], disk); assert.deepEqual(readPast(disk), [film]);
});

test('pictures that stay the same are found, a growing bar does not count as a change', () => {
  const grid = (seed: number, bar = 0) => Uint8Array.from({ length: 64 * 36 }, (_, i) => i < bar ? 255 : (i * seed) % 200), looks = [grid(3), grid(5), grid(7), grid(7, 20), grid(7, 40), grid(7, 60), grid(9), grid(11), grid(11)].map((g, i) => ({ time: i * 2, grid: g }));
  assert.equal(same(grid(7), grid(7, 40)), true); assert.equal(same(grid(7), grid(9)), false);
  assert.deepEqual(stillRanges(looks), [{ start: 4, end: 10 }]); assert.deepEqual(stillRanges(looks, 1.5), [{ start: 4, end: 10 }, { start: 14, end: 16 }]); assert.deepEqual(stillRanges([]), []);
});
