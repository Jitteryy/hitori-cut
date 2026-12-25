import type { EditSettings, ExportRequest, ExportResult, OutputFps, VideoSource } from '../contracts';
import type { Feedback } from '../discovery';
import type { Clip } from '../metro-feed';
import { ELSEWHERE } from '../one-job';
import { serializeProject, sourceKey } from '../project';
import { NEED, noRoom, roomNote } from '../room';
import type { Placed } from '../save-folder';
import { exportRequest, followed, keepsCounting, lit, markKills, outputFps, reelSeconds, reelSettings, soundPlan, withTracks, type Voice } from './assemble';
import { accentInvitation, steadyWords, tidyWords } from './captions';
import type { FightEvent } from './events';
import { chooseHeading, inviteSeconds, postText } from './invite';
import { KitProblem, kitVolumes, speaking, voiceTurns, type Kit, type KitFiles, type VoiceKit } from './kit';
import { asCounted, withSight, type Facts } from './known';
import { addReel, addUnsuitable, addUsed, alreadyUsed, avoidedClips, countRatings, failedClips, forgetRatings, joinMemory, lastUses, linkedClips, namedClips, poorClips, toggleComplaint, usedClips, type Complaint, type Memory, type Unsuitable } from './memory';
import { BATCH, BATCHES, shortlist } from './pick';
import { confirmed, differs, DRAFT_TASTES, familiar, grounded, planEdits, pushBefore, shortage, type AutoEdit, type Footage, type Shown, type Taste } from './plan';
import { rulesFrom, type Rules } from './ratings';
import type { Trace } from './reposts';
import { nameless, type Names } from './names';
import { ScanProblem, type Scan } from './scan';
import { covered } from './screen';
import type { Range } from './shots';
import type { ReelSound, ShotsFound, SoundRequest, TrackVolumes } from './sound/contracts';
import { chooseTitle, namesKills, plural, spread, type Observed } from './titles';

/** A recording the person chose, or a clip of the feed that still has to be downloaded. */
export type Chosen = { file: File; clip?: Clip } | { file?: undefined; clip: Clip };
export type Stage = 'search' | 'download' | 'scan' | 'sound' | 'render' | 'save';
/** 'sound' only changes the tune or the volumes of the finished reel: it goes through the stages sound, render and save. */
export type Job = { mode: 'auto' | 'chosen' | 'remake' | 'sound'; stage: Stage; note: string; /** Null while the size of the work is unknown. */ progress: number | null; startedAt: number };
/** 'unsaved': the reel on the page is the only copy, and the next one would take its place. */
export type ProblemKind = 'setup' | 'busy' | 'offline' | 'empty' | 'fights' | 'download' | 'codec' | 'render' | 'same' | 'room' | 'unsaved';
export type Problem = { kind: ProblemKind; text: string; /** What is still possible if the person wants it: another edit of used clips, a draft built on the sound of shots, or to let go of the unsaved reel. */ offer?: 'again' | 'sound' | 'drop'; /** The clips that were left aside may still be taken. */ rest?: true };
type Material = { source: VideoSource; scan: Scan; clip?: Clip };
type Tune = { file: File; name: string; soundId: string };
/** What is heard in the finished reel. */
export type ReelTracks = { tune: { soundId: string; name: string } | null; volumes: TrackVolumes; /** How the times of the shots were found. */ by: ShotsFound['by']; /** How many shots sound. */ shots: number };
/** All that is needed to change the sound without the picture. */
type SoundParts = { plan: Omit<SoundRequest, 'tune' | 'volumes' | 'known' | 'signal' | 'onProgress'>; tune: Tune | null; made: ReelSound };
export type Reel = {
  id: string; url: string; blob: Blob; name: string; title: string; /** The question at the end. */ invite?: string; width: number; height: number; fps: OutputFps; duration: number;
  edit: AutoEdit; settings: EditSettings; /** What somebody laid over these pieces. */ names: Names; material: Material[]; voice: VoiceKit; sound: ReelTracks; parts: SoundParts;
  /** Every edit already made from this footage. A remake must differ from all of them. */
  made: AutoEdit[];
  draft: boolean; saved: boolean; saveProblem?: string; /** Where the file and its text lie by themselves. */ folder?: string; folderProblem?: string; seconds: number;
  /** The person has downloaded this very file or does not need it. */ taken?: true;
  /** Our own file in that folder: another sound is written into it. */ file?: FileSystemFileHandle; /** «Мои видео» leads to that file and holds no copy. */ linked?: boolean;
};
/** It lies nowhere but on the page. */
const onlyCopy = (reel: Reel | null): boolean => !!reel && !reel.saved && !reel.folder && !reel.taken;
const SAVE_IT = 'Скачай его и выбери папку для готовых видео, тогда место не кончится.';
const UNWRITTEN = 'Браузер не записал историю роликов. После перезапуска сайта они пропадут из списка, а клипы могут повториться. Проверь, что сайту разрешено хранить данные.';
/** One press makes several reels in a row. It stays here after the end, until something else is started. */
export type SeriesRun = { /** 0 is without an end. */ total: number; /** The finished reels by the IDs of their records, the newest last. */ made: string[]; running: boolean; /** Every fresh clip has been used, so earlier ones come again with other scenes and another narration. */ reused: boolean; /** The disk is nearly full, in words. */ room?: string };
export type AutoState = { job: Job | null; reel: Reel | null; problem: Problem | null; notice: string; memory: Memory; series: SeriesRun | null };

export type Deps = {
  kit(): Kit;
  /** `turns` are the narrations, the one that speaks now first. */
  open(kit: Kit, turns: readonly VoiceKit[]): Promise<KitFiles>;
  library(signal: AbortSignal): Promise<Clip[]>;
  /** Kills already counted in the clips of the feed. Without them the search only takes longer. */
  known?(signal: AbortSignal): Promise<ReadonlyMap<string, Facts>>;
  feedback(): Feedback;
  /** For the automatic search: the file or nothing. */
  download(clip: Clip, signal: AbortSignal, report: (message: string, progress?: number) => void): Promise<File>;
  /** For a clip the person chose: worth waiting for. */
  fetch(clip: Clip, signal: AbortSignal, report: (message: string, progress?: number) => void): Promise<File>;
  scan(file: File, id: string, signal: AbortSignal, progress: (value: number) => void): Promise<Scan>;
  /** Looks for somebody's name or sticker in exactly the pieces that will be shown. */
  inspect?(file: File, pieces: readonly Range[], signal: AbortSignal): Promise<Names>;
  /** The whole sound of a reel: narration, clean shots, tune. */
  sound(request: SoundRequest): Promise<ReelSound>;
  /** The same picture with another sound. */
  swap(video: Blob, sound: File, duration: number, signal: AbortSignal, progress: (value: number) => void): Promise<Blob>;
  tune(id: string): Promise<{ file: File; name: string }>;
  render(request: ExportRequest): Promise<ExportResult>;
  stopRender(): void;
  /** Opens the finished file the way a player would. */
  verify(file: File, signal: AbortSignal): Promise<{ duration: number; width: number; height: number }>;
  /** `instead` is the ID of an earlier copy that gives way to this one. */
  archive(blob: Blob, name: string, duration: number, instead?: string): Promise<{ id: string }>;
  /** Puts the finished file with its text into the folder the person chose. Null while there is no such folder. A plain path when the file cannot be opened there again. */
  deliver?(blob: Blob, name: string, text: string): Promise<string | Placed | null>;
  /** Shows a file of that folder in «Мои видео» instead of a second copy. */
  link?(file: FileSystemFileHandle, name: string, size: number, duration: number): Promise<{ id: string }>;
  /** How many more reels fit on the disk. */
  room?(): Promise<number>;
  /** Takes the work for this tab. Null when another tab is at it. */
  claim?(): Promise<(() => void) | null>;
  /** A pause between two attempts. */
  wait?(ms: number, signal: AbortSignal): Promise<void>;
  readMemory(): Memory; writeMemory(memory: Memory): boolean;
  /** The person chose these clips and got a finished video from them. */
  used?(clips: Clip[]): void;
  url(blob: Blob): string; revoke(url: string): void;
  now(): number;
  /** What else is being made on this device right now, in words. */
  occupied?(): string | null;
};
/** Originals one press may download. The next press goes on from there. */
export const MAX_ORIGINALS = 12;
/** So many clips are compared by their kills before the first download. */
const COMPARED = 40;
/** After this long a clear clip that carries the voice is taken as it is, without looking for a stronger one. */
const PATIENCE = 60_000;

