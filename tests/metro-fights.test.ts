import assert from 'node:assert/strict';
import childProcess, { type SpawnOptions } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import test, { mock } from 'node:test';
import { analyse } from '../scripts/metro-fights';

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
