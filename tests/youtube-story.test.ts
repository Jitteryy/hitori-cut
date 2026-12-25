import test from 'node:test';
import assert from 'node:assert/strict';
import type { FightEvent, FightKind } from '../src/auto/events';
import type { Scan } from '../src/auto/scan';
import type { Clip } from '../src/metro-feed';
import { DEFAULT_OUTRO } from '../src/outro';
import { LIMITS, shotSeconds, StoryProblem, type Line, type Material, type Outline, type Spoken, type StoryOptions, type YouTubeProject } from '../src/youtube/contracts';
import type { Range } from '../src/auto/shots';
import { estimate } from '../src/youtube/phrases';
import { layOut, outlineStory } from '../src/youtube/story';
import { chapterList } from '../src/youtube/texts';
import { checkProject, killMoments, lengthOf, place, sourceTime } from '../src/youtube/timeline';

type Fight = { at: number; kind?: FightKind; own?: boolean; confidence?: number; visible?: number; fire?: number; /** Nobody heard the shot that did it. */ silent?: boolean };
/** A recording with fights at the given seconds; the light, the size and the shots are always fine. */
function recording(id: string, duration: number, fights: (number | Fight)[], extra: Partial<Scan> = {}): Material {
  const events = fights.map((f, i): FightEvent => { const { at, kind = 'elimination', own = true, confidence = kind === 'knock' ? .76 : 1, visible, fire = 1, silent } = typeof f === 'number' ? { at: f } as Fight : f; return { id: `${id}-${i}`, sourceId: id, kind, start: at - fire, action: silent ? at - 1.2 : at - .1, result: at, end: at + 1.5, calm: 3, confidence, evidence: silent ? ['reward'] : ['reward', 'shots'], own, area: null, ...(visible === undefined ? {} : { visible }) }; });
  return { id, name: `${id}.mp4`, file: null as unknown as File, scan: { duration, width: 1600, height: 720, fps: 60, sound: null, clutter: 0, words: { times: [], box: null } as unknown as Scan['words'], shots: [{ start: 0, end: duration }], cuts: [], jumps: [], light: Array(Math.ceil(duration * 2)).fill(90), events, ...extra } };
}
const OPTIONS: StoryOptions = { length: 180, narrator: true, look: 1.3, logoOpacity: .6, counter: true, outro: DEFAULT_OUTRO, music: true };
const match = (visible?: number) => recording('match', 212, [12, 34, { at: 36.2 }, 61, 80, 101, { at: 103 }, { at: 104.5 }, 140, 171].map(f => ({ ...(typeof f === 'number' ? { at: f } : f), visible })));
const four = () => [recording('a', 62, [9, 30, 48]), recording('b', 48, [14, { at: 32, kind: 'knock' }, 36]), recording('c', 71, [20, 22, 55]), recording('d', 40, [17, 29])];
/** Half an hour with a fight every minute or two. */
const long = () => recording('long', 1800, Array.from({ length: 22 }, (_, i) => [{ at: 40 + i * 79 }, ...i % 4 ? [] : [{ at: 41.8 + i * 79 }], ...i % 5 === 2 ? [{ at: 55 + i * 79, kind: 'knock' as const }] : []]).flat());

const voiced = (lines: readonly Line[], pace = 1): Spoken[] => lines.map(l => ({ id: l.id, rate: 1000, pcm: new Float32Array(Math.round(estimate(l.spoken) * pace * 1000)) }));
const make = (material: Material[], options: Partial<StoryOptions> = {}, seed = 1): { outline: Outline; project: YouTubeProject } => { const o = { ...OPTIONS, ...options }, outline = outlineStory(material, o, seed); return { outline, project: layOut(outline, material, voiced(outline.lines), o) }; };

