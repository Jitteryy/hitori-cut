import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_LINE } from '../src/auto/borders';
import { chooseLook } from '../src/auto/layout';
import { CLEAN, covering, createNames, LOOKS_A_PIECE, momentsOf, nameless, WINDOW, windowOf, windowsOf, type Bars, type Names } from '../src/auto/names';
import { crisp } from '../src/auto/runner';
import { drawNativeFrame, validateNativeGeometry } from '../src/native-video-quality';
import { MAX_CUT, pictureClip, pictureStyle, pictureWindow } from '../src/picture';
import { createEditHistory } from '../src/edit-history';
import { isLivePreviewPatch } from '../src/editor-ui';
import { DEFAULT_SETTINGS, parseProject, serializeProject, sourceKey } from '../src/project';
import { buildVideoFilter, validateExportRequest } from '../src/render';

const { width: W, height: H } = WINDOW;
/** A world that moves, a compass that slides, and signs that stay. Signs are rows of upright strokes, like letters: left and right as shares, top and bottom in percent of the height. */
type Sign = { left: number; right: number; top: number; bottom: number; colour?: [number, number, number]; /** Only in these pieces. */ pieces?: number[]; /** Width of a stroke and of the gap after it. */ step?: number; /** Only the outline, like a button of the game. */ frame?: boolean };
function looks(middle: readonly Sign[], pieces = 6, each = LOOKS_A_PIECE, /** The same for the windows next to the middle one. */ beside: readonly (readonly Sign[])[] = [], /** Black ones, with the compass right under the upper one. Signs are counted from the edge of the recording all the same. */ bars: Bars = { top: 0, bottom: 0 }, known = true): Names {
  const names = createNames(1 + beside.length), data = new Uint8ClampedArray(W * H * 4).fill(255), above = Math.round(bars.top * H), lowest = H - Math.round(bars.bottom * H);
  const paint = (x: number, y: number, [r, g, b]: readonly number[]) => { const at = (y * W + x) * 4; data[at] = r; data[at + 1] = g; data[at + 2] = b; };
  for (let p = 0, n = 0; p < pieces; p++) {
    names.piece();
    for (let k = 0; k < each; k++, n++) for (const [window, signs] of [middle, ...beside].entries()) {
      const across = Array.from({ length: W }, (_, x) => 110 + 50 * Math.sin((x + n * 37) / 9)), down = Array.from({ length: H }, (_, y) => 40 * Math.cos((y * 1.3 + n * 23) / 7));
      for (let y = 0, at = 0; y < H; y++) for (let x = 0; x < W; x++, at += 4) { data[at] = data[at + 1] = y < above || y >= lowest ? 0 : across[x] + down[y]; data[at + 2] = data[at] * .9; }
      for (let y = 0; y < H * .06; y++) for (let x = 0; x < W; x++) if (y > H * .03 && y < H * .055 && (x + n * 11) % 23 < 3 || y > H * .02 && Math.abs(x / W - .5) < .03 && x % 4 < 2) paint(x, y + above, [240, 240, 240]);
      for (const { left, right, top, bottom, colour = [225, 25, 30], step = 6, frame, pieces: only } of signs) {
        if (only && !only.includes(p)) continue;
        const x0 = Math.ceil(left * W), x1 = Math.ceil(right * W), y0 = Math.ceil(top / 100 * H), y1 = Math.ceil(bottom / 100 * H);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (frame ? x < x0 + 2 || x >= x1 - 2 || y < y0 + 2 || y >= y1 - 2 : x % step < step / 2 && y % 5 !== 4) paint(x, y, colour);
      }
      names.add(data, window);
    }
  }
  return known ? names.finish(bars) : names.finish();
}
const near = (value: number, wanted: number) => assert.ok(Math.abs(value - wanted) < .006, `${value} instead of ${wanted}`);

