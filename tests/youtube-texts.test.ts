import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OUTRO } from '../src/outro';
import type { Material, Shot, YouTubeProject } from '../src/youtube/contracts';
import { createTeller, estimate, NOTHING, PHRASES, unmarked, wordsOf, type Group, type Told } from '../src/youtube/phrases';
import { chapterList, description, srt, titleFor } from '../src/youtube/texts';

const all = Object.values(PHRASES).flat(), some: Told = { kills: 3, span: 4, knocks: 2, total: 7, fire: 2, wait: 41, all: 13, recordings: 4 };
const filled = (text: string, side: 0 | 1, told = some) => { const words = wordsOf(told); return text.replace(/\{(\w+)\}/g, (_, name: string) => words[name][side]); };

test('there are plenty of phrases and none of them twice', () => {
  assert.ok(all.length >= 120, String(all.length));
  assert.equal(new Set(all.map(p => unmarked(p.text).toLowerCase())).size, all.length);
  for (const group of ['one', 'two', 'many', 'before', 'beforeSight', 'talk'] as Group[]) assert.ok(PHRASES[group].length >= 11, group);
});

test('every word that needs it carries its stress, and every number has words', () => {
  for (const { text, card } of all) {
    const spoken = filled(text, 0);
    assert.doesNotMatch(spoken, /[{}0-9a-z]/i, text);
    for (const word of spoken.match(/[а-яё+-]+/gi)!.flatMap(w => w.split('-'))) if ((word.match(/[аеёиоуыэюя]/gi) ?? []).length > 1 && !/^(?:или|либо|нибудь)$/i.test(word)) assert.match(word, /\+[аеиоуыэюя]|ё/i, `${word} in «${text}»`);
    assert.doesNotMatch(spoken, /\+(?![аеиоуыэюя])/i, text);
    if (card) { assert.ok(filled(card, 1).length <= 24, card); assert.equal(card, card.toUpperCase()); assert.doesNotMatch(card, /\+/); }
  }
});

test('phrases are short, never tell whether the narrator is a man or a woman, and promise nothing', () => {
  for (const { text } of all) {
    const plain = unmarked(text).toLowerCase(), seconds = estimate(filled(text, 0));
    assert.ok(seconds < 5, `${seconds} s: ${text}`);
    assert.doesNotMatch(plain, /(?:^|[^а-яё])я\s+(?:\S+\s+)?[а-яё]+(?:л|ла|лся|лась)(?![а-яё])/, text);
    assert.doesNotMatch(plain, /бан|безопасн|гарант|бесплатный чит|не палится|100/, text);
  }
});

test('seeing through walls is only told by the groups that are used when it is seen', () => {
  for (const [group, list] of Object.entries(PHRASES)) if (!/Sight$/.test(group)) for (const { text } of list) assert.doesNotMatch(unmarked(text), /подсвет|сквозь|(?:^|\s)чит/i, `${group}: ${text}`);
});

test('nobody is told what a recording cannot show: another raid, or a run where a duel was', () => {
  for (const group of ['next', 'more', 'helloMany', 'sum', 'sumMany'] as Group[]) for (const { text } of PHRASES[group]) assert.doesNotMatch(unmarked(text), /рейд|матч|катк|тот же день/i, `${group}: ${text}`);
  // These lie over hurried footage and over ways where something may still have happened.
  for (const group of ['fast', 'skip', 'dry'] as Group[]) for (const { text } of PHRASES[group]) assert.doesNotMatch(unmarked(text), /беж|бег|шага|пеш|дорог|ход[ияь]|идём|идти|лут|никого|пусто/i, `${group}: ${text}`);
  // Only the best fight that began the video may be called the one from the beginning.
  for (const { text } of PHRASES.finalPlain) assert.doesNotMatch(unmarked(text), /начал|перв|тот самый|обещан/i, text);
});

