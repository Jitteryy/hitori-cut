import type { VideoSample } from 'mediabunny';
import { GAME_LINE, insideBorders, type Borders } from '../auto/borders';
import type { Area } from '../auto/events';
import { BRAND_LOGO_HEIGHT, BRAND_LOGO_WIDTH, drawBrandLogo, loadBrandBytes } from '../branding';
import { titleAccent } from '../intro-title';
import { counterAt, drawCounter } from '../kill-counter';
import { outroPlace } from '../outro';
import { openOverlay, type OverlayPainter } from '../overlay';
import { pictureWindow, type Rect } from '../picture';
import { loadSubtitleFont, loadTextFont } from '../subtitle-font';
import type { Card, YouTubeProject } from './contracts';
import { brush } from './effects-paint';
import { framesOf, goesOn, killMoments, type Place } from './timeline';

type Context = OffscreenCanvasRenderingContext2D;
const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const ease = (v: number) => 1 - (1 - clamp(v)) ** 3;

/* ---------- the picture ---------- */

/** What of the recording is seen, in its own pixels, and where it stands in the frame. Around a smaller window lies a frame of our own. */
export type Framing = { view: Rect; window: Rect; filled: boolean };
/**
 * A tablet is higher than a video, so rows go at the top and at the bottom. Read off six tablets of the feed, as shares of the game: the compass, the map and what
 * other cheats write there end at .20, the lens of a scope begins at .26, the crosshair is at .50, the player's own notice ends at .82 and the weapon at .85 to .88.
 * Below are the health, the grenades, the feet and, from .874 to .931 on eight of 17 tablets, the captions of the Chinese site. So the picture ends at LOW and hardly ever cuts
 * through a line of them. At least so many rows always stay; a recording of 5 : 4 shows no more than that.
 */
export const KEPT_ROWS = .69;
export const LOW = .872;
/** Phones are wider than a video, without the game's lowest strip and a name at the top even more so. This much of the width may go: at the sides are the thumbs' buttons and the list of kills. */
export const MAX_SIDES = 1 - (1 - .4) * (1 - GAME_LINE);
/** A strip thinner than this looks like a mistake, so then the last bit is cut away as well. */
const THIN = .02;
/** A game on a tablet now and then leaves a few black columns at its side. They come and go, so no look finds them everywhere, but over the whole width nobody misses this share of it. */
const RIM = .005;
/** `game` is the recording without black borders. `edge` is where somebody's name at the top ends, counted from the top of the recording. */
export function frameOf(width: number, height: number, game: Rect, edge = 0): Framing {
  const shape = width / height, first = Math.max(game.y, edge), last = game.y + game.height * (1 - GAME_LINE), across = game.width * (1 - 2 * RIM), needed = across / shape;
  // Whatever would leave only thin strips is cut a little more.
  const least = (part: number, all: number) => all / part > 1 - 2 * THIN ? all : part;
  const tall = Math.min(last - first, Math.max(needed, least(game.height * KEPT_ROWS, needed))), wide = Math.min(across, Math.max(tall * shape, least(game.width * (1 - MAX_SIDES), tall * shape)));
  const view = { x: game.x + (game.width - wide) / 2, y: clamp(game.y + game.height * LOW - tall, first, last - tall), width: wide, height: tall };
  const box = pictureWindow(width, height, wide, tall, 'contain'), filled = box.width < width - 1 || box.height < height - 1;
  return { view, window: filled ? { x: Math.round(box.x), y: Math.round(box.y), width: width - 2 * Math.round(box.x), height: height - 2 * Math.round(box.y) } : { x: 0, y: 0, width, height }, filled };
}
/** How a recording is cut for the frame: without its black borders, without the game's lowest strip, and below somebody's name; `trim` is the share of the height that this name takes. */
export const framingOf = (frame: { width: number; height: number }, { width, height }: { width: number; height: number }, borders: Borders, trim = 0): Framing =>
  frameOf(frame.width, frame.height, insideBorders(width, height, borders), height * trim);

export type Camera = { scale: number; x: number; y: number };
/**
 * The slow camera. It moves evenly, so pieces that go on share one movement, and starts or stops softly only where the picture
 * goes on without moving; at a cut it is already on its way. The point stays where it is while everything around it grows.
 */
