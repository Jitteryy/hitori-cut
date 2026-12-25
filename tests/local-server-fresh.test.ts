import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const freePort = () => new Promise<number>(resolve => { const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address() as AddressInfo; probe.close(() => resolve(port)); }); });
/** The rule of the browsers (RFC 9111, 4.2.2): an answer with a date and without an order is shown again for a tenth of its age, and nobody asks the server. */
const asksAgain = (answer: Response) => /no-cache|no-store/.test(answer.headers.get('cache-control') ?? '') || !answer.headers.has('last-modified');

for (const [run, name] of [[process.platform === 'win32' ? 'python' : 'python3', 'serve-local.py'], [process.execPath, 'serve-local.mjs']]) test(`after an update of the folder ${name} shows the new page, not the one the browser has kept`, async () => {
  const room = mkdtempSync(path.join(tmpdir(), 'hitori-fresh-')), port = await freePort(), site = `http://127.0.0.1:${port}/hitori-cut/`;
  const page = (text: string, day: string) => { const file = path.join(room, 'dist', 'index.html'), time = Date.parse(day) / 1000; writeFileSync(file, text); utimesSync(file, time, time); };
  mkdirSync(path.join(room, 'dist')); page('old page', '2026-11-01');
  writeFileSync(path.join(room, name), readFileSync(new URL(`../${name}`, import.meta.url), 'utf8').replaceAll('8789', String(port)));
  const server = spawn(run, [name, '--no-open'], { cwd: room, stdio: 'ignore' }), ended = new Promise(resolve => server.on('exit', resolve));
  try {
    let first: Response | undefined;
    for (let left = 200; !first; left--) try { first = await fetch(site); } catch (error) { if (!left || server.exitCode !== null) throw error; await new Promise(resolve => setTimeout(resolve, 50)); }
    assert.equal(await first.text(), 'old page'); assert.ok(asksAgain(first), 'the browser would show its copy without asking');
    const since = (answer: Response) => { const date = answer.headers.get('last-modified'); return { headers: date ? { 'If-Modified-Since': date } : undefined }; };
    page('new page', '2026-12-25'); const second = await fetch(site, since(first)); assert.deepEqual([second.status, await second.text()], [200, 'new page']); assert.ok(asksAgain(second));
    // Asking costs next to nothing: what is the same is not sent again.
    if (second.headers.has('last-modified')) assert.equal((await fetch(site, since(second))).status, 304);
    // A step back to an older release: its scripts have other names, the page of the newer one would stay empty.
    page('older page', '2026-10-01'); const back = await fetch(site, since(second)); assert.deepEqual([back.status, await back.text()], [200, 'older page']);
  } finally { server.kill(); await ended; rmSync(room, { recursive: true, force: true }); }
});

test('the Python launcher opens every version under an address of its own: a page kept by an older launcher is still fresh to the browser', async () => {
  const room = mkdtempSync(path.join(tmpdir(), 'hitori-open-')), port = await freePort(), time = Date.parse('2026-12-25') / 1000, page = path.join(room, 'dist', 'index.html');
  mkdirSync(path.join(room, 'dist')); writeFileSync(page, 'page'); utimesSync(page, time, time);
  writeFileSync(path.join(room, 'serve-local.py'), readFileSync(new URL('../serve-local.py', import.meta.url), 'utf8').replaceAll('8789', String(port)));
  const run = "import runpy, webbrowser; webbrowser.open = lambda url: print('OPEN', url); runpy.run_path('serve-local.py', run_name='__main__')";
  const server = spawn(process.platform === 'win32' ? 'python' : 'python3', ['-u', '-c', run], { cwd: room, stdio: ['ignore', 'pipe', 'inherit'] }), ended = new Promise(resolve => server.on('exit', resolve));
  try {
    let said = ''; const opened = await new Promise<string>((resolve, reject) => { server.on('exit', () => reject(new Error('the launcher ended: ' + said))); server.stdout.on('data', part => { said += part; const url = /OPEN (\S+)/.exec(said)?.[1]; if (url) resolve(url); }); });
    assert.equal(opened, `http://127.0.0.1:${port}/hitori-cut/?v=${time}`); assert.equal(await (await fetch(opened)).text(), 'page');
  } finally { server.kill(); await ended; rmSync(room, { recursive: true, force: true }); }
});
