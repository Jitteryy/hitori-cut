import { execSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
mkdirSync('look', { recursive: true });
const URL_ = 'http://127.0.0.1:5178/hitori-cut/', wait = ms => new Promise(r => setTimeout(r, ms));
const server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5178'], { shell: true, stdio: 'inherit' });
for (let i = 0; i < 180; i++) { try { if ((await fetch(URL_)).ok) break; } catch {} await wait(500); }
const start = async () => { const c = await chromium.launchPersistentContext(process.env.RUNNER_TEMP + '/profile', { channel: 'chrome', headless: true, viewport: { width: 1366, height: 768 }, locale: 'ru-RU' }); await c.route(u => u.hostname !== '127.0.0.1', r => r.abort()); return c; };
const kill = async () => { try { execSync('taskkill /F /T /IM chrome.exe', { stdio: 'ignore' }); } catch {} await wait(2500); };
const text = page => page.evaluate(() => document.querySelector('.resume')?.innerText ?? null), say = (...a) => console.log('>>', ...a.map(x => typeof x === 'string' ? x : JSON.stringify(x)));
const wish = (page, w) => page.evaluate(w => localStorage.setItem('hitori-cut:wish:v1', JSON.stringify({ beat: Date.now() - 3600_000, tries: 0, ...w })), w);
let context = await start(), page = await context.newPage(); page.on('pageerror', e => say('PAGE ERROR', e.message));
await page.goto(URL_, { waitUntil: 'commit', timeout: 120000 }); await page.waitForSelector('.topbar', { timeout: 120000 }); await wait(1500); say('nothing left:', await text(page));
say('room', await page.evaluate(async () => {
  const { roomFor, reserve, NEED } = await import('/hitori-cut/src/room.ts'), { folder } = await import('/hitori-cut/src/youtube/render.ts'), out = {};
  let t = performance.now(); out.film = String(await roomFor(NEED.film.best, NEED.film.originals, folder, null)); out.filmMs = Math.round(performance.now() - t);
  t = performance.now(); out.own = String(await roomFor(NEED.film.best, NEED.film.originals, folder, await folder())); out.ownMs = Math.round(performance.now() - t);
  t = performance.now(); try { const end = await reserve(await folder(), 5e12); out.huge = end ? 'fits' : 'no room'; await end?.(); } catch (e) { out.huge = e.name + ' ' + e.message; } out.hugeMs = Math.round(performance.now() - t);
  const names = []; for await (const n of (await folder()).keys()) names.push(n); out.left = names; const e = await navigator.storage.estimate(); out.estimate = [e.quota, e.usage]; return out;
}));
// A folder of the page's own disk plays the person's folder.
say('folder', await page.evaluate(async () => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Готовые', { create: true }); window.showDirectoryPicker = async () => root;
  const { saveFolder } = await import('/hitori-cut/src/save-folder.ts'), { linkVideo } = await import('/hitori-cut/src/video-archive.ts');
  await saveFolder.choose(); const placed = await saveFolder.place([{ name: 'Фильм.mp4', blob: new Blob([new Uint8Array(3e6)], { type: 'video/mp4' }) }], 'Катка'); const v = await linkVideo(placed.video, 'Фильм.mp4', 3e6, 700); window.id = v.id; localStorage.setItem('ne-id', v.id); return [placed.path, v.linked];
}));
// The computer goes off in the middle of a large copy.
void page.evaluate(async () => { const { saveFolder } = await import('/hitori-cut/src/save-folder.ts'), part = new Uint8Array(5e7); await saveFolder.place([{ name: 'Половина.mp4', blob: new Blob(Array(40).fill(part)) }], 'Половина'); }).catch(() => {});
await wait(1500); await wish(page, { kind: 'film', of: 3, made: ['film'], choice: { narrator: true, quality: 'best', music: null } }); const written = Date.now(); say('written', await page.evaluate(() => localStorage.getItem('hitori-cut:wish:v1'))); await wait(+process.env.HOLD || 9000); say('killed after', Date.now() - written); await kill();
context = await start(); page = await context.newPage(); page.on('pageerror', e => say('PAGE ERROR', e.message)); await page.goto(URL_); await page.waitForSelector('.resume', { timeout: 20000 }).catch(async () => { say('NO CARD', await page.evaluate(() => [localStorage.getItem('hitori-cut:wish:v1'), localStorage.length, document.body.innerText.slice(0, 600)])); await page.screenshot({ path: 'look/0-no-card.png' }); process.exit(1); }); await wait(1200);
say('after the crash:', await text(page)); await page.screenshot({ path: 'look/1-offer.png' });
say('left in the folder', await page.evaluate(async () => { const all = {}, root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Готовые'); for await (const [n, h] of root.entries()) { all[n] = []; for await (const [f, x] of h.entries()) all[n].push([f, (await x.getFile()).size]); } const { loadVideo } = await import('/hitori-cut/src/video-archive.ts'); return [all, 'linked film', (await loadVideo(localStorage.getItem('ne-id'))).size, localStorage.getItem('hitori-cut:folder-writing:v1')]; }));
await wait(11000); say('went on by itself:', await text(page), await page.evaluate(() => document.querySelector('.auto-working')?.innerText)); await page.screenshot({ path: 'look/2-going.png' });
const second = await context.newPage(); await second.goto(URL_); await wait(3000); say('second tab offers:', await text(second)); await second.locator('.auto-go').first().click(); await wait(2500); say('second tab after the press:', await second.evaluate(() => document.querySelector('.stage-note')?.innerText ?? document.querySelector('.auto-working')?.innerText)); await second.screenshot({ path: 'look/3-second.png' }); await second.close();
await page.locator('.auto-working footer button').click(); await wait(1500); say('stopped, wish:', await page.evaluate(() => localStorage.getItem('hitori-cut:wish:v1')));
// A folder that has to be allowed again.
await wish(page, { kind: 'reel', of: 0, made: ['a', 'b'] }); await page.addInitScript(() => { FileSystemDirectoryHandle.prototype.queryPermission = async () => 'prompt'; }); await page.reload(); await page.waitForSelector('.resume'); await wait(800); say('folder asks:', await text(page)); await page.screenshot({ path: 'look/4-folder.png' });
await page.locator('.resume .btn.plain').click(); await wait(500); say('refused:', await text(page), await page.evaluate(() => localStorage.getItem('hitori-cut:wish:v1')));
await page.setViewportSize({ width: 390, height: 800 }); await wish(page, { kind: 'reel', of: 5, made: ['a'] }); await page.reload(); await page.waitForSelector('.resume'); await wait(800); await page.screenshot({ path: 'look/5-phone.png' });
await kill(); try { execSync(`taskkill /F /T /PID ${server.pid}`, { stdio: 'ignore' }); } catch {} process.exit(0);
