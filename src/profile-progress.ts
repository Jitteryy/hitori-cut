/** Monitor one FFmpeg invocation. Use -stats for frame lines even at loglevel error.
 * No ETA: neither startup latency nor the mux/audio clock predicts encoding speed. */
export function createProfileProgress(options: {
  frames: number;
  fps: number;
  onFrame: (encodedFrames: number) => void;
  /** Approximate output-time fraction only; never an encoded frame count. */
  onTime?: (fraction: number) => void;
  onStall: () => void;
  now?: () => number;
}) {
  const { frames, fps } = options;
  if (!Number.isSafeInteger(frames) || frames <= 0 || !Number.isFinite(fps) || fps <= 0) {
    throw new RangeError('Invalid final encode timing');
  }
  const now = options.now ?? (() => performance.now());
  const cadenceMs = 500;
  const stallMs = 180_000;
  const durationUs = frames / fps * 1_000_000;
  const started = now();
  let lastAdvance = started, lastReport = -Infinity;
  let frame = -1, reportedFrame = -1;
  let timeHighWater = -1, timeFraction = 0, reportedTime = 0;
  let stopped = false;
  const timer = setInterval(tick, cadenceMs);

  function dispose() {
    stopped = true;
    clearInterval(timer);
  }
  function publish(at: number) {
    if (at - lastReport < cadenceMs) return;
    if (frame > reportedFrame) {
      lastReport = at;
      reportedFrame = frame;
      options.onFrame(frame);
    } else if (frame < 0 && timeFraction > reportedTime && options.onTime) {
      lastReport = at;
      reportedTime = timeFraction;
      options.onTime(timeFraction);
    }
  }
  function tick() {
    if (stopped) return;
    const at = now();
    if (at - lastAdvance >= stallMs) {
      dispose(); // one-shot even if onStall terminates the worker synchronously
      options.onStall();
    } else publish(at);
  }
  function log(message: string) {
    if (stopped) return;
    // Anchor on the stats field, not decoder diagnostics or x264's end summary.
    const match = /^\s*frame=\s*(\d+)(?=\s|$)/.exec(message);
    if (!match) return;
    const value = Number(match[1]);
    if (value <= frame || value > frames || !Number.isSafeInteger(value)) return;
    const at = now();
    if (value > 0) lastAdvance = at;
    frame = value;
    publish(at);
  }
  function progress(timeMicroseconds: number) {
    if (stopped || frame >= 0 || !Number.isFinite(timeMicroseconds) || timeMicroseconds < 0) return;
    // The worker's time can be an audio timestamp or reach EOF before video
    // starts. Discard the initial offset and large discontinuities instead of
    // turning them into a near-complete bar. A repeated EOF is not a heartbeat.
    const time = Math.min(durationUs, timeMicroseconds);
    if (time <= timeHighWater) return;
    const previous = timeHighWater;
    timeHighWater = time;
    const at = now();
    if (time > 0) lastAdvance = at;
    // Give frame stats priority during startup. Do not replay buffered
    // audio progress after this grace period.
    if (previous >= 0 && at - started >= 2_000) {
      const delta = (time - previous) / durationUs;
      if (delta <= 0.25) timeFraction = Math.min(0.99, timeFraction + delta);
    }
    publish(at);
  }
  return { log, progress, tick, dispose };
}