export function cameraAt(places: readonly Place[], index: number, time: number): Camera {
  const { shot: { zoom }, start, seconds } = places[index];
  if (!zoom) return { scale: 1, x: .5, y: .5 };
  const moves = (i: number) => { const z = places[i]?.shot.zoom; return !!z && z.from !== z.to; };
  const still = (a: number, b: number) => goesOn(places[a]?.shot, places[b]?.shot) && !moves(a === index ? b : a);
  const t = clamp((time - start) / seconds), v0 = still(index - 1, index) ? 0 : 1, v1 = still(index, index + 1) ? 0 : 1;
  const share = t * (1 - t) ** 2 * v0 + t * t * (3 - 2 * t) + t * t * (t - 1) * v1;
  return { scale: zoom.from * (zoom.to / zoom.from) ** share, x: zoom.x, y: zoom.y };
}
/** The part of the view that the camera sees. */
export function lens({ view }: Pick<Framing, 'view'>, { scale, x, y }: Camera): Rect {
  const width = view.width / scale, height = view.height / scale;
  return { x: view.x + (view.width - width) * x, y: view.y + (view.height - height) * y, width, height };
}

const sheet = (width: number, height: number): Context => {
  const ctx = new OffscreenCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height))).getContext('2d');
  if (!ctx) throw new Error('Не хватило памяти для картинки. Закрой лишние вкладки и попробуй ещё раз.');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
};
const drop = (ctx?: Context) => { if (ctx) ctx.canvas.width = ctx.canvas.height = 1; };

/** Where a part of the recording, in its own pixels, lies in the frame. Null when the camera does not see it. */
export function placeOf(part: Area, framing: Framing, camera: Camera): Rect | null {
  const { window: box } = framing, seen = lens(framing, camera), across = box.width / seen.width, down = box.height / seen.height;
  if (part.right <= seen.x || part.left >= seen.x + seen.width || part.bottom <= seen.y || part.top >= seen.y + seen.height) return null;
  return { x: box.x + (part.left - seen.x) * across, y: box.y + (part.top - seen.y) * down, width: (part.right - part.left) * across, height: (part.bottom - part.top) * down };
}
/** A covered line is seen through a tiny copy: this many pixels of a frame of 1080 lines become one. */
const MIST = 14;

/** Beside a picture that does not fill the frame: graphite with fine slanted lines, and a thin line in the colour of the channel along the picture. Nothing in it moves, so it is drawn once. */
function surround(width: number, height: number, box: Rect): Context {
  const ctx = sheet(width, height), u = height / 1080, upright = box.x > 0, long = upright ? height : width, away = upright ? box.x : box.y, thin = 3 * u;
  ctx.fillStyle = '#131314'; ctx.fillRect(0, 0, width, height);
  ctx.beginPath(); for (let at = -height; at < width; at += 13 * u) { ctx.moveTo(at, height); ctx.lineTo(at + height, 0); }
  ctx.strokeStyle = 'rgba(255,255,255,.035)'; ctx.lineWidth = 2 * u; ctx.stroke();
  // Both sides are the same, seen from the picture: a soft shadow and the line, which ends before the corners.
  for (const side of [0, 1]) {
    ctx.save(); if (side) { ctx.translate(width, height); ctx.rotate(Math.PI); } if (!upright) ctx.transform(0, 1, 1, 0, 0, 0);
    const shadow = ctx.createLinearGradient(0, 0, away, 0), line = ctx.createLinearGradient(0, 0, 0, long);
    shadow.addColorStop(Math.max(0, 1 - 90 * u / away), 'rgba(0,0,0,0)'); shadow.addColorStop(1, 'rgba(0,0,0,.6)'); ctx.fillStyle = shadow; ctx.fillRect(0, 0, away, long);
    for (const [at, alpha] of [[.06, 0], [.2, .9], [.8, .9], [.94, 0]]) line.addColorStop(at, `rgba(95,227,255,${alpha})`);
    ctx.fillStyle = line; ctx.fillRect(away - thin, 0, thin, long); ctx.restore();
  }
  return ctx;
}

