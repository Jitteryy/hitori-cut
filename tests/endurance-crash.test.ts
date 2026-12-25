import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExportResult } from '../src/contracts';
import type { FightEvent } from '../src/auto/events';
import { EMPTY_KIT, openKit, withVoice } from '../src/auto/kit';
import { readMemory, writeMemory, type Memory } from '../src/auto/memory';
import { createRunner, type Deps as ReelDeps } from '../src/auto/runner';
import type { Scan } from '../src/auto/scan';
import type { Clip } from '../src/metro-feed';
import type { Series } from '../src/series';
import { COUNTDOWN, createEndurance, readWish } from '../src/wish';
import { addAside, readAside, readPast, readStock, writePast, writeStock, type Choice } from '../src/youtube/keep';
import { estimate } from '../src/youtube/phrases';
import { createFilmRunner, type Deps as FilmDeps } from '../src/youtube/runner';
import { lengthOf } from '../src/youtube/timeline';
import { heard } from './fixtures/made-up-reel';

/** What stays when the computer goes off. */
type Kept = { notes: Map<string, string>; clock: number; /** Everything that was ever finished, as it lies in the folder. */ folder: string[]; downloads: string[] };
const kept = (): Kept => ({ notes: new Map(), clock: new Date(2026, 11, 25, 8).getTime(), folder: [], downloads: [] });
const CHOICE: Choice = { narrator: true, music: null, quality: 'best' }, never = () => new Promise<never>(() => {});
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r)); };
const ID = (n: number) => `3x${String(n).padStart(13, 'a')}`;
const event = (id: string, at: number, i: number): FightEvent => ({ id: `${id}-${i}`, sourceId: id, kind: 'elimination', start: at - 1, action: at - .1, result: at, end: at + 1.5, calm: 3, confidence: 1, evidence: ['reward', 'shots'], own: true, area: null });
const clip = (id: string, i: number): Clip => ({ id, url: `https://www.kuaishou.com/short-video/${id}`, title: id, author: id, duration: 90, preview: 'https://a.kwimgs.com/upic/a.mp4', added: 1_700_000_000, clarity: .99 - i * .004, size: .8, coverage: .8, fight: .9, likeness: .8, ratio: 2.2, moments: [2, 8, 14, 20, 26], style: [] });
const scans = (n: number): Record<string, Scan> => Object.fromEntries(Array.from({ length: n }, (_, i) => {
  const id = ID(i + 1), at = Array.from({ length: 9 }, (_, k) => Math.round((8 + k * (7.1 + i % 13 * .09) + (k * 7 + i * 3) % 5 * .47) * 100) / 100);
  return [id, { duration: 90, width: 1600, height: 720, fps: 60, sound: null, clutter: 0, words: { times: [], top: 0, bottom: 0 }, shots: [{ start: 0, end: 90 }], cuts: [], jumps: [], light: Array.from({ length: 180 }, (_, k) => 90 + (k * (i % 7 + 2) + i * 5) % 23), events: at.map((t, k) => event(id, t, k)) }];
}));

