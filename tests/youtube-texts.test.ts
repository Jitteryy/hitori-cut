import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OUTRO } from '../src/outro';
import type { Material, Shot, YouTubeProject } from '../src/youtube/contracts';
import { dice, estimate, kills, unmarked } from '../src/youtube/phrases';
import { chapterList, description, srt, textFile } from '../src/youtube/texts';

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
  assert.match(text, /Целая катка по порядку, 2 килла/); assert.match(text, /Киллы по времени:\n00:00 Начало катки\n00:05 Первый килл/); assert.match(text, /синтезирован/); assert.match(text, /kuaishou\.com\/short-video\/abc/); assert.match(text, /https:\/\/t\.me\/hsoftt/); assert.doesNotMatch(text, /Чужой канал|unused|Музыка/);
  const plain = description(project({ outro: null, shots: [shot(120, { sourceId: 'x' })] }), material); assert.doesNotMatch(plain, /синтезирован|t\.me|kuaishou|\d килл/); assert.doesNotMatch(text + plain, /без бан|не банят|безопасн|гарант/i);
  const file = textFile({ title: 'Т', description: text, tags: 'метро' }); assert.ok(file.startsWith('НАЗВАНИЕ\r\nТ\r\n\r\nОПИСАНИЕ\r\n')); assert.match(file, /ТЕГИ\r\nметро/); assert.doesNotMatch(textFile({ title: 'Т', description: 'о' }), /ТЕГИ/);
});
