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
import { RoomProblem, type Line, type Material, type RenderFiles, type Spoken, type YouTubeProject } from '../src/youtube/contracts';
import { addAside, COPIES, readAside, readChoice, readPast, readStock, withFilm, withVoice, writeChoice, writePast, writeStock, type Choice } from '../src/youtube/keep';
import { ARCHIVE_LIMIT, createFilmRunner, filesOf, lookedAt, MAX_DOWNLOADS, sameMatch, shaped, trimOf, type Deps, type Stage } from '../src/youtube/runner';
import { estimate } from '../src/youtube/phrases';
import { GATHER } from '../src/youtube/picks';
import { lengthOf } from '../src/youtube/timeline';
import { filmFault } from '../src/youtube/verify';
import { createEndurance, readWish } from '../src/wish';

const CHOICE: Choice = { narrator: true, music: null, quality: 'best' };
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
    library: async () => Object.keys(found).map((id, i) => clip(id, { clarity: .99 - i * .01 })), feedback: () => ({ approved: [], rejected: [] }), stock: () => readStock(disk), writeStock: stock => writeStock(stock, disk),
    stills: async () => [], pause: async () => { log.push('pause'); },
    download: async c => { log.push(`download ${c.id.slice(-1)}`); return file(c.id); },
    scan: async f => { const name = f.name.replace('.mp4', ''), is = found[name]; log.push(`scan ${name.slice(-1)}`); if (is instanceof Error) throw is; return is; },
    watch: async jobs => { log.push(`watch ${jobs.reduce((n, j) => n + j.pieces.length, 0)}`); return jobs.map(j => j.pieces.map(p => firing(p.start, p.end))); },
    speak: async lines => { log.push(`speak ${lines.length}`); return lines.map((l): Spoken => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * 1000)) })); },
    tune: async wish => ({ id: wish, file: file('song'), credit: 'Песня, автор' }),
    render: async (project, files, { onProgress }) => { log.push(`render ${files.recordings.size}`); projects.push(project); onProgress(.5, 'Собираю видео: 1:00 из 2:00'); return { file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }; },
    verify: async () => { log.push('verify'); }, archive: async () => ({ id: `video-${++urls}` }),
    readPast: () => readPast(disk), writePast: films => writePast(films, disk), aside: () => readAside(disk), putAside: id => addAside(id, disk),
    url: () => `blob:${++urls}`, revoke: u => { revoked.push(u); }, now: () => clock += 10, ...change,
  };
  const runner = createFilmRunner(deps);
  runner.subscribe(() => { const { job } = runner.get(); if (job && stages[stages.length - 1] !== job.stage) stages.push(job.stage); });
  return { runner, deps, log, stages, projects, revoked, disk, memory: () => memory, used: () => [...readStock(disk).clips.keys()] };
}

test('several matches of the person become one checked video with all its texts', async () => {
  const w = world({ one: match('one', 1), two: match('two', 2) });
  assert.equal(await w.runner.files([file('one'), file('two')], CHOICE), true);
  const { film, job, problem, past } = w.runner.get();
  assert.equal(job, null); assert.equal(problem, null); assert.ok(film);
  assert.deepEqual(w.stages, ['scan', 'shots', 'scan', 'shots', 'story', 'voice', 'render', 'check'], 'the shots are read before the text is written, and only once'); assert.deepEqual(w.log.map(l => l.replace(/\d+$/, '')).filter((l, i, all) => l !== all[i - 1]), ['scan e', 'watch ', 'scan o', 'watch ', 'speak ', 'render ', 'verify']);
  assert.ok(film.title.length <= 80); assert.deepEqual(readStock(w.disk).titles, [film.title]); assert.match(film.tags, /метро рояль/); assert.match(film.name, /^YouTube \d\d\.\d\d\.\d{4} .+\.mp4$/); assert.equal(film.saved, true);
  assert.match(film.subtitles, /^1\n00:00:0\d,\d{3} --> /); assert.match(film.description, /Метро Рояль/); assert.doesNotMatch(film.description + film.chapters, /чит|t\.me/i);
  assert.deepEqual([film.width, film.height, film.fps], [1920, 1080, 60]); assert.ok(film.outline.lines.length > 8);
  // Below a video on YouTube there is a description, not a profile.
  assert.equal(w.projects[0].outro?.link, 'Ссылка в описании'); assert.ok(w.projects[0].outro!.heading);
  assert.deepEqual([past.length, past[0].video, past[0].title], [1, 'video-1', film.title]); assert.deepEqual(readPast(w.disk), past);
  assert.deepEqual([w.memory().used, w.used()], [[], []], 'own recordings are not clips of the feed');
});

test('one long recording becomes a film of the whole match, and the next one uses other words', async () => {
  const long = (id: string) => scan(id, 960, [100, 210, 400, 560, 750], { width: 1280, height: 576, fps: 30 }), still = [{ start: 20, end: 52 }], asked: string[] = [], lengths: Record<string, number> = { one: 960, two: 960, short: 300 };
  const w = world({ one: long('one'), two: { ...long('two'), light: Array.from({ length: 1920 }, (_, i) => 60 + (i * 13) % 50), events: [120, 230, 380, 590, 800].map((k, i) => event('two', k, i)) }, short: match('short', 1, 300) }, { seconds: async f => lengths[f.name.replace('.mp4', '')], stills: async f => { asked.push(f.name); return still; }, watch: async jobs => { w.log.push('watch'); return jobs.map(j => j.pieces.map(p => { const at = [100, 210, 400, 560, 750].filter(k => k - 1 >= p.start && k < p.end); return { from: 'counter', weapon: null, bursts: at.length ? [{ period: 0, shots: at.flatMap(k => [k - .6, k - .4, k - .2, k]).map(time => ({ time, even: time, left: 20, confidence: 1 })) }] : [] }; })); } });
   assert.equal(await w.runner.files([file('one')], CHOICE), true);
  const { film, past } = w.runner.get(), project = w.projects[0]; assert.ok(film);
  assert.deepEqual(w.stages, ['scan', 'shots', 'story', 'voice', 'render', 'check'], 'the shots are read before the text is written, and only once'); assert.equal(w.log.filter(l => l === 'watch').length, 1);
  assert.equal(project.whole, true); assert.ok(film.seconds >= 600 && film.seconds < 780, `${film.seconds}`); assert.deepEqual([film.notes, film.outline.facts.eliminations, film.outline.facts.recordings], [[], 5, 1]);
  assert.ok(project.shots.every((s, i) => !i || s.from >= project.shots[i - 1].to - 1e-6)); assert.ok(!project.shots.some(s => s.from < 50 && s.to > 22), 'no loading picture');
  assert.match(film.outline.lines[0].id, /^hello-/); assert.match(film.tags, /метро рояль/); assert.deepEqual([past[0].tags, past[0].said!.length], [film.tags, project.narration.length]); assert.ok(film.shots!.count >= 15, `${film.shots!.count} shots`);
  // Words are changed: nothing is looked for again. The sound of the recording comes in short pieces.
  assert.equal(await w.runner.again(film.outline.lines, { music: null, recorded: true }), true); assert.equal(asked.length, 1); assert.equal(w.log.filter(l => l === 'watch').length, 1); assert.ok(w.projects[1].shots.length > project.shots.length); assert.ok(Math.abs(lengthOf(w.projects[1]) - film.seconds) < .5);
  // Another match right after it has other words, and both of them make one film.
  assert.equal(await w.runner.files([file('two')], CHOICE), true); const second = w.runner.get().film!, first = new Set(past[0].said);
  assert.notEqual(second.title, film.title); assert.ok(second.outline.lines.filter(l => first.has(l.id)).length < second.outline.lines.length * .45, `${second.outline.lines.filter(l => first.has(l.id)).length} of ${second.outline.lines.length}`);
  assert.equal(await w.runner.files([file('short')], CHOICE), true); assert.match(w.runner.get().film!.notes.join(), /Запись короткая, поэтому видео вышло на [45]:\d\d, а не на 10 минут/);
  assert.equal(await w.runner.files([file('one'), file('short')], CHOICE), true); assert.equal(new Set(w.runner.get().film!.project.shots.map(s => s.sourceId)).size, 2); assert.ok(w.runner.get().film!.seconds > 900);
});

test('from the feed it takes as many clips as ten minutes need, nearly whole, and the next film takes the others', async () => {
  const ids = Array.from({ length: 24 }, (_, i) => ID(i + 1)), w = world(Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)])));
  assert.equal(await w.runner.make(CHOICE), true);
  const film = w.runner.get().film!, used = w.used(), shown = new Set(film.project.shots.map(s => s.sourceId)).size;
  assert.ok(film.seconds >= 600 && film.seconds < GATHER + 90, `${film.seconds} s`); assert.ok(used.length >= 7 && used.length <= 9, `${used.length}`); assert.equal(used.length, shown);
  assert.deepEqual([...new Set(w.stages)], ['search', 'download', 'scan', 'shots', 'story', 'voice', 'render', 'check']); assert.deepEqual(film.notes, []);
  assert.ok(used.every(id => film.description.includes(id)), 'the source is named');
  // After the best fight in front every clip runs in its own order, without the waits at both ends. A second look goes back to a place on purpose.
  assert.equal(film.project.shots[0].kills, undefined); const told = film.project.shots.slice(1).filter(s => !s.again && s.hold === undefined);
  for (const id of new Set(told.map(s => s.sourceId))) { const own = told.filter(s => s.sourceId === id); assert.ok(own.every((s, i) => !i || s.from >= own[i - 1].to - 1e-6)); assert.ok(own.reduce((n, s) => n + s.to - s.from, 0) > 70, 'nearly whole'); }
  const next = film.project.narration.filter(l => l.id.startsWith('next-')); assert.equal(next.length, shown - 1); assert.match(film.project.narration[0].id, /^helloMany-/); assert.match(film.project.narration.at(-1)!.id, /^end-/);
  // The next press goes on with the others, and the reels for TikTok do not hear of any of it.
  await w.runner.make(CHOICE); const more = w.used();
  assert.equal(new Set(more).size, used.length * 2); assert.notEqual(w.runner.get().film!.title, film.title); assert.deepEqual([w.memory().used, avoidedClips(w.memory()).size], [[], 0]);
});

