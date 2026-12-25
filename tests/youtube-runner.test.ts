import test from 'node:test';
import assert from 'node:assert/strict';
import type { FightEvent } from '../src/auto/events';
import { EMPTY_KIT } from '../src/auto/kit';
import type { Facts } from '../src/auto/known';
import { avoidedClips, readMemory, writeMemory, type Memory } from '../src/auto/memory';
import type { Names } from '../src/auto/names';
import { createRunner } from '../src/auto/runner';
import { ScanProblem, type Scan } from '../src/auto/scan';
import type { Seen } from '../src/auto/sound/place-shots';
import type { Clip } from '../src/metro-feed';
import { announce, occupied } from '../src/one-job';
import { sourceKey } from '../src/project';
import type { Line, Material, RenderFiles, Spoken, YouTubeProject } from '../src/youtube/contracts';
import { addAside, readAside, readChoice, readPast, writeChoice, writePast, type Choice } from '../src/youtube/keep';
import { ARCHIVE_LIMIT, createFilmRunner, lineUp, lookedAt, MAX_DOWNLOADS, sameMatch, shaped, trimOf, type Deps, type Stage } from '../src/youtube/runner';
import { estimate } from '../src/youtube/phrases';
import { lengthOf } from '../src/youtube/timeline';
import { filmFault } from '../src/youtube/verify';

const CHOICE: Choice = { minutes: 3, narrator: true, music: null, quality: 'best' };
const event = (id: string, at: number, i: number): FightEvent => ({ id: `${id}-${i}`, sourceId: id, kind: 'elimination', start: at - 1, action: at - .1, result: at, end: at + 1.5, calm: 3, confidence: 1, evidence: ['reward', 'shots'], own: true, area: null });
const scan = (id: string, duration: number, fights: number[], extra: Partial<Scan> = {}): Scan => ({ duration, width: 1600, height: 720, fps: 60, sound: null, clutter: 0, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: duration }], cuts: [], jumps: [], light: Array.from({ length: Math.ceil(duration * 2) }, (_, i) => 90 + (i * (id.charCodeAt(1) % 7 + 2)) % 23), events: fights.map((at, i) => event(id, at, i)), ...extra });
/** Fights at different distances, so no two recordings look like copies of each other. */
const match = (id: string, seed: number, duration = 90): Scan => scan(id, duration, [11, 27.4, 44.1, 45.9, 62.2, 78].map((t, i) => Math.round((t + (seed * (i + 3) * 1.7) % 5) * 10) / 10).filter(t => t < duration - 3));
const ID = (n: number) => `3x${String(n).padStart(13, 'a')}`;
const clip = (id: string, extra: Partial<Clip> = {}): Clip => ({ id, url: `https://www.kuaishou.com/short-video/${id}`, title: `Матч ${id.slice(-1)}`, author: id, duration: 90, preview: 'https://a.kwimgs.com/upic/a.mp4', added: 1_700_000_000, clarity: .9, size: .8, coverage: .8, fight: .9, likeness: .8, ratio: 2.2, moments: [2, 8, 14, 20, 26], style: [], ...extra });
const file = (name: string, size = 10) => new File([new Uint8Array(size)], `${name}.mp4`, { type: 'video/mp4', lastModified: 5 });
const never = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('stop', 'AbortError')), { once: true }));

/** A shot every half second, read from the ammo counter. */
const firing = (start: number, end: number): Seen => ({ from: 'counter', weapon: null, bursts: [{ period: 0, shots: Array.from({ length: Math.ceil((end - start) * 2) }, (_, i) => Math.ceil(start * 2) / 2 + i / 2).filter(t => t < end).map(time => ({ time, even: time, left: 20, confidence: 1 })) }] });
/** The whole job with every part of the browser replaced. `found` says what each recording contains; story, phrases and texts are the real ones. */
function world(found: Record<string, Scan | ScanProblem>, change: Partial<Deps> = {}) {
  const data = new Map<string, string>(), disk = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  const log: string[] = [], stages: Stage[] = [], projects: YouTubeProject[] = [], revoked: string[] = [];
  let memory: Memory = readMemory(disk), clock = 1_798_000_000_000, urls = 0;
  const deps: Deps = {
    kit: () => EMPTY_KIT, memory: () => memory, note: c => { memory = c(memory); writeMemory(memory, disk); },
    library: async () => Object.keys(found).map((id, i) => clip(id, { clarity: .99 - i * .01 })), feedback: () => ({ approved: [], rejected: [] }),
    download: async c => { log.push(`download ${c.id.slice(-1)}`); return file(c.id); },
    scan: async f => { const name = f.name.replace('.mp4', ''), is = found[name]; log.push(`scan ${name.slice(-1)}`); if (is instanceof Error) throw is; return is; },
    watch: async jobs => { log.push(`watch ${jobs.reduce((n, j) => n + j.pieces.length, 0)}`); return jobs.map(j => j.pieces.map(p => firing(p.start, p.end))); },
    speak: async lines => { log.push(`speak ${lines.length}`); return lines.map((l): Spoken => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * 1000)) })); },
    song: async () => file('song'),
    render: async (project, files, { onProgress }) => { log.push(`render ${files.recordings.size}`); projects.push(project); onProgress(.5, 'Собираю видео: 1:00 из 2:00'); return { file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }; },
    verify: async () => { log.push('verify'); }, archive: async () => ({ id: `video-${++urls}` }),
    readPast: () => readPast(disk), writePast: films => writePast(films, disk), aside: () => readAside(disk), putAside: id => addAside(id, disk),
    url: () => `blob:${++urls}`, revoke: u => { revoked.push(u); }, now: () => clock += 10, ...change,
  };
  const runner = createFilmRunner(deps);
  runner.subscribe(() => { const { job } = runner.get(); if (job && stages[stages.length - 1] !== job.stage) stages.push(job.stage); });
  return { runner, log, stages, projects, revoked, disk, memory: () => memory };
}

