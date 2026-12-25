import test from 'node:test';
import assert from 'node:assert/strict';
import { SAYINGS } from '../src/youtube/bragger';
import { areaOf, planEffects, type Effect } from '../src/youtube/effects';
import { montageOf } from '../src/youtube/montage';
import { timesOf, wordsOf } from '../src/youtube/narrator';
import pack from '../src/youtube/narrator-pack.json';
import { unmarked } from '../src/youtube/phrases';
import { APART, areaOfPunch, KEEP, layPunch, LEAST, LOOKS, placePunches, punchesOf, touch, withPunches, type Measure, type Under } from '../src/youtube/punch';
import { CHOICES, MOST_WORDS, plainWord, punchOf, screenWord } from '../src/youtube/punch-lines';
import { createPunchPainter } from '../src/youtube/punch-paint';
import { LOOK, marksIn, momentsToLook, sightAt, sightsOf } from '../src/youtube/punch-sight';
import { place } from '../src/youtube/timeline';
import type { Narration, Punch, YouTubeProject } from '../src/youtube/contracts';

const said = (text: string) => { const part = punchOf(text); return part && wordsOf(text).slice(part.from, part.to).map(screenWord).join(' '); };
/** About as wide as the heavy letters of the film are. */
const measure: Measure = text => [...text].reduce((sum, c) => sum + (c === ' ' ? .3 : /[ШЩЮЖМФЫ]/.test(c) ? 1.08 : /[ГТ1!-]/.test(c) ? .66 : .84), 0);
const all = Object.values(SAYINGS).flat(), entries = (pack as unknown as { lines: Record<string, [string, number, number, number, number, number[]]> }).lines;

test('the punch line of a phrase: chosen by hand, otherwise its last short clause', () => {
  assert.equal(said('Короля узнают не по короне. Короля узнают по тишине вокруг.'), 'ПО ТИШИНЕ ВОКРУГ');
  assert.equal(said('Первый готов! Остальные, занимайте очередь!'), 'ЗАНИМАЙТЕ ОЧЕРЕДЬ!', 'a rule');
  assert.equal(said('Он бежал, бежал и потом споткнулся о большой камень.'), 'СПОТКНУЛСЯ О БОЛЬШОЙ КАМЕНЬ', 'the last words of a long clause');
  assert.equal(said('Это единственное, что я сегодня отдаю бесплатно.'), null);
  assert.equal(said('Ну.'), null); assert.equal(said(''), null);
  assert.ok(punchOf('Короля узнают по тишине вокруг.')!.worth > punchOf('Остальные, занимайте очередь!')!.worth);
});
test('nearly every saying has one, most of them by hand, and none is longer than four words', () => {
  const parts = all.map(s => punchOf(unmarked(s.text)));
  assert.ok(parts.filter(Boolean).length > all.length * .95); assert.ok(parts.filter(p => p?.worth === 3).length >= 80);
  for (const [i, p] of parts.entries()) if (p) { const words = wordsOf(all[i].text).slice(p.from, p.to); assert.ok(words.length && words.length <= MOST_WORDS, all[i].id); assert.ok(words.every(w => screenWord(w)), all[i].id); assert.doesNotMatch(words.join(' '), /бесплат|бан\b/i); }
  assert.ok(CHOICES.every(c => c.length <= MOST_WORDS && c.every(w => w && w === plainWord(w))));
  // A choice that nobody says is harmless, but many of them would mean that the list is old.
  const texts = all.map(s => ` ${wordsOf(s.text).map(plainWord).join(' ')} `); assert.ok(CHOICES.filter(c => texts.some(t => t.includes(` ${c.join(' ')} `))).length > CHOICES.length * .7);
});

