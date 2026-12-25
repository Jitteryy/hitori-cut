import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FightEvent } from '../src/auto/events';
import type { Scan } from '../src/auto/scan';
import { DEFAULT_OUTRO } from '../src/outro';
import { burned, veiled } from '../src/youtube/burned';
import { createBragger, SAYINGS, WAY, type Saying } from '../src/youtube/bragger';
import { postersFor } from '../src/youtube/cover-poster';
import { coverWords } from '../src/youtube/cover-words';
import { coverInput } from '../src/youtube/film-cover';
import { aheadOf } from '../src/youtube/montage';
import { arrange } from '../src/youtube/picks';
import { LIMITS, proven, StoryProblem, WHOLE, type Line, type Material, type Spoken, type StoryOptions } from '../src/youtube/contracts';
import { readPast, writePast } from '../src/youtube/keep';
import { estimate, unmarked } from '../src/youtube/phrases';
import { same, stillRanges } from '../src/youtube/stills';
import { chapterList, description, fightNames, filmTitle, srt, tagsOf } from '../src/youtube/texts';
import { checkProject, killMoments, lengthOf, place, sourceTime } from '../src/youtube/timeline';
import { aboutOf, coversFor } from '../src/youtube/titles';
import { filmOf, filmTime, layOutWhole as layOut, outlineWhole, teaserOf } from '../src/youtube/whole';

const event = (at: number, kind: FightEvent['kind'] = 'elimination'): FightEvent => ({ id: `e${at}`, sourceId: 'match', kind, start: at - 1, action: at - .1, result: at, end: at + 1.5, calm: 3, confidence: kind === 'unclear' ? .4 : 1, evidence: kind === 'unclear' ? [] : ['reward', 'shots'], own: true, area: null });
const burst = (at: number, n = 6) => Array.from({ length: n }, (_, i) => at + i * .1);
/** A match like a real one: a loading picture near the beginning and near the end, five kills, a knock, and shots that hit nobody. */
const KILLS = [106.4, 216, 409.9, 567, 751.8], LOADING = [{ start: 20, end: 53 }, { start: 955, end: 965.5 }];
function match(duration = 987, kills: readonly number[] = KILLS, extra: Partial<Scan> = {}, more: Partial<Material> = {}): Material {
  const scan: Scan = { duration, width: 1280, height: 576, fps: 30, sound: null, clutter: 0, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: duration }], cuts: [], jumps: [], light: Array.from({ length: Math.ceil(duration * 2) }, () => 90), loot: [{ start: 604, end: 636 }, { start: 812, end: 839 }].filter(l => l.end < duration), events: kills.map(k => event(k)), ...extra };
  return { id: 'match', name: 'match.mp4', file: new File([], 'match.mp4'), scan, still: LOADING.filter(l => l.end < duration), fired: [...kills.flatMap(k => burst(k - .5)), ...burst(292, 5)].sort((a, b) => a - b), ...more };
}
const OPTIONS: StoryOptions = { narrator: true, look: 1, logoOpacity: .5, counter: true, outro: DEFAULT_OUTRO, music: true, whole: { recorded: false, before: [] } };
const voiced = (lines: readonly Line[], pace = 1): Spoken[] => lines.filter(l => l.spoken).map(l => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * pace * 1000)) }));
function make(given: Material | readonly Material[], seed = 1, change: Partial<StoryOptions> = {}, pace = 1) {
  const material = [given].flat() as Material[], options = { ...OPTIONS, ...change }, outline = outlineWhole(material, options, seed), project = layOut(outline, material, voiced(outline.lines, pace), options);
  checkProject(project, new Map(material.map(m => [m.id, m.scan.duration])));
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
  assert.ok(!calm.said.some(l => /^(?:loot|kill|count|multi|more|knock|quiet|shots|duel|before|tense|sum)-/.test(l.id))); assert.ok(calm.total >= WHOLE.film); assert.deepEqual(calm.project.chapters.map(c => c.title), ['Захожу в Метро']);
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
  const material = match(), outline = outlineWhole([material], OPTIONS, 3), lines = outline.lines.map((l, i) => i === 4 ? { ...l, spoken: 'Мо+и слов+а.', shown: 'Мои слова.' } : i === 6 ? { ...l, spoken: '', shown: '' } : l);
  const { narration } = layOut({ ...outline, lines }, [material], voiced(lines), OPTIONS); assert.ok(narration.some(l => l.shown === 'Мои слова.')); assert.ok(!narration.some(l => l.id === lines[6].id));
});

