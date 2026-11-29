import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nativeEncodeVideo, nativeFrameCount, nativeFrameTiming, nativeVideoBitrate,
  validateNativeGeometry, NativeVideoParts, NATIVE_OUTPUT_LIMIT,
} from '../src/native-video-quality.ts';

const options = { width: 1728, height: 1080, duration: 105, fps: 60 as const };

test('native geometry accepts full 1152x720 HUD scaled to 1728x1080, portrait, square and maximum panorama', () => {
  for (const [w, h] of [[1728, 1080], [1080, 1728], [1080, 1080], [1440, 1080], [3840, 1080], [1080, 3840]]) {
    assert.doesNotThrow(() => validateNativeGeometry(w, h));
  }
  for (const [w, h] of [[1152, 720], [1921, 1080], [3842, 1080], [1080, 99999], [1920, 1920], [NaN, 1080], [Infinity, 1080], [1080, 1080.5]]) {
    assert.throws(() => validateNativeGeometry(w, h));
  }
});

test('full 105/301-second video has every actual CFR60 sample, without cumulative microsecond drift', () => {
  assert.equal(nativeFrameCount(105), 6300);
  assert.equal(nativeFrameCount(301), 18060);
  assert.equal(nativeFrameCount(0.5), 30);
  assert.equal(nativeFrameCount(105.01), 6301, 'a partial final frame is held, not truncated');
  assert.equal(nativeFrameCount(1 / 60), 1);
  assert.equal(nativeFrameCount(0.000001), 1);
  assert.equal(nativeFrameCount(1e-15), 1);
  let previous = -1;
  for (let i = 0; i < nativeFrameCount(301); i++) {
    const frame = nativeFrameTiming(i);
    assert.equal(frame.timestamp, i / 60);
    assert.equal(frame.duration, 1 / 60);
    assert.ok(frame.timestamp > previous);
    assert.equal(Math.round(frame.timestamp * 60), i);
    previous = frame.timestamp;
  }
  const end = nativeFrameTiming(18059);
  assert.equal(end.timestamp + end.duration, 301);
});

test('CFR rejects invalid duration/index rather than manufacturing an incomplete frame grid', () => {
  for (const duration of [0, -1, 301.001, Infinity, -Infinity, NaN]) assert.throws(() => nativeFrameCount(duration));
  for (const index of [-1, 0.5, 18060, Infinity, NaN]) assert.throws(() => nativeFrameTiming(index));
});

test('12Mbps preferred bitrate adapts for entire 301s plus original AAC and rate-control/MP4 reserve', () => {
  assert.equal(NATIVE_OUTPUT_LIMIT, 242 * 1024 * 1024);
  assert.equal(nativeVideoBitrate(105, 3 * 1024 * 1024), 12_000_000);
  for (const duration of [0.5, 105, 180, 250, 301]) {
    const audioBytes = Math.ceil(duration * 192_000 / 8);
    const bitrate = nativeVideoBitrate(duration, audioBytes);
    assert.ok(bitrate >= 1_000_000 && bitrate <= 12_000_000);
    assert.ok(bitrate * (nativeFrameCount(duration) / 60) / 8 * 1.12 + audioBytes + 4 * 1024 * 1024 <= NATIVE_OUTPUT_LIMIT);
  }
  assert.ok(nativeVideoBitrate(301) < 7_000_000);
  assert.throws(() => nativeVideoBitrate(301, NATIVE_OUTPUT_LIMIT));
  for (const bytes of [-1, Infinity, NaN, 0.5]) assert.throws(() => nativeVideoBitrate(105, bytes));
});

test('bounded streaming MP4 collector preserves random header patches and never pads/truncates unnoticed', async () => {
  const parts = new NativeVideoParts();
  parts.write(0, new Uint8Array([0, 1, 2, 3]));
  parts.write(4, new Uint8Array([4, 5, 6, 7]));
  parts.write(2, new Uint8Array([20, 30, 40]));
  parts.write(7, new Uint8Array([70, 80]));
  parts.write(0, new Uint8Array());
  const file = parts.finish('output.mp4');
  assert.equal(file.type, 'video/mp4');
  assert.equal(file.size, 9);
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [0, 1, 20, 30, 40, 5, 6, 70, 80]);
  parts.clear();
  assert.equal(parts.size, 0);
  assert.throws(() => parts.finish('empty.mp4'));
  parts.write(5, new Uint8Array([1]));
  assert.throws(() => parts.finish('missing-header.mp4'));
  assert.throws(() => parts.write(NATIVE_OUTPUT_LIMIT, new Uint8Array([1])));
  assert.throws(() => parts.write(-1, new Uint8Array([1])));
});

test('unsupported native browser returns null; cancellation is always an AbortError, even for arbitrary signal reason', async () => {
  const file = new File(['test'], 'source.mp4', { type: 'video/mp4' });
  // Node has no native VideoEncoder/VideoDecoder; no mediabunny import or network request is needed.
  assert.equal(await nativeEncodeVideo(file, options), null);
  const abort = new AbortController();
  abort.abort('user canceled');
  await assert.rejects(nativeEncodeVideo(file, { ...options, signal: abort.signal }), { name: 'AbortError' });
  await assert.rejects(nativeEncodeVideo(new File([], 'empty.mp4'), options), /250/);
  await assert.rejects(nativeEncodeVideo(file, { ...options, duration: 302 }), /301/);
  await assert.rejects(nativeEncodeVideo(file, { ...options, fps: 30 as 60 }), /60 fps/);
});
