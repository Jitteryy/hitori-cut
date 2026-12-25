import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  DEFAULT_SIMPLE_AUDIO, normalizeSimpleAudioSettings, parseSimpleAudioProbe, buildSimpleAudioFilter,
  parseSimpleAudioPeak, simpleAudioSafetyGain, validateSimpleAudioRemux, validateSimpleAudioPair, validateSimpleAudioVideo, buildSimpleAudioRemuxArgs, mixSimpleAudio,
} from '../src/simple-audio.ts';

const probeText = (audio = 'aac (LC), 48000 Hz, stereo, fltp, 256 kb/s', duration = '00:01:45.04', video = 'h264 (High), yuv420p, 1920x1080, 60 fps') =>
  `Input #0, mov,mp4, from 'source':\n  Duration: ${duration}, start: 0.000000, bitrate: 2000 kb/s\n` +
  (video ? `  Stream #0:0(und): Video: ${video}\n` : '') +
  (audio ? `  Stream #0:1(und): Audio: ${audio}\n` : '');

test('default mix lowers ALL source audio to .2, optional own sound .8, no boosts', () => {
  assert.deepEqual(DEFAULT_SIMPLE_AUDIO, { originalVolume: .2, addedVolume: .8, addedStart: 0 });
  assert.deepEqual(normalizeSimpleAudioSettings(), DEFAULT_SIMPLE_AUDIO);
  assert.deepEqual(normalizeSimpleAudioSettings({ addedStart: 12.5, originalVolume: 0 }), { originalVolume: 0, addedVolume: .8, addedStart: 12.5 });
  for (const key of ['originalVolume', 'addedVolume'] as const) {
    for (const value of [-.01, 1.01, NaN, Infinity, undefined]) assert.throws(() => normalizeSimpleAudioSettings({ [key]: value }), /between 0 and 1/);
    for (const value of [0, 1]) assert.equal(normalizeSimpleAudioSettings({ [key]: value })[key], value);
  }
  for (const addedStart of [-1, NaN, Infinity, undefined]) assert.throws(() => normalizeSimpleAudioSettings({ addedStart }), /offset/);
});

test('probe reads native video/audio metadata, never output decoder metadata', () => {
  const parsed = parseSimpleAudioProbe(probeText() + '\nOutput #0, null:\n Stream #0:0: Video: wrapped_avframe, 320x180\n Stream #0:1: Audio: pcm_s16le, 44100 Hz, mono');
  assert.ok(Math.abs(parsed.duration - 105.04) < 1e-9);
  assert.deepEqual({ ...parsed, duration: 105.04 }, { duration: 105.04, codec: 'h264', width: 1920, height: 1080, channels: 2, sampleRate: 48000, audioCodec: 'aac' });
  const mono = parseSimpleAudioProbe(probeText('pcm_s16le, 44100 Hz, mono, s16'));
  assert.equal(mono.channels, 1); assert.equal(mono.sampleRate, 44100);
  const silent = parseSimpleAudioProbe(probeText(''));
  assert.equal(silent.channels, 0); assert.equal(silent.audioCodec, '');
  const sound = parseSimpleAudioProbe(probeText('pcm_f32le, 48000 Hz, stereo, flt', '01:00:00.00', ''));
  assert.equal(sound.codec, ''); assert.equal(sound.duration, 3600);
  assert.throws(() => parseSimpleAudioProbe(probeText().replace('00:01:45.04', 'N/A')), /duration/);
  for (const layout of ['5.1', '7.1', '6 channels', 'unknown']) assert.throws(() => parseSimpleAudioProbe(probeText(`aac, 48000 Hz, ${layout}, fltp`)), /never silently downmixed/);
  assert.throws(() => parseSimpleAudioProbe(probeText('aac, 192000 Hz, stereo, fltp')), /sample rate/);
});

test('whole 105-second source is linearly mixed without montage trimming, loops, normalization, or dynamics', () => {
  const filter = buildSimpleAudioFilter({ duration: 105.04, originalChannels: 2, addedChannels: 2, sampleRate: 48000, settings: { addedStart: 7.25 } });
  assert.match(filter, /\[0:a:0\]atrim=start=0\.000000:duration=105\.040000/);
  assert.match(filter, /\[1:a:0\]atrim=start=7\.250000:duration=105\.040000,asetpts=PTS-7\.250000\/TB/);
  assert.match(filter, /volume=0\.2:precision=float/); assert.match(filter, /volume=0\.8:precision=float/);
  assert.match(filter, /amix=inputs=2:duration=longest:dropout_transition=0:normalize=0/);
  assert.match(filter, /apad,atrim=duration=105\.040000/);
  assert.doesNotMatch(filter, /aloop|normalize=1|loudnorm|compress|limit|gate|equalizer|pan=.*c2/);
  assert.equal((filter.match(/volume=1:precision=float/g) ?? []).length, 1);
});

