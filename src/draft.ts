import { parseProject, type Project } from './project';

export const DRAFT_STORAGE_KEY = 'hitori-cut-editor-draft-v1';
export const DRAFT_MAX_BYTES = 2 * 1024 * 1024;
/** Montages somebody began over without saying what becomes of the last one, the newest first. */
export const EARLIER_DRAFTS_KEY = 'hitori-cut-editor-drafts-earlier-v1';
const EARLIER_LIMIT = 5;
/** Kept by the browser for one tab: how that tab signed its drafts each time it was loaded, the last time first. */
const TAB_KEY = 'hitori-cut-tab';
/** A short name for a montage, the same in every tab. */
function markOf(text: string): string {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < text.length; i++) { const code = text.charCodeAt(i); a = Math.imul(a ^ code, 16777619); b = Math.imul(b, 33) ^ code; }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
export type DraftLink = { id:string; revision:string; unchanged:boolean; position:number };
export type EditorDraft = { project: Project; soundId: string | null; savedAt: number; linked?:DraftLink; /** It was put aside for a newer one. */ aside?: true };
function validLink(value:unknown):DraftLink|undefined {
  if(!value||typeof value!=='object')return;
  const {id,revision,position,unchanged}=value as DraftLink;
  const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
  if(typeof id!=='string'||!uuid.test(id)||typeof revision!=='string'||!uuid.test(revision)||typeof unchanged!=='boolean'||!Number.isFinite(position)||position<0)return;
  return {id,revision,position,unchanged};
}
export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** The autosave has room for one montage. So a waiting project is asked about too, and the card of the last visit goes only when that very montage is opened. */
export function openingOver(desk: { sources: number; waiting: boolean }, offer: EditorDraft | null, next: Project): { ask: boolean; answered: boolean } {
  return { ask: desk.sources > 0 || desk.waiting, answered: !offer || JSON.stringify(offer.project) === JSON.stringify(next) };
}

function checkSize(text: string): void {
  if (text.length > DRAFT_MAX_BYTES || new TextEncoder().encode(text).byteLength > DRAFT_MAX_BYTES) {
    throw new Error('Черновик слишком большой. Максимум 2 МиБ.');
  }
}

function checkSoundId(soundId: unknown): asserts soundId is string | null {
  if (soundId !== null && (typeof soundId !== 'string' || !soundId.trim() ||
    soundId.length > 128 || /[\x00-\x1f\x7f]/.test(soundId) || /^(blob|data|https?|file):/i.test(soundId))) {
    throw new Error('Некорректный идентификатор трека в черновике.');
  }
}

