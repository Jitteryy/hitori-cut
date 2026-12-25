import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioSample, AudioSampleSource, BufferTarget, CustomVideoDecoder, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, registerDecoder, VideoSample, type VideoCodec } from 'mediabunny';
import type { ScanMessage } from '../src/auto/scan';

const WIDTH = 64, HEIGHT = 36, RATE = 48_000;
/** A decoder that knows nothing but the time of a picture. */
class Plain extends CustomVideoDecoder {
  static supports(codec: VideoCodec): boolean { return codec === 'vp9'; }
  init(): void {} flush(): void {} close(): void {}
  decode(packet: EncodedPacket): void { this.onSample(new VideoSample(new Uint8Array(WIDTH * HEIGHT * 4).fill(90), { format: 'RGBX', codedWidth: WIDTH, codedHeight: HEIGHT, timestamp: packet.timestamp, duration: packet.duration })); }
}
registerDecoder(Plain);
/** Ten pictures a second and a sound that begins at zero. What was cut off without writing the file anew is still in it, before zero. */
async function recording(cutOff: number, seconds: number): Promise<File> {
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() }), video = new EncodedVideoPacketSource('vp9'), audio = new AudioSampleSource({ codec: 'pcm-s16' });
  output.addVideoTrack(video, { frameRate: 10 }); output.addAudioTrack(audio); await output.start();
  for (let i = 0; i < (cutOff + seconds) * 10; i++) await video.add(new EncodedPacket(new Uint8Array(20).fill(i + 1), i % 10 ? 'delta' : 'key', i / 10 - cutOff, .1), i ? undefined : { decoderConfig: { codec: 'vp09.00.10.08', codedWidth: WIDTH, codedHeight: HEIGHT } });
  for (let at = -cutOff; at < seconds - 1e-6; at += .1) { const data = Float32Array.from({ length: RATE / 10 }, (_, i) => at < -1e-6 ? 0 : .5 * Math.sin(i * .2)), sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 1, sampleRate: RATE, timestamp: at }); await audio.add(sample); sample.close(); }
  await output.finalize(); return new File([output.target.buffer!], 'one.mp4', { type: 'video/mp4' });
}
/** The real thread on a page that only notes which pictures are drawn. */
async function scanned(file: File): Promise<{ drawn: number[]; scan: Extract<ScanMessage, { type: 'done' }>['scan'] }> {
  const g = globalThis as Record<string, unknown>, before = [g.self, g.OffscreenCanvas, g.VideoFrame, g.onmessage, g.OffscreenCanvasRenderingContext2D], drawn: number[] = []; let last: ScanMessage | undefined;
  g.self = { postMessage: (m: ScanMessage) => { last = m; } }; g.onmessage = null;
  g.VideoFrame = class { timestamp: number; constructor(_: unknown, { timestamp }: { timestamp: number }) { this.timestamp = timestamp; } close() {} };
  const Context = class { save() {} restore() {} beginPath() {} rect() {} clip() {} translate() {} rotate() {} scale() {} drawImage(frame: { timestamp: number }) { drawn.push(frame.timestamp / 1e6); } getImageData(_x: number, _y: number, w: number, h: number) { return { data: new Uint8ClampedArray(w * h * 4).fill(90) }; } };
  g.OffscreenCanvasRenderingContext2D = Context; g.OffscreenCanvas = class { constructor(readonly width: number, readonly height: number) {} getContext() { return new Context(); } };
  try {
    await import('../src/auto/scan.worker'); await (g.onmessage as (event: unknown) => Promise<void>)({ data: { file, id: 'a' } });
    assert.equal(last?.type, 'done', JSON.stringify(last)); return { drawn, scan: (last as Extract<ScanMessage, { type: 'done' }>).scan };
  } finally { [g.self, g.OffscreenCanvas, g.VideoFrame, g.onmessage, g.OffscreenCanvasRenderingContext2D] = before; }
}

test('the beginning that was cut off without writing the file anew is neither seen nor heard', async () => {
  const { drawn, scan } = await scanned(await recording(1.5, 4));
  assert.ok(drawn.length > 100 && Math.min(...drawn) > -.05, `the first picture looked at: ${Math.min(...drawn)} s`);
  assert.ok(Math.abs(scan.duration - 4) < .11 && Math.abs(scan.fps - 10) < .3, `${scan.duration} s, ${scan.fps} frames`);
  // The sound begins at zero, and every value keeps its time.
  const { all } = scan.sound!; assert.ok(Math.abs(all.length - 400) <= 2, `${all.length} values`); assert.ok(all[5] > -20, `${all[5]} dB at the beginning`);
});
