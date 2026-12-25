import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferTarget, CustomVideoDecoder, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, registerDecoder, VideoSample, type VideoCodec } from 'mediabunny';
import type { Range } from '../src/auto/shots';
import type { StillsMessage } from '../src/youtube/stills';

const WIDTH = 64, HEIGHT = 36;
let decoded = 0;
/** A decoder that knows nothing but the time of a picture. */
class Plain extends CustomVideoDecoder {
  static supports(codec: VideoCodec): boolean { return codec === 'vp9'; }
  init(): void {} flush(): void {} close(): void {}
  decode(packet: EncodedPacket): void { decoded++; this.onSample(new VideoSample(new Uint8Array(WIDTH * HEIGHT * 4), { format: 'RGBX', codedWidth: WIDTH, codedHeight: HEIGHT, timestamp: packet.timestamp, duration: packet.duration })); }
}
registerDecoder(Plain);
/** Ten pictures a second, `keys` are the seconds of the key frames. While the picture stands still, the encoder has little to write, and a `lazy` recorder writes nothing but key frames. */
async function recording(seconds: number, keys: readonly number[], still: readonly Range[] = [], lazy = false): Promise<File> {
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() }), video = new EncodedVideoPacketSource('vp9');
  output.addVideoTrack(video, { frameRate: 10 }); await output.start();
  const kept = Array.from({ length: seconds * 10 }, (_, i) => i).filter(i => !lazy || keys.includes(i / 10) || !still.some(s => i / 10 > s.start && i / 10 < s.end));
  for (const [n, i] of kept.entries()) await video.add(new EncodedPacket(new Uint8Array(still.some(s => i / 10 > s.start && i / 10 < s.end) ? 20 : 400).fill(i + 1), keys.includes(i / 10) ? 'key' : 'delta', i / 10, ((kept[n + 1] ?? seconds * 10) - i) / 10), i ? undefined : { decoderConfig: { codec: 'vp09.00.10.08', codedWidth: WIDTH, codedHeight: HEIGHT } });
  await output.finalize(); return new File([output.target.buffer!], 'one.mp4', { type: 'video/mp4' });
}
let worker: ((event: unknown) => Promise<void>) | undefined;
/** The real thread on a page whose canvas draws a game that moves, and between these seconds a picture that does not. */
async function stills(file: File, still: readonly Range[]): Promise<Range[]> {
  const g = globalThis as Record<string, unknown>, before = [g.self, g.OffscreenCanvas, g.VideoFrame, g.onmessage, g.OffscreenCanvasRenderingContext2D]; let last: StillsMessage | undefined;
  g.self = { postMessage: (m: StillsMessage) => { last = m; } }; g.onmessage = null; decoded = 0;
  g.VideoFrame = class { timestamp: number; constructor(_: unknown, { timestamp }: { timestamp: number }) { this.timestamp = timestamp; } close() {} };
  const Context = class {
    time = 0;
    save() {} restore() {} translate() {} rotate() {} scale() {} drawImage(frame: { timestamp: number }) { this.time = frame.timestamp / 1e6; }
    getImageData(_x: number, _y: number, w: number, h: number) { const at = this.time, seed = still.findIndex(s => at > s.start - .01 && at < s.end - .01), shift = seed < 0 ? Math.round(at * 10) * 7 : 1000 * (seed + 1); return { data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => 100 + 80 * Math.sin(((i >> 2) + shift) / 5)) }; }
  };
  g.OffscreenCanvasRenderingContext2D = Context; g.OffscreenCanvas = class { getContext() { return new Context(); } };
  try {
    await import('../src/youtube/stills.worker'); worker ??= g.onmessage as typeof worker; await worker!({ data: { file } });
    assert.ok(last?.still, JSON.stringify(last)); return last.still;
  } finally { [g.self, g.OffscreenCanvas, g.VideoFrame, g.onmessage, g.OffscreenCanvasRenderingContext2D] = before; }
}
const near = (found: readonly Range[], wanted: readonly Range[]) => assert.ok(found.length === wanted.length && found.every((f, i) => Math.abs(f.start - wanted[i].start) < .55 && Math.abs(f.end - wanted[i].end) < .75), JSON.stringify(found));

