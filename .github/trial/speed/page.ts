// The page of the measurement: gives a clip to one of the two readers of the ammo counter and tells how long it took and what it saw.
const files = new Map<string, File>();
(window as any).read = async (worker: string, url: string, pieces: { start: number; end: number }[], joints: number[]) => {
  if (!files.has(url)) { files.clear(); files.set(url, new File([await (await fetch(url)).arrayBuffer()], 'clip.mp4', { type: 'video/mp4' })); }
  const file = files.get(url)!, begun = performance.now(), w = new Worker('/' + worker + '.js', { type: 'module' });
  let seen: unknown = null;
  await new Promise<void>((done, fail) => { setTimeout(() => fail(new Error('too long')), 300000); w.onerror = e => fail(new Error(e.message)); w.onmessage = ({ data }) => { if (data.type === 'job') seen = data.seen; else if (data.type === 'done') done(); }; w.postMessage({ jobs: [{ file, pieces, joints }] }); });
  const ms = performance.now() - begun; let stats: unknown = null;
  if (worker === 'check') stats = await new Promise(done => { w.onmessage = ({ data }) => done(data); w.postMessage({ stats: true }); });
  w.terminate(); const text = JSON.stringify(seen), hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].slice(0, 6).map(v => v.toString(16).padStart(2, '0')).join('');
  const list = (seen ?? []) as { from: string | null; bursts: { shots: unknown[] }[] }[];
  return { ms, hash, from: list.map(s => s.from), shots: list.flatMap(s => s.bursts.flatMap(b => b.shots)).length, stats };
};