test('several matches of the person become one checked video with all its texts', async () => {
  const w = world({ one: match('one', 1), two: match('two', 2) });
  assert.equal(await w.runner.files([file('one'), file('two')], CHOICE), true);
  const { film, job, problem, past } = w.runner.get();
  assert.equal(job, null); assert.equal(problem, null); assert.ok(film);
  assert.deepEqual(w.stages, ['scan', 'story', 'voice', 'shots', 'render', 'check']); assert.deepEqual(w.log.map(l => l.replace(/\d+$/, '')), ['scan e', 'scan o', 'speak ', 'watch ', 'render ', 'verify']);
  assert.match(film.title, /киллов/); assert.match(film.name, /^YouTube \d\d\.\d\d\.\d{4} .+\.mp4$/); assert.equal(film.saved, true);
  assert.match(film.subtitles, /^1\n00:00:0\d,\d{3} --> /); assert.match(film.description, /Метро Рояль/); assert.match(film.chapters, /^00:00 /);
  assert.deepEqual([film.width, film.height, film.fps], [1920, 1080, 60]); assert.ok(film.outline.lines.length > 8);
  // Below a video on YouTube there is a description, not a profile.
  assert.equal(w.projects[0].outro?.link, 'Ссылка в описании'); assert.ok(w.projects[0].outro!.heading);
  assert.deepEqual([past.length, past[0].video, past[0].title], [1, 'video-1', film.title]); assert.deepEqual(readPast(w.disk), past);
  assert.deepEqual(w.memory().used, [], 'own recordings are not clips of the feed');
});

test('one long recording becomes a film of the whole match, and the next one uses other words', async () => {
  const long = (id: string) => scan(id, 960, [100, 210, 400, 560, 750], { width: 1280, height: 576, fps: 30 }), still = [{ start: 20, end: 52 }], asked: string[] = [], lengths: Record<string, number> = { one: 960, two: 960, short: 300 };
  const w = world({ one: long('one'), two: long('two'), short: match('short', 1, 300) }, { seconds: async f => lengths[f.name.replace('.mp4', '')], stills: async f => { asked.push(f.name); return still; }, watch: async jobs => { w.log.push('watch'); return jobs.map(j => j.pieces.map(p => { const at = [100, 210, 400, 560, 750].filter(k => k - 1 >= p.start && k < p.end); return { from: 'counter', weapon: null, bursts: at.length ? [{ period: 0, shots: at.flatMap(k => [k - .6, k - .4, k - .2, k]).map(time => ({ time, even: time, left: 20, confidence: 1 })) }] : [] }; })); } });
  const jobs: boolean[] = []; w.runner.subscribe(() => { const { job } = w.runner.get(); if (job) jobs.push(!!job.whole); });
  assert.equal(await w.runner.files([file('one')], CHOICE), true);
  const { film, past } = w.runner.get(), project = w.projects[0]; assert.ok(film);
  assert.deepEqual(w.stages, ['scan', 'shots', 'story', 'voice', 'render', 'check'], 'the shots are read before the text is written, and only once'); assert.equal(w.log.filter(l => l === 'watch').length, 1); assert.ok(jobs[jobs.length - 1]);
  assert.equal(project.whole, true); assert.ok(film.seconds >= 600 && film.seconds < 780, `${film.seconds}`); assert.deepEqual([film.ready.choice.kind, film.notes, film.outline.facts.eliminations], ['whole', [], 5]);
  assert.ok(project.shots.every((s, i) => !i || s.from >= project.shots[i - 1].to - 1e-6)); assert.ok(!project.shots.some(s => s.from < 50 && s.to > 22), 'no loading picture');
  assert.match(film.outline.lines[0].shown, /^Всем привет! Сегодня унижаю/); assert.match(film.tags!, /метро рояль/); assert.deepEqual([past[0].tags, past[0].said!.length], [film.tags, project.narration.length]); assert.ok(film.shots!.count >= 15, `${film.shots!.count} shots`);
  // Words are changed: nothing is looked for again. The sound of the recording comes in short pieces.
  assert.equal(await w.runner.again(film.outline.lines, { music: null, recorded: true }), true); assert.equal(asked.length, 1); assert.equal(w.log.filter(l => l === 'watch').length, 1); assert.ok(w.projects[1].shots.length > project.shots.length); assert.ok(Math.abs(lengthOf(w.projects[1]) - film.seconds) < .5);
  // Another match right after it, and one of several recordings.
  assert.equal(await w.runner.files([file('short'), file('two')], { ...CHOICE, kind: 'whole' }), true); const second = w.runner.get().film!, first = new Set(past[0].said);
  assert.deepEqual(second.notes, ['Целая катка собирается из одной записи, взял самую длинную: «two.mp4».']); assert.ok(second.outline.lines.filter(l => first.has(l.id)).length < 9);
  // A short one says so, and a clear choice for the fights counts more than the length.
  assert.equal(await w.runner.files([file('short')], { ...CHOICE, kind: 'whole' }), true); assert.match(w.runner.get().film!.notes.join(), /Запись короткая, поэтому видео вышло на 4:\d\d, а не на 10 минут/);
  assert.equal(await w.runner.files([file('one')], { ...CHOICE, kind: 'fights' }), true); assert.equal(w.runner.get().film!.project.whole, undefined); assert.equal(w.runner.get().film!.tags, undefined); assert.ok(w.runner.get().film!.seconds < 200);
  // The feed has no whole matches.
  assert.equal(await w.runner.feed({ ...CHOICE, kind: 'whole' }), true); assert.equal(w.runner.get().film!.project.whole, undefined);
});

