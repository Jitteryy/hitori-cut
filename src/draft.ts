import { parseProject, type Project } from './project';

export const DRAFT_STORAGE_KEY = 'hitori-cut-editor-draft-v1';
export const DRAFT_MAX_BYTES = 2 * 1024 * 1024;
export type DraftLink = { id:string; revision:string; unchanged:boolean; position:number };
export type EditorDraft = { project: Project; soundId: string | null; savedAt: number; linked?:DraftLink };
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

/** No I/O on creation. Pass null to model unavailable storage in tests. */
export function createDraftStorage(storage?: DraftStorage | null) {
  // What this tab stored last: the whole text, and the montage in it.
  let stored = '', montage = '';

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

  function readDraft(): EditorDraft | null {
    const text = access('read', target => target.getItem(DRAFT_STORAGE_KEY));
    return text === null ? null : decodeDraft(text);
  }

  function writeDraft(projectJson: string, soundId: string | null, linked?: DraftLink): void {
    checkSize(projectJson);
    const project = parseProject(projectJson);
    checkSoundId(soundId);
    const text = JSON.stringify({ version: 1, project, soundId, savedAt: Date.now(), linked:validLink(linked) });
    checkSize(text);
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
      // Every tab writes once more when it is closed. An old one with nothing new leaves the work that went on with the same recordings in another tab.
      if (existing !== stored && mine === montage && !other.linked?.unchanged && project.sources.every(({ id }) => other.project.sources.some(source => source.id === id))) return;
    }
    // localStorage.setItem is atomic: never remove an existing value before writing.
    access('write', target => target.setItem(DRAFT_STORAGE_KEY, text));
    stored = text; montage = mine;
  }

  function removeDraft(): void {
    access('remove', target => target.removeItem(DRAFT_STORAGE_KEY));
  }

  return { writeDraft, readDraft, removeDraft };
}

// Creating the facade does not access storage; each operation remains explicit.
const defaultStorage = createDraftStorage();
export const writeDraft = defaultStorage.writeDraft;
export const readDraft = defaultStorage.readDraft;
export const removeDraft = defaultStorage.removeDraft;
