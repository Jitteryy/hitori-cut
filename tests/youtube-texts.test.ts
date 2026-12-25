import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OUTRO } from '../src/outro';
import type { Material, Shot, YouTubeProject } from '../src/youtube/contracts';
import { dice, estimate, kills, unmarked } from '../src/youtube/phrases';
import { chapterList, description, fightNames, firstComment, matchNames, srt, tagsOf, textFile } from '../src/youtube/texts';
import { burstOf, coversFor, filmTitle, rowOf, stories, storyOf, type Shown } from '../src/youtube/titles';
import { coverWords, repeats } from '../src/youtube/cover-words';
import { postersFor } from '../src/youtube/cover-poster';
import { plainWords } from '../src/youtube/cover-plain';

test('numbers are spoken as words and shown as figures', () => {
  assert.deepEqual([kills(2), kills(21), kills(22)].map(([spoken, shown]) => [unmarked(spoken), shown]), [['два килла', '2 килла'], ['двадцать один килл', '21 килл'], ['двадцать два килла', '22 килла']]);
  assert.match(kills(5)[0], /\+/); assert.ok(estimate('Прив+ет, это мой текст. И ещё одн+а фр+аза.') > 2 && estimate('Есть!') < 1);
  const roll = (seed: number) => { const next = dice(seed); return Array.from({ length: 5 }, next); }; assert.deepEqual(roll(4), roll(4)); assert.notDeepEqual(roll(4), roll(5)); assert.ok(roll(4).every(v => v >= 0 && v < 1));
});

const shot = (seconds: number, extra: Partial<Shot> = {}): Shot => ({ id: 's', sourceId: 'a', from: 0, to: seconds, speed: 1, sound: 1, ...extra });
const project = (extra: Partial<YouTubeProject> = {}): YouTubeProject => ({ version: 1, width: 1280, height: 720, fps: 30, shots: [shot(120, { kills: [5, 9] })], narration: [], cards: [], cues: [], chapters: [], music: null, gameUnder: .4, logoOpacity: 1, counter: true, outro: DEFAULT_OUTRO, title: 'x', ...extra });

test('subtitles have times, figures and at most two short rows', () => {
  const long = 'Это очень длинная фраза, которую кто-то вписал сам, и она никак не помещается в две строки, поэтому её надо показать по частям, одну за другой.';
  const text = srt(project({ narration: [{ id: 'a', spoken: 'Есть! М+инус два.', shown: 'Есть! Минус 2.', style: 'calm', at: 1.5, seconds: 1.25 }, { id: 'b', spoken: long, shown: long, style: 'calm', at: 61, seconds: 9 }] }));
  assert.ok(text.startsWith('1\n00:00:01,500 --> 00:00:02,750\nЕсть! Минус 2.\n\n2\n00:01:01,000 --> '));
  assert.match(text, /--> 00:01:10,000\n/); assert.doesNotMatch(text, /\+/);
  for (const block of text.trim().split('\n\n')) { const rows = block.split('\n').slice(2); assert.ok(rows.length >= 1 && rows.length <= 2 && rows.every(r => r.length <= 42), block); }
  assert.equal(srt(project()), '');
});

test('chapters follow the rules of YouTube or are left out', () => {
  const chapters = (...at: number[]) => chapterList(project({ chapters: at.map((t, i) => ({ at: t, title: `Г${i}` })) }));
  assert.equal(chapters(0, 30.7, 75), '00:00 Г0\n00:30 Г1\n01:15 Г2');
  assert.equal(chapters(0, 6, 30, 75), '00:00 Г0\n00:30 Г2\n01:15 Г3', 'a chapter of six seconds is joined');
  assert.equal(chapters(4, 30, 75), '00:00 Г0\n00:30 Г1\n01:15 Г2', 'the first one begins at zero');
  assert.equal(chapters(0, 30), ''); assert.equal(chapters(0, 30, 114), '', 'the last one is too short');
});

