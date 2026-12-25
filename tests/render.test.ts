import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { EditSettings, ExportRequest, Segment, VideoSource } from '../src/contracts';
import { fullVideoSegments } from '../src/full-video';
import {
  MAX_FALLBACK_BYTES, buildAudioProbeCommand, buildClipCommand, buildConcatManifest, buildFinalCommand, buildSoundCommand,
  buildVideoFilter, getOutputDimensions, isAudioStreamLog, validateExportRequest,
  buildNativeClipCommand, fullVideoBitrate, FULL_INTERMEDIATE_LIMIT, parseProbeDuration, validateFullOutputDuration,
  validateFullVideoTrackMetadata, soundEdges, soundSpans,
} from '../src/render';

function settings(patch: Partial<EditSettings> = {}): EditSettings {
  return { duration: 25, format: 'vertical', fit: 'blur', cropX: 0.5, resolution: 720,
    fps: 30, musicStart: 0, musicVolume: 0.8, gameVolume: 0.2, bpm: null, ...patch };
}
function source(patch: Partial<VideoSource> = {}): VideoSource {
  return { id: 'recording', file: new File(['local bytes'], 'recording.mp4') as unknown as globalThis.File,
    url: 'blob:local', name: 'recording.mp4', duration: 120, width: 1920, height: 1080,
    candidates: [], analyzed: true, audioAvailable: null, ...patch };
}
function segment(patch: Partial<Segment> = {}): Segment {
  return { id: 'cut', sourceId: 'recording', start: 5, duration: 25, score: 0.8, reason: 'manual', ...patch };
}
function request(patch: Partial<ExportRequest> = {}): ExportRequest {
  return { sources: [source()], segments: [segment()], music: null, settings: settings(), ...patch };
}
function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
}

test('full 105.19s preserves start, middle and tail with ceiling-per-clip frames', () => {
  for (const fps of [30, 48, 60] as const) {
    const sources = [source({ duration: 105.19 })];
    const plan = validateExportRequest(request({ sources, segments: fullVideoSegments(sources),
      settings: settings({ keepFullVideo: true, fps, duration: 105.19 }) }));
    assert.equal(plan.clips[0].segment.start, 0);
    assert.equal(plan.clips[0].segment.duration, 105.19);
    assert.equal(plan.clips[0].frames, Math.ceil(105.19 * fps));
    assert.ok(plan.duration >= 105.19 && plan.duration - 105.19 < 1 / fps);
    for (const timestamp of [0, 52.595, 105.18]) assert.ok(timestamp < plan.duration);
  }
});

test('edited full mode removes gaps, rounds cumulative boundaries, and holds the last frame for the whole selected song even when muted', () => {
  const pieces = Array.from({ length: 24 }, (_, i) => segment({ id: String(i), start: i, duration: .211 }));
  for (const fps of [30, 48, 60] as const) for (const musicVolume of [0, .8]) {
    const music = { file: source().file, url: '', name: 'track', duration: 312.155, analysis: null };
    const plan = validateExportRequest(request({ segments: pieces, music, settings: settings({ keepFullVideo: true,
      videoCuts: true, fps, musicStart: 3, musicVolume }) }));
    assert.deepEqual(plan.clips.map(c => c.segment.start), pieces.map(s => s.start));
    assert.equal(plan.clips.reduce((n, c) => n + c.contentFrames, 0), Math.ceil(24 * .211 * fps));
    assert.equal(plan.duration, Math.ceil((music.duration - 3) * fps) / fps);
    assert.ok(plan.clips.slice(0, -1).every(c => c.frames === c.contentFrames));
    assert.ok(plan.clips.at(-1)!.frames > plan.clips.at(-1)!.contentFrames);
  }
});

test('whole recordings still hold their final frame for independently retained narration', () => {
  const sources = [source({ duration: 1 })];
  const music = { file: source().file, url: '', name: 'voice', duration: 302.75, analysis: null };
  const make = (patch: Partial<EditSettings>) => request({ sources, segments: fullVideoSegments(sources), music,
    settings: settings({ keepFullVideo: true, musicStart: 1.5, ...patch }) });
  assert.equal(validateExportRequest(make({})).duration, Math.ceil(301.25 * 30) / 30);
  const ranges = [{ start: .5, duration: .75 }, { start: 302, duration: .75 }];
  const plan = validateExportRequest(make({ musicRanges: ranges }));
  assert.equal(plan.duration, 1.5);
  assert.deepEqual([plan.clips[0].contentFrames, plan.clips[0].frames], [30, 45]);
  assert.throws(() => validateExportRequest(make({ musicRanges: [{ start: 302, duration: 1 }] })));
  assert.throws(() => validateExportRequest({ ...make({ musicRanges: ranges }), music: null }));
});

test('TikTok finish never extends the last picture or changes the timed cuts to fit narration', () => {
  const music = {file: source().file, url: '', name: 'voice', duration: 5000, analysis: null};
  const sources = [source(), source({id: 'second', duration: 3.117})];
  for (const fps of [30, 60] as const) for (const videoCuts of [true, false]) {
    const segments = videoCuts ? [segment({duration: 1.021}), segment({id: 'part2', sourceId: 'second', start: 1, duration: 1.021})] : fullVideoSegments(sources);
    const picture = request({sources, segments, settings: settings({keepFullVideo: true, videoCuts, fps})});
    const expected = validateExportRequest(picture);
    const kept = {...picture.settings, musicRanges: [{start: .5, duration: 1.7}, {start: 9, duration: 4200}]};
    assert.throws(() => validateExportRequest({...picture, settings: kept, music}), /250/);
    assert.deepEqual(validateExportRequest({...picture, settings: kept, music, endWithVideo: true}), expected);
    const final = buildFinalCommand({listPath: 'cuts.txt', outputPath: 'out.mp4', musicPath: 'music', settings: kept, duration: expected.duration});
    assert.ok(Math.abs(Number(option(final, '-t')) - expected.duration) < 1e-7);
    assert.match(option(final, '-filter_complex')!, /atrim=start_sample=24000:end_sample=105600/);
    assert.throws(() => validateExportRequest({...picture, music, endWithVideo: true, settings: {...kept, musicRanges: [{start: 4999, duration: 2}]}}));
  }
});

