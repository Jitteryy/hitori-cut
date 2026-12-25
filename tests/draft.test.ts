import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftStorage, EARLIER_DRAFTS_KEY, DRAFT_MAX_BYTES, DRAFT_STORAGE_KEY, type DraftStorage } from '../src/draft';
import { createDraftStorage, DRAFT_MAX_BYTES, DRAFT_STORAGE_KEY, type DraftStorage } from '../src/draft';
import { createDraftStorage, DRAFT_MAX_BYTES, DRAFT_STORAGE_KEY, type DraftStorage, openingOver } from '../src/draft';
import type { VideoSource } from '../src/contracts';
import { fullVideoSegments } from '../src/full-video';
import { DEFAULT_SETTINGS, parseProject, serializeProject } from '../src/project';

const projectJson = () => serializeProject([], [], { ...DEFAULT_SETTINGS }, null);

function fixture(initial?: string) {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(DRAFT_STORAGE_KEY, initial);
  const calls = { get: 0, set: 0, remove: 0 };
  const storage: DraftStorage = {
    getItem(key) { calls.get++; return values.get(key) ?? null; },
    setItem(key, value) { calls.set++; values.set(key, value); },
    removeItem(key) { calls.remove++; values.delete(key); },
  };
  return { values, storage, calls, drafts: createDraftStorage(storage) };
}

function envelope(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ version: 1, project: parseProject(projectJson()), soundId: null, savedAt: 123, ...overrides });
}

test('construction has no side effects; missing draft returns null', () => {
  const { drafts, calls } = fixture();
  assert.deepEqual(calls, { get: 0, set: 0, remove: 0 });
  assert.equal(drafts.readDraft(), null);
  assert.deepEqual(calls, { get: 2, set: 0, remove: 0 }, 'the last montage and the ones put aside');
});

test('draft round trip preserves project decisions, sound selection, and timestamp', () => {
  const { drafts, values, storage } = fixture();
  const before = Date.now();
  drafts.writeDraft(projectJson(), 'sound-abc123');
  const saved = createDraftStorage(storage).readDraft()!;
  assert.deepEqual(saved.project, parseProject(projectJson()));
  assert.equal(saved.soundId, 'sound-abc123');
  assert.ok(saved.savedAt >= before && saved.savedAt <= Date.now());
  assert.deepEqual([...values.keys()], [DRAFT_STORAGE_KEY]);
  assert.equal(JSON.parse(values.get(DRAFT_STORAGE_KEY)!).version, 1);
  saved.project.settings.musicVolume = 0;
  saved.project.sources.push({ id: 'mutated', name: 'x', size: 1, lastModified: 1, duration: 1, candidates: [] });
  assert.deepEqual(drafts.readDraft()!.project, parseProject(projectJson()));
  drafts.writeDraft(projectJson(), null);
  assert.equal(drafts.readDraft()!.soundId, null);
});

test('canonical project serialization strips accidental media fields at every level', () => {
  const project = JSON.parse(projectJson());
  project.sources = [{ id: 'source', name: 'clip.mp4', size: 42, lastModified: 1, duration: 10,
    candidates: [{ time: 3, score: 1, reason: 'manual', bytes: 'secret-candidate' }],
    file: { bytes: 'secret-file' }, url: 'blob:private-source' }];
  project.segments = [{ id: 'clip', sourceId: 'source', start: 0, duration: 10, score: 1, reason: 'manual', url: 'blob:private-segment' }];
  project.settings.bytes = 'secret-settings';
  project.music = { url: 'blob:private-music', bytes: 'secret-music' };
  const { drafts, values } = fixture();
  drafts.writeDraft(JSON.stringify(project), 'sound-abc');
  const stored = values.get(DRAFT_STORAGE_KEY)!;
  assert.doesNotMatch(stored, /blob:|secret-|"file"|"bytes"|"url"/);
  assert.equal(drafts.readDraft()!.project.segments[0].id, 'clip');
});

test('invalid new project or sound ID never touches an existing draft', () => {
  const existing = envelope();
  const { drafts, values, calls } = fixture(existing);
  for (const text of ['bad json', '{}', 'null', JSON.stringify({ version: 2 })]) {
    assert.throws(() => drafts.writeDraft(text, null));
    assert.equal(values.get(DRAFT_STORAGE_KEY), existing);
  }
  const invalidSoundIds = ['', ' ', 'x'.repeat(129), 'bad\ntrack', 'blob:private', 'data:audio/wav;base64,xyz', 'https://example.com/music', 42, undefined];
  for (const soundId of invalidSoundIds) {
    assert.throws(() => drafts.writeDraft(projectJson(), soundId as string), /идентификатор/);
    assert.equal(values.get(DRAFT_STORAGE_KEY), existing);
  }
  assert.deepEqual(calls, { get: 0, set: 0, remove: 0 });
});

