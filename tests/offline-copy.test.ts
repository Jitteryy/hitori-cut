import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

type Line = { answers: boolean; asked: string[]; site?: Record<string, string>; breaksAfter?: number; /** Letters that fit on the disk. */ room?: number; /** This file is damaged on the disk. */ unreadable?: string; /** Another update is being saved. */ installing?: boolean };
/** A browser with just what the worker uses: its copies, its open tabs, and one worker that is active. */
function browser(online: Line) {
  const boxes = new Map<string, Map<string, string>>(), clean = (r: { url: string } | string) => new URL(typeof r === 'string' ? r : r.url, 'https://site.example/hitori-cut/').pathname, b = { boxes, tabs: [] as string[], active: null as ReturnType<typeof start> | null, start, update, get, home };
  const open = async (name: string) => { const box = boxes.get(name) ?? new Map<string, string>(); boxes.set(name, box); return { put: async (r: { url: string } | string, response: Response) => { const text = await response.text(), used = [...boxes.values()].flatMap(box => [...box.values()]).reduce((sum, text) => sum + text.length, 0); if (used + text.length > (online.room ?? Infinity)) throw new DOMException('No room', 'QuotaExceededError'); box.set(clean(r), text); }, match: async (r: { url: string } | string) => { const text = box.get(clean(r)); if (text === undefined) return undefined; const file = new Response(text); if (clean(r) === online.unreadable) file.arrayBuffer = async () => { throw new TypeError('Failed to fetch'); }; return file; }, keys: async () => [...box.keys()].map(url => ({ url })), delete: async (r: { url: string } | string) => box.delete(clean(r)) }; };
  function start(text: string) {
    const listeners: Record<string, (event: unknown) => void> = {};
    vm.runInNewContext(text, { URL, Response, Error, Uint8Array, btoa, crypto, encodeURIComponent, location: { origin: 'https://site.example' }, caches: { open, keys: async () => [...boxes.keys()], delete: async (name: string) => boxes.delete(name) }, Request: class { url: string; constructor(url: string) { this.url = url; } },
      fetch: async (r: { url: string }) => { const url = clean(r); online.asked.push(url); if (!online.answers || online.asked.length > (online.breaksAfter ?? Infinity)) throw new TypeError('Failed to fetch'); return new Response(online.site ? online.site[url.slice(12) || 'index.html'] : `net ${url}`); },
      self: { addEventListener: (name: string, run: (event: unknown) => void) => { listeners[name] = run; }, clients: { matchAll: async () => b.tabs.map(id => ({ id, postMessage() {} })), claim: async () => {} }, registration: { get installing() { return online.installing ? {} : null; } }, skipWaiting: async () => {} } });
    return { fire: async (name: string, more: object = {}) => { const all: Promise<unknown>[] = []; let answer: Promise<Response> | undefined; listeners[name]({ waitUntil: (p: Promise<unknown>) => all.push(p), respondWith: (p: Promise<Response>) => { answer = p; }, ...more }); const response = await answer; await Promise.all(all); return response?.text(); } };
  }
  /** What the browser does with another text of the worker: it becomes the active one only when its installation is through. */
  async function update(text: string) { const next = start(text); online.asked.length = 0; await next.fire('install'); b.active = next; await next.fire('activate'); }
  function get(url: string) { return b.active!.fire('fetch', { request: { url: 'https://site.example' + url, method: 'GET', mode: 'no-cors' } }); }
  function home() { return b.active!.fire('fetch', { request: { url: 'https://site.example/hitori-cut/', method: 'GET', mode: 'navigate' } }); }
  return b;
}
/** The worker as the build writes it for these files. */
function workerFor(files: Record<string, string>) {
  const room = mkdtempSync(path.join(tmpdir(), 'hitori-offline-'));
  try {
    for (const [file, text] of Object.entries(files)) { mkdirSync(path.join(room, 'dist', path.dirname(file)), { recursive: true }); writeFileSync(path.join(room, 'dist', file), text); }
    execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/build-offline.mjs', import.meta.url))], { cwd: room });
    return readFileSync(path.join(room, 'dist', 'sw.js'), 'utf8');
  } finally { rmSync(room, { recursive: true, force: true }); }
}

