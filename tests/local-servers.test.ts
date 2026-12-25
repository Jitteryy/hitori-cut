import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const source = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const freePort = () => new Promise<number>(resolve => { const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address() as AddressInfo; probe.close(() => resolve(port)); }); });
/** The path goes out as it is written. */
const ask = (port: number, target: string, host = '127.0.0.1') => new Promise<{ status?: number; text: string; type?: string }>((resolve, reject) => {
  http.get({ host, port, path: target, agent: false }, answer => { let text = ''; answer.setEncoding('utf8').on('data', part => { text += part; }).on('end', () => resolve({ status: answer.statusCode, text, type: answer.headers['content-type'] })); }).on('error', reject);
});

for (const [run, name] of [[process.execPath, 'serve-local.mjs'], ['python3', 'serve-local.py']]) test(`${name} serves the built site`, async () => {
  const room = mkdtempSync(path.join(tmpdir(), 'Hitori & Cut № 1 ')), port = await freePort();
  for (const [file, text] of Object.entries({ 'dist/index.html': 'page', 'dist/assets/app.js': 'app', 'dist/models/run.mjs': 'run', 'other.txt': 'other', 'dist-old/page.html': 'other', [name]: source(name).replaceAll('8789', String(port)) })) { mkdirSync(path.join(room, path.dirname(file)), { recursive: true }); writeFileSync(path.join(room, file), text); }
  const server = spawn(run, [name, '--no-open'], { cwd: room, stdio: 'ignore' });
  try {
    for (let left = 100; ; left--) { try { await ask(port, '/'); break; } catch (error) { if (!left) throw error; await new Promise(resolve => setTimeout(resolve, 50)); } }
    for (const [file, text, type] of [['', 'page', /^text\/html/], ['assets/app.js', 'app', /javascript/], ['models/run.mjs', 'run', /javascript/]] as const) { const answer = await ask(port, `/hitori-cut/${file}`); assert.deepEqual([answer.status, answer.text], [200, text]); assert.match(answer.type ?? '', type, `${file}: a browser runs a module only under this type`); }
    for (const other of ['../other.txt', '%2e%2e/other.txt', '..%2fother.txt', '../dist-old/page.html', '..%2fdist-old%2fpage.html', '/other.txt', 'missing.js']) { const { status, text } = await ask(port, `/hitori-cut/${other}`); assert.equal(status, 404, other); assert.doesNotMatch(text, /other/); }
    const folder = await ask(port, '/hitori-cut/assets/'); assert.equal(folder.status, 404); assert.doesNotMatch(folder.text, /app\.js/);
    if (process.platform === 'linux') await assert.rejects(ask(port, '/hitori-cut/', '127.0.0.2'), /ECONNREFUSED/);
  } finally { server.kill(); rmSync(room, { recursive: true, force: true }); }
});

test('serve-local.py finds its files on Windows too', () => {
  // The names are read the way Windows reads them.
  const seen = execFileSync('python3', ['-c', `
import http.server, json, ntpath, pathlib, sys, types
seen = []
class WindowsPath(pathlib.PureWindowsPath):
    def resolve(self, strict=False):
        seen.append(str(self))
        return type(self)(ntpath.normpath(str(self)))
pathlib.Path = WindowsPath
http.server.os = types.SimpleNamespace(path=ntpath, curdir='.', pardir='..', fspath=str)
served = {'__name__': 'served', '__file__': r'C:\\Hitori & Cut\\serve-local.py'}
exec(sys.stdin.read(), served)
handler = object.__new__(served['Handler'])
handler.directory = str(served['ROOT'])
seen.clear()
for name in ('assets/app.js', '//a/b/x.png', '%5C%5Ca%5Cb%5Cx.png', 'D:/x.png', '../other.txt'):
    seen.append(handler.translate_path('/hitori-cut/' + name))
print(json.dumps(seen))`], { input: source('serve-local.py'), encoding: 'utf8' });
  const names = JSON.parse(seen) as string[];
  assert.ok(names.includes('C:\\Hitori & Cut\\dist\\assets\\app.js')); assert.deepEqual(names.filter(name => !name.startsWith('C:\\Hitori & Cut\\dist')), []);
});
