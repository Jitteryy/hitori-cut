import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nativeEncodeVideo, nativeFrameCount, nativeFrameLead, nativeFrameTiming, nativeVideoBitrate,
  validateNativeGeometry, NativeVideoParts, NATIVE_OUTPUT_LIMIT, nativeDrawRect, drawNativeFrame,NATIVE_RENDER_INPUT_LIMIT, sourceLengthIssue, wholePart, narrowRange,
} from '../src/native-video-quality.ts';

const options = { width: 1728, height: 1080, duration: 105, fps: 60 as const };

test('local editor keeps its 1.5GiB sliced-input allowance without widening public-converter limits',async()=>{
  const file=new File(['small fixture'],'large.mp4');Object.defineProperty(file,'size',{value:NATIVE_RENDER_INPUT_LIMIT});
  assert.equal(await nativeEncodeVideo(file,{...options,width:1080,height:1920,framing:{fit:'blur',cropX:.5}}),null);
  await assert.rejects(nativeEncodeVideo(file,options),/250/);
  const oversized=new File(['fixture'],'over.mp4');Object.defineProperty(oversized,'size',{value:NATIVE_RENDER_INPUT_LIMIT+1});
  await assert.rejects(nativeEncodeVideo(oversized,{...options,width:1080,height:1920,framing:{fit:'blur',cropX:.5}}),/1,5/);
});

test('editor cut offsets and final-frame hold are bounded before querying native capabilities', async () => {
  const file = new File(['fixture'], 'clip.mp4');
  const opts = { ...options, width: 1280, height: 720, duration: .211, fps: 30 as const, framing: { fit: 'contain' as const, cropX: .5 } };
  const cut = { start: 3.5, sourceDuration: 10, contentFrames: 6, outputFrames: 10000 };
  assert.equal(await nativeEncodeVideo(file, { ...opts, cut }), null);
  for (const patch of [{ start: -1 }, { start: NaN }, { start: 10 }, { sourceDuration: Infinity },
    { contentFrames: 5 }, { contentFrames: 8 }, { outputFrames: 5 }, { outputFrames: Infinity }]) {
    await assert.rejects(nativeEncodeVideo(file, { ...opts, cut: { ...cut, ...patch } }), /границы/);
  }
  await assert.rejects(nativeEncodeVideo(file, { ...options, cut }), /границы/);
});

test('a recording that broke off is named with its whole part, and the whole part can still be made', () => {
  const issue = sourceLengthIssue('match.mp4', 7.74, 20, 20)!;
  assert.match(issue, /«match\.mp4» оборвана/);
  assert.match(issue, /из 20,0 с целы только первые 7,7 с/);
  assert.doesNotMatch(issue, /301/);
  assert.equal(sourceLengthIssue('match.mp4', 7.74, 20, 7.5), null);
  assert.equal(sourceLengthIssue('match.mp4', 19.9, 20, 20), null);
  for (const [actual, stated] of [[302, 302], [NaN, 20], [30, 20]]) assert.match(sourceLengthIssue('match.mp4', actual, stated, stated)!, /301/);
});

test('the whole part of a broken-off recording is found in a few looks', async () => {
  let looks = 0;
  const whole = await wholePart(20, async time => { looks++; return time <= 7.72; });
  assert.ok(whole <= 7.72 && whole > 7.66, String(whole));
  assert.ok(looks < 12);
  assert.equal(await wholePart(20, async () => false), 0);
});

test('explicit framing alone enables 720/1080 vertical/landscape geometry and 30/48/60fps', async () => {
  const framing = { fit: 'blur' as const, cropX: 0.5 };
  for (const [width, height] of [[720, 1280], [1280, 720], [1080, 1920], [1920, 1080]]) {
    assert.doesNotThrow(() => validateNativeGeometry(width, height, framing));
    for (const fps of [30, 48, 60] as const) {
      assert.equal(await nativeEncodeVideo(new File(['test'], 'source.mp4'), { ...options, width, height, fps, framing }), null);
    }
  }
  for (const [w, h] of [[1728, 1080], [1080, 1080], [721, 1280], [3840, 2160]]) {
    assert.throws(() => validateNativeGeometry(w, h, framing));
  }
  for (const cropX of [-1, 2, NaN]) assert.throws(() => validateNativeGeometry(1080, 1920, { ...framing, cropX }));
});

