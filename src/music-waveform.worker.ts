import {ADTS, AudioSampleSink, BlobSource, FLAC, Input, MATROSKA, MP3, MP4, OGG, QTFF, WAVE, WEBM} from 'mediabunny';
import {MAX_WAVEFORM_BYTES, MAX_WAVEFORM_SECONDS, PEAKS_PER_SECOND} from './music-waveform';

const supported = (channels: number, rate: number) => (channels === 1 || channels === 2) && rate >= 8000 && rate <= 192000;

/** No full-file PCM or network sources. Retain one byte per millisecond, taking
 * the largest absolute sample across both channels (including anti-phase audio). */
export async function decodeMusicPeaks(file: Blob): Promise<Uint8Array | null> {
  if (!file.size || file.size > MAX_WAVEFORM_BYTES) return null;
  const input = new Input({
    formats: [WAVE, MP3, MP4, QTFF, WEBM, MATROSKA, OGG, FLAC, ADTS],
    source: new BlobSource(file, {maxCacheSize: 2 * 1024 ** 2}),
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !supported(await track.getNumberOfChannels(), await track.getSampleRate())) return null;
    const estimate = await track.getDurationFromMetadata();
    if ((estimate !== null && estimate > MAX_WAVEFORM_SECONDS) || !await track.canDecode()) return null;

    const peaks = new Uint8Array(MAX_WAVEFORM_SECONDS * PEAKS_PER_SECOND);
    const scratch = new Float32Array(65536);
    let decoded = 0, used = 0;
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        const {numberOfFrames: frames, numberOfChannels: channels, sampleRate, timestamp} = sample;
        // Metadata can be absent, wrong or change mid-stream. Check the actual
        // work and the presentation clock independently, even for overlapping packets.
        decoded += frames / sampleRate;
        if (!supported(channels, sampleRate) || frames > scratch.length || !Number.isFinite(timestamp) ||
            decoded > MAX_WAVEFORM_SECONDS + 1 || timestamp + frames / sampleRate > MAX_WAVEFORM_SECONDS) return null;
        for (let planeIndex = 0; planeIndex < channels; planeIndex++) {
          sample.copyTo(scratch, {planeIndex, format: 'f32-planar'});
          const start = timestamp * PEAKS_PER_SECOND, step = PEAKS_PER_SECOND / sampleRate;
          for (let i = 0; i < frames; i++) {
            const bin = Math.floor(start + i * step + 1e-8);
            if (bin < 0) continue;
            const value = Math.min(255, Math.round(Math.abs(scratch[i]) * 255));
            if (value > peaks[bin]) peaks[bin] = value;
            used = Math.max(used, bin + 1);
          }
        }
      } finally {
        sample.close();
      }
    }
    return used ? peaks.slice(0, used) : null;
  } finally {
    input.dispose();
  }
}

if (typeof self !== 'undefined') self.onmessage = async ({data}: MessageEvent<File>) => {
  const peaks = await decodeMusicPeaks(data).catch(() => null);
  postMessage(peaks, {transfer: peaks ? [peaks.buffer] : []});
};
