import { chooseHeading } from '../auto/invite';
import { burned, type Veil } from './burned';
import type { Kit } from '../auto/kit';
import { withSight, type Facts } from '../auto/known';
import { addUnsuitable, avoidedClips, type Memory, type Unsuitable } from '../auto/memory';
import type { Names } from '../auto/names';
import { confirmed } from '../auto/plan';
import { sameFights } from '../auto/reposts';
import { AWAY, awayNote, crisp, pause as wait, quick, reelName, traceOf } from '../auto/runner';
import { ScanProblem, type Scan } from '../auto/scan';
import type { Range } from '../auto/shots';
import type { ShotsFound } from '../auto/sound/contracts';
import type { Seen } from '../auto/sound/place-shots';
import type { ShotsOrder } from '../auto/sound/shots';
import type { Feedback } from '../discovery';
import type { Clip } from '../metro-feed';
import type { Outro } from '../outro';
import { ELSEWHERE } from '../one-job';
import { sourceKey } from '../project';
import { NEED, noRoom, roomNote } from '../room';
import type { Finished, Placed } from '../save-folder';
import type { Series as Count } from '../series';
import { LIMITS, LostProblem, proven, RoomProblem, StoryProblem, WHOLE, type Line, type Material, type Outline, type Progress, type Rendered, type RenderFiles, type Spoken, type StoryOptions, type YouTubeProject } from './contracts';
import { learn, shotsOf, silentOnes, unread, type Watched } from './fire';
import { COPIES, recent, withFilm, withVoice, type Choice, type PastFilm, type Stock } from './keep';
import { isSiteTune } from './music-library';
import { plural } from './numbers';
import { estimate } from './phrases';
import { arrange, brings, GATHER, lineUp, supposed, WIDE, type Choosable } from './picks';
import { chapterList, description, firstComment, srt, tagsOf, textFile } from './texts';
import { lengthOf, place } from './timeline';
import type { Promised } from './verify';
import { withTricks } from './tricks';
import { filmOf, layOutWhole, lively, outlineWhole } from './whole';

export type Stage = 'search' | 'download' | 'scan' | 'shots' | 'story' | 'voice' | 'render' | 'check';
export type Mode = 'feed' | 'files' | 'again';
export type Job = { mode: Mode; stage: Stage; note: string; /** Null while the size of the work is unknown. */ progress: number | null; startedAt: number; /** The video is finished and only put away: there is nothing to stop any more. */ saving?: true };
/** Several films one after another. */
export type Chain = { /** Zero is without an end. */ of: Count; /** This one is being made now. */ number: number; made: number; /** There is no connection: when the next try comes. */ waiting?: string; /** The disk is nearly full. */ room?: string; /** The last film did not get into the folder. */ trouble?: string };
/** What can be done about a problem: the same once more, or the video without a voice. */
export type Offer = 'retry' | 'silent';
export type Problem = { kind: 'busy' | 'offline' | 'empty' | 'fights' | 'download' | 'codec' | 'music' | 'voice' | 'render' | 'room'; text: string; offers: Offer[] };
/** The tune of one film. `credit` stands in the description. */
export type Tune = { id: string; file: File; credit?: string; /** Other tunes for the matches after the first one. Their authors stand in `credit` too. */ more?: readonly File[] };
/** Recordings that are looked through, and everything that was decided about them. Enough to begin again without the long first part. */
type Ready = { mode: Mode; choice: Choice; options: StoryOptions; seed: number; tune: Tune | null; material: Material[]; names: Map<string, Names>; notes: string[]; outline?: Outline; /** The plan was made with the real lengths of its lines: a second try keeps the words. */ heard?: true };
export type Cover = { blob: Blob; url: string };
export type Film = {
  id: string; url: string; file: Blob; name: string; title: string; seconds: number; width: number; height: number; fps: number;
  project: YouTubeProject; ready: Ready; outline: Outline;
  /** Phrases that found no place in the end. */ unspoken: string[];
  description: string; chapters: string; subtitles: string; tags: string; /** To be pinned below the video. */ comment: string;
  /** The picture people see before they press play. */ cover?: Cover; /** The other covers of the same drawing, they lie in the folder as well. */ spare: readonly Blob[]; /** Another one is being drawn. */ drawing?: boolean; coverProblem?: string; covers: number;
  /** The clean shots of the game. Null when it sounds as it was recorded. */ shots: { count: number; by: ShotsFound['by'] } | null;
  /** What the person should know: skipped recordings, a shorter video. */ notes: string[];
  saved: boolean; saveProblem?: string; /** The copy of an earlier version in «Мои видео» that this one could not replace. */ left?: string; /** Where all its files lie in the person's folder. */ folder?: string; folderProblem?: string; took: number;
};
export type FilmState = { job: Job | null; chain: Chain | null; film: Film | null; problem: Problem | null; notice: string; past: PastFilm[] };
/** Everything a cover can be drawn from. `seed` is another one for every cover of the same film. */
export type CoverOrder = { project: YouTubeProject; film: Blob; seconds: number; recordings: ReadonlyMap<string, File>; title: string; facts: Outline['facts']; /** One match from the first to the last minute. */ whole: boolean; /** The cheat is seen in every recording: the feed only has such clips. */ sight: boolean; seed: number; /** The number of the video: covers beside each other are of another kind. */ turn?: number };