test('own sound starts at video zero after seeking; short sound pads, long sound trims', () => {
  const filter = buildSimpleAudioFilter({ duration: 5, originalChannels: 0, addedChannels: 1, sampleRate: 44100, settings: { addedStart: 9 }, soundSeeked: true });
  assert.match(filter, /^\[1:a:0\]atrim=start=0\.000000:duration=5\.000000,asetpts=PTS-0\.000000\/TB/);
  assert.match(filter, /apad,atrim=duration=5\.000000/);
  assert.doesNotMatch(filter, /amix|pan=|adelay|aloop/);
});

test('sound that begins later than its picture keeps its own time when only the volume changes', async () => {
  const require = createRequire(import.meta.url), oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) }), log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    const run = (...args: string[]) => { ff.reset(); assert.equal(ff.exec(...args), 0, log.slice(-8).join('\n')); };
    run('-f', 'lavfi', '-i', 'color=s=64x64:r=10:d=2', '-itsoffset', '0.48', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=1', '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-c:a', 'aac', 'late.mp4');
    run('-f', 'lavfi', '-i', 'sine=660:r=48000:d=2', '-c:a', 'pcm_s16le', 'own.wav');
    /** The first moment that is loud enough to be the tone. */
    const begins = (settings: { originalVolume: number; addedVolume: number }) => {
      run('-i', 'late.mp4', '-i', 'own.wav', '-filter_complex', buildSimpleAudioFilter({ duration: 2, originalChannels: 1, addedChannels: 1, sampleRate: 48000, settings }), '-map', '[mixed]', '-c:a', 'pcm_f32le', '-f', 'f32le', '-y', 'mix.pcm');
      const bytes = ff.FS.readFile('mix.pcm'), samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      assert.ok(Math.abs(samples.length / 48000 - 2) < .001);
      return samples.findIndex(value => Math.abs(value) > .02) / 48000;
    };
    const late = begins({ originalVolume: 1, addedVolume: 0 });
    assert.ok(Math.abs(late - .48) < .03, `begins at ${late}`);
    assert.ok(begins({ originalVolume: 0, addedVolume: 1 }) < .01);
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('mono is preserved unless stereo requires explicit duplicate-channel upmix; never multichannel downmix', () => {
  const mono = buildSimpleAudioFilter({ duration: 10, originalChannels: 1, sampleRate: 44100 });
  assert.doesNotMatch(mono, /pan=|amix/);
  const stereo = buildSimpleAudioFilter({ duration: 10, originalChannels: 1, addedChannels: 2, sampleRate: 48000 });
  assert.equal((stereo.match(/pan=stereo\|c0=c0\|c1=c0/g) ?? []).length, 1);
  const other = buildSimpleAudioFilter({ duration: 10, originalChannels: 2, addedChannels: 1, sampleRate: 48000 });
  assert.equal((other.match(/pan=stereo\|c0=c0\|c1=c0/g) ?? []).length, 1);
  for (const originalChannels of [3, 6, -1]) assert.throws(() => buildSimpleAudioFilter({ duration: 10, originalChannels, sampleRate: 48000 }), /Invalid/);
});

test('bounded filter rejects >300s, invalid format, and any safety boost', () => {
  const valid = { duration: 300, originalChannels: 2, sampleRate: 48000 };
  assert.doesNotThrow(() => buildSimpleAudioFilter(valid));
  for (const duration of [300.01, 0, -1, NaN, Infinity]) assert.throws(() => buildSimpleAudioFilter({ ...valid, duration }), /Invalid/);
  for (const gain of [1.01, -1, NaN, Infinity]) assert.throws(() => buildSimpleAudioFilter({ ...valid, gain }), /Invalid/);
  assert.throws(() => buildSimpleAudioFilter({ ...valid, originalChannels: 0 }), /Invalid/);
  assert.throws(() => buildSimpleAudioFilter({ ...valid, addedChannels: 6 }), /Invalid/);
});

test('float astats detects >0 dBFS without s16 clipping; one shared attenuation, never boosts silence', () => {
  const peak = parseSimpleAudioPeak('[Parsed_astats_0] Peak level dB: 6.020600\n[Parsed_astats_0] Peak level dB: 3.0');
  assert.ok(Math.abs(peak - 2) < 1e-6);
  assert.ok(Math.abs(simpleAudioSafetyGain(peak) * peak - 10 ** (-2 / 20)) < 1e-9);
  assert.equal(parseSimpleAudioPeak('Peak level dB: -inf\nPeak level dB: -inf'), 0);
  assert.equal(simpleAudioSafetyGain(0), 1); assert.equal(simpleAudioSafetyGain(.2), 1);
  assert.ok(simpleAudioSafetyGain(1) < 1);
  assert.throws(() => parseSimpleAudioPeak('max_volume: 0.0 dB'), /floating-point/);
  assert.throws(() => parseSimpleAudioPeak('Peak level dB: inf'), /floating-point/);
  for (const value of [-1, NaN, Infinity]) assert.throws(() => simpleAudioSafetyGain(value));
  const filter = buildSimpleAudioFilter({ duration: 5, originalChannels: 2, addedChannels: 2, sampleRate: 48000, gain: .4 });
  assert.match(filter, /normalize=0,volume=0\.4:precision=float/);
});

test('source validation allows full five minutes, never montage truncation or unsupported video', () => {
  const input = parseSimpleAudioProbe(probeText());
  assert.doesNotThrow(() => validateSimpleAudioVideo({ ...input, duration: 300 }));
  for (const duration of [300.01, NaN, Infinity, 0, -1]) assert.throws(() => validateSimpleAudioVideo({ ...input, duration }), /five minutes/);
  for (const change of [{ codec: 'vp8' }, { codec: '' }, { width: 0 }, { height: NaN }]) assert.throws(() => validateSimpleAudioVideo({ ...input, ...change }), /stream-copied/);
});

test('matching HD may have a previous stereo mix while immutable raw audio is mono', () => {
  const raw = { ...parseSimpleAudioProbe(probeText()), channels: 1 };
  const hd = { ...raw, channels: 2, width: 3840, height: 2160, duration: raw.duration + .03 };
  assert.doesNotThrow(() => validateSimpleAudioPair(raw, hd));
  assert.throws(() => validateSimpleAudioPair(raw, { ...hd, duration: 20 }), /matching versions/);
});

test('remux verifies original codec AND dimensions, AAC channels and full duration', () => {
  const input = parseSimpleAudioProbe(probeText());
  assert.doesNotThrow(() => validateSimpleAudioRemux(input, { ...input, duration: input.duration + .03 }, 2));
  for (const change of [{ codec: 'hevc' }, { width: 1280 }, { height: 720 }, { channels: 1 }, { audioCodec: 'mp3' }, { duration: 20 }, { duration: NaN }, { duration: Infinity }]) {
    assert.throws(() => validateSimpleAudioRemux(input, { ...input, ...change }, 2), /Verification failed/);
  }
});

test('clearing own sound on silent raw footage removes the previous HD overlay without encoding video', () => {
  const hd = parseSimpleAudioProbe(probeText());
  const raw = { ...hd, channels: 0, sampleRate: 0, audioCodec: '' };
  assert.doesNotThrow(() => validateSimpleAudioPair(raw, hd));
  const args = buildSimpleAudioRemuxArgs('/hd/source', '/silent-hd.mp4', 0);
  assert.deepEqual(args, ['-i', '/hd/source', '-map', '0:v:0', '-c:v', 'copy', '-an', '-map_metadata', '0', '-movflags', '+faststart', '/silent-hd.mp4']);
  assert.ok(!args.includes('/simple-mix.m4a'));
  assert.doesNotThrow(() => validateSimpleAudioRemux(hd, raw, 0));
  assert.throws(() => validateSimpleAudioRemux(hd, hd, 0), /Verification failed/);
  for (const channels of [1, 2]) {
    const mixed = buildSimpleAudioRemuxArgs('/raw/source', '/mixed.mp4', channels);
    assert.ok(mixed.includes('/simple-mix.m4a')); assert.ok(mixed.includes('1:a:0')); assert.ok(!mixed.includes('-an'));
  }
  const source = readFileSync(new URL('../src/simple-audio.ts', import.meta.url), 'utf8');
  const noAudio = source.slice(source.indexOf('if (!input.channels && !sound)'), source.indexOf('const channels = Math.max(input.channels'));
  assert.match(noAudio, /extra\?\.input.channels \? await remux\(job, extra.file, extra.path, extra.input, 0,/);
  assert.match(noAudio, /: options.extraFile/);
  assert.match(noAudio, /return \{ file, extraFile,/);
});

test('pre-aborted invocation rejects before file reads or tool loading', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(mixSimpleAudio(new File(['x'], 'clip.mp4'), { signal: controller.signal }), { name: 'AbortError' });
});

test('implementation is independent, bounded and stream-copy-only for native AND HD', () => {
  const source = readFileSync(new URL('../src/simple-audio.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"].*(?:audio-clean|neural|onnx)|new AudioContext|decodeAudioData|volumedetect|'-c:v', '(?!copy)/);
  assert.match(source, /250 \* 1024 \* 1024/); assert.match(source, /150 \* 1024 \* 1024/); assert.match(source, /64 \* 1024 \* 1024/);
  assert.match(source, /ff\.mount\('WORKERFS'/); assert.match(source, /ff\.writeFile\(path/);
  assert.match(source, /settings\.addedStart >= sound\.duration/);
  assert.match(source, /'-c:v', 'copy', '-c:a', 'copy'/);
  assert.match(source, /await remux\(job, extra.file, extra.path, extra.input/);
  assert.match(source, /'-c:a', 'pcm_f32le', '-f', 'null'/);
  assert.match(source, /'-b:a', '256k'/);
  assert.match(source, /job\.ff\?\.terminate\(\)/);
  assert.match(source, /if \(!input.channels && !sound\)/);
});
