import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const script = fileURLToPath(new URL('../scripts/keep-parts.mjs', import.meta.url)), DAY = 86_400_000;
/** The site as it is published: a build of today goes over what stands there. */
async function rooms() {
  const files = new Map<string, string>(), asked: string[] = [];
  const server: Server = createServer((q, r) => {
    const name = new URL(q.url!, 'http://x').pathname.slice(1), body = files.get(name); asked.push(name);
    if (body === undefined) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': body.startsWith('<') ? 'text/html' : 'text/javascript' }); r.end(body);
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  async function publish(parts: Record<string, string>, now: number) {
    const room = mkdtempSync(join(tmpdir(), 'parts-')); mkdirSync(join(room, 'dist/assets'), { recursive: true });
    for (const [name, text] of Object.entries(parts)) writeFileSync(join(room, 'dist/assets', name), text);
    writeFileSync(join(room, 'dist/sw.js'), 'const FILES=' + JSON.stringify(Object.keys(parts).map(name => ['/hitori-cut/assets/' + name, 'sum'])));
    const { stdout } = await promisify(execFile)(process.execPath, [script, site], { cwd: room, env: { ...process.env, KEEP_NOW: String(now) } });
    files.clear(); for (const name of readdirSync(join(room, 'dist/assets'))) files.set('assets/' + name, readFileSync(join(room, 'dist/assets', name), 'utf8'));
    for (const name of ['sw.js', 'earlier-parts.json']) files.set(name, readFileSync(join(room, 'dist', name), 'utf8'));
    rmSync(room, { recursive: true, force: true }); return { stdout, there: [...files.keys()].filter(name => name.startsWith('assets/')).map(name => name.slice(7)).sort() };
  }
  return { files, asked, publish, close: () => new Promise(done => server.close(done)) };
}

test('an open tab finds the parts of its build for two days after the next one, then they go', async t => {
  const site = await rooms(); t.after(site.close);
  assert.deepEqual((await site.publish({ 'index-1.js': 'one', 'same-0.js': 'same' }, DAY)).there, ['index-1.js', 'same-0.js']);
  // Five days later that build is still the one on the site: its time begins only when it is replaced.
  assert.deepEqual((await site.publish({ 'index-2.js': 'two', 'same-0.js': 'same' }, 6 * DAY)).there, ['index-1.js', 'index-2.js', 'same-0.js']);
  assert.equal(site.files.get('assets/index-1.js'), 'one');
  assert.deepEqual((await site.publish({ 'index-3.js': 'three', 'same-0.js': 'same' }, 7 * DAY)).there, ['index-1.js', 'index-2.js', 'index-3.js', 'same-0.js']);
  assert.deepEqual((await site.publish({ 'index-4.js': 'four' }, 8.5 * DAY)).there, ['index-2.js', 'index-3.js', 'index-4.js', 'same-0.js']);
});

test('a front page in place of a lost part, a strange list and a silent site never spoil the new build', async t => {
  const site = await rooms(); t.after(site.close);
  await site.publish({ 'index-1.js': 'one', 'lost-1.js': 'lost' }, DAY); site.files.set('assets/lost-1.js', '<!doctype html>');
  site.files.set('earlier-parts.json', JSON.stringify([{ until: 9 * DAY, files: ['../index.html', 'a/b.js', 5, 'gone-0.js'] }, null, { until: 'x' }]));
  assert.deepEqual((await site.publish({ 'index-2.js': 'two' }, 2 * DAY)).there, ['index-1.js', 'index-2.js']);
  assert.ok(!site.asked.some(name => name.includes('..') || name.includes('a/b')));
  site.files.set('earlier-parts.json', 'not a list');
  assert.deepEqual((await site.publish({ 'index-3.js': 'three' }, 2 * DAY)).there, ['index-2.js', 'index-3.js']);
  site.files.clear();
  assert.deepEqual((await site.publish({ 'index-4.js': 'four' }, 2 * DAY)).there, ['index-4.js']);
});