test('a whole match of the feed that was in no film yet comes first, and only then the clips', async () => {
  const whole = ID(77), kills = [100, 210, 400, 560, 750], ids = Array.from({ length: 10 }, (_, i) => ID(i + 1)), asked: string[] = [];
  const w = world({ [whole]: scan(whole, 960, kills), ...Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)])) }, { library: async () => ids.map(id => clip(id)), matches: async () => [clip('narrow', { duration: 900, ratio: .6 }), clip(whole, { duration: 960 })], download: async c => { asked.push(c.id); return file(c.id); } });
  assert.equal(await w.runner.make(CHOICE), true); assert.deepEqual(asked, [whole]); const { film } = w.runner.get(); assert.deepEqual([film!.outline.facts.recordings, w.used()], [1, [whole]]); assert.ok(film!.seconds >= 600);
  assert.equal(await w.runner.make(CHOICE), true); assert.ok(!asked.slice(1).includes(whole)); assert.ok(w.runner.get().film!.outline.facts.recordings > 5);
  // Without an answer about the matches the clips are enough.
  const silent = world(Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)])), { matches: async () => { throw new Error('404'); } }); assert.equal(await silent.runner.make(CHOICE), true);
});

test('clips that are broken, calm, upright, copies or advertise somebody else are passed over', async () => {
  const [codec, torn, calm, upright, foreign, side, copy, a, b, c] = Array.from({ length: 10 }, (_, i) => ID(i + 1)), names: Record<string, Names> = { [foreign]: { cut: .1, left: true }, [side]: { cut: .1, left: true, beside: true }, [a]: { cut: .15, left: false }, [copy]: { cut: .15, left: false } };
  const w = world({ [codec]: new ScanProblem('codec', 'hevc'), [torn]: new ScanProblem('damaged'), [calm]: scan(calm, 80, []), [upright]: { ...match(upright, 5), width: 720, height: 1280 }, [foreign]: match(foreign, 4), [side]: match(side, 6), [a]: match(a, 1), [copy]: { ...match(a, 1) }, [b]: match(b, 2), [c]: match(c, 3) },
    { inspect: async (f, pieces) => { assert.ok(pieces.length && pieces.length <= 6); return names[f.name.replace('.mp4', '')] ?? { cut: 0, left: false }; } });
  assert.equal(await w.runner.make(CHOICE), true);
  const film = w.runner.get().film!;
  assert.deepEqual(w.used().map(id => id === copy ? a : id).sort(), [a, b, c].sort(), 'one of the two copies'); assert.match(film.notes.join(), /Чистых роликов хватило только на 4:\d\d, поэтому видео короче 10 минут/);
  assert.deepEqual(Object.fromEntries(w.memory().unsuitable.map(u => [u.id, u.why])), { [codec]: 'codec', [torn]: 'file', [foreign]: 'poor' });
  // The short video shows the middle only, so it hears nothing of a name at the side. A second film does not download any of them again.
  assert.deepEqual([...readAside(w.disk)].sort(), [calm, upright, foreign, side].sort()); const before = w.log.length; await w.runner.make(CHOICE); assert.ok(!w.log.slice(before).some(l => [calm, upright, foreign, side, codec].some(id => l === `download ${id.slice(-1)}`)));
  // A name at the top goes in the picture as well.
  assert.deepEqual(Object.values(film.project.trims ?? {}), [.15]);
});

test('no more is downloaded than needed, and dead sources end the search soon', async () => {
  const ids = Array.from({ length: 30 }, (_, i) => ID(i + 1)), w = world(Object.fromEntries(ids.map(id => [id, scan(id, 80, [])])));
  assert.equal(await w.runner.make(CHOICE), false); assert.equal(w.runner.get().problem!.kind, 'empty'); assert.equal(w.log.filter(l => l.startsWith('download')).length, MAX_DOWNLOADS); assert.ok(GATHER > 600);
  const refused = world(Object.fromEntries(ids.map((id, i) => [id, match(id, i)])), { download: async () => { throw new Error('403'); } });
  assert.equal(await refused.runner.make(CHOICE), false); assert.deepEqual([refused.runner.get().problem!.kind, refused.runner.get().problem!.offers], ['download', ['retry']]); assert.equal(refused.memory().unsuitable.length, 4); assert.ok(refused.memory().unsuitable.every(u => u.why === 'busy'));
  const offline = world({}, { library: async () => { throw new TypeError('network'); } });
  await offline.runner.make(CHOICE); assert.equal(offline.runner.get().problem!.kind, 'offline');
});

test('a connection that is lost in the middle makes no short film, and the next try brings the whole one', async () => {
  let line = 4; const asked: string[] = [], download = async (c: Clip) => { asked.push(c.id); if (line-- <= 0) throw new TypeError('Failed to fetch'); return file(c.id); }, w = world(plenty(), { download });
  assert.equal(await w.runner.make(CHOICE), false); assert.deepEqual([w.runner.get().problem!.kind, w.runner.get().problem!.offers, w.runner.get().film], ['download', ['retry'], null]); assert.match(w.runner.get().problem!.text, /нет связи с Kuaishou/); assert.equal(asked.length, 8, 'four failures in a row are enough');
  line = Infinity; assert.equal(await w.runner.retry(), true); const film = w.runner.get().film!; assert.ok(film.seconds >= 600, `${film.seconds}`); assert.deepEqual(film.notes, []);
  // A chain waits for the connection, and every film of it is as long as it should be.
  let left = 12; const pauses: number[] = [], chain = world(plenty(), { download: async c => { if (left-- <= 0 && left > -9) throw new TypeError('Failed to fetch'); return file(c.id); }, pause: async ms => { pauses.push(ms); } }), seconds: number[] = []; chain.runner.subscribe(() => { const { film } = chain.runner.get(); if (film && seconds.at(-1) !== film.seconds) seconds.push(film.seconds); });
  assert.equal(await chain.runner.make(CHOICE, 3), true); assert.deepEqual(pauses, [15_000, 30_000]); assert.ok(seconds.length === 3 && seconds.every(s => s >= 600), seconds.join());
});
test('clips that never come down do not stand in the way for ever, and the film says why it is short', async () => {
  const ids = Array.from({ length: 9 }, (_, i) => ID(i + 1)), dead = ids.slice(5), w = world(Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)])), { download: async c => { if (dead.includes(c.id)) throw new TypeError('Failed to fetch'); return file(c.id); } });
  let tries = 1; while (!await w.runner.make(CHOICE) && tries < 5) { assert.equal(w.runner.get().problem!.kind, 'download'); tries++; }
  assert.ok(tries < 4, `${tries} tries`); assert.match(w.runner.get().film!.notes.join(), /^Чистых роликов хватило только на [67]:\d\d, ещё 4 не скачались, поэтому видео короче 10 минут\.$/);
});

test('a source that begins to refuse does not take the rest of the feed away for a day', async () => {
  // The third file is gone. After the sixth nothing is given any more.
  let asked = 0; const ids: string[] = [], w = world(plenty(), { download: async c => { ids.push(c.id); asked++; if (asked === 3 || asked > 6) throw new Error('Kuaishou больше не отдаёт этот ролик.'); return file(c.id); } });
  assert.equal(await w.runner.make(CHOICE), false); assert.match(w.runner.get().problem!.text, /Kuaishou не отдаёт файлы/); assert.equal(asked, 10);
  assert.deepEqual(w.memory().unsuitable.map(u => [u.id, u.why]), [[ids[2], 'file'], ...ids.slice(6).map(id => [id, 'busy'])]);
  asked = -Infinity; assert.equal(await w.runner.make(CHOICE), true); assert.deepEqual(w.runner.get().film!.notes, []);
});
test('after a stop the next film begins with the clips that are here already', async () => {
  let stops = 1, time = 1_798_000_000_000; const asked: string[] = [], now = () => time += 700, w = world(plenty(), { now, download: async c => { asked.push(c.id); return file(c.id); } });
  w.runner.subscribe(() => { if (stops && asked.length === 5 && w.runner.get().job?.stage === 'scan') { stops--; w.runner.cancel(); } });
  assert.equal(await w.runner.make(CHOICE), false); assert.equal(asked.length, 5); const here = [...asked];
  assert.equal(await w.runner.make(CHOICE), true); const taken = w.runner.get().film!.ready.material.map(m => m.clip!.id); assert.deepEqual(here.filter(id => !taken.includes(id)), []); assert.equal(asked.length, taken.length, 'nothing is fetched twice');
  // What nobody has seen yet still goes before what is here and was shown in a film.
  const few = world(plenty(12), { now }); await few.runner.make(CHOICE); const shown = few.used(); stops = 1; few.runner.subscribe(() => { if (stops && few.runner.get().job?.note.startsWith('Ролик 7')) { stops--; few.runner.cancel(); } });
  assert.equal(await few.runner.make(CHOICE), false); assert.equal(await few.runner.make(CHOICE), true); const next = few.runner.get().film!.ready.material.map(m => m.clip!.id); assert.equal(next.filter(id => !shown.includes(id)).length, 12 - shown.length);
});