test('the offline copy leaves the narrator and the music out until a film uses them, and keeps them from then on', async () => {
  const online: Line = { answers: true, asked: [] }, b = browser(online);
  await b.update(workerFor(Object.fromEntries(['index.html', 'assets/app.js', 'narrator/hello-1.ogg', 'music/tune.ogg', 'models/cutout-309c/u2netp.onnx', 'models/ort-1/ort.mjs'].map(file => [file, 'net /hitori-cut/' + file]))));
  assert.deepEqual(online.asked.sort(), ['/hitori-cut/', '/hitori-cut/assets/app.js', '/hitori-cut/index.html', '/hitori-cut/models/ort-1/ort.mjs']);
  online.asked.length = 0; assert.equal(await b.get('/hitori-cut/models/cutout-309c/u2netp.onnx'), 'net /hitori-cut/models/cutout-309c/u2netp.onnx');
  assert.equal(await b.get('/hitori-cut/narrator/hello-1.ogg'), 'net /hitori-cut/narrator/hello-1.ogg'); assert.equal(await b.get('/hitori-cut/other.json'), 'net /hitori-cut/other.json');
  online.answers = false; assert.equal(await b.get('/hitori-cut/models/cutout-309c/u2netp.onnx'), 'net /hitori-cut/models/cutout-309c/u2netp.onnx', 'nor do the covers');
  assert.equal(await b.get('/hitori-cut/narrator/hello-1.ogg'), 'net /hitori-cut/narrator/hello-1.ogg', 'the second film needs no connection'); assert.equal(await b.get('/hitori-cut/assets/app.js'), 'net /hitori-cut/assets/app.js');
  await assert.rejects(b.get('/hitori-cut/other.json'), /Failed to fetch/); await assert.rejects(b.get('/hitori-cut/music/tune.ogg'), /Failed to fetch/);
});

const first = { 'index.html': 'page 1', 'assets/app-a1.js': 'app 1', 'assets/render-b1.js': 'render 1', 'models/net-1/0.part': 'weights', 'sounds/shots.json': 'shots 1' };
const second = { ...first, 'index.html': 'page 2', 'assets/app-a2.js': 'app 2', 'sounds/shots.json': 'shots 2' }; delete (second as Record<string, string>)['assets/app-a1.js'];
const third = { ...second, 'index.html': 'page 3', 'assets/render-b3.js': 'render 3' }; delete (third as Record<string, string>)['assets/render-b1.js'];
const copies = (b: ReturnType<typeof browser>) => [...b.boxes].filter(([name]) => /^hitori-cut-[0-9a-f]{14}$/.test(name)).map(([, box]) => [...box.keys()].filter(url => url !== '/hitori-cut/tabs').map(url => url.slice(12)).sort());

test('an update of the site loads only what changed, leaves one whole copy and never takes a file from an open tab', async () => {
  const online: Line = { answers: true, asked: [], site: first }, b = browser(online);
  b.boxes.set('hitori-cut-later', new Map([['/hitori-cut/music/tune.ogg', 'tune']])); b.boxes.set('hitori-cut-frames', new Map([['/hitori-cut/frame/1', 'picture']]));
  b.tabs = ['montage']; await b.update(workerFor(first));
  b.tabs = ['montage', 'feed']; online.site = second; await b.update(workerFor(second));
  assert.deepEqual(online.asked, ['/hitori-cut/', '/hitori-cut/assets/app-a2.js', '/hitori-cut/index.html', '/hitori-cut/sounds/shots.json'], 'the weights and the render worker are the same');
  b.tabs = ['montage', 'feed again']; online.site = third; await b.update(workerFor(third));
  assert.deepEqual(copies(b), [['assets/app-a1.js'], ['assets/render-b1.js'], ['', ...Object.keys(third)].sort()]);
  online.answers = false; for (const [url, text] of [['assets/app-a1.js', 'app 1'], ['assets/render-b1.js', 'render 1'], ['models/net-1/0.part', 'weights']]) assert.equal(await b.get('/hitori-cut/' + url), text, 'the montage still runs the first build');
  const fourth = { ...third, 'index.html': 'page 4' }; b.tabs = ['feed later']; online.answers = true; online.site = fourth; await b.update(workerFor(fourth));
  assert.deepEqual(copies(b), [[], ['', ...Object.keys(fourth)].sort()], 'the montage was closed, nobody needs its files');
  assert.deepEqual([b.boxes.get('hitori-cut-later')!.size, b.boxes.get('hitori-cut-frames')!.size], [1, 1]);
});

test('an installation that broke off goes on where it stopped, and until then the earlier copy works', async () => {
  const online: Line = { answers: true, asked: [], site: first }, b = browser(online);
  b.tabs = ['one']; await b.update(workerFor(first));
  online.site = second; online.breaksAfter = 2; await assert.rejects(b.update(workerFor(second)), /Failed to fetch/);
  online.answers = false; assert.equal(await b.home(), 'page 1'); for (const [url, text] of Object.entries(first)) assert.equal(await b.get('/hitori-cut/' + url), text);
  online.answers = true; online.breaksAfter = undefined; await b.update(workerFor(second));
  assert.deepEqual(online.asked, ['/hitori-cut/index.html', '/hitori-cut/sounds/shots.json'], 'the page and the app were saved before the line broke');
  online.answers = false; assert.equal(await b.home(), 'page 2'); for (const [url, text] of Object.entries(second)) assert.equal(await b.get('/hitori-cut/' + url), text);
});