test('corrupt and unsupported drafts report errors without deleting or overwriting data', () => {
  const malformed = ['{', 'null', '[]', '{}', envelope({ version: 2 }), envelope({ savedAt: -1 }),
    envelope({ savedAt: 1.5 }), envelope({ savedAt: '123' }), envelope({ soundId: 42 }),
    envelope({ project: { version: 1 } }), envelope({ project: null })];
  for (const original of malformed) {
    const { drafts, values, calls } = fixture(original);
    assert.throws(() => drafts.readDraft(), /черновик|черновика|Черновик|проект|формат/);
    assert.throws(() => drafts.writeDraft(projectJson(), null), /не перезаписан/);
    assert.equal(values.get(DRAFT_STORAGE_KEY), original);
    assert.equal(calls.set, 0);
    assert.equal(calls.remove, 0);
    drafts.removeDraft();
    assert.equal(drafts.readDraft(), null);
    drafts.writeDraft(projectJson(), null);
    assert.ok(drafts.readDraft());
  }
});

test('2 MiB envelope limit counts UTF-8 bytes, not characters', () => {
  const ascii = 'x'.repeat(DRAFT_MAX_BYTES + 1);
  const unicode = envelope({ extra: 'я'.repeat(DRAFT_MAX_BYTES / 2) });
  assert.ok(unicode.length < DRAFT_MAX_BYTES);
  assert.ok(new TextEncoder().encode(unicode).byteLength > DRAFT_MAX_BYTES);
  for (const oversized of [ascii, unicode]) {
    const { drafts, values } = fixture(oversized);
    assert.throws(() => drafts.readDraft(), /2 МиБ/);
    assert.throws(() => drafts.writeDraft(projectJson(), null), /не перезаписан/);
    assert.equal(values.get(DRAFT_STORAGE_KEY), oversized);
  }
  const { drafts, calls } = fixture();
  assert.throws(() => drafts.writeDraft(ascii, null), /2 МиБ/);
  assert.equal(calls.set, 0);
});

test('existing 1 MiB project import limit is enforced before writing', () => {
  const { drafts, calls } = fixture();
  const text = JSON.stringify({ ...JSON.parse(projectJson()), extra: 'x'.repeat(1024 * 1024) });
  assert.ok(text.length < DRAFT_MAX_BYTES);
  assert.throws(() => drafts.writeDraft(text, null), /1 МБ/);
  assert.equal(calls.set, 0);
});

test('unavailable storage produces Russian errors only when an operation is requested', () => {
  const drafts = createDraftStorage(null);
  assert.throws(() => drafts.readDraft(), /прочитать.*недоступно/);
  assert.throws(() => drafts.writeDraft(projectJson(), null), /прочитать.*недоступно/);
  assert.throws(() => drafts.removeDraft(), /удалить.*недоступно/);
  const denied = new DOMException('Access denied', 'SecurityError');
  const restricted = createDraftStorage({
    getItem() { throw denied; }, setItem() { throw denied; }, removeItem() { throw denied; },
  });
  assert.throws(() => restricted.readDraft(), /Локальное хранилище недоступно/);
  assert.throws(() => restricted.removeDraft(), /Локальное хранилище недоступно/);
});

test('quota failures preserve the previous value and never remove before set', () => {
  const { values, storage, calls } = fixture(envelope());
  const before = values.get(DRAFT_STORAGE_KEY);
  storage.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  const drafts = createDraftStorage(storage);
  assert.throws(() => drafts.writeDraft(projectJson(), 'sound-new'), /Недостаточно места.*Предыдущий черновик сохранён/);
  assert.equal(values.get(DRAFT_STORAGE_KEY), before);
  assert.equal(calls.remove, 0);
});

test('an old tab without changes leaves the work that went on in another tab alone', () => {
  // Two pages of the site in one browser: one storage, each page with its own memory. A montage is told by its tempo.
  const { storage, values } = fixture();
  const old = createDraftStorage(storage), fresh = createDraftStorage(storage);
  const montage = (bpm: number, ...names: string[]) => {
    const sources = names.map(name => ({ id: name, name, file: { size: 1, lastModified: 0 }, duration: 5, candidates: [] })) as unknown as VideoSource[];
    return serializeProject(sources, fullVideoSegments(sources), { ...DEFAULT_SETTINGS, bpm }, null);
  };
  const tempo = () => JSON.parse(values.get(DRAFT_STORAGE_KEY)!).project.settings.bpm;
  old.writeDraft(montage(100, 'a'), null);
  fresh.readDraft(); // restored there and continued, with one more recording
  fresh.writeDraft(montage(120, 'a', 'b'), null);
  old.writeDraft(montage(100, 'a'), null); // closed without a change
  assert.equal(tempo(), 120);
  old.writeDraft(montage(101, 'a'), null); // changed after all: this is the latest work
  assert.equal(tempo(), 101);
  // Another montage is no continuation: the page that was open is reloaded and finds its own again.
  fresh.writeDraft(montage(130, 'c'), null);
  old.writeDraft(montage(101, 'a'), null);
  assert.equal(tempo(), 101);
  // Nothing is lost with a saved project without changes, and a deleted draft comes back from the desk.
  fresh.writeDraft(montage(140, 'a'), null, { id: '11111111-1111-4111-8111-111111111111', revision: '22222222-2222-4222-8222-222222222222', unchanged: true, position: 0 });
  old.writeDraft(montage(101, 'a'), null);
  assert.equal(tempo(), 101);
  fresh.removeDraft();
  old.writeDraft(montage(101, 'a'), null);
  assert.equal(tempo(), 101);
});