test('the list shows another cover as soon as that one is kept', async () => {
  const marks: unknown[] = [], entry = () => w.runner.get().past.at(-1)!, w = world({ one: match('one', 1) }, { cover: async () => [new Blob(['a']), new Blob(['b'])], keepCover: async () => { marks.push(w.runner.get().past.length && entry().covers); } });
  await w.runner.files([file('one')], CHOICE); const before = entry(); assert.equal(await w.runner.recover(), true); assert.deepEqual([marks.length, marks[1]], [2, before.covers], 'not before it is there');
  assert.equal(entry().id, before.id); assert.notEqual(entry().covers, before.covers); assert.equal(readPast(w.disk).at(-1)!.covers, entry().covers); const second = entry().covers; await w.runner.recover(); assert.notEqual(entry().covers, second);
});
test('new clips that did not come down are not reported as no new clips', async () => {
  let dead = false, shown: string[] = []; const w = world(plenty(14), { download: async c => { if (dead && !shown.includes(c.id)) throw new TypeError('Failed to fetch'); return file(c.id); } });
  await w.runner.make(CHOICE); shown = [...w.used()]; dead = true; assert.ok(shown.length <= 10); assert.equal(await w.runner.make(CHOICE), false); assert.equal(await w.runner.make(CHOICE), true);
  assert.match(w.runner.get().film!.notes.join(' '), /^Новые ролики сейчас не скачались, поэтому все ролики тут уже были в прошлых видео\. Порядок и слова другие\./);
});
test('when the new clips run out, the ones used longest ago come back, and it is said', async () => {
  let fetched = 0; const ids = Array.from({ length: 10 }, (_, i) => ID(i + 1)), w = world(Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)])), { download: async c => new File([new Uint8Array(10)], `${c.id}.mp4`, { type: 'video/mp4', lastModified: ++fetched }) });
  await w.runner.make(CHOICE); const first = w.runner.get().film!, used = w.used(), order = first.ready.material.map(m => m.id); assert.deepEqual(first.notes, []);
  assert.equal(await w.runner.make(CHOICE), true); const second = w.runner.get().film!;
  assert.match(second.notes.join(), /^Новых роликов не хватило: \d из \d уже были в прошлых видео\.$/); assert.ok(ids.filter(id => !used.includes(id)).every(id => second.ready.material.some(m => m.clip!.id === id)), 'the new ones are all in it');
  await w.runner.make(CHOICE); const third = w.runner.get().film!; assert.match(third.notes.join(), /Новых роликов в ленте сейчас нет/); assert.notDeepEqual(third.ready.material.map(m => m.id), order);
  assert.equal(new Set(readStock(w.disk).titles).size, 3);
  assert.equal(w.log.filter(l => l.startsWith('scan')).length, ids.length, 'a clip is looked through once, however often it is fetched');
});

test('a broken recording among good ones is left out and named, a shorter video says why', async () => {
  const w = world({ good: match('good', 1), torn: new ScanProblem('damaged'), calm: scan('calm', 60, []) }, { seconds: async f => f.name === 'long.mp4' ? 3000 : 90 });
  assert.equal(await w.runner.files([file('good'), file('torn'), file('long'), file('calm'), file('good')], CHOICE), true);
  const { notes } = w.runner.get().film!;
  assert.equal(notes.length, 3, notes.join(' ')); assert.match(notes[0], /«torn\.mp4».*повреждён/); assert.match(notes[1], /«long\.mp4» длиннее 40 минут/); assert.match(notes[2], /Записи короткие, поэтому видео вышло на 2:\d\d, а не на 10 минут/);
  assert.equal(w.log.filter(l => l.startsWith('scan')).length, 3, 'a file given twice is looked through once, a long one not at all');
  const bad = world({ torn: new ScanProblem('damaged'), old: new ScanProblem('codec', 'hevc') });
  assert.equal(await bad.runner.files([file('torn'), file('old')], CHOICE), false); assert.match(bad.runner.get().problem!.text, /«torn\.mp4»/); assert.equal(bad.runner.get().film, null);
  const many = world(Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`m${i}`, match(`m${i}`, i)])));
  await many.runner.files(Array.from({ length: 18 }, (_, i) => file(`m${i}`)), CHOICE); assert.match(many.runner.get().film!.notes[0], /первые 16/);
});

test('when no video comes out, every recording that was left out is named with its reason', async () => {
  const hevc = () => new ScanProblem('codec', 'hevc'), torn = () => new ScanProblem('damaged'), refusal = async (found: Record<string, Scan | ScanProblem>, names = Object.keys(found)) => { const w = world(found, { seconds: async f => f.name === 'long.mp4' ? 3000 : 90 }); assert.equal(await w.runner.files(names.map(n => file(n)), CHOICE), false); return w.runner.get().problem!.text; };
  // The whole match was there, in the wrong format. Told only about the short clip, the person looks for the fault in the wrong file.
  assert.equal(await refusal({ clip: scan('clip', 30, [10]), match: hevc(), torn: torn() }), 'В записи «clip.mp4» меньше 45 секунд игры. Возьми запись целой катки. Пропустил запись «match.mp4»: Браузер не читает видео в формате HEVC. Пересохрани ролик в H.264 (обычный MP4) или выбери другой. Пропустил запись «torn.mp4»: Файл повреждён или скачался не полностью. Попробуй ещё раз или выбери другой ролик.');
  assert.match(await refusal({ torn: torn(), long: scan('long', 100, []), old: hevc() }), /^«torn\.mp4»: Файл повреждён.* «long\.mp4» длиннее 40 минут\..* «old\.mp4»: Браузер не читает видео в формате HEVC/);
  // A folder full of one wrong format: every name, but the reason once, or it would not fit on the page.
  const folder = await refusal(Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`m${i}`, hevc()])));
  assert.ok(folder.startsWith(`${Array.from({ length: 16 }, (_, i) => `«m${i}.mp4»`).join(', ')}: Браузер не читает`), folder); assert.equal(folder.split('Браузер не читает').length, 2); assert.match(folder, /взял первые 16/);
  assert.match(await refusal({ clip: scan('clip', 30, [10]), a: torn(), b: torn() }), /Пропустил записи «a\.mp4», «b\.mp4»: Файл повреждён/);
  assert.equal(await refusal({ torn: torn() }), '«torn.mp4»: Файл повреждён или скачался не полностью. Попробуй ещё раз или выбери другой ролик.', 'one file alone needs no more words');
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
  const [{ trims, marks, covers }] = w.projects, two = sourceKey(file('two'));
  assert.deepEqual([trims, marks, covers], [{ [two]: .163 }, { [two]: stays }, undefined]);
});

test('a recording that shows nothing ends with advice and without a voice', async () => {
  const w = world({ calm: scan('calm', 30, []) });
  assert.equal(await w.runner.files([file('calm')], CHOICE), false);
  assert.equal(w.runner.get().problem!.kind, 'fights'); assert.match(w.runner.get().problem!.text, /45 секунд/); assert.ok(!w.log.some(l => l.startsWith('speak')));
});

test('without a voice it offers to go on without a narrator and keeps what is done', async () => {
  const w = world({ one: match('one', 1), two: match('two', 2) }, { speak: async () => { throw new Error('Не удалось загрузить голос: HTTP 404.'); } });
  assert.equal(await w.runner.files([file('one'), file('two')], CHOICE), false);
  const { problem } = w.runner.get(); assert.equal(problem!.kind, 'voice'); assert.deepEqual(problem!.offers, ['retry', 'silent']); assert.match(problem!.text, /HTTP 404/);
  assert.equal(await w.runner.silent(), true);
  const film = w.runner.get().film!;
  assert.equal(w.log.filter(l => l.startsWith('scan')).length, 2, 'nothing is looked through again'); assert.deepEqual([film.project.narration, film.subtitles, film.outline.lines], [[], '', []]); assert.doesNotMatch(film.description, /синтезирован/);
});

test('a second try goes on where the first one broke', async () => {
  let fails = 1;
  const w = world({ one: match('one', 1), two: match('two', 2) }, { verify: async () => { if (fails-- > 0) throw new Error('Готовый файл не прошёл проверку: в нём нет звука.'); } });
  assert.equal(await w.runner.files([file('one'), file('two')], CHOICE), false);
  assert.deepEqual([w.runner.get().problem!.kind, w.runner.get().problem!.offers, w.runner.get().film], ['render', ['retry'], null]); assert.equal(w.runner.get().past.length, 0, 'an unchecked file is never given away');
  const before = w.log.length; assert.equal(await w.runner.retry(), true);
  assert.deepEqual(w.log.slice(before).map(l => l.split(' ')[0]), ['render']); assert.ok(w.runner.get().film);
});