test('a foreign channel or the name of another cheat at the top is found and goes away whole', () => {
  const channel = looks([{ left: 0, right: 1, top: 8, bottom: 11 }]);
  near(channel.cut, .113); assert.equal(channel.left, false);
  near(looks([{ left: .38, right: .62, top: 7, bottom: 9.5 }]).cut, .098);
  near(looks([{ left: .84, right: 1, top: 4, bottom: 13, step: 4 }]).cut, .133);
  // A name in the place of the compass is told from the compass by all pieces together.
  near(looks([{ left: .26, right: .74, top: 2.5, bottom: 6.5 }]).cut, .068);
});
test('a name that is there in one piece only, or lower in one of them, is cut away as well', () => {
  near(looks([{ left: .1, right: .9, top: 9, bottom: 12, pieces: [2] }]).cut, .123);
  near(looks([{ left: .1, right: .9, top: 7, bottom: 10, pieces: [0, 1, 2, 3, 4] }, { left: .1, right: .9, top: 13, bottom: 16.5, pieces: [5] }]).cut, .168);
});
test('the number of enemies under a name goes with it', () => {
  const name = { left: .26, right: .74, top: 2.5, bottom: 6.8 }, number = { left: .46, right: .55, top: 10.4, bottom: 15, step: 4 };
  near(looks([name, number]).cut, .153);
  // Alone it stays: many cheats show it, and nobody is advertised by a number.
  assert.deepEqual(looks([{ ...number, right: .5 }]), CLEAN);
});
test('a second line under a name that lost some of its letters goes with it, the signs of a way out do not', () => {
  const name = { left: .34, right: .66, top: 8, bottom: 11 }, part = { top: 13, bottom: 14.4, step: 8, pieces: [2] }, parts = [{ ...part, left: .2, right: .44 }, { ...part, left: .54, right: .78 }];
  near(looks([name, ...parts]).cut, .147);
  // One part alone is too little, and so are both of them without a name above.
  near(looks([name, parts[0]]).cut, .113); assert.deepEqual(looks(parts), CLEAN);
  near(looks([name, ...[.05, .18, .31].map(left => ({ left, right: left + .07, top: 12, bottom: 14.5, step: 8 }))]).cut, .113);
});
test('the world, the compass, the map and the buttons of the game are not taken for names', () => {
  assert.deepEqual(looks([]), CLEAN);
  assert.deepEqual(looks([{ left: .86, right: .92, top: 9, bottom: 11 }, { left: .1, right: .16, top: 12, bottom: 14 }]), CLEAN);
  // The frame of the map, a weapon, a round button at the side, the health bar.
  assert.deepEqual(looks([{ left: .64, right: 1, top: 0, bottom: 24, frame: true }, { left: .52, right: .94, top: 72, bottom: 80, frame: true }, { left: .77, right: 1, top: 53, bottom: 65, frame: true }, { left: 0, right: .7, top: 94, bottom: 97 }]), CLEAN);
  // Where nobody moves, a roof and a wall stand still as well, and that says nothing about names.
  const roof: Sign = { left: .1, right: .5, top: 10, bottom: 18 }, wall: Sign = { left: .1, right: .9, top: 38, bottom: 62 };
  assert.deepEqual(looks([roof, wall]), CLEAN); near(looks([roof]).cut, .183);
  near(looks([{ left: 0, right: 1, top: 8, bottom: 11 }, { ...roof, pieces: [1, 2] }, { ...wall, pieces: [1, 2] }]).cut, .113);
  // Too few looks say nothing.
  assert.deepEqual(looks([{ left: 0, right: 1, top: 8, bottom: 11 }], 6, 4), CLEAN); assert.deepEqual(createNames().finish(), CLEAN);
});
test('large letters, a face or a menu lower in the picture cannot be cut away, and such a recording is the last choice', () => {
  const letters: Sign = { left: 0, right: .3, top: 77.7, bottom: 82.3 }, face: Sign = { left: .31, right: .47, top: 64.5, bottom: 73, step: 8 };
  assert.deepEqual(looks([letters]), { cut: 0, left: true }); assert.deepEqual(looks([face]), { cut: 0, left: true });
  assert.deepEqual(looks([{ left: .1, right: .9, top: 23, bottom: 26 }]), { cut: 0, left: true });
  // A message of the game or a line of the story is gone in the next piece.
  assert.deepEqual(looks([{ ...letters, pieces: [1, 4] }]), CLEAN);
  const much = looks([{ left: .1, right: .9, top: 15.5, bottom: 18.5 }]);
  near(much.cut, .188); assert.equal(much.left, false);
  const scan = { width: 1600, height: 720, fps: 60, clutter: 0, duration: 60, words: { times: [], top: 0, bottom: 0 } };
  assert.equal(crisp(scan), true); assert.equal(crisp(scan, CLEAN), true); assert.equal(crisp(scan, { cut: .16, left: false }), true); assert.equal(crisp(scan, { cut: 0, left: true }), false); assert.equal(crisp(scan, much), false);
});
test('black bars move everything in the game, and heights are counted from its own edge', () => {
  const bars = { top: .092, bottom: .087 }, line: Sign = { left: .21, right: .76, top: 21.7, bottom: 23.7, colour: [40, 240, 60], step: 4 }, barred = (signs: readonly Sign[], known = true) => looks(signs, 6, LOOKS_A_PIECE, [], bars, known);
  // The status of a cheat right under the compass and the number of enemies: 24 % of the recording, but only 18 % of the game.
  const status = barred([{ left: .34, right: .66, top: 15.6, bottom: 19.8, frame: true }, line]); near(status.cut, .24); assert.equal(status.left, false);
  near(barred([{ ...line, pieces: [3] }]).cut, .24);
  // The count on GitHub measures no bars. It finds them by itself, or clips with bars would wait behind all others as if they had a foreign name.
  near(barred([line], false).cut, .24); assert.deepEqual(barred([], false), CLEAN);
  assert.deepEqual(barred([{ left: .7, right: .95, top: 9.2, bottom: 21, frame: true }], false), CLEAN, 'the map right under the bar');
  // The compass stands lower than in a recording without bars; neither it nor the edge of a bar is a name.
  assert.deepEqual(barred([]), CLEAN);
  // The game's own buttons and what stands too low stay where they are.
  assert.equal(barred([{ left: .1, right: .9, top: 27, bottom: 29.5 }]).cut, 0);
  // Down there it still loses less than the crosshair: the line is gone from the picture, the middle of the fight is not.
  const look = chooseLook([{ width: 1280, height: 720 }], [{ left: .39, top: .686, right: .611, bottom: .706 }], 'auto', [], true, status.cut, bars), stays = 1 - look.cutTop! - look.cutBottom!, box = pictureWindow(1080, 1920, 1280, 720 * stays, look.fit!, look.pictureShape);
  assert.ok(look.cutTop! >= .237 && (box.y + (.5 - look.cutTop!) / stays * box.height) / 1920 > look.titleY + .2);
});
test('a wide picture is looked at next to the middle as well', () => {
  const wide = (left: readonly Sign[], right: readonly Sign[], middle: readonly Sign[] = []) => looks(middle, 6, LOOKS_A_PIECE, [left, right]), logo: Sign = { left: .05, right: .24, top: 4, bottom: 15.7, step: 4 };
  const cut = wide([], [logo]); near(cut.cut, .16); assert.deepEqual([cut.left, nameless(cut)], [false, true]);
  near(wide([logo], [], [{ left: .38, right: .62, top: 7, bottom: 9.5 }]).cut, .16);
  // Too low to be cut away: no use here, though the short video shows nothing of it.
  const caption = wide([], [{ left: .02, right: .6, top: 26, bottom: 32.5, step: 4 }]); assert.deepEqual([caption.left, caption.beside, nameless(caption)], [true, true, false]);
  // The third window is the right one: its shares begin at 4 until the worker knows how wide the recording is.
  assert.equal(caption.stays?.length, 1); near(caption.stays![0].left, 4.02); near(caption.stays![0].bottom, .325); assert.equal(cut.stays, undefined);
  assert.deepEqual(wide([{ left: .1, right: .45, top: 81, bottom: 84.4, step: 4 }], []).beside, true);
  // The line of kills with the name of the game, the map with the small line under it, round buttons.
  const game: Sign[] = [{ left: 0, right: .7, top: .5, bottom: 4, step: 4 }, { left: .2, right: .6, top: 0, bottom: 24, frame: true }, { left: .24, right: .5, top: 25, bottom: 28 }, { left: .7, right: .85, top: 54, bottom: 62, frame: true }];
  assert.deepEqual(wide(game, game), { ...CLEAN, lone: 0 });
  // The green sign of a way out with its number hangs on the compass. While nobody turns it stands still, in one piece or in most of them.
  const exit: Sign = { left: .35, right: .4, top: 6.7, bottom: 11.3, colour: [60, 210, 90], step: 4 };
  assert.equal(wide([], [], [{ ...exit, pieces: [1, 2, 4, 5] }]).cut, 0);
  // A name at the very top, in the place of the compass, is there in most of the pieces. The compass keeps still where nobody turns, and that is hardly ever twice in the same direction.
  near(wide([], [], [{ left: .26, right: .74, top: 1.5, bottom: 5.5 }]).cut, .058); near(wide([], [], [{ left: .26, right: .74, top: 1.5, bottom: 5.5, pieces: [0, 1, 3, 4] }]).cut, .058);
  assert.equal(wide([], [], [{ left: .26, right: .74, top: 1.5, bottom: 5.5, pieces: [0, 3] }]).cut, 0);
  // Somebody's name is there again and again. What a single piece has is only passed on: the game writes messages there too.
  const channel: Sign = { left: .1, right: .9, top: 9, bottom: 12 };
  near(wide([], [], [{ ...channel, pieces: [1, 4] }]).cut, .123);
  const once = wide([], [], [{ ...channel, pieces: [2] }]); assert.equal(once.cut, 0); near(once.lone!, .123);
  assert.deepEqual(windowsOf(1600, 720).map(w => [w.x, w.width]), [[597.5, 405], [192.5, 405], [1002.5, 405]]); assert.deepEqual(windowsOf(960, 720).map(w => w.x), [277.5, 0, 555]); assert.deepEqual(windowsOf(720, 1556), []);
});
test('in a wide picture with black bars a name is cut away only as far as the long video allows', () => {
  const bars = { top: .098, bottom: .098 }, film = (...signs: Sign[]) => looks(signs, 6, LOOKS_A_PIECE, [[], []], bars), name: Sign = { left: .2, right: .8, top: 19.5, bottom: 23.1 };
  const high = film(name); near(high.cut, .234); assert.deepEqual([high.left, high.stays], [false, undefined]); assert.equal(film().cut, 0);
  // A plan that takes more than a quarter is refused. The name stays then, and the page says so.
  const low = film({ ...name, top: 22, bottom: 25.2 }); assert.deepEqual([low.cut, low.lone, low.left, low.stays?.length], [0, 0, true, 1]); near(low.stays![0].bottom, .252);
  // A name in thin letters that stays is told as well.
  assert.equal(film({ left: .425, right: .575, top: 23.5, bottom: 25.8, step: 22 }).left, true);
  const both = film(name, { ...name, top: 24, bottom: 25.6 }); assert.ok(both.cut <= .25, `${both.cut}`);
  // The game is smaller between the bars, and so is what stands in it: a short name is found there as well as in a full picture.
  const short: Sign = { left: .42, right: .58, top: 9, bottom: 12 }, k = 1 - .098 * 2, small: Sign = { left: .5 - .08 * k, right: .5 + .08 * k, top: 9.8 + 9 * k, bottom: 9.8 + 12 * k };
  near(looks([short], 6, LOOKS_A_PIECE, [[], []]).cut, .123); near(film(small).cut, .098 + .12 * k + .003); near(looks([small], 6, LOOKS_A_PIECE, [], bars).cut, .098 + .12 * k + .003);
  // A phone shows less of the width, and its reel may lose more.
  near(looks([{ ...name, top: 22, bottom: 25.2 }], 6, LOOKS_A_PIECE, [], bars).cut, .255);
});
test('a button of the game is no logo when the game is small between high black bars', () => {
  // A square video with a wide game in it: the lines of a button are as thick as in a full picture, so it is far denser.
  const bars = { top: .275, bottom: .275 }, button: Sign[] = [{ left: .4, right: .6, top: 57.6, bottom: 61, frame: true }, { left: .44, right: .56, top: 58.4, bottom: 60.2, frame: true }];
  assert.equal(looks(button, 6, LOOKS_A_PIECE, [], bars).left, false);
  // Large letters at the same place are.
  assert.equal(looks([{ left: .3, right: .7, top: 57.6, bottom: 62.5, step: 4 }], 6, LOOKS_A_PIECE, [], bars).left, true);
});
test('green lines of a cheat in a lower corner are found and covered, anywhere else they count as a foreign name', () => {
  const green = { colour: [40, 240, 60] as [number, number, number], step: 4 }, status: Sign = { ...green, left: .05, right: .45, top: 88, bottom: 90.5 }, expiry: Sign = { ...green, left: .05, right: .6, top: 92.6, bottom: 95 };
  const wide = (left: readonly Sign[], middle: readonly Sign[] = []) => looks(middle, 6, LOOKS_A_PIECE, [left, []]), found = wide([status, expiry, { ...status, top: 84, bottom: 86.5, pieces: [2] }]);
  // The left window begins at 2. Its shares become those of the recording in the worker, here a window is a quarter of it.
  assert.ok(found.covers!.length >= 13 && found.covers!.every(c => c.left >= 2.04 && c.right < 2.62)); assert.equal(found.left, false);
  const { covers, left } = covering({ ...found, covers: found.covers!.map(c => ({ ...c, left: (c.left - 2) / 4 + .1, right: (c.right - 2) / 4 + .1 })) });
  assert.equal(left, false); assert.equal(covers!.length, 1, 'the place it jumped to is in the same box'); near(covers![0].left, .1); near(covers![0].top, .824); near(covers![0].right, .262); near(covers![0].bottom, .966);
  // Not in most of the pieces, white like the texts of the game, a badge, or in the strip that is cut away: nothing to do.
  for (const sign of [{ ...status, pieces: [1, 3] }, { ...status, colour: [235, 235, 235] }, { ...status, colour: [235, 190, 40] }, { ...status, right: .12 }, { ...status, top: 96.5, bottom: 98.5 }] as Sign[]) assert.equal(wide([sign]).covers, undefined);
  // Under the crosshair a box would hide the weapon, and in the short video there is no other place.
  assert.deepEqual(covering({ ...CLEAN, covers: [{ left: .45, right: .56, top: .7, bottom: .72 }] }), { cut: 0, left: true }); assert.deepEqual(covering(CLEAN), CLEAN);
  assert.equal(looks([{ ...status, top: 70, bottom: 72.5 }]).left, true); assert.equal(looks([{ ...status, top: 95.5, bottom: 97.5 }]).left, false);
  // What was found by its size and is covered now is no reason to pass a recording over.
  const box = { left: .1, right: .25, top: .8, bottom: .9 }; assert.equal(covering({ cut: 0, left: true, stays: [box], covers: [box] }).left, false); assert.equal(covering({ cut: 0, left: true, stays: [{ ...box, top: .5, bottom: .6 }], covers: [box] }).left, true);
});
test('only the part that will be seen is looked at, nine times a piece', () => {
  assert.deepEqual(windowOf(1600, 720), { x: (1600 - 405) / 2, width: 405 });
  assert.equal(windowOf(720, 1556), null); assert.equal(windowOf(720, 1280)!.x, 0);
  const moments = momentsOf({ start: 10, end: 12.25 });
  assert.equal(moments.length, LOOKS_A_PIECE); assert.ok(moments[0] > 10.1 && moments[8] < 12.15 && moments.every((m, i) => !i || Math.abs(m - moments[i - 1] - .25) < 1e-9));
});