/** One life of the page with the real runners and the real endurance. `cut` says at which work of the browser the plug is pulled: from then on that work never answers, and nothing this life writes counts any more. */
function life(disk: Kept, cut: (stage: string, what: string) => boolean = () => false) {
  const found = scans(70), ids = Object.keys(found);
  let alive = true, urls = 0; const timers = new Set<{ ms: number; next: number; work: () => void }>();
  const store = { getItem: (k: string) => disk.notes.get(k) ?? null, setItem: (k: string, v: string) => { if (alive) disk.notes.set(k, v); }, removeItem: (k: string) => { if (alive) disk.notes.delete(k); } };
  const now = () => disk.clock += 5, at = async <T>(stage: string, what: string, answer: () => T | Promise<T>): Promise<T> => { if (alive && cut(stage, what)) alive = false; return alive ? answer() : never(); };
  const file = (c: Clip) => new File([new Uint8Array(ids.indexOf(c.id) + 5)], `${c.id}.mp4`, { type: 'video/mp4', lastModified: 5 }), nameOf = (f: File) => f.name.replace('.mp4', '');
  const common = {
    feedback: () => ({ approved: [], rejected: [] }), library: () => at('search', '', () => ids.map(clip)),
    download: (c: Clip) => at('download', c.id, () => { disk.downloads.push(c.id); return file(c); }), scan: (f: File) => at('scan', nameOf(f), () => found[nameOf(f)]),
    url: () => `blob:${++urls}`, revoke: () => {}, now,
  };
  const kit = [...'abc'].reduce((k, c) => withVoice(k, { soundId: 'sound-' + c.repeat(64), name: c, duration: 18.2, level: -18, words: [{ start: .1, end: .5, text: 'сегодня' }] }), EMPTY_KIT);
  const reels = createRunner({
    ...common, kit: () => kit, open: (k, turns) => openKit(k, async () => new File(['voice'], 'voice.mp3'), turns), fetch: async c => file(c),
    sound: request => at('sound', '', () => heard(request)), swap: async v => v, tune: async () => { throw new Error('none'); }, stopRender: () => {},
    render: request => at('render', '', () => ({ blob: new Blob(['mp4']), fileName: 'x', width: 1080, height: 1920, duration: request.segments.reduce((n, s) => n + s.duration, 0), fps: request.settings.fps }) as unknown as ExportResult),
    verify: () => at('check', '', () => ({ duration: 18.6, width: 1080, height: 1920 })), deliver: (_b, name) => at('save', '', () => { disk.folder.push(name); return { path: 'Готовое', video: {} as FileSystemFileHandle }; }), link: () => at('link', '', () => ({ id: `v${++urls}` })), archive: async () => ({ id: `v${++urls}` }),
    wait: async () => {}, readMemory: () => readMemory(store), writeMemory: m => writeMemory(m, store),
  } satisfies ReelDeps);
  let memory: Memory = readMemory(store);
  const films = createFilmRunner({
    ...common, kit: () => EMPTY_KIT, memory: () => memory, note: c => { memory = c(memory); writeMemory(memory, store); }, stock: () => readStock(store), writeStock: s => writeStock(s, store),
    stills: async () => [], pause: async () => {}, watch: jobs => at('shots', '', () => jobs.map(() => null)),
    speak: lines => at('voice', '', () => lines.map(l => ({ id: l.id, rate: 100, pcm: new Float32Array(Math.round(estimate(l.spoken) * 100)) }))), tune: async () => null,
    render: project => at('render', '', () => ({ file: new Blob(['mp4']), seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps })), verify: () => at('check', '', () => {}),
    cover: () => at('cover', '', () => [new Blob(['jpeg'])]), save: (_f, inside) => at('save', '', () => { disk.folder.push(inside); return { path: `Готовое/${inside}`, video: { getFile: async () => new File(['mp4'], 'x.mp4') } as unknown as FileSystemFileHandle, add: async () => {} }; }), link: () => at('link', '', () => ({ id: `v${++urls}` })), archive: async () => ({ id: `v${++urls}` }),
    readPast: () => readPast(store), writePast: f => writePast(f, store), aside: () => readAside(store), putAside: id => addAside(id, store),
  } satisfies FilmDeps);
  const page = createEndurance({
    store, now, claim: async () => () => {}, elsewhere: async () => false, working: kind => kind === 'reel' ? !!reels.get().job || !!reels.get().series?.running : !!films.get().job || !!films.get().chain, busy: () => !!reels.get().job || !!films.get().job || !!films.get().chain, folder: async () => ({ ready: true }), allow: async () => true,
    run: w => w.kind === 'reel' ? reels.series(w.of, w.made) : films.make(w.choice!, w.of as Series, w.made.length),
    made: (kind, since) => (kind === 'reel' ? reels.get().memory.reels : films.get().past).flatMap(v => v.at >= since ? v.id : []), hand: kind => (kind === 'reel' ? reels : films).hand(), avoid: (kind, clips) => (kind === 'reel' ? reels : films).avoid(clips),
    subscribe: (kind, l) => (kind === 'reel' ? reels : films).subscribe(l), every: (ms, work) => { const t = { ms, next: disk.clock + ms, work }; timers.add(t); return () => { timers.delete(t); }; },
  });
  return {
    page, reels, films, alive: () => alive, used: () => [...readStock(store).clips.keys(), ...readMemory(store).reels.flatMap(r => r.clips)],
    pass: (seconds: number) => { for (let i = 0; i < seconds; i++) { disk.clock += 1000; for (const t of [...timers]) if (disk.clock >= t.next) { t.next += t.ms; t.work(); } } },
    /** Until everything is made or the plug is out. */
    async over() { for (let i = 0; i < 4000 && alive && (page.get().doing || page.get().offer || readWish(store, disk.clock)); i++) await new Promise(r => setTimeout(r)); await settle(); },
  };
}
type Life = ReturnType<typeof life>;
/** The person comes back, and nobody presses anything. */
async function reopen(disk: Kept, cut?: Parameters<typeof life>[1]): Promise<Life> { disk.clock += 600_000; const l = life(disk, cut); await l.page.look(); assert.ok(l.page.get().offer, 'something is offered'); l.pass(COUNTDOWN); await l.over(); return l; }

