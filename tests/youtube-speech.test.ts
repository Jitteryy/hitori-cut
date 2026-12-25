import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { LIMITS, StoryProblem, type Line } from '../src/youtube/contracts';
import { cardinal, ordinal, plural } from '../src/youtube/numbers';
import { checkLines, speak } from '../src/youtube/speech';
import { level, LOUDNESS, loudnessOf, PEAK, RATE, trimSilence } from '../src/youtube/speech-engine';
import { accentuate, finished, fold, readDictionary, splitSentences, tokenize, wordsToLookUp } from '../src/youtube/speech-text';
import { readable } from '../src/youtube/speech-words';

const reference = JSON.parse(readFileSync(new URL('./youtube-speech.json', import.meta.url), 'utf8')) as { words: string; sentences: [string, ...[string, string][]][] };
const sentences = (text: string) => splitSentences(finished(text));
const dictionary = readDictionary(reference.words, new Set(reference.sentences.flatMap(([text]) => sentences(text)).flatMap(s => [...wordsToLookUp(s)])));
const plain = (text: string) => text.replaceAll('+', '');

test('forty sentences get the very sounds and stresses of the original program', async () => {
  assert.ok(reference.sentences.length >= 30);
  for (const [text, ...expected] of reference.sentences) {
    const got = await Promise.all(sentences(text).map(async s => tokenize(await accentuate(s, dictionary, word => assert.fail(`${word} is not in the dictionary`)))!));
    assert.deepEqual(got.map(t => [t.ids.join(' '), t.stress.join(' ')]), expected, text);
  }
});

test('marks written by hand win, words without them get theirs from the dictionary', async () => {
  const small = readDictionary('з+амок зам+ок\n+уже уж+е\nвсё\n+его ег+о', new Set(['замок', 'уже', 'все', 'его'].map(fold)));
  assert.equal(await accentuate('Замок и зам+ок', small), 'З+амок и зам+ок');
  assert.equal(await accentuate('кот', small), 'к+от');
  assert.equal(await accentuate('абырвалг', small, () => 'абырв+алг'), 'абырв+алг', 'an unknown word is asked for');
  assert.equal(await accentuate('абырвалг', small), 'абырвалг', 'and may stay without a stress');
});

test('figures and Latin words a person types are read as Russian words', () => {
  for (const [typed, said] of [['3 килла за 5 секунд', 'три килла за пять секунд'], ['21 килл', 'двадцать один килл'], ['Забрали 2 бочки', 'Забрали две бочки']]) assert.equal(plain(readable(typed)).toLowerCase(), said.toLowerCase());
  assert.doesNotMatch(readable('Metro Royale, 7 киллов, PUBG'), /[a-z0-9]/i);
});

test('what stands around a figure decides how it is read', () => {
  const said: Record<string, string> = {
    'стал 1-м': 'стал первым', 'в 5-м': 'в пятом', '10.000 рублей': 'десять тысяч рублей', '1.000.000 рублей': 'миллион рублей', '1.5 минуты': 'одна целая пять десятых минуты',
    'на 5-й минуте': 'на пятой минуте', 'в 3-й игре': 'в третьей игре', 'в 1-й бой': 'в первый бой', '1-й и 2-й': 'первый и второй', 'осталось 2-х': 'осталось двух', '90-х': 'девяностых', '5-ти минут': 'пяти минут',
    'с 2 этажа': 'со второго этажа', 'после 2 минуты': 'после второй минуты', 'в 2 часа': 'в два часа', 'до 2 часов': 'до двух часов', 'по 2 рубля': 'по два рубля', 'с 5 раза': 'с пятого раза',
    'с 1 патроном': 'с одним патроном', '1 катка': 'одна катка', 'за 1 катку': 'за одну катку', 'к 1 патрону': 'к одному патрону', 'без 1 патрона': 'без одного патрона', 'убил 1 врага': 'убил одного врага', '1 сразу': 'один сразу', '21 килл': 'двадцать один килл',
    '1 шлем': 'один шлем', 'за 1 шлем': 'за один шлем', 'за 1 приём': 'за один приём', 'за 1 трофей': 'за один трофей', 'с 1 шлемом': 'с одним шлемом', 'с 1 пулей': 'с одной пулей', 'добил 1 патроном': 'добил одним патроном', '3-й вообще': 'третий вообще',
    'Топ 1 беру': 'Топ один беру', 'Топ 1 берём': 'Топ один берём', '1 слева и 1 справа': 'один слева и один справа', '1 сверху': 'один сверху', 'Я 1 сижу в углу': 'Я один сижу в углу', '1 меня видит': 'один меня видит', 'У 1 были гранаты': 'У одного были гранаты', 'Кто 1-й пишите': 'Кто первый пишите',
    'взял 1 гранату': 'взял одну гранату', 'прошёл 1 игру': 'прошёл одну игру', 'без 1 пули': 'без одной пули', 'снял 1 выстрелом': 'снял одним выстрелом', 'дал 1 игроку': 'дал одному игроку', 'в 1 таком бою': 'в одном таком бою', 'финал 3-й катки': 'финал третьей катки', 'в 2020-2021 году': 'в две тысячи двадцать — две тысячи двадцать первом году',
    'НЕТ': 'нет', 'Я СКАЗАЛ НЕТ': 'Я сказал нет', 'ПВО': 'пэ вэ о', 'АКМ': 'а ка эм', 'М416': 'эм четыреста шестнадцать', 'АК47': 'а ка сорок семь', 'топ1': 'топ один',
    'No1': 'номер один', '№1': 'номер один', '№ 5': 'номер пять', '2-3 минуты': 'две-три минуты', 'из 2-3 минут': 'из двух-трёх минут', '10-15 минут': 'десять — пятнадцать минут', '1-0': 'один — ноль', '5+1': 'пять плюс один', '+5': 'плюс пять', '5+ киллов': 'пять плюс киллов', '2x2': 'два на два',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(said).map(typed => [typed, plain(readable(typed))])), said);
});