test('numbers are spoken as words and shown as figures', () => {
  const words = wordsOf({ ...NOTHING, kills: 2, span: 1, total: 21, wait: 95, all: 22, recordings: 2, fire: 1 }), said = (name: string) => unmarked(words[name][0]);
  assert.deepEqual([said('kills'), said('duo'), said('in'), said('nth'), said('allKills'), said('records'), said('fire')], ['два килла', 'двое', 'за секунду', 'двадцать первый', 'двадцать два килла', 'две записи', 'секунда']);
  assert.deepEqual([words.allKills[1], words.nth[1], words.Duo[1], words.records[1]], ['22 килла', '21-й', 'Двое', '2 записи']);
  assert.match(said('wait'), /полторы минуты/);
  assert.equal(unmarked(wordsOf({ ...NOTHING, kills: 2, knocks: 3 }).duo[0]), 'двое', 'three on the ground, two of them for good: the word goes with the counter');
  assert.equal(unmarked(wordsOf({ ...NOTHING, wait: 41 }).wait[0]), 'сорок одна секунда');
  assert.equal(unmarked(wordsOf({ ...NOTHING, span: 41 }).in[0]), 'за сорок одну секунду');
});

test('a teller never repeats a phrase, tells the same for the same seed and something else for another', () => {
  const tell = (seed: number) => { const teller = createTeller(seed); return Array.from({ length: 60 }, () => teller.say(['one', 'talk'], some)!.id); };
  assert.equal(new Set(tell(1)).size, 60); assert.deepEqual(tell(1), tell(1)); assert.notDeepEqual(tell(1), tell(2));
  const teller = createTeller(3);
  assert.equal(teller.say(['talk'], some, .3), null, 'nothing fits into a third of a second');
  assert.ok(estimate(teller.say(['one'], some, 1.5)!.spoken) <= 1.5);
  while (teller.say(['ask'], some)) { /* until the group is empty */ }
  assert.equal(teller.say(['ask'], some), null);
});

test('nobody counts what is not there', () => {
  const empty = createTeller(1), none: string[] = [];
  for (let line = empty.say(['hello', 'count', 'quick', 'sum'], NOTHING); line; line = empty.say(['hello', 'count', 'quick', 'sum'], NOTHING)) none.push(line.shown);
  assert.ok(none.length); assert.ok(none.every(t => !/\d|ноль килл/.test(t)), none.join(' '));
  const quiet = createTeller(1, { counter: false }), silent = createTeller(1, { cards: true });
  for (let line = quiet.say(['one', 'knock', 'hello'], some); line; line = quiet.say(['one', 'knock', 'hello'], some)) assert.doesNotMatch(line.shown, /сч[её]тчик/i);
  for (let line = silent.say(['one', 'two'], some); line; line = silent.say(['one', 'two'], some)) assert.ok(line.card);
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

test('titles begin with a real number and fit', () => {
  for (const eliminations of [0, 1, 2, 7, 13, 120]) for (const recordings of [1, 2, 5, 8]) for (const sight of [true, false]) for (let seed = 0; seed < 12; seed++) {
    const title = titleFor({ eliminations, knocks: 6, recordings, sight }, seed);
    assert.ok(title.length <= 60, title); assert.ok(title.startsWith(eliminations ? `${eliminations} килл` : '6 нокаутов'), title); assert.match(title, /Метро Рояль/);
    if (!sight) assert.doesNotMatch(title, /подсвет|видно/);
  }
  assert.match(titleFor({ eliminations: 1, knocks: 0, recordings: 1, sight: false }), /^1 килл /);
});

test('the description is honest: real numbers, the synthetic voice, links but no names of strangers', () => {
  const material = [{ id: 'a', name: 'a.mp4', scan: { events: [{ visible: .9 }] }, clip: { url: 'https://www.kuaishou.com/short-video/abc', author: 'Чужой канал', moments: [] } }, { id: 'b', name: 'b.mp4', scan: { events: [] } }] as unknown as Material[];
  const text = description(project({ narration: [{ id: 'a', spoken: 'а', shown: 'а', style: 'calm', at: 0, seconds: 1 }] }), material);
  assert.match(text, /^2 килла в Метро Рояль/); assert.match(text, /синтезирован/); assert.match(text, /kuaishou\.com\/short-video\/abc/); assert.match(text, /https:\/\/t\.me\/hsoftt/); assert.match(text, /сквозь стены/); assert.doesNotMatch(text, /Чужой канал/);
  const plain = description(project({ outro: null, shots: [shot(120, { sourceId: 'b' })] }), material);
  assert.doesNotMatch(plain, /синтезирован|сквозь|t\.me|kuaishou|килл/);
  // In a recording of their own only the person knows it.
  assert.match(description(project({ shots: [shot(120, { sourceId: 'b' })] }), [{ ...material[1], sight: true }]), /сквозь стены/);
});