test('the finished video stays until the changed one has passed its check, and a second try keeps its cover and its place in the list', async () => {
  let bad = false; const gone: Blob[] = [], cover = new Blob(['chosen']), w = world({ one: match('one', 1), two: match('two', 2) }, { cover: async () => [new Blob(['drawn']), cover], letGo: f => { gone.push(f); }, verify: async () => { if (bad) throw new Error('Готовый файл не прошёл проверку: в нём нет звука.'); } });
  await w.runner.files([file('one'), file('two')], CHOICE); await w.runner.recover(); const first = w.runner.get().film!; assert.equal(first.cover!.blob, cover);
  bad = true; w.revoked.length = 0; assert.equal(await w.runner.again(first.outline.lines), false); assert.equal(w.runner.get().film, first); assert.deepEqual(w.revoked, []); assert.ok(gone.length === 1 && gone[0] !== first.file, 'only the file that failed goes');
  bad = false; assert.equal(await w.runner.retry(), true); const { film, past } = w.runner.get(); assert.equal(film!.cover!.blob, cover); assert.deepEqual(past.map(p => p.id), [film!.id]); assert.deepEqual(w.revoked.sort(), [first.url, first.cover!.url].sort()); assert.equal(gone[1], first.file);
});
test('changed words are spoken anew, the others are not, and the old file is let go', async () => {
  const said: Line[][] = [], w = world({ one: match('one', 1), two: match('two', 2) }, { speak: async lines => { said.push([...lines]); return lines.filter(l => l.spoken).map(l => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * 1000)) })); } });
  await w.runner.files([file('one'), file('two')], CHOICE);
  const first = w.runner.get().film!, lines = first.outline.lines.map((l, i) => i === 1 ? { ...l, spoken: 'Прив+ет, это мой текст.', shown: 'Привет, это мой текст.' } : i === 2 ? { ...l, spoken: '', shown: '' } : l), before = said.length;
  assert.equal(await w.runner.again(lines), true);
  const film = w.runner.get().film!;
  assert.deepEqual(said.slice(before).flat().filter(l => l.spoken).map(l => l.spoken), ['Прив+ет, это мой текст.']); assert.equal(w.log.filter(l => l.startsWith('scan')).length, 2);
  assert.match(film.subtitles, /Привет, это мой текст\./); assert.ok(film.unspoken.includes(lines[2].id)); assert.equal(film.title, first.title); assert.notEqual(film.id, first.id);
  assert.deepEqual(w.revoked, [first.url]); assert.deepEqual(w.runner.get().past.map(p => p.id), [film.id], 'the same video is remembered once');
});

test('the shots of a stretch are looked for once, and a changed video reads only what is new in it', async () => {
  const asked: { name: string; pieces: { start: number; end: number }[] }[][] = [], given: RenderFiles[] = [], w = world({ one: match('one', 1), two: match('two', 2) }, {
    watch: async jobs => { asked.push(jobs.map(j => ({ name: j.file.name, pieces: j.pieces.map(({ start, end }) => ({ start, end })) }))); return jobs.map(j => j.pieces.map(p => firing(p.start, p.end))); },
    render: async (project, files) => { given.push(files); return { file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }; },
  });
  await w.runner.files([file('one'), file('two')], CHOICE);
  const first = w.runner.get().film!; assert.deepEqual(asked.map(a => a.map(j => j.name)), [['one.mp4'], ['two.mp4']]); assert.equal(first.shots!.by, 'counter'); assert.ok(first.shots!.count > 60, `${first.shots!.count}`);
  for (const s of first.project.shots) if (s.hold === undefined && s.sound > 0) assert.ok(given[0].fire!.seen.get(s.sourceId)!.some(p => p.start <= s.from && p.end > s.from));
  // Only the words are other ones: the same pictures, nothing to read.
  await w.runner.again(first.outline.lines.map(l => ({ ...l }))); assert.equal(asked.length, 2); assert.deepEqual(w.runner.get().film!.shots, first.shots);
  // A few longer phrases want more of the pictures.
  await w.runner.again(first.outline.lines.map((l, i) => l.spoken && i % 6 === 3 ? { ...l, spoken: `${l.spoken} ${l.spoken}`, shown: `${l.shown} ${l.shown}` } : l));
  const read = (list: typeof asked) => list.flat().flatMap(j => j.pieces).reduce((n, p) => n + p.end - p.start, 0); assert.ok(read(asked.slice(2)) < read(asked.slice(0, 2)) / 2, `${read(asked.slice(2))} after ${read(asked.slice(0, 2))}`);
  // What was read twice at a border counts once.
  for (const parts of given.at(-1)!.fire!.seen.values()) parts.forEach((p, i) => assert.ok(!i || p.start >= parts[i - 1].end - 1e-9));
});

test('another tune or game sound can be put into the finished video, and nothing is looked for or spoken again', async () => {
  const songs: (string | undefined)[] = [], shots: boolean[] = [], w = world({ one: match('one', 1), two: match('two', 2) }, { tune: async id => ({ id, file: file(id) }), render: async (p, files) => { songs.push(files.music?.name); shots.push(!!files.fire); return { file: new Blob(['mp4']), seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }; } });
  await w.runner.files([file('one'), file('two')], { ...CHOICE, music: 'old' }); const first = w.runner.get().film!, { lines } = first.outline, before = w.log.length;
  await w.runner.again(lines, { ...CHOICE, narrator: false, music: 'new' }); const film = w.runner.get().film!;
  assert.deepEqual([film.ready.choice.music, film.ready.choice.narrator], ['new', true]); assert.deepEqual(film.project, first.project, 'the picture and the words stay'); assert.deepEqual(film.shots, first.shots);
  await w.runner.again(lines, { music: null, recorded: true }); assert.equal(w.runner.get().film!.project.music, null); assert.equal(w.runner.get().film!.shots, null);
  await w.runner.again(lines, { music: 'old' }); assert.deepEqual(w.runner.get().film!.project, first.project); assert.deepEqual(w.runner.get().film!.shots, first.shots);
  // Without a word about the sound it stays as it is.
  await w.runner.again(lines); assert.deepEqual(songs, ['old.mp4', 'new.mp4', undefined, 'old.mp4', 'old.mp4']); assert.deepEqual(shots, [true, true, false, true, true]); assert.deepEqual(w.log.slice(before).filter(l => l !== 'verify'), []);
});

test('with the sound of the recordings no clean shots are laid over it, only the words know about them', async () => {
  let fire: unknown = 1; const w = world({ one: match('one', 1), two: match('two', 2) }, { render: async (p, files) => { fire = files.fire; return { file: new Blob(['mp4']), seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }; } });
  assert.equal(await w.runner.files([file('one'), file('two')], { ...CHOICE, recorded: true }), true);
  assert.equal(w.log.filter(l => l.startsWith('watch')).length, 2); assert.equal(fire, undefined); assert.equal(w.runner.get().film!.shots, null); assert.ok(!w.runner.get().film!.notes.some(n => /ыстрел/.test(n)));
});

test('it is said which recording stays without shots, and one that could not be read is tried again', async () => {
  let broken = true; const reads: string[][] = [], sounds: boolean[] = [], w = world({ one: match('one', 1), two: match('two', 2) }, {
    watch: async jobs => { reads.push(jobs.map(j => j.file.name)); return jobs.map(j => broken && j.file.name === 'two.mp4' ? null : j.pieces.map(p => firing(p.start, p.end))); },
    render: async (p, files) => { sounds.push(!!files.fire!.loud); return { file: new Blob(['mp4']), seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }; } });
  await w.runner.files([file('one'), file('two')], CHOICE); assert.ok(w.runner.get().film!.notes.includes('В записи «two.mp4» выстрелы не нашлись, её бои идут без стрельбы.'));
  broken = false; await w.runner.again(w.runner.get().film!.outline.lines); assert.deepEqual(reads, [['one.mp4'], ['two.mp4'], ['two.mp4'], ['two.mp4']]); assert.ok(!w.runner.get().film!.notes.some(n => /ыстрел/.test(n)));
  const blind = world({ one: match('one', 1), two: match('two', 2) }, { watch: async jobs => jobs.map(j => j.pieces.map(() => ({ from: null, bursts: [], weapon: null }))), render: async (p, files) => { sounds.push(!!files.fire!.loud); return { file: new Blob(['mp4']), seconds: lengthOf(p), width: p.width, height: p.height, fps: p.fps }; } });
  await blind.runner.files([file('one'), file('two')], CHOICE); assert.deepEqual(blind.runner.get().film!.shots, { count: 0, by: 'none' }); assert.match(blind.runner.get().film!.notes.join(), /Выстрелы не нашлись.*«Как в записи»/); assert.deepEqual(sounds, [false, false, true], 'the loudness is only asked when nothing was seen');
});

