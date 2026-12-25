/** Where the site keeps its small notes: settings, and what was made. */
export type SiteStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const notes = new Map<string, string>();
/** Remembers until the page is closed. A writing still ends like one on a full disk: whoever promises to keep something has to say that it was not kept. */
const page: SiteStore = {
  getItem: key => notes.get(key) ?? null,
  setItem(key, value) { notes.set(key, value); throw new DOMException('This browser lets the site save nothing.', 'SecurityError'); },
  removeItem: key => { notes.delete(key); },
};
/**
 * For default parameters: they are worked out before the `try` of their function, so `localStorage` itself must not stand there. A browser can forbid
 * a site to save data, by the person's choice, a rule of a company or an extension, and then the very name throws. In some apps with a browser inside it is null.
 */
export function siteStore(): SiteStore | undefined {
  try { return globalThis.localStorage === null ? page : globalThis.localStorage; } catch { return page; }
}
