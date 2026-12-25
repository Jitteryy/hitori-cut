import assert from 'node:assert/strict';
import childProcess, { type SpawnOptions } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { mock } from 'node:test';
import { analyse, main } from '../scripts/metro-fights';
import { RULES } from '../src/auto/known';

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

/** One round over clips that failed twice before. The answer is a status, a file that is too large or no answer at all. Returns how often every clip has failed now. */
async function round(answers: (number | 'large' | null)[]) {
  const items = answers.map((_, i) => ({ id: `3x${String(i).padStart(13, '0')}`, p: `https://cdn.test/${i}.mp4`, n: 1 })), file = path.join(room, 'fights.json');
  writeFileSync(path.join(room, 'library.json'), JSON.stringify({ items }));
  writeFileSync(file, JSON.stringify({ version: 1, updated: 1, clips: Object.fromEntries(items.map(item => [item.id, { r: 0, x: 2, y: RULES }])) }));
  let asked = 0;
  const network = mock.method(globalThis, 'fetch', async (url: URL) => {
    const answer = answers[Number(/(\d+)\.mp4$/.exec(url.href)![1])]; asked++;
    if (answer === null) throw new TypeError('fetch failed');
    return answer === 'large' ? new Response('', { headers: { 'content-length': String(500 * 1024 * 1024) } }) : new Response('', { status: answer });
  });
  try { await main(room); } finally { network.mock.restore(); }
  assert.equal(asked, answers.length);
  const { clips } = JSON.parse(readFileSync(file, 'utf8')) as { clips: Record<string, { r: number; x?: number }> };
  return items.map(({ id }) => clips[id].r === RULES ? 'read' : clips[id].x);
}

test('a round in which no clip came through writes off only the clips that are to blame themselves', async () => {
  assert.deepEqual(await round([null, null]), [2, 2], 'the connection was down');
  assert.deepEqual(await round([403, 503, 429]), [2, 2, 2], 'the servers refused this machine');
  assert.deepEqual(await round([404, null, 410, 'large']), [3, 2, 3, 3]);
  assert.deepEqual(await round([200, null, 403]), ['read', 3, 3], 'the connection works');
  // With many clips such a round ends with an error, so that somebody looks at it. Clips that are gone are no outage.
  await assert.rejects(round([null, null, null, null, null, 404]), /No clip could be read/);
  assert.deepEqual(await round([404, 404, 410, 404, 404, 404]), [3, 3, 3, 3, 3, 3]);
});