test('stopping works in every stage, and a late answer changes nothing', async () => {
  const a = ID(1), hang = { search: { library: never }, download: { download: (_c: Clip, s: AbortSignal) => never(s) }, scan: { scan: (_f: File, _i: string, s: AbortSignal) => never(s) }, voice: { speak: (_l: readonly Line[], s: AbortSignal) => never(s) }, shots: { watch: (_j: unknown, s: AbortSignal) => never(s) }, render: { render: (_p: YouTubeProject, _f: unknown, { signal }: { signal: AbortSignal }) => never(signal) }, check: { verify: (_b: Blob, _w: unknown, s: AbortSignal) => never(s) } } as unknown as Record<Stage, Partial<Deps>>;
  for (const [stage, change] of Object.entries(hang)) {
    const w = world({ [a]: match(a, 1), [ID(2)]: match(ID(2), 2), [ID(3)]: match(ID(3), 3) }, change), work = w.runner.make(CHOICE);
    for (let i = 0; i < 400 && w.runner.get().job?.stage !== stage; i++) await new Promise(r => setTimeout(r, 2));
    await new Promise(r => setTimeout(r, 5));
    assert.equal(w.runner.get().job?.stage, stage); w.runner.cancel();
    assert.equal(await work, false, stage); assert.deepEqual([w.runner.get().job, w.runner.get().problem, w.runner.get().notice, w.runner.get().film], [null, null, 'Остановлено.', null], stage); assert.deepEqual(w.used(), []);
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
  const song = 'sound-' + 'b'.repeat(64), w = world({ one: match('one', 1) }, { tune: async () => { throw new Error('gone'); } });
  await w.runner.files([file('one')], { ...CHOICE, music: song }); assert.equal(w.runner.get().problem!.kind, 'music'); assert.deepEqual(w.log, []);
  const old = world({ one: match('one', 1) }, { trouble: async () => 'Этот браузер не умеет записывать звук.' });
  await old.runner.files([file('one')], CHOICE); assert.equal(old.runner.get().problem!.kind, 'codec'); assert.ok(!old.log.some(l => /speak|render/.test(l)));
  // The answer comes late, the first recording is already being looked through: that is given up, and its last word changes nothing.
  let given: AbortSignal | undefined; const late = world({ one: match('one', 1) }, { trouble: () => new Promise(done => setTimeout(done, 20, 'Этот браузер не умеет записывать звук.')), scan: (_f, _i, signal, progress) => { given = signal; signal.addEventListener('abort', () => progress(.5)); return never(signal); } });
  assert.equal(await late.runner.files([file('one')], CHOICE), false); await new Promise(done => setTimeout(done, 5)); assert.deepEqual([late.runner.get().problem!.kind, late.runner.get().job, given!.aborted], ['codec', null, true]);
  const lively = world({ one: match('one', 1), two: match('two', 2) }); await lively.runner.files([file('one'), file('two')], { ...CHOICE, music: song, quality: 'light' });
  assert.ok(lively.projects[0].music); assert.deepEqual([lively.projects[0].width, lively.projects[0].fps], [1280, 30]);
});

test('a chosen tune that does not come for want of a connection is waited for, and a change of the film is tried again as a change', async () => {
  let lost = 0; const song = 'site-hard-mode', tune = async (id: string) => { if (lost-- > 0) throw [new DOMException('signal timed out', 'TimeoutError'), new TypeError('Failed to fetch'), new DOMException('The user aborted a request.', 'AbortError')][lost]; return { id, file: file('song') }; }, w = world(plenty(), { tune });
  lost = 3; assert.equal(await w.runner.make({ ...CHOICE, music: song }, 2), true); assert.equal(w.runner.get().notice, 'Готово: 2 видео.'); assert.equal(w.log.filter(l => l === 'pause').length, 3); assert.ok(w.projects.every(p => p.music));
  const { lines } = w.runner.get().film!.outline, before = w.log.length, { title } = w.runner.get().film!; lost = 1;
  assert.equal(await w.runner.again(lines, { music: 'site-tension' }), false); assert.deepEqual([w.runner.get().problem!.kind, w.runner.get().problem!.offers, w.runner.get().film!.title], ['offline', ['retry'], title]); assert.match(w.runner.get().problem!.text, /^Мелодия не загрузилась\. Проверь интернет/);
  assert.equal(await w.runner.retry(), true); assert.equal(w.runner.get().film!.ready.choice.music, 'site-tension'); assert.deepEqual(w.log.slice(before).map(l => l.split(' ')[0]), ['render', 'verify']);
});

test('a film says when the tune of the site did not come and one of the person, or none, stands in for it', async () => {
  const own = 'sound-' + 'c'.repeat(64), coming = ['site-tension', own, null], auto: Choice = { ...CHOICE, music: 'auto' }, both = [file('one'), file('two')];
  const w = world({ one: match('one', 1), two: match('two', 2) }, { tune: async wish => { const id = wish === 'auto' ? coming.shift() : wish; return id ? { id, file: file('song') } : null; } }), said = () => w.runner.get().film!.notes.filter(n => /елоди/.test(n));
  await w.runner.files(both, auto); assert.ok(w.projects[0].music); assert.deepEqual(said(), []);
  await w.runner.files(both, auto); assert.ok(w.projects[1].music); assert.equal(said().length, 1); assert.match(said()[0], /^Мелодия с сайта не загрузилась, поэтому играет твоя\. /);
  // Other words leave the tune as it is, so the note stays. A tune that was chosen takes it away.
  const { lines } = w.runner.get().film!.outline; await w.runner.again(lines); assert.equal(said().length, 1); await w.runner.again(lines, { music: own }); assert.deepEqual(said(), []);
  await w.runner.files(both, auto); assert.equal(w.projects[4].music, null); assert.deepEqual(said(), ['Мелодия с сайта не загрузилась, поэтому видео вышло без музыки.']);
  await w.runner.files(both, CHOICE); assert.deepEqual(said(), [], 'a film without music was wanted');
});

test('a browser that remembers nothing but the number of its film makes another one for every number', async () => {
  const found = plenty(), known = async () => new Map(Object.entries(found).map(([id, s]) => [id, { ...(s as Scan), score: 5 }])) as never, rows: string[][] = [];
  for (const films of [3, 4, 5, 6]) {
    const w = world(found, { known, stock: () => ({ clips: new Map(), titles: [], films, voice: { pace: 1, seconds: new Map() } }) }); assert.equal(await w.runner.make(CHOICE), true);
    const film = w.runner.get().film!; rows.push(film.ready.material.map(m => m.id)); assert.ok(!film.notes.some(n => /уже были/.test(n)), 'nobody knows what was in the others');
  }
  rows.slice(1).forEach((r, i) => { assert.notEqual(r[0], rows[i][0], 'another beginning'); assert.notDeepEqual(r, rows[i]); });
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
  assert.equal(await busy.runner.make(CHOICE), false); busy.runner.cancel(); assert.equal(await first, false);
});

test('the finished file has to keep what the plan promised', () => {
  const wanted = { seconds: 100, width: 1280, height: 720, fps: 30 }, good = { seconds: 100, width: 1280, height: 720, sound: 100.02, first: 0, last: 99.97 };
  assert.equal(filmFault(wanted, good), null);
  for (const [change, why] of [[{ seconds: 91 }, /длится 91\.0/], [{ width: 640 }, /размер/], [{ sound: 0 }, /нет звука/], [{ sound: 40 }, /звук длится/], [{ first: null }, /первый кадр/], [{ last: null }, /последний кадр/], [{ last: 80 }, /последний кадр/]] as const) assert.match(filmFault(wanted, { ...good, ...change })!, why);
});

test('frames follow the recordings, and the look for names is spread over the fights', () => {
  const material = [{ id: 'a', scan: { fps: 60 } }, { id: 'b', scan: { fps: 30 } }] as unknown as Material[], shot = (sourceId: string, to: number) => ({ sourceId, from: 0, to, speed: 1 }), project = (a: number, b: number) => ({ fps: 30, shots: [shot('a', a), shot('b', b)] }) as unknown as YouTubeProject;
  assert.equal(shaped(project(10, 5), 'best', material).fps, 60); assert.equal(shaped(project(5, 10), 'best', material).fps, 30); assert.deepEqual([shaped(project(10, 0), 'light', material).height, shaped(project(10, 0), 'light', material).fps], [720, 30]);
  const pieces = lookedAt(scan('a', 300, Array.from({ length: 20 }, (_, i) => 10 + i * 14))); assert.equal(pieces.length, 6); assert.deepEqual([pieces[0].end, pieces[5].end], [10, 276]); assert.ok(pieces.every(p => p.end - p.start === 3.5));
  assert.deepEqual(lookedAt(scan('a', 60, [])), []); assert.equal(lookedAt(scan('a', 60, [20], { shots: [{ start: 19.5, end: 60 }] })).length, 0, 'the recording was cut right before');
});

test('the last choice and the last videos survive a restart, damaged notes do not break anything', () => {
  const data = new Map<string, string>(), disk = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } }, song = 'sound-' + 'c'.repeat(64), key = 'hitori-cut:youtube-choice:v2';
  assert.deepEqual(readChoice(disk), { narrator: true, music: 'auto', quality: 'best' });
  for (const music of [null, song, 'site-ural', 'auto']) { writeChoice({ ...CHOICE, music, quality: 'light' }, disk); assert.deepEqual(readChoice(disk), { narrator: true, music, quality: 'light' }); }
  // Only a clear wish keeps the sound of the recordings.
  writeChoice({ ...CHOICE, recorded: true }, disk); assert.deepEqual(readChoice(disk), { ...CHOICE, recorded: true }); data.set(key, '{"music":"../x","quality":"huge","recorded":"yes"}'); assert.deepEqual(readChoice(disk), { narrator: true, music: 'auto', quality: 'best' });
  for (const k of [key, 'hitori-cut:youtube-films:v1', 'hitori-cut:youtube-stock:v1']) data.set(k, '{"clips":77,"music":"../x"'); assert.deepEqual([readChoice(disk).music, readPast(disk), readStock(disk).films, readStock(disk).clips.size], ['auto', [], 0, 0]);
  const film = (n: number) => ({ id: `f${n}`, at: n, title: 't', name: 'n.mp4', seconds: 60, description: 'd', chapters: '', subtitles: '', folder: `Готовое/${n}` }); writePast(Array.from({ length: 16 }, (_, i) => film(i + 1)), disk); assert.deepEqual(readPast(disk).map(f => f.at), Array.from({ length: 12 }, (_, i) => i + 5)); assert.equal(readPast(disk)[0].folder, 'Готовое/5');
  addAside('a', disk); addAside('b', disk); addAside('a', disk); assert.deepEqual([...readAside(disk)], ['b', 'a']); data.set('hitori-cut:youtube-aside:v1', '{"a":1}'); assert.equal(readAside(disk).size, 0);
  writePast([film(1)], { getItem: () => null, setItem: () => { throw new Error('quota'); } });
});

