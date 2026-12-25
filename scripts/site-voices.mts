// Narrations of the recorded voice for reels that are made one after another: something about the cheat, a joke or two, and what leads to the card at the end.
// node --import tsx scripts/site-voices.mts <out.hitori-sounds> <number> [number ...]   (ffmpeg has to be in the path, or its place in FFMPEG)
// The file is for the first page of «Автомонтаж». It holds the very words with their times, so nothing has to be recognised there.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { suggestAccents } from '../src/auto/captions';
import { makeSiteVoices, narrationOf } from '../src/auto/site-voice';
import { createVoicePack, openVoicePack } from '../src/auto/voice-pack';
import type { SavedSound } from '../src/sound-library';
import { RATE, recorded, type NarratorPack } from '../src/youtube/narrator';

const [out, ...numbers] = process.argv.slice(2);
if (!out?.endsWith('.hitori-sounds') || !numbers.length || numbers.some(n => !/^\d+$/.test(n))) { console.error('site-voices.mts <out.hitori-sounds> <number> [number ...]'); process.exit(1); }
const root = new URL('../', import.meta.url), pack = JSON.parse(await readFile(new URL('src/youtube/narrator-pack.json', root), 'utf8')) as NarratorPack, signal = new AbortController().signal;
const decode = async (bytes: ArrayBuffer) => { const raw = execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'f32le', '-ac', '1', '-ar', `${RATE}`, 'pipe:1'], { input: new Uint8Array(bytes), maxBuffer: 1 << 26 }); return new Float32Array(new Uint8Array(raw).buffer); };
const load = async (name: string) => new Uint8Array(await readFile(new URL(`public/narrator/${name}`, root))).buffer;
const list = numbers.map(n => ({ name: `Озвучка ${n}`, says: narrationOf(Number(n), id => pack.lines[id][4] / RATE) }));
const made = await makeSiteVoices(signal, () => {}, (lines, s, tell) => recorded(lines, s, tell, { pack: async () => pack, load, decode, wait: async () => {} }), list);
if (made.length !== list.length) throw new Error('Some of the sayings could not be read.');
const files = new Map<string, File>(), sounds: SavedSound[] = [], voices = [];
for (const { name, file, seconds, words } of made) {
  const soundId = 'sound-' + createHash('sha256').update(new Uint8Array(await file.arrayBuffer())).digest('hex');
  files.set(soundId, file); sounds.push({ id: soundId, name, fileName: file.name, type: file.type, size: file.size, duration: seconds, createdAt: 0 }); voices.push({ soundId, name, words: suggestAccents(words) });
}
const whole = await createVoicePack({ voices, tunes: [] }, { sounds, load: async id => files.get(id)! });
if ((await openVoicePack(whole)).filter(p => p.use === 'voice' && p.words?.length).length !== voices.length) throw new Error('The file does not open the way it was made.');
await writeFile(out, new Uint8Array(await whole.arrayBuffer()));
for (const [i, { name, seconds }] of made.entries()) console.log(`${name}: ${seconds.toFixed(1)} s, ${list[i].says.join(' ')}`);