test('the description is honest: real numbers, the synthetic voice, links but no names of strangers', () => {
  const material = [{ id: 'a', name: 'a.mp4', scan: { events: [], duration: 900 }, clip: { url: 'https://www.kuaishou.com/short-video/abc', author: 'Чужой канал' } }, { id: 'b', name: 'b.mp4', scan: { events: [] }, clip: { url: 'https://www.kuaishou.com/short-video/unused' } }] as unknown as Material[];
  const text = description(project({ whole: true, chapters: [{ at: 0, title: 'Начало катки' }, { at: 5, title: 'Первый килл' }], narration: [{ id: 'a', spoken: 'а', shown: 'а', style: 'calm', at: 0, seconds: 1 }] }), material);
  assert.match(text, /целая катка по порядку, 2 килла/); assert.match(text, /Киллы по времени:\n00:00 Начало катки\n00:05 Первый килл/); assert.match(text, /синтезирован/); assert.match(text, /kuaishou\.com\/short-video\/abc/); assert.match(text, /https:\/\/t\.me\/hsoftt/); assert.doesNotMatch(text, /Чужой канал|unused|Музыка/);
  const plain = description(project({ outro: null, shots: [shot(120, { sourceId: 'x' })] }), material); assert.doesNotMatch(plain, /синтезирован|t\.me|kuaishou|\d килл/); assert.doesNotMatch(text + plain, /без бан|не банят|безопасн|гарант/i);
  const file = textFile({ title: 'Т', description: text, tags: 'метро' }); assert.ok(file.startsWith('НАЗВАНИЕ\r\nТ\r\n\r\nОПИСАНИЕ\r\n')); assert.match(file, /ТЕГИ\r\nметро/); assert.doesNotMatch(textFile({ title: 'Т', description: 'о' }), /ТЕГИ/);
});

