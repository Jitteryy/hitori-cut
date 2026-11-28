/** Browser-independent PCM utilities. No model/session is created by this module. */
export const MAX_AUDIO_SECONDS = 300;
export const MAX_INPUT_BYTES = 250 * 1024 * 1024;
export const MAX_PCM_BYTES = 128 * 1024 * 1024;
export const CLEAN_SAMPLE_RATE = 44100;

export function validatePcm(channels: readonly Float32Array[], sampleRate: number): number {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000) throw new Error('Unsupported audio sample rate.');
  if (channels.length < 1 || channels.length > 2) throw new Error('Audio cleanup supports mono or stereo only.');
  const length = channels[0].length;
  if (!length || channels.some(c => c.length !== length)) throw new Error('Audio channels must be nonempty and equally sized.');
  if (length / sampleRate > MAX_AUDIO_SECONDS) throw new Error('Audio cleanup is limited to five minutes.');
  if (length * channels.length * 4 > MAX_PCM_BYTES) throw new Error('Decoded audio exceeds the 128 MiB PCM memory limit.');
  return length;
}

/** Only attenuate to prevent clipping. A shared gain retains stereo balance;
 * no automatic loudness boost, EQ, gating, or fake source separation. */
export function normalizeEffects(channels: readonly Float32Array[]): { channels: Float32Array[]; gain: number } {
  if (channels.length < 1 || channels.length > 2 || !channels[0].length || channels.some(c => c.length !== channels[0].length)) {
    throw new Error('Invalid effects channels.');
  }
  let peak = 0;
  for (const c of channels) for (const value of c) {
    if (!Number.isFinite(value)) throw new Error('The separation model produced nonfinite audio. Try a shorter recording.');
    peak = Math.max(peak, Math.abs(value));
  }
  const gain = peak > 0.98 ? 0.98 / peak : 1;
  return { channels: channels.map(c => Float32Array.from(c, v => v * gain)), gain };
}

/** Interleaved signed 16-bit RIFF PCM, with explicit bounds and finite samples. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  const length = validatePcm(channels, sampleRate);
  const count = channels.length;
  const dataBytes = length * count * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + dataBytes, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, count, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * count * 2, true); view.setUint16(32, count * 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let i = 0; i < length; i++) for (const c of channels) {
    const value = c[i];
    if (!Number.isFinite(value)) throw new Error('Cannot encode nonfinite audio samples.');
    const bounded = Math.min(1, Math.max(-1, value));
    view.setInt16(offset, Math.round(bounded * (bounded < 0 ? 32768 : 32767)), true);
    offset += 2;
  }
  return buffer;
}

/** Reads FFmpeg's bounded pcm_s16le WAV (including LIST/JUNK chunks). */
export function decodePcmWav(buffer: ArrayBuffer): { channels: Float32Array[]; sampleRate: number } {
  const view = new DataView(buffer);
  const text = (at: number, n: number) => String.fromCharCode(...new Uint8Array(buffer, at, n));
  if (buffer.byteLength < 44 || text(0, 4) !== 'RIFF' || text(8, 4) !== 'WAVE') throw new Error('Invalid PCM WAV.');
  let count = 0, sampleRate = 0, start = 0, bytes = 0;
  for (let offset = 12; offset + 8 <= buffer.byteLength;) {
    const size = view.getUint32(offset + 4, true);
    const end = offset + 8 + size;
    if (end > buffer.byteLength) throw new Error('Truncated PCM WAV.');
    const id = text(offset, 4);
    if (id === 'fmt ') {
      if (size < 16 || view.getUint16(offset + 8, true) !== 1 || view.getUint16(offset + 22, true) !== 16) throw new Error('Expected 16-bit PCM WAV.');
      count = view.getUint16(offset + 10, true); sampleRate = view.getUint32(offset + 12, true);
    } else if (id === 'data') { start = offset + 8; bytes = size; }
    offset = end + (size & 1);
  }
  if (count < 1 || count > 2 || !bytes || bytes % (count * 2)) throw new Error('Unsupported or empty PCM WAV channels.');
  const length = bytes / (count * 2);
  // Validate sizes before allocating PCM.
  if (sampleRate < 8000 || sampleRate > 96000 || length / sampleRate > MAX_AUDIO_SECONDS || length * count * 4 > MAX_PCM_BYTES) throw new Error('Decoded audio exceeds cleanup limits.');
  const channels = Array.from({ length: count }, () => new Float32Array(length));
  for (let i = 0; i < length; i++) for (let c = 0; c < count; c++) channels[c][i] = view.getInt16(start + (i * count + c) * 2, true) / 32768;
  validatePcm(channels, sampleRate);
  return { channels, sampleRate };
}

/** Inspect the INPUT section of a successful zero-duration FFmpeg null probe.
 * Its later Output section describes null's PCM/raw-video encoder, not the MP4. */
export function validateRemuxProbe(log: string, expected: { duration: number; codec: string; channels: number }): void {
  const input = log.split(/Output #0,/)[0];
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(input);
  const duration = match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : NaN;
  const video = /Stream #0:\d+[^\r\n]*?: Video:\s*(\w+)/.exec(input)?.[1];
  const audio = /Stream #0:\d+[^\r\n]*?: Audio:\s*aac\b[^\r\n]*/.exec(input)?.[0];
  const channels = audio && /\bmono\b/.test(audio) ? 1 : audio && /\bstereo\b/.test(audio) ? 2 : 0;
  // AAC priming and the final copied video frame can shift container rounding.
  if (!Number.isFinite(duration) || duration <= 0 || Math.abs(duration - expected.duration) > 0.25 || video !== expected.codec || channels !== expected.channels) {
    throw new Error('Cleaned MP4 failed audio/video/duration verification. No result was returned; try a standard H.264/AAC MP4.');
  }
}
