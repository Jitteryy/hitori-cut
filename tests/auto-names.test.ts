import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseLook } from '../src/auto/layout';
import { CLEAN, createNames, STRIP, stripOf, type Names } from '../src/auto/names';
import { crisp } from '../src/auto/runner';
import { drawNativeFrame, validateNativeGeometry } from '../src/native-video-quality';
import { MAX_CUT_TOP, pictureClip, pictureStyle, pictureWindow } from '../src/picture';
import { createEditHistory } from '../src/edit-history';
import { isLivePreviewPatch } from '../src/editor-ui';
import { DEFAULT_SETTINGS, parseProject, serializeProject, sourceKey } from '../src/project';
import { buildVideoFilter, validateExportRequest } from '../src/render';

const { width: W, height: H, share } = STRIP;
/** A world that moves, a compass that slides, and signs that stay. Signs are rows of upright strokes, like letters: left and right as shares, top and bottom in percent of the height. */
type Sign = { left: number; right: number; top: number; bottom: number; colour?: [number, number, number]; /** Only in this part of the looks. */ until?: number; /** Width of a stroke and of the gap after it. */ step?: number };
function looks(signs: readonly Sign[], count = 24): Names {
  const names = createNames();
  for (let n = 0; n < count; n++) {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const at = (y * W + x) * 4, world = 110 + 50 * Math.sin((x + n * 37) / 9) + 40 * Math.cos((y * 1.3 + n * 23) / 7), rows = y / H * share * 100;
      const tick = rows > 3 && rows < 5.5 && (x + n * 11) % 23 < 3, middle = rows > 2 && rows < 6 && Math.abs(x / W - .5) < .03 && x % 4 < 2;
      const sign = signs.find(s => n < count * (s.until ?? 1) && x >= s.left * W && x < s.right * W && rows >= s.top && rows < s.bottom && x % (s.step ?? 6) < (s.step ?? 6) / 2 && y % 5 !== 4);
      const [r, g, b] = sign ? sign.colour ?? [225, 25, 30] : tick || middle ? [240, 240, 240] : [world, world, world * .9];
      data[at] = r; data[at + 1] = g; data[at + 2] = b; data[at + 3] = 255;
    }
    names.add(data);
  }
  return names.finish();
}

test('a foreign channel or the name of another cheat at the top is found and goes away whole', () => {
  const channel = looks([{ left: 0, right: 1, top: 8, bottom: 11 }]);
  assert.ok(channel.cut > .11 && channel.cut < .125, `${channel.cut}`); assert.equal(channel.left, false);
  const short = looks([{ left: .38, right: .62, top: 7, bottom: 9.5 }]);
  assert.ok(short.cut > .095 && short.cut < .11, `${short.cut}`);
  const logo = looks([{ left: .84, right: 1, top: 4, bottom: 13, step: 4 }]);
  assert.ok(logo.cut > .13 && logo.cut < .145, `${logo.cut}`);
});
test('the world, the compass, the map and small buttons are not taken for names', () => {
  assert.deepEqual(looks([]), CLEAN);
  assert.deepEqual(looks([{ left: .86, right: .92, top: 9, bottom: 11 }, { left: .1, right: .16, top: 12, bottom: 14 }]), CLEAN);
  // Words that are there for a moment belong to the game or to the story.
  assert.deepEqual(looks([{ left: .1, right: .9, top: 9, bottom: 12, until: .4 }]), CLEAN);
  // Too few looks say nothing.
  assert.deepEqual(looks([{ left: 0, right: 1, top: 8, bottom: 11 }], 6), CLEAN);
});
test('a name that stands too low is not cut away, and such a recording is the last choice', () => {
  const deep = looks([{ left: .1, right: .9, top: 23, bottom: 26 }]);
  assert.deepEqual(deep, { cut: 0, left: true });
  const much = looks([{ left: .1, right: .9, top: 15, bottom: 18 }]);
  assert.ok(much.cut > .18 && much.cut < .195 && !much.left);
  const scan = { width: 1600, height: 720, fps: 60, clutter: 0, duration: 60, words: { times: [], top: 0, bottom: 0 } };
  assert.equal(crisp(scan), true); assert.equal(crisp({ ...scan, names: { cut: .12, left: false } }), true); assert.equal(crisp({ ...scan, names: deep }), false); assert.equal(crisp({ ...scan, names: much }), false);
});
test('only the part that will be seen is looked at', () => {
  assert.deepEqual(stripOf(1600, 720), { x: (1600 - 405) / 2, y: 0, width: 405, height: 216 });
  assert.equal(stripOf(720, 1556), null); assert.equal(stripOf(720, 1280)!.x, 0);
});

