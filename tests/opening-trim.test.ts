import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { detectOpeningTrim } from '../src/opening-trim';

type Probe = Parameters<typeof detectOpeningTrim>[0];
type Listener = (event: { message: string }) => void;
function harness(exec: (args: string[]) => number, logger: (listener?: Listener) => void): Probe {
  return { exec: async args => exec(args), on: (_, cb) => logger(cb as Listener), off: () => logger() };
}

test('bundled WASM: trim only overlapping opening black and silence', async () => {
  const require = createRequire(import.meta.url);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let listener: Listener | undefined, logs: string[] = [];
    ff.setLogger((e: { message: string }) => { logs.push(e.message); listener?.(e); });
    const run = (args: string[]) => { logs = []; ff.reset(); return ff.exec(...args); };
    const probe = harness(run, cb => { listener = cb; });
    const signal = new AbortController().signal;
    async function check(name: string, boxWhen: string, soundAt: number | null, expected: number, duration = 2, fps: 30 | 60 = 30) {
      const path = `${name}.nut`;
      const video = `color=black:s=160x90:r=30,drawbox=x=20:y=20:w=12:h=6:c=white:t=fill:enable='${boxWhen}'`;
      // A voiced harmonic signal at quiet speech level; no reliance on a speech recognizer.
      const audio = `aevalsrc='if(gte(t,${soundAt}),0.01*(sin(2*PI*120*t)+sin(2*PI*360*t)),0)':s=48000`;
      assert.equal(run(['-f', 'lavfi', '-i', video, ...(soundAt !== null ? ['-f', 'lavfi', '-i', audio, '-c:a', 'pcm_s16le'] : []),
        '-t', String(duration), '-c:v', 'libx264', '-crf', '0', path]), 0, logs.join('\n'));
      assert.equal(await detectOpeningTrim(probe, path, soundAt !== null, duration, fps, signal), expected, logs.join('\n'));
      assert.equal(listener, undefined);
    }
    await check('quiet-before-picture', 'gte(t,0.80)', 0.65, 17 / 30);
    await check('early-voice', 'gte(t,0.80)', 0.12, 0);
    await check('early-picture', 'gte(t,0.12)', 0.85, 0);
    await check('no-audio', 'gte(t,0.80)', null, 43 / 60, 2, 60);
    await check('later-black', 'lt(t,0.2)', null, 0);
    await check('short-clip', '0', 2, 0.2, 1.21);
    await check('long-black', '0', 2, 1);
    // Missing expected stream: failed probe is advisory, not an export error.
    assert.equal(await detectOpeningTrim(probe, 'no-audio.nut', true, 2, 30, signal), 0);
  } finally {
    if (old) Object.defineProperty(globalThis, 'self', old); else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('probe ignores metadata, requires audio evidence, and releases listeners on abort', async () => {
  let listener: Listener | undefined, abort = false, realBlack = false;
  const controller = new AbortController();
  const probe = harness(args => {
    assert.ok(args.indexOf('-t') < args.indexOf('-i'));
    const black = '[blackdetect @ 0x1234] black_start:0 black_end:1 black_duration:1';
    listener?.({ message: realBlack ? black : `    description : ${black}` });
    listener?.({ message: '    title : [silencedetect @ 0x1234] silence_start: 0' });
    if (abort) controller.abort();
    return 0;
  }, cb => { listener = cb; });
  const detect = (audio: boolean) => detectOpeningTrim(probe, 'clip', audio, 3, 30, controller.signal);
  assert.equal(await detect(false), 0);
  realBlack = true;
  assert.equal(await detect(true), 0);
  abort = true;
  await assert.rejects(detect(false), { name: 'AbortError' });
  assert.equal(listener, undefined);
});
