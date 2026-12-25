import { type Choice, asChoice } from './youtube/keep';

/** What the person asked for with one press. It is kept until it is done or stopped, so a computer that switches off in the middle does not end it. */
export type Wish = {
  kind: 'reel' | 'film'; /** 0 is without an end. */ of: number; /** The press. Everything finished since then belongs to it. */ at: number;
  /** The finished videos by the ids of their records. */ made: string[]; /** Of a film. The reel takes its settings from the kit. */ choice?: Choice; /** The last sign of life. */ beat: number;
  /** So many times it was begun again without a single new video. */ tries: number;
  /** The clips of the video that is being made. */ hand: string[]; /** Clips that were under the hand when it broke more than once: perhaps they are the reason. */ avoid: string[];
};
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const KEY = 'hitori-cut:wish:v1', HOUR = 3_600_000;
/** Older than this it is only offered, not begun by itself. After a week nobody wants it any more. */
const FRESH = 12 * HOUR, OLD = 7 * 24 * HOUR;
/** Something that breaks the page every time must not do it all night. */
export const MAX_TRIES = 5;
export const COUNTDOWN = 10;
const BEAT = 30_000;
/** A page in the background gets its turn once a minute. A longer silence was a sleeping computer. */
const ASLEEP = 180_000;

export function readWish(store: Store | undefined = globalThis.localStorage, now = Date.now()): Wish | null {
  let raw: Record<string, unknown> | null = null;
  try { raw = JSON.parse(store?.getItem(KEY) ?? 'null'); } catch { /* A damaged note is none. */ }
  if (!raw || typeof raw !== 'object' || raw.kind !== 'reel' && raw.kind !== 'film' || !Number.isSafeInteger(raw.of) || Number(raw.of) < 0 || Number(raw.of) > 1000 || !Number.isFinite(raw.beat) || now - Number(raw.beat) > OLD) return null;
  const ids = (value: unknown, most: number) => Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(-most) : [], made = ids(raw.made, 5000);
  if (raw.of && made.length >= Number(raw.of)) return null;
  return { kind: raw.kind, of: Number(raw.of), at: Number(raw.at) > 0 ? Number(raw.at) : Number(raw.beat), made, ...(raw.kind === 'film' ? { choice: asChoice(raw.choice) } : {}), beat: Number(raw.beat), tries: Number.isSafeInteger(raw.tries) && Number(raw.tries) > 0 ? Number(raw.tries) : 0, hand: ids(raw.hand, 40), avoid: ids(raw.avoid, 100) };
}
/** Private browsing may refuse storage. Then the work goes on and only is not remembered. */
export function writeWish(wish: Wish | null, store: Store | undefined = globalThis.localStorage): void { try { if (wish) store?.setItem(KEY, JSON.stringify(wish)); else store?.removeItem(KEY); } catch { /* Only not remembered. */ } }

const clock = (at: number) => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const when = (at: number, now: number) => new Date(at).toDateString() === new Date(now).toDateString() ? `в ${clock(at)}` : `${new Date(at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} в ${clock(at)}`;
/** One short sentence about what happened. */
export function whatHappened({ of, made, beat }: Wish, now: number, discarded = false): string {
  const how = `${discarded ? 'Браузер выгрузил вкладку' : 'Работа оборвалась'} ${when(beat, now)}`;
  return of === 1 ? `${how}, видео не доделано.` : `${how}, готово ${made.length}${of ? ` из ${of}` : ''}.`;
}

export type Offer = { wish: Wish; text: string; /** What comes next, or why it waits. */ next: string; button: string; /** Seconds until it begins by itself. Null waits for a press. */ left: number | null };
export type EnduranceState = { offer: Offer | null; /** What the person should know while the work goes on. */ note: string; /** What is being made for the wish right now. */ doing: Wish['kind'] | null };
export type World = {
  store?: Store; now(): number;
  /** Starts the runner and comes back when all of it is over, one way or another. */
  run(wish: Wish): Promise<unknown>;
  /** Everything of this kind that was finished since then, by the ids of the records. A crash right after the last file loses none. */
  made(kind: Wish['kind'], since: number): readonly string[];
  /** The clips of the video that is being made, and the ones it should rather do without. */
  hand(kind: Wish['kind']): readonly string[]; avoid(kind: Wish['kind'], clips: readonly string[]): void;
  subscribe(kind: Wish['kind'], listener: () => void): () => void;
  /** Holds the work for this tab. Null when another one has it. */
  claim(): Promise<(() => void) | null>; elsewhere(): Promise<boolean>;
  /** Something is being made on this page. */
  busy(): boolean;
  /** This runner has something to do. One that was stopped while a part of it hangs has nothing to do any more, although `run` never comes back. */
  working(kind: Wish['kind']): boolean;
  folder(): Promise<{ ready: boolean } | null>; /** Only inside a click. */ allow(): Promise<boolean>;
  discarded?: boolean;
  every(ms: number, work: () => void): () => void;
};

