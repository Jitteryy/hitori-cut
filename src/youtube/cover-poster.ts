import { HEAVY, HEIGHT, WIDTH, type Context, type Make } from './cover-art';
import { heroOf, hills, MAX_BYTES, mended, sheet, stretch, type Scene } from './cover';
import { backSprite, enemySprite, ranks, type Dress, type Pose, type Sprite } from './cover-figures';
import { clamp, dice, distance, grade, mix, smooth } from './cover-pixels';
import { again, coverWords, form, killsText, WORTH, type CoverFacts, type CoverWords } from './cover-words';
import { aboutOf, coversFor } from './titles';

/**
 * Posters: thumbnails that are drawn, not photographed. The place, the enemies, the light and the letters come from code, only the player
 * is cut out of the recording. So a dull recording of 720 lines gives a picture as clear as one of a studio.
 *
 *   number  a giant number of eliminations, the player in front of it, enemies come out of a tunnel
 *   split   one wall twice: «без чита» grey, «с читом» with the enemies behind it glowing
 *   crowd   the player against a crowd under a burning sky
 *   board   as many targets as there were eliminations in a row, all crossed out
 *   aim     an enemy behind a wall in a huge crosshair
 */
export type PosterName = 'number' | 'split' | 'crowd' | 'board' | 'aim';
export type Poster = { name: PosterName; words: CoverWords };
type Three = readonly [number, number, number];
type Stops = readonly (readonly [number, string])[];
type Tint = { deep: string; mid: string; light: Three; hot: Three; rim: string; glow: string; other: string; face: Stops; side: readonly [Three, Three]; haze: Three };

const rgb = (c: readonly number[], a = 1): string => `rgba(${c.map(v => Math.round(v)).join()},${a})`;
const parts = (hex: string): number[] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const GOLD: Stops = [[0, '#fffbd2'], [.3, '#ffe94a'], [.6, '#ffb700'], [1, '#ff6a00']], STEEL: Stops = [[0, '#ffffff'], [.5, '#ffffff'], [1, '#c2cde2']], ACID: Stops = [[0, '#f4ffd0'], [.35, '#c8ff2e'], [1, '#3fbf00']];
const TINTS: Record<'fire' | 'ice' | 'toxic' | 'violet', Tint> = {
  fire: { deep: '#120308', mid: '#5a0a10', light: [255, 214, 140], hot: [255, 84, 20], rim: '#ffd23a', glow: 'rgba(255,170,20,.95)', other: '#ff5a1e', face: GOLD, side: [[40, 6, 4], [176, 34, 6]], haze: [70, 12, 8] },
  ice: { deep: '#030a1c', mid: '#0a2c66', light: [190, 240, 255], hot: [40, 150, 255], rim: '#5cf0ff', glow: 'rgba(40,215,255,.95)', other: '#4a7dff', face: GOLD, side: [[60, 20, 0], [190, 84, 0]], haze: [8, 30, 70] },
  toxic: { deep: '#04100a', mid: '#0d4a2c', light: [226, 255, 176], hot: [70, 230, 90], rim: '#d2ff3c', glow: 'rgba(170,255,40,.9)', other: '#26d977', face: ACID, side: [[6, 40, 10], [20, 116, 24]], haze: [8, 60, 30] },
  violet: { deep: '#0b0318', mid: '#3a0f70', light: [255, 206, 255], hot: [186, 56, 255], rim: '#ff7bf2', glow: 'rgba(235,70,255,.95)', other: '#7a5bff', face: GOLD, side: [[60, 14, 0], [204, 80, 0]], haze: [44, 10, 78] },
};

/* ---------- which posters ---------- */

/** More targets than this have no room. */
export const MOST_TARGETS = 10;
/** What can honestly be drawn for this video, the best first. A boast is taken from the texts that say nothing that would have to be true. */
export function postersFor(facts: CoverFacts, texts: readonly CoverWords[], seed: number): Poster[] {
  const next = dice(seed + 902), whole = (n: number | undefined, least: number) => n !== undefined && Number.isFinite(n) && n >= least ? Math.floor(n) : 0, kills = whole(facts.kills, WORTH.kills), streak = Math.min(whole(facts.streak, WORTH.streak), kills || Infinity);
  // At most four words, and none of them long: these stand large over a crowd.
  const boasts = texts.filter(({ top, bottom }) => !/\d|СТЕН|ВИЖУ|СПРЯТ|КАТК|ОДИН|СОЛО/.test(top + bottom) && `${top} ${bottom}`.split(' ').length <= 4 && top.length <= 12 && bottom.length <= 12), boast = (i: number): CoverWords => boasts[i] ?? [{ top: 'УНИЖАЮ', bottom: 'С ЧИТАМИ' }, { top: 'ПОЩАДЫ', bottom: 'НЕ БУДЕТ' }][i % 2];
  const out: Poster[] = [], rest: Poster[] = [{ name: 'crowd', words: facts.solo ? { top: 'ОДИН', bottom: 'ПРОТИВ ВСЕХ' } : boast(0) }];
  if (kills) out.push({ name: 'number', words: { top: String(kills), bottom: facts.whole ? 'ЗА КАТКУ' : `${form(kills, 'КИЛЛ', 'КИЛЛА', 'КИЛЛОВ')} С ЧИТАМИ` } });
  if (facts.sight) out.push({ name: 'split', words: { top: 'БЕЗ ЧИТА', bottom: 'С ЧИТОМ' } });
  if (streak && streak <= MOST_TARGETS) rest.push({ name: 'board', words: { top: `МИНУС ${streak}`, bottom: 'ПОДРЯД' } });
  // A long row of eliminations is news, a short one waits behind the crowd.
  if (rest[1] && (streak >= 5 || next() < .5)) rest.reverse();
  // Enemies behind a wall are only drawn where the cheat shows them.
  if (facts.sight) rest.push({ name: 'aim', words: next() < .5 ? { top: 'ВИЖУ ВСЕХ', bottom: 'СКВОЗЬ СТЕНЫ' } : { top: 'ОТ ЧИТОВ', bottom: 'НЕ СПРЯТАТЬСЯ' } });
  return facts.turn === undefined ? [...out, ...rest] : inTurn([...out, ...rest], boasts, facts, kills, streak);
}

const pairs = (text: string): CoverWords[] => text.split('; ').map(p => { const [top, bottom] = p.split(' | '); return { top, bottom }; });
/**
 * The posters of the video with this number: another kind in front than beside it, and other words when the same kind comes round again. The kinds
 * take turns (`coversFor`); what a video may lack, a long row, stands between two that are always there. A poster that tells what the title tells waits at the end.
 */