/** Everything that has to be true for any finished plan. */
function follows(project: YouTubeProject, material: Material[], name: string) {
  checkProject(project, new Map(material.map(m => [m.id, m.scan.duration])));
  const places = place(project), total = lengthOf(project), hits = killMoments(places), { narration, shots } = project, teased = shots.findIndex(s => s.hold !== undefined) + 1, events = material.flatMap(m => m.scan.events);
  narration.forEach((line, i) => {
    if (i) assert.ok(line.at >= narration[i - 1].at + narration[i - 1].seconds + .25, `${name}: ${line.id} follows too closely`);
    for (const hit of hits) assert.ok(line.at >= hit || line.at + line.seconds <= hit - 1.9, `${name}: «${line.shown}» lies over the seconds before a kill at ${hit.toFixed(1)}`);
  });
  if (narration.length) { const last = narration[narration.length - 1]; assert.ok(last.at + last.seconds < total - .3, `${name}: speech up to the very end`); }
  assert.equal(new Set(narration.map(l => l.id)).size, narration.length);
  // The teaser stops before the result, shows it later, and nothing else is seen twice.
  assert.ok(teased > 0 && teased < 4); assert.ok(shots.slice(0, teased).every(s => !s.kills));
  const length = shots.slice(0, teased).reduce((sum, s) => sum + shotSeconds(s), 0), body = shots.slice(teased);
  assert.ok(length >= 2.5 && length <= 8, `${name}: teaser of ${length} s`);
  for (const e of events) assert.ok(!shots.slice(0, teased).some(s => s.sourceId === e.sourceId && e.kind !== 'action' && e.result >= s.from && e.result < s.to), `${name}: the teaser gives the result away`);
  body.forEach((s, i) => { for (const o of body.slice(i + 1)) if (o.sourceId === s.sourceId) assert.ok(Math.min(o.to, s.to) - Math.max(o.from, s.from) < .02, `${name}: ${s.sourceId} ${s.from}-${s.to} is shown twice`); });
  // The counter is right: every sure kill that can be seen is counted, nobody else's is seen at all.
  for (const e of events) if (e.kind === 'elimination') { const seen = body.filter(s => s.sourceId === e.sourceId && e.result >= s.from && e.result < s.to); if (!e.own) assert.equal(seen.length, 0, `${name}: a kill of a mate`); else for (const s of seen) assert.equal(!!s.kills?.includes(e.result), e.confidence >= .8, `${name}: ${e.result}`); }
  for (const card of project.cards) if (card.kind === 'accent') assert.ok(card.seconds >= .8 && card.seconds <= 1.5 && !hits.some(h => h > card.at && h < card.at + card.seconds), `${name}: ${card.text}`);
  assert.equal(project.chapters[0].at, 0);
}

test('one match becomes a story: teaser, hello, chapters, the best fight last, a sum and an invitation', () => {
  const material = [match()], { outline, project } = make(material);
  follows(project, material, 'match');
  assert.equal(outline.facts.eliminations, 10); assert.equal(killMoments(place(project)).length, 10); assert.match(project.title, /^10 киллов/);
  const ids = project.narration.map(l => l.id.replace(/-\d+$/, ''));
  assert.match(ids[0], /^teaser/); assert.match(ids[1], /^hello/); assert.ok(ids.includes('final')); assert.ok(ids.includes('sum')); assert.equal(ids[ids.length - 1], 'byeInvite');
  assert.ok(ids.indexOf('final') < ids.indexOf('sum'));
  // The three kills of 101 to 104.5 are the strongest fight.
  const last = project.shots.filter(s => s.kills).pop()!; assert.ok(last.kills!.includes(104.5));
  assert.equal(chapterList(project).split('\n').length, 3);
  const { outro } = project, total = lengthOf(project), bye = project.narration[project.narration.length - 1];
  assert.ok(outro && total - outro.seconds <= bye.at + .01, 'the words about the screen are said when it is there'); assert.ok(outro!.seconds <= 6);
  assert.ok(total - outro!.seconds > killMoments(place(project)).pop()!, 'the invitation does not cover the last kill');
  assert.ok(project.shots.some(s => s.speed === .5)); assert.ok(project.shots.every(s => s.sound > 0), 'the game is heard to the end');
  assert.deepEqual([project.width, project.height, project.fps], [1280, 720, 60]);
});

test('the rules hold for every kind of material, any seed and any pace of the voice', () => {
  const kinds: [string, () => Material[], number][] = [['match', () => [match(.9)], 240], ['four', four, 240], ['long', () => [long()], 600], ['two', () => [four()[2], match()], 120]];
  const planned = new Map<string, Outline>();
  for (const [name, list, length] of kinds) for (const seed of [1, 2, 5]) for (const pace of [.8, 1, 1.25]) {
    const material = list(), o = { ...OPTIONS, length }, outline = planned.get(`${name} ${seed}`) ?? outlineStory(material, o, seed), project = layOut(outline, material, voiced(outline.lines, pace), o), said = project.narration.reduce((sum, l) => sum + l.seconds, 0) / lengthOf(project);
    planned.set(`${name} ${seed}`, outline); follows(project, material, `${name} ${seed} ${pace}`);
    assert.ok(lengthOf(project) <= length * 1.2, `${name}: ${lengthOf(project)} s`);
    assert.ok(said > .4 && said < .8, `${name}: ${said} of the time is speech`);
    assert.ok(project.narration.length >= outline.lines.length * .85, 'nearly all phrases find a place');
  }
});

