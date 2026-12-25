import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { keepOldFiles } from '../scripts/keep-old-files.mjs';

const SITE = 'https://a.b/hitori-cut/', NOW = 1_798_000_000_000, DAY = 86_400_000;
/** One version of the site on the disk and the one before it on the net. */
async function deploy(own: string[], live: Record<string, string>, now = NOW, most?: number) {
  const root = await mkdtemp(path.join(tmpdir(), 'site-')), asked: string[] = [];
  try {
    for (const name of own) { await mkdir(path.join(root, path.dirname(name)), { recursive: true }); await writeFile(path.join(root, name), `new ${name}`); }
    await keepOldFiles({ root, site: SITE, now, ...(most ? { most } : {}), get: (async (url: string) => { const name = String(url).slice(SITE.length); asked.push(name); return name in live ? new Response(live[name]) : new Response('', { status: 404 }); }) as typeof fetch });
    const list = await readFile(path.join(root, 'files.json'), 'utf8'), files = (JSON.parse(list) as { files: Record<string, number> }).files;
    return { list, files, asked, text: Object.fromEntries(await Promise.all(Object.keys(files).map(async name => [name, await readFile(path.join(root, name), 'utf8')]))) as Record<string, string> };
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('a new version takes the files of the last days along, so that a page that is still open goes on', async () => {
  const first = await deploy(['assets/scan-1.js', 'narrator/a-1.ogg'], { 'sw.js': 'const URLS=["/hitori-cut/","/hitori-cut/assets/scan-0.js","/hitori-cut/index.html","/hitori-cut/assets/../x.js"];', 'assets/scan-0.js': 'old' });
  assert.deepEqual(first.files, { 'assets/scan-1.js': NOW, 'narrator/a-1.ogg': NOW, 'assets/scan-0.js': NOW }); assert.equal(first.text['assets/scan-0.js'], 'old');
  const second = await deploy(['assets/scan-2.js', 'narrator/a-1.ogg'], { 'files.json': first.list, ...first.text }, NOW + 2 * DAY);
  assert.deepEqual(Object.keys(second.files).sort(), ['assets/scan-0.js', 'assets/scan-1.js', 'assets/scan-2.js', 'narrator/a-1.ogg']); assert.equal(second.text['narrator/a-1.ogg'], 'new narrator/a-1.ogg'); assert.ok(!second.asked.includes('narrator/a-1.ogg'));
  const third = await deploy(['assets/scan-3.js'], { 'files.json': second.list, ...second.text }, NOW + 4 * DAY);
  assert.deepEqual(Object.keys(third.files).sort(), ['assets/scan-2.js', 'assets/scan-3.js', 'narrator/a-1.ogg'], 'after three days nobody asks for them any more');
});
test('a site that does not answer breaks no build, and the old files never grow without an end', async () => {
  assert.deepEqual(Object.keys((await deploy(['assets/x.js'], {})).files), ['assets/x.js']);
  const old = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`assets/o-${i}.js`, 'x'.repeat(100)]));
  const { files } = await deploy(['assets/x.js'], { 'files.json': JSON.stringify({ files: Object.fromEntries(Object.keys(old).map((n, i) => [n, NOW - i])) }), ...old }, NOW, 1000);
  assert.ok(Object.keys(files).length <= 11 && 'assets/o-0.js' in files);
});
