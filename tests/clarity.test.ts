import test from 'node:test';
import assert from 'node:assert/strict';
import { brandGeometry, LOGO_Y, parseLogoY } from '../src/branding';
import { ENLARGED, openClarity, partOf, type Clarity } from '../src/clarity';
import { countLight, DEEPEST, DIMMEST, graded, gradeFilter, gradeLut, gradeOf, LIFT, parseGrade, type Grade } from '../src/grade';
import { drawNativeFrame } from '../src/native-video-quality';
import { DEFAULT_SETTINGS, parseProject, serializeProject, sourceKey } from '../src/project';
import { buildClipCommand } from '../src/render';

const flat = (from: number, to: number) => Uint32Array.from({ length: 256 }, (_, i) => i >= from && i <= to ? 100 : 0);
const night: Grade = { black: .03, white: .8, gamma: .7 };

test('a hazy scene gets its black and its white back, a clear one is left alone, a dark one is lifted', () => {
  const hazy = gradeOf(flat(40, 170))!; assert.equal(hazy.black, DEEPEST); assert.equal(hazy.white, DIMMEST); assert.ok(hazy.gamma > .75);
  const clear = gradeOf(flat(0, 255))!; assert.deepEqual({ ...clear, gamma: 0 }, { black: 0, white: 1, gamma: 0 }); assert.ok(clear.gamma > .75); assert.equal(gradeOf(flat(60, 255))!.gamma, 1);
  const dark = gradeOf(flat(4, 60))!; assert.ok(dark.gamma < .75 && dark.gamma >= LIFT);
  // A white wall over a third of the picture is not burnt out.
  const wall = flat(40, 150); for (let i = 225; i < 236; i++) wall[i] = 500;
  assert.ok(gradeOf(wall)!.white > 236 / 255 + .04, `${gradeOf(wall)!.white}`);
  assert.equal(gradeOf(new Uint32Array(256)), undefined);
  for (const grade of [hazy, dark]) assert.deepEqual(parseGrade(grade), grade);
  for (const bad of [null, {}, { ...night, black: .5 }, { ...night, white: NaN }, { ...night, gamma: 2 }, { ...night, gamma: '1' }]) assert.throws(() => parseGrade(bad));
});
test('the plain way keeps the light of the scene: nothing is burnt out, black stays black', () => {
  for (const grade of [{ black: 0, white: 1, gamma: 1 }, { black: .055, white: .8, gamma: 1 }, night, { black: .02, white: .85, gamma: LIFT }, { black: .04, white: .95, gamma: .85 }]) {
    const [bright, contrast] = [...gradeFilter(grade).matchAll(/\(([\d.]+)\)/g)].map(m => Number(m[1])), css = (v: number) => Math.min(1, Math.max(0, (Math.min(1, v * bright) - .5) * contrast + .5));
    assert.equal(css(0), 0); for (let v = 0; v <= 1; v += .05) assert.ok(Math.abs(css(v) - graded(grade, v)) < .12, `${JSON.stringify(grade)} ${v}: ${css(v)} ${graded(grade, v)}`);
  }
});
test('light is counted by the weights of HD video', () => {
  const counts = new Uint32Array(256); countLight(Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255]), counts);
  assert.deepEqual([...counts].flatMap((n, i) => n ? [i] : []), [0, 182, 255]);
});
test('the points that are taken cover the window, stay inside the recording and keep one size while the picture moves', () => {
  const sizes = new Set<string>();
  for (let step = 0; step <= 20; step++) {
    // 1600x720 with a row cut away at both ends fills 1080x1920; the window moves over it.
    const h = 1920 / .8, w = h * 1600 / 720, place = { x: -(w - 1080) * step / 20, y: -h * .13, width: w, height: h }, part = partOf(1600, 720, place, { x: 0, y: 0, width: 1080, height: 1920 });
    assert.ok(part.x >= 0 && part.y >= 0 && part.x + part.width <= 1600 && part.y + part.height <= 720);
    assert.deepEqual(part.to, { x: 0, y: 0, width: 1080, height: 1920 });
    // The seen part lies where the plain way would draw it.
    assert.ok(Math.abs((part.x + part.from.x) * w / 1600 + place.x) < 1e-6 && Math.abs((part.y + part.from.y) * h / 720 + place.y) < 1e-6);
    assert.ok(Math.abs(part.from.width - 1080 * 1600 / w) < 1e-6 && Math.abs(part.from.height - 576) < 1e-6);
    sizes.add(`${part.width}x${part.height}`);
  }
  assert.equal(sizes.size, 1);
  const band = partOf(1280, 720, { x: -100, y: 411.6, width: 1280, height: 1080.5 }, { x: 0, y: 411.6, width: 1080, height: 1080.5 }); assert.deepEqual(band.to, { x: 0, y: 411, width: 1080, height: 1082 });
});
test('without WebGL2 nothing is opened and the picture is drawn in the plain way, with the light as a filter', () => {
  assert.equal(openClarity(), null);
  const world = (clarity: Clarity | null, grade?: Grade, width = 1600) => {
    const drawn: { filter: string; at: number[] }[] = [], context = { filter: 'none', fillStyle: '', save() {}, restore() {}, fillRect() {}, beginPath() {}, rect() {}, clip() {} };
    drawNativeFrame({ draw: (_: unknown, ...at: number[]) => { drawn.push({ filter: context.filter, at }); } } as never, context as never, 1080, 1920, width, width * .45, { fit: 'crop', cropX: .5, cutTop: .1, cutBottom: .059 }, 1, { clarity, grade });
    return drawn;
  };
  const plain = world(null); assert.equal(plain.length, 1); assert.equal(plain[0].filter, 'none');
  const asked: number[][] = [], card = (works: boolean): Clarity => ({ draw: (_s, _c, w, h, place, window) => { asked.push([w, h, place.x, place.y, place.width, place.height, window.x, window.y, window.width, window.height]); return works; }, dispose() {} });
  assert.equal(world(card(true), night).length, 0, 'the card has drawn it');
  assert.deepEqual(asked[0].slice(0, 2), [1600, 720]); assert.deepEqual(asked[0].slice(2, 6), plain[0].at, 'at the same place'); assert.deepEqual(asked[0].slice(6), [0, 0, 1080, 1920]);
  // A lost card costs nothing but the sharpness.
  const lost = world(card(false), night); assert.deepEqual(lost.map(d => d.at), plain.map(d => d.at)); assert.equal(lost[0].filter, gradeFilter(night));
  asked.length = 0; world(card(true), night, 6000); assert.equal(asked.length, 0, 'a picture that is not enlarged keeps its own points'); assert.ok(ENLARGED > 1);
});
test('the light of a scene and the height of the mark are saved with the project and reach FFmpeg', () => {
  const source = { id: 'one', file: new File(['a'], 'a.mp4', { lastModified: 1 }), url: '', name: 'a.mp4', duration: 30, width: 1600, height: 720, candidates: [], analyzed: true, audioAvailable: true };
  const settings = { ...DEFAULT_SETTINGS, videoCuts: true, logoOpacity: .45, logoY: .85 }, segments = [{ id: 'a', sourceId: 'one', start: 1, duration: 3, score: 1, reason: 'manual' as const, grade: night }];
  const text = serializeProject([source], segments, settings, ''), again = parseProject(text); assert.equal(again.settings.logoY, .85); assert.deepEqual(again.segments[0].grade, night); assert.ok(sourceKey(source));
  for (const spoil of [(p: any) => p.settings.logoY = 3, (p: any) => p.segments[0].grade = { black: 0 }]) { const copy = JSON.parse(text); spoil(copy); assert.throws(() => parseProject(JSON.stringify(copy))); }
  const command = (grade?: Grade, logoY?: number) => buildClipCommand({ inputPath: '/in.mp4', outputPath: 'out.mp4', settings: { ...settings, logoY }, segment: { ...segments[0], grade }, frames: 90, hasAudio: true, logoPath: 'logo.png' } as never).join(' ');
  assert.ok(command(night, .85).includes(gradeLut(night))); assert.ok(!command(undefined).includes('lutyuv'));
  const box = (y?: number) => brandGeometry(1080, 1920, y); assert.equal(box().y, box(LOGO_Y).y); assert.ok(box(.85).y > box().y && box(.85).x === box().x);
  assert.equal(brandGeometry(1920, 1080, .3).y, brandGeometry(1920, 1080).y, 'a wide video keeps its corner');
  for (const bad of [0, 1, NaN, '.8', null]) assert.throws(() => parseLogoY(bad));
});
