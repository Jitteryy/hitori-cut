// Made-up frames in every format, with odd and cut-out sizes and other colours: drawn by the new way and by the old one, all points compared.
import { VideoSample } from 'mediabunny';
import { partDrawer } from '../../../src/auto/sound/part';
import { glowBox } from '../../../src/auto/sound/flash';
type Rect = { x: number; y: number; width: number; height: number };
const PLANES: Record<string, [number, number, number][]> = { // per plane: divide width, divide height, values a point
  I420: [[1, 1, 1], [2, 2, 1], [2, 2, 1]], I420A: [[1, 1, 1], [2, 2, 1], [2, 2, 1], [1, 1, 1]], I422: [[1, 1, 1], [2, 1, 1], [2, 1, 1]], I444: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], NV12: [[1, 1, 1], [2, 2, 2]],
  RGBA: [[1, 1, 4]], RGBX: [[1, 1, 4]], BGRA: [[1, 1, 4]], BGRX: [[1, 1, 4]], I420P10: [[1, 1, 1], [2, 2, 1], [2, 2, 1]], I420P12: [[1, 1, 1], [2, 2, 1], [2, 2, 1]], I422P10: [[1, 1, 1], [2, 1, 1], [2, 1, 1]], I444P10: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], P010: [[1, 1, 1], [2, 2, 2]],
};
const SIZES: [string, number, number, Rect][] = [
  ['1920x1080', 1920, 1088, { x: 0, y: 0, width: 1920, height: 1080 }], ['1280x720', 1280, 720, { x: 0, y: 0, width: 1280, height: 720 }], ['1600x716', 1600, 720, { x: 0, y: 0, width: 1600, height: 716 }], ['1556x720', 1568, 720, { x: 0, y: 0, width: 1556, height: 720 }],
  ['1279x719 odd', 1280, 720, { x: 0, y: 0, width: 1279, height: 719 }], ['cut 16,8 1264x704', 1296, 720, { x: 16, y: 8, width: 1264, height: 704 }], ['cut 2,6 1270x706', 1296, 720, { x: 2, y: 6, width: 1270, height: 706 }],
];
const COLOURS: [string, any][] = [['none', undefined], ['bt709', { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }], ['601 full', { primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m', fullRange: true }], ['pq', { primaries: 'bt2020', transfer: 'pq', matrix: 'bt2020-ncl', fullRange: false }], ['hlg', { primaries: 'bt2020', transfer: 'hlg', matrix: 'bt2020-ncl', fullRange: false }]];
let area = 0; const paint = OffscreenCanvasRenderingContext2D.prototype.drawImage;
OffscreenCanvasRenderingContext2D.prototype.drawImage = function (this: any, ...a: any[]) { const r = a[0].visibleRect; if (r) area = r.width * r.height; return (paint as any).apply(this, a); } as any;
const sheet = (w: number, h: number) => { const c = new OffscreenCanvas(w, h).getContext('2d', { alpha: false, willReadFrequently: false })!; c.imageSmoothingQuality = 'medium'; return c; };
/** Noise, slopes and hard edges, other ones in every frame. */
function buffer(format: string, w: number, h: number, seed: number) {
  const planes = PLANES[format], deep = /P1[02]$|P010/.test(format), top = /P12/.test(format) ? 4095 : deep ? 1023 : 255, shift = format === 'P010' ? 6 : 0, count = planes.reduce((n, [a, b, c]) => n + Math.ceil(w / a) * Math.ceil(h / b) * c, 0), data = deep ? new Uint16Array(count) : new Uint8Array(count); let at = 0, r = seed * 7919 + 13;
  planes.forEach(([a, b, c], p) => { const pw = Math.ceil(w / a) * c, ph = Math.ceil(h / b); for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { r = Math.imul(r, 1103515245) + 12345 | 0; const edge = ((x * a >> 3) + (y * b >> 3) + seed) % 5 === 0 ? .55 : 0, slope = ((x / pw + y / ph + seed * .07 + p * .3) % 1) * .35, v = Math.min(1, slope + edge + (r >>> 24) / 255 * .1); data[at++] = Math.round((c === 4 && (x & 3) === 3 ? 1 : v) * top) << shift; } });
  return data;
}
(window as any).matrix = async (frames: number) => {
  const rows: Record<string, { cases: number; drawings: number; short: number; changed: number; most: number; own: number; where: string[] }> = {}, missing = new Set<string>();
  if (typeof VideoFrame === 'undefined') return { rows, missing: ['VideoFrame'] };
  const one = (name: string, make: (i: number) => VideoFrame, { width, height }: Rect, rotation?: 90) => {
    const row = rows[name] ??= { cases: 0, drawings: 0, short: 0, changed: 0, most: 0, own: 0, where: [] }, k = height / 720, g = glowBox(width, height), panel = [width * .42, height * .86, 176 * k, 55 * k] as const;
    const parts = [{ from: [panel[0], panel[1] + panel[3] - .16 * panel[2], .4 * panel[2], .16 * panel[2]], w: 80, h: 32 }, { from: [g.x, g.y, g.width, g.height], w: 96, h: 54 }, { from: [...panel], w: 64, h: 20 }].map(p => { const a = sheet(p.w, p.h * 32); return { ...p, a, b: sheet(p.w, p.h * 32), c: sheet(p.w, p.h * 32), draw: partDrawer(a) }; });
    row.cases++;
    for (let i = 0; i < frames; i++) { const sample = new VideoSample(make(i), { timestamp: i / 60, ...(rotation ? { rotation } : {}) } as any); try { for (const [part, { from, w, h, a, b, c, draw }] of parts.entries()) {
      const to = [0, i % 32 * h, w, h] as const; (sample as any).draw(c, ...from, ...to); draw(sample, from as any, to); const used = area; (sample as any).draw(b, ...from, ...to); row.drawings++; if (used < area) row.short++;
      const p = a.getImageData(...to).data, q = b.getImageData(...to).data; let n = 0; for (let j = 0; j < p.length; j++) if (p[j] !== q[j]) { n++; row.most = Math.max(row.most, Math.abs(p[j] - q[j])); } if (n) { row.changed++; if (row.where.length < 8) row.where.push(`frame ${i} part ${part}`); }
      // The control: the browser's own old drawing, made before and after the new one.
      const o = c.getImageData(...to).data; if (o.some((v, j) => v !== q[j])) row.own++;
    } } finally { sample.close(); } }
  };
  for (const format of Object.keys(PLANES)) for (const [size, cw, ch, visibleRect] of SIZES) {
    const bufs = Array.from({ length: 6 }, (_, i) => buffer(format, cw, ch, i));
    for (const [colour, colorSpace] of size === '1280x720' ? COLOURS : COLOURS.slice(0, 1)) {
      const make = (i: number) => new VideoFrame(bufs[i % 6], { format: format as VideoPixelFormat, codedWidth: cw, codedHeight: ch, visibleRect, timestamp: i * 16667, ...(colorSpace ? { colorSpace } : {}) });
      try { make(0).close(); } catch { missing.add(size.startsWith('cut') ? format + ' ' + size : format); continue; }
      try { one(format, make, visibleRect); if (size === '1280x720' && !colorSpace) one(format + ' turned', make, { x: 0, y: 0, width: 720, height: 1280 }, 90); } catch (e) { missing.add(format + ' ' + size + ' ' + colour + ': ' + String(e).slice(0, 80)); }
    }
    await new Promise(r => setTimeout(r));
  }
  // A frame that lives on the graphics card, where there is one: made of a canvas, its format may be null.
  const c = sheet(1280, 720); let format: string | null = ''; const made = (i: number) => { for (let n = 0; n < 60; n++) { c.fillStyle = `hsl(${(n * 47 + i * 31) % 360} 70% ${(n * 13) % 100}%)`; c.fillRect(n * 97 % 1280, n * 53 % 720, 160, 90); } const f = new VideoFrame(c.canvas, { timestamp: i * 16667, alpha: 'discard' } as any); format = f.format; return f; };
  try { one('canvas', made, SIZES[1][3]); rows['canvas ' + format] = rows.canvas; delete rows.canvas; } catch (e) { missing.add('canvas: ' + String(e).slice(0, 80)); }
  return { rows, missing: [...missing] };
};