export type Deps = {
  kit(): Kit;
  /** The memory of the short video: only what could not be opened or downloaded is shared with it. */
  memory(): Memory; note(change: (memory: Memory) => Memory): void;
  /** What films were made of. */
  stock(): Stock; writeStock(stock: Stock): void;
  library(signal: AbortSignal): Promise<Clip[]>;
  /** Whole matches of the feed. */
  matches?(signal: AbortSignal): Promise<Clip[]>;
  known?(signal: AbortSignal): Promise<ReadonlyMap<string, Facts>>;
  feedback(): Feedback;
  download(clip: Clip, signal: AbortSignal, report: (message: string, progress?: number) => void): Promise<File>;
  /** Length by the header, before the long look. */
  seconds?(file: File, signal: AbortSignal): Promise<number>;
  scan(file: File, id: string, signal: AbortSignal, progress: (value: number) => void): Promise<Scan>;
  /** Loading pictures and frozen moments. */
  stills?(file: File, signal: AbortSignal): Promise<Range[]>;
  /** Dates the results at full frame rate. */
  closer?(file: File, scan: Scan, signal: AbortSignal, progress: (value: number) => void): Promise<Scan>;
  inspect?(file: File, pieces: readonly Range[], signal: AbortSignal): Promise<Names>;
  /** Reads the ammo counter in stretches of the recordings. Null for one that could not be read. */
  watch(jobs: ShotsOrder['jobs'], signal: AbortSignal, progress: (value: number) => void): Promise<(Seen[] | null)[]>;
  speak(lines: readonly Line[], signal: AbortSignal, onProgress: Progress): Promise<Spoken[]>;
  /** Whether the voice has this line. Others are left out, so a film has one voice from the beginning to the end. */
  says?(id: string, total: number): boolean;
  /** `wish` is a choice of the panel, `turn` the number of this film: with 'auto' every film gets another tune of the site, one of the person if that did not load, and null when there is none at all. */
  tune(wish: string, turn: number, signal: AbortSignal): Promise<Tune | null>;
  /** What this browser lacks, in words. */
  trouble?(project: Pick<YouTubeProject, 'width' | 'height' | 'fps'>): Promise<string | null>;
  render(project: YouTubeProject, files: RenderFiles, options: { signal: AbortSignal; onProgress: Progress }): Promise<Rendered>;
  verify(file: Blob, wanted: Promised, signal: AbortSignal): Promise<void>;
  /** Pictures of 1280x720, the best first. The film is kept when it fails. */
  cover?(order: CoverOrder, signal: AbortSignal): Promise<readonly Blob[]>;
  /** Remembers the cover for the list of finished videos. */
  keepCover?(id: string, cover: Blob): Promise<void>;
  /** `instead` is a copy whose place it takes. */
  archive(blob: Blob, name: string, duration: number, instead?: string): Promise<{ id: string }>;
  /** Takes a copy out of «Мои видео». */
  drop?(id: string): Promise<void>;
  /** The same copy opened out of «Мои видео», so the file it was made from can go. */
  copy?(id: string): Promise<Blob>;
  /** Puts the files of one film into a folder of their own. Null when the person has chosen no folder. A plain path when the film cannot be opened there again. */
  save?(files: readonly Finished[], inside: string): Promise<string | Placed | null>;
  /** Shows a film of that folder in «Мои видео» instead of a second copy. */
  link?(file: FileSystemFileHandle, name: string, size: number, duration: number): Promise<{ id: string }>;
  /** Nobody reads this finished file any more. */
  letGo?(file: Blob): void;
  /** How many more films fit on the disk. */
  room?(quality: Choice['quality']): Promise<number>;
  /** Takes the work for this tab. Null when another tab is at it. */
  claim?(): Promise<(() => void) | null>;
  readPast(): PastFilm[]; writePast(films: PastFilm[]): void;
  /** Clips that turned out to be no use for a wide picture. */
  aside(): ReadonlySet<string>; putAside(id: string): void;
  url(blob: Blob): string; revoke(url: string): void;
  now(): number;
  /** What else is being made on this device right now, in words. */
  occupied?(): string | null;
  /** Keeps the screen on. Returns the way to let it go dark again. */
  awake?(): () => void;
  /** Waits between two films. */
  pause?(ms: number, signal: AbortSignal): Promise<void>;
};

/** Originals one film may download, good and bad ones together. */
export const MAX_DOWNLOADS = 28;
/** «Мои видео» takes no larger file. */
export const ARCHIVE_LIMIT = 1024 ** 3;
/** More seconds of recordings than this do not fit into one film at any speed. */
const MOST = 75 * 60;
/** A film longer than this has 30 frames, or it gets too heavy for «Мои видео» and for the evening. */
const HEAVY = 20 * 60;
/** So many failures in a row end a chain. */
const GIVE_UP = 3;
/** So many downloads in a row that fail mean that the source does not answer. */
const DEAD = 4;
/** So long a clip that did not come down stands behind the others. */
const MISSED = 600_000;
/** A cover that takes longer is not worth waiting for. */
const DRAWING = 270_000;
/** The answer to a stop when the film of a chain is already finished. */
const LAST = 'Видео готово, сохраню его и остановлюсь';
/** The check opens a few frames. A decoder that says nothing for so long never will. */
const CHECKING = 120_000;
/** So long a film waits by itself for a part of the site that does not come, almost four minutes in all: a router that starts anew needs two or three. A chain waits longer after that. */
const BACK = [5, 15, 30, 60, 120].map(seconds => seconds * 1000);
const AWAIT = 'Нет связи, жду, пока вернётся';

type Step = (stage: Stage, note: string, progress?: number | null) => void;
class Stop extends Error { constructor(readonly problem: Problem) { super(problem.text); } }
const stop = (kind: Problem['kind'], text: string, ...offers: Offer[]) => new Stop({ kind, text, offers });
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
/** A time limit counted in steps: a laptop that slept for an hour has not used it up. */
function limit(ms: number): { signal: AbortSignal; end(): void } {
  const late = new AbortController(), timer = setInterval(() => { if ((ms -= STEP) <= 0) { clearInterval(timer); late.abort(); } }, STEP);
  return { signal: late.signal, end: () => clearInterval(timer) };
}
const STEP = 5000;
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

/** 60 frames when most of the video has them, 30 otherwise; 720p only for a weak computer. */
export function shaped(project: YouTubeProject, quality: Choice['quality'], material: readonly Material[]): YouTubeProject {
  if (quality === 'light') return { ...project, width: 1280, height: 720, fps: 30 };
  const fluent = new Set(material.filter(m => m.scan.fps > 45).map(m => m.id)), long = (all: YouTubeProject['shots']) => all.reduce((sum, s) => sum + s.to - s.from, 0);
  return { ...project, width: 1920, height: 1080, fps: long(project.shots.filter(s => fluent.has(s.sourceId))) * 2 >= long(project.shots) && lengthOf(project) <= HEAVY ? 60 : 30 };
}

