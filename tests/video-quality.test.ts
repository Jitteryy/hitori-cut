import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQualityCommand, parseVideoProbe, getQualityDimensions, convertVideoQuality, cancelVideoQuality, validateQualityOutput } from '../src/video-quality.ts';

const sample = (video = '768x576 [SAR 1:1 DAR 4:3], 30000/1001 fps, 30 tbr, 15360 tbn', audio = true) => `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from '/quality-input/source':
  Metadata:
    title: sample
  Duration: 00:00:22.04, start: 0.000000, bitrate: 640 kb/s
  Stream #0:0(und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(progressive), ${video} (default)
${audio ? '  Stream #0:1(und): Audio: aac (LC), 44100 Hz, stereo, fltp, 128 kb/s (default)' : ''}
Stream mapping:
  Stream #0:0 -> #0:0 (h264 (native) -> wrapped_avframe (native))
Output #0, null, to 'pipe:':
  Stream #0:0: Video: wrapped_avframe, yuv420p, 1920x1080, 60 fps
frame=0 time=00:00:00.00`;

test('parses successful exec null-probe input, not null output; rational FPS is not tbr', () => {
  const probe = parseVideoProbe(sample().split('\n'));
  assert.deepEqual(probe, { width: 768, height: 576, sar: 1, fps: 30000 / 1001, duration: 22.04, hasAudio: true, rotation: 0 });
  assert.equal(parseVideoProbe(sample('768x576, 29.97 fps, 60 tbr')).fps, 29.97);
  assert.equal(parseVideoProbe(sample('768x576, 60 tbr')).fps, null, 'does not invent actual FPS from tbr');
  assert.equal(parseVideoProbe(sample('768x576, 60 fps', false)).hasAudio, false);
});

test('parses SAR and right-angle display matrix rotation', () => {
  const probe = parseVideoProbe(sample('720x576 [SAR 16:15 DAR 4:3], 25 fps'));
  assert.equal(probe.sar, 16 / 15);
  assert.deepEqual(getQualityDimensions(probe.width, probe.height, probe.sar), { width: 1440, height: 1080 });
  const rotated = parseVideoProbe(sample().replace('Stream mapping:', '    Side data:\n      displaymatrix: rotation of -90.00 degrees\nStream mapping:'));
  // This side data follows the audio stream, so cannot be mistaken for video rotation.
  assert.equal(rotated.rotation, 0);
  const videoRotation = parseVideoProbe(sample('1920x1080, 30 fps', false).replace('Stream mapping:', '    Side data:\n      displaymatrix: rotation of -90.00 degrees\nStream mapping:'));
  assert.equal(videoRotation.rotation, -90);
  assert.deepEqual(getQualityDimensions(videoRotation.width, videoRotation.height, videoRotation.sar, videoRotation.rotation), { width: 1080, height: 1920 });
});