for (const [kind, stages] of [['film', ['search', 'download', 'scan', 'shots', 'voice', 'render', 'check', 'save', 'link', 'cover']], ['reel', ['search', 'download', 'scan', 'sound', 'render', 'check', 'save', 'link']]] as const)
  test(`the plug is pulled in every stage of the second ${kind}: three are made in the end and no clip of the broken one is lost`, async () => {
    for (const stage of stages) {
      const disk = kept(); let made = 0;
      // In the second video, not in the first one.
      const first = life(disk, s => { if (s === 'link') made++; return s === stage && (stage === 'link' || stage === 'cover' ? made + Number(stage === 'cover') : made + 1) >= 2 && disk.folder.length >= 1 + Number(stage === 'link' || stage === 'cover'); });
      void first.page.start({ kind, of: 3, ...(kind === 'film' ? { choice: CHOICE } : {}) }); await first.over(); assert.equal(first.alive(), false, `${stage}: the plug was pulled`);
      const wish = readWish({ getItem: k => disk.notes.get(k) ?? null, setItem() {}, removeItem() {} }, disk.clock)!; assert.equal(wish.kind, kind); assert.equal(wish.of, 3);
      const before = life(disk).used(), saved = kind === 'film' && stage === 'cover' ? 2 : 1;
      const second = await reopen(disk); assert.equal(second.alive(), true);
      const past = kind === 'film' ? second.films.get().past : second.reels.get().memory.reels; assert.equal(past.length, 3, `${stage}: ${past.length} records`);
      // A file that was whole when the plug was pulled stays, and the same video is not counted for it.
      assert.equal(disk.folder.length, stage === 'link' ? 4 : 3, `${stage}: ${disk.folder.join(', ')}`);
      assert.ok(before.length > 0 && second.used().length > before.length, `${stage}: only finished ones used up their clips`); assert.equal(new Set(past.slice(0, saved).map(p => p.id)).size, saved);
      assert.equal(disk.notes.has('hitori-cut:wish:v1'), false, `${stage}: the wish is fulfilled`); assert.equal(second.page.get().offer, null);
    }
  });
for (const kind of ['film', 'reel'] as const)
  test(`one clip that kills the page every time costs a ${kind} two crashes, not the night`, async () => {
    const disk = kept(); let bad = '', lives = 1; const cut = (stage: string, what: string) => { if (stage !== 'scan') return false; bad ||= what; return what === bad; };
    const first = life(disk, cut); void first.page.start({ kind, of: 2, ...(kind === 'film' ? { choice: CHOICE } : {}) }); await first.over(); assert.equal(first.alive(), false);
    let last = first; while (!last.alive() && lives < 8) { last = await reopen(disk, cut); lives++; }
    assert.equal(last.alive(), true, 'it goes on without the clip'); assert.ok(lives <= 3, `${lives} lives`); assert.equal((kind === 'film' ? last.films.get().past : last.reels.get().memory.reels).length, 2); assert.ok(!last.used().includes(bad));
  });
test('a page that dies whatever it does is not started for ever', async () => {
  const disk = kept(), first = life(disk, s => s === 'search'); void first.page.start({ kind: 'reel', of: 0 }); await first.over();
  let lives = 0; for (; lives < 20; lives++) { disk.clock += 600_000; const l = life(disk, s => s === 'search'); await l.page.look(); if (l.page.get().offer!.left === null) break; l.pass(COUNTDOWN); await l.over(); }
  assert.equal(lives, 5); const l = life(disk); await l.page.look(); assert.match(l.page.get().offer!.next, /сам не начинаю/); assert.equal(l.page.get().offer!.button, 'Продолжить');
});
