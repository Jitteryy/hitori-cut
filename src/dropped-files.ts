type Entry = { isFile: boolean; isDirectory: boolean; fullPath: string; file?(done: (file: File) => void, fail: (error: unknown) => void): void; createReader?(): { readEntries(done: (entries: Entry[]) => void, fail: (error: unknown) => void): void } };
type Dropped = { files: ArrayLike<File>; items?: ArrayLike<{ kind: string; webkitGetAsEntry?(): unknown }> };
const MOST = 1000;

/** Everything that was dropped, folders included. A file from a folder knows its way there, like a file from the folder picker. Call it at once: the browser forgets the drop after the event. */
export function droppedFiles(data: Dropped): Promise<File[]> {
  const entries = Array.from(data.items ?? []).filter(i => i.kind === 'file').map(i => i.webkitGetAsEntry?.() as Entry | null | undefined), plain = Array.from(data.files);
  if (!entries.some(e => e?.isDirectory)) return Promise.resolve(plain);
  const files: File[] = [];
  async function walk(entry: Entry): Promise<void> {
    if (files.length >= MOST) return;
    if (entry.isFile) {
      const file = await new Promise<File>((done, fail) => entry.file!(done, fail)).catch(() => null);
      if (file) files.push(Object.defineProperty(file, 'webkitRelativePath', { configurable: true, value: entry.fullPath.replace(/^\//, '') }));
      return;
    }
    // One answer holds at most a hundred names, an empty one is the end.
    const reader = entry.createReader!();
    for (;;) {
      const next = await new Promise<Entry[]>((done, fail) => reader.readEntries(done, fail)).catch(() => []);
      if (!next.length) return;
      for (const one of next) await walk(one);
    }
  }
  return (async () => { for (const entry of entries) if (entry) await walk(entry); return files; })();
}
