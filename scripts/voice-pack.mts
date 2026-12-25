// Makes one file with narrations, their checked words and tunes, for «Свой файл» in «Кто говорит в роликах?» on the site.
// node node_modules/tsx/dist/cli.mjs scripts/voice-pack.mts <list.json> <out.hitori-sounds>
// list.json: {"voices":[{"file":"voice.mp3","name":"Первая","words":"voice-слова.json"}],"tunes":[{"file":"tune.mp3","name":"Мелодия","seconds":114.6}]}
// `words` is a file saved by the site (it knows its recording by the hash) or {"duration":18.1,"words":[{"start":0,"end":0.4,"text":"почему"}]}.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { createVoicePack, openVoicePack } from '../src/auto/voice-pack';
import type { SavedSound } from '../src/sound-library';
import { parseVoiceSubtitles } from '../src/subtitles';

const [list, out] = process.argv.slice(2);
if (!list || !out?.endsWith('.hitori-sounds')) { console.error('voice-pack.mts <list.json> <out.hitori-sounds>'); process.exit(1); }
const here = dirname(resolve(list)), plan = JSON.parse(await readFile(list, 'utf8'));
const files = new Map<string, File>(), sounds: SavedSound[] = [];
async function take(path: string, name: string, duration: number): Promise<string> {
  const bytes = await readFile(resolve(here, path)), id = 'sound-' + createHash('sha256').update(bytes).digest('hex'), type = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac' }[path.split('.').pop()!.toLowerCase()] ?? '';
  files.set(id, new File([bytes], basename(path), { type }));
  sounds.push({ id, name, fileName: basename(path), type, size: bytes.length, duration, createdAt: 0 });
  return id;
}
const voices = [], tunes = [];
for (const { file, name, words } of plan.voices) {
  const said = typeof words === 'string' ? JSON.parse(await readFile(resolve(here, words), 'utf8')) : words, soundId = await take(file, name, said.duration);
  if (said.sound && said.sound !== soundId) throw new Error(`${words} belongs to another recording than ${file}`);
  voices.push({ soundId, name, words: parseVoiceSubtitles({ soundId, words: said.words }).words });
}
for (const { file, name, seconds } of plan.tunes ?? []) tunes.push({ soundId: await take(file, name, seconds), name });
const pack = await createVoicePack({ voices, tunes }, { sounds, load: async id => files.get(id)! });
const back = await openVoicePack(pack);
if (back.length !== voices.length + tunes.length || back.some(p => p.use === 'voice' && !p.words)) throw new Error('The pack does not open the way it was made.');
await writeFile(out, new Uint8Array(await pack.arrayBuffer()));
console.log(`${out}: ${voices.length} narrations, ${tunes.length} tunes, ${(pack.size / 1e6).toFixed(1)} MB`);
