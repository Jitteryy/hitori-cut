// node film.mjs <folder> <k> <of>: opens the built site in Chrome and presses its one button, with the real feed. MODE film or reel, QUALITY 720 or 1080.
// Reels need narrations: they are put together out of the site's own recorded lines, and the site's own tunes go with them. Nothing of the owner's is here.
// The public log gets only the stage and the percent; run.log in the folder, which leaves encrypted, gets everything.
import { execFileSync } from 'node:child_process'; import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'; import { createServer } from 'node:http'; import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
const [out, k, of] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])], { QUALITY = '720', MODE = 'film' } = process.env, now = () => new Date().toISOString().slice(11, 19);
const log = (...a) => appendFileSync(out + '/run.log', [now(), ...a].join(' ') + '\n'), say = (...a) => { log(...a); console.log(now(), ...a); };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ogg': 'audio/ogg' };
const server = createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/hitori-cut/, ''), f = join('dist', p === '/' || !p ? 'index.html' : p);
  if (!existsSync(f) || !statSync(f).isFile()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'content-length': statSync(f).size }); createReadStream(f).pipe(r);
}).listen(5190, '127.0.0.1');
const started = Date.now(), minutes = () => Math.round((Date.now() - started) / 6000) / 10, context = await chromium.launchPersistentContext(out + '/../profile', { channel: 'chrome', headless: true, viewport: { width: 1440, height: 900 }, acceptDownloads: true, args: ['--mute-audio', '--enable-precise-memory-info'] });
let failed = false, page;
const shot = async (name, full) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage: !!full }).catch(e => log('no picture', name, String(e).slice(0, 200))); };
const phone = async (name) => { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500); await shot(name, true); await page.setViewportSize({ width: 1440, height: 900 }); };
const ORDER = {};
/** Two narrations of 14 to 22 seconds out of the lines of the films, each line cut out of its file by its bytes. */
function narrations() {
  const { files, lines } = JSON.parse(readFileSync('src/youtube/narrator-pack.json', 'utf8')), dir = out + '/../voices', all = Object.keys(lines), of = kind => all.filter(id => id.startsWith(kind + '-')); mkdirSync(dir, { recursive: true });
  return (MODE === "reel" ? (ORDER.seeds?.[k - 1] ?? [5, 6, 7]) : [0, 1]).map(j => {
    const nth = (kind, i) => { const ids = of(kind); return ids[(i * 5 + (k - 1) * 7 + j * 3) % ids.length]; }, last = nth('end', 0), take = []; let long = lines[last][4] / 48000;
    for (const id of ['boast', 'cheat', 'viewer', 'boast', 'cheat', 'honest', 'boast'].map(nth)) { const s = lines[id][4] / 48000; if (long < 15 && long + s < 22 && !take.includes(id)) { take.push(id); long += s + .15; } }
    take.push(last); const parts = take.map((id, i) => { const [, file, at, bytes] = lines[id], f = `${dir}/${j}-${i}.ogg`; writeFileSync(f, readFileSync('public/narrator/' + files[file].name).subarray(at, at + bytes)); return f; }), mp3 = `${dir}/озвучка ${j + 1}.mp3`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...parts.flatMap(f => ['-i', f]), '-filter_complex', parts.map((_, i) => `[${i}:a]apad=pad_dur=0.15[p${i}];`).join('') + parts.map((_, i) => `[p${i}]`).join('') + `concat=n=${parts.length}:v=0:a=1`, '-b:a', '192k', mp3]); log('narration', j + 1, take.join(' '), long.toFixed(1) + ' s'); return mp3;
  });
}
// What the finished shorts were made of up to order 50. Those machines were all new visitors, so they all took the same best kills: for the next machine that counts as one reel. Only the first clip has given a second one with other kills.
const MADE = { upTo: 50, reels: { '3xi8wntpjfuupb4': 2, '3xfvvuignnn4kra': 1, '3x2cp7jj24drnay': 1, '3xai2j7b4nprke6': 1, '3xwc4rtuzhe4h54': 1, '3x53xkrfzcaj5fc': 1, '3xrahed3g2sp5z4': 1, '3xii86njmri6ye4': 1, '3xqe6getxgk7q7e': 1, '3xrvtu3raj4qbje': 1, '3xk8pikjk85vw7s': 1 } };
// Shorts, for an order without a list: the clips already used in finished ones and those with foreign words in the picture stay out, every machine has its own.
const SHORTS = [['3xrvtu3raj4qbje', '3xmc4dj3ce54piq'], ['3xp89uivb6dyjjg', '3x3cy77gjw7bnhy', '3xi8bn8mqgm63ju'], ['3x53xkrfzcaj5fc', '3xddvwiwksb3mnw', '3xii86njmri6ye4']];
/** How many reels earlier orders have made of the clips of this machine. The site opens as for a new visitor, so somebody has to tell it, or it would take the same kills again. An order can say it itself with "made"; one with "trial" is only for looking at and uses nothing up. */
async function madeBefore() {
  const repo = process.env.GITHUB_REPOSITORY ?? 'Jitteryy/hitori-cut', mine = Number(process.env.GITHUB_RUN_NUMBER ?? 0), token = process.env.GITHUB_TOKEN, listOf = (order, i) => [...new Set(order.clips?.[i] ?? SHORTS[i % 3])];
  const times = Object.fromEntries(listOf(ORDER, k - 1).map(id => [id, MADE.reels[id] ?? 0])), count = list => { for (const id of list) if (id in times) times[id]++; };
  if (Object.keys(times).every(id => id in (ORDER.made ?? {}))) return { ...times, ...ORDER.made };
  const get = async (url, headers) => { for (let i = 1; ; i++) try { const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) }); if (r.status === 404) return undefined; if (r.ok) return await r.json(); throw new Error(url.slice(0, 120) + ' ' + r.status); } catch (e) { if (i === 5) throw e; await new Promise(r => setTimeout(r, 4000 * i)); } };
  const api = path => get(`https://api.github.com/repos/${repo}/actions/${path}`, token ? { authorization: 'Bearer ' + token } : {}), runs = [];
  for (let page = 1; ; page++) { const { workflow_runs: some = [] } = await api(`workflows/film.yml/runs?per_page=100&page=${page}`) ?? {}; runs.push(...some); if (some.length < 100 || some.at(-1).run_number <= MADE.upTo) break; }
  await Promise.all(runs.filter(r => r.run_number > MADE.upTo && r.run_number < mine).map(async run => {
    const order = await get(`https://raw.githubusercontent.com/${repo}/${run.head_sha}/.github/trial/order.json`); if (!order) { log('order', run.run_number, 'cannot be read any more'); return; }
    if (order.mode !== 'reel' || order.trial || !Array.from({ length: order.films }, (_, i) => listOf(order, i)).flat().some(id => id in times)) return;
    // A machine that made nothing has used nothing. One that is still at work will use what it was given.
    const { jobs = [] } = await api(`runs/${run.id}/jobs?per_page=50`) ?? {};
    for (let i = 0; i < order.films; i++) { const job = jobs.find(j => j.name.includes(`(${i + 1})`)); if (job ? job.conclusion === 'success' || !job.conclusion : run.status !== 'completed') count(listOf(order, i)); }
  }));
  for (let i = 0; i < k - 1; i++) count(listOf(ORDER, i));
  return { ...times, ...ORDER.made };
}
async function reels() {
  const tunes = readdirSync('public/music').filter(f => f.endsWith('.ogg')).slice(0, 3).map((f, i) => ({ name: `музыка ${i + 1}.ogg`, mimeType: 'audio/ogg', buffer: readFileSync('public/music/' + f) })), voices = narrations().map((f, i) => ({ name: `озвучка ${i + 1}.mp3`, mimeType: 'audio/mpeg', buffer: readFileSync(f) }));
  if (process.env.VOICE === 'site') await page.getByRole('button', { name: 'Взять голос сайта' }).click(); else { const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.auto-setup .auto-go').click()]); await chooser.setFiles([...voices, ...tunes]); } say('narrations given'); const given = Date.now(); let status = '';
  for (;;) { await page.waitForTimeout(1000); const s = await page.evaluate(() => ({ status: document.querySelector('.auto-setup-work p')?.textContent ?? '', problem: document.querySelector('.auto-setup .auto-problem')?.textContent ?? '', open: !!document.querySelector('.auto-setup') })); if (s.status !== status) log('setup:', status = s.status); if (!s.open) break; if (s.problem || Date.now() - given > 900000) { await shot('page-problem'); throw new Error('narrations: ' + (s.problem || 'too long')); } }
  say(minutes(), 'min, narrations are in'); await shot('page-set'); let text = '';
  const known = () => page.evaluate(() => (JSON.parse(localStorage.getItem('hitori-cut:auto-memory:v1') ?? '{}').reels ?? []).flatMap(r => r.clips));
  for (let n = 1; n <= 2; n++) {
    const before = new Set(await known()), pressed = Date.now(); await page.locator('.auto-go').first().click(); let last = '', told = 0;
    for (;;) {
      await page.waitForTimeout(1000); const s = await page.evaluate(() => ({ working: !!document.querySelector('.auto-working'), stage: document.querySelector('.auto-working h2')?.textContent ?? '', note: document.querySelector('.auto-working>p[role=status]')?.textContent ?? '', percent: document.querySelector('.auto-working>strong')?.textContent ?? '', problem: document.querySelector('.stage-note .auto-problem')?.textContent ?? '', done: !!document.querySelector('.auto-finished') && !!document.querySelector('.auto-download') }));
      if (s.stage !== last) say(minutes(), 'min, reel', n, s.stage || '...'); if (s.stage !== last || Date.now() - told > 15000) { log(s.stage, '|', s.note, s.percent); last = s.stage; told = Date.now(); }
      if (n === 1 && s.working && !existsSync(out + '/page-work.png') && Date.now() - pressed > 30000) await shot('page-work');
      if (!s.working && s.problem) { log('PROBLEM', s.problem); await shot('page-problem'); writeFileSync(out + '/result.txt', text + `reel ${n}: the site says: ${s.problem}\n`); failed = n === 1; return; }
      if (!s.working && s.done && Date.now() - pressed > 4000) break; if (Date.now() - pressed > 25 * 60000) throw new Error('reel ' + n + ' too long');
    }
    await page.waitForTimeout(1500); const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.auto-download').click()]); await d.saveAs(`${out}/reel${n}.mp4`);
    text += `reel ${n}: ${Math.round((Date.now() - pressed) / 6000) / 10} min | ${(await page.locator('.auto-finished').first().innerText()).replace(/\n+/g, ' | ').slice(0, 900)} | ids ${(await known()).filter(i => !before.has(i)).join(' ')}\n`; writeFileSync(out + '/result.txt', text); await shot('page-done' + n); say('reel', n, 'is there');
  }
}
try {
  await context.addInitScript(t => { window.__tune = t; }, ORDER.tune ?? 2);
  await context.addInitScript(k => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Готовые видео', { create: true });
    // The k-th film of a visitor takes the k-th tune.
    if (!/pages\.dev|github\.io/.test(location.host) && !localStorage.getItem('hitori-cut:youtube-stock:v1')) localStorage.setItem('hitori-cut:youtube-stock:v1', JSON.stringify({ films: k + (window.__tune ?? 2) }));
  }, k);
  // A film ordered alone sees the whole feed. Films made side by side do not know of each other, so they share it out, but none gets less than 18 clips.
  const place = id => [...String(id)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  if (MODE === 'reel' && !process.env.SITE) {
    const elsewhere = await madeBefore().catch(e => { throw new Error('earlier orders cannot be read, and without them the same kills would come again: ' + String(e).slice(0, 200)); }), turn = ORDER.seeds?.[k - 1]?.[0] ?? Number(process.env.GITHUB_RUN_NUMBER ?? 0) * 18 + k * 3; log('made before', JSON.stringify(elsewhere), 'number', turn);
    // The number of the reel gives neighbours different titles, and kills that are already in a finished one stay out.
    await context.addInitScript(memory => { if (!localStorage.getItem('hitori-cut:auto-memory:v1')) localStorage.setItem('hitori-cut:auto-memory:v1', JSON.stringify(memory)); }, { turn, elsewhere });
  }
  // GitHub sometimes answers 503 for a minute. The feed is asked for before the page opens and stands in for a bad answer: the site itself waits only 20 seconds.
  let saved; for (let i = 0; i < 20 && !saved; i++) {
    try { const r = await fetch('https://raw.githubusercontent.com/Jitteryy/hitori-cut/metro-index/library.json', { signal: AbortSignal.timeout(20000) }); if (r.ok) saved = await r.json(); } catch {}
    if (!saved) { log('the feed is not there yet', i + 1); await new Promise(r => setTimeout(r, 15000)); }
  }
  const feedOf = async route => {
    let response; for (let i = 1; i < 3; i++) try { response = await route.fetch({ timeout: 6000 }); return { response, feed: await response.json() }; } catch { await new Promise(r => setTimeout(r, 1000 * i)); }
    log('no feed from', route.request().url().slice(0, 120)); if (saved && /library\.json/.test(route.request().url())) return { response: undefined, feed: structuredClone(saved) };
    await (response ? route.fulfill({ response }) : route.abort()); return {};
  };
  if (process.env.SITE) log('the feed as it is'); else if (MODE === 'reel') await context.route(/\/metro-index\/library\.json/, async route => {
    const { response, feed } = await feedOf(route); if (!feed) return; feed.items = feed.items.filter(i => (ORDER.clips?.[k - 1] ?? SHORTS[(k - 1) % 3]).includes(i.id)); log('shorts out of', feed.items.length); await route.fulfill({ response, json: feed });
  }); else if (of === 1 || ORDER.clips) await context.route(/\/metro-index\/library\.json/, async route => {
    const ONLY = ['3xrvtu3raj4qbje', '3xk8pikjk85vw7s', '3xp89uivb6dyjjg', '3xmc4dj3ce54piq', '3x53xkrfzcaj5fc', '3xrahed3g2sp5z4', '3xsez23vzew5ndi'], { response, feed } = await feedOf(route); if (!feed) return; feed.items = feed.items.filter(i => (ORDER.clips?.[k - 1] ?? ONLY).includes(i.id)); log('film out of', feed.items.length); await route.fulfill({ response, json: feed });
  }); else if (of > 1) await context.route(/\/metro-index\/(library|matches)\.json/, async route => {
    const { response, feed } = await feedOf(route); if (!feed) return; const all = feed.items?.length ?? 0, groups = Math.max(1, Math.min(of, Math.floor(all / 18)));
    if (all) feed.items = feed.items.filter(i => place(i.id) % groups === (k - 1) % groups); log('feed', new URL(route.request().url()).pathname, all, '->', feed.items?.length);
    await route.fulfill({ response, json: feed });
  });
  page = context.pages()[0] ?? await context.newPage(); page.on('pageerror', e => log('ERR', String(e.stack ?? e).slice(0, 600)));
  page.on('response', r => { if (/\.mp4/.test(r.url())) log('clip', r.status(), /\/([^/]+)\.mp4/.exec(r.url())?.[1]?.slice(0, 40)); else if (r.status() >= 400) log('HTTP', r.status(), r.url().slice(0, 200)); });
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) log('console', m.text().slice(0, 400)); });
  await page.goto(process.env.SITE + '#auto', { waitUntil: 'load' }); await page.waitForTimeout(1500);
  const can = await page.evaluate(async () => { const o = {}; for (const [w, h] of [[1280, 720], [1920, 1080]]) for (const hardwareAcceleration of ['prefer-hardware', 'prefer-software']) for (const codec of ['avc1.64002a', 'avc1.4d002a', 'avc1.42402a']) for (const bitrateMode of ['constant', 'variable']) o[`${h} ${hardwareAcceleration} ${codec} ${bitrateMode}`] = await VideoEncoder.isConfigSupported({ codec, width: w, height: h, framerate: 60, bitrate: 8e6, bitrateMode, latencyMode: 'quality', hardwareAcceleration, avc: { format: 'avc' } }).then(s => s.supported, () => false); return { version: navigator.userAgent, h264: Object.keys(o).filter(x => o[x]), aac: await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 }).then(s => s.supported, () => false) }; });
  say('chrome', /Chrome\/(\d+)/.exec(can.version)?.[1], '| own AAC', can.aac, '| H.264', can.h264.join(', ') || 'none');
  if (!await page.locator('.montage-kinds').count()) await page.getByRole('button', { name: /монтаж/i }).or(page.getByRole('link', { name: /монтаж/i })).first().click();
  await page.locator('.montage-kinds button').nth(MODE === 'film' ? 1 : 0).click(); await page.waitForTimeout(800); await shot('page-empty'); await phone('page-empty-phone');
  if (MODE === 'reel') { await reels(); throw 'done'; }
  await page.getByLabel('Качество').selectOption(QUALITY === '1080' ? 'best' : 'light');
  if (/github/.test(process.env.SITE) && await page.locator('.save-folder button').count()) { await page.locator('.save-folder button').first().click(); await page.waitForTimeout(700); }
  await shot('page-set'); log('page:', (await page.locator('#auto-panel').innerText()).replace(/\n+/g, ' | ').slice(0, 600)); const pressed = Date.now(); await page.locator('.auto-go').first().click();
  let last = '', told = 0, heap = 0, shown = false;
  for (;;) {
    await page.waitForTimeout(1000);
    const s = await page.evaluate(() => ({ stage: document.querySelector('.auto-working h2')?.textContent ?? '', note: document.querySelector('.auto-working>p:not(.film-chain)')?.textContent ?? '', percent: document.querySelector('.auto-working>strong')?.textContent ?? '', problem: document.querySelector('.stage-note p')?.textContent ?? '', done: !!document.querySelector('.film-all'), heap: performance.memory?.usedJSHeapSize ?? 0 }));
    heap = Math.max(heap, s.heap); if (s.stage !== last) say(minutes(), 'min', s.stage || '...'); if (s.stage !== last || Date.now() - told > 15000) { log(s.stage, '|', s.note, s.percent, Math.round(s.heap / 1e6) + ' MB'); if (Date.now() - told > 60000) console.log(now(), s.percent); last = s.stage; told = Date.now(); }
    if (!shown && Date.now() - pressed > 60000) { shown = true; await shot('page-work'); await phone('page-work-phone'); }
    if (s.done) break;
    if (s.problem && !s.stage) { say('the site stopped with a message, see run.log'); log('PROBLEM', s.problem); writeFileSync(out + '/result.txt', 'NO FILM, the site says: ' + s.problem + '\n'); await shot('page-problem'); failed = true; break; }
    if (Date.now() - pressed > 165 * 60000) { say('too long'); await shot('page-late'); failed = true; break; }
  }
  say('button to film:', Math.round((Date.now() - pressed) / 6000) / 10, 'min, heap up to', Math.round(heap / 1e6), 'MB');
  if (!failed) {
    const facts = async () => (await page.locator('.auto-finished').first().innerText()).replace(/\n+/g, ' | ');
    writeFileSync(out + '/result.txt', `${Math.round((Date.now() - pressed) / 6000) / 10} min from the button to the film | ${(await facts()).slice(0, 400)}\n`);
    await page.waitForTimeout(2500); await shot('page-done'); log('facts', await facts());
    const got = []; page.on('download', d => got.push(d)); await page.locator('.film-all').click(); for (let i = 0; i < 80 && got.length < 6; i++) await page.waitForTimeout(500);
    log('downloads', got.map(d => d.suggestedFilename()).join(' / '));
    for (const d of got) { const n = d.suggestedFilename(), ext = n.split('.').at(-1), c = /Обложка (\d)/.exec(n)?.[1]; await d.saveAs(`${out}/${/^Обложка/.test(n) ? 'cover' + (c ?? 1) : ext === 'mp4' ? 'film' : ext === 'txt' ? 'texts' : ext === 'srt' ? 'subtitles' : 'file' + got.indexOf(d)}.${ext}`); }
    say('files', got.length); await keep();
    // The rest is only looking around: a page that has changed must not spoil the film.
    try {
    for (const [tab, name] of [['Тексты', 'page-texts'], ['Диктор', 'page-words']]) { await page.getByRole('tab', { name: tab }).click(); await page.waitForTimeout(400); await shot(name, true); }
    await page.getByRole('tab', { name: 'Готово' }).click();
    const cover = page.locator('.film-cover img'), old = await cover.getAttribute('src').catch(() => null); if (old) { await page.getByRole('button', { name: 'Другая обложка' }).click(); for (let i = 0; i < 90 && await cover.getAttribute('src') === old; i++) await page.waitForTimeout(500); log('another cover', await cover.getAttribute('src') !== old); await shot('page-done2'); }
    await phone('page-done-phone');
    } catch (e) { log('looking around stopped', String(e).slice(0, 400)); }
    await keep();
    async function keep() { writeFileSync(out + '/kept.json', JSON.stringify(await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([n]) => /youtube/.test(n)).map(([n, v]) => [n, JSON.parse(v)]))), null, 1)); }
  }
} catch (e) { if (e !== 'done') { const done = MODE === 'reel' && existsSync(out + '/result.txt') ? readFileSync(out + '/result.txt', 'utf8') : ''; failed = !done; writeFileSync(out + '/result.txt', done + (MODE === 'reel' ? 'the machine stopped, the site says: ' : 'FAILED: ') + String(e).slice(0, 400) + '\n'); log('FAILED', e.stack ?? e); console.log(now(), 'failed, see run.log'); if (page) await shot('page-failed'); } } finally { await context.close().catch(() => {}); server.close(); }
process.exit(failed ? 1 : 0);
