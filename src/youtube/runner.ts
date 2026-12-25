import { chooseHeading } from '../auto/invite';
import type { Kit } from '../auto/kit';
import { withSight, type Facts } from '../auto/known';
import { addUnsuitable, addUsed, alreadyUsed, avoidedClips, countRatings, poorClips, usedClips, type Memory, type Unsuitable } from '../auto/memory';
import { nameless, type Names } from '../auto/names';
import { shortlist } from '../auto/pick';
import { confirmed } from '../auto/plan';
import { rulesFrom } from '../auto/ratings';
import { sameFights } from '../auto/reposts';
import { crisp, reelName, traceOf } from '../auto/runner';
import { ScanProblem, type Scan } from '../auto/scan';
import type { Range } from '../auto/shots';
import type { ShotsFound } from '../auto/sound/contracts';
import type { Seen } from '../auto/sound/place-shots';
import type { ShotsOrder } from '../auto/sound/shots';
import type { Feedback } from '../discovery';
import type { Clip } from '../metro-feed';
import type { Outro } from '../outro';
import { sourceKey } from '../project';
import { LIMITS, StoryProblem, WHOLE, type Line, type Material, type Outline, type Progress, type Rendered, type RenderFiles, type Spoken, type StoryOptions, type YouTubeProject } from './contracts';
import { learn, shotsOf, silentOnes, unread, type Watched } from './fire';
import { kindFor, type Choice, type PastFilm } from './keep';
import { plural } from './numbers';
import { layOut, outlineStory } from './story';
import { chapterList, description, srt, TAGS } from './texts';
import { lengthOf, place } from './timeline';
import type { Promised } from './verify';
import { filmOf } from './whole';

export type Stage = 'search' | 'download' | 'scan' | 'story' | 'voice' | 'shots' | 'render' | 'check';
export type Mode = 'feed' | 'files' | 'again';
export type Job = { mode: Mode; stage: Stage; note: string; /** Null while the size of the work is unknown. */ progress: number | null; startedAt: number; /** One whole match: here the shots are read before the text is written. */ whole?: true; /** The video is finished and only put away: there is nothing to stop any more. */ saving?: true };
/** What can be done about a problem: the same once more, the video without a voice, or clips that were already in a video. */
export type Offer = 'retry' | 'silent' | 'used';
export type Problem = { kind: 'busy' | 'offline' | 'empty' | 'fights' | 'download' | 'codec' | 'music' | 'voice' | 'render'; text: string; offers: Offer[] };
/** Recordings that are looked through, and everything that was decided about them. Enough to begin again without the long first part. */
type Ready = { mode: Mode; choice: Choice; options: StoryOptions; seed: number; material: Material[]; names: Map<string, Names>; notes: string[]; outline?: Outline };
export type Film = {
  id: string; url: string; file: Blob; name: string; title: string; seconds: number; width: number; height: number; fps: number;
  project: YouTubeProject; ready: Ready; outline: Outline;
  /** Phrases that found no place in the end. */ unspoken: string[];
  description: string; chapters: string; subtitles: string; tags?: string;
  /** The clean shots of the game. Null when it sounds as it was recorded. */ shots: { count: number; by: ShotsFound['by'] } | null;
  /** What the person should know: skipped recordings, a shorter video. */ notes: string[];
  saved: boolean; saveProblem?: string; took: number;
};
export type FilmState = { job: Job | null; film: Film | null; problem: Problem | null; notice: string; past: PastFilm[] };

export type Deps = {
  kit(): Kit;
  /** The memory of the short video: a clip belongs in one video only. */
  memory(): Memory; note(change: (memory: Memory) => Memory): void;
  library(signal: AbortSignal): Promise<Clip[]>;
  known?(signal: AbortSignal): Promise<ReadonlyMap<string, Facts>>;
  feedback(): Feedback;
  download(clip: Clip, signal: AbortSignal, report: (message: string, progress?: number) => void): Promise<File>;
  /** Length by the header, before the long look. */
  seconds?(file: File, signal: AbortSignal): Promise<number>;
  scan(file: File, id: string, signal: AbortSignal, progress: (value: number) => void): Promise<Scan>;
  /** Loading pictures and frozen moments, for a whole match. */
  stills?(file: File, signal: AbortSignal): Promise<Range[]>;
  /** Dates the results at full frame rate. */
  closer?(file: File, scan: Scan, signal: AbortSignal, progress: (value: number) => void): Promise<Scan>;
  inspect?(file: File, pieces: readonly Range[], signal: AbortSignal): Promise<Names>;
  /** Reads the ammo counter in stretches of the recordings. Null for one that could not be read. */
  watch(jobs: ShotsOrder['jobs'], signal: AbortSignal, progress: (value: number) => void): Promise<(Seen[] | null)[]>;
  speak(lines: readonly Line[], signal: AbortSignal, onProgress: Progress): Promise<Spoken[]>;
  song(id: string): Promise<File>;
  /** What this browser lacks, in words. */
  trouble?(project: Pick<YouTubeProject, 'width' | 'height' | 'fps'>): Promise<string | null>;
  render(project: YouTubeProject, files: RenderFiles, options: { signal: AbortSignal; onProgress: Progress }): Promise<Rendered>;
  verify(file: Blob, wanted: Promised, signal: AbortSignal): Promise<void>;
  archive(blob: Blob, name: string, duration: number): Promise<{ id: string }>;
  readPast(): PastFilm[]; writePast(films: PastFilm[]): void;
  /** Clips that turned out to be no use for a wide picture. */
  aside(): ReadonlySet<string>; putAside(id: string): void;
  url(blob: Blob): string; revoke(url: string): void;
  now(): number;
  /** What else is being made on this device right now, in words. */
  occupied?(): string | null;
};