test('optional 30fps timing retains the real final partial frame and exact rational boundaries', () => {
  assert.equal(nativeFrameCount(105.19, 30), 3156);
  assert.equal(nativeFrameCount(105.19, 60), 6312);
  assert.equal(nativeFrameCount(301, 30), 9030);
  assert.equal(nativeFrameCount(1 + 1e-7, 30), 31);
  assert.deepEqual(nativeFrameTiming(3155, 30), { timestamp: 3155 / 30, duration: 1 / 30 });
  assert.throws(() => nativeFrameTiming(9030, 30));
  assert.equal(nativeFrameCount(18.46875, 48), 887);
  assert.throws(() => nativeFrameCount(105, 24 as 30));
});

test('contain and blur foreground preserve every edge; only explicit crop discards image edges', () => {
  const rect = nativeDrawRect(1080, 1920, 1920, 1080, 'contain');
  assert.equal(rect.x, 0);
  assert.equal(rect.width, 1080);
  assert.equal(rect.height, 607.5);
  assert.equal(rect.y, (1920 - 607.5) / 2);
  for (const cropX of [0, 0.5, 1]) {
    const crop = nativeDrawRect(1080, 1920, 1920, 1080, 'crop', cropX);
    assert.equal(crop.height, 1920);
    assert.equal(crop.x, (1080 - crop.width) * cropX);
  }
  const calls: { filter: string; rect: number[] }[] = [];
  const context = { filter: 'none', fillStyle: '', save() {}, restore() {}, fillRect() {} };
  const sample = { draw(_ctx: unknown, ...rect: number[]) { calls.push({ filter: context.filter, rect }); } };
  drawNativeFrame(sample as Parameters<typeof drawNativeFrame>[0], context as unknown as CanvasRenderingContext2D,
    1080, 1920, 1920, 1080, { fit: 'blur', cropX: 1 });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].filter, 'blur(24px)');
  assert.equal(calls[1].filter, 'none');
  assert.deepEqual(calls[1].rect, [rect.x, rect.y, rect.width, rect.height]);
});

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

test('a clock in whole milliseconds loses no frame and shows none twice, wherever the cut begins', () => {
  // The loop of the encoder: the frame on screen is the last one whose clock has come.
  const shownAt = (clocks: number[], start: number, fps: number, count: number, aimed = true) => {
    const first = Math.max(0, clocks.findLastIndex(t => t <= start + 1e-7)), lead = aimed ? nativeFrameLead(clocks[first], clocks[first + 1], start, fps) : 0;
    return Array.from({ length: count }, (_, i) => Math.max(first, clocks.findLastIndex(t => t <= start + i / fps + lead + 1e-7)));
  };
  const exact = (fps: number) => Array.from({ length: 400 }, (_, i) => i / fps), rounded = (fps: number) => exact(fps).map(t => Math.round(t * 1000) / 1000);
  for (const start of [0, .05, 1, 1.0042, 1.0125]) {
    const order = shownAt(rounded(60), start, 60, 120);
    assert.ok(order.every((frame, i) => !i || frame === order[i - 1] + 1), `60 fps from ${start}`);
    const pairs = shownAt(rounded(30), start, 60, 120);
    assert.ok(pairs.every((frame, i) => i < 2 || frame === pairs[i - 2] + 1), `30 fps in 60 from ${start}`);
  }
  // A recording with an exact clock is read as before, and a still picture never holds the rest back.
  for (const fps of [30, 60, 120]) for (const start of [0, 1.0042, 1.0125]) assert.deepEqual(shownAt(exact(fps), start, 60, 120), shownAt(exact(fps), start, 60, 120, false));
  assert.ok(Math.abs(nativeFrameLead(0, 5, 3.004, 60)) <= 1 / 60);
  assert.ok(Math.abs(nativeFrameLead(.3, .3 + 1 / 60, 0, 60) - 1 / 120) < 1e-9);
});

test('a picture put into the usual range of brightness keeps every step between black and white', () => {
  const state = { globalAlpha: 1, fillStyle: '' }, seen: { alpha: number; grey: number; area: number[] }[] = [];
  const context = { ...state, save() {}, restore() { Object.assign(context, state); }, fillRect(...area: number[]) { seen.push({ alpha: context.globalAlpha, grey: Number(/\d+/.exec(context.fillStyle)![0]), area }); } };
  narrowRange(context as unknown as CanvasRenderingContext2D, 720, 1280);
  assert.equal(seen.length, 1); assert.deepEqual(seen[0].area, [0, 0, 720, 1280]);
  assert.deepEqual([context.globalAlpha, context.fillStyle], [1, '']);
  const made = (value: number) => Math.round(value * (1 - seen[0].alpha) + seen[0].grey * seen[0].alpha);
  for (const value of [0, 20, 128, 255]) assert.equal(made(value), Math.round(16 + value * 219 / 255));
});