test('from the feed it takes as many clips as the length needs, and marks exactly those as used', async () => {
  const ids = Array.from({ length: 9 }, (_, i) => ID(i + 1)), w = world(Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)])));
  assert.equal(await w.runner.feed(CHOICE), true);
  const film = w.runner.get().film!, used = w.memory().used, shown = new Set(film.project.shots.map(s => s.sourceId)).size;
  assert.ok(film.seconds > 170 && film.seconds < 215, `${film.seconds} s`); assert.ok(used.length > 1 && used.length < 7); assert.equal(used.length, shown);
  assert.deepEqual([...new Set(w.stages)], ['search', 'download', 'scan', 'story', 'voice', 'shots', 'render', 'check']);
  assert.ok(used.every(id => film.description.includes(id)), 'the source is named');
  // The next press goes on with the others, and the short reel leaves these alone.
  await w.runner.feed(CHOICE);
  assert.ok(w.memory().used.length > used.length); assert.equal(new Set(w.memory().used).size, w.memory().used.length); assert.ok(used.every(id => avoidedClips(w.memory()).has(id)));
});

test('clips that are broken, calm, upright, copies or advertise somebody else are passed over', async () => {
  const [codec, torn, calm, upright, foreign, side, copy, a, b, c] = Array.from({ length: 10 }, (_, i) => ID(i + 1)), names: Record<string, Names> = { [foreign]: { cut: .1, left: true }, [side]: { cut: .1, left: true, beside: true }, [a]: { cut: .15, left: false } };
  const w = world({ [codec]: new ScanProblem('codec', 'hevc'), [torn]: new ScanProblem('damaged'), [calm]: scan(calm, 80, []), [upright]: { ...match(upright, 5), width: 720, height: 1280 }, [foreign]: match(foreign, 4), [side]: match(side, 6), [a]: match(a, 1), [copy]: { ...match(a, 1) }, [b]: match(b, 2), [c]: match(c, 3) },
    { inspect: async (f, pieces) => { assert.ok(pieces.length && pieces.length <= 6); return names[f.name.replace('.mp4', '')] ?? { cut: 0, left: false }; } });
  assert.equal(await w.runner.feed(CHOICE), true);
  const film = w.runner.get().film!;
  assert.deepEqual([...w.memory().used].sort(), [a, b, c].sort());
  assert.deepEqual(w.memory().unsuitable.map(u => [u.id, u.why]), [[codec, 'codec'], [torn, 'file'], [foreign, 'poor']]);
  // The short video shows the middle only, so it hears nothing of a name at the side. A second film does not download any of them again.
  assert.deepEqual([...readAside(w.disk)], [calm, upright, foreign, side]); const before = w.log.length; await w.runner.feed(CHOICE, true); assert.ok(!w.log.slice(before).some(l => [calm, upright, foreign, side, codec].some(id => l === `download ${id.slice(-1)}`)));
  // A name at the top goes in the picture as well.
  assert.deepEqual(Object.values(film.project.trims ?? {}), [.15]);
});

test('the counted kills decide the order, and what is known to be unclear is not even downloaded', () => {
  const facts = (id: string, n: number, extra: Partial<Facts> = {}): Facts => ({ ...scan(id, 90, Array.from({ length: n }, (_, i) => 8 + i * 7)), score: 5, names: { cut: 0, left: false }, ...extra });
  const known = new Map([['few', facts('few', 2)], ['many', facts('many', 9)], ['old', facts('old', 11)], ['soft', facts('soft', 9, { width: 960, height: 430 })], ['foreign', facts('foreign', 9, { names: { cut: .19, left: true } })], ['none', facts('none', 0)], ['square', facts('square', 8, { width: 960 })]]);
  const { queue, aside } = lineUp([...known.keys(), 'new'].map(id => clip(id)), known, new Set(['old']));
  assert.deepEqual([queue.map(c => c.id), aside], [['many', 'square', 'few', 'new', 'old'], 2]);
});

test('no more is downloaded than needed, and dead sources end the search soon', async () => {
  const ids = Array.from({ length: 30 }, (_, i) => ID(i + 1)), w = world(Object.fromEntries(ids.map(id => [id, scan(id, 80, [])])));
  assert.equal(await w.runner.feed(CHOICE), false); assert.equal(w.runner.get().problem!.kind, 'empty'); assert.equal(w.log.filter(l => l.startsWith('download')).length, MAX_DOWNLOADS);
  const refused = world(Object.fromEntries(ids.map((id, i) => [id, match(id, i)])), { download: async () => { throw new Error('403'); } });
  assert.equal(await refused.runner.feed(CHOICE), false); assert.deepEqual([refused.runner.get().problem!.kind, refused.runner.get().problem!.offers], ['download', ['retry']]); assert.equal(refused.memory().unsuitable.length, 4); assert.ok(refused.memory().unsuitable.every(u => u.why === 'busy'));
  const offline = world({}, { library: async () => { throw new TypeError('network'); } });
  await offline.runner.feed(CHOICE); assert.equal(offline.runner.get().problem!.kind, 'offline');
});

