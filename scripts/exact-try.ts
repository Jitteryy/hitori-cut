import { readFileSync, writeFileSync } from 'node:fs';
import { lookedAt } from '../src/youtube/runner';
import { closer, firstLook, open, overlays, watch } from './metro-exact';
const lib = JSON.parse(readFileSync('library.json', 'utf8')).items as { id: string; p: string }[];
for (const id of process.argv.slice(2)) {
  const took: Record<string, number> = {}; let t = performance.now(); const lap = (n: string) => { const now = performance.now(); took[n] = Math.round(now - t) / 1000; t = now; };
  const data = new Uint8Array(await (await fetch(lib.find(i => i.id === id)!.p, { headers: { 'User-Agent': 'Mozilla/5.0' } })).arrayBuffer()); writeFileSync('clip.mp4', data); lap('download');
  const v = (await open('clip.mp4'))!; lap('open'); const { scan, still } = await firstLook(v, id); lap('scan'); const exact = await closer(v, scan!); lap('closer'); const pieces = lookedAt(scan!), names = await overlays(v, pieces); lap('wide'); const seen = await watch(v, exact.duration, exact.cuts); lap('shots');
  writeFileSync(`node-${id}.json`, JSON.stringify({ size: data.length, took, scan, exact, pieces, names, still, watched: seen }, (k, x) => x instanceof Float32Array ? Array.from(x, y => Math.round(y * 100) / 100) : x));
  console.log(id, data.length, JSON.stringify(took), scan!.events.length, 'events', seen.flatMap(s => s.seen.bursts.flatMap(b => b.shots)).length, 'shots');
}
