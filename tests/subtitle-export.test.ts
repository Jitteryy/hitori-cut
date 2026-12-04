import assert from 'node:assert/strict';
import test from 'node:test';
import { frameSubtitle, subtitleRuns, prepareSubtitleLayer } from '../src/subtitle-export';
import { buildClipCommand } from '../src/render';
import type { EditSettings, Segment } from '../src/contracts';

const words = [{start: 28/30, end: 32/30, text: 'Привет'}, {start: 34/30, end: 36/30, text: 'мир'}];
test('both render paths sample global output frames across a cut and through its frozen tail', () => {
  // Cut starts at global frame 30; its source stops after 2 frames, unlike the independent voice track.
  const runs = subtitleRuns(words, 30, 8, 30);
  assert.deepEqual(runs.map(({pose,start,end})=>[pose.text,pose.phase,start,end]), [
    ['Привет',0,0,2],['',0,2,4],['мир',0,4,6],['',0,6,8],
  ]);
  assert.deepEqual(runs.flatMap(r => Array(r.end-r.start).fill(r.pose)),
    Array.from({length:8}, (_, i) => frameSubtitle(words, 30+i, 30)));
});
test('same text gets a fresh entrance; phase and silence are sampled at output fps', () => {
  const repeat = [{start:0,end:.5,text:'паков'}, {start:.5,end:.85,text:'паков'}];
  for (const fps of [30,60]) {
    assert.equal(frameSubtitle(repeat,0,fps).phase,3);
    assert.equal(frameSubtitle(repeat,fps*.5,fps).phase,3);
    assert.ok(frameSubtitle(repeat,fps*.5-1,fps).phase<0);
    assert.equal(frameSubtitle(repeat,Math.ceil(fps*.85),fps).text,'');
    const poses=subtitleRuns(repeat,0,fps,fps).map(({pose})=>pose);
    assert.ok(poses.some(p=>p.text==='паков'&&p.phase===0));
    assert.ok(poses.some(p=>p.phase>0&&p.phase<3));
  }
});
test('no subtitle files or canvas required when a clip has no visible words', async () => {
  assert.equal(await prepareSubtitleLayer(words, 0, 28, 30, 720, 1280, '/render', async () => assert.fail(), new AbortController().signal), undefined);
});
test('single sparse overlay input follows source, silence and logo, after padding the video', () => {
  for (const full of [false,true]) for (const hasAudio of [false,true]) for (const opacity of [0,1]) {
    const settings = {format:'vertical', fit:'contain', resolution:720, fps:30, keepFullVideo:full, logoOpacity:opacity} as EditSettings;
    const args = buildClipCommand({settings, inputPath:'video', outputPath:'out', hasAudio, logoPath:'logo.png',
      frames:60, contentFrames:30, segment:{start:0,duration:1} as Segment, subtitleLayer:{path:'subs.txt',y:100}});
    const index = 1 + Number(!hasAudio) + Number(opacity > 0);
    assert.equal(args.filter(a => a === '-i').length, index + 1);
    const graph = args[args.indexOf('-filter_complex')+1];
    assert.ok(graph.includes(`[beforeSubs][${index}:v:0]overlay=0:100:eof_action=repeat`));
    assert.ok(graph.indexOf('tpad=stop_mode=clone') < graph.indexOf('[beforeSubs]'));
    const scaled = buildClipCommand({settings, inputPath:'video', outputPath:'out', hasAudio, logoPath:'logo.png',
      frames:60, contentFrames:30, segment:{start:0,duration:1} as Segment,
      subtitleLayer:{path:'subs.txt',y:100,upscale:{width:720,height:144}}});
    const scaledGraph = scaled[scaled.indexOf('-filter_complex')+1];
    assert.ok(scaledGraph.includes(`[${index}:v:0]scale=720:144:flags=bicubic[subs];[beforeSubs][subs]overlay=0:100`));
  }
});
