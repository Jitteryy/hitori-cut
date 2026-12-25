import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { VideoSample } from 'mediabunny';
import { LONGEST, partDrawer, reachOf, TRIALS, type To } from '../src/auto/sound/part';

// A browser that only counts: which picture was drawn from, how much of it the browser had to turn into colours, and what is read back.
type Rect = { x: number; y: number; width: number; height: number };
type More = { format?: string | null; visibleRect?: Rect; displayWidth?: number; rotation?: number; transfer?: string };
const open = new Set<Frame>(), FULL: Rect = { x: 0, y: 0, width: 1920, height: 1080 };
/** What this browser cannot do, and how many views were made. */
let missing = '', views = 0;
class Frame {
  codedWidth: number; codedHeight: number; displayWidth: number; displayHeight: number; format: string | null; rotation: number; flip = false; timestamp = 0; duration = 0; visibleRect: Rect; colorSpace: Record<string, string | null>; view: boolean;
  constructor(from: Frame | null, { visibleRect = FULL, format = 'I420', displayWidth = visibleRect.width, rotation = 0, transfer = 'bt709' }: More) {
    if (from && missing === 'view') throw new TypeError('visibleRect');
    this.visibleRect = visibleRect; this.view = !!from; this.codedWidth = from?.codedWidth ?? 1920; this.codedHeight = from?.codedHeight ?? 1088; this.displayWidth = displayWidth; this.displayHeight = visibleRect.height;
    this.format = from ? from.format : format; this.rotation = rotation; this.colorSpace = from?.colorSpace ?? { primaries: null, transfer, matrix: null, fullRange: null };
    if (from) { views++; open.add(this); }
  }
  close() { open.delete(this); }
}
type Look = (view: boolean, drawing: number) => number[];
class Context {
  /** What stands on the sheet, drawing by drawing, and what lay below it: a later one over the same place hides the one before. */
  kept: { view: boolean; area: number; corner: number[]; from: number[]; over: string }[] = []; reads = 0; now = 0; below = ''; canvas = { width: 80, height: 1024 };
  constructor(private readonly look: Look) {}
  save() {} restore() {} translate() {} rotate() {} scale() {}
  drawImage({ view, visibleRect: { x, y, width, height } }: Frame, ...from: number[]) { if (view && missing === 'draw') throw new Error('no view'); this.kept[this.now] = { view, area: width * height, corner: [x, y], from: from.slice(0, 4), over: this.below }; this.below = view ? 'view' : 'old'; }
  getImageData(_x: number, _y: number, width: number, height: number) { this.reads++; const some = this.kept[this.now] ? this.look(this.kept[this.now].view, this.now) : [0]; return { below: this.below, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => some[i % some.length]) }; }
  putImageData({ below }: { below: string }, x: number, y: number) { assert.deepEqual([x, y], cell(this.now).slice(0, 2)); this.below = below; }
}
Object.assign(globalThis, { VideoFrame: Frame, OffscreenCanvasRenderingContext2D: Context });
const chrome = (yes: boolean) => { if (yes) Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: {} }); else delete (navigator as { userAgentData?: unknown }).userAgentData; };
chrome(true);
const DIGITS: To = [900, 956.16, 99.6, 39.84], cell = (i: number): To => [0, i % 32 * 32, 80, 32];
/** So many frames of a recording drawn onto one sheet. `look`: what is read back after a drawing from all of the frame or from a view. */
function run(frames: number, look: Look, more: More | ((i: number) => More) = {}, turned?: 90) {
  const sheet = new Context(look), draw = partDrawer(sheet as unknown as OffscreenCanvasRenderingContext2D); views = 0;
  for (let i = 0; i < frames; i++) {
    sheet.now = i; sheet.below = 'before'; const sample = new VideoSample(new Frame(null, typeof more === 'function' ? more(i) : more) as unknown as VideoFrame, { timestamp: i / 60, ...(turned ? { rotation: turned } : {}) });
    draw(sample, DIGITS, cell(i)); sample.close();
  }
  assert.equal(open.size, 0, 'every view is given back'); assert.equal(sheet.kept.length, frames);
  assert.ok(sheet.kept.every(d => d.over === 'before'), 'nothing is ever drawn over the other one of the two');
  return sheet;
}
const picture = [10, 200, 30, 255, 90, 20, 10, 255], other = [10, 200, 30, 255, 90, 21, 10, 255], old = (s: Context) => s.kept.every(d => !d.view);

test('after the first drawings came out the same, only a part of every frame is turned into colours', () => {
  const { kept, reads } = run(2000, () => picture), short = kept.filter(d => d.view);
  assert.ok(kept.slice(0, TRIALS).every(d => !d.view), 'until then the sheet gets the old drawing');
  // Later one drawing now and then is still made both ways: after 1, 2, 4 ... and at last every 256.
  assert.ok(short.length > 1960, `${short.length}`); assert.equal(reads, 3 * (kept.length - short.length)); assert.ok(kept.slice(1000).some(d => !d.view));
  assert.ok(short.every(d => d.area < FULL.width * FULL.height * .55));
  // The same corner and the same coordinates: any other corner rounds differently.
  assert.ok(kept.every(d => d.corner.join() === '0,0' && d.from.join() === DIGITS.join()));
});

