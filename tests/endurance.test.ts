import assert from 'node:assert/strict';
import test from 'node:test';
import { busyElsewhere, claim } from '../src/one-job';
import { MOST, NEED, noRoom, reserve, roomFor, roomNote, tighter } from '../src/room';
import { COUNTDOWN, createEndurance, MAX_TRIES, readWish, whatHappened, writeWish, type Wish, type World } from '../src/wish';

const NOW = new Date(2026, 11, 25, 8, 0).getTime(), HOUR = 3_600_000;
const memory = () => { const data = new Map<string, string>(); return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) }; };
const wish = (more: Partial<Wish> = {}): Wish => ({ kind: 'reel', of: 10, made: ['a', 'b', 'c'], at: NOW - 9 * HOUR, beat: NOW - 4 * HOUR - 48 * 60_000, tries: 0, hand: [], avoid: [], ...more });
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r)); };
/** Locks of one browser, seen by several tabs. */
function locks() {
  const held = new Set<string>();
  return { request: async (name: string, _o: unknown, work: (lock: { name: string } | null) => unknown) => { if (held.has(name)) return work(null); held.add(name); try { return await work({ name }); } finally { held.delete(name); } }, query: async () => ({ held: [...held].map(name => ({ name })), pending: [] }) } as unknown as LockManager;
}
/** One visit of the page. `die` is the end of the page: nothing of it is ever called again. */
function visit(store = memory(), change: Partial<World> = {}) {
  let clock = NOW, made: string[] = [], hand: string[] = [], finish = () => {};
  const avoided: string[] = [], runs: Wish[] = [], tells = new Set<() => void>(), timers = new Set<{ ms: number; work: () => void }>();
  const page = createEndurance({
    store, now: () => clock, run: w => { runs.push(w); made = [...w.made]; return new Promise<void>(r => { finish = r; }); }, made: () => made, hand: () => hand, avoid: (_k, ids) => { avoided.push(...ids); }, subscribe: (_k, l) => { tells.add(l); return () => { tells.delete(l); }; },
    claim: async () => () => {}, elsewhere: async () => false, busy: () => false, folder: async () => ({ ready: true }), allow: async () => true,
    every: (ms, work) => { const timer = { ms, work }; timers.add(timer); return () => { timers.delete(timer); }; }, ...change,
  });
  return { page, store, runs, tells, timers, avoided, take: (...ids: string[]) => { hand = ids; tells.forEach(t => t()); }, make: (id: string) => { made.push(id); tells.forEach(t => t()); }, end: () => finish(), pass: (seconds: number) => { for (let i = 0; i < seconds; i++) { clock += 1000; for (const t of [...timers]) if (clock % t.ms === NOW % t.ms) t.work(); } }, sleep: (ms: number) => { clock += ms; for (const t of [...timers]) t.work(); } };
}