const FULL: Shown = { kills: 43, seconds: 640, recordings: 6, sight: true, best: 11, burst: { kills: 3, seconds: 6 }, row: 7 }, PROMISE = /без бан|не бан|безопасн|гарант|бесплатн|навсегда|[<>]|(?<![а-яё])мо(?:й|его|им|и|их) чит|(?:так|эт)(?:ой|им|ого) чит(?![а-яё]*р)|из видео/i;
test('titles: many stories, short, strong at the beginning, and only about what is known', () => {
  const every = [...stories(FULL), ...stories({ ...FULL, recordings: 1, whole: true, solo: true, loot: 4_719_835 })].flat(), all = [...new Set(every)]; assert.ok(all.length >= 100, `${all.length} stories`);
  for (const story of all) { assert.ok(story.length <= 58, story); assert.match(story, /[А-ЯЁ]{2,}/, story); assert.ok(story.search(/[А-ЯЁ]{2,}/) < 45, story); assert.ok(story.replace(/PUBG/g, '').match(/(?:[А-ЯЁ]{2,}[ ,.?]*)+/g)!.every(loud => loud.trim().split(' ').length <= 3), story); assert.doesNotMatch(story, PROMISE); }
  assert.ok(stories({ kills: 0, seconds: 100, recordings: 1 }).flat().every(s => !/\d|стен|виж|вид(?:но|ел)|целая|всю катку|соло|один против|подряд/i.test(s)));
  assert.ok(stories(FULL).flat().every(s => !/цел(?:ая|ую)|всю катку|вся катка|соло|один против|сквад/i.test(s)), 'nobody said so');
  assert.ok(stories(FULL).flat().every(s => !/миллион|тысяч|рюкзак|деньг/i.test(s)), 'no value was read');
  for (const [loot, said] of [[4_719_835, '4,7 МИЛЛИОНА'], [3_000_000, '3 МИЛЛИОНА'], [1_090_000, '1 МИЛЛИОН'], [350_900, '350 ТЫСЯЧ']] as const) assert.ok(stories({ ...FULL, loot }).at(-1)!.every(s => s.includes(said) || s.includes(said.replace(/А$/, 'У'))), said);
  for (const loot of [0, 99_999, NaN, Infinity]) assert.equal(stories({ ...FULL, loot }).length, stories(FULL).length);
});
test('titles of an endless series: none twice, no beginning twice in a row, the words of the search in every one', () => {
  const taken: string[] = [], start = (t: string) => t.split(/[\s,.:?]/)[0].toLowerCase();
  for (let film = 1; film <= 250; film++) {
    const kills = 30 + film % 35, title = filmTitle({ ...FULL, kills, recordings: 5 + film % 8 }, film * 7919 + 13, taken);
    assert.ok(title.length <= 80, title); assert.ok(!taken.includes(title), title); assert.match(title, /метро|metro/i); assert.match(title, /чит/i, title); assert.doesNotMatch(title, /[<>]/); assert.equal(title.split(' | ').length, 2);
    if (taken.length) assert.notEqual(start(title), start(taken[taken.length - 1]), title);
    const n = /(\d+)\s*килл\S*(?! в одной| и пошёл)/i.exec(title); if (n) assert.ok([kills, 11, 7, 3].includes(Number(n[1])), title); taken.push(title);
  }
});
test('a row of eliminations never goes over two matches', () => {
  assert.equal(burstOf([[1, 5], [6, 9]]), undefined); assert.equal(burstOf([[10, 20, 30]]), undefined); assert.equal(burstOf([]), undefined);
  assert.deepEqual(burstOf([[100, 102.2, 105.5], [1]]), { kills: 3, seconds: 6 }); assert.deepEqual(burstOf([[1, 1.2, 1.4]]), { kills: 3, seconds: 2 });
});
test('a row of eliminations with short waits is counted by one clock', () => { assert.equal(rowOf([[1, 10, 20, 40], [21]]), 3); assert.equal(rowOf([]), 0); assert.equal(rowOf([[5, 5, 6]]), 2, 'one moment counts once'); });
test('every story has two covers of its own that go on where the title stops', () => {
  const every = [...new Set([...stories({ ...FULL, loot: 4_719_835 }), ...stories({ ...FULL, kills: 9, seconds: 200, recordings: 1, whole: true, solo: true })].flat())];
  for (const story of every) {
    const title = `${story} | Метро Рояль с читами ПАБГ Мобайл`, own = coversFor(title); assert.equal(own.length, 2, story);
    for (const words of own) { const text = `${words.top} ${words.bottom}`; assert.ok(!repeats(words, title), `${title}: ${text}`); assert.ok(words.top.length <= 12 && words.bottom.length <= 12 && text.split(' ').length <= 4, text); assert.equal(text, text.toUpperCase()); assert.doesNotMatch(text, /\d/); }
    if (/(?<![А-ЯЁ])СТЕН|ВИЖУ|РАМК|НАШЁЛ|ПРЯТ/.test(own.map(w => `${w.top} ${w.bottom}`).join())) assert.ok(stories(FULL)[1].includes(story), `${story}: such words need the cheat in the picture`);
  }
  assert.deepEqual(coversFor('Что-то своё | Метро Рояль'), []); assert.ok(repeats({ top: 'ПРЯТАТЬСЯ', bottom: 'ПОЗДНО' }, 'Где спрячешься?')); assert.ok(repeats({ top: 'Я ВИЖУ', bottom: 'ВСЕХ' }, 'Они не увидели')); assert.ok(!repeats({ top: 'НЕ', bottom: 'СЧИТАЙ' }, 'Метро с читами'));
});
test('sixty films: no story twice, small kinds of stories rest, and no picture says a word of its title', () => {
  const taken: string[] = [], told: string[] = [], thirds = new Set<string>(); let finished = 0;
  for (let film = 1; film <= 60; film++) {
    const kills = 25 + film * 5 % 30, minutes = 9 + film % 5, seed = film * 7919 + 13, title = filmTitle({ ...FULL, kills, seconds: minutes * 60, recordings: 4 + film % 6 }, seed, taken), facts = { kills, minutes, streak: 7, sight: true, burst: FULL.burst, title };
    assert.ok(!told.includes(storyOf(title)), title); taken.push(title); told.push(storyOf(title));
    const words = coverWords(facts, seed), posters = postersFor(facts, words, seed); assert.ok(posters.length >= 3, `${title}: ${posters.map(p => p.name).join()}`); assert.equal(new Set(posters.map(p => p.name)).size, posters.length);
    for (const w of [...words.slice(0, 3), ...posters.map(p => p.words)]) assert.ok(!repeats(w, title), `${title}: ${w.top} ${w.bottom}`);
    const crowd = posters.slice(0, 3).find(p => p.name === 'crowd'); assert.ok(crowd, title); thirds.add(posters[2].name); if (coversFor(title).some(o => o.top === crowd.words.top && o.bottom === crowd.words.bottom)) finished++;
    const [top, bottom] = plainWords({ eliminations: kills }, seed, true, title); assert.ok(!repeats({ top, bottom }, title), `${title}: ${top} ${bottom}`);
  }
  assert.ok(finished >= 50, `${finished} films of 60 have a poster with the words of their own title`); assert.ok(thirds.size >= 3, [...thirds].join());
  assert.ok(told.every((s, i) => i < 1 || !(/ подряд|дыхании/.test(s) && / подряд|дыхании/.test(told[i - 1]))));
});
test('below the video: the link in the first line, other words every time, everything within the limits', () => {
  const material = Array.from({ length: 16 }, (_, i) => ({ id: `m${i}`, scan: { events: [], duration: 90 }, clip: { url: `https://www.kuaishou.com/short-video/${i}` } })) as unknown as Material[], film = project({ shots: material.map(m => shot(40, { sourceId: m.id, kills: [5, 9] })), title: 'Т', chapters: material.map((_, i) => ({ at: i * 40, title: `Г${i}` })) });
  const texts = Array.from({ length: 60 }, (_, turn) => description(film, material, 'Песня <автор>', turn)), comments = texts.map((_, turn) => firstComment(film, material, turn));
  for (const [i, text] of texts.entries()) { const [first, second] = text.split('\n'); assert.match(first, /https:\/\/t\.me\/hsoftt$/); assert.ok(first.length <= 80 && second.length <= 120, second); assert.match(second, /Метро Рояль/); assert.match(second, /16 каток, 32 килла за 11 минут/); assert.ok(text.length <= 5000); assert.doesNotMatch(text, PROMISE); if (i) assert.notEqual(first, texts[i - 1].split('\n')[0]); }
  assert.equal(new Set(texts).size, 60);
  for (const [i, text] of comments.entries()) { assert.match(text, /^.+ https:\/\/t\.me\/hsoftt\n\n.+👇$/); assert.doesNotMatch(text, PROMISE); assert.ok(!texts[i].includes(text.split('\n\n')[1].replace(' Пиши ниже 👇', '')), 'another question than below the video'); if (i) assert.notEqual(text, comments[i - 1]); }
  assert.doesNotMatch(firstComment(project({ outro: null }), material), /t\.me|undefined/);
  for (const cards of [[], [{ kind: 'chapter' as const, at: 1, seconds: 1, text: 'Катка 2' }]]) { const tags = tagsOf({ cards }, material).split(', '); assert.equal(new Set(tags).size, tags.length); assert.ok(tags.reduce((n, t) => n + t.length + (t.includes(' ') ? 3 : 1), 0) <= 500); }
  assert.match(textFile({ title: 'Т', description: 'о', comment: 'Привет' }), /ПЕРВЫЙ КОММЕНТАРИЙ \(закрепи его\)\r\nПривет/);
});
test('chapters say what happens there, every number in them is true, and no name comes twice', () => {
  const clocks = [[4, 20], [5, 7, 9.5, 40], [1], [], [3, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300], [9, 30, 60, 90, 120], [8, 50], [8, 50], [2, 40]];
  for (let seed = 0; seed < 60; seed++) {
    const names = matchNames(clocks, seed); assert.equal(new Set(names).size, clocks.length, names.join()); assert.match(names[4], /11 киллов/); assert.match(names[1], /за 5 секунд/); assert.ok(names.every(n => n.length <= 45));
    names.forEach((name, i) => { const n = /(\d+) килл/.exec(name); if (n) assert.equal(Number(n[1]), clocks[i].length, name); });
  }
  assert.deepEqual(fightNames([10, 40, 42.5, 80, 84, 86, 200]), [{ at: 10, title: 'Первый килл' }, { at: 40, title: 'Двойной за 3 секунды, всего 3' }, { at: 80, title: 'Тройной за 6 секунд, всего 6' }, { at: 200, title: 'Последний килл, всего 7' }]);
  assert.deepEqual(fightNames([]), []);
});
