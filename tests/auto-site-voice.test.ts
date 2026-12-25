import assert from 'node:assert/strict';
import test from 'node:test';
import { BREATH, joinSayings, makeSiteVoices, SITE_VOICES } from '../src/auto/site-voice';
import { MAX_VOICE, MIN_VOICE } from '../src/auto/kit';
import { parseVoiceSubtitles } from '../src/subtitles';
import { SAYINGS } from '../src/youtube/bragger';
import type { Line, Spoken } from '../src/youtube/contracts';
import { hashOf, RATE, timesOf } from '../src/youtube/narrator';
import pack from '../src/youtube/narrator-pack.json';

const texts = new Map(Object.values(SAYINGS).flat().map(s => [s.id, s.text])), lines = pack.lines as unknown as Record<string, [string, number, number, number, number, number[]]>;
/** The recorded phrases without their sound: every length and every word is the real one. */
const say = async (wanted: readonly Line[]) => new Map(wanted.map(({ id, spoken }): [string, Spoken] => [id, { id, pcm: new Float32Array(lines[id][4]).fill(.1), rate: RATE, words: timesOf(spoken, lines[id][5]) }]));

test('every ready narration is recorded, as long as a reel and says nothing twice', async () => {
  const ids = SITE_VOICES.flatMap(v => v.says);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.equal(hashOf(texts.get(id)!), lines[id]?.[0], id);
  // The link of a reel is not in the description, and the card at the end shows where to go.
  for (const id of ids) assert.doesNotMatch(texts.get(id)!, /опис|ссылк|к\+?атк[аи] зак/i, id);
  const made = await makeSiteVoices(new AbortController().signal, () => {}, say);
  assert.equal(made.length, SITE_VOICES.length);
  for (const { name, seconds, file, words } of made) {
    assert.ok(seconds > 15 && seconds < 20 && seconds > MIN_VOICE && seconds < MAX_VOICE, `${name}: ${seconds}`);
    assert.equal(file.size, 44 + Math.round(seconds * RATE) * 2);
    assert.ok(words.length > seconds * 1.5 && words.at(-1)!.end <= seconds + .05, name);
    // What the captions refuse would stop the setup.
    assert.equal(parseVoiceSubtitles({ soundId: `sound-${'a'.repeat(64)}`, words }).words.length, words.length);
    assert.ok(words.every(w => !/[.,:;!«»]$/.test(w.text)), name);
  }
});

test('the words of the second saying stand where it sounds, and a lost saying takes only its narration along', async () => {
  const one = { id: 'a', pcm: new Float32Array(RATE), rate: RATE, words: [{ word: 'Раз,', from: 0, to: 1.02 }] }, two = { id: 'b', pcm: new Float32Array(RATE), rate: RATE, words: [{ word: 'два?', from: .5, to: .9 }, { word: '-', from: .9, to: .95 }] };
  const { pcm, words } = joinSayings([one, two]);
  assert.equal(pcm.length, 2 * RATE + Math.round(BREATH * RATE));
  assert.deepEqual(words.map(w => [w.text, +w.start.toFixed(2), +w.end.toFixed(2)]), [['Раз', 0, 1.02], ['два?', +(1.5 + BREATH).toFixed(2), +(1.9 + BREATH).toFixed(2)]]);
  const made = await makeSiteVoices(new AbortController().signal, () => {}, async wanted => { const all = await say(wanted); all.delete(SITE_VOICES[1].says[2]); return all; });
  assert.deepEqual(made.map(v => v.name), SITE_VOICES.filter((_, i) => i !== 1).map(v => v.name));
});