test('what films were made of is remembered with the time, the titles and the length of every spoken line', () => {
  const data = new Map<string, string>(), disk = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  let stock = withFilm(withFilm(readStock(disk), { clips: ['a', 'b'], title: 'Первое', at: 10 }), { clips: ['c', 'a'], title: 'Второе', at: 20 }); stock = withVoice(stock, Array.from({ length: 10 }, (_, i) => ({ id: `kill-${i}`, seconds: 2.2, guess: 2 })));
  writeStock(stock, disk); const read = readStock(disk);
  assert.deepEqual([[...read.clips], read.titles, read.films], [[['b', 10], ['c', 20], ['a', 20]], ['Первое', 'Второе'], 2]); assert.deepEqual([read.voice.pace, read.voice.seconds!.get('kill-3'), read.voice.seconds!.size], [1.1, 2.2, 10]);
  assert.equal(withVoice(read, []), read); assert.equal(withVoice(read, [{ id: 'x', seconds: 9, guess: 1 }]).voice.pace, 1.1, 'one line says nothing about the voice');
});

/** Clips for many films. */
const plenty = (n = 40) => Object.fromEntries(Array.from({ length: n }, (_, i) => [ID(i + 1), match(ID(i + 1), i + 1)]));

test('several films are made one after another, each of other clips, and the page can say which one it is', async () => {
  const w = world(plenty()), seen: string[] = [], made: string[] = []; w.runner.subscribe(() => { const { chain, film } = w.runner.get(); if (chain) { const now = `${chain.number}/${chain.of}`; if (seen.at(-1) !== now) seen.push(now); } if (film && made.at(-1) !== film.title) made.push(film.title); });
  const work = w.runner.make(CHOICE, 3); assert.equal(await w.runner.make(CHOICE), false, 'never two at a time'); assert.equal(await w.runner.files([file('x')], CHOICE), false); assert.equal(await work, true);
  assert.deepEqual(seen, ['1/3', '2/3', '3/3']); assert.equal(new Set(made).size, 3); assert.deepEqual([w.runner.get().chain, w.runner.get().job, w.runner.get().notice, w.runner.get().past.length], [null, null, 'Готово: 3 видео.', 3]);
  assert.equal(new Set(w.used()).size, w.used().length); assert.ok(w.used().length >= 21); assert.equal(readStock(w.disk).films, 3);
});

test('a film that fails is tried again and then replaced, three in a row end the chain with the reason', async () => {
  let fails = 2; const w = world(plenty(), { render: async project => { if (fails-- > 0) throw new Error('Видеокарта отвалилась.'); return { file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }; } });
  assert.equal(await w.runner.make(CHOICE, 2), true); assert.equal(w.runner.get().past.length, 2); assert.equal(w.runner.get().problem, null); assert.equal(w.log.filter(l => l === 'pause').length, 2);
  const empty = world({ [ID(1)]: match(ID(1), 1) }); assert.equal(await empty.runner.make(CHOICE, 0), false); assert.deepEqual([empty.runner.get().chain, empty.runner.get().problem!.kind, empty.log.includes('pause')], [null, 'empty', false], 'nothing would change with another try');
  const broken = world(plenty(), { render: async () => { throw new Error('Видеокарта отвалилась.'); } });
  assert.equal(await broken.runner.make(CHOICE, 0), false); assert.deepEqual([broken.runner.get().chain, broken.runner.get().job], [null, null]); assert.match(broken.runner.get().problem!.text, /^Три раза подряд не вышло, поэтому остановил\. Видеокарта отвалилась\.$/);
});

test('an endless chain is stopped by one press, and what is finished stays', async () => {
  const w = world(plenty()); let films = 0; w.runner.subscribe(() => { const { chain } = w.runner.get(); if (chain && chain.made === 2 && w.runner.get().job?.stage === 'scan') w.runner.cancel(); films = Math.max(films, chain?.made ?? 0); });
  assert.equal(await w.runner.make(CHOICE, 0), true); assert.equal(films, 2); assert.deepEqual([w.runner.get().chain, w.runner.get().job, w.runner.get().notice, w.runner.get().past.length], [null, null, 'Остановлено. Готово: 2 видео.', 2]);
});

test('a stop while the finished film is put away is answered at once: this one is kept, and no other follows', async () => {
  for (const late of [false, true]) {
    let drawn = () => {}, put: (() => void) | undefined; const w = world(plenty(), { cover: () => new Promise(r => { drawn = () => r([new Blob(['jpeg'])]); }), archive: () => new Promise(r => { put = () => r({ id: 'x' }); }) }), work = w.runner.make(CHOICE, 3);
    const until = async (there: () => unknown) => { for (let i = 0; i < 1000 && !there(); i++) await new Promise(r => setTimeout(r, 2)); }, note = () => w.runner.get().job!.note;
    // While the cover is drawn, which may take minutes, or a little later.
    await until(() => w.runner.get().job?.saving); if (late) { drawn(); await until(() => put); }
    assert.equal(note(), late ? 'Видео готово, сохраняю' : 'Видео готово, рисую обложку'); w.runner.cancel(); assert.equal(note(), 'Видео готово, сохраню его и остановлюсь'); assert.equal(w.runner.get().chain, null, 'nothing is left to stop');
    drawn(); await until(() => put); assert.equal(note(), 'Видео готово, сохраню его и остановлюсь', 'the answer stays until the end');
    put!(); assert.equal(await work, true); const { chain, job, notice, past, film } = w.runner.get(); assert.deepEqual([chain, job, notice, past.length, film!.saved], [null, null, 'Остановлено. Готово: 1 видео.', 1, true]);
  }
});

test('every film gets a folder with four files, and only the newest copies stay in the browser', async () => {
  const saved: { inside: string; names: string[] }[] = [], dropped: string[] = [], covers: string[] = [];
  const w = world(plenty(60), { cover: async ({ title, recordings, seed }) => { assert.ok(recordings.size); covers.push(`${title} ${seed}`); return [new Blob(['jpeg'])]; }, save: async (files, inside) => { saved.push({ inside, names: files.map(f => f.name) }); return `Готовое/${inside}`; }, drop: async id => { dropped.push(id); } });
  assert.equal(await w.runner.make(CHOICE, 5), true); const { film, past } = w.runner.get();
  assert.equal(saved.length, 5); assert.equal(new Set(saved.map(s => s.inside)).size, 5); for (const { inside, names } of saved) assert.deepEqual(names, [`${inside}.mp4`, 'Обложка.jpg', 'Название, описание, теги.txt', 'Субтитры.srt']);
  assert.deepEqual([dropped.length, past.filter(p => p.video).length, past.every(p => p.folder)], [5 - COPIES, COPIES, true]); assert.equal(film!.folder, `Готовое/${saved[4].inside}`); assert.ok(film!.cover);
  // Another cover is drawn from another seed, the file of the old one is let go.
  const old = film!.cover!.url; assert.equal(await w.runner.recover(), true); assert.notEqual(w.runner.get().film!.cover!.url, old); assert.ok(w.revoked.includes(old)); assert.equal(new Set(covers).size, 6);
});

test('a cover that fails and a folder that is gone do not cost the film', async () => {
  const w = world(plenty(), { cover: async () => { throw new Error('Нет видеокарты.'); }, save: async () => { throw new Error('Папка исчезла.'); } });
  assert.equal(await w.runner.make(CHOICE), true); const film = w.runner.get().film!; assert.deepEqual([film.cover, film.coverProblem, film.folderProblem, film.saved], [undefined, 'Нет видеокарты.', 'Папка исчезла.', true]);
  assert.equal(await w.runner.recover(), false); assert.deepEqual([w.runner.get().film!.drawing, w.runner.get().film!.coverProblem], [false, 'Нет видеокарты.']);
  // Without a copy anywhere the next film would wipe out this one.
  const full = world(plenty(), { archive: async () => { throw new Error('Архив заполнен.'); } }); assert.equal(await full.runner.make(CHOICE, 3), true); assert.deepEqual([full.runner.get().problem!.kind, full.runner.get().past.length], ['room', 1]); assert.match(full.runner.get().problem!.text, /Архив заполнен/); assert.ok(full.runner.get().film);
});

test('the files of a film carry its title, and the text opens in any editor', async () => {
  const files = filesOf({ title: 'Я тут БОГ | Метро Рояль', file: new Blob(['mp4']), covers: [], description: 'Описание', tags: 'метро', subtitles: '' }); assert.deepEqual(files.map(f => f.name), ['Я тут БОГ.mp4', 'Название, описание, теги.txt']);
  const text = Buffer.from(await files[1].blob.arrayBuffer()).toString('utf8'); assert.ok(text.startsWith('\ufeff')); assert.match(text, /Я тут БОГ \| Метро Рояль/); assert.match(text, /Описание/); assert.match(text, /метро/);
});