function inTurn(list: readonly Poster[], boasts: readonly CoverWords[], { turn = 0, sight, whole, title = '' }: CoverFacts, kills: number, streak: number): Poster[] {
  const kinds = coversFor(sight), names = kinds.map(c => c.name), about = aboutOf(title), told = (name: PosterName) => Number(kinds.some(c => c.name === name && about && c.says.includes(about))), place = Math.floor(turn) % names.length, round = Math.floor(turn / names.length), has = (name: PosterName) => list.some(p => p.name === name), of = form(kills, 'КИЛЛ', 'КИЛЛА', 'КИЛЛОВ'), brags = [...boasts].sort((a, b) => a.top + a.bottom < b.top + b.bottom ? -1 : 1);
  const texts: Record<PosterName, readonly CoverWords[]> = {
    number: [whole ? 'ЗА КАТКУ' : `${of} С ЧИТАМИ`, `${of} БЕЗ СТЫДА`, `${of} И МАЛО`].map(bottom => ({ top: String(kills), bottom })),
    board: [{ top: `МИНУС ${streak}`, bottom: 'ПОДРЯД' }, { top: killsText(streak), bottom: 'ПО СПИСКУ' }, { top: `СНЯЛ ${streak}`, bottom: 'И МАЛО' }],
    split: pairs('БЕЗ ЧИТА | С ЧИТОМ; ТЫ ВИДИШЬ | Я ВИЖУ; У ТЕБЯ | У МЕНЯ'), aim: pairs('ВИЖУ ВСЕХ | СКВОЗЬ СТЕНЫ; ОТ ЧИТОВ | НЕ СПРЯТАТЬСЯ; СТЕНЫ | НЕ ПОМОГУТ; Я ЗНАЮ, | ГДЕ ТЫ'),
    crowd: brags.length ? brags.map((_, i) => brags[i * 7 % brags.length]) : list.filter(p => p.name === 'crowd').map(p => p.words),
  };
  // Without a long row the crowd stands in for it, and beside a title that boasts the enemies behind the wall.
  const first: PosterName[] = has(names[place]) ? [names[place]] : ['crowd', 'aim'], order = [...first, ...names.map((_, i) => names[(place + 1 + i) % names.length])].filter((n, i, all) => has(n) && all.indexOf(n) === i).sort((a, b) => told(a) - told(b));
  return order.map((name, i) => { const words = texts[name], from = (name === 'crowd' ? turn : round + (i ? 1 : 0)) % words.length, all = words.map((_, k) => words[(from + k) % words.length]); return { name, words: all.find(w => again(w, title) < 2 && !(about === 'sight' && /ЗНАЮ|УКРЫТ|ЛАДОНИ/.test(w.top + w.bottom))) ?? all[0] }; });
}

/* ---------- letters ---------- */

