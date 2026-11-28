// Run after npm install, before vite build: node scripts/vendor-audio.mjs
// Default: both supported models. Use --model=mrx for an MRX-only distribution.
// Network access happens only at build time; browser inference stays same-origin.
import { mkdir, readFile, writeFile, copyFile, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { models, REVISIONS } from '@audio/neural-separate';
const root = fileURLToPath(new URL('../', import.meta.url));
const pins = {
  mrx: { revision: 'dedc823a0bea2ed085d19e8b7f32589d35169ee8', sha256: 'd876c92d224f5d8cd2207d528b23369da895a6de71fb24132416fcb16f9f8424', bytes: 31287081, license: 'MIT', documents: {
    LICENSE: '30bc570d294d0a703a0ebe37d7bb37c360d4f9d1dbe707eead3c805b13fca759',
    'README.md': '38fb5014059ba5024cf90653d190b7d2257155d2a26261e10f5f377130f3055f',
  } },
  tiger: { revision: '1c959ab7ff8794dc5663b104ba301687ab95d2ab', sha256: '2189859ac7e89cf4d9d284c6f393e737aaa2b3233ed7ee424ad622012bce7bca', bytes: 7320735, license: 'Apache-2.0', documents: {
    LICENSE: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    'README.md': '042c14d13417f09257247cd00e90725fe3f6d6eb7c99f758099e164983a25117',
  } },
};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function packageVersion(name, expected) {
  const pkg = JSON.parse(await readFile(root + 'node_modules/' + name + '/package.json', 'utf8'));
  if (pkg.version !== expected) throw new Error(`Expected ${name}@${expected}, found ${pkg.version}. Re-audit before changing pins.`);
}
await packageVersion('@audio/neural-separate', '0.7.1');
await packageVersion('onnxruntime-web', '1.31.1');
const selected = process.argv.includes('--model=mrx') ? ['mrx'] : ['mrx', 'tiger'];
await mkdir(root + 'public/licenses', { recursive: true });
await mkdir(root + 'public/onnx', { recursive: true });
const manifest = { separator: '0.7.1', runtime: '1.31.1', models: {}, runtimeFiles: {} };
for (const name of selected) {
  const pin = pins[name], preset = models[name];
  if (REVISIONS[name] !== pin.revision || preset.sha256 !== pin.sha256) throw new Error(`Upstream ${name} metadata changed.`);
  const base = `https://huggingface.co/${preset.repo}/resolve/${pin.revision}/`;
  const folder = root + `public/audio-models/${name}/`;
  await mkdir(folder, { recursive: true });
  const path = folder + preset.file;
  let bytes;
  try { bytes = await readFile(path); } catch { /* first installation */ }
  if (!bytes || bytes.length !== pin.bytes || digest(bytes) !== pin.sha256) {
    const response = await fetch(base + preset.file, { signal: AbortSignal.timeout(300000) });
    if (!response.ok) throw new Error(`Model download failed: ${response.status} ${base}`);
    bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== pin.bytes || digest(bytes) !== pin.sha256) throw new Error(`SHA-256 mismatch for ${name}; refusing to publish.`);
    try { await writeFile(path + '.partial', bytes); await rename(path + '.partial', path); }
    finally { await rm(path + '.partial', { force: true }); }
  }
  for (const [source, target] of [['LICENSE', `audio-${name}-${pin.license}.txt`], ['README.md', `audio-${name}-MODEL-CARD.md`]]) {
    const path = root + 'public/licenses/' + target;
    const expected = pin.documents[source];
    let document;
    try { document = await readFile(path); } catch { /* first installation */ }
    // Verified local documents make repeated installs deterministic and offline.
    if (!document || digest(document) !== expected) {
      const response = await fetch(base + source, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`Required ${name} notice failed: ${response.status}`);
      document = new Uint8Array(await response.arrayBuffer());
      if (digest(document) !== expected) throw new Error(`Required ${name} document checksum mismatch: ${source}`);
      await writeFile(path, document);
    }
  }
  manifest.models[name] = { file: `${name}/${preset.file}`, ...pin, source: base + preset.file };
  console.log(`${name}: ${bytes.length} bytes; SHA-256 verified (${pin.license})`);
}
// The threaded-named SIMD binary also supports numThreads=1 without SharedArrayBuffer.
// Serve its loader beside it: ORT 1.31 resolves the .mjs dynamically from wasmPaths.
for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  const bytes = await readFile(root + 'node_modules/onnxruntime-web/dist/' + name);
  await copyFile(root + 'node_modules/onnxruntime-web/dist/' + name, root + 'public/onnx/' + name);
  manifest.runtimeFiles[name] = { bytes: bytes.length, sha256: digest(bytes) };
  console.log(`${name}: ${bytes.length} bytes`);
}
for (const [source, target] of [
  ['@audio/neural-separate/NOTICE', 'audio-neural-separate-NOTICE.txt'],
]) {
  await copyFile(root + 'node_modules/' + source, root + 'public/licenses/' + target);
}
// ORT's npm web package omits license files. Fetch Microsoft's pinned release
// notices at build time from the repository mirror, verifying their content too.
for (const [source, target, hash] of [
  ['LICENSE', 'audio-onnxruntime-MIT.txt', '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c'],
  ['ThirdPartyNotices.txt', 'audio-onnxruntime-ThirdPartyNotices.txt', '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3'],
]) {
  const path = root + 'public/licenses/' + target;
  let bytes;
  try { bytes = await readFile(path); } catch { /* first installation */ }
  if (!bytes || digest(bytes) !== hash) {
    const response = await fetch(`https://cdn.jsdelivr.net/gh/microsoft/onnxruntime@v1.31.1/${source}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`ORT license download failed: ${source}`);
    bytes = new Uint8Array(await response.arrayBuffer());
    if (digest(bytes) !== hash) throw new Error(`ORT notice checksum mismatch: ${source}`);
    await writeFile(path, bytes);
  }
}
// These packages use package.json license declarations but ship no LICENSE file.
const mit = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n`;
const notices = [];
for (const name of ['@audio/neural-runtime', '@audio/resample-sinc', 'fourier-transform']) {
  const pkg = JSON.parse(await readFile(root + 'node_modules/' + name + '/package.json', 'utf8'));
  let license;
  try { license = await readFile(root + 'node_modules/' + name + '/LICENSE', 'utf8'); }
  catch { license = `Copyright ${typeof pkg.author === 'string' ? pkg.author : pkg.author?.name || 'the package authors'}\n\n${mit}`; }
  if (pkg.license !== 'MIT') throw new Error(`Review license for ${name}: ${pkg.license}`);
  notices.push(`${name}@${pkg.version}\n${pkg.repository?.url || pkg.repository || ''}\n${license}`);
}
await writeFile(root + 'public/licenses/audio-dsp-MIT.txt', notices.join('\n\n---\n\n'));
await writeFile(root + 'public/audio-models/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log('Audio assets ready. Include public/audio-models, public/onnx and public/licenses in the deployment/offline build.');
