import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

/** A cache of the browser with just what the worker uses. */
function browser(online: { answers: boolean; asked: string[] }) {
  const boxes = new Map<string, Map<string, string>>(), listeners: Record<string, (event: unknown) => void> = {}, clean = (r: { url: string } | string) => (typeof r === 'string' ? r : r.url).replace('https://site.example', '');
  const open = async (name: string) => { const box = boxes.get(name) ?? new Map<string, string>(); boxes.set(name, box); return { put: async (r: { url: string } | string, response: Response) => { box.set(clean(r), await response.text()); }, match: async (r: { url: string } | string) => { const text = box.get(clean(r)); return text === undefined ? undefined : new Response(text); } }; };
  const scope = { URL, Response, Error, encodeURIComponent, location: { origin: 'https://site.example' }, caches: { open, keys: async () => [...boxes.keys()] }, Request: class { url: string; constructor(url: string) { this.url = url; } },
    fetch: async (r: { url: string }) => { const url = clean(r); online.asked.push(url); if (!online.answers) throw new TypeError('Failed to fetch'); return new Response(`net ${url}`); },
    self: { addEventListener: (name: string, run: (event: unknown) => void) => { listeners[name] = run; }, clients: { matchAll: async () => [], claim: async () => {} }, skipWaiting: async () => {} } };
  const fire = async (name: string, more: object = {}) => { const all: Promise<unknown>[] = []; let answer: Promise<Response> | undefined; listeners[name]({ waitUntil: (p: Promise<unknown>) => all.push(p), respondWith: (p: Promise<Response>) => { answer = p; }, ...more }); const response = await answer; await Promise.all(all); return response?.text(); };
  return { scope, boxes, install: () => fire('install'), get: (url: string) => fire('fetch', { request: { url: 'https://site.example' + url, method: 'GET', mode: 'no-cors' } }) };
}

test('the offline copy leaves the narrator and the music out until a film uses them, and keeps them from then on', async () => {
  const room = mkdtempSync(path.join(tmpdir(), 'hitori-offline-'));
  try {
    for (const [file, text] of Object.entries({ 'index.html': 'page', 'assets/app.js': 'app', 'narrator/hello-1.ogg': 'voice', 'music/tune.ogg': 'tune', 'models/cutout-309c/u2netp.onnx': 'network', 'models/ort-1/ort.mjs': 'shared' })) { mkdirSync(path.join(room, 'dist', path.dirname(file)), { recursive: true }); writeFileSync(path.join(room, 'dist', file), text); }
    execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/build-offline.mjs', import.meta.url))], { cwd: room });
    const online = { answers: true, asked: [] as string[] }, b = browser(online);
    vm.runInNewContext(readFileSync(path.join(room, 'dist', 'sw.js'), 'utf8'), b.scope);
    await b.install(); assert.deepEqual(online.asked.sort(), ['/hitori-cut/', '/hitori-cut/assets/app.js', '/hitori-cut/index.html', '/hitori-cut/models/ort-1/ort.mjs']);
    online.asked.length = 0; assert.equal(await b.get('/hitori-cut/models/cutout-309c/u2netp.onnx'), 'net /hitori-cut/models/cutout-309c/u2netp.onnx');
    assert.equal(await b.get('/hitori-cut/narrator/hello-1.ogg'), 'net /hitori-cut/narrator/hello-1.ogg'); assert.equal(await b.get('/hitori-cut/other.json'), 'net /hitori-cut/other.json');
    online.answers = false; assert.equal(await b.get('/hitori-cut/models/cutout-309c/u2netp.onnx'), 'net /hitori-cut/models/cutout-309c/u2netp.onnx', 'nor do the covers');
    assert.equal(await b.get('/hitori-cut/narrator/hello-1.ogg'), 'net /hitori-cut/narrator/hello-1.ogg', 'the second film needs no connection'); assert.equal(await b.get('/hitori-cut/assets/app.js'), 'net /hitori-cut/assets/app.js');
    await assert.rejects(b.get('/hitori-cut/other.json'), /Failed to fetch/); await assert.rejects(b.get('/hitori-cut/music/tune.ogg'), /Failed to fetch/);
  } finally { rmSync(room, { recursive: true, force: true }); }
});
test('the Node launcher serves the networks as scripts, or the browser refuses them', async () => {
  const room = mkdtempSync(path.join(tmpdir(), 'hitori-serve-')); mkdirSync(path.join(room, 'dist', 'models'), { recursive: true });
  // The real launcher, only on a free port that it tells.
  const own = readFileSync(new URL('../serve-local.mjs', import.meta.url), 'utf8'), file = path.join(room, 'serve-local.mjs'), listen = "server.listen(8789,'127.0.0.1',()=>{"; assert.ok(own.includes(listen));
  writeFileSync(file, own.replace(listen, "server.listen(0,'127.0.0.1',()=>{console.log('PORT '+server.address().port);")); writeFileSync(path.join(room, 'dist', 'models', 'ort.wasm.min.mjs'), 'export {}'); writeFileSync(path.join(room, 'dist', 'app.js'), '');
  const server = spawn(process.execPath, [file, '--no-open'], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    let said = ''; const port = await new Promise<string>((resolve, reject) => { server.on('exit', () => reject(new Error('The launcher ended'))); server.stdout.on('data', part => { said += part; const port = /PORT (\d+)/.exec(said)?.[1]; if (port) resolve(port); }); });
    for (const name of ['models/ort.wasm.min.mjs', 'app.js']) { const answer = await fetch(`http://127.0.0.1:${port}/hitori-cut/${name}`); assert.equal(answer.status, 200); assert.match(answer.headers.get('content-type')!, /^text\/javascript/, name); assert.equal(answer.headers.get('x-content-type-options'), 'nosniff'); await answer.text(); }
  } finally { server.kill(); rmSync(room, { recursive: true, force: true }); }
});