test('a chain whose decoder hangs lets go of the button after a stop', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Every timer of the page runs at once except the eight seconds after a stop.
  const w = world(plenty(), { scan: () => new Promise(() => {}) }), tick = async () => { for (let i = 0; i < 40; i++) { await Promise.resolve(); t.mock.timers.tick(0); } };
  const work = w.runner.make(CHOICE, 0); for (let i = 0; i < 20 && w.runner.get().job?.stage !== 'scan'; i++) await tick();
  assert.equal(w.runner.get().job?.stage, 'scan'); w.runner.cancel(); t.mock.timers.tick(8001); await tick();
  assert.deepEqual([w.runner.get().job, w.runner.get().chain, w.runner.get().notice], [null, null, 'Остановлено.']); assert.equal(await work, false, 'whoever began it hears that it is over');
  const next = w.runner.make(CHOICE, 1); assert.ok(w.runner.get().job, 'the next press works'); w.runner.cancel(); t.mock.timers.tick(8001); assert.equal(await next, false);
});
test('after a stopped job that hangs the big button works again, and nothing is offered later', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); let held = 0; const runs: number[] = [];
  const w = world(plenty(), { scan: () => new Promise(() => {}) }), tick = async () => { for (let i = 0; i < 40; i++) { await Promise.resolve(); t.mock.timers.tick(0); } }, store = { ...w.disk, removeItem: (key: string) => w.disk.setItem(key, 'null') };
  const page = createEndurance({ store, now: () => 1, run: ({ of }) => { runs.push(of); return w.runner.make(CHOICE, of as 0 | 1); }, made: () => null, subscribe: (_kind, listener) => w.runner.subscribe(listener), claim: async () => { held++; return () => { held--; }; }, elsewhere: async () => false, busy: () => false, folder: async () => null, allow: async () => true, every: () => () => {} });
  for (const of of [0, 1]) {
    const work = page.start({ kind: 'film', of }); for (let i = 0; i < 20 && w.runner.get().job?.stage !== 'scan'; i++) await tick(); assert.deepEqual([w.runner.get().job?.stage, readWish(store, 1)?.of, held], ['scan', of, 1]);
    w.runner.cancel(); t.mock.timers.tick(8001); await work; assert.deepEqual([readWish(store, 1), held, page.get().doing], [null, 0, null]);
  }
  assert.deepEqual(runs, [0, 1]);
});

test('a decoder that hangs keeps neither the screen on nor the other tabs waiting after a stop', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); let lit = 0, held = 0;
  const w = world(plenty(), { scan: () => new Promise(() => {}), awake: () => { lit++; return () => { lit--; }; }, claim: async () => { held++; return () => { held--; }; } }), tick = async () => { for (let i = 0; i < 40; i++) { await Promise.resolve(); t.mock.timers.tick(0); } };
  for (const many of [0, 1] as const) { const work = w.runner.make(CHOICE, many); for (let i = 0; i < 20 && w.runner.get().job?.stage !== 'scan'; i++) await tick(); assert.ok(lit > 0 && held === 1); w.runner.cancel(); t.mock.timers.tick(8001); await tick(); assert.deepEqual([lit, held], [0, 0]); assert.equal(await work, false); }
});
test('the share of the work begins anew after a match of the feed that was no use', async () => {
  const whole = ID(77), ids = Array.from({ length: 10 }, (_, i) => ID(i + 1)), shares: number[] = [], w = world({ [whole]: scan(whole, 960, []), ...Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)])) }, { library: async () => ids.map(id => clip(id)), matches: async () => [clip(whole, { duration: 960 })] });
  w.runner.subscribe(() => { const { job } = w.runner.get(); if (job?.progress != null && job.note.startsWith('Ролик')) shares.push(job.progress); });
  assert.equal(await w.runner.make(CHOICE), true); assert.ok(shares[0] < .1, `${shares[0]}`); assert.ok(shares.every((s, i) => !i || s >= shares[i - 1])); assert.ok(shares.at(-1)! > .8);
});
test('a film that another tab has made since stays in the list', async () => {
  const film = (id: string, at: number) => ({ id, at, title: id, name: `${id}.mp4`, seconds: 700, description: 'текст', chapters: '', subtitles: '' }), w = world({ one: match('one', 1), two: match('two', 2) }); writePast([film('before', 5)], w.disk);
  const here = createFilmRunner({ ...w.deps }); writePast([film('before', 5), film('elsewhere', 9)], w.disk);
  await here.files([file('one'), file('two')], CHOICE); const mine = here.get().film!.id; assert.deepEqual(readPast(w.disk).map(p => p.id), ['before', 'elsewhere', mine]); assert.deepEqual(here.get().past.map(p => p.id), ['before', 'elsewhere', mine]);
  // What another tab has taken out of the list does not come back, and without a storage the list still grows.
  writePast(readPast(w.disk).filter(p => p.id !== 'before'), w.disk); await here.again(here.get().film!.outline.lines); assert.deepEqual(readPast(w.disk).map(p => p.id), ['elsewhere', here.get().film!.id]);
  const mute = createFilmRunner({ ...w.deps, readPast: () => [], writePast: () => {} }); await mute.files([file('one'), file('two')], CHOICE); await mute.files([file('one'), file('two')], CHOICE); assert.equal(mute.get().past.length, 2);
});
test('a night without a connection does not end a chain, a connection that never comes back does', async () => {
  let lost = 5; const pauses: number[] = [], clips = plenty(), library = async () => { if (lost-- > 0) throw new TypeError('network'); return Object.keys(clips).map(id => clip(id)); };
  const w = world(clips, { library, pause: async ms => { pauses.push(ms); } });
  assert.equal(await w.runner.make(CHOICE, 2), true); assert.equal(w.runner.get().past.length, 2); assert.equal(pauses.length, 5); assert.ok(pauses.every((ms, i) => !i || ms >= pauses[i - 1]) && pauses[4] >= 5 * 60_000, pauses.join());
  const dead = world(clips, { library: async () => { throw new TypeError('network'); }, pause: async ms => { pauses.push(ms); } }); pauses.length = 0;
  assert.equal(await dead.runner.make(CHOICE, 0), false); assert.deepEqual([dead.runner.get().chain, dead.runner.get().problem!.kind], [null, 'offline']); assert.match(dead.runner.get().problem!.text, /поэтому остановил\. Лента не отвечает/); assert.ok(pauses.reduce((a, b) => a + b, 0) >= 45 * 60_000);
});

test('a film that is changed again and again leaves one copy in «Мои видео»', async () => {
  const kept = new Set<string>(); let n = 0; const w = world({ one: match('one', 1), two: match('two', 2) }, { archive: async (_b, _n, _d, instead) => { const id = instead && kept.has(instead) ? instead : `v${++n}`; kept.add(id); return { id }; }, drop: async id => { kept.delete(id); } });
  await w.runner.files([file('one'), file('two')], CHOICE); for (let i = 0; i < 4; i++) assert.equal(await w.runner.again(w.runner.get().film!.outline.lines), true);
  assert.deepEqual([...kept], w.runner.get().past.map(p => p.video)); assert.equal(kept.size, 1);
  // The changed one lies in the folder now, so the copy of the first one is not needed. One that could not be put away costs nothing.
  const ways = new Set<string>(), moved = createFilmRunner({ ...w.deps, save: async (files, inside) => ({ path: `Готовое/${inside}`, video: lying(files[0].blob) }), link: async () => { const id = `way${++n}`; ways.add(id); return { id }; }, drop: async id => { kept.delete(id); ways.delete(id); } });
  await moved.files([file('one'), file('two')], CHOICE); await moved.again(moved.get().film!.outline.lines); assert.deepEqual([ways.size, moved.get().past.length], [1, 2]);
  const full = world({ one: match('one', 1), two: match('two', 2) }, { archive: async () => { if (n < 0) throw new Error('Архив заполнен.'); return { id: 'only' }; }, drop: async () => assert.fail('the only copy') }); await full.runner.files([file('one'), file('two')], CHOICE); n = -1; assert.equal(await full.runner.again(full.runner.get().film!.outline.lines), true); assert.equal(full.runner.get().film!.saved, false);
  // Once there is room again, the next version still takes the place of the copy that was left.
  const left = new Set<string>(); let tries = 0; const later = world({ one: match('one', 1), two: match('two', 2) }, { archive: async (_b, _n, _d, instead) => { if (++tries === 2) throw new Error('Архив заполнен.'); const id = instead && left.has(instead) ? instead : `v${tries}`; left.add(id); return { id }; }, drop: async id => { left.delete(id); } });
  await later.runner.files([file('one'), file('two')], CHOICE); for (let i = 0; i < 3; i++) assert.equal(await later.runner.again(later.runner.get().film!.outline.lines), true); assert.equal(tries, 4); assert.deepEqual([...left], ['v1']);
});
test('a clip that broke a film stands behind the others even after «Понятно» and in a series', async () => {
  const ids = Array.from({ length: 30 }, (_, i) => ID(i + 1)), bad = ids[0]; let time = 1_798_000_000_000;
  for (const many of [1, 2] as const) { const w = world(Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)])), { now: () => time += 700, render: async (project, files) => { if ([...files.recordings.values()].some(f => f.name.includes(bad))) throw new Error('Запись повреждена.'); return { file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }; } });
    writeStock(withFilm(readStock(w.disk), { clips: ids.slice(5), title: 'Раньше', at: 10 }), w.disk);
    assert.equal(await w.runner.make(CHOICE), false); w.runner.dismiss(); assert.equal(await w.runner.make(CHOICE, many), true); assert.equal(w.log.filter(l => l === 'pause').length, 0, 'no film breaks again'); }
});
test('a clip that breaks the video does not break every video after it', async () => {
  // Few new clips are left, and one of them cannot be put into a film: new ones come first, so it would be in every film.
  const ids = Array.from({ length: 30 }, (_, i) => ID(i + 1)), bad = ids[0], found = Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)]));
  const w = world(found, { render: async (project, files) => { if ([...files.recordings.values()].some(f => f.name.includes(bad))) throw new Error('Запись повреждена.'); return { file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }; } });
  writeStock(withFilm(readStock(w.disk), { clips: ids.slice(5), title: 'Раньше', at: 10 }), w.disk);
  assert.equal(await w.runner.make(CHOICE, 3), true); assert.equal(w.runner.get().past.length, 3); assert.ok(!w.used().slice(-20).includes(bad));
});