/** Draws frames of recordings. */
export function createCamera(width: number, height: number) {
  let back: Context | undefined, mist: Context | undefined, beside: Rect | undefined;
  /** No letter can be read, their colour is faint, and the edges melt into the picture. */
  const cover = (ctx: Context, sample: Pick<VideoSample, 'draw'>, part: Area, framing: Framing, camera: Camera) => {
    const to = placeOf(part, framing, camera), { window: box, view } = framing, step = MIST * height / 1080 * view.width / box.width;
    if (!to) return;
    const w = Math.max(4, Math.round((part.right - part.left) / step)), h = Math.max(4, Math.round((part.bottom - part.top) / step));
    if (!mist || mist.canvas.width !== w || mist.canvas.height !== h) { drop(mist); mist = sheet(w, h); }
    mist.globalCompositeOperation = 'copy'; mist.filter = 'blur(1.6px) saturate(.6) brightness(.95)';
    sample.draw(mist, part.left, part.top, part.right - part.left, part.bottom - part.top, 0, 0, w, h);
    mist.filter = 'none'; mist.globalCompositeOperation = 'destination-in';
    for (const [x1, y1] of [[w, 0], [0, h]]) { const fade = mist.createLinearGradient(0, 0, x1, y1), soft = Math.min(.3, 2.4 / (x1 || y1)); for (const [at, alpha] of [[0, 0], [soft, 1], [1 - soft, 1], [1, 0]]) fade.addColorStop(at, `rgba(0,0,0,${alpha})`); mist.fillStyle = fade; mist.fillRect(0, 0, w, h); }
    ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.width, box.height); ctx.clip(); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(mist.canvas, to.x, to.y, to.width, to.height); ctx.restore();
  };
  return {
    /** `covers` are pixels of the recording that nobody should read. */
    draw(ctx: Context, sample: Pick<VideoSample, 'draw'>, framing: Framing, camera: Camera, covers: readonly Area[] = []): void {
      const { window: box, filled } = framing, seen = lens(framing, camera);
      if (filled) {
        if (!back || beside !== box) { drop(back); back = surround(width, height, box); beside = box; }
        ctx.drawImage(back.canvas, 0, 0);
      }
      sample.draw(ctx, seen.x, seen.y, seen.width, seen.height, box.x, box.y, box.width, box.height);
      for (const part of covers) cover(ctx, sample, part, framing, camera);
    },
    dispose() { drop(back); drop(mist); back = mist = undefined; },
  };
}

/* ---------- words over the picture ---------- */

/**
 * Where things stand, as shares of the frame. Looked up on real recordings: the compass takes the rows down to .07, the team
 * and the feed of the squad the left edge from .2 on, the crosshair and the enemies the middle, the kill notice .62 to .80 of
 * the middle, weapons and health everything below. So an accent stands above the crosshair, a chapter in the lower left corner.
 */
export const SPOTS = { accent: { x: .5, y: .17, width: .56 }, chapter: { x: .043, y: .8, width: .31 }, counter: { x: .082, y: .135 }, invitation: .58 } as const;

/** An accent keeps this far from somebody's words, as a share of the width. Closer, both read as one line. */
const APART = .03;
/** Between these edges an accent is clear of the counter and the map. */
const ROOM = { from: .19, to: .81 };
/** Where an accent of this size (shares of the frame) stands next to `taken`: moved as little as possible, then a little smaller. Null when there is no room, then the word is better left out. */
export function accentSpot(wide: number, tall: number, taken: readonly Area[]): { x: number; size: number } | null {
  const { x, y } = SPOTS.accent;
  for (const size of [1, .85, .72]) {
    const half = wide * size / 2, level = taken.filter(a => a.top < y + tall * size / 2 + APART && a.bottom > y - tall * size / 2 - APART);
    if (!level.length) return { x, size };
    const [spot] = [x, ...level.flatMap(a => [a.left - APART - half, a.right + APART + half])].filter(at => at - half > ROOM.from && at + half < ROOM.to && level.every(a => at + half <= a.left - APART + 1e-9 || at - half >= a.right + APART - 1e-9)).sort((a, b) => Math.abs(a - x) - Math.abs(b - x));
    if (spot !== undefined) return { x: spot, size };
  }
  return null;
}
/** Where somebody's words stand in the frame while a card is shown. `marks` are pixels of the recording. */
export function wordsUnder({ at, seconds }: Pick<Card, 'at' | 'seconds'>, places: readonly Place[], width: number, height: number, seenAs: ReadonlyMap<string, { framing: Framing; marks: readonly Area[] }>): Area[] {
  return places.flatMap((spot, i) => {
    const from = Math.max(at, spot.start), to = Math.min(at + seconds, spot.start + spot.seconds), seen = seenAs.get(spot.shot.sourceId);
    if (to <= from || !seen?.marks.length) return [];
    // The slow camera moves them a little.
    return [from, to].flatMap(time => {
      const { window: box } = seen.framing, eye = lens(seen.framing, cameraAt(places, i, time)), across = (v: number) => (box.x + (v - eye.x) / eye.width * box.width) / width, down = (v: number) => (box.y + (v - eye.y) / eye.height * box.height) / height;
      return seen.marks.map(({ left, top, right, bottom }) => ({ left: across(left), right: across(right), top: down(top), bottom: down(bottom) })).filter(a => a.right > 0 && a.left < 1 && a.bottom > 0 && a.top < 1);
    });
  });
}

