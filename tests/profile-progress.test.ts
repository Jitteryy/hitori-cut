import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createProfileProgress } from '../src/profile-progress';

function fixture() {
  let clock = 0, stalls = 0;
  const frames: number[] = [], times: number[] = [];
  const monitor = createProfileProgress({ frames: 300, fps: 30, now: () => clock,
    onFrame: n => frames.push(n), onTime: p => times.push(p), onStall: () => { stalls++; } });
  return { ...monitor, frames, times, at: (ms: number) => { clock = ms; }, stalls: () => stalls };
}

test('uses actual monotonic frames, coalesces bursts and flushes latest on tick', () => {
  const m = fixture();
  try {
    for (const s of ['dup frame=8', 'frame=2.1', 'frame=-4', 'frame=1000', '[x264] frame I:7']) m.log(s);
    assert.deepEqual(m.frames, []);
    m.log('frame=    1 fps=0.0 time=00:00:09.90');
    m.progress(10_000_000);
    for (let frame = 2; frame <= 300; frame++) m.log(`frame= ${frame} fps=8`);
    m.at(499); m.tick(); assert.deepEqual(m.frames, [1]);
    m.at(500); m.log('frame=   7'); m.tick(); m.tick();
    assert.deepEqual(m.frames, [1, 300]); assert.deepEqual(m.times, []);
  } finally { m.dispose(); }
});

test('fallback drops initial audio offsets and discontinuities; it never invents frames', () => {
  const m = fixture();
  try {
    m.progress(NaN); m.progress(-100); m.progress(0);
    m.at(300); m.progress(1_000_000); m.progress(2_000_000);
    m.at(2500); m.progress(8_000_000); // abrupt audio lead
    assert.deepEqual(m.times, []);
    m.progress(8_500_000); assert.deepEqual(m.times, [0.05]);
    assert.deepEqual(m.frames, []);
    m.log('frame=    1 fps=0'); m.progress(10_000_000);
    m.at(3000); m.tick(); assert.deepEqual(m.frames, [1]); assert.deepEqual(m.times, [0.05]);
  } finally { m.dispose(); }
});

test('watchdog fires once after three silent minutes, or after the last actual frame advance', () => {
  for (const withFrame of [false, true]) {
    const m = fixture();
    try {
      const lastAdvance = withFrame ? 140_000 : 0;
      if (withFrame) {
        m.log('frame= 1'); m.at(lastAdvance); m.log('frame= 2');
        m.at(250_000); m.progress(9_000_000); m.log('frame= 2'); m.log('diagnostic');
      }
      m.at(lastAdvance + 179_999); m.tick(); assert.equal(m.stalls(), 0);
      m.at(lastAdvance + 180_000); m.tick(); m.tick(); m.log('frame= 3');
      assert.equal(m.stalls(), 1);
    } finally { m.dispose(); }
  }
});

test('repeated EOF time does not defeat watchdog; disposing suppresses all late events', () => {
  const m = fixture();
  try {
    m.at(1000); m.progress(10_000_000);
    m.at(180_000); m.progress(11_000_000); m.tick(); assert.equal(m.stalls(), 0);
    m.at(181_000); m.tick(); assert.equal(m.stalls(), 1); assert.deepEqual(m.times, []);
  } finally { m.dispose(); }
  const d = fixture(); d.dispose(); d.at(999_999); d.log('frame= 2'); d.progress(999); d.tick();
  assert.deepEqual(d.frames, []); assert.equal(d.stalls(), 0);
});

test('bundled FFmpeg WASM: explicit -stats emits parseable frame lines at loglevel error', async () => {
  const require = createRequire(import.meta.url);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  const m = fixture();
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let clock = 0;
    ff.setLogger(({ message }: { message: string }) => { m.at(clock += 500); m.log(message); });
    ff.setProgress(({ time }: { time: number }) => m.progress(time));
    assert.equal(ff.exec('-loglevel', 'error', '-stats', '-stats_period', '0.005', '-f', 'lavfi', '-i',
      'testsrc2=size=160x90:rate=30', '-frames:v', '60', '-c:v', 'libx264', '-f', 'null', '-'), 0);
    assert.ok(m.frames.some(frame => frame > 0 && frame < 60));
    assert.equal(m.frames.at(-1), 60);
  } finally {
    m.dispose();
    if (old) Object.defineProperty(globalThis, 'self', old); else Reflect.deleteProperty(globalThis, 'self');
  }
});