test('a repost of a clip from the last film is not taken for a new one', async () => {
  const ids = Array.from({ length: 24 }, (_, i) => ID(i + 1)), found: Record<string, Scan> = Object.fromEntries(ids.map((id, i) => [id, match(id, i + 1)]));
  // The second half are the same recordings under other IDs.
  ids.slice(12).forEach((id, i) => { found[id] = { ...found[ids[i]] }; });
  const known = new Map(ids.map(id => [id, { ...found[id], score: 5, names: { cut: 0, left: false } } as Facts])), w = world(found, { known: async () => known }), twin = (id: string) => ids.indexOf(id) % 12;
  await w.runner.make(CHOICE); const first = w.used().map(twin); await w.runner.make(CHOICE); const second = w.runner.get().film!.ready.material.map(m => twin(m.clip!.id)), fresh = 12 - new Set(first).size;
  assert.ok(first.length && second.length); assert.ok(second.filter(n => !first.includes(n)).length >= fresh, `${first} / ${second}`); assert.match(w.runner.get().film!.notes.join(), /уже были в прошлых видео/);
});

test('a check that never answers does not hold a chain for ever', async t => {
  const real = setInterval; t.mock.method(globalThis, 'setInterval', (work: () => void, ms: number) => real(work, ms >= 5000 ? 1 : ms));
  let hangs = 1; const w = world(plenty(), { verify: () => hangs-- > 0 ? new Promise(() => {}) : Promise.resolve() }), work = w.runner.make(CHOICE, 1), slow = new Promise<string>(r => setTimeout(() => r('hangs'), 4000));
  assert.equal(await Promise.race([work, slow]), false); assert.match(w.runner.get().problem!.text, /провер/); assert.deepEqual(w.runner.get().problem!.offers, ['retry']); assert.equal(await w.runner.retry(), true);
});

/** A folder whose files can be opened again. */
const lying = (blob: Blob) => ({ getFile: async () => new File([blob], 'film.mp4') }) as unknown as FileSystemFileHandle;
test('a film lies on the disk once, in the folder or in «Мои видео», and its first file goes', async () => {
  const gone: Blob[] = [], links: string[] = [], dropped: string[] = []; let copies = 0;
  const w = world(plenty(60), { save: async (files, inside) => ({ path: `Готовое/${inside}`, video: lying(files[0].blob) }), link: async (_f, name) => { links.push(name); return { id: `link-${links.length}` }; }, archive: async () => ({ id: `copy-${++copies}` }), letGo: f => { gone.push(f); }, drop: async id => { dropped.push(id); } });
  writePast([{ id: 'old', at: 1, title: 'Старое', name: 'a.mp4', seconds: 700, video: 'heavy', folder: 'Готовое/Старое', description: '', chapters: '', subtitles: '' }], w.disk);
  const again = createdAfter(w); assert.equal(await again.make(CHOICE, 4), true); const { film, past } = again.get();
  assert.deepEqual([copies, links.length, gone.length, dropped], [0, 4, 4, ['heavy']]); assert.ok(film!.file instanceof File && !gone.includes(film!.file)); assert.ok(past.slice(1).every(p => p.linked && p.video)); assert.deepEqual(readPast(w.disk), past);
  // Without a folder the copy of «Мои видео» is shown, and a file that cannot be read back stays.
  const kept = new Blob(['copy']), none = world(plenty(), { copy: async () => kept, letGo: f => { gone.push(f); } }); gone.length = 0; assert.equal(await none.runner.make(CHOICE), true); assert.equal(none.runner.get().film!.file, kept); assert.equal(gone.length, 1);
  const half = world(plenty(), { save: async () => ({ path: 'Готовое', video: lying(new Blob(['m'])) }), link: async () => ({ id: 'link' }), copy: async () => { throw new Error('no'); }, letGo: f => { gone.push(f); } }); gone.length = 0; assert.equal(await half.runner.make(CHOICE), true); assert.match(half.runner.get().film!.saved ? half.runner.get().past[0].video! : '', /^video-/); assert.equal(gone.length, 0);
  function createdAfter(from: typeof w) { return createFilmRunner({ ...from.deps }); }
});
test('a folder that is gone does not stop a chain, and the person learns where the films are', async () => {
  let there = true, films = 0; const w = world(plenty(80), { save: async () => { if (++films === 2) there = false; if (!there) throw new Error('Папки «Готовые» больше нет. Выбери другую.'); return 'Готовые/Видео'; }, room: async () => 1 }), said = new Set<string | undefined>(), rooms = new Set<string | undefined>();
  w.runner.subscribe(() => { const { chain } = w.runner.get(); if (chain) { if (chain.made < 2) assert.equal(chain.trouble, undefined); else said.add(chain.trouble); rooms.add(chain.room); } });
  const trouble = 'В папку не легло, видео пока в «Моих видео». Папки «Готовые» больше нет. Выбери другую.'; assert.equal(await w.runner.make(CHOICE, 3), true); assert.deepEqual([[...said], w.runner.get().notice, w.runner.get().past.map(p => !!p.folder)], [[trouble], `Готово: 3 видео. ${trouble}`, [true, false, false]]);
  assert.ok(rooms.has('Места на диске осталось на 1 видео.'), 'one word does not take the place of the other');
});
test('after a crash a chain counts on, and a full disk or another tab ends it at once', async () => {
  const w = world(plenty(60)), numbers = new Set<number>(); w.runner.subscribe(() => { const { chain } = w.runner.get(); if (chain) numbers.add(chain.number); });
  assert.equal(await w.runner.make(CHOICE, 5, 3), true); assert.equal(w.runner.get().past.length, 2); assert.deepEqual([...numbers], [4, 5]); assert.equal(w.runner.get().notice, 'Готово: 5 видео.');
  const fits = [2, 1, 0], full = world(plenty(60), { room: async () => fits.shift() ?? 0 }), said = new Set<string | undefined>(); full.runner.subscribe(() => said.add(full.runner.get().chain?.room));
  assert.equal(await full.runner.make(CHOICE, 0), true); assert.equal(full.runner.get().past.length, 2); assert.equal(full.runner.get().problem!.kind, 'room'); assert.match(full.runner.get().problem!.text, /На диске мало места/); assert.ok(said.has('Места на диске осталось на 2 видео.')); assert.ok(!full.log.includes('pause'));
  let rendered = 0; const late = world(plenty(), { render: async () => { rendered++; throw new RoomProblem('На диске кончилось место.'); } }); assert.equal(await late.runner.make(CHOICE, 0), false); assert.deepEqual([rendered, late.runner.get().problem!.kind], [1, 'room'], 'a full disk is not tried three times');
  const other = world(plenty(), { claim: async () => null }); assert.equal(await other.runner.make(CHOICE, 3), false); assert.match(other.runner.get().problem!.text, /в другой вкладке/); assert.equal(other.log.length, 0);
});
test('twenty films in a row hold no more files, links and timers than one', async t => {
  let held = 0, open = 0, most = 0, clocks = 0; const real = { set: setInterval, clear: clearInterval }, urls = new Set<string>();
  t.mock.method(globalThis, 'setInterval', (work: () => void, ms: number) => { clocks++; return real.set(work, ms); }); t.mock.method(globalThis, 'clearInterval', (timer: NodeJS.Timeout) => { clocks--; real.clear(timer); });
  const w = world(plenty(80), { url: () => { const url = `blob:${++held}`; urls.add(url); most = Math.max(most, urls.size); return url; }, revoke: u => { urls.delete(u); }, cover: async () => [new Blob(['jpeg']), new Blob(['jpeg'])], claim: async () => { open++; return () => { open--; }; }, awake: () => { open++; return () => { open--; }; }, stills: async () => [], room: async () => 3 });
  assert.equal(await w.runner.make(CHOICE, 10), true); assert.equal(await w.runner.make(CHOICE, 10), true);
  assert.deepEqual([urls.size, open, clocks], [2, 0, 0], 'the film and its cover'); assert.ok(most <= 2, `${most} links`); assert.equal(w.runner.get().past.length, 12); assert.equal(readStock(w.disk).films, 20);
});
