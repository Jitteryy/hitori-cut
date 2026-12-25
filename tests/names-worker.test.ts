import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferTarget, CustomVideoDecoder, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, registerDecoder, VideoSample, type VideoCodec } from 'mediabunny';
import type { Bars, Names, NamesMessage } from '../src/auto/names';

const WIDTH = 160, HEIGHT = 72, PIECES = [1, 5, 9, 13].map(start => ({ start, end: start + 3 }));
/** A decoder that knows nothing but the time of a picture. */
class Plain extends CustomVideoDecoder {
  static supports(codec: VideoCodec): boolean { return codec === 'vp9'; }
  init(): void {} flush(): void {} close(): void {}
  decode(packet: EncodedPacket): void { this.onSample(new VideoSample(new Uint8Array(WIDTH * HEIGHT * 4), { format: 'RGBX', codedWidth: WIDTH, codedHeight: HEIGHT, timestamp: packet.timestamp, duration: packet.duration })); }
}
registerDecoder(Plain);
async function recording(seconds: number): Promise<File> {
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() }), video = new EncodedVideoPacketSource('vp9');
  output.addVideoTrack(video, { frameRate: 10 }); await output.start();
  for (let i = 0; i < seconds * 10; i++) await video.add(new EncodedPacket(new Uint8Array(20).fill(i + 1), i % 10 ? 'delta' : 'key', i / 10, .1), i ? undefined : { decoderConfig: { codec: 'vp09.00.10.08', codedWidth: WIDTH, codedHeight: HEIGHT } });
  await output.finalize(); return new File([output.target.buffer!], 'one.mp4', { type: 'video/mp4' });
}
/** Black bars above and below a world that moves, and somebody's name that stays. Its heights are shares of the game. */
type Scene = { bars: Bars; name?: { left: number; right: number; top: number; bottom: number } };
/** The real thread on a page whose canvas draws this scene. */
async function looked(file: File, { bars, name }: Scene, wide: boolean): Promise<{ names: Names; first: NamesMessage }> {
  const g = globalThis as Record<string, unknown>, before = [g.self, g.OffscreenCanvas, g.VideoFrame, g.onmessage, g.OffscreenCanvasRenderingContext2D], said: NamesMessage[] = [];
  g.self = { postMessage: (m: NamesMessage) => { said.push(m); } }; g.onmessage = null;
  g.VideoFrame = class { timestamp: number; constructor(_: unknown, { timestamp }: { timestamp: number }) { this.timestamp = timestamp; } close() {} };
  const Context = class {
    shown = { t: 0, x: 0, y: 0, w: 1, h: 1 };
    save() {} restore() {} translate() {} rotate() {} scale() {}
    drawImage(frame: { timestamp: number }, x: number, y: number, w: number, h: number) { this.shown = { t: frame.timestamp / 1e5, x: x / WIDTH, y: y / HEIGHT, w: w / WIDTH, h: h / HEIGHT }; }
    getImageData(_x: number, _y: number, width: number, height: number) {
      const { t, x, y, w, h } = this.shown, data = new Uint8ClampedArray(width * height * 4).fill(255), us = Array.from({ length: width }, (_, i) => x + (i + .5) / width * w), across = us.map(u => 110 + 50 * Math.sin((u * 1067 + t * 37) / 9));
      for (let j = 0, at = 0; j < height; j++) {
        const v = y + (j + .5) / height * h, row = (v - bars.top) / (1 - bars.top - bars.bottom), down = 40 * Math.cos((v * 624 + t * 23) / 7), named = name && row > name.top && row < name.bottom && Math.floor(v * 480) % 5 !== 4;
        for (let i = 0; i < width; i++, at += 4) { const lit = named && us[i] > name.left && us[i] < name.right && Math.floor(us[i] * 1067) % 6 < 3, value = row < 0 || row > 1 ? 0 : across[i] + down; data[at] = lit ? 225 : value; data[at + 1] = lit ? 25 : value; data[at + 2] = lit ? 30 : value * .9; }
      }
      return { data };
    }
  };
  g.OffscreenCanvasRenderingContext2D = Context; g.OffscreenCanvas = class { constructor(readonly width: number, readonly height: number) {} getContext() { return new Context(); } };
  try {
    await import('../src/auto/names.worker'); worker ??= g.onmessage as typeof worker; await worker!({ data: { file, pieces: PIECES, wide } });
    const last = said[said.length - 1]; assert.ok(last.names, JSON.stringify(last)); return { names: last.names, first: said[0] };
  } finally { [g.self, g.OffscreenCanvas, g.VideoFrame, g.onmessage, g.OffscreenCanvasRenderingContext2D] = before; }
}
let worker: ((event: unknown) => Promise<void>) | undefined;
const near = (value: number, wanted: number) => assert.ok(Math.abs(value - wanted) < .006, `${value} instead of ${wanted}`);

test('a name under the black bar of a recording is found for the long video as well', async () => {
  const file = await recording(17), bars = { top: .098, bottom: .098 }, name = { left: .41, right: .59, top: .12, bottom: .165 }, edge = .098 + .165 * .804 + .003;
  const reel = await looked(file, { bars, name }, false); near(reel.names.cut, edge); near(reel.names.bars!.top, .1);
  const film = await looked(file, { bars, name }, true); near(film.names.cut, edge); assert.equal(film.names.left, false);
  // The film finds the bars and judges the light by itself.
  assert.deepEqual([film.names.bars, film.names.light], [undefined, undefined]);
  // Neither the bar nor the world under it is a name, and without bars nothing changes.
  assert.equal((await looked(file, { bars }, true)).names.cut, 0); near((await looked(file, { bars: { top: 0, bottom: 0 }, name }, true)).names.cut, .168);
  assert.deepEqual(film.first, { progress: 0 }, 'it speaks before it opens the recording');
});
test('a name written in the black bar itself goes from the long video too', async () => {
  // The bar ends for the eye where the letters begin, so they stand where the compass would be.
  const file = await recording(17), bars = { top: .125, bottom: .125 }, inBar = (top: number, bottom: number) => ({ left: .41, right: .59, top: (top - .125) / .75, bottom: (bottom - .125) / .75 });
  for (const [top, bottom] of [[.07, .105], [.05, .085]]) for (const wide of [true, false]) { const { names } = await looked(file, { bars, name: inBar(top, bottom) }, wide); near(names.cut, bottom + .003); assert.equal(names.left, false); }
});