test('with several recordings every one is a chapter and another seed tells another story', () => {
  const material = four(), one = make(material, { length: 240 }, 1), same = make(material, { length: 240 }, 1), other = make(material, { length: 240 }, 4), order = (p: YouTubeProject) => [...new Set(p.shots.filter(s => s.kills).map(s => s.sourceId))].join();
  assert.deepEqual(one, same); assert.notDeepEqual(one.outline.lines.map(l => l.id), other.outline.lines.map(l => l.id));
  assert.equal(one.outline.facts.recordings, 4); assert.ok(one.project.chapters.length >= 4);
  assert.ok(new Set([1, 2, 3, 4, 5, 6].map(seed => order(make(material, { length: 240 }, seed).project))).size > 1, 'the order changes');
});

test('nothing is claimed that was not seen', () => {
  const doubtful = [recording('x', 120, [15, { at: 40, confidence: .74 }, { at: 60, own: false }, 75, { at: 95, kind: 'knock' }, { at: 24, kind: 'action', confidence: .4 }])], { outline, project } = make(doubtful);
  follows(project, doubtful, 'doubtful');
  assert.deepEqual([outline.facts.eliminations, outline.facts.knocks], [2, 1]);
  assert.ok(outline.lines.every(l => !/Sight/.test(l.id)), 'no word about seeing through walls'); assert.doesNotMatch(outline.title, /подсвет|видно/);
  const seen = make([match(.95)]); assert.ok(seen.outline.lines.some(l => /Sight/.test(l.id)));
  const clip = make([{ ...match(), clip: { moments: [11, 33, 60, 79, 100, 139, 170] } as Clip }]); assert.ok(clip.outline.lines.some(l => /Sight/.test(l.id)), 'the feed may know it too');
});

test('words about a kill come after it, words before it end when the shooting begins', () => {
  const { project } = make([match(.9)]), places = place(project), hits = killMoments(places);
  for (const [i, line] of project.narration.entries()) {
    const before = project.narration[i - 1], next = (at: number) => hits.some(h => at - h > .2 && at - h < 1.5);
    // A number may follow the first word about the same kill.
    if (/^(?:one|two|many|nth|quick|slow|gap)/.test(line.id)) assert.ok(next(line.at) || next(before.at) && line.at - before.at - before.seconds < .8, `${line.id} is not next to its kill`);
    if (/^before/.test(line.id)) { const end = line.at + line.seconds, p = places.find(q => end >= q.start && end < q.start + q.seconds)!, time = sourceTime(p, end); assert.ok(!match().scan.events.some(e => time > e.start + .3 && time < e.result), line.shown); }
  }
});

test('the same number is not told twice', () => {
  for (const seed of SEEDS) for (const [material, length] of [[[match()], 240], [[long()], 600]] as [Material[], number][]) {
    const { project } = make(material, { length }, seed), hits = killMoments(place(project)), told = project.narration.filter(l => /^(?:nth|count)-/.test(l.id)).map(l => hits.filter(h => h <= l.at).length);
    assert.equal(new Set(told).size, told.length, `${seed}: ${told}`);
  }
});

test('without a narrator the same video works with big words only', () => {
  for (const material of [[match()], four()]) {
    const o = { ...OPTIONS, narrator: false, length: 90 }, outline = outlineStory(material, o, 2), project = layOut(outline, material, [], o);
    follows(project, material, 'silent');
    assert.deepEqual(outline.lines, []); assert.deepEqual(project.narration, []);
    assert.ok(project.cards.some(c => c.kind === 'accent')); assert.ok(project.cards.some(c => c.kind === 'chapter'));
  }
});

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
/** Everything that is shown after the teaser. */
const bodyOf = ({ shots }: YouTubeProject) => shots.slice(shots.findIndex(s => s.hold !== undefined) + 1);
/** A match with a lot between its fights: boxes that are searched, a doubtful line, a jump of the picture. */
const busy = (): Material => { const m = match(), loot: Range[] = [{ start: 17, end: 24 }, { start: 47, end: 55 }, { start: 85, end: 92.5 }, { start: 110, end: 126 }, { start: 177, end: 190 }], { events } = m.scan; return { ...m, scan: { ...m.scan, loot, jumps: [68, 152], events: [...events, { ...events[0], id: 'doubt', kind: 'unclear' as const, result: 160, start: 159, end: 161, confidence: .4 }].sort((a, b) => a.result - b.result) } }; };

