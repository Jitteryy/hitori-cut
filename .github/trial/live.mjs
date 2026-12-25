// node live.mjs <folder> <site> <visit|feed|editor|offline>: a new visitor on the public site, in a real Chrome with an empty profile. The public log gets only short results.
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
const [out, site, what] = process.argv.slice(2), t0 = Date.now(), sec = () => ((Date.now() - t0) / 1000).toFixed(1); mkdirSync(out, { recursive: true });
const log = (...a) => appendFileSync(out + '/run.log', [sec(), ...a].join(' ') + '\n'), say = (...a) => { log(...a); console.log(sec(), ...a); }; let bad = 0; const wrong = (...a) => { bad++; say('WRONG', ...a); };
const context = await chromium.launchPersistentContext(out + '/../profile-' + what, { channel: 'chrome', headless: true, locale: 'ru-RU', viewport: { width: 1440, height: 900 }, acceptDownloads: true, args: ['--mute-audio'] });
const page = context.pages()[0] ?? await context.newPage(); page.setDefaultTimeout(20000);
const errors = []; page.on('pageerror', e => { errors.push('page ' + String(e.stack ?? e).slice(0, 400)); }); page.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text().slice(0, 300)); }); page.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + r.url().slice(0, 160)); });
let n = 0; const shot = async (name, p = page) => p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }).catch(e => log('no picture', name, String(e).slice(0, 100)));
const tab = async (id, p = page) => { await p.locator('#tab-' + id).click(); await p.waitForTimeout(900); };
const wide = async (name, p = page) => { const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); if (w[0] > w[1] + 1) wrong(name, 'is wider than the window', w.join('>')); };
const probe = f => { const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f])); return { s: +(+j.format.duration).toFixed(2), mb: +(statSync(f).size / 1e6).toFixed(1), v: j.streams.filter(x => x.codec_type === 'video').map(x => `${x.codec_name} ${x.width}x${x.height} ${x.avg_frame_rate}`).join(), a: j.streams.filter(x => x.codec_type === 'audio').map(x => `${x.codec_name} ${x.sample_rate}`).join() }; };
const own = (name, seconds, hz) => { const f = `${out}/../${name}`; execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=s=1920x1080:r=60:d=${seconds}`, '-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=48000:duration=${seconds}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '60', '-c:a', 'aac', '-shortest', f]); return f; };
const saved = async (press, name) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 240000 }), press()]); const f = `${out}/${name}.mp4`; await d.saveAs(f); const p = probe(f); say(name, d.suggestedFilename(), JSON.stringify(p)); return p; };
/** Own recording into the editor, one cut, an MP4 out of it. */
async function edit(name) {
  await tab('edit'); await page.locator('#video-input').setInputFiles(own(name + '-own.mp4', 9, 440)); await page.locator('.source-row').first().waitFor({ timeout: 60000 }); await page.waitForTimeout(2500); await shot(name + '-open');
  const bar = page.locator('input[aria-label="Перемотка монтажа"]'), long = Number(await bar.getAttribute('max')); if (Math.abs(long - 9) > .2) wrong('the montage lasts', long);
  await page.getByRole('button', { name: 'Смотреть монтаж' }).click(); await page.waitForTimeout(1800); const at = Number(await bar.inputValue()); at > .5 ? say('the preview runs, at', at.toFixed(2)) : wrong('the preview stands still at', at);
  await page.getByRole('button', { name: 'Пауза' }).click().catch(() => {}); await page.getByRole('tab', { name: 'Экспорт' }).click(); await page.waitForTimeout(500); await shot(name + '-settings'); await wide(name);
  const p = await saved(() => page.locator('#bar-right button.solid').click(), name); if (Math.abs(p.s - long) > .3) wrong('the file lasts', p.s, 'and not', long); if (!/h264/.test(p.v) || !/aac/.test(p.a)) wrong('the file is', p.v, p.a);
  await page.waitForTimeout(1500); await shot(name + '-done');
}
const jobs = {
  async visit() {
    const lazy = Date.now(); await page.goto(site, { waitUntil: 'load' }); await page.locator('#tab-auto').waitFor(); say('opened in', Date.now() - lazy, 'ms,', await page.evaluate(() => [...document.scripts].map(s => s.src.split('/').pop()).join())); await page.waitForTimeout(1500); await shot('home'); await wide('home');
    for (const id of ['import', 'edit', 'videos', 'auto']) { await tab(id); await shot(id); await wide(id); }
    await page.locator('.montage-kinds button').nth(1).click(); await page.waitForTimeout(700); await shot('film'); const lack = await page.locator('#film-stage').innerText().catch(() => ''); log('film page:', lack.replace(/\n+/g, ' | ').slice(0, 500));
    await page.locator('.montage-kinds button').nth(0).click(); await page.waitForTimeout(500); log('reel page:', (await page.locator('#auto-panel').innerText()).replace(/\n+/g, ' | ').slice(0, 700));
    await page.getByRole('button', { name: 'Ещё', exact: true }).click(); await page.waitForTimeout(400); await shot('menu'); say('menu says', /Версия \S+/.exec(await page.locator('#more-menu').innerText())?.[0]);
    await page.locator('#more-menu button').first().click(); await page.waitForTimeout(500); await shot('other-theme');
    const small = await context.browser()?.newContext?.({}) ?? null; await small?.close?.();
    await page.setViewportSize({ width: 390, height: 844 }); for (const id of ['auto', 'import', 'edit', 'videos']) { await tab(id); await shot('phone-' + id); await wide('phone ' + id); }
  },
  async feed() {
    const t = Date.now(); await page.goto(site + '#import', { waitUntil: 'load' }); await tab('import'); await page.locator('.feed-slide video').first().waitFor({ state: 'attached', timeout: 40000 });
    const plays = () => page.waitForFunction(() => { const r = document.querySelector('.feed-reel')?.getBoundingClientRect(); return [...document.querySelectorAll('.feed-slide video')].some(v => { const b = v.getBoundingClientRect(); return r && b.top >= r.top - 5 && b.top < r.bottom - 50 && v.readyState >= 3 && v.currentTime > .3; }); }, null, { timeout: 30000 });
    await plays().then(() => say('the first clip plays after', Date.now() - t, 'ms'), () => wrong('the first clip does not play')); await shot('feed'); log('about:', (await page.locator('.feed aside').innerText()).replace(/\n+/g, ' | ').slice(0, 400));
    for (let i = 2; i < 5; i++) { const u = Date.now(); await page.getByRole('button', { name: 'Следующий ролик' }).click(); await page.waitForTimeout(400); await plays().then(() => say('clip', i, 'plays after', Date.now() - u, 'ms'), () => wrong('clip', i, 'does not play')); } await shot('feed-later');
    const link = await page.getByRole('link', { name: 'Открыть на Kuaishou' }).getAttribute('href'); say('its link', link?.slice(0, 80));
    await page.locator('.feed-edit').click(); await page.locator('.source-row').first().waitFor({ timeout: 90000 }); await page.waitForTimeout(2500); say('the clip is in the editor'); await shot('clip-in-editor');
    await tab('import'); await page.locator('.feed-link').click(); await page.locator('#ks-manual textarea').first().fill(link); await page.getByRole('button', { name: 'Загрузить', exact: true }).click(); const get = page.locator('a[download]:has-text("Скачать MP4")').first(); await get.waitFor({ timeout: 90000 }); await shot('by-link');
    const p = await saved(() => get.click(), 'original'); if (!p.v || p.s < 5) wrong('the original is', JSON.stringify(p));
  },
  async editor() {
    await page.goto(site + '#edit', { waitUntil: 'load' }); await edit('export'); await tab('videos'); await page.waitForTimeout(1500); await shot('archive'); const n = await page.locator('.archive-list li').count(); n === 1 ? say('one video in the archive') : wrong('videos in the archive:', n);
    if (n) { await saved(() => page.getByRole('button', { name: /^Скачать: / }).first().click(), 'from-archive'); await page.locator('.archive-play').first().click(); await page.waitForTimeout(1500); await shot('archive-open'); }
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2500); await tab('edit'); await shot('after-reload'); log('after a reload:', (await page.locator('#edit-panel').innerText()).replace(/\n+/g, ' | ').slice(0, 400));
  },
  async offline() {
    await page.goto(site, { waitUntil: 'load' }); await page.getByRole('button', { name: 'Ещё', exact: true }).click(); const t = Date.now(); await page.getByRole('button', { name: /Работать без интернета/ }).click(); let last = '';
    for (;;) { await page.waitForTimeout(1000); const s = await page.locator('.offline-status').innerText().catch(() => ''); if (s !== last) log('status:', last = s); if (/Приложение сохранено|обновлена/i.test(s)) break; if (/не |ошиб/i.test(s) && !/Сохраняю/.test(s)) { wrong('offline copy:', s); break; } if (Date.now() - t > 120000) { wrong('the offline copy is still not there:', s); break; } }
    say('copy in', Math.round((Date.now() - t) / 1000), 's, takes', await page.evaluate(async () => Math.round((await navigator.storage.estimate()).usage / 1e6)), 'MB'); await shot('copy'); await context.setOffline(true); errors.length = 0;
    await page.goto('about:blank'); await page.goto(site, { waitUntil: 'load' }); await page.locator('#tab-auto').waitFor(); say('opens without network, online =', await page.evaluate(() => navigator.onLine)); await shot('offline-home'); for (const id of ['import', 'videos']) { await tab(id); await shot('offline-' + id); }
    await edit('offline-export');
  },
};
try { await jobs[what](); } catch (e) { wrong('stopped:', String(e).slice(0, 300)); log(e.stack); await shot('failed'); }
for (const e of [...new Set(errors)]) log('ERR', e); say(what, bad ? bad + ' WRONG' : 'fine', '| messages in the console:', new Set(errors).size);
writeFileSync(out + '/result.txt', `${what} ${site} ${bad ? bad + ' wrong' : 'fine'}\n`); await context.close(); process.exit(bad ? 1 : 0);