test('when the new clips run out, the used ones are only taken with a yes', async () => {
  const [a, b, c] = [ID(1), ID(2), ID(3)], w = world({ [a]: match(a, 1), [b]: match(b, 2), [c]: match(c, 3) });
  w.runner.get(); await w.runner.feed(CHOICE); assert.equal(w.memory().used.length, 3);
  assert.equal(await w.runner.feed(CHOICE), false);
  assert.deepEqual([w.runner.get().problem!.kind, w.runner.get().problem!.offers], ['empty', ['used']]); assert.ok(w.runner.get().film, 'the last good video stays');
  assert.equal(await w.runner.feed(CHOICE, true), true); assert.equal(w.memory().used.length, 3);
});

test('a broken recording among good ones is left out and named, a shorter video says why', async () => {
  const w = world({ good: match('good', 1), torn: new ScanProblem('damaged'), calm: scan('calm', 60, []) }, { seconds: async f => f.name === 'long.mp4' ? 3000 : 90 });
  assert.equal(await w.runner.files([file('good'), file('torn'), file('long'), file('calm'), file('good')], { ...CHOICE, minutes: 5 }), true);
  const { notes } = w.runner.get().film!;
  assert.equal(notes.length, 4); assert.match(notes[0], /«torn\.mp4».*повреждён/); assert.match(notes[1], /«long\.mp4» длиннее 40 минут/); assert.match(notes[2], /«calm\.mp4» не нашлось/); assert.match(notes[3], /^Вышло \d:\d\d вместо 5 минут/);
  assert.equal(w.log.filter(l => l.startsWith('scan')).length, 3, 'a file given twice is looked through once, a long one not at all');
  const bad = world({ torn: new ScanProblem('damaged'), old: new ScanProblem('codec', 'hevc') });
  assert.equal(await bad.runner.files([file('torn'), file('old')], CHOICE), false); assert.match(bad.runner.get().problem!.text, /«torn\.mp4»/); assert.equal(bad.runner.get().film, null);
  const many = world(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`m${i}`, match(`m${i}`, i)])));
  await many.runner.files(Array.from({ length: 10 }, (_, i) => file(`m${i}`)), CHOICE); assert.match(many.runner.get().film!.notes[0], /первые 8/);
});

test('the same match saved twice is shown once and counted once', async () => {
  const one = match('one', 1), copy = (id: string, more: Partial<Scan> = {}): Scan => ({ ...one, events: one.events.map(e => ({ ...e, id: `${id}-${e.id}`, sourceId: id, result: e.result + .04 })), ...more });
  // A copy that was saved again, one with a longer end, and another match.
  const w = world({ one, 'one (1)': copy('one (1)', { fps: 30 }), full: copy('full', { duration: 96, shots: [{ start: 0, end: 96 }] }), other: match('other', 3) });
  assert.equal(await w.runner.files([file('one'), file('one (1)'), file('full'), file('other')], CHOICE), true);
  const { film } = w.runner.get(), shown = new Set(film!.project.shots.map(s => s.sourceId));
  assert.deepEqual(film!.notes.slice(0, 2), ['Запись «one (1).mp4» повторяет «one.mp4», взял одну.', 'Запись «one.mp4» повторяет «full.mp4», взял одну.']); assert.equal(film!.outline.facts.recordings, 2); assert.equal(shown.size, 2);
  assert.ok(film!.outline.facts.eliminations <= one.events.length + match('other', 3).events.length);
  // With a single fight in each the length and the brightness of the picture decide.
  const few = (fights: number[], light: (i: number) => number, duration = 60) => scan('few', duration, fights, { light: Array.from({ length: duration * 2 }, (_, i) => light(i)) }), wave = (i: number) => 90 + (i * 7) % 31;
  assert.equal(sameMatch(few([20], wave), few([20.1], i => wave(i) + 4)), true); assert.equal(sameMatch(few([20], wave), few([20], i => 90 + (i * 11) % 29)), false); assert.equal(sameMatch(few([20], wave), few([20], wave, 70)), false);
});

test('the narrator speaks about the highlight in own recordings only when the person has said so', async () => {
  for (const sight of [undefined, true] as const) {
    const w = world({ one: match('one', 1), two: match('two', 2) }); await w.runner.files([file('one'), file('two')], { ...CHOICE, ...(sight ? { sight } : {}) });
    const film = w.runner.get().film!; assert.equal(film.outline.lines.some(l => /Sight/.test(l.id)), !!sight); assert.equal(/сквозь стены/.test(film.description), !!sight);
  }
});

test('results are dated by the closer look, and what the first look saw still tells the recordings apart', async () => {
  const later = (s: Scan): Scan => ({ ...s, events: s.events.map(e => ({ ...e, result: e.result + .5, end: e.end + .5 })) }); let looks = 0;
  const w = world({ one: match('one', 1), two: match('two', 2) }, { closer: async (_f, s, _signal, progress) => { looks++; progress(.5); return later(s); } }), notes: string[] = []; w.runner.subscribe(() => notes.push(w.runner.get().job?.note ?? ''));
  assert.equal(await w.runner.files([file('one'), file('two')], CHOICE), true);
  const kills = w.projects[0].shots.flatMap(s => (s.kills ?? []).map(k => [s.sourceId, k] as const)), given = [...match('one', 1).events, ...match('two', 2).events].map(e => Math.round((e.result + .5) * 100) / 100);
  assert.ok(kills.length > 5 && kills.every(([, k]) => given.includes(Math.round(k * 100) / 100))); assert.ok(notes.includes('Запись 2 из 2: уточняю момент каждого килла'));
  await w.runner.files([file('one'), file('two')], CHOICE); assert.equal(looks, 2, 'a second try does not look again');
});

