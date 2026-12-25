import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAutosave, createDraftStorage, EARLIER_DRAFTS_KEY, DRAFT_MAX_BYTES, DRAFT_STORAGE_KEY, type DraftStorage, openingOver } from '../src/draft';
import type { VideoSource } from '../src/contracts';
import { fullVideoSegments } from '../src/full-video';
import { DEFAULT_SETTINGS, parseProject, serializeProject } from '../src/project';

const projectJson = () => serializeProject([], [], { ...DEFAULT_SETTINGS }, null);
/** A montage of these recordings, told by its tempo. */
const montage = (bpm: number, ...names: string[]) => {
  const sources = names.map(name => ({ id: name, name, file: { size: 1, lastModified: 0 }, duration: 5, candidates: [] })) as unknown as VideoSource[];
  return serializeProject(sources, fullVideoSegments(sources), { ...DEFAULT_SETTINGS, bpm }, null);
};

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

test('two tabs with montages of their own do not write over each other', () => {
  const { storage, values } = fixture(), titled = (text: string) => serializeProject([], [], { ...DEFAULT_SETTINGS, introTitle: { enabled: true, text } }, null);
  const waiting = () => (JSON.parse(values.get(EARLIER_DRAFTS_KEY) ?? '[]') as string[]).map(text => JSON.parse(text).project.settings.introTitle.text);
  const old = createDraftStorage(storage), fresh = createDraftStorage(storage);
  old.readDraft(); fresh.readDraft();
  old.writeDraft(titled('старая вкладка'), null); fresh.writeDraft(titled('новая вкладка'), null);
  assert.deepEqual(waiting(), ['старая вкладка']);
  // They take turns: each of them stands there once, as it was last.
  for (let turn = 0; turn < 9; turn++) { old.writeDraft(titled('старая ' + turn), null); fresh.writeDraft(titled('новая ' + turn), null); }
  assert.deepEqual(waiting(), ['старая 8']);
  const later = createDraftStorage(storage);
  assert.equal(later.readDraft()?.project.settings.introTitle?.text, 'новая 8');
  later.writeDraft(titled('новая, дальше'), null);assert.deepEqual(waiting(), ['старая 8'], 'whoever opened a draft goes on with it');
  later.removeDraft();assert.equal(later.readDraft()?.project.settings.introTitle?.text, 'старая 8');
});

test('a tab that is loaded again offers its own montage, also when another tab has written since', () => {
  const { storage } = fixture(), session = fixture().storage, bpm = (draft: ReturnType<ReturnType<typeof createDraftStorage>['readDraft']>) => draft?.project.settings.bpm;
  const first = createDraftStorage(storage, session), other = createDraftStorage(storage, fixture().storage);
  assert.equal(first.readOwn(), null);other.readOwn();
  first.writeDraft(montage(100, 'one'), null);other.writeDraft(montage(120, 'two'), null);
  const again = createDraftStorage(storage, session), own = again.readOwn()!;
  assert.deepEqual([bpm(own), own.aside], [100, true]);
  // New work begins without an answer: all three stay.
  again.writeDraft(montage(140, 'three'), null);
  const kept = createDraftStorage(storage, session);
  assert.equal(kept.readOwn(), null, 'its own is the last one and needs no search');
  assert.deepEqual([bpm(kept.readDraft()), bpm(kept.readAside())], [140, 120]);kept.dropAside();assert.equal(bpm(kept.readAside()), 100);
  assert.equal(createDraftStorage(storage, null).readOwn(), null, 'a browser that keeps nothing for a tab offers the last montage');
  // Loaded again and again without an answer: the question stays the same.
  const day = fixture(), page = fixture().storage, mine = createDraftStorage(day.storage, page), theirs = createDraftStorage(day.storage, fixture().storage);
  mine.readOwn();theirs.readOwn();mine.writeDraft(montage(100, 'one'), null);theirs.writeDraft(montage(120, 'two'), null);
  for (let time = 0; time < 4; time++) assert.equal(bpm(createDraftStorage(day.storage, page).readOwn()), 100, 'loaded again ' + (time + 1));
  assert.match(readFileSync('src/main.tsx', 'utf8'), /let draft=readOwn\(\)\?\?readDraft\(\);/);
});

