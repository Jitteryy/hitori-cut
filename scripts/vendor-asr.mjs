// Build-time only. Never contact Hugging Face from the editor or its worker.
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
const root = new URL('../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('src/gigaam-assets.json', root), 'utf8'));
const {revision, filename, sha256, size, chunkSize, parts} = manifest;
const output = new URL(`public/models/gigaam-${revision}/`, root);
const ort = new URL('public/models/ort-1.31.1/', root);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
await Promise.all([mkdir(output,{recursive:true}), mkdir(ort,{recursive:true})]);
for (const [name, hash] of Object.entries({
  'ort.wasm.min.mjs':'c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234',
  'ort-wasm-simd-threaded.mjs':'30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3',
  'ort-wasm-simd-threaded.wasm':'4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
})) {
  const bytes = await readFile(new URL(`node_modules/onnxruntime-web/dist/${name}`, root));
  if (digest(bytes) !== hash) throw new Error(`ORT 1.31.1 integrity failure: ${name}`);
  await writeFile(new URL(name, ort), bytes);
}
const path = i => new URL(`${i}.part`, output);
let complete = true;
for (let i=0;i<parts.length;i++) {
  try { if (digest(await readFile(path(i))) !== parts[i]) complete = false; }
  catch (e) { if (e.code !== 'ENOENT') throw e; complete = false; }
}
if (!complete) {
  const url = `https://huggingface.co/istupakov/gigaam-v3-onnx/resolve/${revision}/${filename}?download=true`;
  async function download() {
    for (let attempt=1;;attempt++) {
      try {
        const response = await fetch(url,{signal:AbortSignal.timeout(300_000)});
        if (!response.ok) throw new Error(`Model download HTTP ${response.status}`);
        return Buffer.from(await response.arrayBuffer());
      } catch (e) { if (attempt===3) throw e; await delay(attempt*2000); }
    }
  }
  const bytes = process.env.GIGAAM_ONNX_FILE ? await readFile(process.env.GIGAAM_ONNX_FILE) : await download();
  if (bytes.length !== size || digest(bytes) !== sha256) throw new Error('GigaAM model integrity failure');
  for (let i=0;i<parts.length;i++) {
    const part=bytes.subarray(i*chunkSize,(i+1)*chunkSize);
    if (digest(part) !== parts[i]) throw new Error(`GigaAM part integrity failure: ${i}`);
    await writeFile(path(i),part);
  }
}
console.log(`Verified Russian ASR: ${parts.length} parts, ${size} bytes; ORT Web/WASM 1.31.1`);