test('a loading picture with a single key frame is found', async () => {
  // The encoder begins a new row of pictures where the whole picture changes: once with the loading picture and once with the game.
  const loading = [{ start: 20, end: 26 }], keys = [0, 8, 16, 20, 26, 34, 42, 50];
  near(await stills(await recording(58, keys), loading), loading);
  // At the very beginning and at the very end of a recording as well.
  const ends = [{ start: 0, end: 5 }, { start: 52, end: 58 }]; near(await stills(await recording(58, [0, 5, 13, 21, 29, 37, 45, 52]), ends), ends);
  // Two key frames in it were enough before, and hardly any in the whole recording.
  near(await stills(await recording(58, [0, 8, 16, 20, 24, 26, 34, 42, 50]), loading), loading); near(await stills(await recording(58, [0, 30]), loading), loading);
});
test('the key frame may come anywhere in a loading picture, or right behind another one', async () => {
  // Regular key frames: the only one stands near the end of the picture, or near its beginning.
  for (const loading of [[{ start: 13, end: 22.5 }], [{ start: 18, end: 25 }]]) near(await stills(await recording(58, [0, 10, 20, 30, 40, 50]), loading), loading);
  const after = [{ start: 20, end: 26 }]; near(await stills(await recording(58, [0, 9.5, 19.5, 20, 30, 40, 50]), after), after);
});
test('the only key frame may come right before the end of the loading picture', async () => {
  for (const loading of [[{ start: 50.1, end: 56.7 }], [{ start: 43, end: 48.9 }]]) near(await stills(await recording(64, [0, 8, 16, 24, 32, 40, 48, 56], loading), loading), loading);
  // A phone may write no picture at all until something moves. The last one before that is a large one: the whole picture changed.
  const lazy = [{ start: 50.1, end: 56.7 }]; near(await stills(await recording(64, [0, 8, 16, 24, 32, 40, 48, 56], lazy, true), lazy), lazy);
  // A short rest of the player at every key frame costs no more than before.
  const pauses = [0, 8, 16, 24, 32, 40, 48, 56], rests = pauses.map(start => ({ start, end: start + 1 })); assert.deepEqual(await stills(await recording(60, pauses, rests), rests), []); assert.ok(decoded < 300, `${decoded} pictures of 600`);
});
test('a recording with hardly any key frames is opened once from the beginning to the end', async () => {
  const pauses = Array.from({ length: 9 }, (_, i) => ({ start: 6 + i * 12, end: 7 + i * 12 })), loading = { start: 61, end: 65 };
  near(await stills(await recording(120, [0]), [...pauses.filter(p => p.start !== 66), loading]), [loading]); assert.ok(decoded < 1300, `${decoded} pictures of 1200`);
});
test('a game that never stands still costs little more than its key frames', async () => {
  assert.deepEqual(await stills(await recording(60, [0, 8, 16, 24, 32, 40, 48, 56]), []), []); assert.ok(decoded < 100, `${decoded} pictures of 600`);
  // A second without a move at every key frame is no loading picture, and it is not looked at for long.
  const pauses = [0, 8, 16, 24, 32, 40, 48, 56]; assert.deepEqual(await stills(await recording(60, pauses), pauses.map(start => ({ start, end: start + 1 }))), []); assert.ok(decoded < 300, `${decoded} pictures of 600`);
  const rests = pauses.map(start => ({ start, end: start + 2.2 })); assert.deepEqual(await stills(await recording(60, pauses), rests), []); assert.ok(decoded < 900, `${decoded} pictures of 600`);
  // With a key frame every two seconds a picture that stays has several of them, and nothing else is opened.
  assert.deepEqual(await stills(await recording(60, Array.from({ length: 30 }, (_, i) => i * 2)), []), []); assert.ok(decoded < 60, `${decoded} pictures of 600`);
});