test('a sign of the game is not cut away in own recordings, and words that stay are passed on', async () => {
  const lone: Names = { cut: 0, left: false, lone: .116 }, stays = [{ left: .62, right: .78, top: .27, bottom: .41 }], seen: Record<string, Names> = { one: lone, two: { cut: .163, left: true, lone: .163, stays } };
  assert.equal(trimOf(lone, false).cut, 0); assert.equal(trimOf(lone, true).cut, .116, 'a stranger\'s clip shows no name, not even a doubtful one'); assert.equal(trimOf({ cut: 0, left: false }, true, { cut: .1, left: false }).cut, .1); assert.equal(trimOf(lone, true, { cut: .17, left: false }).cut, .116);
  const w = world({ one: match('one', 1), two: match('two', 2) }, { inspect: async f => seen[f.name.replace('.mp4', '')] }); await w.runner.files([file('one'), file('two')], CHOICE);
  const [{ trims, marks }] = w.projects, two = sourceKey(file('two'));
  assert.deepEqual([trims, marks], [{ [two]: .163 }, { [two]: stays }]);
});

test('recordings without fights end with advice and without a voice', async () => {
  const w = world({ calm: scan('calm', 200, []) });
  assert.equal(await w.runner.files([file('calm')], CHOICE), false);
  assert.equal(w.runner.get().problem!.kind, 'fights'); assert.match(w.runner.get().problem!.text, /Нужна запись боя/); assert.deepEqual(w.log, ['scan m']);
});

test('without a voice it offers to go on without a narrator and keeps what is done', async () => {
  const w = world({ one: match('one', 1), two: match('two', 2) }, { speak: async () => { throw new Error('Не удалось загрузить голос: HTTP 404.'); } });
  assert.equal(await w.runner.files([file('one'), file('two')], CHOICE), false);
  const { problem } = w.runner.get(); assert.equal(problem!.kind, 'voice'); assert.deepEqual(problem!.offers, ['retry', 'silent']); assert.match(problem!.text, /HTTP 404/);
  assert.equal(await w.runner.silent(), true);
  const film = w.runner.get().film!;
  assert.equal(w.log.filter(l => l.startsWith('scan')).length, 2, 'nothing is looked through again'); assert.deepEqual([film.project.narration, film.subtitles, film.outline.lines], [[], '', []]); assert.ok(film.project.cards.some(c => c.kind === 'accent')); assert.doesNotMatch(film.description, /синтезирован/);
});

test('a second try goes on where the first one broke', async () => {
  let fails = 1;
  const w = world({ one: match('one', 1), two: match('two', 2) }, { verify: async () => { if (fails-- > 0) throw new Error('Готовый файл не прошёл проверку: в нём нет звука.'); } });
  assert.equal(await w.runner.files([file('one'), file('two')], CHOICE), false);
  assert.deepEqual([w.runner.get().problem!.kind, w.runner.get().problem!.offers, w.runner.get().film], ['render', ['retry'], null]); assert.equal(w.runner.get().past.length, 0, 'an unchecked file is never given away');
  const before = w.log.length; assert.equal(await w.runner.retry(), true);
  assert.deepEqual(w.log.slice(before).map(l => l.split(' ')[0]), ['render']); assert.ok(w.runner.get().film);
});

test('changed words are spoken anew, the others are not, and the old file is let go', async () => {
  const said: Line[][] = [], w = world({ one: match('one', 1), two: match('two', 2) }, { speak: async lines => { said.push([...lines]); return lines.filter(l => l.spoken).map(l => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * 1000)) })); } });
  await w.runner.files([file('one'), file('two')], CHOICE);
  const first = w.runner.get().film!, lines = first.outline.lines.map((l, i) => i === 1 ? { ...l, spoken: 'Прив+ет, это мой текст.', shown: 'Привет, это мой текст.' } : i === 2 ? { ...l, spoken: '', shown: '' } : l);
  assert.equal(await w.runner.again(lines), true);
  const film = w.runner.get().film!;
  assert.deepEqual(said[1].filter(l => l.spoken).map(l => l.spoken), ['Прив+ет, это мой текст.']); assert.equal(w.log.filter(l => l.startsWith('scan')).length, 2);
  assert.match(film.subtitles, /Привет, это мой текст\./); assert.ok(film.unspoken.includes(lines[2].id)); assert.equal(film.title, first.title); assert.notEqual(film.id, first.id);
  assert.deepEqual(w.revoked, [first.url]); assert.deepEqual(w.runner.get().past.map(p => p.id), [film.id], 'the same video is remembered once');
});