test('after the cut the picture still fills the screen and the words find their place again', () => {
  const lines = [{ left: .36, top: .64, right: .64, bottom: .75 }], plain = chooseLook([{ width: 1560, height: 720 }], lines, 'auto', [], true), cut = chooseLook([{ width: 1560, height: 720 }], lines, 'auto', [], true, .136);
  assert.equal(plain.cutTop, undefined); assert.equal(cut.cutTop, .136); assert.equal(cut.fit, 'crop'); assert.equal(cut.pictureShape, undefined);
  const top = (.64 - .136) / .864, bottom = (.75 - .136) / .864, y = cut.captions!.y;
  assert.ok(y + .016 < top || y - .042 > bottom, `${y}`);
  // The phone app writes its own words below this.
  assert.ok(y < .8 && plain.captions!.y < .8);
});
test('the preview, the canvas and FFmpeg cut the same rows away', () => {
  const cut = .125, source = { width: 1600, height: 720 };
  for (const [fit, shape] of [['crop', undefined], ['blur', .7], ['blur', undefined], ['contain', undefined]] as const) {
    const window = pictureWindow(1080, 1920, source.width, source.height * (1 - cut), fit, shape), drawn: number[][] = [], clips: number[][] = [];
    const context = { filter: 'none', fillStyle: '', save() {}, restore() {}, fillRect() {}, beginPath() {}, rect: (...r: number[]) => clips.push(r), clip() {} };
    drawNativeFrame({ draw: (_: unknown, ...r: number[]) => { drawn.push(r); } } as never, context as never, 1080, 1920, source.width, source.height, { fit, cropX: .3, shape, cutTop: cut });
    const [x, y, w, h] = drawn[drawn.length - 1];
    // The whole recording keeps its shape, and the first row that stays lies on the upper edge of the window.
    assert.ok(Math.abs(w / h - source.width / source.height) < 1e-9); assert.ok(Math.abs(y + h * cut - window.y) < 1e-6, fit);
    if (fit !== 'crop') assert.deepEqual(clips[0], [window.x, window.y, window.width, window.height]);
    // object-fit: cover inside the element gives the same rectangle.
    const style = pictureStyle(1080, 1920, source.width, source.height, fit, .3, shape, cut), part = (v: string, whole: number) => parseFloat(v) / 100 * whole;
    const box = { x: part(style.left, 1080), y: part(style.top, 1920), w: part(style.width, 1080), h: part(style.height, 1920) }, scale = Math.max(box.w / source.width, box.h / source.height), [px, py] = style.objectPosition.split(' ').map(v => parseFloat(v) / 100);
    assert.ok(Math.abs(box.x + (box.w - source.width * scale) * px - x) < 1e-6 && Math.abs(box.y + (box.h - source.height * scale) * py - y) < 1e-6 && Math.abs(source.width * scale - w) < 1e-6, fit);
    // What is hidden of the element is exactly what lies outside the window.
    const [above, side, below] = pictureClip(1, cut).match(/[\d.]+/g)!.map(Number); assert.ok(Math.abs(box.y + box.h * above / 100 - window.y) < 1e-6); assert.equal(side + below, 0);
  }
  const settings = { format: 'vertical', resolution: 1080, fps: 30, fit: 'crop', cropX: .5, cutTop: cut } as never;
  assert.match(buildVideoFilter(settings, 60), /setsar=1,crop=iw:2\*trunc\(ih\*0\.875\/2\):0:ih-oh,fps=/);
  assert.ok(!buildVideoFilter({ ...settings as object, cutTop: undefined } as never, 60).includes('ih-oh,fps'));
});
test('a push into a cut picture stays inside its window', () => {
  assert.equal(pictureClip(1), ''); assert.ok(pictureClip(1.25).match(/[\d.]+/g)!.every(v => Math.abs(Number(v) - 10) < 1e-9));
  const [above, side, below] = pictureClip(1.25, .2).match(/[\d.]+/g)!.map(Number);
  // The element is scaled around the middle of the window, which is at (1 + cut) / 2 of its height.
  const at = (share: number) => .6 + (share - .6) * 1.25;
  assert.ok(Math.abs(at(above / 100) - .2) < 1e-9 && Math.abs(at(1 - below / 100) - 1) < 1e-9 && Math.abs(side - 10) < 1e-9);
});
test('the cut is stored with the project, checked, and a slider away', () => {
  const file = new File(['demo'], 'clip.mp4', { lastModified: 123 }), id = sourceKey(file), sources = [{ id, file, url: 'blob:x', name: file.name, duration: 60, width: 1600, height: 720, candidates: [], analyzed: true, audioAvailable: true }];
  const segments = [{ id: 'a', sourceId: id, start: 5, duration: 12, score: 1, reason: 'manual' as const }], settings = { ...DEFAULT_SETTINGS, videoCuts: true, cutTop: .13 };
  const text = serializeProject(sources, segments, settings, null);
  assert.equal(parseProject(text).settings.cutTop, .13);
  const { cutTop: _cut, ...plain } = settings; assert.equal('cutTop' in parseProject(serializeProject(sources, segments, plain, null)).settings, false);
  for (const cutTop of [-.1, MAX_CUT_TOP + .01, 'much']) { const broken = JSON.parse(text); broken.settings.cutTop = cutTop; assert.throws(() => parseProject(JSON.stringify(broken)), /срез сверху/); }
  const history = createEditHistory({ segments, settings: plain }); assert.equal(history.push({ segments, settings }), true); assert.equal(history.current().settings.cutTop, .13); assert.equal(history.undo()!.settings.cutTop, undefined);
  assert.equal(isLivePreviewPatch({ cutTop: .1 }), true);
  assert.throws(() => validateNativeGeometry(1080, 1920, { fit: 'crop', cropX: .5, cutTop: .4 }), /кадрирование/);
  const request = { sources, segments, music: null, settings }; assert.equal(validateExportRequest(request as never).duration, 12);
  assert.throws(() => validateExportRequest({ ...request, settings: { ...settings, cutTop: .6 } } as never), /Cut top/);
});