export function createEndurance(world: World) {
  let state: EnduranceState = { offer: null, note: '', doing: null }, stopCounting = () => {}, running = false;
  const listeners = new Set<() => void>(), set = (patch: Partial<EnduranceState>) => { state = { ...state, ...patch }; for (const tell of listeners) tell(); };
  const withdraw = () => { stopCounting(); stopCounting = () => {}; if (state.offer) set({ offer: null }); };

  const counted = (wish: Wish): string[] => [...new Set([...wish.made, ...world.made(wish.kind, wish.at)])];
  /** Remembers the wish for as long as its work goes on. Only the end of the work or the person takes it away, never the end of the page. */
  async function go(wish: Wish): Promise<void> {
    if (running) return;
    running = true;
    let now: Wish = { ...wish, at: wish.at || world.now(), beat: world.now(), hand: [] }, last = now.beat;
    try {
      withdraw();
      const free = await world.claim();
      // The runner says it in its own words.
      if (!free) { await world.run(now); return; }
      const keep = () => writeWish(now = { ...now, beat: world.now() }, world.store);
      set({ note: '', doing: now.kind }); keep();
      if (now.avoid.length) world.avoid(now.kind, now.avoid);
      const deaf = world.subscribe(now.kind, () => {
        const made = counted(now), hand = world.hand(now.kind);
        if (made.length > now.made.length) now = { ...now, made, tries: 0, hand: [...hand] }; else if (hand.join() !== now.hand.join()) now = { ...now, hand: [...hand] }; else return;
        keep();
      });
      const still = world.every(BEAT, () => { const at = world.now(); if (at - last > ASLEEP) set({ note: `Ноутбук спал с ${clock(last)} до ${clock(at)}, работа продолжается.` }); last = at; keep(); });
      let hears = () => {};
      const over = new Promise<void>(done => { let begun = false; hears = world.subscribe(now.kind, () => { if (world.working(now.kind)) begun = true; else if (begun) done(); }); });
      try { await Promise.race([world.run(now), over]); } finally { hears(); deaf(); still(); writeWish(null, world.store); set({ note: '', doing: null }); free(); }
    } finally { running = false; }
  }
  /** Goes on with what was left. After a press the browser may ask for the folder again. */
  async function resume(pressed: boolean): Promise<void> {
    const wish = state.offer?.wish;
    if (!wish || world.busy()) return;
    stopCounting();
    if (pressed) { const folder = await world.folder().catch(() => null); if (folder && !folder.ready) await world.allow().catch(() => false); }
    // Two tabs that were opened together count together, and one of them is first.
    else if (await world.elsewhere()) return withdraw();
    // Once may be the plug. The second time in a row the same clips are not tried again.
    await go({ ...wish, tries: pressed ? 0 : wish.tries + 1, avoid: wish.tries ? [...new Set([...wish.avoid, ...wish.hand])] : wish.avoid });
  }
  return {
    get: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: (wish: Pick<Wish, 'kind' | 'of' | 'choice'>): Promise<void> => go({ ...wish, at: 0, made: [], beat: 0, tries: 0, hand: [], avoid: [] }),
    /** Once, when the page opens. */
    async look(): Promise<void> {
      const left = readWish(world.store, world.now()), wish = left && { ...left, made: counted(left) };
      if (!wish || running || await world.elsewhere()) return;
      // It broke after the very last file.
      if (wish.of && wish.made.length >= wish.of) return writeWish(null, world.store);
      const now = world.now(), folder = await world.folder().catch(() => null), text = whatHappened(wish, now, world.discarded);
      if (running || world.busy()) return;
      if (folder && !folder.ready) return set({ offer: { wish, text, next: 'Нажми, и браузер ещё раз спросит про папку.', button: 'Разрешить папку и продолжить', left: null } });
      if (wish.tries >= MAX_TRIES) return set({ offer: { wish, text, next: 'Обрывается раз за разом, поэтому сам не начинаю.', button: 'Продолжить', left: null } });
      if (now - wish.beat > FRESH) return set({ offer: { wish, text, next: '', button: 'Продолжить', left: null } });
      const until = now + COUNTDOWN * 1000, offer = (left: number | null): Offer => ({ wish, text, next: left === null ? '' : `Продолжу через ${left} с.`, button: left === null ? 'Продолжить' : 'Продолжить сейчас', left });
      set({ offer: offer(COUNTDOWN) });
      stopCounting = world.every(1000, () => {
        // The person began something else. That goes first, and the offer waits for a press.
        if (world.busy()) { stopCounting(); set({ offer: offer(null) }); return; }
        const left = Math.ceil((until - world.now()) / 1000);
        if (left > 0) set({ offer: offer(left) }); else void resume(false);
      });
    },
    resume: () => resume(true),
    /** «Не продолжать». */
    refuse(): void { withdraw(); void world.elsewhere().then(other => { if (!other && !running) writeWish(null, world.store); }); },
  };
}
export type Endurance = ReturnType<typeof createEndurance>;