const HEAVY = (size: number) => `900 ${size}px "Unbounded Captions", "Arial Black", Arial, sans-serif`;
const TEXT = (size: number) => `700 ${size}px Manrope, "Segoe UI", Arial, sans-serif`;
const CYAN = '#5fe3ff';
const CARD_IN = .5, CARD_OUT = .35, ACCENT_OUT = .16;
/** The accent settles like a caption: a little too large, then right. */
const SETTLE = [.93, .97, 1.01, 1.035, 1.03, 1.02, 1.01, 1.004], SETTLE_SECONDS = .22;
export type CardPose = Readonly<{ index: number; alpha: number; /** Share of the way that is still to go. */ away: number; line: number; scale: number }>;
export function cardsAt(cards: readonly Card[], time: number): CardPose[] {
  return cards.flatMap(({ kind, at, seconds }, index) => {
    const age = time - at + 1e-6, rest = at + seconds - time;
    if (age < 0 || rest <= 1e-6) return [];
    if (kind === 'chapter') { const out = clamp(rest / CARD_OUT); return [{ index, alpha: clamp(age / .3) * out, away: 1 - ease(age / CARD_IN), line: ease((age - .08) / .6), scale: 1 }]; }
    const step = Math.floor(age / SETTLE_SECONDS * SETTLE.length);
    return [{ index, alpha: Math.min(clamp(age / .05 + .4), clamp(rest / ACCENT_OUT)), away: 0, line: 0, scale: SETTLE[step] ?? 1 }];
  });
}

const fit = (ctx: Context, text: string, font: (size: number) => string, size: number, width: number) => { ctx.font = font(size); const wide = ctx.measureText(text).width, next = wide > width ? size * width / wide : size; ctx.font = font(next); return next; };
function edged(ctx: Context, text: string, x: number, y: number, size: number): void {
  ctx.lineJoin = 'round'; ctx.lineWidth = size * .13; ctx.strokeStyle = 'rgba(8,10,20,.92)'; ctx.shadowColor = 'rgba(4,6,14,.85)'; ctx.shadowBlur = size * .22; ctx.shadowOffsetY = size * .07;
  ctx.strokeText(text, x, y); ctx.shadowColor = 'transparent'; ctx.fillStyle = '#fff'; ctx.fillText(text, x, y);
}
/** Text drawn once, laid over the frames as a picture. */
type Label = { ctx: Context; x: number; y: number; /** The thin line over a chapter. */ line?: { x: number; y: number; width: number; height: number } };
function chapterLabel({ text, note }: Card, width: number, height: number): Label {
  const u = height / 1080, room = SPOTS.chapter.width * width, pad = 34 * u, ctx = sheet(room + pad * 3, 230 * u), base = 118 * u, line = { x: pad, y: 34 * u, width: 132 * u, height: 5 * u };
  // A soft shade, because grass and sky change under the words.
  const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [at, alpha] of [[0, .62], [.55, .4], [1, 0]]) shade.addColorStop(at, `rgba(4,8,20,${alpha})`);
  ctx.save(); ctx.translate(room * .42, 112 * u); ctx.scale(room * .62, 116 * u); ctx.fillStyle = shade; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  const size = fit(ctx, text, HEAVY, 52 * u, room); edged(ctx, text, pad, base, size);
  if (note) { const small = fit(ctx, note, TEXT, 29 * u, room); ctx.lineWidth = small * .16; ctx.strokeStyle = 'rgba(8,10,20,.8)'; ctx.strokeText(note, pad, base + 46 * u); ctx.fillStyle = '#c3d4f2'; ctx.fillText(note, pad, base + 46 * u); }
  return { ctx, x: SPOTS.chapter.x * width - pad, y: SPOTS.chapter.y * height - base, line };
}
function accentLabel({ text }: Card, width: number, height: number, taken: readonly Area[]): Label | null {
  const u = height / 1080, room = SPOTS.accent.width * width, ctx = sheet(room + 60 * u, 170 * u), usual = fit(ctx, text, HEAVY, 82 * u, room), spot = accentSpot(ctx.measureText(text).width / width, usual * .9 / height, taken);
  if (!spot) { drop(ctx); return null; }
  const size = usual * spot.size;
  ctx.font = HEAVY(size);
  const wide = ctx.measureText(text).width, x = (ctx.canvas.width - wide) / 2, y = ctx.canvas.height / 2 + size * .35;
  edged(ctx, text, x, y, size);
  for (const { from, to } of titleAccent([text])) {
    const a = ctx.measureText(text.slice(0, from)).width, b = ctx.measureText(text.slice(0, to)).width;
    ctx.save(); ctx.beginPath(); ctx.rect(x + a - 1, 0, b - a + 2, ctx.canvas.height); ctx.clip(); ctx.fillStyle = CYAN; ctx.fillText(text, x, y); ctx.restore();
  }
  return { ctx, x: spot.x * width - ctx.canvas.width / 2, y: SPOTS.accent.y * height - ctx.canvas.height / 2 };
}