/** A pause in long counting, so the page answers and the work can be stopped. */
export const quick = async (signal: AbortSignal) => {
  // A timer of a page in the background is held back for up to a minute, a message is not.
  await new Promise<void>(done => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); done(); }; port2.postMessage(0); });
  signal.throwIfAborted();
};
/** Until the time is over or the connection is back. */
export const pause = (ms: number, signal: AbortSignal) => new Promise<void>(done => { if (signal.aborted) return done(); const end = () => { clearTimeout(timer); signal.removeEventListener('abort', end); globalThis.removeEventListener?.('online', end); done(); }, timer = setTimeout(end, ms); signal.addEventListener('abort', end, { once: true }); globalThis.addEventListener?.('online', end); });
/** So many failures in a row end a series. */
export const MAX_MISSES = 3;
/** A router that starts anew or a source that refuses for a while must not end a night of work: the pauses grow to ten minutes and last for about eight hours. */
export const AWAY = [15, 30, 60, 120, 300, ...Array<number>(47).fill(600)].map(seconds => seconds * 1000);
/** Shown while it waits. */
export const awayNote = (kind: 'offline' | 'download' | string, next: number): string => `${kind === 'offline' ? 'Нет связи' : 'Ролики не скачиваются'}, попробую ещё раз в ${new Date(next).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
class Stop extends Error { constructor(readonly problem: Problem) { super(problem.text); } }
/** A stick that was pulled out or a network drive may never answer. So long the work waits for it, and after a stop only so long. */
const PATIENT = 120_000, HURRY = 10_000;
class Late extends Error {}
const FOLDER_SILENT = 'Папка не отвечает.', DISK_SILENT = 'Диск не отвечает.';
type Kept = Pick<Reel, 'saved' | 'saveProblem' | 'folder' | 'folderProblem' | 'file' | 'linked'>;
/** What is on its way into the folder and into «Мои видео», and what came when nobody waited any more. */
type Way = { folder?: Promise<Pick<Kept, 'folder' | 'file'>>; video?: Promise<string>; all?: Promise<Kept>; came?: Pick<Kept, 'folder' | 'file'> & { video?: string } };
const SILENT: Problem = { kind: 'offline', text: 'Лента не отвечает. Проверь интернет и нажми ещё раз. Свой файл можно смонтировать и без сети.' };
/** A file that lasts longer or shorter than planned is never handed out. */
function checkLength(duration: number, length: number): void { if (Math.abs(duration - length) > .12) throw new Error(`Готовое видео длится ${duration.toFixed(2)} с вместо ${length.toFixed(2)} с. Такой файл не выдаю, попробуй ещё раз.`); }
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const seconds = (n: number) => `${Math.round(n)} ${plural(Math.round(n), 'секунду', 'секунды', 'секунд')}`;
export const strong = (edit: AutoEdit): boolean => edit.eliminations >= 4 && edit.payoff <= 2.8 && edit.scenes.length >= 3;
/** Fewer lines or frames than this look soft and jerky on a full-height phone screen, and the title and the captions are lost among somebody else's words. A foreign name that cannot be cut away advertises somebody else. */
export const crisp = (scan: Pick<Scan, 'width' | 'height' | 'fps' | 'clutter' | 'words' | 'duration'>, names?: Names): boolean => Math.min(scan.width, scan.height) >= 680 && nameless(names) && scan.fps >= 28 && scan.clutter < .18 && covered(scan.words, [{ start: 0, end: scan.duration }]) < .4;
type Seen = { source: Pick<VideoSource, 'id'>; scan: Omit<Facts, 'score'>; clip?: Clip };
const footageOf = ({ source, scan, clip }: Seen): Footage => ({ sourceId: source.id, duration: scan.duration, events: scan.events, shots: scan.shots, moments: clip?.moments, jumps: scan.jumps, light: scan.light, words: scan.words.times });
/** The same recording without results that were shown already. They still stand there, so no piece may run into them. */
const without = (seen: Seen, shown: readonly number[]): Seen => ({ ...seen, scan: { ...seen.scan, events: seen.scan.events.map(e => familiar([e], shown.map(at => ({ at }))) ? { ...e, own: false } : e) } });
/** The usual lengths of a reel, in half seconds. How long the one was that another browser made is not known, so whatever any of them would show counts as shown. */
const LENGTHS = Array.from({ length: 19 }, (_, i) => 13.5 + i / 2);
/** Earlier versions kept results up to so many seconds apart in one scene: whoever has seen one of them has seen the next one too. */
const BESIDE = 3;
/** So many edits are looked at for one without a foreign name, so any of them may be the one that was made. */
const CLEANEST = 3;
/** With fewer unseen kills than this a second reel of the same recording is not worth making. */
const ENOUGH = 3;
/** Of two clips with fights the clearer one wins a close race, and the one that loses less at the top. */
const worth = (edit: AutoEdit, scan: Pick<Scan, 'height'>, clip: Clip, names?: Names): number => edit.score + clip.clarity * .5 + (scan.height >= 1000 ? .5 : 0) - (names?.cut ?? 0) * 2;
/** A clip in line and what its counted kills promise: 4 is strong and clear, 3 was not counted yet, 2 is clear, 1 soft or covered by somebody's words, 0 too short on its own. */
type Promised = { clip: Clip; level: number; value: number };
/** Counted kills keep their word, so no recording is fetched only to learn that it is weaker than the best one in hand. */
const better = (next: Promised | undefined, best: { crisp: boolean; value: number }): boolean => {
  if (!next?.level) return false;
  if (next.level > 2 || (next.level === 2) !== best.crisp) return next.level >= 2;
  return next.value > best.value;
};
export const patternOf = (scan: Pick<Scan, 'events'>) => scan.events.filter(e => e.kind === 'elimination' || e.kind === 'knock').map(e => Math.round(e.result * 100) / 100);
export const traceOf = (scan: Pick<Scan, 'events' | 'light'>): Trace => ({ times: patternOf(scan), light: scan.light });

const pastTimes = (signature: string) => signature.split('|').map(key => Number(key.slice(key.lastIndexOf(':') + 1)));
/** The scenes of an earlier reel, found again in a new analysis: a result may be dated a little differently. */
const pastScenes = (signature: string, edit: AutoEdit) => pastTimes(signature).map(time => ({ key: edit.scenes.find(s => Math.abs(s.first - time) < .45)?.key ?? `past:${time}` }));
const results = (edit: AutoEdit): Shown[] => edit.scenes.flatMap(s => s.events.map(e => ({ sourceId: e.sourceId, at: e.result })));

/** What the chosen edit shows, for the title. Nothing here is a guess. `card` is how long the invitation covers the end. */
export function observe(edit: AutoEdit, material: readonly Material[], length: number, card = 0): Observed {
  const clips = new Map(material.map(m => [m.source.id, m.clip])), order = edit.scenes.flatMap(s => s.events);
  // The last one is what falls before the card: under it nobody looks for him.
  let passed = 0, last: FightEvent | undefined;
  for (const [i, { start, duration }] of edit.segments.entries()) { for (const e of edit.scenes[i].events) if (passed + e.result - start < length - card) last = e; passed += duration; }
  // The confirmed ones that follow each other at once from the first of all on. Later they are no news: the title stands over the first scene, and there they are looked for.
  const first = edit.scenes[0].events.filter(confirmed), end = first.findIndex((e, i) => i > 0 && e.result - first[i - 1].result > 3), run = end < 0 ? first.length : end;
  return {
    eliminations: edit.scenes.flatMap(s => s.events).filter(confirmed).length,
    exact: edit.scenes.every(s => s.events.every(e => e.kind !== 'elimination' || confirmed(e))) && !material.some(m => m.scan.events.some(e => e.kind === 'unclear' && edit.segments.some(s => s.sourceId === m.source.id && e.result >= s.start && e.result <= s.start + s.duration))),
    double: run >= 2, triple: run >= 3, quick: edit.payoff <= 1.5 && !!order[0] && confirmed(order[0]), ending: !!last && confirmed(last),
    knocks: edit.scenes.flatMap(s => s.events).filter(e => e.kind === 'knock').length,
    seconds: length,
    metro: material.some(m => !!m.clip) || edit.scenes.some(s => s.events.some(e => e.evidence.includes('reward'))),
    overlay: order.some(e => (e.visible ?? 0) >= .7) || edit.segments.some(s => clips.get(s.sourceId)?.moments.some(m => m >= s.start && m <= s.start + s.duration)),
  };
}
export function reelName(title: string, now: number, kind = 'Автомонтаж'): string {
  const d = new Date(now), two = (n: number) => String(n).padStart(2, '0');
  const clean = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80);
  return `${kind} ${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}${clean ? ' ' + clean : ''}.mp4`;
}

export function createRunner(deps: Deps) {
  let state: AutoState = { job: null, reel: null, problem: null, notice: '', memory: deps.readMemory(), series: null };
  let current: AbortController | null = null, serial = 0, spare: Material[] = [], keeping: { url: string; done: Promise<void> } | null = null;
  /** The running series, the clips under the hand at the moment, the narration of this attempt, and those that could not be used since the last finished reel. */
  let whole: AbortController | null = null, inWork: string[] = [], speaker = '';
  /** The video of the running job is ready and checked, it is only being put away. */
  let finished = false;
  /** Ends the wait for a job that was given up: whoever began it has to hear that it is over. */
  let leave = () => {};
  const unfit = new Set<string>(), /** Used clips whose next edit would lead the viewers to somebody else. Other pieces of them may be clean, so this is not written down: they only come last. */ foreign = new Set<string>();
  const listeners = new Set<() => void>(), scans = new Map<string, Scan>();
  const set = (patch: Partial<AutoState>) => { state = { ...state, ...patch }; for (const tell of listeners) tell(); };
  const stopped = () => state.reel ? 'Остановлено. Прошлый ролик на месте.' : 'Остановлено.';
  /** Whether the browser took the last change. What it refused is known only here. */
  let written = true;
  /** Another tab writes into the same memory, so every change begins from what lies there now. */
  const latest = (): Memory => { const there = deps.readMemory(); return written ? joinMemory(there, state.memory) : joinMemory(state.memory, there); };
  const remember = (change: (memory: Memory) => Memory) => { const memory = change(latest()); written = deps.writeMemory(memory); set({ memory, ...(written || state.job ? {} : { notice: UNWRITTEN }) }); };

  /** One job at a time. A stopped or finished job can no longer change anything. */
  async function run(mode: Job['mode'], work: (signal: AbortSignal, step: (stage: Stage, note: string, progress?: number | null) => void) => Promise<Reel>, series: AbortController | null = null): Promise<boolean> {
    // Between two reels of a series the place stays taken.
    if (state.job && !(series && series === whole && !current)) return false;
    const other = deps.occupied?.();
    if (other) { set({ problem: { kind: 'busy', text: other }, notice: '' }); return false; }
    const controller = new AbortController(), id = ++serial, startedAt = deps.now();
    current = controller;
    const live = () => id === serial && !controller.signal.aborted;
    const after = (): Job | null => series && series === whole && !series.signal.aborted ? { mode, stage: 'search', note: 'Беру следующий бой', progress: null, startedAt: deps.now() } : null;
    inWork = []; finished = false;
    const gone = new Promise<never>((_, no) => { leave = () => no(new DOMException('Остановлено', 'AbortError')); });
    gone.catch(() => {});
    set({ job: { mode, stage: mode === 'auto' ? 'search' : mode === 'sound' ? 'sound' : 'scan', note: 'Начинаю…', progress: null, startedAt }, problem: null, notice: '', ...(series ? {} : { series: null }) });
    let free: (() => void) | null = null;
    try {
      if (deps.claim && !(free = await deps.claim())) throw new Stop({ kind: 'busy', text: ELSEWHERE });
      if (live()) set({ memory: latest() });
      // The next reel takes the place of the one on the page, so that one has to lie somewhere first. By now there may be room for it, or a folder.
      if (mode !== 'sound' && onlyCopy(state.reel)) {
        if (live()) set({ job: { mode, stage: 'save', note: 'Сохраняю прошлый ролик', progress: null, startedAt } });
        await Promise.race([api.keep(), gone]);
        controller.signal.throwIfAborted();
        if (onlyCopy(state.reel)) throw new Stop({ kind: 'unsaved', offer: 'drop', text: `Прошлый ролик не сохранился, а новый займёт его место. ${state.reel!.saveProblem ?? ''} ${SAVE_IT}` });
      }
      const reel = await Promise.race([work(controller.signal, (stage, note, progress = null) => { if (live()) set({ job: { mode, stage, note, progress, startedAt } }); }), gone]);
      if (id !== serial) { deps.revoke(reel.url); return false; }
      if (mode === 'chosen') deps.used?.(reel.material.flatMap(m => m.clip ?? []));
      const old = state.reel;
      set({ job: after(), reel, notice: written ? '' : UNWRITTEN });
      if (old && old.url !== reel.url) deps.revoke(old.url);
      return true;
    } catch (error) {
      if (id !== serial) return false;
      if (controller.signal.aborted) set({ job: null, notice: stopped() });
      // The next attempt takes another clip. In ten minutes this one may be tried again: it need not be its fault.
      else if (mode === 'auto' && !(error instanceof Stop || error instanceof KitProblem)) for (const clip of inWork) remember(memory => addUnsuitable(memory, { id: clip, at: deps.now(), why: 'busy' }));
      if (!controller.signal.aborted) set({ job: after(), problem: error instanceof Stop ? error.problem : { kind: error instanceof KitProblem ? 'setup' : 'render', text: error instanceof KitProblem ? error.message : renderText(error) } });
      return false;
    } finally { free?.(); if (id === serial) current = null; }
  }

  /** The next narration in turn, or the very one that is asked for. */
  async function begin(voice?: VoiceKit) {
    // What a series set aside waits only as long as that series runs.
    const kit = deps.kit(), turns = voice ? [voice] : voiceTurns(kit.voices, state.memory.reels, whole ? unfit : undefined), opened = await deps.open(kit, turns), rules = { ...rulesFrom(countRatings(state.memory), kit.effects, kit.look), card: kit.invite.on };
    speaker = opened.voice.soundId;
    // Those before it are gone from the browser: a series that waits for their turn would never end.
    if (whole && !voice) for (const v of turns.slice(0, Math.max(0, turns.findIndex(v => v.soundId === speaker)))) unfit.add(v.soundId);
    return { kit, opened, rules };
  }
  type Setup = Awaited<ReturnType<typeof begin>>;

  async function analyse(file: File, clip: Clip | undefined, signal: AbortSignal, step: (note: string, progress: number) => void, note: string, facts?: Facts): Promise<Material> {
    const id = sourceKey(file);
    let scan = scans.get(id);
    if (!scan) {
      step(note, 0);
      scan = await deps.scan(file, id, signal, value => step(note, value));
      scans.set(id, scan);
      if (scans.size > 8) scans.delete(scans.keys().next().value!);
    }
    scan = withSight(scan, facts);
    return { clip, scan, source: { id, file, url: '', name: file.name, duration: scan.duration, width: scan.width, height: scan.height, candidates: [], analyzed: true, audioAvailable: scan.sound !== null } };
  }

  function plans(material: readonly Seen[], voice: VoiceKit, taste: Taste, limit = 6, shown: readonly Shown[] = []): AutoEdit[] {
    const fps = outputFps(material.map(m => m.scan)), edits = planEdits(material.map(unspent), reelSeconds(voice.duration, fps), fps, taste, limit, shown);
    return material.some(m => timesElsewhere(m)) ? edits.filter(e => e.eliminations >= ENOUGH) : edits;
  }
  const timesElsewhere = ({ clip }: Seen): number => clip && state.memory.elsewhere?.[clip.id] || 0, rests = new WeakMap<Seen['scan']['events'], Footage>();
  /** What other browsers have left of a recording: every one of them began with nothing and took the best of the rest. */
  function unspent(seen: Seen): Footage {
    const known = rests.get(seen.scan.events), fps = outputFps([seen.scan]), taste = { ...rulesFrom({ kills: 0, gaps: 0, quality: 0, effects: 0 }), card: true };
    let rest = seen;
    if (!known) for (let left = timesElsewhere(seen); left > 0; left--) {
      const shown = LENGTHS.flatMap(length => planEdits([footageOf(rest)], length, fps, taste, CLEANEST).flatMap(results)).map(r => r.at);
      // Too little for a reel of its own: then it went into one together with another recording.
      rest = without(rest, rest.scan.events.map(e => e.result).filter(t => !shown.length || shown.some(at => Math.abs(at - t) <= BESIDE)));
    }
    const footage = known ?? footageOf(rest);
    rests.set(seen.scan.events, footage);
    return footage;
  }

  /** Plans by the page's own look, and where that gives nothing by the numbers that promised an edit: a tenth of a second can decide whether the last kill still fits in. */
  function either<T>(found: Material, facts: Facts | undefined, plan: (m: Material) => T | undefined): { found: Material; result?: T } {
    // What others have shown was worked out from the page's own look. Other numbers would let the same kills in again.
    const result = plan(found), scan = result || timesElsewhere(found) ? undefined : asCounted(found.scan, facts), twin = scan && { ...found, scan }, second = twin && plan(twin);
    return second ? { found: twin, result: second } : { found, result };
  }

  /** The length of a finished video. When it does not open, the advice for recordings of the person would lead nowhere. */
  const measured = async (blob: Blob, name: string, signal: AbortSignal): Promise<number> => {
    try { return (await deps.verify(new File([blob], name, { type: 'video/mp4' }), signal)).duration; }
    catch (error) { if (signal.aborted) throw error; throw new Error('Готовое видео не открылось. Такой файл не выдаю, попробуй ещё раз.'); }
  };

  /** What somebody laid over the pieces of this edit. */
  async function look(material: readonly Material[], edit: AutoEdit, signal: AbortSignal): Promise<Names> {
    let cut = 0, left = false, bars: Names['bars'];
    const light: NonNullable<Names['light']> = [];
    for (const { source } of material) {
      const pieces = edit.segments.filter(s => s.sourceId === source.id).map(s => ({ start: s.start, end: s.start + s.duration }));
      if (!pieces.length || !deps.inspect) continue;
      const names = await deps.inspect(source.file, pieces, signal).catch(error => { throw error instanceof ScanProblem ? new Stop({ kind: 'codec', text: error.message }) : error; });
      signal.throwIfAborted();
      cut = Math.max(cut, names.cut); left ||= names.left;
      light.push(...(names.light ?? []).map(l => ({ ...l, sourceId: source.id })));
      // All recordings of a reel are cut alike.
      if (names.bars) bars = { top: Math.max(names.bars.top, bars?.top ?? 0), bottom: Math.max(names.bars.bottom, bars?.bottom ?? 0) };
    }
    return { cut, left, ...(bars ? { bars } : {}), ...(light.length ? { light } : {}) };
  }
  /** The first edit where nobody else is advertised. What stands in every piece cannot be avoided, then the best one stays. */
  async function cleanest(material: readonly Material[], edits: AutoEdit[], signal: AbortSignal): Promise<{ edits: AutoEdit[]; names: Names }> {
    const names = await look(material, edits[0], signal);
    if (!nameless(names) && !names.left) for (const edit of edits.slice(1, CLEANEST)) {
      const other = await look(material, edit, signal);
      if (nameless(other)) return { edits: [edit, ...edits.filter(e => e !== edit)], names: other };
    }
    return { edits, names };
  }

  /** Another edit: with kills that were not shown yet, and where the recording has no more of them, in another order. */
  function unlike(material: readonly Seen[], voice: VoiceKit, taste: Taste, shown: readonly Shown[], other: (edit: AutoEdit) => boolean): AutoEdit | undefined {
    return plans(material, voice, taste, 24, shown).find(other) ?? plans(material, voice, taste, 24).find(other);
  }
  /**
   * An edit that differs from every earlier one of the same clip: only of kills that were not in them, and where these do not fill it, with them first of all. Of a video made elsewhere only the clip is known, and it surely took the best edit.
   * `loose` is for the time when nothing of that kind is left anywhere: then it differs from the last one of this clip, or at least another narration speaks over it.
   */
  function other(seen: Seen, clip: Clip, { opened, rules }: Setup, loose = false): { edit: AutoEdit; fresh: boolean } | undefined {
    const before = state.memory.reels.filter(r => r.clips.includes(clip.id)), taken = state.memory.used.includes(clip.id) ? plans([seen], opened.voice, rules, 1)[0] : undefined, past = loose ? before.slice(-1) : before;
    const shown: Shown[] = [...before.flatMap(r => (r.shown ?? pastTimes(r.signature)).map(at => ({ at }))), ...(taken ? results(taken) : [])];
    const another = (e: AutoEdit) => (loose || !taken || differs(taken.scenes, e.scenes)) && past.every(r => differs(pastScenes(r.signature, e), e.scenes));
    const unseen = plans([without(seen, shown.map(s => s.at))], opened.voice, rules, 24).find(e => e.eliminations >= ENOUGH && another(e));
    const edit = unseen ?? unlike([seen], opened.voice, rules, shown, another) ?? (loose ? plans([seen], opened.voice, rules, 1, shown)[0] : undefined);
    return edit && { edit, fresh: familiar(edit.scenes.flatMap(s => s.events), shown) <= .5 };
  }
  /** Used clips that can still give another edit: first the strong ones with new kills, and among equals the one whose last use is the longest ago. Where the kills are counted it is clear without a download that nothing else can be made. */
  async function earlier(library: readonly Clip[], known: ReadonlyMap<string, Facts>, setup: Setup, signal: AbortSignal, loose = false): Promise<Promised[]> {
    const last = lastUses(state.memory), failed = failedClips(state.memory, deps.now()), age = (a: Clip, b: Clip) => last.get(a.id)! - last.get(b.id)!;
    // What was shown a few reels ago waits, as long as there is anything else.
    const now = new Set(state.memory.reels.slice(-3).flatMap(r => r.clips)), late = (c: Clip) => Number(now.has(c.id)) + 2 * Number(foreign.has(c.id));
    const list: Promised[] = [];
    let enough = 0;
    for (const clip of shortlist(library.filter(c => last.has(c.id)), deps.feedback(), failed, setup.rules, reelSeconds(setup.opened.voice.duration, 30), poorClips(state.memory), Infinity, Infinity).sort((a, b) => late(a) - late(b) || age(a, b))) {
      const scan = known.get(clip.id), next = scan && other({ source: { id: clip.id }, scan, clip }, clip, setup, loose);
      if (scan && next) list.push({ clip, level: !crisp(scan, scan.names) ? 0 : strong(next.edit) && next.fresh ? 3 : 2, value: worth(next.edit, scan, clip, scan.names) });
      else if (!scan) list.push({ clip, level: 1, value: 0 });
      if (list[list.length - 1]?.clip === clip && list[list.length - 1].level > 1 && ++enough >= MAX_ORIGINALS) break;
      await quick(signal);
    }
    return list.sort((a, b) => late(a.clip) - late(b.clip) || b.level - a.level || age(a.clip, b.clip) || b.value - a.value).slice(0, MAX_ORIGINALS);
  }

  /** What nobody has used yet, the best first. */
  const unused = (library: readonly Clip[], rules: Rules, length: number, tried: Iterable<string> = []): Clip[] => shortlist(library, deps.feedback(), new Set([...avoidedClips(state.memory, deps.now(), length), ...tried]), rules, length, poorClips(state.memory), Infinity);
  /** The same fights in a video that was made here or elsewhere. */
  const repeated = (scan: Pick<Scan, 'events' | 'light'>, known: ReadonlyMap<string, Facts>): boolean => alreadyUsed(state.memory, traceOf(scan), id => { const used = known.get(id); return used && traceOf(used); });

  /** Best first. Where the kills are already counted the very edit decides; a preview only promises, so those come after the strong ones. */
  async function compare(list: readonly Clip[], known: ReadonlyMap<string, Facts>, { opened, rules }: Setup, signal: AbortSignal): Promise<{ queue: Promised[]; poor: number }> {
    const counted = list.filter(c => known.has(c.id)).sort((a, b) => known.get(b.id)!.score - known.get(a.id)!.score).slice(0, COMPARED), rated: Promised[] = [];
    let poor = 0;
    for (const [i, clip] of counted.entries()) {
      const scan = known.get(clip.id)!, seen = { source: { id: clip.id }, scan, clip };
      if (repeated(scan, known)) continue;
      const edit = plans([seen], opened.voice, rules, 1)[0];
      if (edit) rated.push({ clip, level: !crisp(scan, scan.names) ? 1 : strong(edit) ? 4 : 2, value: worth(edit, scan, clip, scan.names) });
      else { poor++; const { events, seconds: enough } = shortage([unspent(seen)], rules); if (events >= 2 && crisp(scan, scan.names)) rated.push({ clip, level: 0, value: enough }); }
      if (i % 4 === 3) await quick(signal);
    }
    for (const [i, clip] of list.entries()) if (!known.has(clip.id)) rated.push({ clip, level: 3, value: -i });
    rated.sort((a, b) => b.level - a.level || b.value - a.value);
    // Short of kills alone, two or three of them together may still carry the voice.
    return { queue: [...rated.filter(r => r.level), ...rated.filter(r => !r.level).slice(0, 3)].slice(0, BATCH), poor };
  }

  /** The sound of a reel, and what the page and the editor have to know about it. */
  async function soundOf(plan: SoundParts['plan'], tune: Tune | null, volumes: TrackVolumes, known: ShotsFound | null, voiceId: string, laid: (rounds?: ShotsFound['rounds']) => EditSettings, signal: AbortSignal, step: (stage: Stage, note: string, progress?: number | null) => void): Promise<{ sound: ReelTracks; parts: SoundParts; settings: EditSettings }> {
    step('sound', 'Готовлю звук');
    const made = await deps.sound({ ...plan, tune, volumes, known: known ?? undefined, signal, onProgress: (note, progress) => step('sound', note, progress) });
    signal.throwIfAborted();
    return {
      sound: { tune: tune && { soundId: tune.soundId, name: tune.name }, volumes, by: made.found?.by ?? 'none', shots: volumes.shots > 0 ? made.found?.shots.length ?? 0 : 0 },
      parts: { plan, tune, made }, settings: withTracks(laid(made.found?.rounds), voiceId, made, tune?.name ?? null),
    };
  }

  async function make(setup: Setup, material: Material[], planned: AutoEdit, made: AutoEdit[], draft: boolean, startedAt: number, signal: AbortSignal, step: (stage: Stage, note: string, progress?: number | null) => void, known?: Names): Promise<Reel> {
    inWork = material.flatMap(m => m.clip?.id ?? []);
    const { kit, opened, rules } = setup, fps = outputFps(material.map(m => m.scan)), length = reelSeconds(opened.voice.duration, fps);
    const used = material.filter(m => planned.segments.some(s => s.sourceId === m.source.id));
    if (!known) step('scan', 'Проверяю, нет ли чужих надписей');
    // Nobody follows a call into a channel under the name of another one.
    const names = known ?? await look(used, planned, signal);
    // A browser that has made nothing yet begins where the edit itself says, so the reels of two new ones are not called the same.
    const turn = (state.memory.turn ?? spread(planned.signature)) + state.memory.reels.length, { on, headings, ...texts } = kit.invite, invite = on ? chooseHeading(headings, state.memory.reels.flatMap(r => r.invite ?? []), turn) : undefined;
    const outro = invite === undefined ? undefined : { seconds: inviteSeconds(opened.voice.words, length), heading: invite, ...texts };
    const seen = observe(planned, used, length, outro?.seconds), { phrase, title } = chooseTitle(kit.phrases, seen, state.memory.reels.map(r => r.phrase), turn);
    // A number is only counted aloud when no other kill is in doubt. Whoever reads it in the title looks for it on the picture; without that it has to keep growing.
    const counter = kit.counter && rules.counter && seen.exact && (namesKills(phrase) || keepsCounting(planned, length));
    const aimed = outro ? pushBefore(planned, length - outro.seconds) : planned, edit = lit(counter ? markKills(aimed) : aimed, names.light);
    const said = tidyWords(opened.voice.words), told = outro ? accentInvitation(said, length - outro.seconds) : said;
    const words = steadyWords(told, opened.voice.duration).map(({ accent, ...word }) => accent && rules.accents ? { ...word, accent } : word);
    const voice: Voice = { ...opened.voice, words };
    const laid = (rounds?: ShotsFound['rounds']) => reelSettings(edit, new Map(used.map(m => [m.source.id, m.scan])), voice, { logoOpacity: kit.logoOpacity, frame: kit.frame, counter, outro, cut: names.cut, bars: names.bars, rounds }, title, fps);
    const sources = used.map(m => m.source);
    // The sound comes first: whatever is wrong with it shows before the long work on the picture.
    const heard = await soundOf({ ...soundPlan(edit, sources, new Map(used.map(m => [m.source.id, m.scan])), fps), voice: opened.voiceFile, seconds: length, words: words.map(({ start, end }) => ({ start, end })) },
      opened.tune ?? null, kitVolumes(kit), null, voice.soundId, laid, signal, step);
    // The words and the mark keep away from the rounds, and where these stand is only known now.
    const settings = laid(heard.parts.made.found?.rounds), framed = followed(edit, new Map(used.map(m => [m.source.id, m.scan])), settings);
    step('render', 'Собираю видео', 0);
    signal.throwIfAborted();
    const output = await deps.render({
      ...exportRequest(framed, sources, settings, voice, heard.parts.made.mix, length), signal,
      onProgress: ({ progress }) => step('render', 'Собираю видео', Math.min(1, Math.max(0, progress))),
    });
    signal.throwIfAborted();
    step('save', 'Проверяю готовый файл');
    const name = reelName(title, deps.now());
    checkLength(await measured(output.blob, name, signal), length);
    signal.throwIfAborted();
    // From here on the video is finished: a late stop must not throw it away.
    finished = true;
    const id = `reel-${deps.now().toString(36)}-${serial}`, ready = { id, blob: output.blob, name, title, invite, duration: output.duration }, placed = await deliver(ready, kit, step);
    step('save', 'Сохраняю в «Мои видео»');
    let video: string | undefined, saveProblem: string | undefined;
    // What lies in the person's folder does not lie on the disk a second time.
    if (placed.file && deps.link) video = await within(deps.link(placed.file, name, output.blob.size, output.duration), DISK_SILENT).then(v => v.id, () => undefined);
    const linked = !!video;
    if (!video) ({ video, saveProblem } = await archive(ready));
    // By now the folder may have answered after all.
    const { folder, file } = placed.folder ? placed : wayOf(output.blob).came ?? {}, folderProblem = folder ? undefined : placed.folderProblem;
    // Only a finished, checked file counts as use of the clip.
    remember(memory => addReel(memory, {
      id, at: deps.now(), title, phrase, ...(invite ? { invite } : {}), voice: voice.soundId, told: voice.name, ...(folder ? { folder } : {}), name, duration: output.duration, clips: used.flatMap(m => m.clip ? [m.clip.id] : []), patterns: used.map(m => patternOf(m.scan)),
      signature: edit.signature, opening: edit.scenes[0].key, shown: results(edit).map(r => Math.round(r.at * 100) / 100), video, complaints: [], ...(draft ? { draft: true as const } : {}),
    }));
    return {
      id, url: deps.url(output.blob), blob: output.blob, name, title, invite, width: output.width, height: output.height, fps, duration: output.duration,
      edit: framed, ...heard, names, material: used, voice: opened.voice, made: [...made, framed], draft, saved: !!video, saveProblem, folder, folderProblem, file, linked, seconds: (deps.now() - startedAt) / 1000,
    };
  }

  /** By the file itself. Whoever asks again waits for the same answer, so nothing lies in the folder or in «Мои видео» twice. */
  const ways = new WeakMap<Blob, Way>(), /** Files whose sound was changed since. */ replaced = new WeakSet<Blob>();
  function wayOf(blob: Blob): Way { const way = ways.get(blob) ?? {}; ways.set(blob, way); return way; }
  /** The answer of the folder or of the disk, as long as it is worth waiting for. */
  function within<T>(work: Promise<T>, silence: string): Promise<T> {
    return new Promise<T>((yes, no) => {
      const signal = current?.signal, late = () => { end(); no(new Late(silence)); }, hurry = () => { clearTimeout(timer); timer = setTimeout(late, HURRY); };
      let timer = setTimeout(late, signal?.aborted ? HURRY : PATIENT);
      const end = () => { clearTimeout(timer); signal?.removeEventListener('abort', hurry); };
      signal?.addEventListener('abort', hurry, { once: true });
      work.then(value => { end(); yes(value); }, error => { end(); no(error); });
    });
  }
  /** The answer came when nobody waited for it any more: the reel on the page and its record learn of it. */
  function arrived(id: string, blob: Blob, found: NonNullable<Way['came']>): void {
    const way = wayOf(blob), { folder, file, video } = way.came = { ...way.came, ...found };
    if (state.reel?.blob === blob) {
      const reel: Reel = { ...state.reel, ...(folder ? { folder, file, folderProblem: undefined } : {}), ...(video ? { saved: true, saveProblem: undefined } : {}) };
      set({ reel, problem: state.problem?.kind === 'unsaved' && !onlyCopy(reel) ? null : state.problem });
    }
    // The sound was changed while the file was on its way, so the one that lies there now sounds as before.
    else if (folder && replaced.has(blob) && state.reel?.id === id) { const now = state.reel; void renewed(now, { folder, file }).then(placed => { if (placed.folder) arrived(id, now.blob, placed); }); }
    remember(memory => ({ ...memory, reels: memory.reels.map(r => r.id === id ? { ...r, ...(folder ? { folder } : {}), ...(video ? { video } : {}) } : r) }));
  }

  /** The file and what to write under it, side by side in the folder of the person. A folder that does not answer never costs the reel. */
  async function deliver({ id, blob, name, title, invite }: Pick<Reel, 'id' | 'blob' | 'name' | 'title' | 'invite'>, kit: Pick<Kit, 'post'>, step?: (stage: Stage, note: string) => void): Promise<Pick<Kept, 'folder' | 'folderProblem' | 'file' | 'linked'>> {
    if (!deps.deliver) return {};
    step?.('save', 'Кладу в твою папку');
    const way = wayOf(blob), going = way.folder ??= (async () => { const placed = await deps.deliver!(blob, name, `Название:\n${title}\n\nОписание, копируй целиком:\n${postText(kit.post, title, invite)}\n`); return typeof placed === 'string' ? { folder: placed } : { folder: placed?.path, file: placed?.video }; })();
    // Without a folder and after a refusal the next time is a new attempt.
    const anew = () => { if (way.folder === going) way.folder = undefined; };
    try { const found = await within(going, FOLDER_SILENT); if (!found.folder) anew(); return found; }
    catch (error) { if (error instanceof Late) void going.then(found => found.folder ? arrived(id, blob, found) : anew(), anew); else anew(); return { folderProblem: messageOf(error) }; }
  }
  /** The copy in «Мои видео». `instead` is an earlier one that gives way to it. */
  async function archive({ id, blob, name, duration }: Pick<Reel, 'id' | 'blob' | 'name' | 'duration'>, instead?: string): Promise<{ video?: string; saveProblem?: string }> {
    const way = wayOf(blob), going = way.video ??= (async () => (await deps.archive(blob, name, duration, instead)).id)(), anew = () => { if (way.video === going) way.video = undefined; };
    try { return { video: await within(going, DISK_SILENT) }; }
    catch (error) { if (error instanceof Late) void going.then(video => arrived(id, blob, { video }), anew); else anew(); return { saveProblem: messageOf(error) }; }
  }

  /** Our own file in the folder. The browser writes beside it and swaps the two at the end, so until then the old one stays whole. */
  async function rewrite(file: FileSystemFileHandle, blob: Blob, afterAll: () => void): Promise<'done' | 'failed' | 'late'> {
    const work = (async () => { const out = await file.createWritable(); try { await out.write(blob); await out.close(); } catch (error) { await out.abort().catch(() => {}); throw error; } })();
    try { await within(work, FOLDER_SILENT); return 'done'; } catch (error) { if (!(error instanceof Late)) return 'failed'; void work.then(afterAll, () => {}); return 'late'; }
  }

  /** The file that came into the folder with the old sound gets the new one. Where it cannot be written the new one lies beside it. */
  async function renewed(reel: Reel, { folder, file }: Pick<Kept, 'folder' | 'file'>): Promise<Pick<Kept, 'folder' | 'folderProblem' | 'file'>> {
    const written = file ? await rewrite(file, reel.blob, () => arrived(reel.id, reel.blob, { folder, file })) : 'failed';
    return written === 'done' ? { folder, file, folderProblem: undefined } : written === 'late' ? { folderProblem: FOLDER_SILENT } : deliver(reel, deps.kit());
  }

  /** The copy in «Мои видео», and the file in the folder. With another sound the new one takes the place of the old one in both. A reel that lies nowhere yet also goes into the folder, which may have been chosen since. */
  function store(reel: Reel, changed = false): Promise<Kept> {
    // Another sound is another file: what was said about the old one is over.
    if (changed) ways.delete(reel.blob);
    const way = wayOf(reel.blob);
    return way.all ??= put(reel, changed).finally(() => { way.all = undefined; });
  }
  async function put(reel: Reel, changed: boolean): Promise<Kept> {
    const { id, blob } = reel;
    let { folder, folderProblem, file, linked } = reel;
    const written = changed && file ? await rewrite(file, blob, () => arrived(id, blob, { folder: reel.folder, file: reel.file })) : 'failed';
    // «Мои видео» leads to this very file.
    if (written === 'done' && linked) return { saved: true, saveProblem: undefined, folder, folderProblem, file, linked };
    // A folder that does not answer would not take a second file either.
    if (written === 'late') { folderProblem = FOLDER_SILENT; linked = undefined; }
    // The file was moved or is held by a player: the new one goes there beside it.
    else if (written === 'failed' && (changed && folder || onlyCopy(reel))) ({ folder, folderProblem, file, linked } = await deliver(reel, deps.kit()));
    const { video, saveProblem } = await archive(reel, state.memory.reels.find(r => r.id === id)?.video), { came } = wayOf(blob);
    if (came?.folder) { ({ folder, file } = came); folderProblem = undefined; }
    remember(memory => ({ ...memory, reels: memory.reels.map(r => r.id === id ? { ...r, video: video ?? r.video, folder } : r) }));
    return { saved: !!video, saveProblem, folder, folderProblem, file, linked };
  }

  /** The best clip of the feed that can carry the whole voice. `any` also takes one that leads to somebody else when nothing clear is left. */
  async function search(setup: Setup, any: boolean, startedAt: number, signal: AbortSignal, step: (stage: Stage, note: string, progress?: number | null) => void): Promise<{ material: Material[]; edits: AutoEdit[]; names?: Names }> {
    const { opened, rules } = setup, tried = new Set<string>(), good: { material: Material[]; edits: AutoEdit[]; names?: Names; crisp: boolean; value: number }[] = [], short: Material[] = [];
    const length = reelSeconds(opened.voice.duration, 30);
    const count = { offline: 0, file: 0, codec: 0, fights: 0, named: 0 };
    const note = (item: Unsuitable) => remember(memory => addUnsuitable(memory, item)), refused: string[] = [];
    type Load = { next: Promised; where: string; note: string; progress: number | null; arrival: Promise<{ file?: File; error?: unknown }> };
    let received = false, batch = 0, library: Clip[] = [], known: ReadonlyMap<string, Facts> = new Map(), poor = 0, aside = 0, queue: Promised[] = [], shown: Load | null = null, ahead: Load | null = null;
    const rest = new AbortController(), running = AbortSignal.any([signal, rest.signal]);
    const load = (): Load | null => {
      const next = tried.size < MAX_ORIGINALS ? queue.shift() : undefined;
      if (!next) return null;
      tried.add(next.clip.id);
      const where = `Запись ${tried.size}`, item = { next, where, note: `${where}: скачиваю`, progress: 0 } as Load;
      item.arrival = deps.download(next.clip, running, (text, progress) => {
        const size = /[\d, из]+МБ$/.exec(text)?.[0].trim();
        item.note = `${where}: скачиваю${size ? `, ${size}` : ''}`; item.progress = progress ?? null;
        if (shown === item) step('download', item.note, item.progress);
      }).then(file => ({ file }), error => ({ error }));
      return item;
    };
    const refill = async (): Promise<Load | null> => {
      if (batch >= BATCHES || good.length || tried.size >= MAX_ORIGINALS) return null;
      step('search', batch++ ? 'Беру следующие ролики' : 'Беру свежие ролики из ленты');
      try { [library, known] = await Promise.all([deps.library(signal), known.size ? known : deps.known?.(signal) ?? known]); }
      catch (error) { if (signal.aborted) throw error; if (tried.size) return null; throw new Stop(SILENT); }
      if (known.size) step('search', 'Сравниваю ролики ленты по киллам');
      const named = any ? new Set<string>() : namedClips(state.memory, length), list = unused(library, rules, length, tried), open = list.filter(c => !named.has(c.id));
      aside = list.length - open.length;
      ({ queue, poor } = await compare(open, known, setup, signal));
      // Every clip that is left would lead the viewers to somebody else or looks soft. Another edit of a clear one serves better, but a used clip is only taken when the person says so.
      if (!any && !tried.size && queue.length && queue.every(q => q.level < 2) && (await earlier(library, known, setup, signal)).some(e => e.level >= 2 && !foreign.has(e.clip.id)))
        throw new Stop({ kind: 'empty', offer: 'again', rest: true, text: 'Чистые новые ролики кончились: в оставшихся видна чужая надпись или слабая картинка. Новые сайт ищет сам, загляни позже. А пока могу собрать другой монтаж из лучших прошлых, сначала возьму киллы, которых ещё не было.' });
      return load();
    };
    try {
      for (let item = await refill(); item; item = ahead ?? load() ?? await refill()) {
        const { next: { clip }, where } = item;
        ahead = null; shown = item;
        step('download', item.note, item.progress);
        // With a clear clip in hand a download is worth waiting for only so long, unless it is nearly there.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const left = Math.max(0, PATIENCE - (deps.now() - startedAt)), nearly = () => (item?.progress ?? 0) > .65;
        const tired = new Promise<null>(done => { if (good.some(g => g.crisp)) timer = setTimeout(() => { if (nearly()) timer = setTimeout(() => done(null), 20_000); else done(null); }, left); });
        const answer = await Promise.race([item.arrival, tired]);
        clearTimeout(timer); shown = null;
        if (!answer) break;
        const { file, error } = answer;
        if (!file) {
          if (signal.aborted) throw error;
          if (error instanceof TypeError) count.offline++; else { count.file++; refused.push(clip.id); }
          // Several failures in a row without a single success: the source does not answer, more requests would not help.
          if (count.offline + count.file >= 4 && !count.fights && !count.codec && !count.named && !good.length) break;
          continue;
        }
        received = true;
        // The connection has nothing to do while this clip is examined, so the next one is already on its way.
        ahead = load();
        let found: Material;
        try { found = await analyse(file, clip, signal, (text, progress) => step('scan', text, progress), `${where}: ищу бои`, known.get(clip.id)); }
        catch (error) {
          if (signal.aborted) throw error;
          // What is missing on the page is no reason to throw away a clip that was looked at already.
          if (error instanceof ScanProblem && error.kind === 'browser') { if (good.length) break; throw new Stop({ kind: 'codec', text: error.message }); }
          if (error instanceof ScanProblem && error.kind === 'codec') { count.codec++; note({ id: clip.id, at: deps.now(), why: 'codec' }); }
          else { count.file++; note({ id: clip.id, at: deps.now(), why: 'file' }); }
          continue;
        }
        // The same fights under another ID were already used.
        if (repeated(found.scan, known)) { count.fights++; note({ id: clip.id, at: deps.now(), why: 'fights' }); continue; }
        const planned = either(found, known.get(clip.id), m => { const list = plans([m], opened.voice, rules); return list.length ? list : undefined; }), edits = planned.result;
        found = planned.found;
        if (edits) {
          step('scan', `${where}: проверяю, нет ли чужих надписей`);
          let looked: { edits: AutoEdit[]; names: Names };
          try { looked = await cleanest([found], edits, signal); } catch (error) { if (error instanceof Stop && good.length) break; throw error; }
          const { edits: list, names } = looked, clear = crisp(found.scan, names);
          if (!clear) note({ id: clip.id, at: deps.now(), why: names.left ? 'name' : 'poor' });
          // A reel that leads to somebody else is worse than none.
          if (names.left && !any) count.named++;
          else {
            good.push({ material: [found], edits: list, names, crisp: clear, value: worth(list[0], found.scan, clip, names) });
            good.sort((a, b) => Number(b.crisp) - Number(a.crisp) || b.value - a.value);
            // Clips that are only a last resort do not take the place of a clear one.
            if (clear && (strong(list[0]) || deps.now() - startedAt > PATIENCE) || good.filter(g => g.crisp).length >= 3 || good.length >= 5) break;
          }
          if (good.length && !better(ahead?.next ?? queue[0], good[0])) break;
        } else {
          count.fights++; short.push(found);
          if (!plans([found], opened.voice, rulesFrom({ kills: 0, gaps: 0, quality: 0, effects: 0 }), 1).length) note({ id: clip.id, at: deps.now(), why: 'fights', length });
        }
      }
    } finally { rest.abort(); }
    for (const id of refused) note({ id, at: deps.now(), why: received ? 'file' : 'busy' });
    // A soft or covered picture wins only when nothing clear was found.
    if (good.length) return good[0];
    // Two short recordings together may still carry the voice. One that is soft or full of somebody else's words would spoil the other: then no reel is better, and the next press goes on to other clips.
    const [a, b, c] = short.filter(m => crisp(m.scan)).map(m => ({ m, ...shortage([unspent(m)], rules) })).filter(r => r.events >= 2).sort((x, y) => y.seconds - x.seconds).map(r => r.m), spoiled: { material: Material[]; edits: AutoEdit[]; names: Names }[] = [];
    for (const material of !b ? [] : !c ? [[a, b]] : [[a, b], [a, b, c], [a, c], [b, c]]) {
      const edits = plans(material, opened.voice, rules);
      if (!edits.length) continue;
      step('scan', 'Проверяю, нет ли чужих надписей');
      const looked = await cleanest(material, edits, signal);
      if (nameless(looked.names)) return { material, ...looked };
      spoiled.push({ material, ...looked });
    }
    if (any && spoiled.length) return spoiled[0];
    // Refused as too short they would not come back in this length. So they can, together, when the person takes them as they are.
    for (const id of new Set(spoiled.filter(s => s.names.left).flatMap(s => s.material.map(m => m.clip!.id)))) { count.named++; note({ id, at: deps.now(), why: 'name', length }); }
    const used = usedClips(state.memory), again = library.some(c => used.has(c.id));
    // Whoever still wants such a clip takes it by hand. Before earlier reels are offered, the new ones have to be looked through.
    if (!any && (count.named || !tried.size && aside)) throw new Stop({ kind: 'empty', rest: true, ...(again && !queue.length ? { offer: 'again' as const } : {}), text: `В новых роликах, где хватает киллов, видна чужая реклама, и её не срезать. Сам я такие не беру. ${queue.length ? 'Нажми ещё раз, и я проверю следующие.' : `Новые сайт ищет сам, загляни позже. ${again ? 'А пока могу собрать другой монтаж из прошлых роликов.' : 'Или смонтируй свой файл.'}`}` });
    if (!tried.size) {
      throw new Stop({ kind: 'empty', text: `Новых подходящих роликов пока нет: ${poor ? 'в свежих мало киллов для твоей озвучки, остальные уже были в монтаже или отклонены' : 'всё найденное уже было в монтаже или отклонено'}. Поиск работает сам, загляни позже. ${again ? 'А пока могу собрать новый монтаж из прошлых роликов: с другими киллами.' : 'Или смонтируй свой файл.'}`, ...(again ? { offer: 'again' as const } : {}) });
    }
    if (count.fights) throw new Stop({ kind: 'fights', text: `Проверено роликов: ${tried.size}. Ни в одном не хватило киллов на всю озвучку. Нажми ещё раз, и я проверю следующие.` });
    if (count.codec) throw new Stop({ kind: 'codec', text: 'Браузер не читает видео в формате этих роликов. Открой сайт в свежем Chrome или Edge на компьютере.' });
    throw new Stop({ kind: 'download', text: count.offline ? 'Ролики не скачались: нет связи с Kuaishou. Проверь интернет и нажми ещё раз. Или выбери свой файл.' : 'Ролики не скачались: Kuaishou не отдаёт файлы. Попробуй позже или выбери свой файл.' });
  }

  /** One reel from the best fresh clip. */
  function fresh(any: boolean, series: AbortController | null = null): Promise<boolean> {
    const startedAt = deps.now();
    return run('auto', async (signal, step) => {
      const setup = await begin(), fits = await deps.room?.() ?? Infinity;
      if (fits < 1) throw new Stop({ kind: 'room', text: noRoom(NEED.reel.originals + NEED.reel.video) });
      if (series && state.series) set({ series: { ...state.series, room: roomNote(fits, state.series.total && state.series.total - state.series.made.length) || undefined } });
      const { material, edits, names } = await search(setup, any, startedAt, signal, step);
      return make(setup, material, edits[0], [], false, startedAt, signal, step, names);
    }, series);
  }
  /** Another edit of a clip that was already used, with other kills and another opening. */
  function anew(loose = false, series: AbortController | null = null): Promise<boolean> {
    const startedAt = deps.now();
    return run('auto', async (signal, step) => {
      const first = await begin();
      step('search', series ? 'Свежие бои кончились, беру прошлые' : 'Смотрю прошлые ролики');
      let library: Clip[], known: ReadonlyMap<string, Facts> = new Map();
      try { [library, known] = await Promise.all([deps.library(signal), deps.known?.(signal) ?? known]); } catch (error) { if (signal.aborted) throw error; throw new Stop(SILENT); }
      let silent = 0, received = false;
      const had = new Map<string, Material>(), note = (clip: Clip, why: Unsuitable['why']) => remember(memory => addUnsuitable(memory, { id: clip.id, at: deps.now(), why }));
      const told = async (setup: Setup): Promise<Reel | undefined> => {
        let spare: { found: Material; edit: AutoEdit; names: Names } | undefined;
        for (const [i, { clip }] of (await earlier(library, known, setup, signal, loose)).entries()) {
          const where = `Запись ${i + 1}`;
          let found = had.get(clip.id);
          if (!found) try {
            step('download', `${where}: скачиваю`, 0);
            const file = await deps.download(clip, signal, (_text, progress) => step('download', `${where}: скачиваю`, progress ?? null));
            received = true; found = await analyse(file, clip, signal, (text, progress) => step('scan', text, progress), `${where}: ищу другие киллы`, known.get(clip.id)); had.set(clip.id, found);
          } catch (error) {
            if (signal.aborted) throw error;
            // Not a word about the clip: the next one would be downloaded for nothing as well.
            if (error instanceof ScanProblem && error.kind === 'browser') throw new Stop({ kind: 'codec', text: error.message });
            if (error instanceof ScanProblem) { note(clip, error.kind === 'codec' ? 'codec' : 'file'); continue; }
            // A clip whose file is gone waits as in the search, or it would stand in the way of the others at every press. A dead connection is not its fault.
            if (!(error instanceof TypeError)) note(clip, received ? 'file' : 'busy');
            if (++silent >= 4) break;
            continue;
          }
          const { found: best, result: edit } = either(found, known.get(clip.id), m => other(m, clip, setup, loose)?.edit);
          if (!edit) continue;
          const names = await look([best], edit, signal);
          if (crisp(best.scan, names)) return make(setup, [best], edit, [], false, startedAt, signal, step, names);
          if (names.left) foreign.add(clip.id); else spare ??= { found: best, edit, names };
        }
        return spare && make(setup, [spare.found], spare.edit, [], false, startedAt, signal, step, spare.names);
      };
      let reel = await told(first), least = first.opened.voice.duration;
      // What is left of these clips may be too little for the narration in turn and enough for a shorter one. A series goes through all of them by itself.
      for (const voice of series ? [] : voiceTurns(first.kit.voices, state.memory.reels)) {
        if (reel || silent) break;
        const next = voice.duration < least - .5 ? await begin(voice).catch(() => undefined) : undefined;
        if (next) { least = voice.duration; reel = await told(next); }
      }
      if (reel) return reel;
      // Those that did not come down a moment ago are only left out for some minutes: a series waits for them and does not end.
      const { unsuitable } = state.memory, used = lastUses(state.memory), away = failedClips(state.memory, deps.now()), held = unsuitable.some(u => u.why === 'busy' && away.has(u.id) && used.has(u.id));
      throw new Stop(silent || held ? { kind: 'download', text: 'Прошлые ролики не скачались: Kuaishou не отдаёт файлы. Попробуй позже или выбери свой файл.' } : { kind: 'same', ...(unused(library, first.rules, reelSeconds(first.opened.voice.duration, 30)).length ? { rest: true as const } : {}), text: `Из прошлых роликов другого монтажа уже не собрать: остальные киллы ${foreign.size ? 'слабее, уже были или в кадре чужая реклама' : 'слабее или повторяются'}. Загляни позже или смонтируй свой файл.` });
    }, series);
  }

  /** One reel after another. `total` 0 goes on until the person stops it. What is finished stays finished, whatever happens later. `before` are the reels of the same press that were finished before the page was closed. */
  async function series(total: number, before: readonly string[] = []): Promise<number> {
    if (state.job) return 0;
    const mine = whole = new AbortController(), wait = deps.wait ?? pause, made: string[] = [...before];
    let misses = 0, lost = 0, last: Problem | null = null;
    unfit.clear();
    const say = (note: string) => { if (state.job) set({ job: { ...state.job, note, progress: null }, problem: null }); };
    const tell = (patch: Partial<SeriesRun>) => { if (whole === mine) set({ series: { ...state.series!, ...patch } }); };
    set({ series: { total, made: [...made], running: true, reused: false }, problem: null, notice: '' });
    while (!mine.signal.aborted && (!total || made.length < total)) {
      // New clips come into the feed all the time, so every turn begins with them.
      const aside = unfit.size;
      let done = await fresh(false, mine), first = state.problem;
      // Whoever wants one reel decides about used clips. Only several in a row go on with them by themselves.
      if (total === 1 && first?.offer === 'again' && !mine.signal.aborted) {
        unfit.add(speaker);
        // Fresh clips that were too short for this narration may do for a shorter one.
        const { voices } = deps.kit(), spoke = voices.find(v => v.soundId === speaker), left = (v: VoiceKit) => avoidedClips(state.memory, deps.now(), reelSeconds(v.duration, 30)).size;
        if (unfit.size > aside && spoke && speaking(voices).some(v => !unfit.has(v.soundId) && left(v) < left(spoke))) continue;
        last = first; break;
      }
      const over = total !== 1 && !done && (first?.kind === 'empty' || first?.kind === 'fights');
      if (over && !mine.signal.aborted) {
        done = await anew(false, mine);
        // Nothing unseen is left anywhere: the clip that rested longest comes again under another narration.
        if (!done && !mine.signal.aborted && state.problem?.kind === 'same') done = await anew(true, mine);
        // That there was nothing to fall back on explains less than why it was needed.
        if (!done && state.problem?.kind !== 'same') first = state.problem;
      }
      // A stop during the saving comes too late for this reel: it is finished and counts.
      if (done) {
        const { reel } = state;
        made.push(reel!.id); misses = lost = 0; unfit.clear();
        tell({ made: [...made], reused: over });
        // The next reel would take the place of the only copy.
        if (reel!.saved || reel!.folder || made.length === total) continue;
        last = { kind: 'unsaved', offer: 'drop', text: `Остановился, чтобы не потерять ролик: он не сохранился. ${reel!.saveProblem ?? ''} ${SAVE_IT}` };
        break;
      }
      if (mine.signal.aborted) break;
      if (!first || first.kind === 'setup' || first.kind === 'busy' || first.kind === 'room' || first.kind === 'unsaved') { last = first; break; }
      const { kind } = first;
      if (kind === 'offline' || kind === 'download') {
        if (lost >= AWAY.length) { last = { ...first, text: `${made.length ? `Собрано: ${made.length}. ` : ''}Уже восемь часов ничего не скачивается, поэтому остановился. ${first.text}` }; break; }
        const ms = AWAY[lost++]; say(awayNote(kind, deps.now() + ms)); await wait(ms, mine.signal); continue;
      }
      unfit.add(speaker);
      // Where the clips are too short for one narration, a shorter one may still fit: each of them is tried before the series gives up.
      const untried = (kind === 'fights' || kind === 'empty') && unfit.size > aside && speaking(deps.kit().voices).some(v => !unfit.has(v.soundId));
      // Several in a row have tried the earlier clips by themselves, so the page does not promise them at the end.
      if (first.offer === 'again') first = { ...first, text: first.text.replace(/ А пока .*$/, ' Из прошлых роликов другого монтажа уже не собрать, но можно смонтировать свой файл.') };
      if (++misses >= MAX_MISSES && !untried) { last = { ...first, offer: undefined, text: `${made.length ? `Собрано: ${made.length}. ` : ''}${misses > MAX_MISSES ? `${misses} ${plural(misses, 'раз', 'раза', 'раз')}` : 'Три раза'} подряд не вышло, поэтому остановился. ${first.text}` }; break; }
    }
    if (whole !== mine) return made.length;
    whole = null;
    set({ job: null, series: { ...state.series!, running: false }, problem: last, notice: [mine.signal.aborted ? made.length ? `Остановлено. Готово: ${made.length}${onlyCopy(state.reel) ? '' : ', всё на месте'}.` : stopped() : '', written ? '' : UNWRITTEN].filter(Boolean).join(' ') });
    return made.length;
  }

  const api = {
    get: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** One button: finds the clip itself. */
    auto: (any = false): Promise<boolean> => fresh(any),
    /** The same button pressed again and again by itself. */
    series,
    /** On request, when the feed has nothing new. */
    again: (): Promise<boolean> => anew(),
    /** The same edit from what the person chose. The choice is never replaced by another clip. */
    edit(chosen: readonly Chosen[]): Promise<boolean> {
      const startedAt = deps.now();
      return run('chosen', async (signal, step) => {
        const setup = await begin(), material: Material[] = [], known: ReadonlyMap<string, Facts> = chosen.some(c => c.clip) ? await deps.known?.(signal) ?? new Map() : new Map();
        for (const [i, item] of chosen.entries()) {
          const part = chosen.length > 1 ? `Запись ${i + 1} из ${chosen.length}: ` : '';
          let file = item.file;
          if (!file) {
            step('download', part ? part + 'скачиваю' : 'Скачиваю ролик', 0);
            try { file = await deps.fetch(item.clip!, signal, (text, progress) => step('download', text, progress ?? null)); }
            catch (error) { if (signal.aborted) throw error; throw new Stop({ kind: 'download', text: `Ролик не скачался. ${error instanceof TypeError ? 'Проверь интернет и попробуй ещё раз.' : messageOf(error)}` }); }
          }
          try { material.push(await analyse(file, item.clip, signal, (text, progress) => step('scan', text, progress), part ? part + 'ищу бои' : 'Ищу бои', item.clip && known.get(item.clip.id))); }
          catch (error) { if (signal.aborted || !(error instanceof ScanProblem)) throw error; throw new Stop({ kind: 'codec', text: (chosen.length > 1 ? `«${file.name}»: ` : '') + error.message }); }
        }
        if (material.some(m => m.scan.duration > 301)) throw new Stop({ kind: 'fights', text: 'Запись длиннее 5 минут. Сначала вырежи из неё нужный кусок в редакторе.' });
        let edits = plans(material, setup.opened.voice, setup.rules);
        if (!edits.length && material.length === 1 && chosen[0].clip) { const { found, result } = either(material[0], known.get(chosen[0].clip.id), m => { const list = plans([m], setup.opened.voice, setup.rules); return list.length ? list : undefined; }); if (result) { material[0] = found; edits = result; } }
        const draft = !edits.length;
        for (const taste of DRAFT_TASTES) if (!edits.length) edits = plans(material, setup.opened.voice, taste, 24).filter(grounded);
        if (!edits.length) {
          const { events, seconds: enough } = shortage(material.map(footageOf), DRAFT_TASTES[1]), noise = DRAFT_TASTES.some(taste => plans(material, setup.opened.voice, taste, 1).length > 0);
          spare = noise ? material : [];
          const more = noise ? ' Или соберу черновик по звуку выстрелов, но его придётся проверить руками.' : '';
          throw new Stop({ ...(noise ? { offer: 'sound' as const } : {}), kind: 'fights', text: events ? `Киллов здесь мало: ${events} ${plural(events, 'момент', 'момента', 'моментов')}, это примерно на ${seconds(enough)} из ${Math.round(reelSeconds(setup.opened.voice.duration, 30))}. Возьми запись подлиннее или несколько файлов сразу.${more}` : `В этой записи не нашлось киллов. Нужна запись боя, где игра показывает надпись о килле внизу экрана.${more}` });
        }
        step('scan', 'Проверяю, нет ли чужих надписей');
        const { edits: list, names } = await cleanest(material, edits, signal);
        return make(setup, material, list[0], [], draft, startedAt, signal, step, names);
      });
    },
    /** Only on request: scenes chosen by the sound of shots, always labelled as a draft. */
    draft(): Promise<boolean> {
      const startedAt = deps.now(), material = spare;
      if (!material.length || state.job) return Promise.resolve(false);
      return run('chosen', async (signal, step) => {
        const setup = await begin();
        let edits: AutoEdit[] = [];
        for (const taste of DRAFT_TASTES) if (!edits.length) edits = plans(material, setup.opened.voice, taste);
        if (!edits.length) throw new Stop({ kind: 'fights', text: 'Из этой записи не собрать даже черновик: выстрелов почти не слышно.' });
        return make(setup, material, edits[0], [], true, startedAt, signal, step);
      });
    },
    /** Another edit of the same footage: a new opening and other moments. */
    remake(): Promise<boolean> {
      const reel = state.reel, startedAt = deps.now();
      if (!reel || state.job) return Promise.resolve(false);
      return run('remake', async (signal, step) => {
        // Another narration speaks this time. If its length does not suit this footage, the same one stays.
        let setup = await begin(), edit: AutoEdit | undefined;
        const shown = reel.made.flatMap(results), find = () => { for (const taste of reel.draft ? DRAFT_TASTES : [setup.rules]) edit ??= unlike(reel.material, setup.opened.voice, taste, shown, e => reel.made.every(m => differs(m.scenes, e.scenes))); };
        find();
        if (!edit && setup.opened.voice.soundId !== reel.voice.soundId) { setup = await begin(reel.voice); find(); }
        if (!edit) throw new Stop({ kind: 'same', text: 'Другого варианта из этого ролика нет: остальные киллы слабее или повторяются. Нажми «Найти другой», и я возьму новый ролик.' });
        return make(setup, reel.material, edit, reel.made, reel.draft, startedAt, signal, step);
      });
    },
    /** Another tune or other volumes for the finished reel. The picture and the shots that were found stay, so it takes seconds. `null` takes the tune away. */
    resound({ tuneId, volumes: changed }: { tuneId?: string | null; volumes?: Partial<TrackVolumes> }): Promise<boolean> {
      const reel = state.reel;
      if (!reel || state.job) return Promise.resolve(false);
      return run('sound', async (signal, step) => {
        const { plan, made } = reel.parts, volumes = { ...reel.sound.volumes, ...changed };
        let { tune } = reel.parts;
        if (tuneId === null) tune = null;
        else if (tuneId !== undefined && tuneId !== tune?.soundId) try { tune = { ...await deps.tune(tuneId), soundId: tuneId }; }
        catch { throw new Stop({ kind: 'setup', text: 'Этой мелодии больше нет в браузере. Добавь её ещё раз или выбери другую.' }); }
        const heard = await soundOf(plan, tune, volumes, made.found, reel.voice.soundId, () => reel.settings, signal, step);
        step('render', 'Меняю звук в ролике', 0);
        const blob = await deps.swap(reel.blob, heard.parts.made.mix, plan.seconds, signal, value => step('render', 'Меняю звук в ролике', value));
        signal.throwIfAborted();
        step('save', 'Проверяю готовый файл');
        checkLength(await measured(blob, reel.name, signal), plan.seconds);
        signal.throwIfAborted();
        finished = true;
        step('save', reel.folder ? 'Обновляю файл в твоей папке' : 'Обновляю копию в «Моих видео»');
        // The file with the old sound may still be on its way into the folder: only then the new one finds it there.
        await wayOf(reel.blob).all?.then(kept => { if (state.reel?.blob === reel.blob) set({ reel: { ...state.reel, ...kept } }); });
        const now = state.reel?.blob === reel.blob ? state.reel : reel;
        // What was downloaded before sounds different.
        const next: Reel = { ...now, ...heard, blob, ...await store({ ...now, blob, taken: undefined }, true), taken: undefined, url: deps.url(blob) }, { came } = wayOf(reel.blob);
        replaced.add(reel.blob);
        // The old one came into the folder a moment ago, too late to be found above.
        if (!came?.folder || next.folder) return next;
        const placed = await renewed(next, came);
        if (placed.folder) arrived(next.id, blob, placed);
        return { ...next, ...placed };
      });
    },
    cancel(): void {
      if (!state.job) return;
      whole?.abort();
      // Between two reels there is nothing to interrupt.
      if (!current) return;
      set({ job: { ...state.job, note: 'Останавливаю…', progress: null } });
      const stage = state.job.stage, id = serial;
      current.abort();
      if (stage === 'render') deps.stopRender();
      // A decoder that hangs must not keep the button locked. A finished video gets the time that a slow disk needs, for it would be lost.
      const timer = setTimeout(() => { if (id === serial && state.job) { serial++; current = null; whole = null; leave(); set({ job: null, notice: stopped(), series: state.series && { ...state.series, running: false } }); } }, finished ? 120_000 : 8000);
      (timer as { unref?: () => void }).unref?.();
    },
    async keep(): Promise<void> {
      const reel = state.reel;
      // Its new sound is being put away right now, and the old one is not wanted beside it.
      if (!reel || reel.saved || finished && state.job?.mode === 'sound') return;
      // A second click waits for the first one instead of saving another copy.
      if (keeping?.url !== reel.url) keeping = { url: reel.url, done: store(reel).then(kept => {
        if (keeping?.url === reel.url) keeping = null;
        // By now there may be another reel, or this one with another sound.
        if (state.reel?.url === reel.url) set({ reel: { ...state.reel, ...kept } });
      }) };
      await keeping.done;
    },
    /** The person has the file or does not need it: the next reel may take its place. */
    release(): void { if (state.reel) set({ reel: { ...state.reel, taken: true }, problem: state.problem?.kind === 'unsaved' ? null : state.problem }); },
    rate(id: string, complaint: Complaint): void { remember(memory => toggleComplaint(memory, id, complaint)); },
    resetRatings(): void { remember(forgetRatings); },
    /** Clips from a list of links are already in somebody's videos: the search leaves them alone. Says how many links there were. */
    markUsed(text: string): number { const ids = linkedClips(text); if (ids.length) remember(memory => addUsed(memory, ids)); return ids.length; },
    /** The long video takes the same clips and shares this memory. */
    note(change: (memory: Memory) => Memory): void { remember(change); },
    dismiss(): void { set({ problem: null, notice: '' }); },
    /** An ordinary project with the same pieces and settings. */
    project() {
      const reel = state.reel;
      if (!reel) return null;
      const sources = reel.material.map(m => m.source), { plan, made: { tracks, voiceVolume } } = reel.parts;
      return {
        name: reel.title.slice(0, 80) || 'Автомонтаж', json: serializeProject(sources, reel.edit.segments, reel.settings, reel.voice.name), position: 0, videos: sources.map(s => s.file),
        music: voiceVolume === null ? { file: tracks.voice.file, id: tracks.voice.soundId, duration: plan.seconds } : { file: plan.voice, id: reel.voice.soundId, duration: reel.voice.duration },
        layers: Object.fromEntries([tracks.shots, tracks.music].flatMap(t => t ? [[t.soundId, t.file]] : [])) as Record<string, File>,
      };
    },
  };
  return api;
}
export type Runner = ReturnType<typeof createRunner>;
export type { Rules };

function renderText(error: unknown): string {
  const text = messageOf(error);
  if (/encoder is busy|already running/i.test(text)) return 'Сейчас собирается другое видео. Дождись его и нажми ещё раз.';
  if (/out of memory|allocation|memory access/i.test(text)) return 'Не хватило памяти. Закрой тяжёлые вкладки и нажми ещё раз.';
  return /[а-яё]/i.test(text) ? text : `Видео не собралось. Попробуй ещё раз. Подробности: ${text}`;
}