test('nobody watches a box being searched, and the line of a told kill does not come back later', () => {
  for (const [name, list, length] of [['busy', () => [busy()], 240], ['busy and four', () => [busy(), ...four()], 300], ['four', four, 240], ['long', () => [long()], 600]] as [string, () => Material[], number][]) for (const seed of SEEDS) {
    const material = list(), { project } = make(material, { length }, seed), body = bodyOf(project);
    follows(project, material, `${name} ${seed}`);
    body.forEach((s, i) => {
      const { scan } = material.find(m => m.id === s.sourceId)!, before = body[i - 1];
      for (const w of scan.loot ?? []) assert.ok(Math.min(w.end, s.to) - Math.max(w.start, s.from) < .05, `${name} ${seed}: a box at ${w.start}, shown ${s.from}-${s.to}`);
      const old = scan.events.find(e => e.kind === 'elimination' && s.from > e.result + .05 && s.from < e.result + 3.2);
      if (old) assert.ok(before?.sourceId === s.sourceId && Math.abs(before.to - s.from) < .5, `${name} ${seed}: the line of ${old.result} stands in the picture that begins at ${s.from}`);
    });
  }
});

test('only quiet footage is hurried, and slow motion shows a shot that decides', () => {
  let hurried = 0;
  for (const list of [() => [busy()], () => [long()]]) for (const seed of SEEDS) {
    const material = list(), { project } = make(material, { length: 300 }, seed), slow = project.shots.filter(s => s.speed < 1);
    for (const s of project.shots.filter(s => s.speed > 1)) {
      hurried++;
      const { events, jumps, loot = [] } = material[0].scan;
      assert.ok(!events.some(e => e.end > s.from && (e.kind === 'unclear' ? e.result - .3 : e.start) < s.to - 1e-6), `${seed}: something happens in ${s.from}-${s.to}`); assert.ok(!jumps.some(j => j > s.from && j < s.to)); assert.ok(!loot.some(w => w.end > s.from && w.start < s.to));
    }
    assert.ok(slow.length >= 1 && slow.length <= 2, `${slow.length} times in five minutes`);
  }
  assert.ok(hurried > 2, 'the test has seen some');
  const unheard = recording('match', 212, [12, 34, 61, 80, 101, 103, 140, 171].map(at => ({ at, silent: true }))); assert.ok(make([unheard]).project.shots.every(s => s.speed >= 1), 'slowly showing somebody who runs explains nothing');
  const one = recording('match', 212, [12, 34, 61, 80, 101, 103, 140, 171].map(at => ({ at, silent: at !== 61 }))); assert.ok(make([one]).project.shots.filter(s => s.speed < 1).every(s => s.sourceId === 'match' && Math.abs(s.to - 61) < 1));
});

test('a chapter shows its own recording, whatever is said at its beginning', () => {
  for (const seed of SEEDS) {
    const { project } = make([busy(), ...four()], { length: 300 }, seed), places = place(project), [, second] = project.chapters, body = places.filter(p => p.start >= places[project.shots.findIndex(s => s.hold !== undefined)].start + .5 && p.start + p.seconds <= second.at + .01);
    assert.equal(new Set(body.map(p => p.shot.sourceId)).size, 1, `${seed}`);
  }
});

test('the greeting is said even when the first recording begins with a fight', () => {
  // Short and packed with fights: nothing calm before the first one or behind the last one, hardly anything between them.
  const hurried = recording('h', 29, [1.5, 5.5, 9.5, 13.5, 17.5, 21.5, 25, { at: 27.6 }]);
  for (const material of [[hurried, match()], [hurried, recording('i', 64, [1.5, 15, 29, 45, { at: 60 }, { at: 61.5 }, { at: 62.6 }])]]) for (const seed of SEEDS) {
    const { project } = make(material, {}, seed); follows(project, material, `hurried ${seed}`);
    assert.ok(project.narration.some(l => l.id.startsWith('hello')), `${material.length} ${seed}: ${project.narration.slice(0, 3).map(l => l.id)}`);
  }
});

test('a new chapter does not begin in the middle of a duel', () => {
  // Eight fights in one recording, two of them right after each other where an even split would cut.
  const material = [recording('m', 260, [12, 40, 68, 96, 101, 130, 160, 190, 222].map(at => ({ at })))];
  for (const seed of SEEDS) {
    const { project } = make(material, { length: 300 }, seed), places = place(project);
    for (const { at } of project.chapters.slice(1, -1)) {
      const next = places.find(p => p.start >= at - .01 && p.shot.kills)!.shot.kills![0], before = places.filter(p => p.start < at - .01 && p.shot.kills).flatMap(p => p.shot.kills!).pop()!;
      assert.ok(next - before > 10, `${seed}: ${before} and ${next}`);
    }
  }
});