test('numbers have their cases and genders', () => {
  assert.deepEqual([1, 2, 5, 11, 21, 22, 112].map(n => plural(n, 'килл', 'килла', 'киллов')), ['килл', 'килла', 'киллов', 'киллов', 'килл', 'килла', 'киллов']);
  assert.deepEqual([cardinal(2, 'nom', 'f'), cardinal(1, 'acc', 'f'), cardinal(3, 'gen'), cardinal(40, 'ins'), cardinal(21, 'acc', 'f')].map(plain), ['две', 'одну', 'трёх', 'сорока', 'двадцать одну']);
  assert.deepEqual([ordinal(3), ordinal(7), ordinal(12), ordinal(23)].map(plain), ['третий', 'седьмой', 'двенадцатый', 'двадцать третий']);
  for (let n = 0; n <= 120; n++) for (const word of cardinal(n).split(' ')) if ((plain(word).match(/[аеёиоуыэюя]/g) ?? []).length > 1) assert.match(word, /\+[аеиоуыэюя]|ё/, word);
});

test('in a phrase that is all in capitals the words are read and the short forms are spelled', () => {
  const said: Record<string, string> = {
    'УБИЛ ИЗ АКМ': 'убил из а ка эм', 'МЫ ИЗ США': 'мы из эс шэ а', 'АКМ ИЛИ М416': 'а ка эм или эм четыреста шестнадцать', 'ВЗЯЛ СВД': 'взял эс вэ дэ', 'НОВЫЙ АКМ': 'новый а ка эм', 'ВКЛЮЧИЛ ВХ': 'включил вэ ха',
    'БЕРИ НОЖ': 'бери нож', 'ВОТ МОЙ НОЖ': 'вот мой нож', 'ЭТО ОЧЕНЬ ВАЖНО': 'это очень важно', 'ВСЕ НА ДНО': 'все на дно', 'ТУТ ПВО': 'тут пэ вэ о',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(said).map(typed => [typed, plain(readable(typed))])), said);
});

test('a phrase loses its silence and always gets the same loudness', () => {
  const tone = (gain: number) => Float32Array.from({ length: RATE * 2 }, (_, i) => i < RATE * .4 || i > RATE * 1.6 ? 0 : gain * Math.sin(i / RATE * 2 * Math.PI * 220) * (.6 + .4 * Math.sin(i / 900)));
  for (const gain of [.02, .2, .9]) {
    const heard = trimSilence(tone(gain), RATE), even = level(heard, RATE);
    assert.ok(heard.length > RATE * 1.15 && heard.length < RATE * 1.5, `${heard.length / RATE} s are left`);
    assert.ok(Math.abs(loudnessOf(even, RATE) - LOUDNESS) < .7, `${loudnessOf(even, RATE)} LUFS`);
    assert.ok(even.every(v => Math.abs(v) <= PEAK + .02));
  }
  assert.equal(trimSilence(new Float32Array(RATE), RATE).length, 0);
});

const line = (spoken: string): Line => ({ id: 'a', spoken, shown: plain(spoken), style: 'calm' });
test('phrases that are too long are named, phrases without words are left out', async () => {
  assert.throws(() => checkLines([line('коротко'), line('слово '.repeat(60))]), (e: unknown) => e instanceof StoryProblem && /Фраза 2/.test(e.message) && e.message.includes(String(LIMITS.phrase)));
  assert.equal(checkLines([line('+'.repeat(300) + 'а')]).length, 1, 'marks do not count');
  assert.deepEqual(checkLines([line(''), line('...'), line('Да.')]).map(l => l.spoken), ['Да.']);
  assert.deepEqual(await speak([line('—')], new AbortController().signal, () => {}), []);
  await assert.rejects(speak([line('Да.')], AbortSignal.abort(), () => {}), { name: 'AbortError' });
});

test('the voice is part of the site: pinned, checked while building, and never fetched from elsewhere', () => {
  const root = new URL('../', import.meta.url), assets = JSON.parse(readFileSync(new URL('src/youtube/voice-assets.json', root), 'utf8')), scripts = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).scripts;
  assert.match(assets.revision, /^[0-9a-f]{40}$/);
  assert.ok(JSON.stringify(assets).match(/[0-9a-f]{64}/g)!.length >= 3, 'every file has a checksum');
  assert.match(scripts.prebuild, /vendor-voice/); assert.match(scripts.predev, /vendor-voice/);
  assert.match(readFileSync(new URL('.gitignore', root), 'utf8'), /public\/models\/voice-\*/);
  for (const name of readdirSync(new URL('src/youtube/', root)).filter(n => n.startsWith('speech'))) assert.ok(!/['"`]https?:/i.test(readFileSync(new URL(`src/youtube/${name}`, root), 'utf8')), `${name} has an address of its own`);
});
