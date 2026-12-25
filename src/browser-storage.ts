/** The storage of this browser, or nothing where it is refused: with all cookies blocked even touching it throws. */
export const browserStorage = (): Storage | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };
