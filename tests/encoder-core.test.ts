import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { mendCore } from '../src/render.ts';

test('a montage of many pieces does not use up the stack of the encoder: every command gives its place back', async () => {
  const require = createRequire(import.meta.url), oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    // The very file that the site ships, not the one for Node.
    const shipped = readFileSync(require.resolve('@ffmpeg/core').replace(/umd([\\/])/, 'esm$1'), 'utf8'), mended = mendCore(shipped);
    assert.notEqual(mended, shipped, 'the core has changed: see whether its commands still keep the stack');
    const { default: create } = await import(`data:text/javascript;base64,${Buffer.from(mended).toString('base64')}`);
    const ff = await create({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) }), log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => { log.push(message); });
    const run = (...args: string[]) => { ff.reset(); assert.equal(ff.exec(...args), 0, log.slice(-8).join('\n')); };
    run('-f', 'lavfi', '-i', 'color=blue:s=64x64:r=30:d=0.5', '-f', 'lavfi', '-i', 'sine=440:d=0.5', '-c:v', 'libx264', '-c:a', 'aac', 'in.mp4');
    // The unmended core dies at the 121st of these commands.
    for (let i = 0; i < 180; i++) run('-threads', '1', '-i', 'in.mp4', '-ss', '0.1', '-t', '0.2', '-i', 'in.mp4', '-filter_complex_threads', '1', '-filter_complex',
      '[1:a:0]aresample=48000:async=1:first_pts=0,aformat=sample_fmts=flt:channel_layouts=stereo,apad,atrim=duration=0.2[a]', '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'pcm_f32le', '-t', '0.2', '-y', 'piece.mov');
    // A command that fails gives it back too, and its answer stays the same.
    ff.reset(); assert.notEqual(ff.exec('-i', 'nothing.mp4', '-f', 'null', '-'), 0);
    run('-i', 'piece.mov', '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', '-c:a', 'aac', '-y', 'out.mp4');
    assert.ok(ff.FS.readFile('out.mp4').length > 500);
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});
