import test from 'node:test';
import assert from 'node:assert/strict';
import { GigaCtcDecoder, logMel, planChunks, type GigaChunk } from '../src/gigaam-dsp';

test('v3 features match NumPy rfft/HTK reference for synthetic broadband PCM', () => {
  const pcm = Float32Array.from({length:487}, (_, i) => ((i*i + 3*i)%251 - 125)/125);
  const {data, frames} = logMel(pcm);
  assert.equal(frames, 2);
  assert.equal(data.length, 128);
  const reference = [[0,2.674513,3.060521],[1,3.918381,4.304389],[3,2.971711,2.912834],
    [8,3.734408,3.769439],[16,3.881958,3.387579],[31,3.469080,3.111507],
    [47,4.808177,4.841711],[63,6.107278,6.107127]];
  for (const [band,a,b] of reference) {
    assert.ok(Math.abs(data[2*band]-a) < 1e-5);
    assert.ok(Math.abs(data[2*band+1]-b) < 1e-5);
  }
});

test('no center padding or normalization; silence clamps to natural log floor', () => {
  assert.equal(logMel(new Float32Array(319)).frames, 0);
  const {data, frames} = logMel(new Float32Array(320));
  assert.equal(frames, 1);
  assert.ok(data.every(v => v === Math.fround(Math.log(1e-9))));
  assert.deepEqual(planChunks(new Float32Array(319)), []);
});

test('long PCM: aligned ownership partitions + context bounded to 20 s, quieter seam preferred', () => {
  const sr = 16000;
  const pcm = new Float32Array(130*sr+17).fill(0.25);
  pcm.fill(0, 15*sr-1280, 15*sr+1280);
  const chunks = planChunks(pcm);
  assert.equal(chunks[0].coreEnd, 15*sr);
  let cursor = 0;
  for (const c of chunks) {
    assert.equal(c.coreStart, cursor);
    assert.equal(c.start % 640, 0);
    assert.equal(c.start, Math.max(0, cursor-2*sr));
    assert.ok(c.coreEnd > cursor);
    assert.equal(c.end, Math.min(c.coreEnd+2*sr, pcm.length));
    assert.ok(c.end-c.start <= 20*sr);
    cursor = c.coreEnd;
  }
  assert.equal(cursor, pcm.length);
});

test('frame-level context crop preserves a word over the seam; CTC blanks permit repeated letters', () => {
  const decoder = new GigaCtcDecoder();
  const chunk = (start:number, end:number, coreStart:number, coreEnd:number): GigaChunk =>
    ({start:start*640,end:end*640,coreStart:coreStart*640,coreEnd:coreEnd*640});
  const logits = (...ids:number[]) => {
    const result = new Float32Array(ids.length * 34).fill(-8);
    ids.forEach((id,i) => { result[34*i+id] = -0.2; });
    return result;
  };
  decoder.accept(logits(33,1,1,1,32,0), chunk(0,6,0,4));
  decoder.accept(logits(0,32,1,33,1,0,32,33), chunk(2,10,4,10));
  assert.deepEqual(decoder.finish(), [
    {text:'аа',start:0.04,end:0.28}, {text:'я',start:0.32,end:0.36},
  ]);
});

test('final emission timestamp is clipped to real duration, wrong model head rejected', () => {
  const c = {start:0,end:320,coreStart:0,coreEnd:320};
  const d = new GigaCtcDecoder();
  assert.throws(() => d.accept(new Float32Array(35), c), /shape/);
  const row = new Float32Array(34); row[2] = 1;
  d.accept(row, c);
  assert.deepEqual(d.finish(), [{text:'б',start:0,end:0.02}]);
});