/** Originals one press may download, good and bad ones together. */
export const MAX_DOWNLOADS = 14;
/** «Мои видео» takes no larger file. */
export const ARCHIVE_LIMIT = 1024 ** 3;
/** A minute that is missing is said aloud, a few seconds are not. */
const SHORT = .8, ENOUGH = .95;
/** A film longer than this has 30 frames, or it gets too heavy for «Мои видео» and for the evening. */
const HEAVY = 20 * 60;
/** With so many seconds for every kill a plan is worth calculating. */
const GENEROUS = 13;

type Step = (stage: Stage, note: string, progress?: number | null) => void;
class Stop extends Error { constructor(readonly problem: Problem) { super(problem.text); } }
const stop = (kind: Problem['kind'], text: string, ...offers: Offer[]) => new Stop({ kind, text, offers });
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
/** A pause before long counting, so the page can show what is going on and the work can be stopped. */
const quick = async (signal: AbortSignal) => { await new Promise(done => setTimeout(done)); signal.throwIfAborted(); };
/** Does not wait for an answer nobody needs any more. */
const orStopped = <T,>(signal: AbortSignal, work: Promise<T>): Promise<T> => new Promise((resolve, reject) => {
  const leave = () => reject(new DOMException('Остановлено.', 'AbortError'));
  if (signal.aborted) return leave();
  signal.addEventListener('abort', leave, { once: true });
  work.then(resolve, reject).finally(() => signal.removeEventListener('abort', leave));
});
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const results = (scan: Pick<Scan, 'events'>) => scan.events.filter(e => e.own && (e.kind === 'elimination' || e.kind === 'knock'));
const kills = (scan: Pick<Scan, 'events'>) => scan.events.filter(e => e.own && confirmed(e)).length;

/** The same match under another name, perhaps saved a second time. Where the fights are too few to compare, the length and the brightness decide. */
export function sameMatch(a: Pick<Scan, 'events' | 'light' | 'duration'>, b: Pick<Scan, 'events' | 'light' | 'duration'>): boolean {
  if (sameFights(traceOf(a), traceOf(b))) return true;
  const n = Math.min(a.light.length, b.light.length), usual = (list: readonly number[]) => list.reduce((sum, v) => sum + v, 0) / list.length;
  if (Math.abs(a.duration - b.duration) > .5 || n < 16) return false;
  const shift = usual(a.light.slice(0, n)) - usual(b.light.slice(0, n)), apart = usual(Array.from({ length: n }, (_, i) => Math.abs(a.light[i] - b.light[i] - shift))), lively = usual(a.light.slice(0, n).map(v => Math.abs(v - usual(a.light))));
  return apart < Math.min(4, lively * .35);
}
/** How much goes at the top. A clip of the feed never shows a stranger's name, so there a doubt is enough. In the person's own recording only what is surely no part of the game goes. */
export function trimOf(seen: Names, feed: boolean, before?: Names): Names {
  if (!feed) return seen;
  // Numbers counted beforehand know only the middle and take a sign of the game for a name. They count when the page could not look.
  return { ...seen, cut: Math.max(seen.cut, seen.lone ?? before?.cut ?? 0), left: seen.left || !!before?.left };
}

/** The pieces a stranger's name is looked for in: what is seen before some of the results, spread over the whole recording. */
export function lookedAt(scan: Pick<Scan, 'events' | 'shots'>, most = 6): Range[] {
  const pieces = results(scan).flatMap(({ result }) => { const shot = scan.shots.find(s => result > s.start && result <= s.end + .05), start = Math.max(shot?.start ?? 0, result - 3.5); return shot && result - start >= 1.2 ? [{ start, end: result }] : []; }).filter((p, i, all) => !i || p.start >= all[i - 1].start + 2);
  return pieces.length <= most ? pieces : Array.from({ length: most }, (_, i) => pieces[Math.round(i * (pieces.length - 1) / (most - 1))]);
}

