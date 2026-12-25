// Build-time only: the small network that cuts the hero out for the covers of the YouTube mode. The editor never contacts GitHub for it.
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
const root = new URL('../', import.meta.url);
const {file, size, sha256} = JSON.parse(await readFile(new URL('src/youtube/hero-assets.json', root), 'utf8'));
const output = new URL(`public/models/cutout-${sha256.slice(0,12)}/`, root), target = new URL(file, output);
// U2-Net (small) by Xuebin Qin and others, Apache-2.0, in the ONNX form that the rembg project has published since 2020.
const source = `https://github.com/danielgatis/rembg/releases/download/v0.0.0/${file}`;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function download() {
  for (let attempt=1;;attempt++) {
    try {
      const response = await fetch(source,{signal:AbortSignal.timeout(120_000)});
      if (!response.ok) throw new Error(`Cut-out model download HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (e) { if (attempt===3) throw e; await delay(attempt*2000); }
  }
}
await mkdir(output,{recursive:true});
const kept = await readFile(target).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
if (!kept || digest(kept) !== sha256) {
  const bytes = process.env.HERO_ONNX_FILE ? await readFile(process.env.HERO_ONNX_FILE) : await download();
  if (bytes.length !== size || digest(bytes) !== sha256) throw new Error('Cut-out model integrity failure');
  await writeFile(target,bytes);
}
console.log(`Verified cut-out model: ${file}, ${size} bytes`);
