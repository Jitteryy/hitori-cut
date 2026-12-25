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
type Box = { left: number; right: number; top: number; bottom: number };
type Scene = { bars: Bars; name?: Box; /** Another one, in the lower bar. */ call?: Box; /** What the game itself writes, in some of the pieces only. */ own?: (Box & { only?: number[] })[]; /** Its map: a thin frame. */ map?: Box; /** A bright one, against which the bar has a hard edge. */ sky?: boolean; /** So much of the game is black above and below, but for a light that passes now and then near its edge. */ night?: number };
/** The real thread on a page whose canvas draws this scene. */
async function looked(file: File, { bars, name, call, own = [], map, sky, night = 0 }: Scene, wide: boolean): Promise<{ names: Names; first: NamesMessage }> {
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
        const v = y + (j + .5) / height * h, row = (v - bars.top) / (1 - bars.top - bars.bottom), down = 40 * Math.cos((v * 624 + t * 23) / 7), named = [name, call].find(n => n && row > n.top && row < n.bottom && Math.floor(v * 480) % 5 !== 4), lines = own.filter(o => row > o.top && row < o.bottom && Math.floor(v * 480) % 5 !== 4 && (!o.only || o.only.includes(Math.floor((t - 1) / 4)))), rim = map && row > map.top && row < map.bottom && Math.min(row - map.top, map.bottom - row) < .006;
        for (let i = 0; i < width; i++, at += 4) { const lit = named && us[i] > named.left && us[i] < named.right && Math.floor(us[i] * 1067) % 6 < 3, framed = map && us[i] > map.left && us[i] < map.right && (rim || row > map.top && row < map.bottom && Math.min(us[i] - map.left, map.right - us[i]) < .0025), value = row < 0 || row > 1 ? 0 : Math.min(row, 1 - row) < night - .1 * Math.abs(Math.sin(us[i] * 40 + t)) ? framed || lines.some(o => us[i] > o.left && us[i] < o.right && Math.floor(us[i] * 1067) % 6 < 3) ? 200 : 5 : framed || lines.some(o => us[i] > o.left && us[i] < o.right && Math.floor(us[i] * 1067) % 6 < 3) ? 30 : sky && row < .3 ? 205 + across[i] / 20 : across[i] + down; data[at] = lit ? 225 : value; data[at + 1] = lit ? 25 : value; data[at + 2] = lit ? 30 : value * .9; }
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
/** The counter of kills begins at the very edge of the game, the map often does, and the compass keeps still while nobody turns. */
const own = [{ left: .02, right: .17, top: 0, bottom: .05 }, { left: .42, right: .54, top: .02, bottom: .052, only: [0, 2] }], map = { left: .57, right: .64, top: 0, bottom: .148 };
test('the map and the counter of kills right under a black bar are no name', async () => {
  const file = await recording(17), bars = { top: .1, bottom: .1 }, clean = { cut: 0, left: false };
  for (const wide of [true, false]) for (const sky of [true, false]) { const { cut, left, lone = 0 } = (await looked(file, { bars, own, map, sky }, wide)).names; assert.deepEqual({ cut, left, lone }, { ...clean, lone: 0 }, `${wide ? 'long' : 'short'}${sky ? ', bright sky' : ''}`); }
});
test('words in both black bars, or beside the middle in one of them, go with the bars', async () => {
  const file = await recording(17), bars = { top: .125, bottom: .125 }, inBar = (top: number, bottom: number, left = .39, right = .53) => ({ left, right, top: (top - .125) / .75, bottom: (bottom - .125) / .75 }), call = inBar(.91, .95);
  for (const wide of [true, false]) { const { names } = await looked(file, { bars, name: inBar(.05, .085), call, own, map, sky: wide }, wide); near(names.cut, .127); assert.equal(names.left, false); if (!wide) { near(names.bars!.top, .127); near(names.bars!.bottom, .127); } }
  // In a reel nobody sees the corner, but a strip of the bar would stay above the picture. The words below alone go with their bar as well.
  const corner = (await looked(file, { bars, name: inBar(.05, .085, .02, .2), own, map, sky: true }, false)).names; near(corner.cut, .127); near(corner.bars!.top, .127);
  const below = (await looked(file, { bars, call, own, map }, false)).names; assert.equal(below.cut, 0); near(below.bars!.bottom, .127); near(below.bars!.top, .127);
});
test('a dark sky with the signs of the game on it is no bar with words', async () => {
  const file = await recording(17), low = { left: .02, right: .3, top: .955, bottom: .975 }, signs = [{ ...own[0], top: .015, bottom: .055 }, own[1]], chart = { ...map, top: .015 };
  for (const night of [.2, .35]) for (const wide of [true, false]) { const { names } = await looked(file, { bars: { top: 0, bottom: 0 }, own: [...signs, low], map: chart, night }, wide); assert.equal(names.cut, 0, `${night} ${wide}`); assert.ok((names.bars?.bottom ?? 0) < .05 && (names.bars?.top ?? 0) < .05, JSON.stringify(names.bars)); }
});
test('words in a bar that is higher than a quarter go from the long video without the bar', async () => {
  // Its plan is refused when more than a quarter is cut away.
  const file = await recording(17), bars = { top: .275, bottom: .275 }, inBar = (top: number, bottom: number) => ({ left: .39, right: .53, top: (top - .275) / .45, bottom: (bottom - .275) / .45 });
  near((await looked(file, { bars, name: inBar(.12, .17), sky: true }, true)).names.cut, .173); near((await looked(file, { bars, name: inBar(.12, .17), sky: true }, false)).names.cut, .277);
  const across = (await looked(file, { bars: { top: .235, bottom: .235 }, name: { left: .39, right: .53, top: -.06, bottom: .06 }, sky: true }, true)).names; assert.ok(across.cut <= .25, `${across.cut}`);
});
test('black bars do not change the light of a scene', async () => {
  const file = await recording(17), light = async (high: number) => (await looked(file, { bars: { top: high, bottom: high } }, false)).names.light!.map(l => l.grade), full = await light(0), barred = await light(.15);
  // With the bar counted in, the haze stayed and a dark scene became too bright.
  assert.equal(full.length, PIECES.length); assert.ok(full.every(l => l.black > .05));
  for (const [i, { black, white, gamma }] of barred.entries()) { assert.equal(black, full[i].black); assert.ok(Math.abs(white - full[i].white) < .02 && Math.abs(gamma - full[i].gamma) < .02, JSON.stringify([barred[i], full[i]])); }
});
test('a name written in the black bar itself goes with the whole bar, and nothing of the game with it', async () => {
  // The bar ends for the eye where the letters begin.
  const file = await recording(17), bars = { top: .125, bottom: .125 }, inBar = (top: number, bottom: number) => ({ left: .39, right: .53, top: (top - .125) / .75, bottom: (bottom - .125) / .75 });
  for (const [top, bottom, end] of [[.07, .105, .126], [.05, .085, .126], [.11, .15, .153]]) for (const wide of [true, false]) { const { names } = await looked(file, { bars, name: inBar(top, bottom), own, map, sky: wide }, wide); near(names.cut, end); assert.equal(names.left, false); }
});