test('what was asked for is remembered through a crash and forgotten when it is done, stopped or refused', async () => {
  const first = visit(); void first.page.start({ kind: 'reel', of: 5 }); await settle();
  assert.deepEqual(first.runs.map(r => [r.kind, r.of, r.made]), [['reel', 5, []]]); first.make('r1'); first.make('r2');
  assert.deepEqual(readWish(first.store, NOW)?.made, ['r1', 'r2']);
  // The page dies here. The next one goes on with the third.
  const second = visit(first.store); await second.page.look(); const offer = second.page.get().offer!;
  assert.equal(offer.text, 'Работа оборвалась в 08:00, готово 2 из 5.'); assert.equal(offer.next, `Продолжу через ${COUNTDOWN} с.`);
  second.pass(4); assert.equal(second.page.get().offer!.left, COUNTDOWN - 4); assert.equal(second.runs.length, 0);
  second.pass(COUNTDOWN - 4); await settle(); assert.equal(second.page.get().offer, null); assert.equal(second.page.get().doing, 'reel');
  assert.deepEqual([second.runs.length, second.runs[0].made, second.runs[0].tries], [1, ['r1', 'r2'], 1]);
  second.make('r3'); assert.equal(readWish(second.store, NOW)!.tries, 0, 'a finished video is a proof that it works');
  second.end(); await settle(); assert.equal(readWish(second.store, NOW), null); assert.deepEqual([second.timers.size, second.tells.size, second.page.get().doing], [0, 0, null]);
  const third = visit(memory()); writeWish(wish(), third.store); await third.page.look(); third.page.refuse(); await settle(); third.pass(30); await settle();
  assert.deepEqual([third.page.get().offer, third.runs.length, readWish(third.store, NOW)], [null, 0, null]);
});
test('a folder that has to be allowed waits for a press, and the press asks for it', async () => {
  let ready = false, asked = 0; const v = visit(memory(), { folder: async () => ({ ready }), allow: async () => { asked++; return ready = true; } }); writeWish(wish(), v.store); await v.page.look();
  assert.deepEqual([v.page.get().offer!.left, v.page.get().offer!.button], [null, 'Разрешить папку и продолжить']); v.pass(60); await settle(); assert.equal(v.runs.length, 0);
  void v.page.resume(); await settle(); assert.deepEqual([asked, v.runs.length], [1, 1]);
});
test('what breaks every time and what is old does not begin by itself', async () => {
  for (const w of [wish({ tries: MAX_TRIES }), wish({ beat: NOW - 20 * HOUR })]) { const v = visit(); writeWish(w, v.store); await v.page.look(); assert.equal(v.page.get().offer!.left, null); v.pass(60); await settle(); assert.equal(v.runs.length, 0); void v.page.resume(); await settle(); assert.equal(v.runs[0].tries, 0); }
  const v = visit(); writeWish(wish({ beat: NOW - 8 * 24 * HOUR }), v.store); await v.page.look(); assert.equal(v.page.get().offer, null);
});
test('clips that were under the hand twice in a row are left alone, and a crash after the last file is no crash', async () => {
  const store = memory(); let v = visit(store); void v.page.start({ kind: 'film', of: 2, choice: { narrator: true, quality: 'best', music: null } }); await settle(); v.take('x'); v.take('x', 'y'); assert.deepEqual(readWish(store, NOW)!.hand, ['x', 'y']);
  const again = async () => { v = visit(store); await v.page.look(); v.pass(COUNTDOWN); await settle(); };
  await again(); assert.deepEqual(v.avoided, [], 'the first time it may have been the plug'); v.take('x', 'z'); await again(); assert.deepEqual(v.avoided, ['x', 'z']); v.take('q'); await again(); assert.deepEqual(v.avoided, ['x', 'z', 'q']); assert.equal(readWish(store, NOW)!.tries, 3);
  const all = visit(store, { made: () => ['f1', 'f2'] }); await all.page.look(); assert.deepEqual([all.page.get().offer, readWish(store, NOW)], [null, null]);
});
test('two tabs never work at the same time', async () => {
  const store = memory(), both = locks(); writeWish(wish(), store);
  let taken = false; const shared = { claim: async () => { if (taken) return null; taken = true; return () => { taken = false; }; }, elsewhere: async () => taken };
  const a = visit(store, shared), b = visit(store, shared); await a.page.look(); await b.page.look(); assert.ok(a.page.get().offer && b.page.get().offer);
  a.pass(COUNTDOWN); await settle(); b.pass(COUNTDOWN); await settle(); assert.deepEqual([a.runs.length, b.runs.length, b.page.get().offer], [1, 0, null]);
  b.page.refuse(); await settle(); assert.ok(readWish(store, NOW), 'the other tab cannot take the wish away');
  const c = visit(store, shared); await c.page.look(); assert.equal(c.page.get().offer, null, 'nothing is offered while another tab is at it');
  // The real lock: held once per page however many ask, and free again after the last one.
  const one = await claim(both), two = await claim(both); assert.ok(one && two); assert.equal(await busyElsewhere(both), false); assert.equal((await both.query()).held!.length, 1);
  one(); one(); await settle(); assert.equal((await both.query()).held!.length, 1); two(); await settle(); assert.equal((await both.query()).held!.length, 0);
  void both.request('hitori-cut-work', {}, () => new Promise(() => {})); assert.equal(await busyElsewhere(both), true); assert.equal(await claim(both), null); assert.equal(await claim(undefined) !== null, true, 'without locks the work goes on');
});
test('another job goes first, and a sleeping computer is told', async () => {
  let busy = false; const v = visit(memory(), { busy: () => busy }); writeWish(wish(), v.store); await v.page.look(); busy = true; v.pass(30); await settle(); assert.deepEqual([v.runs.length, v.page.get().offer!.left], [0, null]);
  busy = false; void v.page.resume(); await settle(); v.pass(90); assert.equal(v.page.get().note, ''); v.sleep(5 * HOUR); assert.match(v.page.get().note, /^Ноутбук спал с 08:\d\d до 13:\d\d, работа продолжается\.$/);
});
test('the other kind asked for meanwhile waits for its turn, also through a crash, and can be taken back', async () => {
  const film = { kind: 'film' as const, of: 1, choice: { narrator: true, quality: 'best' as const, music: null } }, first = visit(); void first.page.start(film); await settle();
  void first.page.start(film); await settle(); assert.equal(first.page.get().after, null, 'a second click is no second film');
  void first.page.start({ kind: 'reel', of: 3 }); void first.page.start({ kind: 'reel', of: 10 }); await settle(); assert.deepEqual([first.runs.length, first.page.get().after], [1, { kind: 'reel', of: 3 }]);
  first.page.leave(); assert.deepEqual([first.page.get().after, readWish(first.store, NOW)!.then], [null, undefined]); void first.page.start({ kind: 'reel', of: 3 }); await settle();
  // The page dies in the middle of the film: both are still wanted.
  const second = visit(first.store); await second.page.look(); second.pass(COUNTDOWN); await settle(); assert.deepEqual([second.runs[0].kind, second.page.get().after], ['film', { kind: 'reel', of: 3 }]);
  second.end(); await settle(); assert.deepEqual(second.runs.map(r => [r.kind, r.of, r.made]), [['film', 1, []], ['reel', 3, []]]); assert.deepEqual([second.page.get().doing, second.page.get().after, readWish(second.store, NOW)!.kind], ['reel', null, 'reel']);
  second.end(); await settle(); assert.deepEqual([second.runs.length, second.page.get().doing, readWish(second.store, NOW)], [2, null, null]);
  // It died between the film and the reels.
  const third = visit(memory(), { made: kind => kind === 'film' ? ['f'] : [] }); writeWish(wish({ ...film, made: [], beat: NOW - 60_000, then: { kind: 'reel', of: 3 } }), third.store); await third.page.look(); third.pass(COUNTDOWN); await settle(); assert.deepEqual(third.runs.map(r => [r.kind, r.of, r.made]), [['reel', 3, []]]);
});
test('the words are short and a damaged note is none', () => {
  assert.equal(whatHappened(wish(), NOW), 'Работа оборвалась в 03:12, готово 3 из 10.'); assert.equal(whatHappened(wish({ of: 0 }), NOW, true), 'Браузер выгрузил вкладку в 03:12, готово 3.');
  assert.equal(whatHappened(wish({ of: 1, made: [] }), NOW + 24 * HOUR), 'Работа оборвалась 25 декабря в 03:12, видео не доделано.');
  const s = memory(); for (const bad of ['{', '[]', '{"kind":"x","of":1,"beat":1}', JSON.stringify({ ...wish(), of: -1 }), JSON.stringify({ ...wish(), of: 3 })]) { s.setItem('hitori-cut:wish:v1', bad); assert.equal(readWish(s, NOW), null, bad); }
  writeWish(wish({ kind: 'film', choice: { narrator: true, quality: 'light', music: null } }), s); assert.deepEqual(readWish(s, NOW)!.choice, { narrator: true, quality: 'light', music: null });
});

