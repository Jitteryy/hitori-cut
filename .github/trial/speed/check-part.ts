// Instead of ./part in one more reader: every single drawing is made by the old way as well, on a sheet of its own, and all points are compared.
import { partDrawer as real } from '../../../src/auto/sound/part';
const stats = { drawings: 0, short: 0, changed: 0, points: 0, most: 0 }; let area = 0, full = 0;
const paint = OffscreenCanvasRenderingContext2D.prototype.drawImage;
OffscreenCanvasRenderingContext2D.prototype.drawImage = function (this: any, ...a: any[]) { const r = a[0].visibleRect; if (r) area = r.width * r.height; return (paint as any).apply(this, a); } as any;
self.addEventListener('message', e => { if ((e.data as any).stats) { e.stopImmediatePropagation(); (self as any).postMessage(stats); } });
export function partDrawer(sheet: OffscreenCanvasRenderingContext2D) {
  const draw = real(sheet), twin = new OffscreenCanvas(sheet.canvas.width, sheet.canvas.height).getContext('2d', { alpha: false, willReadFrequently: false })!; twin.imageSmoothingQuality = 'medium';
  return (sample: any, from: any, to: any) => {
    draw(sample, from, to); const used = area; sample.draw(twin, ...from, ...to); full = area; stats.drawings++; if (used < full) stats.short++;
    const a = sheet.getImageData(...(to as [number, number, number, number])).data, b = twin.getImageData(...(to as [number, number, number, number])).data; let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { n++; stats.most = Math.max(stats.most, Math.abs(a[i] - b[i])); }
    if (n) { stats.changed++; stats.points += n; }
  };
}