test('a montage thrown away in another tab is kept once more by the tab in which it is still open', () => {
  const { storage, values } = fixture(), open = createDraftStorage(storage), other = createDraftStorage(storage);
  const kept = () => { const later = createDraftStorage(storage); return [later.readDraft(), later.readAside()].map(draft => draft?.project.settings.bpm); };
  open.writeDraft(montage(100, 'one', 'two'), null);
  open.leaveDraft();assert.deepEqual(kept(), [100, undefined], 'it is here already, nothing to add');
  other.readDraft();other.removeDraft();assert.deepEqual([...values.keys()], [], 'the bin has taken the only copy');
  open.leaveDraft();assert.deepEqual(kept().slice(0, 1), [100]);
  // The other tab has begun something else since: its montage stays the last one.
  other.readDraft();other.removeDraft();other.writeDraft(montage(120, 'three'), null);
  open.leaveDraft();open.leaveDraft();assert.deepEqual(kept(), [120, 100]);
  // The montage went on in the other tab, with a recording less: the old state of it is no work of its own.
  other.dropAside();values.clear();open.writeDraft(montage(100, 'one', 'two'), null);
  other.readDraft();other.writeDraft(montage(130, 'two'), null);
  open.leaveDraft();assert.deepEqual(kept(), [130, undefined]);
  // A tab that has written nothing has nothing to keep.
  values.clear();createDraftStorage(storage).leaveDraft();assert.deepEqual([...values.keys()], []);
});

test('a change is written after a pause, at once when a job begins, and when the page is left', async () => {
  const page = new EventTarget(), said: string[] = [], watch = createAutosave(page as never, () => { said.push('left'); }, 25);
  const save = (name: string, done = true) => () => { said.push(name); return done; }, leave = () => page.dispatchEvent(new Event('pagehide')), pause = () => new Promise(next => setTimeout(next, 60));
  const told = () => said.splice(0);
  // Export is pressed right after a change: it may run for minutes, and the browser may not live to its end.
  watch(false, save('changed'), false)();let off = watch(true, null, false);assert.deepEqual(told(), ['changed']);
  leave();assert.deepEqual(told(), ['left'], 'while a job runs the desk may be half of another montage, the last draft is looked after all the same');
  off();off = watch(false, save('after the job'), false);assert.deepEqual(told(), []);await pause();assert.deepEqual(told(), ['after the job']);
  leave();assert.deepEqual(told(), ['left'], 'nothing new is not written over what a newer tab has kept');
  off();off = watch(true, null, false);assert.deepEqual(told(), [], 'nor when a job begins');
  off();off = watch(false, save('left at once'), false);leave();assert.deepEqual(told(), ['left at once']);
  off();off = watch(false, save('project'), true);await pause();leave();assert.deepEqual(told(), ['project', 'project'], 'the place in a saved project is written on leaving');
  off();off = watch(false, save('refused', false), false);await pause();leave();assert.deepEqual(told(), ['refused', 'refused']);
  off();leave();await pause();assert.deepEqual(told(), []);
  const text = readFileSync('src/main.tsx', 'utf8');assert.match(text, /return autosave\(busy,busy\?null:save,!!activeProject\);/);
});