test('the shots of a stretch are looked for once, and a changed video reads only what is new in it', async () => {
  const asked: { name: string; pieces: { start: number; end: number }[] }[][] = [], given: RenderFiles[] = [], w = world({ one: match('one', 1), two: match('two', 2) }, {
    watch: async jobs => { asked.push(jobs.map(j => ({ name: j.file.name, pieces: j.pieces.map(({ start, end }) => ({ start, end })) }))); return jobs.map(j => j.pieces.map(p => firing(p.start, p.end))); },
    render: async (project, files) => { given.push(files); return { file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }; },
  });
  await w.runner.files([file('one'), file('two')], CHOICE);
  const first = w.runner.get().film!; assert.equal(asked.length, 1); assert.deepEqual(asked[0].map(j => j.name), ['one.mp4', 'two.mp4']); assert.equal(first.shots!.by, 'counter'); assert.ok(first.shots!.count > 60, `${first.shots!.count}`);
  for (const s of first.project.shots) if (s.hold === undefined && s.sound > 0) assert.ok(given[0].fire!.seen.get(s.sourceId)!.some(p => p.start <= s.from && p.end > s.from));
  // Only the words are other ones: the same pictures, nothing to read.
  await w.runner.again(first.outline.lines.map(l => ({ ...l }))); assert.equal(asked.length, 1); assert.deepEqual(w.runner.get().film!.shots, first.shots);
  // A few longer phrases want more of the pictures.
  await w.runner.again(first.outline.lines.map((l, i) => l.spoken && i % 6 === 3 ? { ...l, spoken: `${l.spoken} ${l.spoken}`, shown: `${l.shown} ${l.shown}` } : l));
  const read = (list: typeof asked) => list.flat().flatMap(j => j.pieces).reduce((n, p) => n + p.end - p.start, 0); assert.ok(read(asked.slice(1)) < read(asked.slice(0, 1)) / 2, `${read(asked.slice(1))} after ${read(asked.slice(0, 1))}`);
  // What was read twice at a border counts once.
  for (const parts of given.at(-1)!.fire!.seen.values()) parts.forEach((p, i) => assert.ok(!i || p.start >= parts[i - 1].end - 1e-9));
});

test('another tune or game sound can be put into the finished video, and nothing is looked for or spoken again', async () => {
  const songs: (string | undefined)[] = [], shots: boolean[] = [], w = world({ one: match('one', 1), two: match('two', 2) }, { song: async id => file(id), render: async (p, files) => { songs.push(files.music?.name); shots.push(!!files.fire); return { file: new Blob(['mp4']), seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }; } });
  await w.runner.files([file('one'), file('two')], { ...CHOICE, music: 'old' }); const first = w.runner.get().film!, { lines } = first.outline, before = w.log.length;
  await w.runner.again(lines, { ...CHOICE, minutes: 8, narrator: false, music: 'new' }); const film = w.runner.get().film!;
  assert.deepEqual([film.ready.choice.music, film.ready.choice.minutes, film.ready.choice.narrator], ['new', 3, true]); assert.deepEqual(film.project, first.project, 'the picture and the words stay'); assert.deepEqual(film.shots, first.shots);
  await w.runner.again(lines, { music: null, recorded: true }); assert.equal(w.runner.get().film!.project.music, null); assert.equal(w.runner.get().film!.shots, null);
  await w.runner.again(lines, { music: 'old' }); assert.deepEqual(w.runner.get().film!.project, first.project); assert.deepEqual(w.runner.get().film!.shots, first.shots);
  // Without a word about the sound it stays as it is.
  await w.runner.again(lines); assert.deepEqual(songs, ['old.mp4', 'new.mp4', undefined, 'old.mp4', 'old.mp4']); assert.deepEqual(shots, [true, true, false, true, true]); assert.deepEqual(w.log.slice(before).filter(l => l !== 'verify'), []);
});

test('with the sound of the recordings nobody looks for shots', async () => {
  let fire: unknown = 1; const w = world({ one: match('one', 1), two: match('two', 2) }, { render: async (p, files) => { fire = files.fire; return { file: new Blob(['mp4']), seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }; } });
  assert.equal(await w.runner.files([file('one'), file('two')], { ...CHOICE, recorded: true }), true);
  assert.ok(!w.log.some(l => l.startsWith('watch'))); assert.ok(!w.stages.includes('shots')); assert.equal(fire, undefined); assert.equal(w.runner.get().film!.shots, null); assert.ok(!w.runner.get().film!.notes.some(n => /ыстрел/.test(n)));
});

test('it is said which recording stays without shots, and one that could not be read is tried again', async () => {
  let broken = true; const reads: string[][] = [], sounds: boolean[] = [], w = world({ one: match('one', 1), two: match('two', 2) }, {
    watch: async jobs => { reads.push(jobs.map(j => j.file.name)); return jobs.map(j => broken && j.file.name === 'two.mp4' ? null : j.pieces.map(p => firing(p.start, p.end))); },
    render: async (p, files) => { sounds.push(!!files.fire!.loud); return { file: new Blob(['mp4']), seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }; } });
  await w.runner.files([file('one'), file('two')], CHOICE); assert.ok(w.runner.get().film!.notes.includes('В записи «two.mp4» выстрелы не нашлись, её бои идут без стрельбы.'));
  broken = false; await w.runner.again(w.runner.get().film!.outline.lines); assert.deepEqual(reads, [['one.mp4', 'two.mp4'], ['two.mp4']]); assert.ok(!w.runner.get().film!.notes.some(n => /ыстрел/.test(n)));
  const blind = world({ one: match('one', 1), two: match('two', 2) }, { watch: async jobs => jobs.map(j => j.pieces.map(() => ({ from: null, bursts: [], weapon: null }))), render: async (p, files) => { sounds.push(!!files.fire!.loud); return { file: new Blob(['mp4']), seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }; } });
  await blind.runner.files([file('one'), file('two')], CHOICE); assert.deepEqual(blind.runner.get().film!.shots, { count: 0, by: 'none' }); assert.match(blind.runner.get().film!.notes.join(), /Выстрелы не нашлись.*«Как в записи»/); assert.deepEqual(sounds, [false, false, true], 'the loudness is only asked when nothing was seen');
});

