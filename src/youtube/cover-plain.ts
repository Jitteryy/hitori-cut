import { BRAND_LOGO_HEIGHT, BRAND_LOGO_WIDTH, loadBrandBytes } from '../branding';
import { loadSubtitleFont } from '../subtitle-font';
import type { Outline } from './contracts';
import { beside } from './cover-words';
import { dice, kills } from './phrases';
import type { CoverOrder } from './runner';

/**
 * A simple cover: the brightest frame of a kill, cut close and coloured, with two lines of huge words and the mark of the shop.
 * Everything is drawn from the recordings themselves, so nothing of the finished video lies over the picture.
 */
const WIDTH = 1280, HEIGHT = 720, LOOKS = 14;
/** What is written over the lower left corner; YouTube writes the length into the lower right one. */
const BOX = { x: 52, bottom: 668, width: 900 } as const;
const COLOURS = [['#ffe14a', '#ff8a00'], ['#ff6a4d', '#e0102e'], ['#7cf0ff', '#1f9dff'], ['#b8ff5a', '#2fc31f']] as const;

/** Two lines. A number stands there only when the film really has so many, and walls only when the cheat is seen (`sight`). */
export function plainWords({ eliminations: n }: Pick<Outline['facts'], 'eliminations'>, seed: number, sight = false, title = ''): [string, string] {
  const loud: [string, string][] = [['УНИЖАЮ', 'С ЧИТАМИ'], ['БОГ', 'МЕТРО'], ['ЧИТ', 'ВКЛЮЧЁН'], ['БЕЗ', 'ЖАЛОСТИ'], ['ЧИТЫ НА', 'МАКСИМУМ'], ['КОРОЛЬ', 'МЕТРО'], ['КУДА', 'БЕЖИШЬ?']];
  if (sight) loud.push(['Я ВИЖУ', 'ВСЕХ'], ['СТЕНЫ', 'НЕ СПАСУТ'], ['ПРЯТАТЬСЯ', 'БЕСПОЛЕЗНО']);
  if (n >= 5) { const counted = kills(n)[1].toUpperCase(); loud.push(...[['С ЧИТАМИ', counted], [counted, 'С ЧИТАМИ'], [counted, 'И МНЕ МАЛО'], ['МИНУС', counted.replace(/ КИЛЛ.*/, '')]] as [string, string][]); }
  const from = Math.floor(dice(seed ^ 0x3c6ef3)() * loud.length), turned = [...loud.slice(from), ...loud.slice(0, from)].map(([top, bottom]) => ({ top, bottom })), { top, bottom } = (title ? beside(turned, title) : turned)[0];
  return [top, bottom];
}

type Context = CanvasRenderingContext2D;
const sheet = (width: number, height: number): Context => {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: width < 300 });
  if (!ctx) throw new Error('Не хватило памяти для обложки.');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
};
/** Bright, colourful and full of edges: that is what is seen in a list of small pictures. */
function appeal(ctx: Context): number {
  const { width: w, height: h } = ctx.canvas, { data } = ctx.getImageData(0, 0, w, h);
  let light = 0, colour = 0, edges = 0, burnt = 0, middle = 0;
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) {
    const p = (y * w + x) * 4, r = data[p], g = data[p + 1], b = data[p + 2], v = (r + g + b) / 3, left = (data[p - 4] + data[p - 3] + data[p - 2]) / 3, up = (data[p - w * 4] + data[p - w * 4 + 1] + data[p - w * 4 + 2]) / 3;
    const edge = Math.min(60, Math.abs(v - left) + Math.abs(v - up)), vivid = Math.max(r, g, b) - Math.min(r, g, b);
    light += v; colour += vivid; edges += edge; if (v > 245) burnt++;
    // The enemy and the light of the shots are in the middle; a cheat paints him in a colour nothing else has.
    if (Math.abs(x - w / 2) < w * .16 && Math.abs(y - h * .46) < h * .22) middle += edge + vivid * .5;
  }
  const n = w * h; light /= n;
  return -Math.abs(light - 122) / 40 + colour / n / 70 + edges / n / 24 + middle / (n * .14) / 14 - burnt / n * 6;
}

/** The part of a recording that is shown: close around the crosshair, where the enemy falls. The buttons and the map of the game stay outside. */
export function closeUp(width: number, height: number, trim = 0): { x: number; y: number; width: number; height: number } {
  const top = Math.max(trim + .01, .23) * height, tall = Math.min(.74 * height - top, width / (WIDTH / HEIGHT)), wide = tall * WIDTH / HEIGHT;
  return { x: (width - wide) / 2, y: top, width: wide, height: tall };
}

/** The mark of the shop. A cover without it is better than none. */
export const markOf = (signal: AbortSignal, load: (signal?: AbortSignal) => Promise<Uint8Array<ArrayBuffer>> = loadBrandBytes, open: (file: Blob) => Promise<ImageBitmap> = createImageBitmap): Promise<ImageBitmap | null> =>
  load(signal).then(bytes => open(new Blob([bytes], { type: 'image/png' }))).catch(() => { signal.throwIfAborted(); return null; });