/** A film that tells every recorded saying once, one after another. */
const film = (): { project: YouTubeProject; spoken: { id: string; words: ReturnType<typeof timesOf> }[] } => {
  const narration: Narration[] = [], spoken: { id: string; words: ReturnType<typeof timesOf> }[] = []; let at = 2;
  for (const s of all.filter((s, i) => i % 3 === 0 && entries[s.id] && !s.text.includes('{'))) { const seconds = entries[s.id][4] / 48000; narration.push({ id: s.id, spoken: s.text, shown: unmarked(s.text), style: 'lively', at, seconds }); spoken.push({ id: s.id, words: timesOf(s.text, entries[s.id][5]) }); at += seconds + .7; }
  const seconds = Math.ceil(at + 12);
  return { spoken, project: { version: 1, width: 1920, height: 1080, fps: 30, narration, cards: [{ kind: 'chapter', at: 100, seconds: 3, text: 'Катка 2' }], cues: [], chapters: [], music: null, gameUnder: .4, logoOpacity: 1, counter: true, outro: null, title: 'Проба', whole: true, effects: 'normal', calm: [{ from: 0, to: seconds, what: 'way' }],
    shots: [{ id: 's', sourceId: 'a', from: 0, to: seconds, speed: 1, sound: 1, kills: Array.from({ length: 30 }, (_, i) => 20 + i * 31) }] } };
};
test('punch lines come with the voice, far enough from each other and from every other text', () => {
  const { project, spoken } = film(), made = withPunches(project, spoken), punches = made.punches!, end = project.shots[0].to;
  assert.ok(punches.length > end / 40, `${punches.length} in ${end} s`);
  punches.forEach((p, i) => {
    if (i) assert.ok(p.at - punches[i - 1].at >= APART - 1e-6);
    const line = project.narration.find(n => n.id === p.id)!, words = spoken.find(s => s.id === p.id)!.words;
    for (const w of p.words) assert.ok(words.some(o => screenWord(o.word) === w.text && Math.abs(line.at + o.from - w.at) < .002), `${p.id} ${w.text} is not heard then`);
    assert.ok(p.words.every((w, k) => !k || w.at >= p.words[k - 1].at) && p.words.at(-1)!.at < p.at + p.seconds - .5, 'time to read');
    assert.ok(p.at + p.seconds < 100 || p.at > 103, 'not over a card');
  });
  assert.equal(new Set(punches.map(p => p.words.map(w => w.text).join(' '))).size, punches.length);
  // A comic card without a number gives way, everything else of the montage stays as it was.
  const before = montageOf(project, place(project)), after = montageOf(made, place(made)), read = after.filter(e => ['stamp', 'comic', 'ring', 'wipe', 'replay', 'freeze'].includes(e.kind));
  assert.deepEqual(before.filter(e => e.kind !== 'comic'), after.filter(e => e.kind !== 'comic')); assert.ok(before.length > after.length, 'some gave way');
  for (const p of punches) assert.ok(!read.some(e => e.at < p.at + p.seconds && p.at < e.at + e.seconds), `${p.id} beside another text`);
  // Words the person has changed have no times: they are heard only.
  assert.equal(withPunches(project, spoken.map(({ id }) => ({ id }))).punches, undefined); assert.deepEqual(withPunches(made, spoken), made, 'once is enough');
  assert.deepEqual(punchesOf({ ...project, outro: { seconds: end } as never }, spoken, [], end), []);
});

