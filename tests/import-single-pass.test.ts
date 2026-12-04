import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { BlobSource, Input, MP4 } from 'mediabunny';
import { BRAND_LOGO_PATH } from '../src/branding';
import { buildImportSinglePassCommand } from '../src/import-single-pass';
import type { buildClipCommand } from '../src/render';

test('bundled WASM: single-pass import trims, brands and finishes the final MP4 with or without source audio', async t => {
  const require = createRequire(import.meta.url);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let logs: string[] = [];
    ff.setLogger(({ message }: { message: string }) => logs.push(message));
    function run(...args: string[]) {
      logs = []; ff.reset();
      assert.equal(ff.exec(...args), 0, logs.slice(-18).join('\n'));
    }
    // Frames [15,63) are gray; black bookends and a tone only near the right
    // cut distinguish an actual seek/trim from merely changing MP4 timestamps.
    run('-f', 'lavfi', '-i', "color=black:s=160x90:r=30,drawbox=color=gray:t=fill:enable='between(n,15,62)'",
      '-f', 'lavfi', '-i', "sine=frequency=800:sample_rate=48000,volume=0:enable='lt(t,1.9)'",
      '-t', '2.6', '-c:v', 'libx264', '-c:a', 'pcm_s16le', '-metadata', 'title=synthetic-private-tag', 'source.mkv');
    run('-i', 'source.mkv', '-an', '-c:v', 'copy', 'silent.mkv');
    ff.FS.writeFile('logo.png', readFileSync(new URL('../public/' + BRAND_LOGO_PATH, import.meta.url)));

    for (const hasAudio of [true, false]) await t.test(hasAudio ? 'tail tone' : 'generated silence', async () => {
      const outputPath = `final-${hasAudio}.mp4`;
      const options: Parameters<typeof buildClipCommand>[0] = {
        inputPath: hasAudio ? 'source.mkv' : 'silent.mkv', outputPath, hasAudio, frames: 48, logoPath: 'logo.png',
        segment: { id: 'cut', sourceId: 'source', start: .5, duration: 1.6, score: 1, reason: 'manual' },
        settings: { keepFullVideo: true, douyinExport: true, logoOpacity: .45, duration: 25, format: 'vertical', fit: 'contain',
          cropX: .5, resolution: 720, fps: 30, musicStart: 0, gameVolume: 1, musicVolume: 0, bpm: null },
      };
      const command = buildImportSinglePassCommand(options, 1.6);
      assert.equal(command.filter(arg => arg === 'libx264').length, 1);
      assert.ok(!command.includes('concat') && !command.includes('pcm_f32le'));
      assert.equal(command.at(-1), outputPath);
      run(...command);
      const bytes = ff.FS.readFile(outputPath);
      assert.doesNotMatch(Buffer.from(bytes).toString('latin1'), /synthetic-private-tag|Lav[fc][\d.]+|x264 - core/);
      const input = new Input({ formats: [MP4], source: new BlobSource(new Blob([bytes])) });
      const frames = 47; // ceil(48 / 1.025), on the finished 30 fps clock
      try {
        const video = (await input.getPrimaryVideoTrack())!, audio = (await input.getPrimaryAudioTrack())!;
        assert.equal(video.codec, 'avc'); assert.equal(audio.codec, 'aac');
        assert.deepEqual([video.displayWidth, video.displayHeight], [720, 1280]);
        assert.equal((await video.computePacketStats()).packetCount, frames);
        assert.ok(Math.abs(await input.computeDuration([video]) - frames / 30) < .002);
        assert.ok(Math.abs(await input.computeDuration([audio]) - 1.6 / 1.025) < .022);
      } finally { input.dispose(); }

      run('-i', outputPath, '-vf', 'scale=36:64,format=rgb24', '-an', '-f', 'rawvideo', `rgb-${hasAudio}`);
      const rgb: Uint8Array = ff.FS.readFile(`rgb-${hasAudio}`);
      const pixel = (n: number, x: number, y: number) => {
        const offset = ((n * 64 + y) * 36 + x) * 3;
        return rgb.subarray(offset, offset + 3);
      };
      assert.equal(rgb.length, frames * 64 * 36 * 3);
      assert.ok(pixel(0, 25, 61).every(channel => channel < 5), 'opening fade must black out the icon too');
      const faded = pixel(4, 29, 61)[0];
      assert.ok(faded > 15 && faded < 95, `watermark should fade with the picture, got ${faded}`);
      for (const n of [10, frames - 1]) {
        const [base] = pixel(n, 18, 32);
        assert.ok(base > 105 && base < 150, `frame ${n} should be inside the gray cut, got ${base}`);
        const [red, green, blue] = pixel(n, 25, 61);
        assert.ok(green > red + 30 && blue > red + 35, `missing cyan Telegram icon at frame ${n}: ${red},${green},${blue}`);
        const lettering = pixel(n, 29, 61);
        assert.ok(lettering.every(channel => channel > 55) && Math.max(...lettering) - Math.min(...lettering) < 20,
          `missing light hsoftt lettering at frame ${n}: ${lettering}`);
      }
      run('-i', outputPath, '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', `pcm-${hasAudio}`);
      const pcm = Buffer.from(ff.FS.readFile(`pcm-${hasAudio}`));
      function peak(start: number, end: number) {
        let max = 0;
        assert.ok(pcm.length >= Math.ceil(end * 48000) * 2, 'decoded AAC ends early');
        for (let i = Math.floor(start * 48000); i < Math.floor(end * 48000); i++) max = Math.max(max, Math.abs(pcm.readInt16LE(i * 2)));
        return max;
      }
      assert.ok(peak(0, 1.25) < 16, 'tone must not start early');
      const tail = peak(1.54, 1.555);
      assert.ok(hasAudio ? tail > 500 : tail < 16, `unexpected decoded tail amplitude: ${tail}`);
    });
  } finally {
    if (old) Object.defineProperty(globalThis, 'self', old); else Reflect.deleteProperty(globalThis, 'self');
  }
});