test('a new montage of the same recording is not the old one gone on: that one is kept by its own tab', () => {
  const { storage, values } = fixture(), kept = () => { const later = createDraftStorage(storage); return [later.readDraft(), later.readAside()].map(draft => draft?.project.settings.bpm); };
  const open = createDraftStorage(storage), other = createDraftStorage(storage);
  open.writeDraft(montage(100, 'game'), null);
  // The other tab throws it away and begins another one of the same recording.
  other.readDraft();other.removeDraft();other.writeDraft(montage(120, 'game'), null);
  open.leaveDraft();assert.deepEqual(kept(), [120, 100]);
  // The same when it was not closed but looked at the page once more: it says that the draft is kept, so it has to be.
  values.clear();open.writeDraft(montage(100, 'game'), null);other.readDraft();other.removeDraft();other.writeDraft(montage(121, 'game'), null);
  open.writeDraft(montage(100, 'game'), null);assert.deepEqual(kept(), [100, 121]);
  // Put aside for the work of the other tab and thrown away there.
  values.clear();const second = createDraftStorage(storage);open.writeDraft(montage(101, 'game', 'win'), null);
  second.readDraft();second.putAside();second.writeDraft(montage(130, 'game'), null);second.dropAside();
  open.leaveDraft();assert.deepEqual(kept(), [130, 101]);
  // Put aside and opened there after all: that goes on with it, also in a third tab.
  values.clear();const third = createDraftStorage(storage), fourth = createDraftStorage(storage);open.writeDraft(montage(102, 'game', 'win'), null);
  third.readDraft();third.putAside();third.writeDraft(montage(140, 'other'), null);third.dropAside(true);third.writeDraft(montage(141, 'game'), null);
  open.leaveDraft();assert.deepEqual(kept(), [141, undefined]);
  fourth.readDraft();fourth.writeDraft(montage(142, 'game', 'win'), null);open.leaveDraft();assert.deepEqual(kept(), [142, undefined]);
  // Then the desk is cleared or another project opened there: what comes after that is new work.
  fourth.beginDraft();fourth.writeDraft(montage(143, 'game'), null);open.leaveDraft();assert.deepEqual(kept(), [143, 102]);
  const page = readFileSync('src/main.tsx', 'utf8');
  assert.match(page, /if\(!busy&&!sources\.length&&!pending\)\{beginDraft\(\);return;\}/);assert.match(page, /function connectProject[\s\S]*?beginDraft\(\);[\s\S]*?function answerDraft\(opened=true\)/);
  assert.match(page, /draftAside\.current\)answerDraft\(false\);else\{removeDraft\(\);/, 'thrown away is not opened');
});

test('a saved project left open in an old tab hides nothing, and the answer goes to the right montage', () => {
  const { storage } = fixture(), id = '12345678-1234-1234-1234-123456789abc', saved = { id, revision: id, unchanged: true, position: 4 };
  const tempo = (draft: ReturnType<ReturnType<typeof createDraftStorage>['readDraft']>) => draft?.project.settings.bpm;
  const old = createDraftStorage(storage), fresh = createDraftStorage(storage);
  old.writeDraft(montage(100, 'a'), null, saved); fresh.readDraft(); fresh.writeDraft(montage(120, 'b'), null);
  old.writeDraft(montage(100, 'a'), null, saved); // it is closed and leaves its place in the project
  const next = createDraftStorage(storage);
  assert.equal(next.readDraft()?.linked?.unchanged, true);
  assert.equal(tempo(next.readAside()), 120); assert.equal(next.readAside()?.aside, true);
  // Another tab puts its own on top before the person answers.
  next.writeDraft(montage(130, 'c'), null); old.writeDraft(montage(101, 'a'), null);
  next.dropAside();
  const last = createDraftStorage(storage); assert.equal(tempo(last.readDraft()), 101); assert.equal(tempo(last.readAside()), 130);
});

test('what another tab has kept since the question was asked is not thrown away with the answer', () => {
  const { storage, values } = fixture(), titled = (text: string) => serializeProject([], [], { ...DEFAULT_SETTINGS, introTitle: { enabled: true, text } }, null);
  const text = (draft: ReturnType<ReturnType<typeof createDraftStorage>['readDraft']>) => draft?.project.settings.introTitle?.text, id = '12345678-1234-1234-1234-123456789abc';
  const old = createDraftStorage(storage), fresh = createDraftStorage(storage);
  old.writeDraft(titled('вчера'), null);assert.equal(text(fresh.readDraft()), 'вчера');
  old.writeDraft(titled('вчера и дальше'), null); // the old tab goes on while the new one asks
  fresh.removeDraft();assert.equal(text(fresh.readDraft()), 'вчера и дальше', 'the newer one is offered next');
  old.writeDraft(titled('ещё дальше'), null);
  fresh.putAside(); fresh.writeDraft(titled('новый'), null); fresh.dropAside();
  assert.equal(text(fresh.readDraft()), 'новый');assert.equal(text(fresh.readAside()), 'ещё дальше');
  // The old tab opens a saved project and is closed: only the last state of the new one is left.
  old.writeDraft(titled('проект'), null, { id, revision: id, unchanged: true, position: 0 });
  fresh.writeDraft(titled('новый, дальше'), null);
  assert.equal(text(fresh.readDraft()), 'новый, дальше');assert.equal(fresh.readAside(), null);assert.equal(values.has(EARLIER_DRAFTS_KEY), false);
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