test('an update fits on a disk without room for a second whole copy', async () => {
  const build = { ...first, 'models/net-1/0.part': 'w'.repeat(1000), 'models/net-1/1.part': 'v'.repeat(1000) }, online: Line = { answers: true, asked: [], site: build }, b = browser(online);
  b.tabs = ['one']; await b.update(workerFor(build));
  const next = { ...build, 'index.html': 'page 2', 'sounds/shots.json': 'shots 2' }; online.site = next; online.room = 3200; await b.update(workerFor(next));
  assert.deepEqual(copies(b), [[], ['', ...Object.keys(next)].sort()]); online.answers = false;
  for (const [url, text] of Object.entries(next)) assert.equal(await b.get('/hitori-cut/' + url), text);
});

test('a damaged file of the earlier copy is loaded again instead of stopping every update', async () => {
  const online: Line = { answers: true, asked: [], site: first }, b = browser(online); await b.update(workerFor(first));
  online.site = second; online.unreadable = '/hitori-cut/models/net-1/0.part'; await b.update(workerFor(second)); assert.ok(online.asked.includes(online.unreadable));
});

test('tidying up leaves a copy alone that is being saved at the same moment', async () => {
  const online: Line = { answers: true, asked: [], site: first }, b = browser(online); b.tabs = ['one']; await b.update(workerFor(first));
  // The third build comes while the second one tidies up: its files must stay, its own turn follows.
  b.boxes.set('hitori-cut-0123456789abcd', new Map([['/hitori-cut/index.html', 'page 3']])); online.site = second; online.installing = true; await b.update(workerFor(second));
  assert.equal(b.boxes.get('hitori-cut-0123456789abcd')!.get('/hitori-cut/index.html'), 'page 3');
  online.site = third; online.installing = false; await b.update(workerFor(third)); assert.deepEqual(copies(b).at(-1), ['', ...Object.keys(third)].sort());
});

test('a copy is never put together from two builds, and a program that writes into every page does not forbid it', async () => {
  const page = (app: string) => `<script type="module" src="/hitori-cut/assets/${app}"></script>`, one = { 'assets/app-a1.js': 'app 1', 'index.html': page('app-a1.js'), 'sounds/shots.json': 'shots 1' }, two = { 'assets/app-a2.js': 'app 2', 'index.html': page('app-a2.js'), 'sounds/shots.json': 'shots 2' };
  // The site gets its second build while the first one is being saved: without a connection such a copy would open as an empty page.
  const online: Line = { answers: true, asked: [], site: { ...one, 'index.html': two['index.html'] } }, b = browser(online); await assert.rejects(b.update(workerFor(one)), /Offline asset failed/);
  online.site = { ...one, 'sounds/shots.json': 'shots 2' }; await assert.rejects(b.update(workerFor(one)), /Offline asset failed/);
  // Some antivirus programs write into the pages, never into the scripts.
  online.site = { ...two, 'index.html': '<script src="https://antivirus.example/check.js"></script>' + two['index.html'] }; await b.update(workerFor(two));
  online.answers = false; assert.equal(await b.home(), online.site['index.html']); assert.equal(await b.get('/hitori-cut/assets/app-a2.js'), 'app 2');
});

test('an update goes through on a disk that earlier copies have filled to the last byte', async () => {
  // Every new build of the site once left a whole copy behind.
  const build = { ...first, 'models/net-1/0.part': 'w'.repeat(1000) }, online: Line = { answers: true, asked: [], site: build }, b = browser(online); b.tabs = ['one']; await b.update(workerFor(build));
  const [[own, files]] = b.boxes; b.boxes.clear(); for (const name of ['hitori-cut-00000000000001', 'hitori-cut-00000000000002', own]) b.boxes.set(name, new Map([...files, ['/hitori-cut/assets/old-' + name.slice(-1) + '.js', 'old']]));
  const next = { ...build, 'index.html': 'page 2' }; online.site = next; online.room = [...b.boxes.values()].flatMap(box => [...box.values()]).join('').length;
  // It breaks off once: the open tab still finds every file of its build.
  online.breaksAfter = 1; await assert.rejects(b.update(workerFor(next)), /Failed to fetch/); online.answers = false; for (const [url, text] of Object.entries(build)) assert.equal(await b.get('/hitori-cut/' + url), text);
  online.answers = true; online.breaksAfter = undefined; await b.update(workerFor(next)); online.answers = false; for (const [url, text] of Object.entries(next)) assert.equal(await b.get('/hitori-cut/' + url), text);
  assert.deepEqual(copies(b).at(-1), ['', ...Object.keys(next)].sort());
});
