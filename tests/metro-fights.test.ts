import assert from 'node:assert/strict';
import childProcess, { type SpawnOptions } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { mock } from 'node:test';
import { analyse, main } from '../scripts/metro-fights';

const room = mkdtempSync(path.join(tmpdir(), 'hitori-fights-'));
test.after(() => rmSync(room, { recursive: true, force: true }));

// Stands in for FFmpeg: tells the streams, then hands over a moment of black and silence. The pass named here goes wrong on the way: it is killed, as when memory or time runs out, or ends with an error of its own.
let killed = '', broken = '';
const FFMPEG = `const [pass, end] = process.argv.slice(1);
  if (pass === 'streams') process.stderr.write('  Stream #0:0(und): Video: h264 (High), yuv420p(tv, bt709), 1280x720, 2000 kb/s, 30 fps\\nframe=  900 fps=0.0\\n');
  else process.stdout.write(Buffer.alloc(4e6));
  if (end === 'waits') setInterval(() => {}, 1000);
  if (end === 'breaks') process.exitCode = 1;`;
const spawn = childProcess.spawn;
mock.method(childProcess, 'spawn', (_: string, words: string[], options: SpawnOptions) => {
  const pass = words.includes('copy') ? 'streams' : words.includes('0:a:0') ? 'sound' : words.some(word => word.endsWith('format=gray')) ? 'picture' : 'words';
  const child = spawn(process.execPath, ['-e', FFMPEG, pass, pass === killed ? 'waits' : pass === broken ? 'breaks' : ''], options);
  if (pass === killed) child[pass === 'streams' ? 'stderr' : 'stdout']!.once('data', () => child.kill('SIGKILL'));
  return child;
});
syncBuiltinESMExports();

test('a clip whose FFmpeg was killed on the way is not taken for a whole one', async () => {
  const look = () => analyse('clip.mp4', '3x0000000000001');
  assert.ok((await look())!.duration > 0);
  for (killed of ['streams', 'picture', 'words', 'sound']) await assert.rejects(look(), /ffmpeg SIGKILL/, killed);
  killed = ''; broken = 'sound'; assert.ok(await look(), 'a clip without sound is judged by its picture');
  broken = 'picture'; await assert.rejects(look(), /ffmpeg 1/); broken = '';
});

const file = path.join(room, 'fights.json'), id = (name: string) => '3x' + name.padStart(13, '0');
/** One run of the job over clips with names of one letter, the newest first. A server answers with a status, with a file that is too large or not at all. Returns the clips that were asked for, in turn. */
async function run(answers: Record<string, number | 'large' | null>) {
  writeFileSync(path.join(room, 'library.json'), JSON.stringify({ items: Object.keys(answers).map((name, i) => ({ id: id(name), p: `https://cdn.test/${name}.mp4`, n: 100 - i })) }));
  let asked = '';
  const network = mock.method(globalThis, 'fetch', async (url: URL) => {
    const name = url.pathname.slice(1, -4), answer = answers[name]; asked += name;
    if (answer === null) throw new TypeError('fetch failed');
    return answer === 'large' ? new Response('', { headers: { 'content-length': String(500 * 1024 * 1024) } }) : new Response('', { status: answer });
  });
  try { await main(room); } finally { network.mock.restore(); }
  return asked;
}
const six = (answer: number | null) => Object.fromEntries([...'abcdef'].map(name => [name, answer]));

test('no clip is given up because the connection failed, however often', async () => {
  rmSync(file, { force: true });
  // Three rounds in which other servers do answer.
  for (const [good, asked] of [['x', 'abx'], ['y', 'yab'], ['z', 'zab']]) assert.equal(await run({ a: null, b: 503, [good]: 200 }), asked);
  // Now both wait behind the others. One of them, in turn, tells whether the connection is back, the rest would only cost time.
  assert.equal(await run({ a: null, b: 503, c: 404 }), 'ca');
  assert.equal(await run({ a: null, b: 503, c: 404 }), 'cb');
  assert.equal(await run({ a: 200, b: 200, c: 404 }), 'cab');
  assert.equal(await run({ a: 200, b: 200, c: 404 }), '', 'two are read, the third is gone');
});
test('a clip that is gone, too large or broken is given up after three rounds', async () => {
  rmSync(file, { force: true }); broken = 'picture';
  for (let i = 0; i < 3; i++) assert.equal(await run({ a: 404, b: 410, c: 'large', d: 200, e: 403 }), 'abcde');
  assert.equal(await run({ a: 404, b: 410, c: 'large', d: 200, e: 403 }), 'e'); broken = '';
});
test('a round in which nothing at all could be read ends with an error, so that somebody looks at it', async () => {
  rmSync(file, { force: true });
  await assert.rejects(run(six(null)), /No clip could be read/);
  assert.equal(existsSync(file), false, 'nothing counts against the clips');
  // Clips that are gone are no outage, neither are servers that were silent before.
  const silent = (names: string) => writeFileSync(file, JSON.stringify({ version: 1, clips: Object.fromEntries([...names].map(name => [id(name), { r: 0, z: 3 }])) }));
  silent('g'); assert.equal(await run({ ...six(404), g: null }), 'abcdefg');
  silent('abcdef'); assert.equal(await run(six(null)), 'a');
  // The servers answer again, but FFmpeg does not work here.
  silent('abcdef'); broken = 'streams'; await assert.rejects(run(six(200)), /No clip could be read/); broken = '';
});
