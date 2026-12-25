import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test, { mock } from 'node:test';
import { nativeEncodeVideo } from '../src/native-video-quality.ts';
import { answered, execChecked } from '../src/render.ts';

const stubs = (values: Record<string, unknown>) => {
  const old = Object.keys(values).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  return () => { for (const [name, was] of old) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); };
};

test('the fast encoder of the editor opens MP4, MOV, MKV and WebM, whatever their sound; the converter of downloads stays with MP4', async () => {
  const require = createRequire(import.meta.url);
  let restore = stubs({ self: { location: { href: 'file:///worker.js' } } });
  const files = new Map<string, File>();
  let broken: File | undefined, later: File | undefined;
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    const log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    for (const [name, video, sound] of [['a.mp4', 'libx264', 'aac'], ['a.mov', 'libx264', 'pcm_s16le'], ['a.mkv', 'libx264', 'libopus'], ['a.webm', 'libvpx', 'libvorbis']]) {
      ff.reset();
      assert.equal(ff.exec('-f', 'lavfi', '-i', 'testsrc=s=64x64:r=30:d=1', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=1', '-c:v', video, '-pix_fmt', 'yuv420p', '-c:a', sound, name), 0, log.slice(-8).join('\n'));
      files.set(name, new File([ff.FS.readFile(name)], name));
    }
    ff.reset();
    assert.equal(ff.exec('-f', 'lavfi', '-i', 'testsrc=s=64x64:r=30:d=4', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=4', '-c:v', 'libx264', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', 'long.mkv'), 0, log.slice(-8).join('\n'));
    ff.reset();
    assert.equal(ff.exec('-i', 'long.mkv', '-c:v', 'copy', '-c:a', 'aac', '-output_ts_offset', '0.7', 'later.mp4'), 0, log.slice(-8).join('\n'));
    later = new File([ff.FS.readFile('later.mp4')], 'later.mp4');
    const long = ff.FS.readFile('long.mkv');
    broken = new File([long.subarray(0, Math.round(long.length / 2))], 'match.mkv');
  } finally { restore(); }
  // The codecs of the browser are not here: it is enough to see whether the recording gets as far as them.
  const asked: string[] = [];
  let encoder = 0;
  const codec = (answer: boolean, note: (config: { codec: string }) => void) => class { static async isConfigSupported(config: { codec: string }) { note(config); return { supported: answer, config }; } };
  restore = stubs({ VideoFrame: class {}, OffscreenCanvas: class {}, VideoDecoder: codec(true, config => asked.push(config.codec)), VideoEncoder: codec(false, () => encoder++) });
  try {
    const framing = { fit: 'blur' as const, cropX: .5 }, whole = { start: 0, sourceDuration: 1, contentFrames: 30, outputFrames: 30 };
    for (const [name, file] of files) {
      encoder = 0;
      assert.equal(await nativeEncodeVideo(file, { width: 1080, height: 1920, duration: 1, fps: 30, framing, cut: whole, logoOpacity: 0 }), null);
      assert.ok(encoder > 0, `${name} never reached the encoder`);
    }
    assert.equal(asked.length, files.size);
    encoder = 0;
    assert.equal(await nativeEncodeVideo(files.get('a.mkv')!, { width: 1080, height: 1080, duration: 1, fps: 60 }), null);
    assert.equal(encoder, 0);
    // Longer than the browser says: an edit list leaves something out, or the recording begins later. FFmpeg makes it, as before.
    const piece = { width: 1080, height: 1920, fps: 30 as const, framing, logoOpacity: 0 };
    for (const name of ['a.mov', 'a.mkv', 'a.webm']) assert.equal(await nativeEncodeVideo(files.get(name)!, { ...piece, duration: .3, cut: { start: .1, sourceDuration: .6, contentFrames: 9, outputFrames: 9 } }), null, name);
    assert.equal(await nativeEncodeVideo(files.get('a.mp4')!, { ...piece, duration: .6, cut: { start: 0, sourceDuration: .6, contentFrames: 18, outputFrames: 18 } }), null);
    assert.equal(encoder, 0);
    await assert.rejects(nativeEncodeVideo(files.get('a.mp4')!, { ...piece, duration: .3, cut: { start: .1, sourceDuration: .6, contentFrames: 9, outputFrames: 9 } }), /изменилась/);
    // An MP4 that begins later: the browser says how long it is without the time before its beginning. A piece is what was seen there, the whole goes to FFmpeg.
    assert.equal(await nativeEncodeVideo(later!, { ...piece, duration: .3, cut: { start: 2, sourceDuration: 4.02, contentFrames: 9, outputFrames: 9 } }), null);
    assert.ok(encoder > 0, 'the piece never reached the encoder');
    encoder = 0;
    assert.equal(await nativeEncodeVideo(later!, { ...piece, duration: 4.02, cut: { start: 0, sourceDuration: 4.02, contentFrames: 121, outputFrames: 121 } }), null);
    assert.equal(encoder, 0);
    // Broken off in the middle: the head of the file still promises all of it.
    await assert.rejects(nativeEncodeVideo(broken!, { ...piece, duration: 4, cut: { start: 0, sourceDuration: 4, contentFrames: 120, outputFrames: 120 } }), /«match\.mkv» оборвана: из 4,0 с целы только первые [12],/);
    // A step that hangs is noticed after 45 seconds. The whole work of the editor has no deadline: five minutes at 60 fps take a weak computer longer than eight.
    const longest = async (options: Parameters<typeof nativeEncodeVideo>[1]) => {
      const waits: number[] = [], restoreTimer = stubs({ setTimeout: (_work: () => void, delay = 0) => { waits.push(delay); return 0; } });
      try { await nativeEncodeVideo(files.get('a.mp4')!, options); } finally { restoreTimer(); }
      return Math.max(...waits);
    };
    assert.equal(await longest({ width: 1080, height: 1920, duration: 1, fps: 30, framing, cut: whole, logoOpacity: 0 }), 45_000);
    assert.equal(await longest({ width: 1080, height: 1080, duration: 1, fps: 60 }), 480_000);
  } finally { restore(); }
});

test('a long recording without the encoder of the browser is not stopped while it moves, a stuck encoder is', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const minute = 60_000, job = { cancelled: false, controller: new AbortController() };
    /** An encoder that reports once a minute, for so many minutes, and then either ends or falls silent. */
    const encoder = (minutes: number, ends: boolean) => {
      const listeners = new Map<string, (event: { message: string } & { time: number; progress: number }) => void>(), limits: (number | undefined)[] = [];
      return { limits, listeners, terminate() {},
        on(name: string, listener: never) { listeners.set(name, listener); }, off(name: string) { listeners.delete(name); },
        exec(_args: string[], timeout?: number) {
          limits.push(timeout);
          return new Promise<number>((resolve, reject) => {
            this.terminate = () => { ended.push(minutes); reject(new Error('called FFmpeg.terminate()')); };
            const step = (passed: number) => setTimeout(() => {
              listeners.get('progress')?.({ time: passed * 4e6, progress: 0, message: '' });
              if (passed < minutes) step(passed + 1); else if (ends) resolve(0);
            }, minute);
            step(1);
          });
        } };
    };
    const ended: number[] = [], pass = async (minutes: number) => { for (let i = 0; i < minutes; i++) { mock.timers.tick(minute); await Promise.resolve(); } };
    const working = encoder(75, true), seen: number[] = [];
    const done = execChecked(working as never, [], job, 300, fraction => seen.push(fraction));
    await pass(75);
    assert.equal(await done, null);
    assert.deepEqual(working.limits, [undefined], 'the encoder got a deadline of its own');
    assert.equal(working.listeners.size, 0);
    assert.ok(seen.length === 75 && seen.at(-1) === .99);
    const stuck = encoder(3, false), failed = assert.rejects(execChecked(stuck as never, [], job, 300, () => {}), /не отвечает/);
    await pass(12);
    await failed;
    // A worker that hangs would not answer the cleaning up after the export either.
    assert.deepEqual(ended, [3]);
  } finally { mock.timers.reset(); }
});