test('stopping works in every stage, and a late answer changes nothing', async () => {
  const a = ID(1), hang = { search: { library: never }, download: { download: (_c: Clip, s: AbortSignal) => never(s) }, scan: { scan: (_f: File, _i: string, s: AbortSignal) => never(s) }, voice: { speak: (_l: readonly Line[], s: AbortSignal) => never(s) }, shots: { watch: (_j: unknown, s: AbortSignal) => never(s) }, render: { render: (_p: YouTubeProject, _f: unknown, { signal }: { signal: AbortSignal }) => never(signal) }, check: { verify: (_b: Blob, _w: unknown, s: AbortSignal) => never(s) } } as unknown as Record<Stage, Partial<Deps>>;
  for (const [stage, change] of Object.entries(hang)) {
    const w = world({ [a]: match(a, 1), [ID(2)]: match(ID(2), 2), [ID(3)]: match(ID(3), 3) }, change), work = w.runner.feed(CHOICE);
    for (let i = 0; i < 400 && w.runner.get().job?.stage !== stage; i++) await new Promise(r => setTimeout(r, 2));
    await new Promise(r => setTimeout(r, 5));
    assert.equal(w.runner.get().job?.stage, stage); w.runner.cancel();
    assert.equal(await work, false, stage); assert.deepEqual([w.runner.get().job, w.runner.get().problem, w.runner.get().notice, w.runner.get().film], [null, null, 'Остановлено.', null], stage); assert.deepEqual(w.memory().used, []);
  }
  // In the short pause where the words are written.
  const w = world({ [a]: match(a, 1), [ID(2)]: match(ID(2), 2) }); w.runner.subscribe(() => { if (w.runner.get().job?.stage === 'story') w.runner.cancel(); });
  assert.equal(await w.runner.files([file(a), file(ID(2))], CHOICE), false); assert.equal(w.runner.get().notice, 'Остановлено.'); assert.ok(!w.log.some(l => l.startsWith('speak')));
});

test('a finished video is not thrown away by a late stop', async () => {
  let arrived = () => {}, put = () => {}; const there = new Promise<void>(r => { arrived = r; }), w = world({ one: match('one', 1), two: match('two', 2) }, { archive: () => { arrived(); return new Promise(r => { put = () => r({ id: 'x' }); }); } }), work = w.runner.files([file('one'), file('two')], CHOICE);
  await there; assert.equal(w.runner.get().job!.saving, true); assert.match(w.runner.get().job!.note, /готово/);
  w.runner.cancel(); assert.match(w.runner.get().job!.note, /готово/, 'nothing is stopped any more');
  put(); assert.equal(await work, true); assert.equal(w.runner.get().film!.saved, true); assert.equal(w.runner.get().past.length, 1);
});

test('a video that does not fit into «Мои видео» can still be downloaded, and the reason is said', async () => {
  const full = world({ one: match('one', 1), two: match('two', 2) }, { archive: async () => { throw new Error('Архив заполнен.'); } });
  assert.equal(await full.runner.files([file('one'), file('two')], CHOICE), true); assert.deepEqual([full.runner.get().film!.saved, full.runner.get().film!.saveProblem], [false, 'Архив заполнен.']); assert.equal(full.runner.get().past[0].video, undefined);
  let asked = 0; const huge = world({ one: match('one', 1), two: match('two', 2) }, { archive: async () => { asked++; return { id: 'x' }; }, render: async p => ({ file: { size: ARCHIVE_LIMIT + 1 } as Blob, seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }) });
  await huge.runner.files([file('one'), file('two')], CHOICE); assert.equal(asked, 0); assert.match(huge.runner.get().film!.saveProblem!, /1 ГБ/);
});

test('a missing song and a weak browser are told before the long work', async () => {
  const song = 'sound-' + 'b'.repeat(64), w = world({ one: match('one', 1) }, { song: async () => { throw new Error('gone'); } });
  await w.runner.files([file('one')], { ...CHOICE, music: song }); assert.equal(w.runner.get().problem!.kind, 'music'); assert.deepEqual(w.log, []);
  const old = world({ one: match('one', 1) }, { trouble: async () => 'Этот браузер не умеет записывать звук.' });
  await old.runner.files([file('one')], CHOICE); assert.equal(old.runner.get().problem!.kind, 'codec'); assert.ok(!old.log.some(l => /speak|render/.test(l)));
  // The answer comes late, the first recording is already being looked through: that is given up, and its last word changes nothing.
  let given: AbortSignal | undefined; const late = world({ one: match('one', 1) }, { trouble: () => new Promise(done => setTimeout(done, 20, 'Этот браузер не умеет записывать звук.')), scan: (_f, _i, signal, progress) => { given = signal; signal.addEventListener('abort', () => progress(.5)); return never(signal); } });
  assert.equal(await late.runner.files([file('one')], CHOICE), false); await new Promise(done => setTimeout(done, 5)); assert.deepEqual([late.runner.get().problem!.kind, late.runner.get().job, given!.aborted], ['codec', null, true]);
  const lively = world({ one: match('one', 1), two: match('two', 2) }); await lively.runner.files([file('one'), file('two')], { ...CHOICE, music: song, quality: 'light' });
  assert.ok(lively.projects[0].music); assert.deepEqual([lively.projects[0].width, lively.projects[0].fps], [1280, 30]);
});