test('after the cut the picture still fills the screen and the words find their place again', () => {
  const lines = [{ left: .36, top: .64, right: .64, bottom: .75 }], plain = chooseLook([{ width: 1560, height: 720 }], lines, 'auto', [], true), cut = chooseLook([{ width: 1560, height: 720 }], lines, 'auto', [], true, .136);
  assert.equal(plain.cutTop, undefined); assert.equal(cut.cutTop, .136); assert.equal(cut.fit, 'crop'); assert.equal(cut.pictureShape, undefined);
  const stays = .864 - STATUS_LINE, top = (.64 - .136) / stays, bottom = (.75 - .136) / stays, y = cut.captions!.y;
  assert.ok(y + .016 < top || y - .042 > bottom, `${y}`);
  // The phone app writes its own words below this, and the fight is above it. A line that leaves no room below it has the words right above.
  assert.ok(y > .7 && y <= .845 && plain.captions!.y > .65 && plain.captions!.y <= .845, `${y} ${plain.captions!.y}`);
});
test('the preview, the canvas and FFmpeg cut the same rows away', () => {
  const source = { width: 1600, height: 720 };
  for (const [cut, low] of [[.125, 0], [0, STATUS_LINE], [.125, STATUS_LINE], [.36, .38]]) for (const [fit, shape] of [['crop', undefined], ['blur', .7], ['blur', undefined], ['contain', undefined]] as const) {
    const window = pictureWindow(1080, 1920, source.width, source.height * (1 - cut - low), fit, shape), drawn: number[][] = [], clips: number[][] = [];
    const context = { filter: 'none', fillStyle: '', save() {}, restore() {}, fillRect() {}, beginPath() {}, rect: (...r: number[]) => clips.push(r), clip() {} };
    drawNativeFrame({ draw: (_: unknown, ...r: number[]) => { drawn.push(r); } } as never, context as never, 1080, 1920, source.width, source.height, { fit, cropX: .3, shape, cutTop: cut, cutBottom: low });
    const [x, y, w, h] = drawn[drawn.length - 1];
    // The whole recording keeps its shape, and the first and the last row that stay lie on the edges of the window.
    assert.ok(Math.abs(w / h - source.width / source.height) < 1e-9); assert.ok(Math.abs(y + h * cut - window.y) < 1e-6 && Math.abs(y + h * (1 - low) - window.y - window.height) < 1e-6, fit);
    if (fit !== 'crop') assert.deepEqual(clips[0], [window.x, window.y, window.width, window.height]);
    // object-fit: cover inside the element gives the same rectangle.
    const style = pictureStyle(1080, 1920, source.width, source.height, fit, .3, shape, cut, low), part = (v: string, whole: number) => parseFloat(v) / 100 * whole;
    const box = { x: part(style.left, 1080), y: part(style.top, 1920), w: part(style.width, 1080), h: part(style.height, 1920) }, scale = Math.max(box.w / source.width, box.h / source.height), [px, py] = style.objectPosition.split(' ').map(v => parseFloat(v) / 100);
    assert.ok(Math.abs(box.x + (box.w - source.width * scale) * px - x) < 1e-6 && Math.abs(box.y + (box.h - source.height * scale) * py - y) < 1e-6 && Math.abs(source.width * scale - w) < 1e-6, fit);
    // What is hidden of the element is exactly what lies outside the window.
    const [above, side, below] = pictureClip(1, cut, low).match(/[\d.]+/g)!.map(Number); assert.ok(Math.abs(box.y + box.h * above / 100 - window.y) < 1e-6 && Math.abs(box.y + box.h * (1 - below / 100) - window.y - window.height) < 1e-6); assert.equal(side, 0);
  }
  const cut = .125, settings = { format: 'vertical', resolution: 1080, fps: 30, fit: 'crop', cropX: .5, cutTop: cut } as never;
  assert.match(buildVideoFilter(settings, 60), /setsar=1,crop=iw:2\*trunc\(ih\*0\.875\/2\):0:ih-oh,fps=/);
  assert.match(buildVideoFilter({ ...settings as object, cutBottom: .042 } as never, 60), /crop=iw:2\*trunc\(ih\*0\.833\/2\):0:\(ih-oh\)\*0\.748502\d*,fps=/); assert.match(buildVideoFilter({ ...settings as object, cutTop: undefined, cutBottom: .042 } as never, 60), /crop=iw:2\*trunc\(ih\*0\.958\/2\):0:\(ih-oh\)\*0,fps=/);
  assert.ok(!buildVideoFilter({ ...settings as object, cutTop: undefined } as never, 60).includes('crop=iw:'));
});
test('a push into a cut picture stays inside its window', () => {
  assert.equal(pictureClip(1), ''); assert.ok(pictureClip(1.25).match(/[\d.]+/g)!.every(v => Math.abs(Number(v) - 10) < 1e-9));
  const [above, side, below] = pictureClip(1.25, .2).match(/[\d.]+/g)!.map(Number);
  // The element is scaled around the middle of the window, which is at (1 + cut) / 2 of its height.
  const at = (share: number) => .6 + (share - .6) * 1.25;
  assert.ok(Math.abs(at(above / 100) - .2) < 1e-9 && Math.abs(at(1 - below / 100) - 1) < 1e-9 && Math.abs(side - 10) < 1e-9);
  // Cut at both ends the middle is where the preview puts it.
  const both = pictureClip(1.25, .2, .1).match(/[\d.]+/g)!.map(Number), middle = parseFloat(pictureStyle(1080, 1920, 1600, 720, 'crop', .5, undefined, .2, .1).transformOrigin!.split(' ')[1]) / 100, now = (share: number) => middle + (share - middle) * 1.25;
  assert.ok(Math.abs(middle - .55) < 1e-9 && Math.abs(now(both[0] / 100) - .2) < 1e-9 && Math.abs(now(1 - both[2] / 100) - .9) < 1e-9);
});
test('every reel loses the line with the version and the stripes of health, counted from the lower edge of the game', () => {
  const wide = [{ width: 1600, height: 720 }], lines = [{ left: .4, top: .62, right: .6, bottom: .7 }];
  for (const choice of ['auto', 'fill', 'whole'] as const) { const look = chooseLook(wide, lines, choice, [], true); assert.equal(look.cutBottom, STATUS_LINE, choice); assert.equal(look.cutTop, undefined); assert.equal(look.fit, choice === 'whole' ? 'blur' : 'crop'); assert.ok(look.cutBottom! > .057 && look.cutBottom! < .062, 'the stripes begin 5.7 % above the edge, the ammunition ends at 6.2 %'); }
  // Black bars go with it, and what is left is laid out like any other small recording: over a blurred fill.
  const barred = chooseLook([{ width: 1280, height: 640 }], [{ left: .4, top: .6, right: .6, bottom: .665 }], 'auto', [], true, 0, { top: .098, bottom: .098 });
  assert.equal(barred.cutTop, .098); assert.equal(barred.cutBottom, .146); assert.equal(barred.fit, 'blur');
  const box = pictureWindow(1080, 1920, 1280, 640 * .756, 'blur', barred.pictureShape), top = (box.y + (.6 - .098) / .756 * box.height) / 1920, bottom = (box.y + (.665 - .098) / .756 * box.height) / 1920, y = barred.captions!.y; assert.ok(y + .016 < top || y - .042 > bottom, `${y}`);
  // With 720 lines the game fills the screen even then, and with the row of a name gone as well.
  assert.equal(chooseLook([{ width: 1280, height: 720 }], [], 'auto', [], true, 0, { top: .098, bottom: .098 }).fit, 'crop'); assert.equal(chooseLook([{ width: 1560, height: 720 }], [], 'auto', [], true, .16).fit, 'crop');
  assert.equal(chooseLook([{ width: 1280, height: 720 }], [], 'auto', [], true, .16, { top: .098, bottom: .098 }).cutTop, .16, 'the name stands below the bar');
  // A game in the middle of an upright recording gets its blurred fill instead of the black one.
  const upright = chooseLook([{ width: 720, height: 1560 }], [], 'auto', [], false, 0, { top: .355, bottom: .355 }); assert.equal(upright.fit, 'blur'); assert.ok(upright.pictureShape! > .7 && upright.cutBottom! > .366 && upright.cutBottom! < MAX_CUT);
  // Its shape is chosen as before: this thin strip does not turn a full screen into a window.
  const long = [{ left: .33, top: .62, right: .67, bottom: .7 }]; assert.equal(chooseLook([{ width: 1520, height: 720 }], long).fit, 'crop');
});
test('the editor cuts nothing away by itself', () => {
  assert.equal(DEFAULT_SETTINGS.cutTop, undefined); assert.equal(DEFAULT_SETTINGS.cutBottom, undefined);
  assert.ok(!buildVideoFilter(DEFAULT_SETTINGS, 60).includes('crop=iw:')); assert.equal(pictureClip(1), '');
});
test('the cut is stored with the project, checked, and a slider away', () => {
  const file = new File(['demo'], 'clip.mp4', { lastModified: 123 }), id = sourceKey(file), sources = [{ id, file, url: 'blob:x', name: file.name, duration: 60, width: 1600, height: 720, candidates: [], analyzed: true, audioAvailable: true }];
  const segments = [{ id: 'a', sourceId: id, start: 5, duration: 12, score: 1, reason: 'manual' as const }], settings = { ...DEFAULT_SETTINGS, videoCuts: true, cutTop: .13, cutBottom: .042 };
  const text = serializeProject(sources, segments, settings, null);
  assert.equal(parseProject(text).settings.cutTop, .13); assert.equal(parseProject(text).settings.cutBottom, .042);
  const { cutTop: _cut, cutBottom: _low, ...plain } = settings, bare = parseProject(serializeProject(sources, segments, plain, null)).settings; assert.equal('cutTop' in bare || 'cutBottom' in bare, false);
  for (const cutBottom of [-.1, MAX_CUT + .01, 'much']) { const broken = JSON.parse(text); broken.settings.cutBottom = cutBottom; assert.throws(() => parseProject(JSON.stringify(broken)), /срез снизу/); }
  for (const cutTop of [-.1, MAX_CUT + .01, 'much']) { const broken = JSON.parse(text); broken.settings.cutTop = cutTop; assert.throws(() => parseProject(JSON.stringify(broken)), /срез сверху/); }
  const history = createEditHistory({ segments, settings: plain }); assert.equal(history.push({ segments, settings }), true); assert.equal(history.current().settings.cutTop, .13); assert.equal(history.current().settings.cutBottom, .042); assert.equal(history.undo()!.settings.cutTop, undefined);
  assert.equal(isLivePreviewPatch({ cutTop: .1 }), true); assert.equal(isLivePreviewPatch({ cutBottom: .1 }), true);
  assert.throws(() => validateNativeGeometry(1080, 1920, { fit: 'crop', cropX: .5, cutTop: .5 }), /кадрирование/); assert.throws(() => validateNativeGeometry(1080, 1920, { fit: 'crop', cropX: .5, cutBottom: .5 }), /кадрирование/);
  const request = { sources, segments, music: null, settings }; assert.equal(validateExportRequest(request as never).duration, 12);
  assert.throws(() => validateExportRequest({ ...request, settings: { ...settings, cutTop: .6 } } as never), /Cut top/); assert.throws(() => validateExportRequest({ ...request, settings: { ...settings, cutBottom: .6 } } as never), /Cut bottom/);
});