test('shipped FFmpeg core retains exactly the requested PCM across a narration edit, without edge fades', async () => {
  const require = createRequire(import.meta.url);
  // The shipped UMD module targets workers. Supply only its worker location;
  // the actual WASM is loaded locally, not fetched or replaced by a mock.
  const oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    const rate = 48000;
    const source = new Int16Array(4 * rate); // two seconds, stereo
    for (let i = 0; i < source.length; i++) source[i] = i % 11111 - 5555;
    ff.FS.writeFile('voice.pcm', new Uint8Array(source.buffer));
    const spans = [{ start: 123 / rate, duration: 8765 / rate }, { start: 1.25, duration: 7235 / rate }];
    const args = buildFinalCommand({ listPath: 'unused', outputPath: 'unused', musicPath: 'voice.pcm', duration: 1 / 3,
      settings: settings({ keepFullVideo: true, musicStart: .25, musicRanges: spans, musicVolume: 1, gameVolume: 0 }) });
    assert.ok(!args.includes('-ss'));
    const log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    const ret = ff.exec('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'voice.pcm',
      '-filter_complex_threads', '1', '-filter_complex', option(args, '-filter_complex'), '-map', '[a]', '-f', 's16le', 'mix.pcm');
    assert.equal(ret, 0, log.slice(-8).join('\n'));
    const expected = Buffer.concat(spans.map(r => Buffer.from(source.buffer, 4 * Math.round(r.start * rate), 4 * Math.round(r.duration * rate))));
    const actual = Buffer.from(ff.FS.readFile('mix.pcm'));
    assert.equal(actual.length, expected.length);
    assert.ok(actual.equals(expected), 'All retained PCM samples must match in order');
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('unencodable music tail is rejected before mounting instead of being silently truncated', () => {
  const music = { file: source().file, url: '', name: 'track', duration: 3600, analysis: null };
  assert.throws(() => validateExportRequest(request({ music, settings: settings({ keepFullVideo: true, videoCuts: true }) })), /250/);
});

test('both encoders stop gameplay at the source range; native seeks the original audio, not the rendered video', () => {
  const opts = { inputPath: 'rendered', outputPath: 'out', segment: segment({ start: 48.2, duration: .53 }),
    settings: settings({ keepFullVideo: true, videoCuts: true }), frames: 150, contentFrames: 16, hasAudio: true };
  const native = buildNativeClipCommand({ ...opts, originalAudioPath: 'original' });
  assert.deepEqual(native.slice(0, 12), ['-threads', '1', '-i', 'rendered', '-seek_timestamp', '1', '-ss', '48.2', '-t', '0.53', '-i', 'original']);
  assert.match(option(native, '-filter_complex')!, /\[1:a:0\].*apad,atrim=duration=0.53333333/);
  const software = buildClipCommand(opts);
  assert.equal(option(software, '-ss'), '48.2');
  assert.match(option(software, '-filter_complex')!, /trim=end_frame=16,tpad=stop_mode=clone:stop_duration=5,trim=end_frame=150/);
  assert.match(option(software, '-filter_complex')!, /apad,atrim=duration=0.53333333/);
  const final = buildFinalCommand({ listPath: 'cuts', outputPath: 'out', musicPath: 'song', settings: opts.settings, duration: 5 });
  assert.match(option(final, '-filter_complex')!, /\[0:a:0\]volume=0.2,apad,atrim=duration=5/);
  assert.equal(final.filter(x => x === 'song').length, 1);
});

test('full mode rejects missing, repeated, reordered, trimmed and over-budget footage', () => {
  const sources = [source({ id: 'a', duration: 60 }), source({ id: 'b', duration: 45.19 })];
  const segments = fullVideoSegments(sources);
  const base = request({ sources, segments, settings: settings({ keepFullVideo: true }) });
  for (const cuts of [[segments[0]], [segments[1], segments[0]],
    [segments[0], { ...segments[0], id: 'again' }],
    [{ ...segments[0], duration: 59 }, segments[1]],
    [{ ...segments[0], start: 0.00001 }, segments[1]]]) {
    assert.throws(() => validateExportRequest({ ...base, segments: cuts }));
  }
  const oversize = [source({ id: 'a', duration: 150 }), source({ id: 'b', duration: 151.001 })];
  assert.throws(() => validateExportRequest({ ...base, sources: oversize, segments: fullVideoSegments(oversize) }), /301/);
  const eleven = Array.from({ length: 11 }, (_, i) => source({ id: String(i), duration: 1 }));
  assert.throws(() => validateExportRequest({ ...base, sources: eleven, segments: [] }));
});

test('full boundary rounding preserves the final partial frame of every source independently', () => {
  for (const fps of [30, 60] as const) {
    for (const duration of [1, 1 + 0.1 / fps, 1 + 0.9 / fps]) {
      const sources = [source({ id: 'a', duration }), source({ id: 'b', duration })];
      const plan = validateExportRequest(request({ sources, segments: fullVideoSegments(sources),
        settings: settings({ keepFullVideo: true, fps }) }));
      const expected = Math.ceil(duration * fps);
      assert.deepEqual(plan.clips.map(clip => clip.frames), [expected, expected]);
      assert.equal(plan.duration, 2 * expected / fps);
    }
  }
});

test('full final command never applies the legacy 30s clamp and copies encoded video', () => {
  const args = buildFinalCommand({ listPath: 'cuts.txt', outputPath: 'full.mp4', musicPath: 'music',
    settings: settings({ keepFullVideo: true }), duration: 105.2 });
  assert.deepEqual(args.flatMap((arg, i) => arg === '-t' ? [args[i + 1]] : []), ['105.2', '105.2']);
  assert.match(option(args, '-filter_complex')!, /atrim=duration=105.2/);
  assert.doesNotMatch(option(args, '-filter_complex')!, /afade/);
  assert.equal(option(args, '-c:v'), 'copy');
});

test('native full intermediary only muxes video and decodes AAC to float PCM (or stereo silence)', () => {
  for (const hasAudio of [true, false]) {
    const args = buildNativeClipCommand({ inputPath: 'native.mp4', outputPath: 'clip.mkv',
      segment: segment({ start: 0, duration: 105.19 }), frames: 3156,
      settings: settings({ keepFullVideo: true }), hasAudio });
    assert.equal(option(args, '-c:v'), 'copy');
    assert.equal(option(args, '-c:a'), 'pcm_f32le');
    assert.match(option(args, '-filter_complex')!, /aformat=sample_fmts=flt:channel_layouts=stereo/);
    assert.equal(option(args, '-t'), '105.2');
    assert.equal(args.filter(arg => arg === '-i').length, hasAudio ? 1 : 2);
    assert.doesNotMatch(option(args, '-filter_complex')!, /scale|\[v\]|fps=/);
    assert.match(option(args, '-filter_complex')!, hasAudio ? /\[0:a:0\]/ : /\[1:a:0\]/);
  }
});

test('full bitrate budget uses combined rounded duration with PCM and overshoot reserves', () => {
  assert.equal(fullVideoBitrate(105.2), 12_000_000);
  for (const duration of [105.2, 180, 301, 301 + 10 / 30]) {
    const bitrate = fullVideoBitrate(duration);
    assert.ok(bitrate <= 12_000_000 && bitrate >= 1_000_000);
    assert.ok(bitrate * duration / 8 * 1.15 + duration * 384_000 + 12 * 1024 * 1024 <= FULL_INTERMEDIATE_LIMIT);
  }
  const args = buildClipCommand({ inputPath: 'original', outputPath: 'clip.mkv',
    segment: segment({ start: 0, duration: 105.19 }), frames: 3156, settings: settings({ keepFullVideo: true }),
    hasAudio: true, videoBitrate: fullVideoBitrate(301) });
  assert.equal(option(args, '-preset'), 'superfast');
  assert.equal(option(args, '-maxrate'), String(fullVideoBitrate(301)));
  assert.ok(!args.includes('-crf'));
  assert.equal(option(args, '-c:a'), 'pcm_f32le');
  assert.match(option(args, '-filter_complex')!, /aformat=sample_fmts=flt:channel_layouts=stereo/);
});

test('full actual output duration check rejects a truncated tail despite a correct plan', () => {
  assert.equal(parseProbeDuration('  Duration: 00:01:45.22, start: 0.000000, bitrate: 12000 kb/s'), 105.22);
  assert.equal(parseProbeDuration('Duration: N/A'), null);
  const sources = [{ duration: 105.19 }];
  assert.doesNotThrow(() => validateFullOutputDuration(105.22, 105.2, sources, 30));
  for (const actual of [30, 105, 106, NaN, Infinity]) {
    assert.throws(() => validateFullOutputDuration(actual, 105.2, sources, 30), /verification/);
  }
});

test('full final video-track guard permits 1ms mux rounding but rejects any missing final frame', () => {
  const sources = [source({ duration: 105.1 })];
  const plan = validateExportRequest(request({ sources, segments: fullVideoSegments(sources),
    settings: settings({ keepFullVideo: true, fps: 60, resolution: 1080 }) }));
  const count = plan.clips.reduce((sum, clip) => sum + clip.frames, 0);
  assert.equal(count, 6306);
  for (const duration of [105.099, 105.1, 105.101]) {
    assert.doesNotThrow(() => validateFullVideoTrackMetadata(duration, 1080, 1920, count, plan));
  }
  assert.throws(() => validateFullVideoTrackMetadata(105.099, 1080, 1920, count - 1, plan));
  assert.throws(() => validateFullVideoTrackMetadata(105.099, 1080, 1920, count + 1, plan));
  assert.throws(() => validateFullVideoTrackMetadata(105.1 - 1 / 60, 1080, 1920, count, plan));
  assert.throws(() => validateFullVideoTrackMetadata(105.097, 1080, 1920, count, plan));
  assert.throws(() => validateFullVideoTrackMetadata(105.099, 720, 1280, count, plan));
});

test('audio inspection uses a successful zero-duration null transcode, not ffprobe', () => {
  const args = buildAudioProbeCommand('/render/input/input');
  assert.equal(option(args, '-i'), '/render/input/input');
  assert.equal(option(args, '-t'), '0');
  assert.equal(option(args, '-f'), 'null');
  assert.equal(option(args, '-loglevel'), 'info');
  assert.equal(args.at(-1), '-');
  assert.ok(args.includes('-hide_banner'));
});

test('shipped FFmpeg core inspects the sound without decoding the picture or the cover of a song', async () => {
  const require = createRequire(import.meta.url);
  const oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    const run = (...args: string[]): number => { log = []; ff.reset(); return ff.exec(...args); };
    const picture = ['-f', 'lavfi', '-i', 'color=blue:s=64x64:r=10:d=0.5'], tone = ['-f', 'lavfi', '-i', 'sine=440:d=0.5'];
    assert.equal(run(...picture, ...tone, '-c:v', 'libx264', '-c:a', 'aac', 'video.mp4'), 0, log.slice(-8).join('\n'));
    assert.equal(run(...picture, '-c:v', 'libx264', 'silent.mp4'), 0, log.slice(-8).join('\n'));
    assert.equal(run(...tone, '-c:a', 'libmp3lame', '-id3v2_version', '0', 'song.mp3'), 0, log.slice(-8).join('\n'));
    // This core cannot decode AV1. A track that is only called AV1 shows whether anybody tries.
    for (const name of ['video.mp4', 'silent.mp4']) {
      const bytes = Buffer.from(ff.FS.readFile(name));
      bytes.write('av01', bytes.indexOf('avc1', bytes.indexOf('stsd')), 'latin1');
      bytes.write('free', bytes.indexOf('avcC'), 'latin1');
      ff.FS.writeFile(`av1-${name}`, bytes);
    }
    // An error page was saved where the cover should be. Browsers play such a song.
    const cover = Buffer.from('\0image/jpeg\0\x03\0<html>Not Found</html>', 'latin1');
    ff.FS.writeFile('cover.mp3', Buffer.concat([Buffer.from(`ID3\x03\0\0\0\0\0${String.fromCharCode(cover.length + 10)}APIC\0\0\0${String.fromCharCode(cover.length)}\0\0`, 'latin1'),
      cover, Buffer.from(ff.FS.readFile('song.mp3'))]));
    for (const [name, sound] of [['video.mp4', true], ['silent.mp4', false], ['av1-video.mp4', true], ['av1-silent.mp4', false], ['song.mp3', true], ['cover.mp3', true]] as const) {
      assert.equal(run(...buildAudioProbeCommand(name)), 0, `${name}\n${log.slice(-8).join('\n')}`);
      assert.equal(log.some(isAudioStreamLog), sound, name);
      assert.ok(log.some(line => parseProbeDuration(line) !== null), name);
    }
    ff.FS.writeFile('broken.mp4', Buffer.from('not a recording'));
    assert.notEqual(run(...buildAudioProbeCommand('broken.mp4')), 0);
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('audio stream metadata is recognized with language and stream-ID variants', () => {
  for (const line of [
    '  Stream #0:1: Audio: aac (LC), 48000 Hz, stereo',
    '  Stream #0:1(und): Audio: aac (LC), 48000 Hz, stereo',
    '  Stream #0:1[0x2](eng): Audio: pcm_s16le, 48000 Hz, stereo',
    '  Stream #0:12: Audio: opus, 48000 Hz, stereo',
    'Input #0, mp4\n  Stream #0:1: Audio: aac',
  ]) assert.equal(isAudioStreamLog(line), true, line);
  for (const line of [
    '  Stream #0:0(und): Video: h264 (High), yuv420p, 1920x1080',
    '  Stream #0:0 -> #0:0 (h264 (native) -> wrapped_avframe (native))',
    '  Stream #1:0: Audio: aac',
    '    title: Audio: commentary',
    'Output file is empty, nothing was encoded',
  ]) assert.equal(isAudioStreamLog(line), false, line);
});

test('all four exact output dimensions', () => {
  assert.deepEqual(getOutputDimensions(settings()), { width: 720, height: 1280 });
  assert.deepEqual(getOutputDimensions(settings({ resolution: 1080 })), { width: 1080, height: 1920 });
  assert.deepEqual(getOutputDimensions(settings({ format: 'landscape' })), { width: 1280, height: 720 });
  assert.deepEqual(getOutputDimensions(settings({ format: 'landscape', resolution: 1080 })), { width: 1920, height: 1080 });
});

test('validates 20–30 second selections and keeps requested source ranges', () => {
  const plan = validateExportRequest(request());
  assert.equal(plan.duration, 25);
  assert.equal(plan.clips[0].frames, 750);
  assert.equal(plan.clips[0].segment.start, 5);
  assert.equal(plan.clips[0].source.id, 'recording');
  for (const duration of [20, 30]) {
    assert.equal(validateExportRequest(request({ segments: [segment({ duration })] })).duration, duration);
  }
});

test('rounding cumulative cut boundaries prevents drift', () => {
  const segments = Array.from({ length: 60 }, (_, i) => segment({ id: `cut-${i}`, start: i, duration: 25 / 60 }));
  const plan = validateExportRequest(request({ segments }));
  assert.equal(plan.clips.reduce((sum, cut) => sum + cut.frames, 0), 750);
  assert.equal(plan.duration, 25);
  assert.deepEqual(new Set(plan.clips.map(cut => cut.frames)), new Set([12, 13]));
});

test('manual selection total is independent from the automatic plan target', () => {
  const plan = validateExportRequest(request({ settings: settings({ duration: 30 }),
    segments: [segment({ duration: 21.5 })] }));
  assert.equal(plan.duration, 21.5);
});

test('60fps rounds total duration to the nearest frame', () => {
  const plan = validateExportRequest(request({ settings: settings({ fps: 60 }), segments: [segment({ duration: 25.008 })] }));
  assert.equal(plan.clips[0].frames, 1500);
  assert.ok(Math.abs(plan.duration - 25.008) <= 1 / 120);
});

test('source count, ID, duration, dimensions and file metadata are bounded', () => {
  const invalid: VideoSource[][] = [[], Array.from({ length: 11 }, (_, i) => source({ id: String(i) })),
    [source(), source()], [source({ duration: 302 })], [source({ duration: NaN })],
    [source({ width: Infinity })], [source({ height: 0 })], [source({ id: '' })],
    [source({ file: new File([], 'empty.mp4') as unknown as globalThis.File })]];
  for (const sources of invalid) assert.throws(() => validateExportRequest(request({ sources })));
  assert.doesNotThrow(() => validateExportRequest(request({ sources: [source({ duration: 301 })] })));
});

test('whole-video local input is bounded at 1.5GiB before mounting or reading',()=>{
  let reads=0;const file={name:'large.mp4',size:1.5*1024**3,arrayBuffer(){reads++;throw new Error('no whole-file copy');}} as unknown as globalThis.File;
  const input=source({file}),options=settings({keepFullVideo:true});
  const make=(value:VideoSource)=>request({sources:[value],segments:[segment({start:0,duration:120})],settings:options});
  assert.doesNotThrow(()=>validateExportRequest(make(input)));
  assert.throws(()=>validateExportRequest(make(source({file:{...file,size:file.size+1} as globalThis.File}))),/1,5/);assert.equal(reads,0);
});

test('large source metadata does not trigger reading the file', () => {
  let read = false;
  const file = { size: 2 * 1024 ** 3, name: 'large.mp4', arrayBuffer() { read = true; throw new Error('must not read'); } };
  assert.doesNotThrow(() => validateExportRequest(request({ sources: [source({ file: file as unknown as globalThis.File })] })));
  assert.equal(read, false);
  assert.equal(MAX_FALLBACK_BYTES, 64 * 1024 ** 2);
});

test('all numeric settings reject nonfinite/out of range values', () => {
  const patches: Partial<EditSettings>[] = [
    { duration: 19 }, { duration: 31 }, { duration: NaN }, { cropX: -0.1 }, { cropX: 1.1 },
    { cropX: Infinity }, { musicStart: -1 }, { musicStart: NaN }, { musicVolume: -1 },
    { musicVolume: 1.01 }, { gameVolume: NaN }, { gameVolume: 2 }, { bpm: Infinity }, { bpm: 0 },
    { fps: 24 as 30 }, { resolution: 2160 as 1080 }, { fit: 'stretch' as 'crop' },
    { format: 'square' as 'vertical' },
  ];
  for (const patch of patches) assert.throws(() => validateExportRequest(request({ settings: settings(patch) })), JSON.stringify(patch));
});

test('invalid cut sources, ranges, durations, counts and IDs are rejected', () => {
  const cases: Segment[][] = [[], [segment({ sourceId: 'missing' })], [segment({ start: NaN })],
    [segment({ start: -1 })], [segment({ start: 110 })], [segment({ duration: Infinity })],
    [segment({ duration: 0 })], [segment({ duration: 1 / 60 })], [segment({ duration: 19 })],
    [segment({ duration: 31 })], [segment({ score: NaN })], [segment({ id: '' })],
    [segment({ duration: 10 }), segment({ duration: 15 })],
    Array.from({ length: 121 }, (_, i) => segment({ id: String(i), duration: 0.2 })),
  ];
  for (const segments of cases) assert.throws(() => validateExportRequest(request({ segments })));
});

test('music bounds are checked before encoding, short music is allowed without looping', () => {
  const music = { file: source().file, url: 'blob:music', name: 'song', duration: 10, analysis: null };
  assert.doesNotThrow(() => validateExportRequest(request({ music })));
  assert.throws(() => validateExportRequest(request({ music, settings: settings({ musicStart: 10 }) })));
  assert.throws(() => validateExportRequest(request({ music: { ...music, duration: NaN } })));
});

test('blur fills behind an uncropped sharp foreground', () => {
  const filter = buildVideoFilter(settings(), 750);
  assert.match(filter, /split=2\[bg\]\[fg\]/);
  assert.match(filter, /\[bg\].*force_original_aspect_ratio=increase.*gblur=/);
  assert.match(filter, /\[fg\]scale=720:1280:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos\[sharp\]/);
  assert.match(filter, /\[fill\]\[sharp\]overlay=\(W-w\)\/2:\(H-h\)\/2/);
  assert.match(filter, /setsar=1/);
  assert.match(filter, /fps=fps=30:start_time=0/);
  assert.match(filter, /trim=end_frame=750/);
  assert.match(filter, /format=yuv420p,setsar=1\[v\]$/);
});

test('every fit branch resets output SAR after all scaling and compositing', () => {
  for (const fit of ['blur', 'contain', 'crop'] as const) {
    assert.match(buildVideoFilter(settings({ fit }), 750), /,setsar=1\[v\]$/, fit);
  }
});

test('contain has letterboxing without any crop or blur', () => {
  const filter = buildVideoFilter(settings({ fit: 'contain', format: 'landscape', resolution: 1080 }), 750);
  assert.match(filter, /scale=1920:1080:force_original_aspect_ratio=decrease/);
  assert.match(filter, /pad=1920:1080:.*color=black/);
  assert.doesNotMatch(filter, /crop=|gblur=|overlay=/);
});

test('crop uses user horizontal position at left, center and right', () => {
  for (const cropX of [0, 0.5, 1]) {
    const filter = buildVideoFilter(settings({ fit: 'crop', cropX }), 750);
    assert.ok(filter.includes(`crop=720:1280:(iw-ow)*${cropX}:(ih-oh)/2`));
    assert.match(filter, /force_original_aspect_ratio=increase/);
    assert.doesNotMatch(filter, /\bpad=|gblur=|overlay=/);
  }
});

test('clip command seeks and decodes only selected input range, encodes high quality H264', () => {
  const args = buildClipCommand({ inputPath: '/render/input/input', outputPath: '/render/clip-0.mov',
    segment: segment({ start: 107.25, duration: 2.5 }), settings: settings({ fps: 60 }), frames: 150, hasAudio: true });
  assert.equal(option(args, '-ss'), '107.25');
  assert.ok(args.indexOf('-ss') < args.indexOf('-i'));
  assert.ok(args.indexOf('-noaccurate_seek') < args.indexOf('-i'));
  // The filters end the piece: a limit of the input would count from the key picture before it.
  assert.ok(args.indexOf('-t') > args.indexOf('-filter_complex'));
  assert.match(option(args, '-filter_complex')!, /^\[0:v:0\]trim=end=2\.5,/);
  assert.match(option(args, '-filter_complex')!, /\[0:a:0\]atrim=start=0:end=2\.5,/);
  assert.equal(args.filter(a => a === '-i').length, 1);
  assert.equal(option(args, '-c:v'), 'libx264');
  assert.equal(option(args, '-crf'), '18');
  assert.equal(option(args, '-pix_fmt'), 'yuv420p');
  assert.equal(option(args, '-r'), '60');
  assert.equal(option(args, '-threads'), '1');
  assert.equal(option(args, '-c:a'), 'pcm_s16le');
  assert.equal(option(args, '-ar'), '48000');
  assert.equal(option(args, '-ac'), '2');
  assert.match(option(args, '-filter_complex')!, /\[0:a:0\].*apad,atrim=duration=2.5\[a\]/);
  assert.equal(args.at(-1), '/render/clip-0.mov');
});

test('silent sources have a real stereo silence track, no optional-audio filter references', () => {
  const args = buildClipCommand({ inputPath: 'input', outputPath: 'out.mkv',
    segment: segment(), settings: settings(), frames: 750, hasAudio: false });
  assert.equal(args.filter(a => a === '-i').length, 2);
  assert.ok(args.includes('anullsrc=channel_layout=stereo:sample_rate=48000'));
  assert.match(option(args, '-filter_complex')!, /\[1:a:0\]aresample=48000/);
  assert.doesNotMatch(option(args, '-filter_complex')!, /\[0:a/);
});

test('concat manifest has only safe internal names in cut order', () => {
  assert.equal(buildConcatManifest(3), "file 'clip-0.mov'\nfile 'clip-1.mov'\nfile 'clip-2.mov'\n");
  for (const count of [0, -1, 1.5, 121, NaN]) assert.throws(() => buildConcatManifest(count));
  assert.equal(buildConcatManifest(2, [0.4, 13 / 30]),
    "file 'clip-0.mov'\nduration 0.4\nfile 'clip-1.mov'\nduration 0.43333333\n");
  assert.throws(() => buildConcatManifest(2, [1]));
  assert.throws(() => buildConcatManifest(1, [NaN]));
});

test('one music input spans all cuts with trim, volume, short edge fades and no looping', () => {
  const args = buildFinalCommand({ listPath: '/render/cuts.txt', outputPath: 'final.mp4',
    musicPath: '/render/input/input', settings: settings({ musicStart: 12.25, musicVolume: 0.75, gameVolume: 0.15 }), duration: 25 });
  const filter = option(args, '-filter_complex')!;
  assert.equal(args.filter(a => a === '-i').length, 2);
  assert.equal(option(args, '-ss'), '12.25');
  assert.match(filter, /\[0:a:0\]volume=0.15/);
  assert.match(filter, /\[1:a:0\].*apad,atrim=duration=25,volume=0.75/);
  assert.match(filter, /afade=t=in:st=0:d=0.18/);
  assert.match(filter, /afade=t=out:st=24.75:d=0.25/);
  assert.match(filter, /amix=inputs=2:duration=first:dropout_transition=0:normalize=0/);
  assert.match(filter, /alimiter=/);
  assert.equal(option(args, '-c:v'), 'copy');
  assert.equal(option(args, '-c:a'), 'aac');
  assert.equal(option(args, '-b:a'), '192k');
  assert.equal(option(args, '-ar'), '48000');
  assert.equal(option(args, '-movflags'), '+faststart');
  assert.equal(option(args, '-safe'), '1');
  assert.ok(!args.includes('-stream_loop'));
  assert.doesNotMatch(filter, /xfade|acrossfade|whoosh/);
});

test('hard thirty-second ceiling applies to final mux, audio trim and music fade', () => {
  const args = buildFinalCommand({ listPath: 'cuts.txt', outputPath: 'final.mp4', musicPath: 'music',
    settings: settings({ duration: 30 }), duration: 30.02 });
  const filter = option(args, '-filter_complex')!;
  const limits = args.flatMap((arg, i) => arg === '-t' ? [args[i + 1]] : []);
  assert.deepEqual(limits, ['30', '30']);
  assert.match(filter, /atrim=duration=30,/);
  assert.match(filter, /afade=t=out:st=29.75:d=0.25/);
  assert.equal(option(args, '-use_editlist'), '1');
  const plan = validateExportRequest(request({ settings: settings({ duration: 30 }),
    segments: [segment({ id: 'a', duration: 15.00025 }), segment({ id: 'b', start: 40, duration: 15.00025 })] }));
  assert.ok(plan.duration <= 30);
});

test('no music and muted gameplay still encode a silent AAC track', () => {
  const args = buildFinalCommand({ listPath: 'cuts.txt', outputPath: 'final.mp4', musicPath: null,
    settings: settings({ gameVolume: 0 }), duration: 20 });
  const filter = option(args, '-filter_complex')!;
  assert.equal(args.filter(a => a === '-i').length, 1);
  assert.match(filter, /\[0:a:0\]volume=0,atrim=duration=20/);
  assert.match(filter, /\[game\]anull\[a\]/);
  assert.doesNotMatch(filter, /\[1:a|amix|afade/);
  assert.equal(option(args, '-c:a'), 'aac');
});

test('another sound for a finished video copies the picture and takes nothing of the old sound', () => {
  const args = buildSoundCommand({ videoPath: '/sound/video', soundPath: '/sound/sound', outputPath: '/resound.mp4', duration: 18.5 });
  assert.equal(option(args, '-c:v'), 'copy');
  assert.deepEqual(args.filter((_, i) => args[i - 1] === '-map'), ['0:v:0', '1:a:0']);
  assert.deepEqual(args.filter((_, i) => args[i - 1] === '-i'), ['/sound/video', '/sound/sound']);
  // The mix is finished: it only gets its exact length, no limiter and no other volume.
  assert.equal(option(args, '-af'), 'aresample=48000,apad,atrim=duration=18.5');
  assert.equal(option(args, '-t'), '18.5');
  assert.equal(option(args, '-b:a'), '256k');
  assert.equal(args[args.length - 1], '/resound.mp4');
  assert.throws(() => buildSoundCommand({ videoPath: 'a', soundPath: 'b', outputPath: 'c', duration: NaN }));
});

test('sound that begins later than its picture keeps its own time in both encoders', () => {
  const opts = { inputPath: 'rendered', outputPath: 'out', segment: segment({ start: 0, duration: 2 }), settings: settings({ keepFullVideo: true }), frames: 120, hasAudio: true };
  for (const args of [buildClipCommand(opts), buildNativeClipCommand({ ...opts, originalAudioPath: 'original' })]) {
    const sound = option(args, '-filter_complex')!.split(';').at(-1)!;
    assert.match(sound, /^\[[01]:a:0\](atrim=start=0:end=2,)?aresample=48000:async=1:first_pts=0,/);
    assert.doesNotMatch(sound, /asetpts/);
  }
});

test('pieces are kept in QuickTime: its clock holds a sixtieth of a second exactly, Matroska rounds it to milliseconds', () => {
  assert.equal(buildConcatManifest(2, [1 / 60, .5]), "file 'clip-0.mov'\nduration 0.01666667\nfile 'clip-1.mov'\nduration 0.5\n");
});

test('a hard cut is softened where the sound of the piece ends, not in the silence up to the next frame', async () => {
  const require = createRequire(import.meta.url), oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) }), log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    const run = (...args: string[]) => { ff.reset(); assert.equal(ff.exec(...args), 0, log.slice(-8).join('\n')); };
    run('-f', 'lavfi', '-i', 'color=s=64x64:r=30:d=1', '-f', 'lavfi', '-i', 'sine=1000:r=48000:d=1', '-c:v', 'libx264', '-c:a', 'pcm_s16le', 'original.mov');
    // 0.211 s are 6.33 frames: the seventh frame lasts 22 ms longer than the sound.
    const options = { inputPath: 'original.mov', outputPath: 'piece.mov', segment: segment({ start: .3, duration: .211 }), frames: 7, hasAudio: true,
      settings: settings({ keepFullVideo: true, videoCuts: true, fit: 'contain' }), edges: { start: true, end: true } };
    for (const args of [buildClipCommand(options), buildNativeClipCommand({ ...options, originalAudioPath: 'original.mov' })]) {
      run(...args);
      run('-i', 'piece.mov', '-map', '0:a:0', '-ac', '1', '-f', 'f32le', '-y', 'piece.pcm');
      const bytes = ff.FS.readFile('piece.pcm'), samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      const loudest = (from: number, to: number) => samples.slice(Math.round(from * 48000), Math.round(to * 48000)).reduce((most, value) => Math.max(most, Math.abs(value)), 0);
      const full = loudest(.05, .15);
      assert.ok(full > .05);
      assert.ok(loudest(.209, .211) < full * .25, `ends at ${(loudest(.209, .211) / full).toFixed(2)} of its loudness`);
      assert.ok(loudest(.196, .2) > full * .9, 'the softening is no longer than it has to be');
      assert.ok(loudest(0, .001) < full * .15);
      assert.equal(loudest(.212, .233), 0);
    }
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('the sound of a recording that does not begin at zero is read by the same clock as its picture', async () => {
  const require = createRequire(import.meta.url), oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) }), log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    const run = (...args: string[]) => { ff.reset(); assert.equal(ff.exec(...args), 0, log.slice(-8).join('\n')); };
    const picture = ['-f', 'lavfi', '-i', 'color=s=64x64:r=30:d=1'];
    run(...picture, '-c:v', 'libx264', 'rendered.mp4');
    // Everything in this recording begins at 0.2 s, and the tone half a second later.
    run(...picture, '-f', 'lavfi', '-i', "aevalsrc='if(gte(t,0.5),0.5*sin(6283*t),0)':s=48000:d=1", '-c:v', 'libx264', '-c:a', 'pcm_s16le', '-output_ts_offset', '0.2', 'late.mkv');
    for (const [start, expected] of [[0, .7], [.4, .3]]) {
      run(...buildNativeClipCommand({ inputPath: 'rendered.mp4', originalAudioPath: 'late.mkv', outputPath: 'piece.mov', segment: segment({ start, duration: .8 }), frames: 24, hasAudio: true,
        settings: settings({ keepFullVideo: true, videoCuts: true }) }));
      run('-i', 'piece.mov', '-map', '0:a:0', '-ac', '1', '-f', 'f32le', '-y', 'piece.pcm');
      const bytes = ff.FS.readFile('piece.pcm'), samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      const begins = samples.findIndex(value => Math.abs(value) > .02) / 48000;
      assert.ok(Math.abs(begins - expected) < .01, `from ${start} the tone begins at ${begins}, not at ${expected}`);
    }
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('a piece that begins while the picture stands still shows it for as long as the sound lasts, without the encoder of the browser too', async () => {
  const require = createRequire(import.meta.url), oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) }), log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    const run = (...args: string[]) => { ff.reset(); assert.equal(ff.exec(...args), 0, log.slice(-8).join('\n')); };
    // No picture at all between 1.0 and 1.6 s. The next one is white, and the tone begins with it.
    run('-f', 'lavfi', '-i', "color=black:s=128x72:r=30:d=3,drawbox=color=white:t=fill:enable='gte(t,1.59)',select='lt(t,1.01)+gte(t,1.59)'", '-f', 'lavfi', '-i', "aevalsrc='if(gte(t,1.6),0.5*sin(6283*t),0)':s=48000:d=3",
      '-fps_mode', 'vfr', '-g', '30', '-c:v', 'libx264', '-c:a', 'aac', 'gap.mp4');
    const begins = (start: number, fps: 30 | 60, heardFrom = start) => {
      run(...buildClipCommand({ inputPath: 'gap.mp4', outputPath: 'piece.mov', segment: segment({ start, duration: .8 }), sound: { start: heardFrom, duration: .8 }, frames: .8 * fps, hasAudio: true, settings: settings({ keepFullVideo: true, videoCuts: true, fit: 'crop', fps }) }));
      run('-i', 'piece.mov', '-map', '0:v:0', '-vf', 'scale=2:2', '-pix_fmt', 'gray', '-f', 'rawvideo', '-y', 'picture.raw');
      run('-i', 'piece.mov', '-map', '0:a:0', '-ac', '1', '-f', 'f32le', '-y', 'sound.raw');
      const picture = ff.FS.readFile('picture.raw') as Uint8Array, bytes = ff.FS.readFile('sound.raw'), sound = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      assert.equal(picture.length / 4, .8 * fps);
      return [Array.from({ length: picture.length / 4 }, (_, i) => picture[i * 4]).findIndex(value => value > 128) / fps, sound.findIndex(value => Math.abs(value) > .02) / 48000];
    };
    for (const [start, expected, fps] of [[1.2, .4, 30], [1.2, .4, 60], [.9, .7, 30], [1.6, 0, 30], [2, 0, 30]] as [number, number, 30 | 60][]) {
      const [picture, sound] = begins(start, fps);
      assert.ok(Math.abs(picture - expected) < .035, `from ${start} at ${fps}: the picture changes at ${picture}, not at ${expected}`);
      assert.ok(Math.abs(sound - expected) < .025, `from ${start} at ${fps}: the tone begins at ${sound}, not at ${expected}`);
    }
    // The sound of a piece that continues another begins up to a picture before or after its own first one.
    for (const early of [.02, -.02]) {
      const [picture, sound] = begins(1.2, 30, 1.2 - early);
      assert.ok(Math.abs(picture - .4) < .035 && Math.abs(sound - .4 - early) < .005, `heard ${early} s early: the picture changes at ${picture}, the tone begins at ${sound}`);
    }
    // The end of a piece is a matter of the filters, and still the rest of a long recording is not read.
    log.length = 0;
    run('-v', 'verbose', ...buildClipCommand({ inputPath: 'gap.mp4', outputPath: 'piece.mov', segment: segment({ start: 0, duration: .3 }), frames: 9, hasAudio: true, settings: settings({ keepFullVideo: true, videoCuts: true, fit: 'crop' }) }));
    const read = Number(/Input stream #0:0 \(video\): (\d+) packets read/.exec(log.join('\n'))?.[1]);
    assert.ok(read >= 9 && read < 30, `read ${read} of 73 pictures`);
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('the sound of the game goes on through pieces that continue each other, by both encoders', async () => {
  const require = createRequire(import.meta.url), oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) }), log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    const run = (...args: string[]) => { ff.reset(); assert.equal(ff.exec(...args), 0, log.slice(-8).join('\n')); };
    const listen = (path: string) => {
      run('-i', path, '-map', '0:a:0', '-af', 'pan=mono|c0=c0', '-f', 'f32le', '-y', 'sound.raw');
      const bytes = ff.FS.readFile('sound.raw'); return new Float32Array(bytes.slice().buffer);
    };
    run('-f', 'lavfi', '-i', 'color=gray:s=128x72:r=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=100:sample_rate=48000:duration=3', '-af', 'volume=4', '-g', '15', '-c:v', 'libx264', '-c:a', 'aac', 'game.mp4');
    const original = listen('game.mp4');
    for (const fps of [30, 60] as const) {
      // Three pieces that are one stretch of the game from .7 to 1.664 s, and a real jump after them. None of them lasts whole pictures.
      const own = settings({ keepFullVideo: true, videoCuts: true, fit: 'crop', fps }), sources = [source({ duration: 3 })];
      const { clips } = validateExportRequest(request({ sources, settings: own, segments: [[.7, .211], [.911, .353], [1.264, .4], [2.3, .25]].map(([start, duration], i) => segment({ id: `piece ${i}`, start, duration })) }));
      const spans = soundSpans(clips, fps);
      for (const native of [true, false]) {
        const heard: number[] = [];
        for (const [i, clip] of clips.entries()) {
          const options = { outputPath: 'piece.mov', segment: clip.segment, frames: clip.frames, contentFrames: clip.contentFrames, hasAudio: true, settings: own, edges: soundEdges(clips, i), sound: spans[i] };
          if (native) run('-f', 'lavfi', '-i', `color=gray:s=128x72:r=${fps}`, '-frames:v', String(clip.frames), '-c:v', 'libx264', '-y', 'picture.mp4');
          run('-y', ...native ? buildNativeClipCommand({ ...options, inputPath: 'picture.mp4', originalAudioPath: 'game.mp4' }) : buildClipCommand({ ...options, inputPath: 'game.mp4' }));
          const sound = listen('piece.mov');
          assert.equal(sound.length, clip.contentFrames / fps * 48000);
          heard.push(...sound);
        }
        // Between the fades at the two real ends it is the recording itself, sample for sample.
        let worst = 0, at = 0;
        for (let n = 600; n < .95 * 48000; n++) { const off = Math.abs(heard[n] - original[33600 + n]); if (off > worst) [worst, at] = [off, n / 48000]; }
        assert.ok(worst < .02, `${native ? 'browser' : 'software'} at ${fps}: off by ${worst.toFixed(3)} at ${at.toFixed(4)} s`);
      }
    }
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});

test('a piece after a jump keeps its own sound, and a long row of joined pieces never drifts from the picture', () => {
  const row = (parts: [number, number, string?][]) => parts.map(([start, duration, sourceId = 'recording'], i) => segment({ id: String(i), start, duration, sourceId }));
  const own = settings({ keepFullVideo: true, videoCuts: true }), sources = [source({ duration: 60 }), source({ id: 'other', duration: 60 })];
  const plan = (parts: [number, number, string?][]) => validateExportRequest(request({ sources, settings: own, segments: row(parts) })).clips;
  // Jumps: another place, another recording that goes on at the same time, another place of that one.
  const jumps = plan([[1, .511], [4, .733], [4.733, .4, 'other'], [7, .3, 'other']]);
  soundSpans(jumps, 30).forEach(({ start, duration }, i) => {
    assert.equal(start, jumps[i].segment.start);
    assert.ok(duration <= jumps[i].segment.duration + 1e-9 && duration > jumps[i].segment.duration - 1 / 30);
  });
  const joined = plan(Array.from({ length: 80 }, (_, i): [number, number] => [3 + i * .213, .213])), spans = soundSpans(joined, 30);
  spans.forEach(({ start, duration }, i) => {
    assert.ok(Math.abs(start - joined[i].segment.start) < 1 / 30 + 1e-9, `piece ${i} is ${start - joined[i].segment.start} s off`);
    if (i) assert.ok(Math.abs(start - spans[i - 1].start - spans[i - 1].duration) < 1e-9);
  });
  assert.ok(Math.abs(spans[79].start + spans[79].duration - (3 + 80 * .213)) < 1e-6);
});

test('a picture put into the usual range of brightness says so in the finished file, in the stream too', async () => {
  const require = createRequire(import.meta.url), oldSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { location: { href: 'file:///worker.js' } } });
  try {
    const ff = await require('@ffmpeg/core')({ wasmBinary: readFileSync(require.resolve('@ffmpeg/core/wasm')) });
    let log: string[] = [];
    ff.setLogger(({ message }: { message: string }) => log.push(message));
    const run = (...args: string[]) => { log = []; ff.reset(); assert.equal(ff.exec(...args), 0, log.slice(-8).join('\n')); };
    // What a browser without a graphics card makes of a canvas.
    run('-f', 'lavfi', '-i', 'testsrc=s=128x72:r=30:d=0.5', '-vf', 'scale=out_range=pc:out_color_matrix=bt709,format=yuvj420p', '-c:v', 'libx264',
      '-color_range', 'pc', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', 'picture.mp4');
    const own = settings({ keepFullVideo: true, gameVolume: 0 });
    for (const [narrowed, says] of [[true, /yuv420p\(tv, bt709,? /], [false, /yuvj420p\(pc, bt709\/bt709\/iec61966-2-1/]] as const) {
      run('-y', ...buildNativeClipCommand({ inputPath: 'picture.mp4', outputPath: 'clip-0.mov', segment: segment({ start: 0, duration: .5 }), frames: 15, hasAudio: false, settings: own, narrowed }));
      ff.FS.writeFile('cuts.txt', buildConcatManifest(1, [.5]));
      run('-y', ...buildFinalCommand({ listPath: 'cuts.txt', outputPath: 'out.mp4', musicPath: null, settings: own, duration: .5 }));
      run('-i', 'out.mp4', '-map', '0:v:0', '-c', 'copy', '-y', 'stream.h264');
      // Without the container only the stream itself can say it.
      for (const path of ['out.mp4', 'stream.h264']) {
        run('-i', path, '-map', '0:v:0', '-f', 'null', '-');
        assert.match(log.find(line => /Stream #0:0.*Video: h264/.test(line))! + ' ', says, path);
      }
    }
  } finally {
    if (oldSelf) Object.defineProperty(globalThis, 'self', oldSelf);
    else Reflect.deleteProperty(globalThis, 'self');
  }
});
