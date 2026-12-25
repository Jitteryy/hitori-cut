// node .github/trial/speed/run.mjs <part>: the old and the new reader of the ammo counter in turn, on clips of the public feed. The log gets numbers only, no picture leaves this machine.
import { execFileSync } from 'node:child_process'; import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'; import { createServer } from 'node:http'; import { join, resolve } from 'node:path'; import { cpus } from 'node:os';
import { build } from 'esbuild'; import { chromium, firefox, webkit } from 'playwright-core';
const part = Number(process.argv[2]), order = JSON.parse(readFileSync('.github/trial/speed/order.json', 'utf8')), here = '.github/trial/speed/', dir = '/tmp/speed'; mkdirSync(dir, { recursive: true });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a), median = v => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const common = { bundle: true, format: 'esm', target: 'es2022', minify: true, logLevel: 'error' }, swap = { name: 'swap', setup(b) { b.onResolve({ filter: /^\.\/part$/ }, a => /shots\.worker/.test(a.importer) ? { path: resolve(here + 'check-part.ts') } : undefined); } };
await build({ ...common, entryPoints: ['src/auto/sound/old.worker.ts'], outfile: dir + '/old.js' }); await build({ ...common, entryPoints: ['src/auto/sound/shots.worker.ts'], outfile: dir + '/new.js' });
await build({ ...common, entryPoints: ['src/auto/sound/shots.worker.ts'], outfile: dir + '/check.js', plugins: [swap] }); for (const n of ['page', 'matrix']) await build({ ...common, format: 'iife', entryPoints: [here + n + '.ts'], outfile: `${dir}/${n}.js` });
writeFileSync(dir + '/index.html', '<!doctype html><title>p</title><script src="page.js"></script><script src="matrix.js"></script>');
createServer((q, r) => { const f = join(dir, q.url === '/' ? 'index.html' : decodeURIComponent(q.url)); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': /js$/.test(f) ? 'text/javascript' : /html$/.test(f) ? 'text/html' : 'video/mp4', 'content-length': statSync(f).size }); createReadStream(f).pipe(r); }).listen(5190, '127.0.0.1');
const GPU = ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-gpu-rasterization'], openChrome = (args = []) => chromium.launch({ channel: 'chrome', headless: true, args });
const visit = async browser => { const page = await browser.newPage(); page.setDefaultTimeout(0); page.on('console', m => { if (['error', 'warning'].includes(m.type())) say('console', m.text().slice(0, 200)); }); page.on('pageerror', e => say('page error', String(e).slice(0, 300))); await page.goto('http://127.0.0.1:5190/'); return page; };
const canvasOf = async browser => { try { const page = await browser.newPage(); await page.goto('chrome://gpu'); await page.waitForTimeout(3000); const text = await page.evaluate(() => { const all = n => [...(n.shadowRoot ? all(n.shadowRoot) : []), ...[...n.childNodes].flatMap(c => c.nodeType === 3 ? [c.data] : all(c))]; return all(document.body).join(' '); }); await page.close(); return (/Canvas\s*:?\s*([A-Za-z ,]+?)(?=\s{2,}|\*|Direct|Canvas out|$)/.exec(text)?.[1] ?? '?').trim().slice(0, 60); } catch (e) { return String(e).slice(0, 80); } };
say('machine', cpus().length, 'x', cpus()[0].model); let bad = 0;
if (part === 1) for (const [name, start] of [['chrome', () => openChrome()], ['chrome, canvas on a graphics card (made up by the processor)', () => openChrome(GPU)], ['firefox', () => firefox.launch()], ['webkit', () => webkit.launch()]]) {
  try {
    const browser = await start(), page = await visit(browser); say('== made-up frames in', name, browser.version(), /chrome/.test(name) ? '| canvas: ' + await canvasOf(browser) : '');
    const { rows, missing } = await page.evaluate(n => window.matrix(n), 24); for (const [format, r] of Object.entries(rows)) { bad += r.changed; say(`  ${format}: ${r.cases} cases, ${r.drawings} drawings, ${r.short} the short way, ${r.changed} differ` + (r.changed ? `, by up to ${r.most}` : '')); } say('  not possible here:', missing.join('; ') || 'nothing'); await browser.close();
  } catch (e) { say('== ' + name, 'FAILED', String(e).slice(0, 400)); }
}
const library = await (async () => { for (let i = 0; ; i++) try { return (await (await fetch('https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-index/library.json')).json()).items; } catch (e) { if (i === 8) throw e; await new Promise(r => setTimeout(r, 10000)); } })();
const three = (start, end) => { const n = Math.max(1, Math.ceil((end - start) / 20 - 1e-6)), step = (end - start) / n; return Array.from({ length: n }, (_, i) => ({ start: start + i * step, end: start + (i + 1) * step })); };
const clips = [];
for (const { id, start, seconds } of order.clips[part - 1]) {
  if (id.startsWith('made-')) { clips.push({ id, url: '/' + id + '.webm', pieces: three(start, start + seconds) }); continue; }
  const item = library.find(i => i.id === id); if (!item) { say(id, 'is not in the feed any more'); continue; }
  for (let i = 0; i < 5; i++) try { const r = await fetch(item.p, { headers: { 'User-Agent': 'Mozilla/5.0' } }); if (!r.ok) throw new Error(r.status); writeFileSync(`${dir}/${id}.mp4`, new Uint8Array(await r.arrayBuffer())); break; } catch (e) { say(id, 'download', String(e).slice(0, 100)); await new Promise(r => setTimeout(r, 8000)); }
  if (!existsSync(`${dir}/${id}.mp4`)) continue;
  const [w, h, rate, long] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate:format=duration', '-of', 'default=nw=1:nk=1', `${dir}/${id}.mp4`]).toString().trim().split(/\s+/), end = Math.min(Number(long) - .1, start + seconds);
  clips.push({ id, url: `/${id}.mp4`, pieces: three(start, end), about: `${w}x${h} ${Math.round(rate.split('/').reduce((a, b) => a / b))} fps, ${(end - start).toFixed(0)} s read` });
}
const result = [], browser = await openChrome(); say('== clips in chrome', browser.version(), '| canvas:', await canvasOf(browser)); let page = await visit(browser);
const read = (p, which, c, pieces = c.pieces) => p.evaluate(a => window.read(...a), [which, c.url, pieces, []]);
for (const c of clips) {
  const made = c.id.startsWith('made-'), checked = await read(page, 'check', c), warm = { old: await read(page, 'old', c), new: await read(page, 'new', c) }, same = new Set([checked.hash, warm.old.hash, warm.new.hash]), s = checked.stats; bad += s.changed;
  say(c.id, c.about ?? '', '| every drawing both ways:', s.drawings, 'drawings,', s.short, 'the short way,', s.changed, 'differ', s.changed ? `(${s.points} values by up to ${s.most})` : '', '| seen by', [...new Set(warm.old.from)].join('+'), warm.old.shots, 'shots');
  const pairs = []; if (!made) for (let i = 0; i < order.pairs; i++) { const t = {}; for (const which of i % 2 ? ['new', 'old'] : ['old', 'new']) { const r = await read(page, which, c); t[which] = r.ms / 1000; same.add(r.hash); } pairs.push(t); say('   pair', i + 1, i % 2 ? 'new first' : 'old first', 'old', t.old.toFixed(1), 'new', t.new.toFixed(1), `${((t.new / t.old - 1) * 100).toFixed(1)} %`); }
  if (same.size > 1) bad++; say('   readings', same.size === 1 ? 'IDENTICAL ' + [...same] : 'DIFFER ' + [...same].join(' ')); if (!pairs.length) continue;
  const change = pairs.map(p => (p.new / p.old - 1) * 100), row = { id: c.id, about: c.about, old: median(pairs.map(p => p.old)), new: median(pairs.map(p => p.new)), change: median(change), from: Math.min(...change), to: Math.max(...change), pairs }; result.push(row);
  say(`   MEDIAN ${c.id} ${c.about}: old ${row.old.toFixed(1)} s, new ${row.new.toFixed(1)} s, in pairs ${row.change.toFixed(1)} % (${row.from.toFixed(1)} to ${row.to.toFixed(1)})`);
}
await browser.close();
// The same with a canvas that belongs to a graphics card. SwiftShader plays the card, so its speed says nothing, only the points and the choice of the way do.
try { const card = await openChrome(GPU); say('== canvas on a graphics card:', await canvasOf(card)); page = await visit(card);
  for (const c of clips.slice(0, 2)) { const pieces = [{ start: c.pieces[0].start, end: c.pieces[0].start + 8 }], a = await read(page, 'check', c, pieces), o = await read(page, 'old', c, pieces), n = await read(page, 'new', c, pieces), s = a.stats; bad += s.changed + (o.hash !== n.hash); say(c.id, s.drawings, 'drawings,', s.short, 'the short way,', s.changed, 'differ', s.changed ? `(${s.points} values by up to ${s.most})` : '', '| readings', o.hash === n.hash ? 'IDENTICAL' : 'DIFFER', o.hash, n.hash, `| old ${(o.ms / 1000).toFixed(1)} s new ${(n.ms / 1000).toFixed(1)} s`); }
  await card.close(); } catch (e) { say('card FAILED', String(e).slice(0, 300)); }
console.log('RESULT ' + JSON.stringify({ part, bad, result })); process.exit(0);