test('one device makes one video at a time, whoever began', async () => {
  let film = true; const free = announce('film', () => film);
  try {
    assert.match(occupied('reel')!, /для YouTube/); assert.equal(occupied('film'), null); assert.match(occupied('editor')!, /Дождись/);
    const reel = createRunner({ occupied: () => occupied('reel'), readMemory: () => readMemory(undefined), now: () => 1 } as unknown as Parameters<typeof createRunner>[0]);
    assert.equal(await reel.auto(), false); assert.match(reel.get().problem!.text, /для YouTube/);
    film = false; assert.equal(occupied('reel'), null);
  } finally { free(); }
  const w = world({ one: match('one', 1) }, { occupied: () => 'Сейчас собирается автомонтаж для ТикТока.' });
  assert.equal(await w.runner.files([file('one')], CHOICE), false); assert.deepEqual([w.runner.get().problem!.kind, w.log], ['busy', []]);
  const busy = world({ one: match('one', 1) }, { scan: (_f, _i, signal) => never(signal) }), first = busy.runner.files([file('one')], CHOICE);
  assert.equal(await busy.runner.feed(CHOICE), false); busy.runner.cancel(); assert.equal(await first, false);
});

test('the finished file has to keep what the plan promised', () => {
  const wanted = { seconds: 100, width: 1280, height: 720, fps: 30 }, good = { seconds: 100, width: 1280, height: 720, sound: 100.02, first: 0, last: 99.97 };
  assert.equal(filmFault(wanted, good), null);
  for (const [change, why] of [[{ seconds: 91 }, /длится 91\.0/], [{ width: 640 }, /размер/], [{ sound: 0 }, /нет звука/], [{ sound: 40 }, /звук длится/], [{ first: null }, /первый кадр/], [{ last: null }, /последний кадр/], [{ last: 80 }, /последний кадр/]] as const) assert.match(filmFault(wanted, { ...good, ...change })!, why);
});

test('frames follow the recordings, and the look for names is spread over the fights', () => {
  const material = [{ id: 'a', scan: { fps: 60 } }, { id: 'b', scan: { fps: 30 } }] as unknown as Material[], shot = (sourceId: string, to: number) => ({ sourceId, from: 0, to }), project = (a: number, b: number) => ({ shots: [shot('a', a), shot('b', b)] }) as unknown as YouTubeProject;
  assert.equal(shaped(project(10, 5), 'best', material).fps, 60); assert.equal(shaped(project(5, 10), 'best', material).fps, 30); assert.deepEqual([shaped(project(10, 0), 'light', material).height, shaped(project(10, 0), 'light', material).fps], [720, 30]);
  const pieces = lookedAt(scan('a', 300, Array.from({ length: 20 }, (_, i) => 10 + i * 14))); assert.equal(pieces.length, 6); assert.deepEqual([pieces[0].end, pieces[5].end], [10, 276]); assert.ok(pieces.every(p => p.end - p.start === 3.5));
  assert.deepEqual(lookedAt(scan('a', 60, [])), []); assert.equal(lookedAt(scan('a', 60, [20], { shots: [{ start: 19.5, end: 60 }] })).length, 0, 'the recording was cut right before');
});

test('the last choice and the last videos survive a restart, damaged notes do not break anything', () => {
  const data = new Map<string, string>(), disk = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } }, song = 'sound-' + 'c'.repeat(64);
  assert.deepEqual(readChoice(song, disk), { minutes: 5, narrator: true, music: song, quality: 'best' });
  writeChoice({ minutes: 8, narrator: false, music: null, quality: 'light' }, disk); assert.deepEqual(readChoice(song, disk), { minutes: 8, narrator: false, music: null, quality: 'light' });
  writeChoice({ minutes: 8, narrator: true, music: null, quality: 'best', sight: true }, disk); assert.equal(readChoice(null, disk).sight, true); writeChoice({ minutes: 8, narrator: true, music: null, quality: 'best', sight: undefined }, disk); assert.ok(!('sight' in readChoice(null, disk)));
  // A choice from before there were clean shots gets them, only a clear wish keeps the sound of the recordings.
  assert.ok(!('recorded' in readChoice(null, disk))); writeChoice({ minutes: 8, narrator: true, music: null, quality: 'best', recorded: true }, disk); assert.equal(readChoice(null, disk).recorded, true); data.set('hitori-cut:youtube-choice:v1', '{"minutes":3,"narrator":true,"music":null,"quality":"best","recorded":"yes"}'); assert.deepEqual(readChoice(null, disk), CHOICE);
  for (const key of ['hitori-cut:youtube-choice:v1', 'hitori-cut:youtube-films:v1']) data.set(key, '{"minutes":77,"music":"../x"');
  assert.deepEqual(readChoice(null, disk), { minutes: 5, narrator: true, music: null, quality: 'best' }); assert.deepEqual(readPast(disk), []);
  const film = (n: number) => ({ id: `f${n}`, at: n, title: 't', name: 'n.mp4', seconds: 60, description: 'd', chapters: '', subtitles: '' }); writePast(Array.from({ length: 12 }, (_, i) => film(i + 1)), disk); assert.deepEqual(readPast(disk).map(f => f.at), [5, 6, 7, 8, 9, 10, 11, 12]);
  addAside('a', disk); addAside('b', disk); addAside('a', disk); assert.deepEqual([...readAside(disk)], ['b', 'a']); data.set('hitori-cut:youtube-aside:v1', '{"a":1}'); assert.equal(readAside(disk).size, 0);
  writePast([film(1)], { getItem: () => null, setItem: () => { throw new Error('quota'); } });
});