export async function plainCover({ project, recordings, title, facts, sight, seed }: CoverOrder, signal: AbortSignal): Promise<Blob> {
  const next = dice(seed), shots = project.shots.flatMap(s => (s.kills ?? []).map(at => ({ id: s.sourceId, at }))), places = shots.length ? shots : project.shots.map(s => ({ id: s.sourceId, at: (s.from + s.to) / 2 }));
  // Another cover of the same film looks at other kills.
  const wanted = places.map(p => ({ ...p, order: next() })).sort((a, b) => a.order - b.order).slice(0, LOOKS), mb = await import('mediabunny'), small = sheet(192, 108);
  let best: { ctx: Context; score: number } | null = null;
  for (const id of new Set(wanted.map(w => w.id))) {
    signal.throwIfAborted();
    const file = recordings.get(id); if (!file) continue;
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
    try {
      const track = await input.getPrimaryVideoTrack(); if (!track || !await track.canDecode()) continue;
      const width = await track.getDisplayWidth(), height = await track.getDisplayHeight(), view = closeUp(width, height, project.trims?.[id]), sink = new mb.VideoSampleSink(track);
      for await (const sample of sink.samplesAtTimestamps(wanted.filter(w => w.id === id).map(w => Math.max(0, w.at - .12)).sort((a, b) => a - b))) {
        if (!sample) continue;
        try {
          signal.throwIfAborted();
          sample.draw(small, view.x, view.y, view.width, view.height, 0, 0, 192, 108);
          const score = appeal(small);
          if (best && score <= best.score) continue;
          const ctx: Context = best?.ctx ?? sheet(WIDTH, HEIGHT); sample.draw(ctx, view.x, view.y, view.width, view.height, 0, 0, WIDTH, HEIGHT); best = { ctx, score };
        } finally { sample.close(); }
      }
    } finally { input.dispose(); }
  }
  if (!best) throw new Error('Для обложки не нашлось кадра.');
  await loadSubtitleFont();
  const logo = await markOf(signal);
  const out = paint(best.ctx.canvas, plainWords(facts, seed, sight, title), COLOURS[Math.floor(next() * COLOURS.length)], logo);
  logo?.close();
  const blob = await new Promise<Blob | null>(done => out.canvas.toBlob(done, 'image/jpeg', .92));
  if (!blob) throw new Error('Обложка не записалась.');
  return blob;
}

function paint(frame: HTMLCanvasElement, words: readonly [string, string], [light, deep]: readonly [string, string], logo: ImageBitmap | null): Context {
  const ctx = sheet(WIDTH, HEIGHT);
  ctx.filter = 'contrast(1.16) saturate(1.42) brightness(1.06)'; ctx.drawImage(frame, 0, 0); ctx.filter = 'none';
  // Soft light around the middle, darkness at the edges and under the words.
  ctx.globalCompositeOperation = 'soft-light';
  const glow = ctx.createRadialGradient(700, 300, 40, 700, 300, 620); glow.addColorStop(0, 'rgba(255,255,255,.5)'); glow.addColorStop(1, 'rgba(0,0,0,.35)'); ctx.fillStyle = glow; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalCompositeOperation = 'source-over';
  const edge = ctx.createRadialGradient(700, 300, 380, 640, 360, 860); edge.addColorStop(0, 'rgba(4,6,14,0)'); edge.addColorStop(1, 'rgba(4,6,14,.72)'); ctx.fillStyle = edge; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const low = ctx.createLinearGradient(0, 300, 260, 740); low.addColorStop(0, 'rgba(4,6,14,0)'); low.addColorStop(1, 'rgba(4,6,14,.82)'); ctx.fillStyle = low; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const font = (size: number) => `900 ${size}px "Unbounded Captions", "Arial Black", Arial, sans-serif`;
  const fit = (text: string, most: number, width: number) => { ctx.font = font(100); return Math.min(most, 100 * width / ctx.measureText(text).width); };
  ctx.save(); ctx.translate(BOX.x, BOX.bottom); ctx.rotate(-.045); ctx.lineJoin = 'round'; ctx.textBaseline = 'alphabetic';
  const large = fit(words[1], 178, BOX.width), top = fit(words[0], Math.min(118, large * .86), BOX.width * .9), rows = [{ text: words[1], size: large, y: 0 }, { text: words[0], size: top, y: -large * .92 }];
  for (const { text, size, y } of rows.reverse()) {
    ctx.font = font(size); ctx.lineWidth = size * .26; ctx.strokeStyle = '#06080f'; ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = size * .2; ctx.shadowOffsetY = size * .08; ctx.strokeText(text, 0, y); ctx.shadowColor = 'transparent';
    if (text === words[1]) { const fill = ctx.createLinearGradient(0, y - size * .76, 0, y); fill.addColorStop(0, light); fill.addColorStop(1, deep); ctx.fillStyle = fill; } else ctx.fillStyle = '#fff';
    ctx.fillText(text, 0, y);
  }
  ctx.restore();
  // The mark stands in the upper left corner, on a soft shade of its own.
  if (logo) { const w = 230, h = w * BRAND_LOGO_HEIGHT / BRAND_LOGO_WIDTH, shade = ctx.createRadialGradient(160, 70, 10, 160, 70, 220); shade.addColorStop(0, 'rgba(4,6,14,.55)'); shade.addColorStop(1, 'rgba(4,6,14,0)'); ctx.fillStyle = shade; ctx.fillRect(0, 0, 420, 300); ctx.drawImage(logo, 38, 32, w, h); }
  return ctx;
}