/** Of the feed first what fills the wide picture, is clear and has many kills. What is known to be soft or to carry a name that stays is left aside, clips from earlier videos come after all new ones. */
export function lineUp(clips: readonly Clip[], known: ReadonlyMap<string, Facts>, before: { has(id: string): boolean } = new Set<string>()): { queue: Clip[]; aside: number } {
  let aside = 0;
  const rated = clips.flatMap(clip => {
    const facts = known.get(clip.id), ratio = facts ? facts.width / facts.height : clip.ratio;
    if (ratio < 1.2 || facts && !kills(facts)) return [];
    if (facts && !crisp(facts, facts.names)) { aside++; return []; }
    const worth = facts ? Math.min(12, kills(facts)) + .3 * results(facts).length + .3 * facts.score + (facts.height >= 1000 ? 1 : 0) - 6 * (facts.names?.cut ?? .1) : Math.min(6, clip.moments.length / 3);
    return [{ clip, value: worth + (ratio > 1.55 ? 3 : 0) + clip.clarity - (before.has(clip.id) ? 100 : 0) }];
  });
  return { queue: rated.sort((a, b) => b.value - a.value).map(r => r.clip), aside };
}

/** 60 frames when most of the video has them, 30 otherwise; 720p only for a weak computer. */
export function shaped(project: YouTubeProject, quality: Choice['quality'], material: readonly Material[]): YouTubeProject {
  if (quality === 'light') return { ...project, width: 1280, height: 720, fps: 30 };
  const fluent = new Set(material.filter(m => m.scan.fps > 45).map(m => m.id)), long = (all: YouTubeProject['shots']) => all.reduce((sum, s) => sum + s.to - s.from, 0);
  return { ...project, width: 1920, height: 1080, fps: long(project.shots.filter(s => fluent.has(s.sourceId))) * 2 >= long(project.shots) && !(project.whole && lengthOf(project) > HEAVY) ? 60 : 30 };
}