test('one point that differs keeps the old drawing for good, and nothing more is tried', () => {
  const sheet = run(40, view => view ? other : picture);
  assert.ok(old(sheet)); assert.equal(views, 1); assert.equal(sheet.reads, 3);
});

test('a browser that changes its mind in the middle of a recording is noticed', () => {
  const { kept } = run(3000, (view, i) => view && i >= 700 ? other : picture), last = kept.findLastIndex(d => d.view);
  assert.ok(last >= 700 && last < 700 + LONGEST, `${last}`);
});

test('another kind of picture has to prove itself again', () => {
  // The browser gives its decoder up and takes another one, or a recording goes on in other colours.
  for (const more of [{ format: 'NV12' }, { format: null }, { transfer: 'pq' }, { visibleRect: { x: 0, y: 0, width: 1920, height: 1072 } }]) {
    const { kept } = run(200, () => picture, i => i < 100 ? {} : more);
    assert.ok(kept[99].view); assert.ok(kept.slice(100, 100 + TRIALS).every(d => !d.view), JSON.stringify(more)); assert.ok(kept[199].view);
  }
  assert.ok(old(run(200, (view, i) => view && i >= 100 ? other : picture, i => i < 100 ? {} : { format: 'I420P10' })) === false);
  assert.ok(run(200, (view, i) => view && i >= 100 ? other : picture, i => i < 100 ? {} : { format: 'I420P10' }).kept.slice(100).every(d => !d.view));
});

test('a dark picture proves nothing and is not read back for ever', () => {
  const dark = run(3000, () => [8, 9, 8, 255]); assert.ok(old(dark)); assert.ok(dark.reads < 70, `${dark.reads}`);
  // When the light comes on, the short way still gets its chance.
  assert.ok(run(3000, (_, i) => i < 600 ? [8, 9, 8, 255] : picture).kept.slice(2000).filter(d => d.view).length > 990);
});

test('a browser that cannot make or draw a view gets the old drawing, and no shot is lost', () => {
  try {
    for (missing of ['view', 'draw']) { const sheet = run(40, () => picture); assert.ok(old(sheet), missing); assert.ok(sheet.reads <= 1); assert.ok(views <= 1); }
    // Also when it breaks only later.
    missing = ''; const late = run(100, () => picture, i => { missing = i === 50 ? 'draw' : ''; return {}; }); assert.ok(late.kept[49].view); assert.ok(late.kept.slice(50).every(d => !d.view));
  } finally { missing = ''; }
});

test('Firefox and Safari, which gain nothing, draw as before', () => {
  chrome(false); try { const sheet = run(40, () => picture); assert.ok(old(sheet)); assert.equal(views + sheet.reads, 0); } finally { chrome(true); }
});

test('turned, stretched and see-through recordings are drawn as before', () => {
  for (const more of [{ displayWidth: 1440 }, { rotation: 180 }, { format: 'I420A' }, { format: 'BGRA' }]) { assert.ok(old(run(40, () => picture, more)), JSON.stringify(more)); assert.equal(views, 0); }
  assert.ok(old(run(40, () => picture, {}, 90))); assert.equal(views, 0);
});

test('a frame that is cut out of a larger one keeps its corner', () => {
  const { kept } = run(40, () => picture, { visibleRect: { x: 16, y: 4, width: 1888, height: 1072 } });
  assert.ok(kept.at(-1)!.view); assert.ok(kept.every(d => d.corner.join() === '16,4'));
});

test('the view holds the part with its neighbours, and the halves of the frame stay halves', () => {
  const reach = reachOf(1920, 1080, DIGITS, cell(0)); assert.deepEqual(reach, { width: 1008, height: 1008 });
  // Reduced fourteen times, that is after three halvings: the edges lie on whole points of the smallest one.
  const light = reachOf(1920, 1080, [312, 216, 1296, 729], [0, 0, 96, 54]); assert.ok(light && light.width >= 1608 + 8 && light.height >= 945 + 8 && light.width % 8 === 0 && light.height % 8 === 0);
  assert.equal(reachOf(1918, 1080, [312, 216, 1296, 729], [0, 0, 96, 54]), null, 'an odd half'); assert.equal(reachOf(1920, 1080, [900, 918, 256, 80], [0, 0, 64, 20]), null, 'just at a quarter'); assert.equal(reachOf(1920, 1080, [0, 0, 1920, 1080], [0, 0, 500, 281]), null, 'nothing to spare');
  // An odd size that is not halved is no obstacle, and the view never goes beyond the frame.
  const odd = reachOf(1919, 1079, [900, 1030, 99.6, 39.84], [0, 0, 80, 32]); assert.deepEqual(odd, { width: 1008, height: 1079 });
});

test('the counter, the light and the weapon are drawn that way', () => {
  const worker = readFileSync(new URL('../src/auto/sound/shots.worker.ts', import.meta.url), 'utf8');
  for (const name of ['drawDigits[p](sample, ', 'drawLight(sample, ', 'drawForms[p](sample, ']) assert.ok(worker.includes(name), name);
  assert.ok(!/sample\.draw\((crops|light|forms)/.test(worker));
});