test('keeps complete 4:3 HUD, landscape, portrait and square geometry without crop/bars', () => {
  assert.deepEqual(getQualityDimensions(768, 576), { width: 1440, height: 1080 });
  assert.deepEqual(getQualityDimensions(1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(getQualityDimensions(1080, 1920), { width: 1080, height: 1920 });
  assert.deepEqual(getQualityDimensions(576, 768), { width: 1080, height: 1440 });
  assert.deepEqual(getQualityDimensions(500, 500), { width: 1080, height: 1080 });
  assert.deepEqual(getQualityDimensions(721, 576), { width: 1352, height: 1080 });
  assert.deepEqual(getQualityDimensions(3840, 1080), { width: 3840, height: 1080 });
  assert.throws(() => getQualityDimensions(3841, 1080), /3840/);
  assert.throws(() => getQualityDimensions(100, 20000), /3840/);
});

test('rejects nonfinite/negative geometry, invalid SAR/rotation and probe numbers', () => {
  for (const value of [-1, 0, NaN, Infinity, -Infinity, 1.5]) {
    assert.throws(() => getQualityDimensions(value, 576));
    assert.throws(() => getQualityDimensions(768, value));
  }
  for (const sar of [-1, 0, NaN, Infinity]) assert.throws(() => getQualityDimensions(768, 576, sar));
  assert.throws(() => getQualityDimensions(768, 576, 1, 45));
  assert.throws(() => parseVideoProbe('Output #0, null: Video: 1920x1080, 60 fps'));
  assert.throws(() => parseVideoProbe(sample('768x576 [SAR -1:1], 30 fps')), /SAR/);
  assert.throws(() => parseVideoProbe(sample('768x576 [SAR 0:1], 30 fps')), /SAR/);
  assert.throws(() => parseVideoProbe(sample('768x576 [SAR 1:0], 30 fps')), /SAR/);
  for (const fps of ['-30', '0', '30/0', '1001']) assert.throws(() => parseVideoProbe(sample(`768x576, ${fps} fps`)), /кадров/);
  assert.throws(() => parseVideoProbe(sample().replace('00:00:22.04', '00:61:22.04')));
  assert.throws(() => parseVideoProbe(sample().replace('00:00:22.04', '-00:00:22.04')));
});

test('full 22 second command encodes real 1440x1080 H264/60, no crop or optical-flow claims', () => {
  const probe = parseVideoProbe(sample());
  const args = buildQualityCommand(probe);
  const value = (key: string) => args[args.indexOf(key) + 1];
  assert.equal(value('-vf'), 'scale=1440:1080:flags=lanczos,setsar=1,fps=60,tpad=stop_mode=clone:stop_duration=22.040000');
  assert.equal(value('-t'), '22.040000');
  assert.equal(value('-c:v'), 'libx264');
  assert.equal(value('-pix_fmt'), 'yuv420p');
  assert.equal(value('-crf'), '18');
  assert.equal(value('-preset'), 'superfast');
  assert.ok(Number(value('-maxrate'))<=16_000_000);
  assert.equal(Number(value('-bufsize')),Number(value('-maxrate'))*2);
  assert.equal(value('-c:a'), 'aac');
  assert.equal(value('-b:a'), '192k');
  assert.equal(value('-ac'), '2');
  assert.ok(args.includes('0:V:0'));
  assert.ok(args.includes('0:a:0?'));
  assert.equal(args.at(-1), '/quality.mp4');
  assert.ok(!/crop|1920:1080|interpol|minterpolate|watermark|drawtext|shortest/.test(args.join(' ')));
  assert.ok(Number(value('-fs')) < 250 * 1024 * 1024);
  assert.ok(Number(value('-fs')) > 230 * 1024 * 1024);
  assert.ok(args.filter(a => a === '-threads').length === 2);
  assert.equal(value('-filter_threads'), '1');
});

test('full 301 seconds allowed, frame padding bounded by exact source duration; no-audio works', () => {
  const source = { ...parseVideoProbe(sample('576x768, 24 fps', false)), duration: 301 };
  const args = buildQualityCommand(source);
  assert.ok(args.includes('301.000000'));
  assert.ok(args.includes('0:a:0?'));
  assert.ok(args.join(' ').includes('scale=1080:1440'));
  assert.ok(args.join(' ').includes('tpad=stop_mode=clone:stop_duration=301.000000'));
  const rate=Number(args[args.indexOf('-maxrate')+1]);
  assert.ok(rate*301/8<230*1024**2,'long software export reserves mux/audio space instead of relying only on -fs');
  for (const duration of [0, -1, NaN, Infinity, 301.01]) assert.throws(() => buildQualityCommand({ ...source, duration }));
  for (const fps of [0, -1, NaN, Infinity, 1001]) assert.throws(() => buildQualityCommand({ ...source, fps }));
});

test('native and software outputs must pass the same full-length dimensions/fps/audio checks',()=>{
  const source={...parseVideoProbe(sample('1152x720, 60 fps')),duration:105.19};
  const dimensions=getQualityDimensions(source.width,source.height);
  const output={...source,...dimensions,sar:1,rotation:0};
  validateQualityOutput(output,source,dimensions);
  for(const patch of [{width:1152},{height:720},{fps:30},{fps:null},{fps:NaN},{sar:NaN},{duration:NaN},{duration:20},{duration:106},{hasAudio:false},{rotation:90}]){
    assert.throws(()=>validateQualityOutput({...output,...patch},source,dimensions));
  }
});
test('public API rejects pre-aborted and invalid size inputs without loading workers', async () => {
  cancelVideoQuality(); // idempotent when idle
  const controller = new AbortController(); controller.abort();
  await assert.rejects(convertVideoQuality({ size: 1 } as File, { signal: controller.signal }), { name: 'AbortError' });
  await assert.rejects(convertVideoQuality({ size: 0 } as File), /250/);
  await assert.rejects(convertVideoQuality({ size: 250 * 1024 * 1024 + 1 } as File), /250/);
});

test('single job rejects overlap; cancellation rejects even while the FFmpeg module is loading', async () => {
  const first = convertVideoQuality({ size: 1 } as File);
  const overlap = convertVideoQuality({ size: 1 } as File);
  cancelVideoQuality();
  await assert.rejects(overlap, /уже выполняется/);
  await assert.rejects(first, { name: 'AbortError' });
  // Cancellation from an initial UI callback also settles, and releases the job slot.
  const next = convertVideoQuality({ size: 1 } as File, { onProgress: () => cancelVideoQuality() });
  await assert.rejects(next, { name: 'AbortError' });
  cancelVideoQuality();
});