/** The channel as a sticker on torn paint, for a film with montage effects: small, in the lower right corner, away from the weapons in the middle. */
export const CHANNEL = { width: .15, right: .022, bottom: .04 } as const;
function channelLabel(logo: ImageBitmap, width: number, height: number): Label {
  const u = height / 1080, wide = CHANNEL.width * width, tall = wide * BRAND_LOGO_HEIGHT / BRAND_LOGO_WIDTH, pad = 34 * u, ctx = sheet(wide + pad * 2, tall + pad * 2);
  ctx.translate(pad + wide / 2, pad + tall / 2); ctx.rotate(-.035);
  brush(ctx, -wide * .54, -tall * .56, wide * 1.08, tall * 1.16, ['#0d0912', '#15101c'], 5, u); brush(ctx, -wide * .5, -tall * .46, wide, tall * .94, ['#e0112b', '#f0203a', '#c70a22', '#a80519'], 8, u);
  ctx.drawImage(logo, -wide * .43, -tall * .43, wide * .86, tall * .86);
  return { ctx, x: width * (1 - CHANNEL.right) - wide - pad, y: height * (1 - CHANNEL.bottom) - tall - pad };
}

/** A worker has no style sheet, so it takes the same files by itself. */
const FACES = [
  ['Unbounded Captions', '900', 'unbounded-900-cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'], ['Unbounded Captions', '900', 'unbounded-900-latin', 'U+0000-00FF,U+2000-206F,U+2212'],
  ['Manrope', '400 800', 'manrope-cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'], ['Manrope', '400 800', 'manrope-latin', 'U+0000-00FF,U+2000-206F,U+2212'],
] as const;
export async function loadFonts(): Promise<void> {
  if (typeof document !== 'undefined') { await Promise.all([loadSubtitleFont(), loadTextFont()]); return; }
  const fonts = (self as unknown as { fonts: FontFaceSet }).fonts;
  try { for (const face of await Promise.all(FACES.map(([family, weight, file, unicodeRange]) => new FontFace(family, `url("${new URL(`${import.meta.env.BASE_URL}fonts/${file}.woff2`, location.origin)}")`, { weight, unicodeRange }).load()))) fonts.add(face); }
  catch { throw new Error('Не удалось загрузить шрифт для надписей. Обнови страницу и попробуй ещё раз.'); }
}