const punch = (text: string, at = 0, enemy = false): Punch => ({ id: enemy ? 'before-1' : 'boast-1', at, seconds: 2.4, words: text.split(' ').map((w, i) => ({ text: w, at: at + i * .3 })), ...(enemy ? { enemy: true } : {}) });
const TEXTS = ['ВОСПОМИНАНИЯ', 'И ТЫ БОГ', 'РАСТЯГИВАЮ УДОВОЛЬСТВИЕ', 'ВСЕМ ВОКРУГ СТАНОВИТСЯ ХУЖЕ', 'А ВОТ И КЛИЕНТ', 'ШАНСОВ НЕТ', 'ПРЕКРАСНО СЕБЯ ЧУВСТВУЮ', 'НЕ СПИ', 'КРИЧАТ ДРУГИЕ', 'НИКОМУ НЕ СКАЖУ'];
test('every look fits its box, and its letters can be read on a phone', () => {
  for (const look of LOOKS) for (const text of TEXTS) for (const [w, h] of [[.83, .24], [.62, .29], [.47, .25]]) {
    const laid = layPunch(punch(text), look, w, h, measure); if (!laid) continue;
    assert.ok(laid.width <= w * 1.001 && laid.height <= h * 1.001, `${look} ${text} ${laid.width} ${laid.height}`); assert.ok(laid.size >= LEAST && laid.pieces.every(p => p.size >= laid.size - 1e-9));
    assert.equal(laid.pieces.map(p => p.text).join(' '), text); assert.ok(laid.pieces.every(p => p.x >= -laid.width / 2 - 1e-9 && p.x + p.width <= laid.width / 2 + 1e-9));
  }
  assert.ok(TEXTS.every(text => LOOKS.some(look => layPunch(punch(text), look, .853, .24, measure))));
});
test('the looks take turns, and nothing that matters is ever covered', () => {
  const punches = Array.from({ length: 60 }, (_, i) => punch(TEXTS[i % TEXTS.length], i * 13, i % 4 === 0)), effects = planEffects({ seconds: 800, kills: Array.from({ length: 40 }, (_, i) => 5 + i * 19.3) }, { seed: 3, energy: 'max' });
  /** Enemies walk through the picture. */
  const under = (p: Punch): Under => { const x = .3 + p.at * .037 % .45, y = .25 + p.at * .013 % .35, aim = momentsToLook(p).map((at, i) => ({ at, x: x + i * .01, y, width: .03, height: .1 })); return { areas: aim.map(a => ({ left: a.x - .015, right: a.x + .015, top: a.y - .05, bottom: a.y + .05 })), aim }; };
  const placed = placePunches(punches, effects, measure, under, 7);
  assert.ok(placed.length > punches.length * .8, `${placed.length}`); assert.equal(new Set(placed.map(p => p.look)).size, LOOKS.length, 'all four looks'); assert.deepEqual(placed, placePunches(punches, effects, measure, under, 7));
  placed.forEach((p, i) => {
    const mine = areaOfPunch(p), names = `${p.look} at ${p.at}`; if (i) assert.notEqual(p.look, placed[i - 1].look, names);
    assert.ok(mine.left > 0 && mine.right < 1 && mine.top > 0 && mine.bottom < 1, names); for (const area of [...KEEP, ...under(p).areas]) assert.ok(!touch(mine, area), names);
    for (const e of effects as Effect[]) { const area = areaOf(e); if (area && e.at < p.at + p.seconds && p.at < e.at + e.seconds) assert.ok(!touch(mine, area), `${names} over ${e.kind}`); }
    assert.equal(p.look === 'label', !!p.aim, names);
  });
  assert.ok(placed.filter(p => p.look === 'label').every(p => p.enemy), 'an arrow only when he is spoken of');
  // Enemies everywhere: then the joke is only heard.
  assert.deepEqual(placePunches(punches, [], measure, () => ({ areas: [{ left: 0, right: 1, top: 0, bottom: 1 }] }), 7), []);
  assert.ok(placePunches(punches, [], measure, () => ({ areas: [] }), 7).every(p => p.look !== 'label'), 'no arrow into nothing');
});