export function createFilmRunner(deps: Deps) {
  let state: FilmState = { job: null, film: null, problem: null, notice: '', past: deps.readPast() };
  let current: AbortController | null = null, serial = 0, saving = false, last: (() => Promise<boolean>) | null = null, ready: Ready | null = null, shape: Pick<Job, 'whole'> = {};
  const listeners = new Set<() => void>();
  /** What one session already has: a second try goes on from where the first one broke. */
  const scans = new Map<string, Scan>(), dated = new Map<string, Scan>(), files = new Map<string, File>(), looked = new Map<string, Names>(), stills = new Map<string, Range[]>(), watched = new Map<string, Watched[]>(), voices = new Map<string, Spoken>();
  const keep = <T,>(map: Map<string, T>, key: string, value: T, most = 12) => { map.set(key, value); if (map.size > most) map.delete(map.keys().next().value!); return value; };
  const set = (patch: Partial<FilmState>) => { state = { ...state, ...patch }; for (const tell of listeners) tell(); };
  const stopped = () => state.film ? 'Остановлено. Прошлое видео на месте.' : 'Остановлено.';

  /** One job at a time on the whole device. A stopped or finished job can no longer change anything. */
  async function run(mode: Mode, work: (signal: AbortSignal, step: Step, startedAt: number) => Promise<Film>): Promise<boolean> {
    if (state.job) return false;
    const other = deps.occupied?.();
    if (other) { set({ problem: { kind: 'busy', text: other, offers: [] }, notice: '' }); return false; }
    const controller = new AbortController(), id = ++serial, startedAt = deps.now();
    current = controller; saving = false;
    // A part that is still running somewhere has nothing to say after the end.
    const live = () => current === controller && !controller.signal.aborted;
    set({ job: { mode, stage: mode === 'feed' ? 'search' : mode === 'files' ? 'scan' : 'voice', note: 'Начинаю…', progress: null, startedAt, ...shape }, problem: null, notice: '' });
    try {
      const film = await work(controller.signal, (stage, note, progress = null) => { if (live()) set({ job: { mode, stage, note, progress, startedAt, ...shape } }); }, startedAt);
      if (id !== serial) { deps.revoke(film.url); return false; }
      set({ job: null, film });
      return true;
    } catch (error) {
      if (id !== serial) return false;
      if (controller.signal.aborted) set({ job: null, notice: stopped() });
      else set({ job: null, problem: error instanceof Stop ? error.problem : { kind: 'render', text: filmText(error), offers: ['retry'] } });
      return false;
    } finally { if (id === serial) current = null; }
  }

  function optionsOf(choice: Choice): StoryOptions {
    const kit = deps.kit(), { on, headings, ...texts } = kit.invite, asked = [...deps.memory().reels, ...state.past].sort((a, b) => a.at - b.at).flatMap(r => r.invite ?? []);
    // Below a video on YouTube there is a description, not a profile.
    const outro: Outro | null = on ? { seconds: 4, heading: chooseHeading(headings, asked), ...texts, link: texts.link.replace(/в профиле/i, 'в описании') } : null;
    return { length: choice.minutes * 60, narrator: choice.narrator, look: kit.look, logoOpacity: kit.logoOpacity, counter: kit.counter, outro, music: !!choice.music,
      ...(choice.kind === 'whole' ? { whole: { recorded: !!choice.recorded, before: state.past.flatMap(p => p.said ?? []) } } : {}) };
  }
  /** What is missing is told early. A browser that was just opened needs up to 40 seconds to say what it can do, so the first part begins meanwhile and is given up if the answer is no. */
  async function able<T>(choice: Choice, signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (choice.music) await song(choice.music);
    const vain = new AbortController(), light = choice.quality === 'light';
    const check = async () => {
      const trouble = await orStopped(signal, deps.trouble?.({ width: light ? 1280 : 1920, height: light ? 720 : 1080, fps: 30 }) ?? Promise.resolve(null));
      if (trouble) throw stop('codec', trouble);
    };
    try { return (await Promise.all([work(AbortSignal.any([signal, vain.signal])), check()]))[0]; } finally { vain.abort(); }
  }
  async function song(id: string): Promise<File> {
    try { return await deps.song(id); } catch { throw stop('music', 'Этой музыки больше нет в «Твоих звуках». Выбери другую или «Без музыки» и нажми ещё раз.'); }
  }

  async function analyse(file: File, name: string, clip: Clip | undefined, signal: AbortSignal, step: Step, where: string, facts?: Facts): Promise<{ found: Material; names: Names }> {
    const id = sourceKey(file), note = where ? `${where}: ищу бои` : 'Ищу бои';
    if (!scans.has(id)) step('scan', note, 0);
    const scan = scans.get(id) ?? keep(scans, id, await deps.scan(file, id, signal, value => step('scan', note, value)));
    signal.throwIfAborted();
    let exact = dated.get(id);
    if (!exact) {
      if (deps.closer && results(scan).length) step('scan', where ? `${where}: уточняю момент каждого килла` : 'Уточняю момент каждого килла', 0);
      exact = keep(dated, id, deps.closer ? await deps.closer(file, withSight(scan, facts), signal, value => step('scan', where ? `${where}: уточняю момент каждого килла` : 'Уточняю момент каждого килла', value)) : withSight(scan, facts));
      signal.throwIfAborted();
    }
    let names = looked.get(id);
    if (!names) {
      const pieces = lookedAt(scan);
      if (pieces.length && deps.inspect) step('scan', where ? `${where}: проверяю, нет ли чужих надписей` : 'Проверяю, нет ли чужих надписей');
      names = pieces.length && deps.inspect ? await deps.inspect(file, pieces, signal) : { cut: 0, left: false };
      signal.throwIfAborted();
      keep(looked, id, names = trimOf(names, !!clip, facts?.names));
    }
    return { found: { id, name, file, scan: exact, ...(clip ? { clip } : {}) }, names };
  }

  /** What the first look saw: the numbers of other clips were counted the same way. */
  const first = (m: Material): Scan => scans.get(m.id) ?? m.scan;

  /** Reads the ammo counter where these pieces were not read yet. */
  async function read(shots: Parameters<typeof unread>[0], shown: readonly Material[], signal: AbortSignal, step: Step): Promise<void> {
    const open = unread(shots, watched), jobs = shown.filter(m => open.has(m.id));
    if (!jobs.length) return;
    step('shots', 'Ловлю выстрелы', 0);
    const answers = await deps.watch(jobs.map(m => ({ file: m.file, pieces: open.get(m.id)!, joints: m.scan.cuts })), signal, value => step('shots', 'Ловлю выстрелы', value));
    signal.throwIfAborted();
    jobs.forEach(({ id }, i) => { const seen = answers[i]; if (seen) keep(watched, id, learn(watched.get(id) ?? [], open.get(id)!.map((s, n) => ({ ...s, seen: seen[n] })))); });
  }
  /** What the plan of a whole match needs besides: where nothing is played, and every moment the player shoots. */
  async function study(found: Material, signal: AbortSignal, step: Step): Promise<Material> {
    if (deps.stills && !stills.has(found.id)) { step('scan', 'Ищу экраны загрузки'); keep(stills, found.id, await deps.stills(found.file, signal)); signal.throwIfAborted(); }
    const match: Material = { ...found, still: stills.get(found.id) ?? [] };
    await read(filmOf(match).pieces.map(({ from, to }, i) => ({ id: `read-${i}`, sourceId: match.id, from, to, speed: 1, sound: 1 })), [match], signal, step);
    return { ...match, fired: (watched.get(match.id) ?? []).flatMap(w => w.seen.bursts.flatMap(b => b.shots.map(s => s.time)).filter(t => t >= w.start && t < w.end)).sort((a, b) => a - b) };
  }

  /** Whole matches of the person. A broken one among good ones is left out and named. */
  async function look(given: readonly File[], wish: Choice, signal: AbortSignal, step: Step): Promise<Ready> {
    const all = [...new Map(given.map(f => [sourceKey(f), f])).values()], lengths = new Map<File, number>();
    if (wish.kind === 'whole' || !wish.kind && all.length === 1) for (const file of all) { step('scan', 'Открываю запись'); lengths.set(file, await deps.seconds?.(file, signal).catch(() => 0) ?? 0); signal.throwIfAborted(); }
    const choice: Choice = { ...wish, kind: kindFor(wish.kind, all.map(f => lengths.get(f) ?? 0)) }, whole = choice.kind === 'whole';
    shape = whole ? { whole } : {};
    // One match makes one film. The longest recording that can be taken is the best guess.
    const best = whole && all.length > 1 ? all.reduce((a, b) => { const worth = (f: File) => { const s = lengths.get(f)!; return s > LIMITS.recordingSeconds + 1 ? 0 : s; }; return worth(b) > worth(a) ? b : a; }) : null;
    const list = best ? [best] : all.slice(0, LIMITS.recordings), notes = best ? [`Целая катка собирается из одной записи, взял самую длинную: «${best.name}».`] : all.length > list.length ? [`За один раз беру до ${LIMITS.recordings} записей, поэтому взял первые ${LIMITS.recordings}.`] : [];
    const material: Material[] = [], names = new Map<string, Names>(), bad: string[] = [];
    for (const [i, file] of list.entries()) {
      const where = list.length > 1 ? `Запись ${i + 1} из ${list.length}` : '';
      step('scan', where ? `${where}: открываю` : 'Открываю запись');
      const seconds = lengths.get(file) ?? await deps.seconds?.(file, signal).catch(() => 0) ?? 0;
      signal.throwIfAborted();
      if (seconds > LIMITS.recordingSeconds + 1) { bad.push(`«${file.name}» длиннее ${LIMITS.recordingSeconds / 60} минут. Обрежь её или раздели на части.`); continue; }
      try {
        const { found, names: seen } = await analyse(file, file.name, undefined, signal, step, where), own: Material = choice.sight ? { ...found, sight: true } : found, twin = material.findIndex(m => sameMatch(first(m), first(own)));
        names.set(own.id, seen);
        if (whole) { material.push(await study(own, signal, step)); continue; }
        if (twin < 0) { material.push(own); continue; }
        // The same fights must not be counted twice. The longer copy stays.
        const longer = own.scan.duration > material[twin].scan.duration + .5;
        notes.push(`Запись «${longer ? material[twin].name : own.name}» повторяет «${longer ? own.name : material[twin].name}», взял одну.`);
        if (longer) material[twin] = own;
      }
      catch (error) {
        if (signal.aborted || !(error instanceof ScanProblem)) throw error;
        if (error.kind === 'browser') throw stop('codec', error.message);
        bad.push(`«${file.name}»: ${error.message}`);
      }
    }
    if (!material.length) throw stop('codec', bad[0]);
    notes.push(...bad.map(text => `Пропустил запись ${text}`));
    return { mode: 'files', choice, options: optionsOf(choice), seed: seedOf(deps.now()), material, names, notes };
  }

  /** So many clips of the feed as the video needs. The next one is on its way while one is looked through. */
  async function search(choice: Choice, used: boolean, signal: AbortSignal, step: Step): Promise<Ready> {
    const kit = deps.kit(), options = optionsOf(choice), seed = seedOf(deps.now()), note = (item: Unsuitable) => deps.note(m => addUnsuitable(m, item));
    step('search', used ? 'Беру новые и прошлые ролики' : 'Беру свежие ролики из ленты');
    let library: Clip[], known: ReadonlyMap<string, Facts> = new Map();
    try { [library, known] = await Promise.all([deps.library(signal), deps.known?.(signal) ?? known]); }
    catch (error) { if (signal.aborted) throw error; throw stop('offline', 'Лента не отвечает. Проверь интернет и нажми ещё раз. Из своих записей видео соберётся и без сети.', 'retry'); }
    step('search', 'Сравниваю ролики ленты по киллам');
    const memory = deps.memory(), before = usedClips(memory), useless = deps.aside(), trace = (id: string) => { const facts = known.get(id); return facts && traceOf(facts); };
    const avoid = used ? new Set(memory.unsuitable.filter(u => u.why === 'codec').map(u => u.id)) : avoidedClips(memory, deps.now());
    const list = shortlist(library, deps.feedback(), avoid, rulesFrom(countRatings(memory), kit.effects, kit.look), 20, poorClips(memory), Infinity).filter(c => !useless.has(c.id)).filter(c => used || !known.has(c.id) || !alreadyUsed(memory, traceOf(known.get(c.id)!), trace));
    const { queue, aside: unclear } = lineUp(list, known, before), again = !used && library.some(c => before.has(c.id)), offers: Offer[] = again ? ['used'] : [];
    const material: Material[] = [], names = new Map<string, Names>();
    let outline: Outline | undefined, tried = 0, offline = 0, refused = 0, received = false;
    type Load = { clip: Clip; where: string; note: string; progress: number | null; arrival: Promise<{ file?: File; error?: unknown }> };
    let shown: Load | null = null, ahead: Load | null = null;
    const rest = new AbortController(), running = AbortSignal.any([signal, rest.signal]), silent: string[] = [];
    const load = (): Load | null => {
      const clip = tried < MAX_DOWNLOADS ? queue.shift() : undefined;
      if (!clip) return null;
      const where = `Ролик ${++tried}`, item = { clip, where, note: `${where}: скачиваю`, progress: 0 } as Load, had = files.get(clip.id);
      item.arrival = (had ? Promise.resolve(had) : deps.download(clip, running, (text, progress) => {
        const size = /[\d, из]+МБ$/.exec(text)?.[0].trim();
        item.note = `${where}: скачиваю${size ? `, ${size}` : ''}`; item.progress = progress ?? null;
        if (shown === item) step('download', item.note, item.progress);
      })).then(file => ({ file: keep(files, clip.id, file) }), error => ({ error }));
      return item;
    };
    const together = async (next: Material): Promise<Outline | undefined> => {
      const all = [...material, next];
      if (all.reduce((n, m) => n + kills(m.scan), 0) * GENEROUS + 20 < options.length * ENOUGH) return undefined;
      await quick(signal);
      try { return outlineStory(all, options, seed); } catch (error) { if (error instanceof StoryProblem) return undefined; throw error; }
    };
    try {
      for (let item = load(); item; item = ahead ?? load()) {
        ahead = null; shown = item;
        step('download', item.note, item.progress);
        const { clip, where } = item, { file, error } = await item.arrival;
        shown = null;
        if (!file) {
          if (signal.aborted) throw error;
          if (error instanceof TypeError) offline++; else { refused++; silent.push(clip.id); }
          // Several failures in a row without a single success: the source does not answer, more requests would not help.
          if (!received && offline + refused >= 4) break;
          continue;
        }
        received = true;
        // The connection has nothing to do while this clip is looked through. The last place needs no other one.
        if (material.length + 1 < LIMITS.recordings) ahead = load();
        let one: { found: Material; names: Names };
        try { one = await analyse(file, clip.title, clip, signal, step, where, known.get(clip.id)); }
        catch (error) {
          if (signal.aborted || !(error instanceof ScanProblem)) throw error;
          if (error.kind === 'browser') throw stop('codec', error.message);
          note({ id: clip.id, at: deps.now(), why: error.kind === 'codec' ? 'codec' : 'file' });
          continue;
        }
        const { found, names: seen } = one;
        if (!kills(found.scan) || found.scan.width < found.scan.height * 1.2) { deps.putAside(clip.id); continue; }
        if (material.some(m => sameFights(traceOf(first(m)), traceOf(first(found)))) || !used && alreadyUsed(deps.memory(), traceOf(first(found)), trace)) continue;
        // Nobody else is advertised here. A name at the side is no trouble for the short video.
        if (!crisp(found.scan, seen)) { deps.putAside(clip.id); if (!seen.beside) note({ id: clip.id, at: deps.now(), why: 'poor' }); continue; }
        const plan = await together(found);
        material.push(found); names.set(found.id, seen); outline = plan;
        if (material.length >= LIMITS.recordings || plan && plan.facts.seconds >= options.length * ENOUGH) break;
      }
    } finally { rest.abort(); }
    for (const id of silent) note({ id, at: deps.now(), why: received ? 'file' : 'busy' });
    if (!material.length) {
      if (offline + refused) throw stop('download', offline ? 'Ролики не скачались: нет связи с Kuaishou. Проверь интернет и нажми ещё раз. Или возьми свои записи.' : 'Ролики не скачались: Kuaishou не отдаёт файлы. Попробуй позже или возьми свои записи.', 'retry');
      throw stop('empty', used ? 'Ни новые, ни прошлые ролики не подошли: мало киллов или видна чужая надпись. Возьми свои записи.' : `Чистых новых роликов в ленте пока нет${unclear || deps.aside().size ? ': в оставшихся видна чужая надпись или слабая картинка' : ''}. Новые сайт ищет сам, загляни позже. ${again ? 'А пока могу взять ролики, которые уже были в видео.' : 'А пока возьми свои записи.'}`, ...offers);
    }
    await quick(signal);
    try { outline ??= outlineStory(material, options, seed); }
    catch (error) { if (!(error instanceof StoryProblem)) throw error; throw stop('empty', `Боёв в чистых новых роликах не хватило даже на ${LIMITS.minimum} секунд. ${again ? 'Могу добавить ролики, которые уже были в видео.' : 'Новые сайт ищет сам, загляни позже или возьми свои записи.'}`, ...offers); }
    return { mode: 'feed', choice, options, seed, material, names, notes: [], outline };
  }

  /** The shots of the pieces that are in the video. Only what no earlier video of this session has shown is read. */
  async function findShots(project: YouTubeProject, shown: readonly Material[], signal: AbortSignal, step: Step): Promise<{ fire: NonNullable<RenderFiles['fire']>; found: ShotsFound; silent: string[] }> {
    await read(project.shots, shown, signal, step);
    const seen = new Map(shown.flatMap(m => { const all = watched.get(m.id); return all ? [[m.id, all] as const] : []; })), places = place(project), found = shotsOf(places, project.fps, seen);
    if (found.shots.length) return { fire: { seen }, found, silent: silentOnes(places, found) };
    const loud = new Map(shown.map(m => [m.id, m.scan.sound]));
    return { fire: { seen, loud }, found: shotsOf(places, project.fps, seen, [], loud), silent: [] };
  }

  /** Everything after the looking: the words, the voice, the picture and the check. */
  async function make(plan: Ready, signal: AbortSignal, step: Step, startedAt: number): Promise<Film> {
    const { choice, options, material, mode } = plan, former = mode === 'again' ? state.film?.id : undefined;
    ready = plan; last = () => run(plan.mode, (signal, step, startedAt) => make(plan, signal, step, startedAt));
    const music = choice.music ? await song(choice.music) : undefined;
    if (mode !== 'again') { step('story', choice.narrator ? 'Пишу текст' : 'Складываю план'); await quick(signal); }
    try { plan.outline ??= outlineStory(material, options, plan.seed); }
    catch (error) { if (!(error instanceof StoryProblem)) throw error; throw stop('fights', error.message); }
    const { outline } = plan, key = (line: Line) => `${line.style} ${line.spoken}`;
    let spoken: Spoken[] = [];
    if (choice.narrator) {
      const fresh = outline.lines.filter(l => !voices.has(key(l)));
      step('voice', 'Готовлю голос', 0);
      try { for (const said of fresh.length ? await deps.speak(fresh, signal, (progress, note) => step('voice', note, progress)) : []) keep(voices, key(fresh.find(l => l.id === said.id)!), said, 400); }
      catch (error) { if (signal.aborted) throw error; throw stop('voice', `Озвучить не вышло. ${messageOf(error)}${mode === 'again' ? '' : ' Или собери видео без диктора: с надписями, звуком игры и музыкой.'}`, 'retry', ...(mode === 'again' ? [] : ['silent' as const])); }
      signal.throwIfAborted();
      spoken = outline.lines.flatMap(l => { const said = voices.get(key(l)); return said ? [{ ...said, id: l.id }] : []; });
    }
    await quick(signal);
    const shapedProject = shaped(layOut(outline, material, spoken, options), choice.quality, material), shown = new Set(shapedProject.shots.map(s => s.sourceId));
    const seen = material.flatMap(m => { const names = plan.names.get(m.id); return names && shown.has(m.id) ? [[m.id, names] as const] : []; }), trims = Object.fromEntries(seen.flatMap(([id, { cut }]) => cut ? [[id, cut]] : [])), marks = Object.fromEntries(seen.flatMap(([id, { stays }]) => stays?.length ? [[id, stays]] : []));
    const project: YouTubeProject = { ...shapedProject, ...(Object.keys(trims).length ? { trims } : {}), ...(Object.keys(marks).length ? { marks } : {}) };
    const used = material.filter(m => shown.has(m.id)), clean = choice.recorded ? null : await findShots(project, used, signal, step);
    step('render', 'Собираю видео', 0);
    const made = await deps.render(project, { recordings: new Map(used.map(m => [m.id, m.file])), ...(clean ? { fire: clean.fire } : {}), speech: spoken.filter(s => project.narration.some(l => l.id === s.id)), ...(music ? { music } : {}) }, { signal, onProgress: (progress, note) => step('render', note, Math.min(1, Math.max(0, progress))) });
    // The browser keeps one finished video on the disk. From here on it is the new one.
    if (state.film) { deps.revoke(state.film.url); set({ film: null }); }
    signal.throwIfAborted();
    step('check', 'Проверяю готовый файл');
    await deps.verify(made.file, { seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }, signal);
    signal.throwIfAborted();
    const name = reelName(outline.title, deps.now(), 'YouTube'), id = `film-${deps.now().toString(36)}-${serial}`;
    // From here on the video is finished: a late stop must not throw it away.
    saving = true;
    if (state.job) set({ job: { ...state.job, note: 'Видео готово, сохраняю в «Мои видео»', progress: null, saving } });
    let video: string | undefined, saveProblem: string | undefined;
    if (made.file.size > ARCHIVE_LIMIT) saveProblem = 'файл больше 1 ГБ';
    else try { video = (await deps.archive(made.file, name, made.seconds)).id; } catch (error) { saveProblem = messageOf(error); }
    const clips = used.flatMap(m => m.clip?.id ?? []);
    if (clips.length) deps.note(m => addUsed(m, clips));
    const texts = { description: description(project, material), chapters: chapterList(project), subtitles: srt(project), ...(project.whole ? { tags: TAGS } : {}) }, placed = new Set(project.narration.map(l => l.id)), idle = material.filter(m => !shown.has(m.id));
    const notes = [...plan.notes, ...(mode === 'feed' ? [] : idle.map(m => `В записи «${m.name}» не нашлось подходящих боёв, в видео её нет.`)), ...(options.whole ? made.seconds < WHOLE.film ? [`Запись короткая, поэтому видео вышло на ${clock(made.seconds)}, а не на 10 минут.`] : [] : made.seconds < options.length * SHORT ? [`Вышло ${clock(made.seconds)} вместо ${choice.minutes} ${plural(choice.minutes, 'минуты', 'минут', 'минут')}: ${plan.material.some(m => m.clip) ? 'чистых новых роликов с боями пока больше нет.' : 'боёв в записях больше нет. Добавь ещё записи, и видео станет длиннее.'}`] : []),
      ...(clean ? shotNotes(clean.found.by, used.filter(m => clean.silent.includes(m.id)).map(m => m.name)) : []),
      ...(used.some(m => plan.names.get(m.id)?.left) ? ['В записи осталась чужая надпись или наклейка: она стоит там, где её не срезать.'] : [])];
    const past: PastFilm = { id, at: deps.now(), title: outline.title, name, seconds: made.seconds, ...(video ? { video } : {}), ...(options.outro ? { invite: options.outro.heading } : {}), ...texts, ...(project.whole ? { said: project.narration.map(l => l.id) } : {}) };
    set({ past: [...state.past.filter(p => p.id !== former), past].slice(-8) });
    deps.writePast(state.past); files.clear();
    return { id, url: deps.url(made.file), file: made.file, name, title: outline.title, seconds: made.seconds, width: made.width, height: made.height, fps: made.fps, project, ready: plan, outline, unspoken: choice.narrator ? outline.lines.filter(l => !placed.has(l.id)).map(l => l.id) : [], ...texts, shots: clean && { count: clean.found.shots.length, by: clean.found.by }, notes, saved: !!video, saveProblem, took: (deps.now() - startedAt) / 1000 };
  }

  return {
    get: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** The best clips of the feed that were in no video yet. `used` takes the ones that were. */
    feed(wish: Choice, used = false): Promise<boolean> {
      if (state.job) return Promise.resolve(false);
      const choice: Choice = { ...wish, kind: 'fights' };
      const work = () => run('feed', async (signal, step, startedAt) => make(await able(choice, signal, s => search(choice, used, s, step)), signal, step, startedAt));
      ready = null; last = work; shape = {}; voices.clear();
      return work();
    },
    /** Whole matches the person has recorded. */
    files(given: readonly File[], choice: Choice): Promise<boolean> {
      if (state.job || !given.length) return Promise.resolve(false);
      const work = () => run('files', async (signal, step, startedAt) => make(await able(choice, signal, s => look(given, choice, s, step)), signal, step, startedAt));
      ready = null; last = work; shape = choice.kind === 'whole' ? { whole: true } : {}; voices.clear();
      return work();
    },
    /** The same video with the words the person has changed, and with the tune and the game sound that are chosen now. */
    again(lines: readonly Line[], sound?: Pick<Choice, 'music' | 'recorded'>): Promise<boolean> {
      const { film } = state;
      if (!film || state.job) return Promise.resolve(false);
      shape = film.project.whole ? { whole: true } : {};
      const choice = { ...film.ready.choice, ...(sound ? { music: sound.music, recorded: sound.recorded } : {}) };
      return run('again', (signal, step, startedAt) => make({ ...film.ready, mode: 'again', choice, options: { ...film.ready.options, music: !!choice.music, ...(film.ready.options.whole ? { whole: { ...film.ready.options.whole, recorded: !!choice.recorded } } : {}) }, outline: { ...film.outline, lines: [...lines] } }, signal, step, startedAt));
    },
    /** After a problem: once more, from the point that broke. */
    retry(): Promise<boolean> { return last ? last() : Promise.resolve(false); },
    /** Without a narrator, when the voice does not work. The recordings are already looked through. */
    silent(): Promise<boolean> {
      const plan = ready;
      if (!plan || state.job) return Promise.resolve(false);
      return run(plan.mode, (signal, step, startedAt) => make({ ...plan, choice: { ...plan.choice, narrator: false }, options: { ...plan.options, narrator: false }, outline: undefined }, signal, step, startedAt));
    },
    cancel(): void {
      if (!current || current.signal.aborted || !state.job || saving) return;
      const id = serial, { job } = state;
      current.abort();
      set({ job: { ...job, note: 'Останавливаю…', progress: null } });
      // A decoder that hangs must not keep the button locked.
      const timer = setTimeout(() => { if (id === serial && state.job) { serial++; current = null; set({ job: null, notice: stopped() }); } }, 8000);
      (timer as { unref?: () => void }).unref?.();
    },
    dismiss(): void { set({ problem: null, notice: '' }); },
  };
}
export type FilmRunner = ReturnType<typeof createFilmRunner>;

/** What is wrong with the shots, in words. Nothing when every recording has some. */
function shotNotes(by: ShotsFound['by'], silent: readonly string[]): string[] {
  if (by === 'none') return ['Выстрелы не нашлись: на записях не видно ни патронов, ни вспышек, поэтому стрельбы в видео не слышно. Если в записях нет чужой музыки, выбери звук игры «Как в записи».'];
  if (by === 'sound') return ['Счётчика патронов на записях не видно, поэтому выстрелы стоят там, где в записи громко. Проверь, совпадают ли они с картинкой.'];
  return silent.map(name => `В записи «${name}» выстрелы не нашлись, её бои идут без стрельбы.`);
}
/** Another press tells the same fights with other words. */
const seedOf = (now: number) => Math.floor(now / 1000) % 1_000_000 + 1;
function filmText(error: unknown): string {
  const text = messageOf(error);
  if (/out of memory|allocation|memory access/i.test(text)) return 'Не хватило памяти. Закрой тяжёлые вкладки, выбери 720p и нажми ещё раз.';
  return /[а-яё]/i.test(text) ? text : `Видео не собралось. Попробуй ещё раз. Подробности: ${text}`;
}