/** A disk with so much free space. Two folders may share it. */
function disk(space: { free: number }) {
  const files = new Map<string, number>();
  return { files, removeEntry: async (n: string) => { space.free += files.get(n) ?? 0; files.delete(n); }, getFileHandle: async (n: string) => { files.set(n, 0); return { createWritable: async () => ({ truncate: async (size: number) => { if (size > space.free) throw new DOMException('full', 'QuotaExceededError'); space.free -= size; files.set(n, size); }, abort: async () => { space.free += files.get(n)!; files.set(n, 0); } }) } as unknown as FileSystemFileHandle; } };
}
test('the disk itself says how many videos fit, and nothing of the question stays on it', async () => {
  const GB = 1e9, small = { free: 5.2 * GB }, inside = disk(small), own = disk(small), other = disk({ free: 100 * GB });
  assert.equal(await roomFor(GB, GB, async () => inside, other), MOST, 'the folder is on another disk');
  assert.equal(await roomFor(GB, GB, async () => inside, own), 3); small.free = 4.2 * GB; assert.equal(await roomFor(GB, GB, async () => inside, own), 2); assert.equal(await roomFor(GB, GB, async () => inside, null), 2);
  small.free = 2.5 * GB; assert.equal(await roomFor(GB, GB, async () => inside, own), 0); assert.equal(await roomFor(GB, GB, async () => inside, null), 0);
  assert.deepEqual([inside.files.size, own.files.size, small.free], [0, 0, 2.5 * GB]);
  assert.equal(await roomFor(GB, GB, async () => { throw new Error('no such storage'); }, null), Infinity); const end = await reserve(other, GB); assert.equal(other.files.size, 1); await end!(); assert.equal(other.files.size, 0);
  assert.equal(roomNote({ fits: 2 }, 0), 'Места на диске осталось на 2 видео.'); assert.equal(roomNote({ fits: 2 }, 2), ''); assert.equal(roomNote({ fits: MOST }, 0), ''); assert.equal(roomNote({ fits: 1 }, 5), 'Места на диске осталось на 1 видео.');
  assert.deepEqual([tighter(3, null), tighter(3, 9), tighter(3, 1), tighter(1, 2), tighter(Infinity, 0), tighter(3, -1)], [{ fits: 3 }, { fits: 3 }, { fits: 1, shelf: true }, { fits: 1 }, { fits: 0, shelf: true }, { fits: 0, shelf: true }]); assert.equal(roomNote({ fits: 1, shelf: true }, 0), 'Без папки места осталось на 1 видео.'); assert.match(noRoom(1, true), /Выбери папку/); assert.match(noRoom(NEED.film.originals + 2 * NEED.film.best), /3,1 ГБ/);
});