test('"Stop" ends the waiting for the files of the encoder, and so does a server that never answers', async () => {
  const server = createServer(() => { /* It takes the question and says nothing. */ });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/worker.js`;
    const stop = new AbortController(), asked = answered(fetch(url, { signal: stop.signal }), stop.signal);
    setTimeout(() => stop.abort(), 50);
    await assert.rejects(asked, { name: 'AbortError' });
    // Neither a module nor the start of a worker knows about the signal.
    const silent = new AbortController(), loading = answered(new Promise(() => {}), silent.signal);
    silent.abort();
    await assert.rejects(loading, { name: 'AbortError' });
    await assert.rejects(answered(new Promise(() => {}), silent.signal), { name: 'AbortError' });
    await assert.rejects(answered(new Promise(() => {}), new AbortController().signal, 20), /no answer/);
    assert.equal(await answered(Promise.resolve(7), new AbortController().signal), 7);
  } finally { server.closeAllConnections(); server.close(); }
  // Every wait of the loading goes through it.
  const source = readFileSync(new URL('../src/render.ts', import.meta.url), 'utf8');
  const loading = source.slice(source.indexOf('async function loadEncoder'), source.indexOf('export async function warmEncoder'));
  assert.deepEqual([...loading.matchAll(/await (\w+)/g)].map(match => match[1]), ['answered', 'answered', 'answered', 'answered']);
  // The fonts of the title and the counter come from the server too.
  assert.match(source, /await answered\(openOverlay\(/);
  assert.doesNotMatch(source, /await openOverlay\(/);
});