function decodeDraft(text: string): EditorDraft {
  checkSize(text);
  let raw: unknown;
  try { raw = JSON.parse(text); }
  catch { throw new Error('Черновик повреждён: не удалось прочитать JSON.'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Неподдерживаемый формат черновика.');
  }
  const value = raw as Record<string, unknown>;
  if (value.version !== 1 || typeof value.savedAt !== 'number' ||
    !Number.isSafeInteger(value.savedAt) || value.savedAt < 0 ||
    !value.project || typeof value.project !== 'object' || Array.isArray(value.project)) {
    throw new Error('Неподдерживаемый формат черновика.');
  }
  checkSoundId(value.soundId);
  // Reuse the project import validator and strip any unexpected fields, including media.
  const project = parseProject(JSON.stringify(value.project));
  const linked=validLink(value.linked);
  return { project, soundId: value.soundId, savedAt: value.savedAt, ...(linked?{linked}:{}) };
}

function storageError(action: 'read' | 'write' | 'remove', error: unknown): Error {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
  if (name === 'QuotaExceededError') {
    return new Error('Недостаточно места для черновика. Освободите место в браузере. Предыдущий черновик сохранён.');
  }
  const verb = action === 'read' ? 'прочитать' : action === 'write' ? 'сохранить' : 'удалить';
  return new Error(`Не удалось ${verb} черновик. Локальное хранилище недоступно; разрешите хранение данных в браузере.`);
}

/** No I/O on creation. Pass null to model unavailable storage in tests. `session` lives as long as the browser tab, also when that is loaded again. */
export function createDraftStorage(storage?: DraftStorage | null, session?: Pick<DraftStorage, 'getItem' | 'setItem'> | null) {
  function access<T>(action: 'read' | 'write' | 'remove', run: (target: DraftStorage) => T): T {
    try {
      // Resolve lazily: accessing localStorage itself can throw in private/restricted contexts.
      const target = storage === undefined ? globalThis.localStorage : storage;
      if (!target) throw new Error('Storage unavailable');
      return run(target);
    } catch (error) {
      throw storageError(action, error);
    }
  }

  /** Every tab signs what it writes. `known` is the draft it has read or written last, `own` the one it wrote last with `montage` in it, `waiting` the one put aside for its person to answer. */
  const tab = Math.random().toString(36).slice(2);
  let known: string | null = null, own: string | null = null, montage = '', waiting: string | null = null;
  /** The montage opened here from a draft, and those it went on with itself. What this tab writes names them. */
  let after: string[] = [];
  const signed = (text: string): { tab?: unknown; mark?: unknown; after?: unknown; linked?: DraftLink } => { try { return JSON.parse(text) ?? {}; } catch { return {}; } };
  const marks = (text: string) => { const { mark, after: before } = signed(text); return [mark, ...(Array.isArray(before) ? before : [])].filter(name => typeof name === 'string').slice(0, 8); };
  /** Has another tab opened the montage of this one and gone on with it? The same recording does not say so: the montage may have been thrown away there and a new one made of it. */
  const goesOn = (text: string, { sources }: Project) => marks(text).includes(markOf(montage)) &&
    (!sources.length || decodeDraft(text).project.sources.some(({ id }) => sources.some(source => source.id === id)));
  /** The last draft when another tab has written it since this one looked. */
  const foreign = (text: string | null) => { const by = text === null || text === known ? {} : signed(text); return by.tab && by.tab !== tab ? by : null; };

  function earlier(target: DraftStorage): string[] {
    try { const list: unknown = JSON.parse(target.getItem(EARLIER_DRAFTS_KEY) ?? '[]'); return Array.isArray(list) ? list.filter(text => typeof text === 'string') : []; } catch { return []; }
  }
  const keep = (target: DraftStorage, list: string[]) => list.length ? target.setItem(EARLIER_DRAFTS_KEY, JSON.stringify(list)) : target.removeItem(EARLIER_DRAFTS_KEY);

  /** The last montage, and when that has been answered the one before it. */
  function readDraft(): EditorDraft | null {
    known = access('read', target => target.getItem(DRAFT_STORAGE_KEY));
    return known === null ? readAside() : decodeDraft(known);
  }
  /** The newest montage that waits aside: the last one may be a saved project, which needs no answer. */
  function readAside(): EditorDraft | null {
    waiting = access('read', target => earlier(target)[0] ?? null);
    return waiting === null ? null : { ...decodeDraft(waiting), aside: true };
  }

  /** The montage this very tab had before it was loaded again, when another tab has put it aside since: its person expects this one, not the last. */
  function readOwn(): EditorDraft | null {
    try {
      const target = session === undefined ? globalThis.sessionStorage : session, before: unknown[] = (target?.getItem(TAB_KEY) ?? '').split(' ').filter(Boolean);
      target?.setItem(TAB_KEY, [tab, ...before].slice(0, 20).join(' '));
      const mine = access('read', kept => before.includes(signed(kept.getItem(DRAFT_STORAGE_KEY) ?? '').tab) ? undefined : before.map(name => earlier(kept).find(text => signed(text).tab === name)).find(Boolean));
      if (!mine) return null;
      const draft = decodeDraft(mine);
      waiting = mine;
      return { ...draft, aside: true };
    } catch { return null; }
  }

  /** New work begins although nobody has answered about the last montage: that one waits aside instead of being written over. */
  function putAside(): void {
    access('write', target => {
      const text = target.getItem(DRAFT_STORAGE_KEY);
      waiting = text === known ? text : null; // Otherwise another tab has kept something newer here than what was offered.
      if (text === null) return;
      keep(target, [text, ...earlier(target)].slice(0, EARLIER_LIMIT));
      target.removeItem(DRAFT_STORAGE_KEY);
    });
  }
  /** Another montage begins in this tab: the desk was cleared, or a project opened on it. */
  function beginDraft(): void { after = []; }
  /** The person has answered about the montage that was put aside: opened it again or thrown it away. */
  function dropAside(opened = false): void {
    if (opened && waiting !== null) after = marks(waiting);
    // Only the one that was offered: another tab may have put its own on top since.
    access('remove', target => keep(target, earlier(target).filter(text => text !== waiting)));
    waiting = null;
  }

  function writeDraft(projectJson: string, soundId: string | null, linked?: DraftLink): void {
    checkSize(projectJson);
    const project = parseProject(projectJson);
    checkSoundId(soundId);
    const mine = JSON.stringify([project, soundId]);
    // Do not silently replace corrupted/recoverable data during autosave.
    // The caller must offer an explicit removeDraft action before starting over.
    const existing = access('read', target => target.getItem(DRAFT_STORAGE_KEY));
    if (existing !== null) {
      let other: EditorDraft;
      try { other = decodeDraft(existing); }
      catch {
        throw new Error('Предыдущий черновик повреждён или несовместим. Он не перезаписан. Удалите его явно, чтобы сохранить новый.');
      }
      // Every tab writes once more when it is closed. An old one with nothing new leaves the work that went on with its montage in another tab.
      if (existing !== known && mine === montage && !other.linked?.unchanged && goesOn(existing, project)) return;
      // The draft of another tab that was offered here and neither thrown away nor put aside: it is the one on the desk.
      if (existing === known && signed(existing).tab !== tab) after = marks(existing);
    }
    const text = JSON.stringify({ version: 1, project, soundId, savedAt: Date.now(), linked:validLink(linked), tab, mark: markOf(mine), after });
    checkSize(text);
    // Another tab has kept a montage of its own here since: it waits aside, the last one of each tab. A saved project needs no copy.
    const theirs = foreign(existing);
    // localStorage.setItem is atomic: never remove an existing value before writing.
    access('write', target => {
      if (theirs) {
        const others = earlier(target).filter(draft => ![tab, theirs.tab].includes(signed(draft).tab));
        keep(target, theirs.linked?.unchanged ? others : [existing!, ...others].slice(0, EARLIER_LIMIT));
      }
      target.setItem(DRAFT_STORAGE_KEY, text);
    });
    known = own = text; montage = mine;
  }

  /** Said by a tab that is closed with nothing new. If its montage has been thrown away in another tab it is kept once more:
   * it was still open here. Behind what the other tab has begun since, and not at all when somebody went on with it. */
  function leaveDraft(): void {
    const mine = own;
    if (mine !== null) access('write', target => {
      const last = target.getItem(DRAFT_STORAGE_KEY), list = earlier(target);
      if (last === mine || list.includes(mine)) return;
      if (last === null) { target.setItem(DRAFT_STORAGE_KEY, mine); return; }
      const { project } = decodeDraft(mine);
      if (![last, ...list].some(text => goesOn(text, project))) keep(target, [mine, ...list].slice(0, EARLIER_LIMIT));
    });
  }

  function removeDraft(): void {
    const text = access('remove', target => target.getItem(DRAFT_STORAGE_KEY));
    // What another tab has kept here since was not the one offered: it stays and is offered next.
    if (text === null) dropAside(); else if (!foreign(text)) access('remove', target => target.removeItem(DRAFT_STORAGE_KEY));
  }

  return { writeDraft, readDraft, readAside, readOwn, removeDraft, leaveDraft, putAside, dropAside, beginDraft };
}

/** When the montage on the desk is written: a moment after the last change, at once when a job begins, and when the page is left.
 * A job may run for minutes and leave half of another montage on the desk: until it ends only the last draft is looked after. `always` is for a saved project, whose place is written on leaving. */
export function createAutosave(page: Pick<Window, 'addEventListener' | 'removeEventListener'>, left: () => void, delay = 700) {
  let late: (() => void) | null = null;
  return (busy: boolean, save: (() => boolean) | null, always: boolean): (() => void) => {
    if (busy) late?.();
    let stored = false;
    const write = save && (() => { late = null; stored = save(); });
    late = write;
    const timer = write ? setTimeout(write, delay) : undefined;
    // An old tab in which nothing has changed must not write over what a newer one has kept.
    const leave = () => { if (write && (!stored || always)) write(); else try { left(); } catch { /* Nobody is left to tell. */ } };
    page.addEventListener('pagehide', leave);
    return () => { clearTimeout(timer); page.removeEventListener('pagehide', leave); };
  };
}

// Creating the facade does not access storage; each operation remains explicit.
const defaultStorage = createDraftStorage();
export const writeDraft = defaultStorage.writeDraft;
export const readDraft = defaultStorage.readDraft;
export const readAside = defaultStorage.readAside;
export const readOwn = defaultStorage.readOwn;
export const removeDraft = defaultStorage.removeDraft;
export const leaveDraft = defaultStorage.leaveDraft;
export const putAside = defaultStorage.putAside;
export const dropAside = defaultStorage.dropAside;
export const beginDraft = defaultStorage.beginDraft;