test('without a look at the best fight nobody speaks about one', () => {
  // The recording is cut right before every fight, so there is nothing to show before the shots.
  const fights = [10, 24, 41, 58, 77, 95], shots = [0, ...fights.map(t => t - .9)].map((start, i, all) => ({ start, end: (all[i + 1] ?? 112) - .04 })), material = [recording('x', 112, fights.map(at => ({ at, fire: .5 })), { shots, cuts: shots.slice(1).map(s => s.start) })];
  for (const seed of SEEDS) {
    const { project } = make(material, { length: 180 }, seed), ids = project.narration.map(l => l.id);
    assert.ok(project.shots.every(s => s.hold === undefined)); assert.ok(!ids.some(id => /^(?:teaser|teaserSight|final)-/.test(id)), ids.join()); assert.ok(project.chapters.every(c => c.title !== 'Тот самый бой'));
  }
});

test('in their own recordings the person knows whether the enemies are highlighted', () => {
  const own = SEEDS.map(seed => make([{ ...match(), sight: true }], {}, seed)); assert.ok(own.every(({ outline }) => outline.lines.some(l => /Sight/.test(l.id)))); assert.ok(own.some(({ outline }) => /подсвет|видно/.test(outline.title)));
});

test('the person may change, lengthen or remove phrases', () => {
  const material = [match()], outline = outlineStory(material, OPTIONS, 1), index = outline.lines.findIndex(l => /^talk/.test(l.id)), words = 'Здесь стоит совсем другая фраза без всяких знаков, и она гораздо длиннее той, что была.', long = { ...outline.lines[index], spoken: words, shown: words };
  const lines = outline.lines.map((l, i) => i === index ? long : l), project = layOut({ ...outline, title: 'Своё название', lines }, material, voiced(lines), OPTIONS);
  follows(project, material, 'edited'); assert.equal(project.title, 'Своё название'); assert.ok(project.narration.some(l => l.shown === words));
  // A removed phrase has no sound: its place closes.
  const fewer = outline.lines.filter(l => !/^talk/.test(l.id)), short = layOut(outline, material, voiced(fewer), OPTIONS);
  follows(short, material, 'fewer'); assert.ok(lengthOf(short) < lengthOf(project) - 3); assert.ok(short.narration.every(l => !/^talk/.test(l.id)));
  const loud = outline.lines.find(l => /^one/.test(l.id))!, renamed = layOut({ ...outline, lines: outline.lines.map(l => l === loud ? { ...l, spoken: 'Вот так.', shown: 'Вот так.' } : l) }, material, voiced(outline.lines), OPTIONS);
  assert.ok(renamed.narration.some(l => l.id === loud.id && l.shown === 'Вот так.'));
});

test('options reach the project', () => {
  const material = [match()], { project } = make(material, { music: false, outro: null, counter: false, logoOpacity: 0 });
  assert.equal(project.music, null); assert.equal(project.outro, null); assert.equal(project.counter, false); assert.equal(project.logoOpacity, 0);
  assert.ok(project.narration.every(l => !/сч[её]тчик|на экране\. /i.test(l.shown)), 'nobody speaks about things that are not on the screen');
  assert.match(project.narration[project.narration.length - 1].id, /^bye-/);
  const large = [match()].map(m => ({ ...m, scan: { ...m.scan, width: 1920, height: 1080, fps: 30 } }));
  assert.deepEqual((({ width, height, fps }) => [width, height, fps])(make(large).project), [1920, 1080, 30]);
});

test('a problem says what to do', () => {
  const fails = (list: Material[], text: RegExp) => assert.throws(() => outlineStory(list, OPTIONS), (e: unknown) => e instanceof StoryProblem && text.test(e.message));
  fails([], /Добавь/); fails([recording('x', 60, [])], /подтверждённого/); fails([recording('x', 60, [{ at: 30, confidence: .74 }])], /подтверждённого/);
  fails([recording('x', 25, [12])], new RegExp(`хотя бы ${LIMITS.minimum}`));
  fails(Array.from({ length: 17 }, (_, i) => recording(`r${i}`, 60, [30])), /до 16/); fails([recording('x', 2500, [30])], /40 минут/);
  const outline = outlineStory([match()], OPTIONS); assert.throws(() => layOut(outline, four(), [], OPTIONS), StoryProblem);
});