test('remove is explicit, idempotent, and limited to the editor draft key', () => {
  const { drafts, values } = fixture(envelope());
  values.set('another-key', 'keep');
  drafts.removeDraft();
  drafts.removeDraft();
  assert.equal(drafts.readDraft(), null);
  assert.equal(values.get('another-key'), 'keep');
});

test('another project does not end an unsaved montage by itself: its card stays, a waiting one is asked about', () => {
  const { drafts } = fixture();
  const project = JSON.parse(projectJson());
  project.sources = [{ id: 'source', name: 'clip.mp4', size: 42, lastModified: 1, duration: 10, candidates: [] }];
  project.segments = [{ id: 'clip', sourceId: 'source', start: 2, duration: 3, score: 0, reason: 'manual' }];
  project.settings.videoCuts = true;
  drafts.writeDraft(JSON.stringify(project), 'sound-abc');
  const offer = drafts.readDraft()!, other = parseProject(projectJson()), empty = { sources: 0, waiting: false };
  assert.deepEqual(openingOver(empty, offer, other), { ask: false, answered: false });
  // The file of this very montage answers the card, a later state of it does not.
  assert.deepEqual(openingOver(empty, offer, parseProject(JSON.stringify(project, null, 2))), { ask: false, answered: true });
  project.segments[0].duration = 4;
  assert.equal(openingOver(empty, offer, parseProject(JSON.stringify(project))).answered, false);
  // A restored montage that waits for its recordings lives in the draft only.
  assert.equal(openingOver({ sources: 0, waiting: true }, null, other).ask, true);
  assert.equal(openingOver({ sources: 1, waiting: false }, null, other).ask, true);
  assert.deepEqual(openingOver(empty, null, other), { ask: false, answered: true });
});

test('default facade resolves localStorage lazily and handles a throwing getter', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new DOMException('Denied', 'SecurityError'); } });
    const { readDraft, writeDraft, removeDraft } = await import('../src/draft');
    assert.throws(() => readDraft(), /недоступно/);
    assert.throws(() => writeDraft(projectJson(), null), /недоступно/);
    assert.throws(() => removeDraft(), /недоступно/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('a new montage begun without an answer about the last one leaves both of them to come back to', () => {
  const { drafts, values } = fixture();
  const titled = (text: string) => serializeProject([], [], { ...DEFAULT_SETTINGS, introTitle: { enabled: true, text } }, null);
  const title = () => drafts.readDraft()?.project.settings.introTitle?.text;
  drafts.writeDraft(titled('первый день'), null);
  drafts.putAside(); drafts.writeDraft(titled('второй день'), null);
  assert.equal(title(), 'второй день', 'the newest is offered first');
  assert.equal(drafts.readDraft()?.aside, undefined);
  drafts.removeDraft();
  assert.equal(title(), 'первый день', 'the one before it was not written over');
  assert.equal(drafts.readDraft()?.aside, true);
  drafts.removeDraft();
  assert.equal(drafts.readDraft(), null);
  assert.equal(values.size, 0, 'nothing is left behind');
});

test('a montage put aside and then opened again or thrown away does not come back, and only a few are kept', () => {
  const { drafts, values } = fixture();
  const titled = (text: string) => serializeProject([], [], { ...DEFAULT_SETTINGS, introTitle: { enabled: true, text } }, null);
  drafts.putAside();
  assert.equal(values.size, 0, 'nothing to put aside');
  drafts.writeDraft(titled('старый'), null); drafts.putAside(); drafts.writeDraft(titled('новый'), null); drafts.dropAside();
  assert.equal(drafts.readDraft()?.project.settings.introTitle?.text, 'новый');
  drafts.removeDraft(); assert.equal(drafts.readDraft(), null);
  for (let day = 0; day < 9; day++) { drafts.putAside(); drafts.writeDraft(titled('день ' + day), null); }
  assert.equal(JSON.parse(values.get(EARLIER_DRAFTS_KEY)!).length, 5);
  values.set(EARLIER_DRAFTS_KEY, '{broken'); drafts.removeDraft();
  assert.equal(drafts.readDraft(), null, 'a broken list never stands in the way');
});
