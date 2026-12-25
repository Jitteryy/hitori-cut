import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { prepareSubtitleLayer } from '../src/subtitle-export';

// 2x2 RGBA PNGs, both white RGB: only their alpha channels differ.
const images = {
  blank: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGP4//8/AwgzwBgAcaAL9QtmZ7cAAAAASUVORK5CYII=',
  ink: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=',
};

for (const fps of [30, 60]) {
  test(`sparse PNG overlay changes on exact ${fps} fps boundaries and holds until main EOF`, async () => {
    const require = createRequire(import.meta.url);
    const oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
    Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
    try {
      const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
      ff.FS.mkdir('subs');
      // Substitute only the rasterizer: exercise the real frame clock, transparent transitions,
      // asset reuse, filenames and list emitted by the software exporter.
      let ink = false;
      const ctx = {save(){}, restore(){}, translate(){}, scale(){}, strokeText(){}, clearRect(){ink=false;}, fillText(){ink=true;}};
      const canvas = {getContext:()=>ctx, toBlob:(cb:(blob:Blob)=>void)=>cb(new Blob([Buffer.from(images[ink?'ink':'blank'],'base64')]))};
      const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
      Object.defineProperty(globalThis, 'document', {configurable:true, value:{createElement:()=>canvas}});
      try {
        const layer = await prepareSubtitleLayer([{start:3/fps,end:4/fps,text:'слово'}, {start:9/fps,end:16/fps,text:'слово'}],
          0,16,fps,4,4,'subs',async(path,data)=>ff.FS.writeFile(path,typeof data==='string'?Buffer.from(data):data),new AbortController().signal);
        assert.ok(layer);
        const log: string[] = [];
        ff.setLogger(({ message }: { message: string }) => log.push(message));
        // -safe 0 permits per-file options; all names/options above are generated.
        const rc = ff.exec('-f', 'lavfi', '-i', `color=black:s=4x4:r=${fps},trim=end_frame=16`,
          '-f', 'concat', '-safe', '0', '-i', layer.path, '-filter_complex_threads', '1',
          '-filter_complex', '[0:v][1:v]overlay=0:0:eof_action=repeat', '-pix_fmt', 'gray', '-f', 'rawvideo', 'out.gray');
        assert.equal(rc, 0, log.slice(-12).join('\n'));
        const pixels: Uint8Array = ff.FS.readFile('out.gray');
        assert.equal(pixels.length, 16 * 4 * 4);
        for (let frame = 0; frame < 16; frame++) {
          const visible = frame === 3 || frame >= 9;
          for (let p = 0; p < 16; p++) {
            const white = visible && p % 4 < 2 && p < 8;
            const luma = pixels[frame * 16 + p];
            assert.ok(white ? luma >= 230 : luma <= 20,
              `frame ${frame}, pixel ${p}: expected ${white ? 'white' : 'black'}, got ${luma}`);
          }
        }
      } finally {
        if (previous) Object.defineProperty(globalThis, 'document', previous);
        else Reflect.deleteProperty(globalThis, 'document');
      }
    } finally {
      if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
      else Reflect.deleteProperty(globalThis, 'self');
    }
  });
}