const LEAN = .16, CAP = .71;
export type Line = { text: string; /** Left edge and baseline before the turn. */ x: number; y: number; /** Height of the capitals. */ tall: number; /** The widest it may be. */ width: number; face: Stops; side: readonly [Three, Three]; /** How far the letters stand out, as a share of their height, and how much of that to the right. */ deep?: number; way?: number; turn?: number; light?: number };
export type Room = { x: number; y: number; width: number; height: number };
/** Letters like cast metal: a black edge, a long lit side, a face with a bevelled edge and worn paint. Gives back what it covers. */
export function drawSolid(ctx: Context, make: Make, line: Line, seed: number): Room {
  const { text, tall, face, side, deep = .16, way = .45, turn = -4, light = .3 } = line, size = tall / CAP, next = dice(seed), type = `900 ${size}px ${HEAVY}`; ctx.save(); ctx.font = type;
  const wide = ctx.measureText(text).width, narrow = clamp((line.width - tall * LEAN) / wide, .62, .92), k = Math.min(1, (line.width - tall * LEAN) / (wide * narrow)), long = wide * narrow * k + tall * LEAN * k;
  const put = (to: Context, dx: number, dy: number, draw: (t: Context) => void) => { to.save(); to.translate(line.x + long / 2, line.y - tall / 2); to.rotate(turn * Math.PI / 180); to.translate(-long / 2 + dx, tall * k / 2 + dy); to.transform(narrow * k, 0, -LEAN * k, k, 0, 0); to.font = type; to.textBaseline = 'alphabetic'; to.textAlign = 'left'; to.lineJoin = 'round'; to.miterLimit = 2; draw(to); to.restore(); };
  const reach = tall * deep, steps = Math.ceil(reach / 1.6), edge = Math.max(9, tall * .13), dark = '#050204', print = (c: Context) => c.fillText(text, 0, 0);
  for (let i = steps; i >= 0; i -= 3) put(ctx, reach * way * i / steps, reach * i / steps, c => { if (i === steps) { c.shadowColor = 'rgba(0,0,0,.85)'; c.shadowBlur = tall * .22; c.shadowOffsetY = tall * .06; } c.strokeStyle = dark; c.lineWidth = edge; c.strokeText(text, 0, 0); });
  put(ctx, 0, 0, c => { c.strokeStyle = dark; c.lineWidth = edge; c.strokeText(text, 0, 0); });
  for (let i = steps; i > 0; i--) { const t = i / steps, colour = side[0].map((v, q) => mix(side[1][q], v, t ** .7)); put(ctx, reach * way * t, reach * t, c => { c.fillStyle = c.strokeStyle = rgb(colour); c.lineWidth = tall * .012; print(c); c.strokeText(text, 0, 0); }); }
  // The lower right edge lies in shadow, the upper left one is lit, the face lies between them.
  const own = sheet(make, WIDTH, HEIGHT), plate = sheet(make, WIDTH, HEIGHT), bevel = clamp(tall * .022, 1.6, 7), white = (c: Context) => { c.fillStyle = '#fff'; print(c); };
  put(own, 0, 0, c => { c.fillStyle = rgb(side[1].map(v => v * .85 + 20)); print(c); }); own.globalCompositeOperation = 'source-atop'; put(own, -bevel * .8, -bevel, white);
  put(plate, 0, 0, c => { const g = c.createLinearGradient(0, -tall, 0, tall * .02); for (const [at, colour] of face) g.addColorStop(at, colour); c.fillStyle = g; print(c); }); plate.globalCompositeOperation = 'destination-in'; put(plate, -bevel * .8, -bevel, white); put(plate, bevel * .8, bevel, white); own.drawImage(plate.canvas, 0, 0);
  // Dots of cheap print, a band of light and scratches: a large plain face looks empty.
  put(own, 0, 0, c => {
    const step = Math.max(5, tall / 24); c.fillStyle = rgb(side[1], .34); for (let j = 0; j < 11; j++) for (let i = -4; i * step < wide + step * 4; i++) { c.beginPath(); c.arc((i + j % 2 / 2) * step, -j * step * .86, step * .46 * (1 - j / 11), 0, 7); c.fill(); }
    const g = c.createLinearGradient(0, -tall, wide * .5, 0); for (const [at, a] of [[0, 0], [.46, 0], [.47, light], [.6, light * .3], [.61, 0], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`); c.fillStyle = g; c.fillRect(-tall, -tall * 1.2, wide + tall * 2, tall * 1.4);
    for (let i = 0; i < 30; i++) { const a = next() * wide, b = -tall * next(), l = tall * (.08 + next() * .4); c.strokeStyle = next() < .6 ? rgb(side[0], .28) : 'rgba(255,255,255,.4)'; c.lineWidth = .8 + next() * 2; c.beginPath(); c.moveTo(a, b); c.lineTo(a + l, b - l * .5); c.stroke(); }
  });
  ctx.drawImage(own.canvas, 0, 0); ctx.restore(); return { x: line.x, y: line.y - tall * k, width: long, height: tall * k };
}

/* ---------- places and light ---------- */

/** A soft light. */
function lamp(ctx: Context, x: number, y: number, r: number, colour: Three, a: number): void { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgb(colour, a)); g.addColorStop(.35, rgb(colour, a * .42)); g.addColorStop(1, rgb(colour, 0)); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore(); }
/** Beams that fan out from a point. */
function beams(ctx: Context, x: number, y: number, count: number, colour: Three, a: number, next: () => number, reach = 1500): void {
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(x, y); const turn = next() * 6;
  for (let i = 0; i < count; i++) { const at = turn + (i + next() * .6) / count * Math.PI * 2, wide = (.25 + next() * .55) * Math.PI / count, g = ctx.createRadialGradient(0, 0, 20, 0, 0, reach); g.addColorStop(0, rgb(colour, a * (.5 + next() * .5))); g.addColorStop(1, rgb(colour, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(at - wide) * reach, Math.sin(at - wide) * reach); ctx.lineTo(Math.cos(at + wide) * reach, Math.sin(at + wide) * reach); ctx.fill(); }
  ctx.restore();
}
/** Smoke: hills of three sizes, drawn small and stretched. `where` says how thick it is, 0..1. */
function smoke(ctx: Context, make: Make, colour: Three, seed: number, where: (x: number, y: number) => number, light = false): void {
  const w = 320, h = 180, small = sheet(make, w, h), pixels = small.getImageData(0, 0, w, h), a = hills(w, h, 62, seed), b = hills(w, h, 24, seed + 1), c = hills(w, h, 9, seed + 2);
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p += 4) { const v = a(x, y) * .55 + b(x, y) * .3 + c(x, y) * .15, shade = .72 + b(x, y + 4) * .5; for (let q = 0; q < 3; q++) pixels.data[p + q] = colour[q] * shade; pixels.data[p + 3] = clamp(smooth(.36, .74, v) * where((x + .5) / w, (y + .5) / h)) * 255; }
  small.putImageData(pixels, 0, 0); ctx.save(); if (light) ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(small.canvas, 0, 0, WIDTH, HEIGHT); ctx.restore();
}
/** A metro tunnel that runs to a light: rings of tubing, seams between them, sleepers and rails. */
function tunnel(ctx: Context, tint: Tint, vx: number, vy: number, next: () => number): void {
  ctx.fillStyle = tint.deep; ctx.fillRect(0, 0, WIDTH, HEIGHT); const rings = 15, deep = parts(tint.deep), ring = (r: number) => { ctx.beginPath(); ctx.ellipse(vx, vy, r * 1.12, r, 0, 0, Math.PI * 2); };
  const dark = (t: number, more = 0): string => rgb(deep.map((v, q) => mix(v * .8, tint.hot[q] * .62 + tint.light[q] * .2, clamp(t ** 1.9 + more))));
  for (let i = 0; i < rings; i++) {
    const r = 1150 * .84 ** i, t = i / rings, g = ctx.createRadialGradient(vx, vy, r * .8, vx, vy, r * 1.12); g.addColorStop(0, dark(t, .14)); g.addColorStop(.75, dark(t, .02)); g.addColorStop(1, dark(t, -.02)); ring(r); ctx.fillStyle = g; ctx.fill();
    // Seams along the tunnel, broken from ring to ring.
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = Math.max(1, r * .012); for (let k = 0; k < 16; k++) { const a = (k + (i % 2) / 2) / 16 * Math.PI * 2, c = Math.cos(a) * 1.12, s = Math.sin(a); ctx.beginPath(); ctx.moveTo(vx + c * r, vy + s * r); ctx.lineTo(vx + c * r * .84, vy + s * r * .84); ctx.stroke(); }
    ring(r * .985); ctx.strokeStyle = 'rgba(0,0,0,.62)'; ctx.lineWidth = Math.max(1.5, r * .03); ctx.stroke(); ring(r * .955); ctx.strokeStyle = rgb(tint.hot, .1 + t * .5); ctx.lineWidth = Math.max(1, r * .009); ctx.stroke();
  }
  const floor = ctx.createLinearGradient(0, vy + 40, 0, HEIGHT); floor.addColorStop(0, rgb(tint.hot, .55)); floor.addColorStop(.25, 'rgba(10,6,8,.86)'); floor.addColorStop(1, 'rgba(4,3,5,.95)'); ctx.fillStyle = floor; ctx.beginPath(); ctx.moveTo(vx - 26, vy + 42); ctx.lineTo(vx + 26, vy + 42); ctx.lineTo(vx + 1000, HEIGHT + 40); ctx.lineTo(vx - 1000, HEIGHT + 40); ctx.fill();
  for (let i = 0; i < 13; i++) { const d = .8 ** i, y = vy + 40 + (HEIGHT - vy) * d, w = 560 * d; ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(vx - w, y, w * 2, 26 * d); ctx.fillStyle = rgb(tint.hot, .3); ctx.fillRect(vx - w, y, w * 2, 3 * d); }
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(vx + s * 9, vy + 40); ctx.lineTo(vx + s * 12, vy + 40); ctx.lineTo(vx + s * 420, HEIGHT + 30); ctx.lineTo(vx + s * 372, HEIGHT + 30); ctx.closePath(); const g = ctx.createLinearGradient(0, vy + 40, 0, HEIGHT); g.addColorStop(0, rgb(tint.light)); g.addColorStop(.4, rgb(tint.hot, .85)); g.addColorStop(1, rgb(tint.hot, .3)); ctx.fillStyle = g; ctx.fill(); }
  lamp(ctx, vx, vy, 620, tint.hot, .85); lamp(ctx, vx, vy, 230, tint.light, 1); lamp(ctx, vx, vy, 90, [255, 255, 255], 1); beams(ctx, vx, vy, 22, tint.light, .22, next);
}
/** A wall of old bricks with holes of bullets. `xray`: the same wall as the cheat shows it, a blue drawing one looks through. */
function wall(ctx: Context, xray: boolean, seed: number): void {
  const next = dice(seed), h = 48, w = 112, end = 566; ctx.fillStyle = xray ? '#04122e' : '#1b1a1c'; ctx.fillRect(0, 0, WIDTH, HEIGHT); if (xray) lamp(ctx, 900, 330, 620, [10, 90, 220], .75);
  for (let j = 0; j * h < end; j++) for (let i = -1; i * w < WIDTH + w; i++) {
    const x = (i + (j % 2 ? .5 : 0)) * w, y = j * h, v = next(), light = 1.15 - y / 900;
    if (xray) { ctx.strokeStyle = `rgba(90,200,255,${.2 + v * .22})`; ctx.lineWidth = 2; ctx.strokeRect(x + 3, y + 3, w - 6, h - 6); if (v > .8) { ctx.fillStyle = 'rgba(60,160,255,.1)'; ctx.fillRect(x + 3, y + 3, w - 6, h - 6); } continue; }
    const c = (52 + v * 42) * light; ctx.fillStyle = rgb([c * 1.04, c * .98, c * .95]); ctx.fillRect(x + 2.5, y + 2.5, w - 5, h - 5); ctx.fillStyle = `rgba(255,255,255,${.1 * light})`; ctx.fillRect(x + 2.5, y + 2.5, w - 5, 3.5); ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(x + 2.5, y + h - 8, w - 5, 5.5);
    for (let k = 0; k < 5; k++) { ctx.fillStyle = next() < .5 ? 'rgba(0,0,0,.22)' : 'rgba(255,255,255,.08)'; ctx.fillRect(x + 4 + next() * (w - 30), y + 5 + next() * (h - 16), 4 + next() * 22, 1.5 + next() * 4); }
  }
  if (!xray) for (let i = 0; i < 15; i++) { const x = next() * WIDTH, y = 60 + next() * 480, r = 5 + next() * 9; ctx.fillStyle = 'rgba(190,184,176,.5)'; ctx.beginPath(); for (let k = 0; k < 9; k++) { const a = k / 9 * 6.283, q = r * (1.2 + next() * 1.2); ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } ctx.fill(); ctx.fillStyle = '#070607'; ctx.beginPath(); ctx.arc(x, y, r * .8, 0, 7); ctx.fill(); }
  const g = ctx.createLinearGradient(0, end, 0, HEIGHT); g.addColorStop(0, xray ? '#0b3d86' : '#2f2d2f'); g.addColorStop(.1, xray ? '#062048' : '#171618'); g.addColorStop(1, '#050507'); ctx.fillStyle = g; ctx.fillRect(0, end, WIDTH, HEIGHT - end);
  if (xray) { ctx.strokeStyle = 'rgba(90,200,255,.5)'; ctx.lineWidth = 2; for (let i = -12; i <= 12; i++) { ctx.beginPath(); ctx.moveTo(900 + i * 70, end); ctx.lineTo(900 + i * 190, HEIGHT); ctx.stroke(); } for (const y of [end, 592, 634, 698]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WIDTH, y); ctx.stroke(); } }
}
/** A burning evening over ruins. */
function evening(ctx: Context, tint: Tint, sun: { x: number; y: number }, next: () => number): void {
  const g = ctx.createLinearGradient(0, 0, 0, 560); g.addColorStop(0, tint.deep); g.addColorStop(.42, tint.mid); g.addColorStop(.8, rgb(tint.hot)); g.addColorStop(1, rgb(tint.light)); ctx.fillStyle = g; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  beams(ctx, sun.x, sun.y, 17, tint.light, .3, next); lamp(ctx, sun.x, sun.y, 640, tint.hot, .8); lamp(ctx, sun.x, sun.y, 260, tint.light, 1); ctx.fillStyle = 'rgb(255,252,230)'; ctx.beginPath(); ctx.arc(sun.x, sun.y, 78, 0, 7); ctx.fill();
  for (const [far, base, tall] of [[.5, 500, 210], [.16, 520, 150]] as const) {
    ctx.fillStyle = rgb(tint.hot.map(v => mix(12, v, far))); ctx.beginPath(); ctx.moveTo(-10, HEIGHT);
    for (let x = -10; x < WIDTH + 40;) { const w = 34 + next() * 96, away = Math.min(1, Math.abs(x + w / 2 - sun.x) / 420), h = tall * (.18 + next() * .82) * (.35 + away * .65); ctx.lineTo(x, base - h); for (let k = 1; k < 4; k++) ctx.lineTo(x + w * k / 4, base - h * (.82 + next() * .3)); ctx.lineTo(x + w, base - h * .6); x += w + next() * 16; }
    ctx.lineTo(WIDTH + 60, HEIGHT); ctx.fill();
  }
  const ground = ctx.createLinearGradient(0, 480, 0, HEIGHT); ground.addColorStop(0, rgb(tint.hot, .75)); ground.addColorStop(.3, tint.mid); ground.addColorStop(1, tint.deep); ctx.fillStyle = ground; ctx.fillRect(0, 500, WIDTH, HEIGHT - 500);
}
/** Rays and dots of a comic. */
function burst(ctx: Context, tint: Tint, x: number, y: number): void {
  const g = ctx.createRadialGradient(x, y, 30, x, y, 1000); g.addColorStop(0, rgb(tint.light)); g.addColorStop(.28, rgb(tint.hot)); g.addColorStop(.75, tint.mid); g.addColorStop(1, tint.deep); ctx.fillStyle = g; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = 'rgba(0,0,0,.2)'; for (let i = 0; i < 22; i++) { const a = i / 22 * 6.2832; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 1600, Math.sin(a) * 1600); ctx.lineTo(Math.cos(a + .14) * 1600, Math.sin(a + .14) * 1600); ctx.fill(); } ctx.restore();
  ctx.fillStyle = 'rgba(10,0,4,.5)'; for (let j = 0; j < 52; j++) for (let i = 0; i < 92; i++) { const px = (i + j % 2 / 2) * 14, py = j * 14, r = 7.4 * smooth(260, 900, Math.hypot(px - x, py - y)); if (r > .6) { ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill(); } }
}
/** What flies close to the lens: splinters, sharp sparks, glowing dust out of focus. `free` keeps the letters clean. */
function dust(ctx: Context, colour: Three, seed: number, free: (x: number, y: number) => boolean, much = 1): void {
  const next = dice(seed); ctx.save();
  for (let i = 0; i < 13 * much; i++) { const x = next() * WIDTH, y = HEIGHT * (.15 + next() * .85), r = 5 + next() ** 2 * 15; if (!free(x, y)) continue; ctx.save(); ctx.translate(x, y); ctx.rotate(next() * 6); ctx.fillStyle = 'rgba(8,5,7,.9)'; ctx.beginPath(); ctx.moveTo(-r, -r * .2); ctx.lineTo(r * .2, -r * .6); ctx.lineTo(r, r * .1); ctx.lineTo(-r * .1, r * .5); ctx.fill(); ctx.fillStyle = rgb(colour, .75); ctx.beginPath(); ctx.moveTo(-r, -r * .2); ctx.lineTo(r * .2, -r * .6); ctx.lineTo(r * .1, -r * .4); ctx.fill(); ctx.restore(); }
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 46 * much; i++) { const x = next() * WIDTH, y = HEIGHT * (1 - next() ** 1.5), r = 1 + next() ** 3 * 3, long = r * (1.4 + next() * 3.4), a = .5 + next() * .5; if (!free(x, y)) continue; lamp(ctx, x, y, r * 7, colour, a * .5); ctx.save(); ctx.translate(x, y); ctx.rotate(-1.1 + (next() - .5) * 1.4); ctx.fillStyle = rgb(colour.map(v => mix(v, 255, .5)), a); ctx.beginPath(); ctx.ellipse(0, 0, long, r * .6, 0, 0, 7); ctx.fill(); ctx.restore(); }
  for (let i = 0; i < 9 * much; i++) { const side = next() < .5, x = side ? next() * 260 : WIDTH - next() * 260, y = HEIGHT * next(), r = 18 + next() * 38; if (!free(x, y)) continue; const g = ctx.createRadialGradient(x, y, r * .2, x, y, r); g.addColorStop(0, rgb(colour, .26)); g.addColorStop(.8, rgb(colour, .2)); g.addColorStop(1, rgb(colour, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  ctx.restore();
}

/* ---------- the player ---------- */

type Player = { canvas: OffscreenCanvas; width: number; height: number; /** From the recording, or drawn. */ real: boolean };
/** Nobody could be cut out: a soldier from the drawing board, down to the hips. */
function drawnPlayer(make: Make, tall: number, tint: Tint): Player {
  const k = tall / 135, { canvas, x, y } = backSprite(make, k * 200, { left: tint.rim, right: tint.other, top: '#6b5f52', low: '#0c0a0d', eyes: '#000', edge: 1.6 }), ctx = sheet(make, Math.round(Math.min(k * 130, WIDTH)), Math.round(tall)); ctx.drawImage(canvas, ctx.canvas.width / 2 - x - 8 * k, 203 * k - y); return { canvas: ctx.canvas, width: ctx.canvas.width, height: ctx.canvas.height, real: false };
}
const lumaOf3 = (d: Uint8ClampedArray, p: number): number => (d[p] * .3 + d[p + 1] * .59 + d[p + 2] * .11) / 255;
/** The player on a sheet of his own, at most `tall` high and `wide` wide, graded, with light on his edges. */
function playerOf(make: Make, scene: Scene | undefined, tall: number, wide: number, tint: Tint, seed: number): Player {
  const figure = scene ? heroOf(scene) : null, from = scene?.hero?.from ?? scene;
  if (!figure || typeof figure === 'string' || !from) return drawnPlayer(make, tall, tint);
  const unit = figure.box.width / figure.width, fw = (figure.right - figure.left) * unit, fh = (figure.bottom - figure.top) * unit, scale = Math.min(tall / fh, wide / fw, 3.3 * 720 / from.height), k = unit * scale, w = clamp(Math.ceil(fw * scale) + 8, 40, WIDTH), h = clamp(Math.ceil(fh * scale) + 4, 40, HEIGHT), box = { x: 4 - figure.left * k, y: 4 - figure.top * k, width: figure.box.width * scale, height: figure.box.height * scale };
  const ctx = sheet(make, w, h), clean = mended(make, from, figure.box); ctx.drawImage(clean.canvas, 0, 0, clean.canvas.width, clean.canvas.height, box.x, box.y, box.width, box.height);
  const shape = stretch(figure.alpha, figure.width, figure.height, box), own = new Float32Array(w * h), person = ctx.getImageData(0, 0, w, h), { data } = person; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) own[y * w + x] = shape[y * WIDTH + x];
  let bright = 0, white = 0, all = 0; for (let i = 0; i < own.length; i += 5) if (own[i] > .5) { const v = lumaOf3(data, i * 4); bright += v; if (v > .95) white++; all++; }
  // Some cheats paint the players plain white: there is nothing to see on him.
  if (white > all * .45) return drawnPlayer(make, tall, tint); const pale = smooth(.5, .72, bright / Math.max(1, all));
  grade(person, { strength: 1.25 - pale * .75, saturation: 1.5, fine: 1.5, clarity: 1.1 - pale * .5, dark: [0, .005, .05], light: [.05, .03, -.02], middle: .33, passes: scale > 1.8 ? 3 : 2 }, own);
  // A white suit under the light of a poster would be a hole in the picture: a bright player is darkened until his folds are seen.
  let sum = 0, seen = 0; for (let i = 0; i < own.length; i += 5) if (own[i] > .5) { sum += lumaOf3(data, i * 4); seen++; } const mean = seen ? sum / seen : 0; if (mean > .44) { const power = Math.log(.36) / Math.log(Math.min(.97, mean)); for (let p = 0; p < data.length; p++) if (p % 4 < 3) data[p] = (data[p] / 255) ** power * 255; }
  const deep = distance(i => own[i] < .5, w, h, 60), last = w * h - 1, warm = parts(tint.rim), cold = parts(tint.other), next = dice(seed);
  for (let i = 0, p = 0; i <= last; i++, p += 4) {
    const a = own[i]; if (!a) { data[p + 3] = 0; continue; } const y = Math.floor(i / w);
    // Which way the nearest edge looks: light from above and from the left is warm, from the right it has the other colour.
    const gx = deep[Math.min(last, i + 5)] - deep[Math.max(0, i - 5)], gy = deep[Math.min(last, i + 5 * w)] - deep[Math.max(0, i - 5 * w)], near = Math.exp(-deep[i] / (tall * .012)), light = lumaOf3(data, p), end = y > h - 12 ? .2 : 1;
    const a1 = clamp(near * (clamp(.3 + gy / 11) * .9 + clamp(gx / 9) * .75) * (.45 + light * 1.4) * end), a2 = clamp(near * clamp(-gx / 9) * (.4 + light * 1.3) * end), low = 1 - .5 * smooth(.62, 1, y / h), grain = (next() - .5) * 10;
    for (let q = 0; q < 3; q++) { let v = data[p + q] * low + grain; v = 255 - (255 - v) * (1 - a1 * warm[q] / 255); data[p + q] = 255 - (255 - v) * (1 - a2 * cold[q] / 255); } data[p + 3] = a * 255;
  }
  ctx.putImageData(person, 0, 0); return { canvas: ctx.canvas, width: w, height: h, real: true };
}
/** Sets him on the cover: a dark halo that parts him from what is behind, light around him, a thin line. */
function setPlayer(ctx: Context, make: Make, { canvas, width, height }: Player, x: number, bottom: number, tint: Tint): Room {
  const left = x - width / 2, top = bottom - height, line = sheet(make, width + 60, height + 60); for (let i = 0; i < 20; i++) { const a = i / 20 * 6.2832; line.drawImage(canvas, 30 + Math.cos(a) * 4, 30 + Math.sin(a) * 4); } line.globalCompositeOperation = 'source-in'; line.fillStyle = tint.rim; line.fillRect(0, 0, width + 60, height + 60);
  ctx.save(); for (const [colour, r] of [['rgba(0,0,0,.95)', 90], [tint.glow, 70], [tint.glow, 34], [tint.glow, 12]] as const) { ctx.shadowColor = colour; ctx.shadowBlur = r; ctx.drawImage(line.canvas, left - 30, top - 30); } ctx.restore(); ctx.drawImage(canvas, left, top); return { x: left, y: top, width, height };
}

/* ---------- the posters ---------- */

const POSES: readonly Pose[] = ['across', 'aim', 'ready'];
const stand = (ctx: Context, { canvas, x, y }: Sprite, left: number, bottom: number, k = 1, flip = false): void => { ctx.save(); ctx.translate(left, bottom); ctx.scale(flip ? -k : k, k); ctx.drawImage(canvas, -x, -y); ctx.restore(); };
/** Rows of enemies. Those of one row share three sprites, so thirty of them cost as much as nine. `veil` is called between the rows. */
function crowd({ ctx, make, next, pose }: Stage, rows: number, each: number, box: Parameters<typeof ranks>[2], tall: { far: number; near: number }, dress: (depth: number) => Dress, veil?: (row: number) => void): number {
  const all = ranks(rows, each, box, tall, next); let depth = -1, row = -1, sprites: Sprite[] = [], size = 1;
  all.forEach((m, i) => { if (m.depth !== depth) { if (row >= 0) veil?.(row); depth = m.depth; row++; size = mix(tall.far, tall.near, depth ** 1.4) * 1.08; sprites = POSES.map(p => enemySprite(make, size, p, dress(depth))); } stand(ctx, sprites[POSES.indexOf(pose(i))], m.x, m.y, m.size / size, next() < .5); }); return all.length;
}
/** An enemy as the cheat shows him: he glows, whatever stands before him, in a thin frame. */
function seen(ctx: Context, make: Make, x: number, y: number, size: number, pose: Pose, flip: boolean): void {
  const figure = enemySprite(make, size, pose, { left: '#fff27a', right: '#ffb02e', top: '#ff6a2a', low: '#a30016', eyes: '#ffffff', edge: 2 });
  lamp(ctx, x, y - size * .5, size * .72, [255, 20, 20], .85); ctx.save(); ctx.shadowColor = 'rgb(255,30,20)'; ctx.shadowBlur = 26; stand(ctx, figure, x, y, 1, flip); ctx.restore();
  const w = size * .6, h = size * 1.06, l = size * .15; ctx.strokeStyle = '#ff2a2a'; for (const [line, a] of [[size * .04, .3], [Math.max(3, size * .014), 1]]) { ctx.lineWidth = line; ctx.globalAlpha = a; for (const [sx, sy] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { const cx = x + sx * w / 2, cy = y + size * .02 - (1 - sy) * h; ctx.beginPath(); ctx.moveTo(cx - sx * l, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + (sy ? -l : l)); ctx.stroke(); } } ctx.globalAlpha = 1;
}
/** Darker corners, deeper blacks, richer colours, grain: everything becomes one picture. */
function finish(ctx: Context, seed: number): void {
  const pixels = ctx.getImageData(0, 0, WIDTH, HEIGHT), { data } = pixels, next = dice(seed);
  for (let i = 0, p = 0; i < WIDTH * HEIGHT; i++, p += 4) { const x = i % WIDTH / WIDTH - .5, y = Math.floor(i / WIDTH) / HEIGHT - .5, edge = 1 - .34 * smooth(.42, .78, Math.hypot(x, y)), g = (next() - .5) * 8, grey = data[p] * .3 + data[p + 1] * .59 + data[p + 2] * .11; for (let q = 0; q < 3; q++) { const v = clamp((grey + (data[p + q] - grey) * 1.12) / 255); data[p + q] = mix(v, v * v * (3 - 2 * v), .35) * 255 * edge + g; } }
  ctx.putImageData(pixels, 0, 0);
}

export type PosterDrawn = { /** The player is from the recording. */ real: boolean; /** Enemies on the picture. */ enemies: number };
type Stage = { ctx: Context; make: Make; words: CoverWords; seed: number; next: () => number; pose: (i: number) => Pose; /** Puts the player in, the last thing before the dust, and says where he stands. */ hero: (tall: number, wide: number, x: number, tint: Tint) => Room };
const away = (...rooms: readonly Room[]) => (x: number, y: number): boolean => !rooms.some(b => x > b.x - 20 && x < b.x + b.width + 20 && y > b.y - 24 && y < b.y + b.height + 40);
const DARK: readonly [Three, Three] = [[24, 4, 6], [120, 16, 14]], AMBER: readonly [Three, Three] = [[60, 14, 0], [196, 74, 0]];

/** Every poster draws its place, its enemies and its words, and says how many enemies are there. The lower right corner stays free of words: YouTube writes the length there. */
const DRAW: Record<PosterName, (stage: Stage) => number> = {
  number(stage) {
    const { ctx, make, words, seed, next, hero } = stage, tint = next() < .5 ? TINTS.violet : TINTS.toxic, vx = 800, vy = 290; tunnel(ctx, tint, vx, vy, next); smoke(ctx, make, tint.hot, seed + 1, (_, y) => .35 + y * .4, true);
    const enemies = crowd(stage, 3, 7, { left: 470, right: WIDTH + 20, far: 420, near: 660 }, { far: 150, near: 350 }, d => ({ left: rgb(tint.hot), right: rgb(tint.light), top: rgb(tint.hot.map(v => mix(v * .42, 22, d))), low: '#070508', eyes: '#fff2c0', edge: 1.5 }));
    smoke(ctx, make, tint.haze, seed + 5, (_, y) => smooth(.35, 1, y) * .95);
    const digits = words.top.length, big = drawSolid(ctx, make, { text: words.top, x: digits > 2 ? 360 : digits > 1 ? 440 : 620, y: 438, tall: digits > 2 ? 320 : 372, width: digits > 2 ? 890 : digits > 1 ? 790 : 470, face: tint.face, side: tint.side, deep: .15, way: -.5, turn: -5, light: .42 }, seed + 2);
    const low = drawSolid(ctx, make, { text: words.bottom, x: 520, y: 618, tall: 116, width: 725, face: STEEL, side: DARK, deep: .15, way: -.5, turn: -5 }, seed + 3);
    dust(ctx, tint.light, seed + 7, away(big, low, hero(590, 500, 245, tint))); return enemies;
  },
  split({ ctx, make, words, seed, next, pose, hero }) {
    const cut = [[690, -10], [610, 170], [668, 196], [566, 430], [632, 452], [520, 730]] as const, line = (to: Context) => { to.beginPath(); cut.forEach(([x, y], i) => i ? to.lineTo(x, y) : to.moveTo(x, y)); }; let enemies = 0;
    wall(ctx, false, seed); lamp(ctx, 300, 60, 560, [255, 236, 200], .34); const shade = ctx.createLinearGradient(0, 0, 0, HEIGHT); shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.6)'); ctx.fillStyle = shade; ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const other = sheet(make, WIDTH, HEIGHT); wall(other, true, seed);
    for (const [x, y, size] of [[775, 560, 310], [1170, 575, 330], [975, 640, 440]] as const) { seen(other, make, x, y, size, pose(enemies), next() < .5); enemies++; }
    // The bricks lie before them, but only just.
    other.globalAlpha = .28; other.strokeStyle = '#8fe0ff'; other.lineWidth = 2; for (let j = 0; j * 48 < 566; j++) for (let i = 4; i * 112 < WIDTH + 112; i++) other.strokeRect((i + (j % 2 ? .5 : 0)) * 112 + 3, j * 48 + 3, 106, 42);
    other.globalAlpha = 1; other.globalCompositeOperation = 'destination-in'; line(other); other.lineTo(WIDTH + 10, 730); other.lineTo(WIDTH + 10, -10); other.closePath(); other.fillStyle = '#000'; other.fill(); ctx.drawImage(other.canvas, 0, 0);
    ctx.save(); ctx.shadowColor = '#35d8ff'; for (const [wide, colour, r] of [[22, 'rgba(20,150,255,.75)', 50], [11, '#7df0ff', 26], [5, '#ffffff', 8]] as const) { line(ctx); ctx.lineWidth = wide; ctx.strokeStyle = colour; ctx.shadowBlur = r; ctx.stroke(); } ctx.restore();
    const a = drawSolid(ctx, make, { text: words.top, x: 28, y: 150, tall: 96, width: 560, face: [[0, '#ffffff'], [1, '#aab0ba']], side: [[14, 14, 16], [70, 70, 76]], way: .4, turn: -3 }, seed + 2), b = drawSolid(ctx, make, { text: words.bottom, x: 706, y: 152, tall: 112, width: 556, face: GOLD, side: AMBER, way: -.4, turn: -3, light: .45 }, seed + 3);
    dust(ctx, [120, 220, 255], seed + 7, away(a, b, hero(480, 500, 455, TINTS.ice)), .7); return enemies;
  },
  crowd(stage) {
    const { ctx, make, words, seed, next, hero } = stage, tint = TINTS.fire; evening(ctx, tint, { x: 820, y: 360 }, next); smoke(ctx, make, [255, 150, 60], seed + 1, (_, y) => smooth(.2, .7, y) * .6, true);
    const enemies = crowd(stage, 4, 9, { left: 330, right: WIDTH + 30, far: 500, near: 740 }, { far: 120, near: 350 }, d => ({ left: '#ffc06a', right: '#ff6a26', top: rgb([mix(150, 62, d), mix(74, 52, d), mix(44, 50, d)]), low: rgb([mix(90, 14, d), mix(30, 10, d), mix(20, 12, d)]), eyes: '#ff2a1a', edge: 1.5 }), row => smoke(ctx, make, [190, 66, 20], seed + 10 + row, (_, y) => smooth(.5, .85, y) * .5));
    smoke(ctx, make, tint.haze, seed + 3, (_, y) => smooth(.74, 1, y) * 1.15);
    const a = drawSolid(ctx, make, { text: words.top, x: 520, y: 152, tall: 110, width: 735, face: STEEL, side: DARK, way: -.4 }, seed + 2), b = drawSolid(ctx, make, { text: words.bottom, x: 500, y: 314, tall: 132, width: 755, face: GOLD, side: tint.side, way: -.4, light: .4 }, seed + 3);
    dust(ctx, tint.light, seed + 7, away(a, b, hero(640, 500, 238, tint))); return enemies;
  },
  board({ ctx, make, words, seed, next, pose, hero }) {
    const tint = TINTS.fire, count = clamp(Number(/\d+/.exec(words.top)?.[0] ?? 0), 0, MOST_TARGETS), rows = count > 5 ? 2 : 1, first = Math.ceil(count / rows), w = Math.min(rows > 1 ? 168 : 200, 780 / Math.max(1, first)), h = w * 1.24, busts = POSES.map(p => enemySprite(make, h * 1.5, p, { left: '#dfe8f2', right: '#ffffff', top: '#4a525c', low: '#14171c', eyes: '#ff3a2a', edge: 1.3 })); burst(ctx, tint, 640, 330);
    for (let i = 0; i < count; i++) {
      const row = i < first ? 0 : 1, k = row ? i - first : i, many = row ? count - first : first; ctx.save(); ctx.translate((row ? 505 : rows > 1 ? 560 : 430) + (k - (many - 1) / 2) * w * 1.06, (rows > 1 ? 118 : 178) + row * (h + 14)); ctx.rotate((next() - .5) * .14);
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 22; ctx.shadowOffsetY = 10; ctx.fillStyle = '#e9ddc4'; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16); ctx.clip(); const g = ctx.createRadialGradient(0, -h * .1, 4, 0, 0, h * .7); g.addColorStop(0, '#8d99a6'); g.addColorStop(1, '#2a3038'); ctx.fillStyle = g; ctx.fillRect(-w, -h, w * 2, h * 2); stand(ctx, busts[POSES.indexOf(pose(i))], 0, h * 1.12); ctx.restore();
      ctx.lineCap = 'round'; for (const [colour, line] of [['rgba(40,0,0,.85)', w * .16], ['#f3121e', w * .11]] as const) { ctx.strokeStyle = colour; ctx.lineWidth = line; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(-w * .38 * s, -h * .38); ctx.quadraticCurveTo(4 * s, 5, w * .37 * s, h * .39); ctx.stroke(); } } ctx.restore();
    }
    const a = drawSolid(ctx, make, { text: words.top, x: 36, y: 548, tall: 122, width: 700, face: STEEL, side: DARK, way: .4 }, seed + 2), b = drawSolid(ctx, make, { text: words.bottom, x: 50, y: 684, tall: 112, width: 690, face: GOLD, side: tint.side, way: .4, light: .4 }, seed + 3);
    dust(ctx, tint.light, seed + 7, away(a, b, hero(520, 520, 985, tint)), .8); return count;
  },
  aim({ ctx, make, words, seed, pose, hero }) {
    const x = 880, y = 392, r = 300, glass = sheet(make, WIDTH, HEIGHT), round = (to: Context, q: number) => { to.beginPath(); to.arc(x, y, q, 0, 7); }; wall(ctx, false, seed + 1); ctx.fillStyle = 'rgba(2,8,26,.62)'; ctx.fillRect(0, 0, WIDTH, HEIGHT);
    wall(glass, true, seed + 1); lamp(glass, x, y, r, [30, 130, 255], .6); seen(glass, make, x - 190, y + 214, 300, pose(1), false); seen(glass, make, x + 196, y + 210, 300, pose(2), true); seen(glass, make, x, y + 250, 440, pose(0), false); glass.globalCompositeOperation = 'destination-in'; round(glass, r); glass.fillStyle = '#000'; glass.fill(); ctx.drawImage(glass.canvas, 0, 0);
    ctx.save(); ctx.shadowColor = '#ff2020'; ctx.shadowBlur = 26; for (const [line, colour, q] of [[26, '#0a0c12', 0], [6, '#ff2a2a', 12], [3, '#ffffff', 14]] as const) { round(ctx, r + q); ctx.lineWidth = line; ctx.strokeStyle = colour; ctx.stroke(); } ctx.strokeStyle = '#ff2a2a'; ctx.lineWidth = 5; for (const [c, s] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.beginPath(); ctx.moveTo(x + c * (r + 34), y + s * (r + 34)); ctx.lineTo(x + c * r * .52, y + s * r * .52); ctx.stroke(); } ctx.restore();
    const a = drawSolid(ctx, make, { text: words.top, x: 34, y: 148, tall: 104, width: 700, face: STEEL, side: [[4, 14, 40], [20, 70, 170]], way: .4 }, seed + 2), b = drawSolid(ctx, make, { text: words.bottom, x: 455, y: 672, tall: 108, width: 580, face: GOLD, side: AMBER, way: -.4, light: .4 }, seed + 3);
    dust(ctx, [120, 220, 255], seed + 7, away(a, b, hero(500, 450, 225, TINTS.ice)), .7); return 3;
  },
};
/** Draws one poster of 1280 x 720. The font has to be loaded before. Without a scene, or when its player cannot be cut out, a drawn soldier takes his place. */
export function drawPoster(ctx: Context, { name, words }: Poster, scene: Scene | undefined, seed: number, make: Make = (width, height) => new OffscreenCanvas(width, height)): PosterDrawn {
  let real = false; const enemies = DRAW[name]({ ctx, make, words, seed, next: dice(seed + 41), pose: i => POSES[(i + Math.abs(seed) % 3) % 3], hero: (tall, wide, x, tint) => { const player = playerOf(make, scene, tall, wide, tint, seed); real = player.real; return setPlayer(ctx, make, player, x, HEIGHT + 2, tint); } });
  finish(ctx, seed + 8); return { real, enemies };
}

/* ---------- three posters for a video ---------- */

export type PosterFile = { /** A JPEG of 1280 x 720 under 2 MB. */ file: Blob; words: CoverWords; name: PosterName; /** The player is from the recording. */ real: boolean };
export type PosterOptions = { make?: Make; count?: number; signal?: AbortSignal; onCover?: () => void; /** For places without convertToBlob. */ encode?: (canvas: OffscreenCanvas, quality: number) => Promise<Blob> };
/** Up to `count` posters, each of another kind. Every one takes another moment of the player when there are several, the cleanest first. */
export async function makePosters(scenes: readonly Scene[], facts: CoverFacts, seed: number, { make = (width, height) => new OffscreenCanvas(width, height), count = 3, signal, onCover, encode = (canvas, quality) => canvas.convertToBlob({ type: 'image/jpeg', quality }) }: PosterOptions = {}): Promise<PosterFile[]> {
  const heroes = scenes.filter(scene => { const figure = scene.scope ? null : heroOf(scene); return figure && typeof figure === 'object'; }), out: PosterFile[] = [];
  for (const [i, poster] of postersFor(facts, coverWords(facts, seed), seed).slice(0, count).entries()) {
    signal?.throwIfAborted(); const ctx = sheet(make, WIDTH, HEIGHT), { real } = drawPoster(ctx, poster, heroes[i % Math.max(1, heroes.length)], seed * 7 + i * 101, make);
    for (const quality of [.93, .86, .76, .6]) { const file = await encode(ctx.canvas, quality); if (file.size <= MAX_BYTES) { out.push({ file, words: poster.words, name: poster.name, real }); break; } }
    onCover?.();
  }
  return out;
}