export function createFilmRunner(deps: Deps) {
  let state: FilmState = { job: null, chain: null, film: null, problem: null, notice: '', past: deps.readPast() };
  let current: AbortController | null = null, serial = 0, saving = false, last: (() => Promise<boolean>) | null = null, ready: Ready | null = null, chained: AbortController | null = null;
  const listeners = new Set<() => void>();
  /** Films that were seen in the list on the disk. One that is no longer there was taken out by another tab. */
  let listed = new Set(state.past.map(p => p.id));
  /** Another tab may have finished a film since this page was opened, so the list is read anew before it is changed. */
  const films = (): PastFilm[] => { const there = deps.readPast(), ids = new Set(there.map(p => p.id)); return [...there, ...state.past.filter(p => !ids.has(p.id) && !listed.has(p.id))].sort((a, b) => a.at - b.at); };
  const list = (past: PastFilm[]): void => { set({ past }); deps.writePast(past); listed = new Set([...listed, ...deps.readPast().map(p => p.id)]); };
  /** What one session already has: a second try goes on from where the first one broke. */
  const scans = new Map<string, Scan>(), dated = new Map<string, Scan>(), files = new Map<string, File>(), looked = new Map<string, Names>(), stills = new Map<string, Range[]>(), watched = new Map<string, Watched[]>(), voices = new Map<string, Spoken>();
  /** Clips of films that broke. One of them may be the reason, so they stand behind all others while the page is open. */
  const unlucky = new Set<string>();
  /** Clips that did not come down, with the time. */
  const missed = new Map<string, number>();
  /** The finished file, as long as it lies in the browser's own disk space only. */
  let own: Blob | null = null;
  const keep = <T,>(map: Map<string, T>, key: string, value: T, most = 48) => { map.set(key, value); if (map.size > most) map.delete(map.keys().next().value!); return value; };
  const set = (patch: Partial<FilmState>) => { state = { ...state, ...patch }; for (const tell of listeners) tell(); };
  /** What a job has borrowed: the light of the screen and the lock against other tabs. One that hangs never gives it back by itself. */
  const borrowed = new Set<() => void>();
  const borrow = (back?: (() => void) | null): (() => void) => { const give = () => { if (borrowed.delete(give)) back?.(); }; borrowed.add(give); return give; };
  /** Ends the wait for a job that was given up: whoever began it has to hear that it is over. */
  let leave = () => {};
  const stopped = () => state.film ? 'Остановлено. Прошлое видео на месте.' : 'Остановлено.';

  /** One job at a time on the whole device. A stopped or finished job can no longer change anything. */
  async function run(mode: Mode, work: (signal: AbortSignal, step: Step, startedAt: number) => Promise<Film>): Promise<boolean> {
    if (state.job) return false;
    const other = deps.occupied?.();
    if (other) { set({ problem: { kind: 'busy', text: other, offers: [] }, notice: '' }); return false; }
    const controller = new AbortController(), id = ++serial, startedAt = deps.now(), dark = borrow(deps.awake?.());
    current = controller; saving = false;
    // A part that is still running somewhere has nothing to say after the end.
    const live = () => current === controller && !controller.signal.aborted;
    set({ job: { mode, stage: mode === 'feed' ? 'search' : mode === 'files' ? 'scan' : 'voice', note: 'Начинаю…', progress: null, startedAt }, problem: null, notice: '' });
    const gone = new Promise<never>((_, no) => { leave = () => no(new DOMException('Остановлено.', 'AbortError')); });
    gone.catch(() => {});
    let free: (() => void) | null = null;
    try {
      if (deps.claim) { const lock = await deps.claim(); if (!lock) throw stop('busy', ELSEWHERE); free = borrow(lock); }
      const film = await Promise.race([work(controller.signal, (stage, note, progress = null) => { if (live()) set({ job: { mode, stage, note, progress, startedAt } }); }, startedAt), gone]);
      if (id !== serial) { deps.revoke(film.url); return false; }
      set({ job: null, film });
      return true;
    } catch (error) {
      if (id !== serial) return false;
      if (controller.signal.aborted) { set({ job: null, notice: stopped() }); return false; }
      const problem: Problem = error instanceof Stop ? error.problem : { kind: error instanceof RoomProblem ? 'room' : error instanceof LostProblem ? 'offline' : 'render', text: filmText(error), offers: ['retry'] };
      // It is noted now: the person may close the message before the next film.
      if (problem.kind === 'render' || problem.kind === 'fights') for (const { clip } of ready?.material ?? []) if (clip) unlucky.add(clip.id);
      set({ job: null, problem });
      return false;
    } finally { free?.(); dark(); if (id === serial) current = null; }
  }

  /** Work that needs a part of the site waits for the connection. Everything that is ready stays ready meanwhile. */
  async function patient<T>(signal: AbortSignal, say: () => void, work: () => Promise<T>): Promise<T> {
    for (let time = 0; ; time++) try { return await work(); } catch (error) {
      if (signal.aborted || time >= BACK.length || !(error instanceof LostProblem || error instanceof ScanProblem && error.kind === 'site')) throw error;
      say(); await (deps.pause ?? wait)(BACK[time], signal); signal.throwIfAborted();
    }
  }

  function optionsOf(choice: Choice, tune: Tune | null): StoryOptions {
    const kit = deps.kit(), { on, headings, ...texts } = kit.invite, asked = [...deps.memory().reels, ...state.past].sort((a, b) => a.at - b.at).flatMap(r => r.invite ?? []), { titles } = deps.stock();
    // Below a video on YouTube there is a description, not a profile.
    const outro: Outro | null = on ? { seconds: 4, heading: chooseHeading(headings, asked), ...texts, link: texts.link.replace(/в профиле/i, 'в описании') } : null;
    return { narrator: choice.narrator, look: kit.look, logoOpacity: kit.logoOpacity, counter: kit.counter, outro, music: !!tune, whole: { recorded: !!choice.recorded, before: state.past.flatMap(p => p.said ?? []), titles, voice: voice(), turn: deps.stock().films } };
  }
  const voice = () => ({ ...deps.stock().voice, ...(deps.says ? { says: deps.says } : {}) });
  /** What is missing is told early. A browser that was just opened needs up to 40 seconds to say what it can do, so the first part begins meanwhile and is given up if the answer is no. */
  async function able<T>(choice: Choice, signal: AbortSignal, work: (tune: Tune | null, signal: AbortSignal) => Promise<T>): Promise<T> {
    const found = await tuneOf(choice.music, signal), vain = new AbortController(), light = choice.quality === 'light';
    const check = async () => {
      const trouble = await orStopped(signal, deps.trouble?.({ width: light ? 1280 : 1920, height: light ? 720 : 1080, fps: 30 }) ?? Promise.resolve(null));
      if (trouble) throw stop('codec', trouble);
    };
    try { return (await Promise.all([work(found, AbortSignal.any([signal, vain.signal])), check()]))[0]; } finally { vain.abort(); }
  }
  async function tuneOf(wish: string | null, signal: AbortSignal): Promise<Tune | null> {
    if (!wish) return null;
    try { return await deps.tune(wish, deps.stock().films, signal); } catch (error) {
      if (signal.aborted) throw error;
      // Without a connection no other tune would come either: a series waits for it.
      if (error instanceof TypeError || error instanceof DOMException && /^(Timeout|Abort)Error$/.test(error.name)) throw stop('offline', 'Мелодия не загрузилась. Проверь интернет и нажми ещё раз.', 'retry');
      throw stop('music', 'Эта мелодия не открылась. Выбери другую или «Без музыки» и нажми ещё раз.');
    }
  }

  async function analyse(file: File, name: string, clip: Clip | undefined, signal: AbortSignal, step: Step, where: string, facts?: Facts): Promise<{ found: Material; names: Names }> {
    // A clip is the same one however often it is fetched, so a series does not look through it a second time.
    const id = clip ? `clip-${clip.id}` : sourceKey(file), note = where ? `${where}: ищу бои` : 'Ищу бои';
    if (!scans.has(id)) step('scan', note, 0);
    const scan = scans.get(id) ?? keep(scans, id, await patient(signal, () => step('scan', AWAIT), () => deps.scan(file, id, signal, value => step('scan', note, value))));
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
  async function read(shots: Parameters<typeof unread>[0], shown: readonly Material[], signal: AbortSignal, step: Step, where = ''): Promise<void> {
    const open = unread(shots, watched), jobs = shown.filter(m => open.has(m.id));
    if (!jobs.length) return;
    const note = where ? `${where}: ловлю выстрелы` : 'Ловлю выстрелы';
    step('shots', note, 0);
    const answers = await deps.watch(jobs.map(m => ({ file: m.file, pieces: open.get(m.id)!, joints: m.scan.cuts })), signal, value => step('shots', note, value));
    signal.throwIfAborted();
    jobs.forEach(({ id }, i) => { const seen = answers[i]; if (seen) keep(watched, id, learn(watched.get(id) ?? [], open.get(id)!.map((s, n) => ({ ...s, seen: seen[n] })))); });
  }
  /** What the plan needs besides: where nothing is played, and every moment the player shoots. */
  async function study(found: Material, signal: AbortSignal, step: Step, where = ''): Promise<Material> {
    if (deps.stills && !stills.has(found.id)) { step('scan', where ? `${where}: ищу экраны загрузки` : 'Ищу экраны загрузки', 1); keep(stills, found.id, await deps.stills(found.file, signal)); signal.throwIfAborted(); }
    const match: Material = { ...found, still: stills.get(found.id) ?? [] };
    await read(filmOf(match).pieces.map(({ from, to }, i) => ({ id: `read-${i}`, sourceId: match.id, from, to, speed: 1, sound: 1 })), [match], signal, step, where);
    return { ...match, fired: (watched.get(match.id) ?? []).flatMap(w => w.seen.bursts.flatMap(b => b.shots.map(s => s.time)).filter(t => t >= w.start && t < w.end)).sort((a, b) => a - b) };
  }

  /** Recordings of the person, in the order they were given. A broken one among good ones is left out and named. */
  async function look(given: readonly File[], choice: Choice, tune: Tune | null, signal: AbortSignal, step: Step): Promise<Ready> {
    const all = [...new Map(given.map(f => [sourceKey(f), f])).values()], list = all.slice(0, LIMITS.recordings), notes = all.length > list.length ? [`За один раз беру до ${LIMITS.recordings} записей, поэтому взял первые ${LIMITS.recordings}.`] : [];
    const material: Material[] = [], names = new Map<string, Names>(), bad = new Map<string, string[]>();
    /** Files with the same fault share one sentence: a whole folder of them would not fit on the page. */
    const skip = (file: File, why: string) => bad.set(why, [...bad.get(why) ?? [], `«${file.name}»`]);
    let sum = 0;
    for (const [i, file] of list.entries()) {
      const where = list.length > 1 ? `Запись ${i + 1} из ${list.length}` : '';
      step('scan', where ? `${where}: открываю` : 'Открываю запись');
      const seconds = await deps.seconds?.(file, signal).catch(() => 0) ?? 0;
      signal.throwIfAborted();
      if (seconds > LIMITS.recordingSeconds + 1) { skip(file, ` длиннее ${LIMITS.recordingSeconds / 60} минут. Обрежь или раздели на части.`); continue; }
      if (material.length && sum + seconds > MOST) { notes.push(`На одно видео записей слишком много, поэтому взял первые ${material.length}. Из остальных собери ещё одно.`); break; }
      try {
        const { found, names: seen } = await analyse(file, file.name, undefined, signal, step, where), twin = material.findIndex(m => sameMatch(first(m), first(found)));
        names.set(found.id, seen);
        // The same match must not be shown twice. The longer copy stays.
        const longer = twin >= 0 && found.scan.duration > material[twin].scan.duration + .5;
        if (twin >= 0) notes.push(`Запись «${longer ? material[twin].name : found.name}» повторяет «${longer ? found.name : material[twin].name}», взял одну.`);
        if (twin >= 0 && !longer) continue;
        const ready = await study(found, signal, step);
        if (longer) material[twin] = ready; else { material.push(ready); sum += found.scan.duration; }
      }
      catch (error) {
        if (signal.aborted || !(error instanceof ScanProblem)) throw error;
        if (error.kind === 'browser') throw stop('codec', error.message);
        if (error.kind === 'site') throw stop('offline', error.message, 'retry');
        skip(file, `: ${error.message}`);
      }
    }
    const skipped = [...bad].map(([why, files]) => [files.length > 1 ? 'записи' : 'запись', files.join(', ') + why]);
    if (!material.length) throw stop('codec', [...skipped.map(([, text]) => text), ...notes].join(' '));
    notes.push(...skipped.map(([word, text]) => `Пропустил ${word} ${text}`));
    return { mode: 'files', choice, options: optionsOf(choice, tune), tune, seed: seedOf(deps.now()), material, names, notes };
  }

  /** A whole match of the feed that was in no film yet, or as many clips as ten minutes need. The next one is on its way while one is looked through. */
  async function gather(choice: Choice, tune: Tune | null, signal: AbortSignal, step: Step): Promise<Ready> {
    const seed = seedOf(deps.now()), note = (item: Unsuitable) => deps.note(m => addUnsuitable(m, item));
    step('search', 'Смотрю, что есть в ленте');
    let library: Clip[], matches: Clip[], known: ReadonlyMap<string, Facts> = new Map();
    try { [library, known, matches] = await Promise.all([deps.library(signal), deps.known?.(signal) ?? known, deps.matches?.(signal).catch(error => { if (signal.aborted) throw error; return []; }) ?? []]); }
    catch (error) { if (signal.aborted) throw error; throw stop('offline', 'Лента не отвечает. Проверь интернет и нажми ещё раз.', 'retry'); }
    const { clips: before, films: made } = deps.stock(), memory = deps.memory(), rejected = new Set(deps.feedback().rejected);
    const spoiled = new Set([...deps.aside(), ...rejected, ...avoidedClips({ ...memory, reels: [], used: [] }, deps.now())]);
    // Another number, another film, also where nothing but the number is remembered: whole matches first, one for each film.
    const past = !before.size && made ? supposed(library, known, spoiled, made) : null, passed = past ? made : 0;
    const whole = matches.filter(c => c.duration >= WHOLE.recording && c.duration <= LIMITS.recordingSeconds && c.ratio >= WIDE && !before.has(c.id) && !spoiled.has(c.id) && !unlucky.has(c.id)).slice(passed, passed + 2), { queue: clips, aside } = lineUp(library, known, past?.used ?? before, spoiled, past?.seed ?? seed);
    const late = (id: string) => deps.now() - (missed.get(id) ?? -Infinity) < MISSED, behind = new Set(clips.flatMap(({ clip: { id } }) => unlucky.has(id) || late(id) ? [id] : []));
    // Every press has another order, so what an earlier try has fetched already would hardly come up again.
    const queue: (Choosable & { whole?: true })[] = [...whole.map(clip => ({ clip, whole: true as const })), ...clips.sort((a, b) => Number(behind.has(a.clip.id)) - Number(behind.has(b.clip.id)) || (a.last ?? 0) - (b.last ?? 0) || Number(files.has(b.clip.id)) - Number(files.has(a.clip.id)))];
    const material: Material[] = [], names = new Map<string, Names>(), again = new Set<string>(), failed = new Set<string>(), silent: string[] = [], rest = new AbortController(), running = AbortSignal.any([signal, rest.signal]);
    let have = 0, live = 0, tried = 0, /** Failures since the last file came down. */ row = 0, offline = false, share = 0;
    const traces = [...before].flatMap(([id, at]) => { const facts = known.get(id); return facts ? [{ at, trace: traceOf(facts) }] : []; });
    /** A repost under another ID is the clip that was shown: it waits until the new ones are over. */
    const pick = () => {
      for (;;) {
        const next = queue.shift(), facts = next && next.last === undefined ? known.get(next.clip.id) : undefined, twin = facts && traces.find(t => sameFights(t.trace, traceOf(facts)));
        if (!next || !twin) return next;
        queue.push({ ...next, last: twin.at });
      }
    };
    type Load = Choosable & { whole?: true; /** Came down in an earlier try. */ held: boolean; where: string; note: string; progress: number | null; arrival: Promise<{ file?: File; error?: unknown }> };
    let shown: Load | null = null, ahead: Load | null = null;
    /** How much of a clip will be shown, as far as it is known before the download. */
    const hoped = (clip: Clip): number => { const facts = known.get(clip.id); return facts ? brings(facts) : clip.duration * .6; };
    /** One number for the whole gathering: it grows with every second that is found. */
    const tell = (item: Load): Step => (stage, note, progress) => {
      const [from, to] = stage === 'download' ? [0, .25] : stage === 'scan' ? [.25, .8] : [.8, 1], goal = item.whole ? item.clip.duration : GATHER;
      share = Math.max(share, Math.min(.99, ((item.whole ? 0 : live) + (item.whole ? item.clip.duration : hoped(item.clip)) * (from + (to - from) * (progress ?? 0))) / goal)); step(stage, note, share);
    };
    const load = (): Load | null => {
      const next = tried < MAX_DOWNLOADS ? pick() : undefined;
      if (!next) return null;
      const { clip } = next, where = next.whole ? 'Целая катка' : `Ролик ${++tried}`, had = files.get(clip.id), item = { ...next, held: !!had, where, note: `${where}: скачиваю`, progress: 0 } as Load;
      item.arrival = (had ? Promise.resolve(had) : deps.download(clip, running, (text, progress) => {
        const size = /[\d, из]+МБ$/.exec(text)?.[0].trim();
        item.note = `${where}: скачиваю${size ? `, ${size}` : ''}`; item.progress = progress ?? null;
        if (shown === item) tell(item)('download', item.note, item.progress);
      })).then(file => ({ file: keep(files, clip.id, file) }), error => ({ error }));
      return item;
    };
    /** Looks through one recording. Nothing comes back when it is no use; then its file is let go. */
    const through = async ({ clip, where, arrival, ...item }: Load): Promise<Material | null> => {
      const step = tell({ clip, where, arrival, ...item }), { file, error } = await arrival;
      shown = null;
      if (!file) {
        if (signal.aborted) throw error;
        offline = error instanceof TypeError; if (!offline) silent.push(clip.id);
        // One that did not come down a moment ago either says nothing new about the connection.
        if (!late(clip.id)) row++;
        failed.add(clip.id); missed.set(clip.id, deps.now());
        return null;
      }
      // The source is well, so whatever it refused before is gone: for a day nobody asks for it. The last ones may only have met a bad moment.
      if (!item.held) { row = 0; missed.delete(clip.id); for (const id of silent.splice(0)) note({ id, at: deps.now(), why: 'file' }); }
      const useless = () => { files.delete(clip.id); return null; };
      // The connection has nothing to do while this clip is looked through.
      if (!item.whole && live + hoped(clip) < GATHER && material.length + 1 < LIMITS.recordings) ahead = load();
      try {
        const { found, names: seen } = await analyse(file, clip.title, clip, signal, step, where, known.get(clip.id));
        if (!kills(found.scan) || found.scan.width < found.scan.height * WIDE) { deps.putAside(clip.id); return useless(); }
        if (material.some(m => sameFights(traceOf(first(m)), traceOf(first(found))))) return useless();
        // Nobody else is advertised here. A name at the side is no trouble for the short video.
        if (!crisp(found.scan, seen)) { deps.putAside(clip.id); if (!seen.beside) note({ id: clip.id, at: deps.now(), why: 'poor' }); return useless(); }
        const studied = await study(found, signal, step, where);
        names.set(found.id, seen);
        return studied;
      } catch (error) {
        if (signal.aborted || !(error instanceof ScanProblem)) throw error;
        if (error.kind === 'browser') throw stop('codec', error.message);
        if (error.kind === 'site') throw stop('offline', error.message, 'retry');
        note({ id: clip.id, at: deps.now(), why: error.kind === 'codec' ? 'codec' : 'file' });
        return useless();
      }
    };
    try {
      for (let item = load(); item; item = ahead ?? load()) {
        ahead = null; shown = item;
        tell(item)('download', item.note, item.progress);
        const found = await through(item);
        // The source does not answer, more requests would not help.
        if (row >= DEAD) break;
        // After a match that was no use the clips begin at the beginning.
        if (!found) { if (item.whole) share = 0; continue; }
        const long = filmOf(found).whole;
        if (item.whole && long < WHOLE.recording) { deps.putAside(item.clip.id); files.delete(item.clip.id); share = 0; continue; }
        material.push(found); have += long; live += lively(found);
        if (item.last !== undefined && !past) again.add(item.clip.id);
        if (item.whole || live >= GATHER || material.length >= LIMITS.recordings) break;
      }
    } finally { rest.abort(); }
    for (const id of silent) note({ id, at: deps.now(), why: 'busy' });
    // What is here already waits for the next try: a short film would only hide that the connection was lost.
    if (have < WHOLE.film && row > 2 || have < WHOLE.film / 4 && failed.size > 2) throw stop('download', offline ? 'Ролики не скачались: нет связи с Kuaishou. Проверь интернет и нажми ещё раз.' : 'Ролики не скачались: Kuaishou не отдаёт файлы. Попробуй позже.', 'retry');
    if (have < WHOLE.film / 4) {
      throw stop('empty', `Подходящих роликов в ленте почти нет${aside || deps.aside().size ? ': в остальных чужая надпись или слабая картинка' : ''}. Новые сайт ищет сам, загляни позже или возьми свои записи.`);
    }
    // The person has to know why the film looks familiar or is short.
    const absent = new Set([...failed, ...[...missed.keys()].filter(late)]), lost = absent.size, notes = [...again.size ? [again.size === material.length ? `${[...absent].some(id => !before.has(id)) ? 'Новые ролики сейчас не скачались' : 'Новых роликов в ленте сейчас нет'}, поэтому все ролики тут уже были в прошлых видео. Порядок и слова другие.` : `Новых роликов не хватило: ${again.size} из ${material.length} уже были в прошлых видео.`] : [], ...have < WHOLE.film ? [`Чистых роликов хватило только на ${clock(have)}${lost ? `, ещё ${lost} ${plural(lost, 'не скачался', 'не скачались', 'не скачались')}` : ''}, поэтому видео короче 10 минут.`] : []];
    return { mode: 'feed', choice, options: optionsOf(choice, tune), tune, seed, material: arrange(material, past?.seed ?? seed, past?.opened), names, notes };
  }

  /** The shots of the pieces that are in the video. Only what no earlier video of this session has shown is read. */
  async function findShots(project: YouTubeProject, shown: readonly Material[], signal: AbortSignal, step: Step): Promise<{ fire: NonNullable<RenderFiles['fire']>; found: ShotsFound; silent: string[] }> {
    await read(project.shots, shown, signal, step);
    const seen = new Map(shown.flatMap(m => { const all = watched.get(m.id); return all ? [[m.id, all] as const] : []; })), places = place(project), found = shotsOf(places, project.fps, seen);
    if (found.shots.length) return { fire: { seen }, found, silent: silentOnes(places, found) };
    const loud = new Map(shown.map(m => [m.id, m.scan.sound]));
    return { fire: { seen, loud }, found: shotsOf(places, project.fps, seen, [], loud), silent: [] };
  }

  /** Everything after the looking: the words, the voice, the picture, the check, the cover, and all of it into the folder. */
  async function make(plan: Ready, signal: AbortSignal, step: Step, startedAt: number): Promise<Film> {
    const { choice, material, mode, tune } = plan, former = mode === 'again' ? state.film : null;
    ready = plan; last = () => run(plan.mode, (signal, step, startedAt) => make(plan, signal, step, startedAt));
    if (mode !== 'again') { step('story', choice.narrator ? 'Пишу текст' : 'Складываю план'); await quick(signal); }
    // What was left out belongs to the refusal: the whole match may be among it.
    const write = () => { try { return outlineWhole(material, plan.options, plan.seed); } catch (error) { if (!(error instanceof StoryProblem)) throw error; throw stop('fights', [error.message, ...plan.notes].join(' ')); } };
    plan.outline ??= write();
    let spoken: Spoken[] = [];
    if (choice.narrator) {
      const key = (line: Line) => `${line.style} ${line.spoken}`;
      const say = async (lines: readonly Line[], part: (p: number) => number): Promise<Spoken[]> => {
        const fresh = lines.filter(l => !voices.has(key(l)));
        step('voice', 'Готовлю голос', part(0));
        try { for (const said of fresh.length ? await patient(signal, () => step('voice', AWAIT), () => deps.speak(fresh, signal, (progress, note) => step('voice', note, part(progress)))) : []) keep(voices, key(fresh.find(l => l.id === said.id)!), said, 400); }
        catch (error) { if (signal.aborted) throw error; throw stop(error instanceof LostProblem ? 'offline' : 'voice', `Озвучить не вышло. ${messageOf(error)}${mode === 'again' ? '' : ' Или собери видео без диктора: с надписями, звуком игры и музыкой.'}`, 'retry', ...(mode === 'again' ? [] : ['silent' as const])); }
        signal.throwIfAborted();
        const all = lines.flatMap(l => { const said = voices.get(key(l)); return said ? [{ ...said, id: l.id }] : []; });
        if (mode !== 'again') deps.writeStock(withVoice(deps.stock(), all.flatMap(({ id, pcm, rate }) => { const line = lines.find(l => l.id === id)!; return [{ id, seconds: pcm.length / rate, guess: estimate(line.spoken) }]; })));
        return all;
      };
      const known = plan.options.whole.voice?.seconds, unsure = mode !== 'again' && !plan.heard && plan.outline.lines.filter(l => !known?.has(l.id)).length > 12;
      spoken = await say(plan.outline.lines, p => unsure ? p * .7 : p);
      // The plan was made with guesses about the voice. With the real lengths of the lines there are no holes and no line falls out; only a few of them are new.
      if (unsure) { plan.options = { ...plan.options, whole: { ...plan.options.whole, voice: voice() } }; plan.outline = write(); plan.heard = true; spoken = await say(plan.outline.lines, p => .7 + p * .3); }
    }
    await quick(signal);
    const { outline, options } = plan, shapedProject = shaped(layOutWhole(outline, material, spoken, options), choice.quality, material), shown = new Set(shapedProject.shots.map(s => s.sourceId));
    const seen = material.flatMap(m => { const names = plan.names.get(m.id); return names && shown.has(m.id) ? [[m.id, names] as const] : []; }), trims = Object.fromEntries(seen.flatMap(([id, { cut }]) => cut ? [[id, cut]] : [])), marks = Object.fromEntries(seen.flatMap(([id, { stays }]) => stays?.length ? [[id, stays]] : [])), covers: Record<string, Veil[]> = Object.fromEntries(material.flatMap(({ id, scan }) => { const lines = shown.has(id) ? burned(scan) : null; return lines ? [[id, [lines]]] : []; }));
    const project = withTricks({ ...shapedProject, effects: 'normal', ...(Object.keys(trims).length ? { trims } : {}), ...(Object.keys(marks).length ? { marks } : {}), ...(Object.keys(covers).length ? { covers } : {}) });
    const used = material.filter(m => shown.has(m.id)), recordings = new Map(used.map(m => [m.id, m.file])), clean = choice.recorded ? null : await findShots(project, used, signal, step);
    step('render', 'Собираю видео', 0);
    const made = await patient(signal, () => step('render', AWAIT), () => deps.render(project, { recordings, ...(clean ? { fire: clean.fire } : {}), speech: spoken.filter(s => project.narration.some(l => l.id === s.id)), ...(tune ? { music: tune.file, more: tune.more } : {}) }, { signal, onProgress: (progress, note) => step('render', note, Math.min(1, Math.max(0, progress))) }));
    const late = limit(CHECKING), either = AbortSignal.any([signal, late.signal]);
    try {
      signal.throwIfAborted();
      step('check', 'Проверяю готовый файл');
      await orStopped(either, deps.verify(made.file, { seconds: lengthOf(project), width: project.width, height: project.height, fps: project.fps }, either)).finally(late.end).catch(error => { throw late.signal.aborted && !signal.aborted ? new Error('Готовый файл не проверился: видеокодек перестал отвечать. Закрой лишние вкладки и попробуй ещё раз.') : error; });
      signal.throwIfAborted();
    } catch (error) { late.end(); deps.letGo?.(made.file); throw error; }
    // The browser keeps one finished video on the disk. From here on it is the new one: the one before stays until its successor has passed the check.
    if (state.film) { const { url, cover } = state.film; deps.revoke(url); if (cover) deps.revoke(cover.url); set({ film: null }); }
    if (own) deps.letGo?.(own); own = null;
    const now = deps.now(), name = reelName(outline.title, now, 'YouTube'), id = `film-${now.toString(36)}-${serial}`;
    // From here on the video is finished: a late stop must not throw it away.
    saving = true;
    const say = (note: string) => { if (state.job) set({ job: { ...state.job, note: chained?.signal.aborted ? LAST : note, progress: null, saving: true } }); };
    const picture = { project, film: made.file, seconds: made.seconds, recordings, title: outline.title, facts: outline.facts, ...told(project, used) };
    const turn = Math.max(0, deps.stock().films - (mode === 'again' ? 1 : 0));
    let [cover, ...spare]: readonly Blob[] = former?.cover ? [former.cover.blob, ...former.spare] : [], coverProblem: string | undefined;
    if (!cover && deps.cover) { say('Видео готово, рисую обложку'); try { [cover, ...spare] = await draw({ ...picture, seed: plan.seed, turn }); } catch (error) { coverProblem = messageOf(error); } }
    // The wordings below the videos take turns.
    const placed = new Set(project.narration.map(l => l.id)), texts = { description: description(project, material, tune?.credit, turn), comment: firstComment(project, material, turn), chapters: chapterList(project), subtitles: srt(project), tags: tagsOf(project, used) }, title = outline.title;
    const older = former && (state.past.find(p => p.id === former.id)?.video ?? former.left);
    let video: string | undefined, saveProblem: string | undefined, laid: string | Placed | null | undefined, folderProblem: string | undefined, file = made.file, linked = false;
    say('Видео готово, сохраняю');
    try { laid = await deps.save?.(filesOf({ title, file: made.file, covers: cover ? [cover, ...spare] : [], ...texts }), title.split(' | ')[0].slice(0, 90)); } catch (error) { folderProblem = messageOf(error); }
    const { path: folder, video: there } = typeof laid === 'string' ? { path: laid, video: undefined } : laid ?? { path: undefined, video: undefined };
    // A film has hundreds of megabytes, so it lies on the disk once: in the person's folder, or else in «Мои видео». The page shows it from there.
    if (there && deps.link) try { const own = await there.getFile(); if (own.size !== file.size) throw new Error('not the whole film'); video = (await deps.link(there, name, own.size, made.seconds)).id; file = own; linked = true; } catch { /* Then a copy, as without a folder. */ }
    if (folder) await thin(linked);
    if (!linked) {
      if (made.file.size > ARCHIVE_LIMIT) saveProblem = 'файл больше 1 ГБ';
      else try { video = (await deps.archive(made.file, name, made.seconds, older || undefined)).id; } catch (error) { saveProblem = messageOf(error); }
      if (video && deps.copy) file = await deps.copy(video).catch(() => made.file);
    }
    if (file !== made.file) deps.letGo?.(made.file); else own = file;
    // The changed film takes the place of the one before, also in «Мои видео».
    if (older && video && video !== older) await deps.drop?.(older).catch(() => {});
    if (cover) await deps.keepCover?.(id, cover).catch(() => {});
    if (mode !== 'again') deps.writeStock(withFilm(deps.stock(), { clips: used.flatMap(m => m.clip?.id ?? []), title, at: now }));
    const notes = [...plan.notes, ...(mode === 'feed' ? [] : material.filter(m => !shown.has(m.id)).map(m => `В записи «${m.name}» нечего показать, в видео её нет.`)), ...(mode === 'files' && made.seconds < WHOLE.film ? [`${material.length > 1 ? 'Записи короткие' : 'Запись короткая'}, поэтому видео вышло на ${clock(made.seconds)}, а не на 10 минут.`] : []),
      // A song of the person may bring a claim on YouTube, so it does not stand in for the tune of the site in silence.
      ...(choice.music === 'auto' && !isSiteTune(tune?.id) ? [`Мелодия с сайта не загрузилась, поэтому ${tune ? 'играет твоя. За известную песню YouTube может кинуть жалобу или забрать деньги с видео' : 'видео вышло без музыки'}.`] : []),
      ...(clean ? shotNotes(clean.found.by, used.filter(m => clean.silent.includes(m.id)).map(m => m.name)) : []),
      ...(used.some(m => plan.names.get(m.id)?.left) ? ['В записи осталась чужая надпись или наклейка: она стоит там, где её не срезать.'] : [])];
    const past: PastFilm = { id, at: now, title, name, seconds: made.seconds, ...(video ? { video } : {}), ...(linked ? { linked } : {}), ...(folder ? { folder } : {}), ...(options.outro ? { invite: options.outro.heading } : {}), ...texts, said: project.narration.map(l => l.id) };
    list(recent([...films().filter(p => p.id !== former?.id), past]));
    files.clear(); for (const { clip } of used) if (clip) unlucky.delete(clip.id);
    return { id, url: deps.url(file), file, name, title, seconds: made.seconds, width: made.width, height: made.height, fps: made.fps, project, ready: plan, outline, unspoken: choice.narrator ? outline.lines.filter(l => !placed.has(l.id)).map(l => l.id) : [], ...texts, ...(cover ? { cover: { blob: cover, url: deps.url(cover) } } : {}), ...(coverProblem ? { coverProblem } : {}), spare, covers: 1,
      shots: clean && { count: clean.found.shots.length, by: clean.found.by }, notes, saved: !!video, saveProblem, ...(older && !video ? { left: older } : {}), folder, folderProblem, took: (deps.now() - startedAt) / 1000 };
  }
  /** A cover may take its time, but not all of it. */
  function draw(order: CoverOrder): Promise<readonly Blob[]> {
    const late = limit(DRAWING);
    return orStopped(late.signal, deps.cover!(order, late.signal)).finally(late.end).catch(error => { throw late.signal.aborted ? new Error('Обложка рисовалась слишком долго.') : error; });
  }
  /** An endless chain must not fill the disk. What lies in the person's folder keeps only its newest copies here, and none once the page can open the folder itself. */
  async function thin(all: boolean): Promise<void> {
    if (!deps.drop) return;
    const now = films(), old = now.filter(p => p.video && p.folder && !p.linked).slice(0, all ? undefined : -(COPIES - 1)), gone = new Set<string>();
    for (const { video } of old) try { await deps.drop(video!); gone.add(video!); } catch { /* It is only another copy. */ }
    if (gone.size) list(now.map(({ video, ...p }) => video && !gone.has(video) ? { ...p, video } : p));
  }

  /** Half an hour of work must not end on a full disk, so it is asked before every film. */
  async function space(choice: Choice, signal: AbortSignal): Promise<void> {
    if (!deps.room) return;
    const fits = await orStopped(signal, deps.room(choice.quality)), { chain } = state;
    if (fits < 1) throw stop('room', noRoom(NEED.film.originals + 2 * NEED.film[choice.quality]));
    if (chain) set({ chain: { ...chain, room: roomNote(fits, chain.of && chain.of - chain.made) || undefined } });
  }

  /** One film of the feed. */
  function one(choice: Choice): Promise<boolean> {
    const work = () => run('feed', async (signal, step, startedAt) => { await space(choice, signal); return make(await able(choice, signal, (tune, s) => gather(choice, tune, s, step)), signal, step, startedAt); });
    // Their files go as well: every one has up to a hundred megabytes.
    for (const id of unlucky) files.delete(id);
    ready = null; last = work; voices.clear();
    return work();
  }
  /** Films one after another. One that failed is tried once more and then replaced by another; three failures in a row end it with their reason. Without a connection it waits longer and longer first. `made` films of the same press were finished before the page was closed. */
  async function several(choice: Choice, of: Count, made = 0): Promise<boolean> {
    const controller = chained = new AbortController(), { signal } = controller, dark = borrow(deps.awake?.());
    let failed = 0, lost = 0, trouble = '';
    const end = (patch: Partial<FilmState>) => { if (chained === controller) { chained = null; set({ chain: null, ...patch }); } };
    const count = () => `${made} видео`, tell = (more: Partial<Chain> = {}) => set({ chain: { of, number: made + (!of || made < of ? 1 : 0), made, ...(trouble ? { trouble } : {}), ...more } });
    set({ chain: { of, number: made + 1, made }, problem: null, notice: '' });
    try {
      while (!of || made < of) {
        const good = failed === 1 && state.problem?.offers.includes('retry') && last ? await last() : await one(choice);
        if (signal.aborted) { made += Number(good); end({ notice: made ? `Остановлено. Готово: ${count()}.` : 'Остановлено.', problem: null }); return made > 0; }
        if (good) {
          const film = state.film!;
          made++; failed = lost = 0; trouble = film.folderProblem && film.saved ? `В папку не легло, видео пока в «Моих видео». ${film.folderProblem}` : ''; tell();
          // Without a copy anywhere the next film would wipe this one out.
          if (!film.saved && !film.folder && (!of || made < of)) { end({ problem: { kind: 'room', text: `Дальше не собираю: готовое видео не сохранилось (${film.folderProblem ?? film.saveProblem}). Скачай его, потом выбери папку для готовых видео или освободи место в «Моих видео».`, offers: [] } }); return true; }
          continue;
        }
        const why = state.problem, away = why?.kind === 'offline' || why?.kind === 'download';
        // Another try would only meet the same.
        if (why && ['busy', 'codec', 'music', 'empty', 'room'].includes(why.kind)) { end({}); return made > 0; }
        if (away ? lost >= AWAY.length : ++failed >= GIVE_UP) { end({ problem: { kind: why?.kind ?? 'render', text: `${away ? 'Уже восемь часов ничего не скачивается' : 'Три раза подряд не вышло'}, поэтому остановил.${made ? ` Готово: ${count()}.` : ''} ${why?.text ?? ''}`.trim(), offers: [] } }); return made > 0; }
        const ms = away ? AWAY[lost++] : 2_000;
        if (away) tell({ waiting: awayNote(why!.kind, deps.now() + ms) });
        await (deps.pause ?? wait)(ms, signal);
        if (away && !signal.aborted) tell();
        if (signal.aborted) { end({ notice: made ? `Остановлено. Готово: ${count()}.` : 'Остановлено.', problem: null }); return made > 0; }
      }
      end({ notice: `Готово: ${count()}.${trouble && ` ${trouble}`}` });
      return true;
    } finally { dark(); end({}); }
  }

  const free = () => !state.job && !state.chain;
  return {
    get: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** The one button: a film out of the feed, or several one after another. */
    make(choice: Choice, of: Count = 1, made = 0): Promise<boolean> { return free() ? of === 1 ? one(choice) : several(choice, of, made) : Promise.resolve(false); },
    /** Recordings the person has made, one match or several. */
    files(given: readonly File[], choice: Choice): Promise<boolean> {
      if (!free() || !given.length) return Promise.resolve(false);
      const work = () => run('files', async (signal, step, startedAt) => { await space(choice, signal); return make(await able(choice, signal, (tune, s) => look(given, choice, tune, s, step)), signal, step, startedAt); });
      ready = null; last = work; voices.clear();
      return work();
    },
    /** The same video with the words the person has changed, and with the tune and the game sound that are chosen now. */
    again(lines: readonly Line[], sound?: Pick<Choice, 'music' | 'recorded'>): Promise<boolean> {
      const { film } = state;
      if (!film || !free()) return Promise.resolve(false);
      const { choice: was, options, tune: played } = film.ready, choice = { ...was, ...(sound ? { music: sound.music, recorded: sound.recorded } : {}) };
      const work = () => run('again', async (signal, step, startedAt) => {
        const tune = choice.music === was.music ? played : await tuneOf(choice.music, signal);
        return make({ ...film.ready, mode: 'again', choice, tune, options: { ...options, music: !!tune, whole: { ...options.whole, recorded: !!choice.recorded } }, outline: { ...film.outline, lines: [...lines] } }, signal, step, startedAt);
      });
      last = work;
      return work();
    },
    /** Draws another cover for the finished film. */
    async recover(): Promise<boolean> {
      const { film } = state, change = (patch: Partial<Film>) => { if (state.film?.id === film?.id && state.film) set({ film: { ...state.film, ...patch } }); };
      if (!film || film.drawing || !deps.cover) return false;
      change({ drawing: true });
      try {
        const shown = new Set(film.project.shots.map(s => s.sourceId)), used = film.ready.material.filter(m => shown.has(m.id));
        // The ones that were drawn together with the first come before a new drawing.
        const [cover, ...spare] = film.spare.length ? film.spare : await draw({ project: film.project, film: film.file, seconds: film.seconds, recordings: new Map(used.map(m => [m.id, m.file])), title: film.title, facts: film.outline.facts, ...told(film.project, used), seed: film.ready.seed + film.covers * 101, turn: Math.max(0, deps.stock().films - 1) + film.covers });
        if (!cover) throw new Error('Обложка не нарисовалась.');
        if (state.film?.id !== film.id) return false;
        const old = state.film.cover;
        change({ cover: { blob: cover, url: deps.url(cover) }, spare, covers: film.covers + 1, drawing: false, coverProblem: undefined }); if (old) deps.revoke(old.url);
        await deps.keepCover?.(film.id, cover).catch(() => {});
        list(films().map(p => p.id === film.id ? { ...p, covers: film.covers + 1 } : p));
        return true;
      } catch (error) { change({ drawing: false, coverProblem: messageOf(error) }); return false; }
    },
    /** After a problem: once more, from the point that broke. */
    retry(): Promise<boolean> { return last && free() ? last() : Promise.resolve(false); },
    /** Without a narrator, when the voice does not work. The recordings are already looked through. */
    silent(): Promise<boolean> {
      const plan = ready;
      if (!plan || !free()) return Promise.resolve(false);
      return run(plan.mode, (signal, step, startedAt) => make({ ...plan, choice: { ...plan.choice, narrator: false }, options: { ...plan.options, narrator: false }, outline: undefined }, signal, step, startedAt));
    },
    /** Stops this film and everything that would come after it. A film that is finished already is still put away. */
    cancel(): void {
      chained?.abort();
      // The cover and the copies may take minutes. No other film follows, so from here on it is a single one and nothing is left to stop.
      if (chained && state.job?.saving) set({ job: { ...state.job, note: LAST }, chain: null });
      if (!current || current.signal.aborted || !state.job || saving) return;
      const id = serial, { job } = state;
      current.abort();
      set({ job: { ...job, note: 'Останавливаю…', progress: null } });
      // A decoder that hangs must not keep the button locked.
      const timer = setTimeout(() => { if (id === serial && state.job) { const made = state.chain?.made; serial++; current = chained = null; for (const give of [...borrowed]) give(); leave(); set({ job: null, chain: null, notice: made ? `Остановлено. Готово: ${made} видео.` : stopped() }); } }, 8000);
      (timer as { unref?: () => void }).unref?.();
    },
    dismiss(): void { set({ problem: null, notice: '' }); },
  };
}
export type FilmRunner = ReturnType<typeof createFilmRunner>;

/** What a cover may say about the recordings of a film. */
const told = (project: YouTubeProject, used: readonly Material[]): Pick<CoverOrder, 'whole' | 'sight'> => { const { whole, sight } = proven(used); return { whole: !!project.whole && whole, sight }; };
/** The files of one film, as they lie in its folder or are downloaded one by one. */
export const filesOf = ({ title, file, covers, description, tags, comment, subtitles }: { title: string; file: Blob; covers: readonly Blob[]; description: string; tags?: string; comment?: string; subtitles: string }): Finished[] => [
  { name: `${title.split(' | ')[0].slice(0, 90)}.mp4`, blob: file }, ...covers.map((blob, i) => ({ name: i ? `Обложка ${i + 1}.jpg` : 'Обложка.jpg', blob })),
  { name: 'Название, описание, теги.txt', blob: new Blob(['\ufeff' + textFile({ title, description, tags, comment })], { type: 'text/plain' }) }, ...(subtitles ? [{ name: 'Субтитры.srt', blob: new Blob(['\ufeff' + subtitles], { type: 'application/x-subrip' }) }] : []),
];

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
