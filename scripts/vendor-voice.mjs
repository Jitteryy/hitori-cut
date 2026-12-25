// Build-time only: the narrator's voice for the YouTube mode. The editor and its worker never contact Hugging Face or GitHub.
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const root = new URL('../', import.meta.url);
const {revision, code, files} = JSON.parse(await readFile(new URL('src/youtube/voice-assets.json', root), 'utf8'));
const output = new URL(`public/models/voice-${revision}/`, root);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
// The dictionary keeps its packing but not its ending: some servers would unpack a .gz on the way.
const sources = {
  'model.onnx': ['model.onnx', `https://huggingface.co/egnch/tiny-voca-ru/resolve/${revision}/onnx/model.onnx?download=true`],
  'stress.bin': ['stress.txt.gz', `https://raw.githubusercontent.com/yilbegan/tiny-voca-ru/${code}/src/tiny_voca_ru/frontend/data/stress.txt.gz`],
  'accent.onnx': ['accent.onnx', `https://raw.githubusercontent.com/yilbegan/tiny-voca-ru/${code}/src/tiny_voca_ru/frontend/data/accent.onnx`],
};
async function download(url) {
  for (let attempt=1;;attempt++) {
    try {
      const response = await fetch(url,{signal:AbortSignal.timeout(300_000)});
      if (!response.ok) throw new Error(`Voice download HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (e) { if (attempt===3) throw e; await delay(attempt*2000); }
  }
}
await mkdir(output,{recursive:true});
for (const [name,{size,sha256}] of Object.entries(files)) {
  const target = new URL(name, output), [original,url] = sources[name];
  try { if (digest(await readFile(target)) === sha256) continue; }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const bytes = process.env.VOICE_FILES ? await readFile(path.join(process.env.VOICE_FILES,original)) : await download(url);
  if (bytes.length !== size || digest(bytes) !== sha256) throw new Error(`Voice integrity failure: ${name}`);
  await writeFile(target,bytes);
}
console.log(`Verified Russian voice: tiny-voca-ru ${revision.slice(0,8)}, ${Object.values(files).reduce((sum,f)=>sum+f.size,0)} bytes`);