test('title, description, times and tags of a whole match', () => {
  const taken: string[] = []; for (let seed = 1; seed < 90; seed++) { const title = filmTitle({ kills: [0, 1, 5, 12, 38][seed % 5], seconds: 700, recordings: 1 + seed % 3 }, seed, taken); assert.ok(title.length <= 80, title); assert.match(title, /Метро|Metro/i); assert.ok(!taken.includes(title), title); taken.push(title); }
  const material = match(), { project } = make(material), text = description(project, [material]), times = project.chapters.slice(1).map(c => c.at);
  assert.match(text, /^[^\n]*Метро Рояль/); assert.match(text, /Киллы по времени:\n0?0:00 Захожу в Метро\n\d+:\d\d /);
  // A chapter of a fight begins three seconds before its first elimination.
  assert.deepEqual(times, fightNames(KILLS).map(f => Math.max(0, filmTime(filmOf(material), f.at) - 3))); assert.match(chapterList(project), /килл|Двойной|Тройной/); assert.match(srt(project), /^1\n00:00:00,\d{3} --> .*\nВсем привет!/); assert.match(tagsOf(project, [material]), /целая катка/); assert.ok(tagsOf(project, [material]).length <= 500);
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

test('in the longest film the words last to the end: the pauses are a little longer from the beginning, not long in the last minutes', () => {
  const voice = { pace: .92 }, whole = { recorded: false, before: [], voice };
  for (const seed of SEEDS) for (const kills of [[300, 900, 1500, 2100], [35, 340, 645, 940, 1240, 1550, 1840, 2150]]) {
    const { said, total } = make(match(2400, kills), seed, { whole }, voice.pace), talk = (from: number, to: number) => said.reduce((n, l) => n + Math.max(0, Math.min(to, l.at + l.seconds) - Math.max(from, l.at)), 0) / (to - from);
    assert.ok(total > 24 * 60, `${total}`); assert.equal(new Set(said.map(l => l.id)).size, said.length, 'nothing is said twice');
    const holes = said.slice(1).map((l, i) => l.at - said[i].at - said[i].seconds), worst = Math.max(...holes); assert.ok(worst < 6, `seed ${seed}: ${worst} s of silence`);
    const [first, last] = [talk(0, total / 4), talk(total * .75, total)]; assert.ok(last > first * .85, `seed ${seed}: ${last} after ${first}`);
  }
});

/** Sets of clips from which videos were made: the length and the size of every clip, and the times of its kills. */
const { sets, clips: real } = JSON.parse(readFileSync(new URL('./youtube-openings.json', import.meta.url), 'utf8')) as { sets: string[][]; clips: Record<string, number[]> };
/** The video with this number, by somebody whose browser remembers nothing. */
function realFilm(ids: readonly string[], turn: number) {
  const list = arrange(ids.filter(id => real[id]).map((id): Material => { const [duration, width, height, ...kills] = real[id], m = match(duration, kills, { width, height, loot: [], events: kills.map(k => ({ ...event(k), id: `${id}-${k}`, sourceId: id })) }); return { ...m, id, name: id, still: [], fired: kills.flatMap(k => burst(k - .5)), clip: { url: `https://www.kuaishou.com/short-video/${id}` } as Material['clip'] }; }), turn);
  const { project, total, outline: { title } } = make(list, turn, { whole: { recorded: false, before: [], turn } });
  return { list, project, total, title, cover: coverInput({ project, film: new Blob(), seconds: total, recordings: new Map(list.map(m => [m.id, m.file])), title, facts: {} as never, whole: false, sight: true, seed: turn, turn }) };
}
test('on the real sets every video has its own opening: another scene than the video beside it, with a kill in the first three seconds', () => {
  const films = sets.map(ids => Array.from({ length: 6 }, (_, i) => {
    const turn = i + 1, { list, project, cover: { sources } } = realFilm(ids, turn), places = place(project), [first] = project.shots, kills = aheadOf(places)!;
    assert.ok(kills?.length, `video ${turn} opens with a kill that comes again later`); assert.notEqual(first.sourceId, list[0].id, 'not from the first recording'); assert.ok(kills[0] - first.from < 2.2 && first.to - first.from <= 6.01, 'at once');
    const later = places.slice(1).find(p => p.shot.sourceId === first.sourceId && p.shot.kills?.includes(kills[0]))!; assert.ok(later.start > 60, `${later.start}`);
    assert.equal(sources.length, list.length - 1, 'the cover shows something else');
    return { id: first.sourceId, from: first.from, to: first.to };
  }));
  const same = (a: { id: string }, b: typeof a) => a.id === b.id;
  // Also between two sets: nobody knows of what the video before was made.
  for (const one of films) for (const other of films) for (let i = 1; i < 6; i++) assert.ok(!same(one[i - 1], other[i]) && !same(other[i - 1], one[i]), `videos ${i} and ${i + 1}: ${JSON.stringify([one[i - 1], other[i]])}`);
  for (const one of films) assert.ok(new Set(one.map(o => `${o.id} ${o.from}`)).size >= (sets[films.indexOf(one)].length > 5 ? 5 : 4), JSON.stringify(one));
});

test('on the real sets two titles in a row are about different things, twelve in a row are all different, their numbers are counted in the video, and the covers say something else', () => {
  const words = (text: string) => new Set((text.toLowerCase().match(/[а-яё]{4,}/g) ?? []).map(w => w.slice(0, 4)).filter(w => !/^(?:чит|метр|захо|нико)/.test(w))), share = (a: string, b: string) => [...words(a)].filter(w => words(b).has(w));
  const films = sets.map(ids => Array.from({ length: 24 }, (_, i) => {
    const turn = i + 1, { project, total, title, cover: { facts } } = realFilm(ids, turn), [story, tail] = title.split(' | '), about = aboutOf(title)!; assert.ok(about && tail && title.length <= 80 && /метро|metro/i.test(title) && /чит/i.test(title), title);
    const clocks = [...new Set(project.shots.map(s => s.sourceId))].map(id => project.shots.flatMap(s => s.sourceId === id ? s.kills ?? [] : []).sort((a, b) => a - b)), kills = clocks.flat().length, row = (n: number, seconds: number) => clocks.some(times => times.some((t, k) => times[k + n - 1] - t <= seconds));
    const people = { тро: 3, четвер: 4, пятер: 5, шестер: 6, семер: 7 }[/(?<![а-яё])(тро|четвер|пятер|шестер|семер)(?:е|о|их|ых)/i.exec(story)?.[1].toLowerCase() as 'тро'] ?? 0; let left = story;
    for (const [number, right] of [[/(\d+) килл\S*/gi, n => n === kills], [/до (\d+)/gi, n => n === kills], [/(\d+) минут\S*/gi, n => Math.abs(total / 60 - n) < .6], [/(\d+) кат\S*/gi, n => n === clocks.length], [/минус (\d+)/gi, n => row(n, n * 3)], [/(\d+) секунд\S*/gi, s => people > 2 && row(people, s)]] as [RegExp, (n: number) => boolean][]) left = left.replace(number, (all, n) => { assert.ok(right(Number(n)), `video ${turn}, ${title}: ${all}`); return ''; });
    assert.doesNotMatch(left, /\d/, title);
    const posters = postersFor(facts, coverWords(facts, turn), turn).slice(0, 3), same = { kills: /\d/, burst: /МИНУС|ПОДРЯД|СПИСКУ|СНЯЛ/, sight: /СТЕН|ВИЖУ|ВИДИШЬ|СПРЯТ|ЗНАЮ|УКРЫТ|БЕЗ ЧИТА|У ТЕБЯ/ }[about as 'kills']; assert.equal(posters.length, 3); assert.equal(posters[0].name, coversFor(true)[turn % 5].name, 'the covers keep their turns');
    for (const { name, words: { top, bottom } } of posters) { const said = `${top} ${bottom}`; assert.deepEqual(share(said, story), [], `video ${turn}, ${title}: ${said}`); assert.ok(!same?.test(said) && !(about === 'bold' && name === 'crowd'), `video ${turn}, ${title}: ${said}`); }
    return { title, about, bare: story.replace(/\d+ ?[а-яё]*/gi, '#') };
  }));
  // Also between two sets: nobody knows of what the video before was made.
  for (const one of films) for (const other of films) for (let i = 0; i < one.length; i++) for (let k = 1; k < 12 && i + k < other.length; k++) {
    const [a, b] = [one[i], other[i + k]]; assert.notEqual(a.bare, b.bare, `videos ${i + 1} and ${i + 1 + k}: ${a.title}`);
    if (k === 1) { assert.notEqual(a.about, b.about, `${a.title} / ${b.title}`); assert.deepEqual(share(a.title.split(' | ')[0], b.title.split(' | ')[0]), [], `${a.title} / ${b.title}`); }
  }
  assert.ok(new Set(films[0].slice(0, 6).map(f => f.about)).size >= 4, films[0].slice(0, 6).map(f => f.title).join('\n'));
});

test("somebody's subtitles are covered while they are there, a notice of the game is not", () => {
  const lines = (n: number, long = 1.5, every = 6) => Array.from({ length: n }, (_, i) => ({ start: 3 + i * every, end: 3 + i * every + long })), scan = (times: { start: number; end: number }[], kills: number[] = []) => ({ ...match(100, kills).scan, words: { times, top: .86, bottom: .93 } });
  assert.equal(burned(scan([])), null); assert.equal(burned(scan(lines(6, 2))), null, 'a few lines are loot'); assert.equal(burned(scan(lines(14, .3))), null, 'a blink is no subtitle');
  assert.equal(burned(scan(lines(12), lines(12).map(l => l.start - .5))), null, 'every line tells a result');
  const veil = burned(scan(lines(14)))!; assert.ok(veil.top < .86 && veil.top > .8 && veil.bottom > .93 && veil.bottom <= 1); assert.ok(veil.left > .2 && veil.right < .8 && Math.abs(veil.left + veil.right - 1) < 1e-9, 'in the middle');
  assert.equal(veil.during!.length, 14); const corner = { left: 0, top: .8, right: .2, bottom: .9 }, at = (t: number) => veiled([corner, veil], t).length;
  assert.deepEqual([at(2.8), at(3.7), at(4.8), at(6)], [2, 2, 2, 1], 'the corner stays covered all the time'); assert.equal(burned(scan(lines(30, 1.5, 2)))!.during!.length, 1, 'no flicker between lines');
  // Half a second after a kill somebody goes on speaking, and there the opening of a video ends. What comes with the kill is written by the game.
  const spoken = [...lines(14), { start: 91.55, end: 94.3 }, { start: 96.05, end: 98 }], over = veiled.bind(null, [burned(scan(spoken, [91, 96]))!]); assert.deepEqual([90.9, 91.4, 91.9, 94.5, 96.5].map(t => over(t).length), [0, 1, 1, 1, 0]);
  // A short recording: four lines, and they are there nearly all the time.
  const short = burned({ ...scan([{ start: .2, end: 20 }, { start: 22, end: 26 }, { start: 33, end: 37 }, { start: 41, end: 46 }], [8.9]), duration: 47 })!; assert.ok(short && veiled([short], 10).length === 1 && veiled([short], 30).length === 0);
});

test('the teller leaves out what was heard, and takes it back only when nothing else is left', () => {
  const ids = SAYINGS.knock.map(s => s.id), teller = createBragger(1, ids.slice(0, -1));
  assert.equal(teller.say(['knock'])!.id, ids[ids.length - 1]); assert.ok(teller.say(['knock']));
  for (let i = 0; i < ids.length; i++) teller.say(['knock']);
  assert.equal(teller.say(['knock']), null); assert.equal(teller.say(['cheat'], { room: .5 }), null);
});

test('a film remembers its tags and its lines', () => {
  const data = new Map<string, string>(), disk = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  const film = { id: 'f', at: 1, title: 't', name: 'n.mp4', seconds: 60, description: 'd', chapters: '', subtitles: '', tags: 'метро', said: ['hello-1', 'cheat-2'] }; writePast([film], disk); assert.deepEqual(readPast(disk), [film]);
});

test('pictures that stay the same are found, a growing bar does not count as a change', () => {
  const grid = (seed: number, bar = 0) => Uint8Array.from({ length: 64 * 36 }, (_, i) => i < bar ? 255 : (i * seed) % 200), looks = [grid(3), grid(5), grid(7), grid(7, 20), grid(7, 40), grid(7, 60), grid(9), grid(11), grid(11)].map((g, i) => ({ time: i * 2, grid: g }));
  assert.equal(same(grid(7), grid(7, 40)), true); assert.equal(same(grid(7), grid(9)), false);
  assert.deepEqual(stillRanges(looks), [{ start: 4, end: 10 }]); assert.deepEqual(stillRanges(looks, 1.5), [{ start: 4, end: 10 }, { start: 14, end: 16 }]); assert.deepEqual(stillRanges([]), []);
});

/** Clips like those of the feed: a minute or two, kills from the first seconds on, one in several with a loading picture. */
/** What he says between two moments of the recording. */
const between = (material: Material, said: readonly (Line & { at: number; seconds: number })[], from: number, to: number) => { const film = filmOf(material); return said.filter(l => l.at >= filmTime(film, from) - .1 && l.at < filmTime(film, to) - .1).map(l => l.id.replace(/-\d+$/, '')); };
const MANY = Array.from({ length: 40 }, (_, i) => i + 1);

test('nobody speaks of a quiet minute while the shooting goes on', () => {
  // Half a minute of shooting that ends with a knock, and one that hits nobody.
  const long = (from: number, to: number) => Array.from({ length: (to - from) * 4 }, (_, i) => from + i / 4), wrong: string[] = []; let talked = 0;
  const material = match(987, KILLS, { events: [...KILLS.map(k => event(k)), event(330, 'knock')] }, { fired: [...KILLS.flatMap(k => burst(k - .5)), ...long(300, 331), ...long(660, 700)].sort((a, b) => a - b) });
  for (const seed of MANY) { const { said } = make(material, seed), words = [...between(material, said, 301, 330), ...between(material, said, 661, 699)]; talked += words.length; wrong.push(...words.filter(w => w === 'calm')); }
  assert.deepEqual(wrong, []); assert.ok(talked > MANY.length * 5, `he still talks: ${talked}`);
});
test('a fight that only knocks somebody down is not told as a kill', () => {
  const kills = [106.4, 409.9, 567, 751.8], knock = 292, material = match(987, kills, { events: [...kills.map(k => event(k)), event(knock, 'knock')].sort((a, b) => a.result - b.result) }, { fired: [...kills, knock].flatMap(k => burst(k - .5)).sort((a, b) => a - b) }), wrong: string[] = []; let called = 0;
  for (const seed of MANY) { const { said } = make(material, seed), words = between(material, said, knock - 12, knock + 9); called += Number(words.includes('knock')); wrong.push(...words.filter(w => ['before', 'quiet'].includes(w))); }
  assert.deepEqual(wrong, []); assert.ok(called > 30, `${called} of 40 are called`);
});
test('the words for a fight that is over wait for its kill', () => {
  // He shoots for five seconds before anybody falls.
  const material = match(987, KILLS, {}, { fired: KILLS.flatMap(k => Array.from({ length: 11 }, (_, i) => k - 5 + i / 2)) }), wrong: string[] = [];
  for (const seed of MANY) { const { said } = make(material, seed); for (const k of KILLS) wrong.push(...between(material, said, k - 5, k).filter(w => w === 'quiet')); }
  assert.deepEqual(wrong, []);
});
test('the third kill in a row is not called the second one', () => {
  const rows = [100, 200, 300, 400, 500, 600, 700], kills = rows.flatMap(k => [k, k + 3.4, k + 6.8]), material = match(987, kills, { loot: [] }), film = filmOf(material); let third = 0;
  for (const seed of MANY) { const { said } = make(material, seed); for (const k of rows) { const line = said.find(l => Math.abs(l.at - filmTime(film, k + 6.8)) < .06); if (line) { third++; assert.doesNotMatch(line.id, /^multi-/, line.shown); } } }
  assert.ok(third > 200, `${third} of 280 are called`);
});
test('the words for the last kill of a recording end with it', () => {
  let late = 0, called = 0;
  for (const seed of MANY) { const list = clips(7, seed).map(m => { const last = Math.max(...m.scan.events.map(e => e.result)), end = last + 2.6; return { ...m, still: [], scan: { ...m.scan, duration: end, shots: [{ start: 0, end }], light: m.scan.light.slice(0, Math.ceil(end * 2)) } }; }), film = filmOf(list), { said, total } = make(list, seed), ahead = total - film.seconds;
    for (const { offset, material } of film.parts.slice(0, -1)) { const last = Math.max(...material.scan.events.map(e => e.result)) + offset, at = filmTime(film, last) + ahead, cut = filmTime(film, last + 2.5) + ahead, line = said.find(l => Math.abs(l.at - at) < .06); if (line) { called++; late += Number(line.at + line.seconds > cut + .4); } } }
  assert.equal(late, 0, `${late} of ${called}`); assert.ok(called > 150, `${called} of 240 are called`);
});

const clips = (n: number, seed = 1): Material[] => Array.from({ length: n }, (_, i) => {
  const duration = 58 + (i * 37 + seed * 13) % 90, kills = Array.from({ length: 2 + (i + seed) % 5 }, (_, k) => 9 + (i * 3) % 6 + k * 11.3).filter(k => k < duration - 4), id = `clip${i}`;
  return { ...match(duration, [], { loot: [], events: kills.map((k, j) => ({ ...event(k), id: `${id}-${j}`, sourceId: id })) }), id, name: `${id}.mp4`, still: i % 4 === 2 ? [{ start: duration - 9, end: duration - 5 }] : [], fired: kills.flatMap(k => burst(k - .5)) };
});
const seconds = (list: readonly Material[]) => list.reduce((n, m) => n + m.scan.duration, 0);

test('a film of several recordings shows each of them nearly whole, in its own order, one after another', () => {
  for (const seed of SEEDS) {
    const list = clips(7, seed), { project, total, outline } = make(list, seed), order = project.shots.map(s => s.sourceId).filter((id, i, all) => id !== all[i - 1]);
    assert.deepEqual(order, list.map(m => m.id)); assert.ok(total >= WHOLE.film && total <= seconds(list), `${total} of ${seconds(list)}`);
    // What is left out is a loading picture or the middle of a long way: never near a hit, and never so much that the film is under ten minutes.
    for (const m of list) { const own = project.shots.filter(s => s.sourceId === m.id), hits = m.scan.events.map(e => e.result); own.forEach((s, i) => { const from = i ? own[i - 1].to : s.from; if (s.from - from > 5) assert.ok(!hits.some(h => h > from - 4.9 && h < s.from + 7.9), `${m.id}: ${from}–${s.from}`); }); for (const h of hits) assert.ok(own.some(s => s.from < h - 3 && s.to > h + 1.9), `${m.id}: the kill at ${h}`); }
    assert.ok(project.shots.every(s => s.speed === 1), 'at their own speed');
    for (const m of list) { const own = project.shots.filter(s => s.sourceId === m.id); own.forEach((s, i) => assert.ok(!i || s.from >= own[i - 1].to - 1e-6)); assert.ok(own[0].from < .1); assert.ok(m.still!.every(l => !own.some(s => s.from < l.end - 1 && s.to > l.start + 1)), 'no loading picture'); }
    assert.deepEqual([outline.facts.recordings, outline.facts.eliminations], [7, list.reduce((n, m) => n + m.scan.events.length, 0)]);
    assert.equal(project.chapters.length, 7); assert.equal(new Set(project.chapters.map(c => c.title)).size, 7); assert.equal(project.cards.length, 6);
  }
});

test('he says hello once, announces every new recording, calls the kills and never leaves a hole', () => {
  let heard: string[] = [];
  for (const seed of SEEDS) {
    // The second plan knows how long every line takes, as in a real film.
    const list = clips(8, seed), voice = { seconds: new Map(Object.values(SAYINGS).flat().map(s => [s.id, estimate(s.text) * 1.04])) }, { project, said, total } = make(list, seed, { whole: { recorded: false, before: heard, voice } }, 1.04), name = `seed ${seed}`;
    assert.match(said[0].id, /^helloMany-/, name); assert.ok(said[0].at < .6); assert.match(said.at(-1)!.id, /^end-/); assert.equal(said.filter(l => /^hello/.test(l.id)).length, 1); assert.equal(new Set(said.map(l => l.shown)).size, said.length, 'nothing twice');
    // The word about the next one comes right at its beginning.
    const cuts = place(project).filter((p, i, all) => i && p.shot.sourceId !== all[i - 1].shot.sourceId).map(p => p.start), next = said.filter(l => /^next-/.test(l.id)); assert.equal(next.length, 7, name); cuts.forEach((at, i) => assert.ok(Math.abs(next[i].at - at) < 4.5, `${name}: ${next[i].at} for the cut at ${at}`));
    const hits = killMoments(place(project)), called = hits.filter(h => said.some(l => Math.abs(l.at - h) < .06)).length; assert.ok(called >= hits.length * .55, `${name}: ${called} of ${hits.length}`);
    const gaps = said.map((l, i) => l.at - (i ? said[i - 1].at + said[i - 1].seconds : 0)), share = said.reduce((n, l) => n + l.seconds, 0) / total; assert.ok(Math.max(...gaps) < 5, `${name}: ${Math.max(...gaps)}`); assert.ok(gaps.filter(g => g > 2.5).length <= 12, `${name}: ${gaps.filter(g => g > 2.5).length}`); assert.ok(share > .68 && share < .88, `${name}: ${share}`);
    assert.ok(said.filter(l => /^channel-/.test(l.id)).length === 2 && /[Тт]елеграм/.test(said.at(-1)!.shown)); assert.ok(!said.some(l => /целая катка|целой катки|вот и вся катка/i.test(l.shown)), name);
    heard = [...heard, ...said.map(l => l.id)];
  }
});

test('the texts of a film of several recordings name every one of them, and no stranger', () => {
  const list = clips(6).map((m, i) => ({ ...m, clip: { url: `https://www.kuaishou.com/short-video/x${i}`, author: 'Чужой канал', title: 'чужое' } }) as unknown as Material), { project } = make(list, 3), text = description(project, list, 'Урал, автор песни');
  assert.match(text, /Катки по времени:\n0?0:00 /); assert.match(text, /Музыка: Урал, автор песни/); assert.match(text, /синтезирован/); assert.doesNotMatch(text, /Чужой канал|чужое/); for (let i = 0; i < 6; i++) assert.ok(text.includes(`short-video/x${i}`));
  assert.ok(text.length <= 5000); assert.match(tagsOf(project, list), /катки подряд/); assert.equal(chapterList(project).split('\n').length, 6);
});

test('a short recording is no whole match, and only clips of the feed prove that he sees through walls', () => {
  const whole = /цел(?:ая|ую) катк|вся катка|всю катку|катку целиком|за одну катку/i, sight = /стен|виж|видно|видел|знал, где/i, one = (duration: number, clip: boolean): Material => ({ ...match(duration, [40, 90, 140, 190, 240]), still: [], ...(clip ? { clip: { url: 'https://www.kuaishou.com/short-video/x' } as Material['clip'] } : {}) });
  const said = (material: Material) => { const titles: string[] = [], texts: string[] = [], hellos = new Set<string>(); for (let seed = 1; seed < 36; seed++) { const { outline, project } = make(material, seed); titles.push(outline.title); texts.push(description(project, [material])); assert.equal(/целая катка/.test(tagsOf(project, [material])), proven([material]).whole, 'nor do the tags'); hellos.add(outline.lines[0].id); assert.ok(proven([material]).whole || !outline.lines.some(l => l.id !== 'story-1' && /^(?:hello|sum|end|calm)/.test(l.id) && whole.test(l.shown)), 'nor does he say it'); } return { titles, texts, hellos }; };
  const own = said(one(300, false)), feed = said(one(300, true)), long = said(one(900, true));
  assert.ok(![...own.titles, ...feed.titles].some(t => whole.test(t))); assert.ok(own.texts.every(t => !/целая катка/i.test(t) && /катка по порядку, 5 киллов/.test(t))); assert.ok(own.hellos.size >= 3);
  assert.ok(!own.titles.some(t => sight.test(t)), own.titles.find(t => sight.test(t))); assert.ok(feed.titles.some(t => sight.test(t)));
  assert.ok(long.titles.some(t => whole.test(t))); assert.ok(long.texts.every(t => /целая катка по порядку, 5 киллов/.test(t)));
});

test('he says that he sees them only over clips of the feed, and enough words are left for twelve minutes', () => {
  const sees = /(?:их|тебя|это|всех|я|врага) (?:уже )?виж|сквозь|через стену|за стеной|видно|кто где/i, clip = { url: 'https://www.kuaishou.com/short-video/x' } as Material['clip'];
  let before: string[] = [], feed = 0;
  for (const seed of SEEDS) {
    const own = make(match(1000), seed, { whole: { recorded: false, before } }), share = own.said.reduce((n, l) => n + l.seconds, 0) / own.total; before = [...before, ...own.said.map(l => l.id)];
    assert.ok(own.total > 11.5 * 60 && share > .62, `seed ${seed}: ${share}`); assert.equal(new Set(own.said.map(l => l.id)).size, own.said.length);
    for (const l of [...own.outline.lines, ...make(clips(6, seed), seed).outline.lines]) assert.doesNotMatch(l.shown, sees, l.id);
    feed += make({ ...match(1000), clip }, seed).said.filter(l => sees.test(l.shown)).length;
  }
  assert.ok(feed > SEEDS.length, `${feed}`);
});

test('a clip that comes out of black and goes back into it is shown without both, a dark cave stays', () => {
  const fade = (light: number[], extra: Partial<Scan> = {}) => filmOf(match(60, [20, 40], { light, loot: [], ...extra }, { still: [] })).pieces, level = (n: number, v = 90) => Array.from({ length: n }, () => v), ends = (list: ReturnType<typeof fade>) => [list[0].from, list[list.length - 1].to];
  assert.deepEqual(ends(fade([2, 30, ...level(116), 40, 3])), [1, 59]); assert.deepEqual(ends(fade(level(120))), [0, 59.95]);
  // Dark for longer than a fade, only a little darker, or with a kill in it: nothing goes.
  assert.deepEqual(ends(fade([...level(20, 30), ...level(100)])), [0, 59.95]); assert.deepEqual(ends(fade([80, 80, ...level(118)])), [0, 59.95]);
  assert.equal(ends(fade([2, 30, ...level(118)], { events: [event(1.5), event(40)] }))[0], 0);
  // A clip's own cover goes, a later cut of the picture stays.
  assert.equal(ends(fade(level(120), { jumps: [.13] }))[0].toFixed(2), '0.17'); assert.equal(ends(fade(level(120), { jumps: [.9] }))[0], 0);
});

test('results, clapper boards and test pictures between the pieces of a clip are not shown, nor the end of the player before them, but every hit is', () => {
  const shots = [{ start: 0, end: 3.7 }, { start: 4.2, end: 30 }, { start: 34, end: 50.2 }, { start: 50.6, end: 57 }], cut = (events: FightEvent[], duration = 60) => filmOf(match(duration, [], { loot: [], shots, events }, { still: [], fired: [] })).pieces.map(p => [p.from, p.to].map(v => Math.round(v * 10) / 10));
  assert.deepEqual(cut([event(12), event(40)]), [[0, 3.7], [4.2, 27], [34, 50.2], [50.6, 54]]);
  // A kill right before the results keeps its two seconds, one inside a blurred moment keeps all of it.
  assert.deepEqual(cut([event(27.5), event(50.4)]), [[0, 3.7], [4.2, 29.5], [34, 54]]);
  // A whole match has its maps and bags, they stay.
  assert.ok(cut([event(12)], 987).every(([from], i, all) => !i || from === all[i - 1][1]));
});

test('a film of several clips opens with its best fight before the hello, counts it once, and all the rest comes later', () => {
  const list = clips(8), fight = [31, 32.4, 33.9]; list[5] = { ...list[5], scan: { ...list[5].scan, duration: 80, shots: [{ start: 0, end: 80 }], events: fight.map((k, j) => ({ ...event(k), id: `x${j}`, sourceId: 'clip5' })) }, still: [], fired: fight.flatMap(k => burst(k - .5)) };
  const film = filmOf(list), teaser = teaserOf(film)!, { project, said, total } = make(list, 3), [first] = project.shots, ahead = first.to - first.from;
  assert.ok(teaser); assert.equal(first.sourceId, 'clip5'); assert.ok(first.from < 30 && first.to > 34.5 && ahead <= 6); assert.equal(first.kills, undefined);
  assert.match(said[0].id, /^helloMany-/); assert.ok(said[0].at > ahead && said[0].at < 7); assert.equal(project.cards[0].kind, 'accent'); assert.ok(project.cards[0].seconds < ahead); assert.equal(project.chapters[0].at, 0);
  assert.equal(killMoments(place(project)).length, film.kills.length); assert.ok(Math.abs(total - film.seconds - ahead) < .1);
  const hit = killMoments(place(project)).filter(h => said.some(l => Math.abs(l.at - h) < .06)).length; assert.ok(hit > film.kills.length * .5, 'the voice is still on the kills');
  assert.equal(teaserOf(filmOf(match())), null, 'a match is told from its beginning');
});