export type Painter = { /** Equal for two moments whose overlay looks the same. */ key(time: number): string; draw(ctx: Context, time: number): void; dispose(): void };
/** Fonts and pictures are loaded once; after that nothing waits, and words are drawn only when they change. `taken` tells where somebody's words stand under a card. */
export async function openPainter(project: YouTubeProject, places: readonly Place[], taken: (card: Card) => readonly Area[] = () => [], signal?: AbortSignal): Promise<Painter> {
  const { width, height, cards, logoOpacity, outro } = project, total = framesOf(places) / project.fps, times = project.counter ? killMoments(places) : [];
  const aside = Math.round(SPOTS.invitation * width), from = outro ? Math.max(0, total - outro.seconds) : Infinity;
  const [logo, invitation] = await Promise.all([
    logoOpacity > 0 ? loadBrandBytes(signal).then(bytes => createImageBitmap(new Blob([bytes], { type: 'image/png' }))) : undefined,
    outro ? openOverlay({ outro: { from, look: outro } }, aside, height, signal) : undefined, loadFonts(),
  ]);
  const labels = new Map<number, Label | null>(), u = height / 1080, channel = logo && project.effects ? channelLabel(logo, width, height) : undefined;
  let sign: Context | undefined, signKey = '', call: Context | undefined, callKey = '';
  /** The invitation stands in the left half: the crosshair and what happens around it stay free to the end. */
  const invite = (painter: OverlayPainter, time: number): Context => {
    const pose = painter.at(time), key = pose.outro.toFixed(3);
    call ??= sheet(aside, outroPlace(aside, height).bottom);
    if (key !== callKey) {
      const { width: w, height: h } = call.canvas, side = call.createLinearGradient(w * .8, 0, w, 0);
      call.clearRect(0, 0, w, h); painter.draw(call as unknown as CanvasRenderingContext2D, pose);
      side.addColorStop(0, '#000'); side.addColorStop(1, 'rgba(0,0,0,0)');
      call.save(); call.globalCompositeOperation = 'destination-in'; call.fillStyle = side; call.fillRect(0, 0, w, h); call.restore(); callKey = key;
    }
    return call;
  };
  /** The counter and the sticker make room for the invitation. */
  const beside = (time: number) => time < from ? 1 : clamp(1 - (time - from) / .2), count = (time: number) => { const pose = counterAt(times, time); return { ...pose, alpha: pose.alpha * beside(time) }; };
  return {
    key(time) {
      const { count: kills, phase, alpha } = count(time), age = invitation?.at(time).outro ?? -1;
      return [kills, phase, alpha.toFixed(2), channel ? beside(time).toFixed(2) : '', age.toFixed(3), ...cardsAt(cards, time).flatMap(p => [p.index, p.alpha.toFixed(3), p.away.toFixed(3), p.line.toFixed(3), p.scale])].join();
    },
    draw(ctx, time) {
      ctx.save();
      try {
        ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over';
        // While the invitation shows the channel large, it does not stand there a second time.
        if (channel) { const seen = beside(time); if (seen > 0) { ctx.globalAlpha = seen; ctx.drawImage(channel.ctx.canvas, channel.x, channel.y); ctx.globalAlpha = 1; } } else if (logo) drawBrandLogo(ctx, logo, width, height, logoOpacity);
        const pose = count(time);
        if (pose.alpha > 0) {
          sign ??= sheet(420 * u, 160 * u);
          const { width: w, height: h } = sign.canvas, key = `${pose.count} ${pose.phase}`;
          // Drawn around the middle of a frame of its own, so the size is the one the short video has.
          if (key !== signKey) { sign.clearRect(0, 0, w, h); sign.save(); sign.translate(w / 2 - width / 2, h / 2 - height / 2); drawCounter(sign, width, height, { ...pose, alpha: 1 }, { y: .5 }); sign.restore(); signKey = key; }
          ctx.globalAlpha = pose.alpha; ctx.drawImage(sign.canvas, SPOTS.counter.x * width - w / 2, SPOTS.counter.y * height - h / 2);
        }
        for (const { index, alpha, away, line, scale } of cardsAt(cards, time)) {
          const card = cards[index];
          let label = labels.get(index);
          if (label === undefined) labels.set(index, label = card.kind === 'chapter' ? chapterLabel(card, width, height) : accentLabel(card, width, height, taken(card)));
          if (!label) continue;
          const { ctx: { canvas }, x, y } = label;
          ctx.save(); ctx.globalAlpha = alpha;
          if (scale !== 1) { const cx = x + canvas.width / 2, cy = y + canvas.height / 2; ctx.translate(cx, cy); ctx.scale(scale, scale); ctx.translate(-cx, -cy); }
          ctx.drawImage(canvas, x - away * 60 * u, y);
          if (label.line) { ctx.fillStyle = CYAN; ctx.fillRect(x + label.line.x, y + label.line.y, label.line.width * line, label.line.height); }
          ctx.restore();
        }
        for (const [index, old] of labels) if (time > cards[index].at + cards[index].seconds) { drop(old?.ctx); labels.delete(index); }
        if (invitation && time >= from - 1e-6) { ctx.globalAlpha = 1; ctx.drawImage(invite(invitation, time).canvas, 0, 0); }
      } finally { ctx.restore(); }
    },
    dispose() { logo?.close(); drop(channel?.ctx); invitation?.dispose(); drop(sign); drop(call); labels.forEach(label => drop(label?.ctx)); labels.clear(); },
  };
}