const picture = (draw: (set: (x: number, y: number, colour: readonly number[]) => void) => void): Uint8ClampedArray => { const { width: w, height: h } = LOOK, data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) data.set([92 + i % 7, 104 + i % 5, 70, 255], i * 4); draw((x, y, c) => data.set([...c, 255], (y * w + x) * 4)); return data; };
const box = (set: (x: number, y: number, c: readonly number[]) => void, left: number, top: number, right: number, bottom: number, c: readonly number[]) => { for (let x = left; x <= right; x++) { set(x, top, c); set(x, bottom, c); } for (let y = top; y <= bottom; y++) { set(left, y, c); set(right, y, c); } };
test('the boxes of a cheat are found, blood and grass are not taken for one', () => {
  const marks = marksIn(picture(set => { box(set, 600, 200, 640, 290, [20, 235, 30]); box(set, 300, 220, 330, 280, [225, 25, 45]); })), sure = marks.filter(m => m.sure);
  assert.equal(sure.length, 2); const green = sure.find(m => m.left > .5)!; assert.ok(Math.abs((green.left + green.right) / 2 - 620 / 960) < .012 && Math.abs((green.top + green.bottom) / 2 - 245 / 540) < .02);
  assert.deepEqual(marksIn(picture(() => {})), []);
  const blood = marksIn(picture(set => { for (let y = 0; y < 90; y++) for (let x = 0; x < 90; x++) if (Math.hypot(x - 45, y - 45) < 44) set(500 + x, 300 + y, [170 - Math.hypot(x - 45, y - 45) * 2, 20, 20]); })); assert.ok(blood.every(m => !m.sure));
  // The box moves on, another one stands further away: the arrow stays with the one it began with.
  const looks = [0, 1, 2, 3, 4].map(i => ({ at: i * .5, marks: marksIn(picture(set => { box(set, 500 + i * 20, 200, 530 + i * 20, 280, [20, 235, 30]); box(set, 200, 380, 230, 440, [20, 235, 30]); })) })), { aim, areas } = sightsOf(looks);
  assert.equal(aim!.length, 5); assert.ok(Math.abs(sightAt(aim!, .75).x - 545 / 960) < .015); assert.ok(sightAt(aim!, -1).at === 0 && sightAt(aim!, 9).at === 2); assert.equal(areas.length, 10);
  assert.equal(sightsOf(looks.map((l, i) => i === 2 ? { ...l, marks: [] } : l)).aim, undefined, 'he was gone for a moment');
});
test('the painter shows a word only when it is heard and clears up behind itself', () => {
  let made = 0, live = 0; const drawn: string[] = [];
  const make = () => { made++; live++; const canvas = { _w: 9, set width(v: number) { if (v === 1 && this._w !== 1) live--; this._w = v; }, get width() { return this._w; }, height: 9 }; const ctx: unknown = new Proxy({ canvas }, { get: (t, k) => k === 'canvas' ? canvas : k in t ? t[k as never] : k === 'measureText' ? (s: string) => ({ width: s.length }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : (...a: unknown[]) => { if (k === 'fillText') drawn.push(String(a[0])); }, set: (t, k, v) => { (t as never as Record<string, unknown>)[k as string] = v; return true; } }); return { getContext: () => ctx } as never; };
  const placed = placePunches([punch('КРИЧАТ ДРУГИЕ', 10), punch('И ТЫ БОГ', 30), punch('ШАНСОВ НЕТ', 50)], [], measure, () => ({ areas: [] }), 5), painter = createPunchPainter(placed, 1920, 1080, make as never), screen = (make as () => { getContext(): never })().getContext();
  assert.equal(placed.length, 3); assert.equal(painter.key(9), ''); painter.draw(screen, 9); assert.equal(made, 1);
  painter.draw(screen, 10.1); assert.ok(drawn.includes('КРИЧАТ') && !drawn.includes('ДРУГИЕ')); painter.draw(screen, 10.5); assert.ok(drawn.includes('ДРУГИЕ')); assert.notEqual(painter.key(10.1), painter.key(10.15)); assert.equal(painter.key(11.2), painter.key(11.3), 'it stands');
  const before = made; painter.draw(screen, 11.2); assert.equal(made, before, 'drawn once'); painter.draw(screen, 13); assert.equal(live, 1, 'nothing is kept'); painter.draw(screen, 50.5); painter.dispose(); assert.equal(live, 1);
});
