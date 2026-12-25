/** Where finished videos go by themselves. The person shows the folder once; the browser keeps the handle, the site never learns the path. */
export type Finished = { name: string; blob: Blob };
/** `ready` is false after a restart of the browser: then one click has to allow the folder again. `gone` means that it was deleted, renamed or unplugged. */
export type Folder = { name: string; ready: boolean; gone?: true };

type Permission = { queryPermission?(mode: { mode: 'readwrite' }): Promise<PermissionState>; requestPermission?(mode: { mode: 'readwrite' }): Promise<PermissionState> };
export type Handle = FileSystemDirectoryHandle & Permission;
export type FolderStore = { read(): Promise<Handle | null>; write(handle: Handle | null): Promise<void> };
/** Where the files of one video lie, and the way to open the video itself there again, so that no second copy is needed. `add` puts more files beside it. */
export type Placed = { path: string; video?: FileSystemFileHandle; add?(files: readonly Finished[]): Promise<void> };
type Notes = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Picker = (options: { id: string; mode: 'readwrite'; startIn: 'videos' }) => Promise<Handle>;

const DATABASE = 'hitori-cut-folder', STORE = 'handles', KEY = 'finished', WRITING = 'hitori-cut:folder-writing:v1';
const picker = () => (globalThis as { showDirectoryPicker?: Picker }).showDirectoryPicker;
/** Chrome and Edge on a computer. Elsewhere the finished video is downloaded as usual. */
export const canSaveToFolder = (): boolean => typeof picker() === 'function';

function browserStore(): FolderStore {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const base = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = base.transaction(STORE, mode), request = work(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
      });
    } finally { base.close(); }
  };
  return {
    read: async () => await run('readonly', s => s.get(KEY)) as Handle | undefined ?? null,
    write: async handle => { await run<unknown>('readwrite', s => (handle ? s.put(handle, KEY) : s.delete(KEY)) as IDBRequest<unknown>); },
  };
}

/** Windows refuses these characters, and a name that ends with a dot or a space. */
export const fileName = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '') || 'Видео';
/** `Ролик.mp4`, then `Ролик (2).mp4`. */
export const numbered = (name: string, n: number): string => n < 2 ? name : /\.[^.]+$/.test(name) ? name.replace(/(\.[^.]+)$/, ` (${n})$1`) : `${name} (${n})`;

export function createSaveFolder(store: FolderStore = browserStore(), notes: Notes | undefined = globalThis.localStorage) {
  /** What is being written right now. If the computer goes off in the middle, the next visit knows which halves are ours. */
  const note = (value: { root: string; inside?: string; files: string[] } | null) => { try { if (value) notes?.setItem(WRITING, JSON.stringify(value)); else notes?.removeItem(WRITING); } catch { /* Then a half file stays. */ } };
  const allowed = async (handle: Handle) => (await handle.queryPermission?.({ mode: 'readwrite' }) ?? 'granted') === 'granted';
  const read = () => store.read().catch(() => null);
  /** The handle outlives the folder, so somebody has to look. */
  const gone = async (handle: Handle) => { try { for await (const _ of (handle as unknown as { keys?(): AsyncIterable<string> }).keys?.() ?? []) break; return false; } catch (error) { return (error as Error)?.name === 'NotFoundError'; } };
  const taken = async (folder: FileSystemDirectoryHandle, name: string) => {
    try { await folder.getFileHandle(name); return true; }
    catch (error) { if ((error as Error)?.name === 'NotFoundError') return false; if ((error as Error)?.name === 'TypeMismatchError') return true; throw error; }
  };
  return {
    async state(): Promise<Folder | null> { const handle = await read(), ready = !!handle && await allowed(handle).catch(() => false); return handle && { name: handle.name, ready, ...(ready && await gone(handle) ? { gone: true as const } : {}) }; },
    /** Only inside a click. Null when the person closed the window without choosing. */
    async choose(): Promise<Folder | null> {
      let handle: Handle;
      try { handle = await picker()!({ id: 'hitori-finished', mode: 'readwrite', startIn: 'videos' }); }
      catch (error) { if ((error as Error)?.name === 'AbortError') return null; throw new Error('Эту папку браузер не открыл. Выбери другую, например новую папку в «Видео».'); }
      await store.write(handle);
      return { name: handle.name, ready: true };
    },
    /** Only inside a click: the browser asks whether the site may still write there. */
    async allow(): Promise<boolean> { const handle = await read(); return !!handle && (await allowed(handle) || await handle.requestPermission?.({ mode: 'readwrite' }) === 'granted'); },
    async forget(): Promise<void> { await store.write(null); },
    /** The folder itself when it is there and may be written to without a question. */
    async open(): Promise<FileSystemDirectoryHandle | null> { const handle = await read(); return handle && await allowed(handle).catch(() => false) && !await gone(handle) ? handle : null; },
    /** Removes what a crash left half written: empty files, the browser's own temporary ones, and the folder if nothing else is in it. A whole file is never touched. */
    async sweep(): Promise<void> {
      let left: { root?: unknown; inside?: unknown; files?: unknown };
      try { left = JSON.parse(notes?.getItem(WRITING) ?? 'null'); } catch { return note(null); }
      if (!left || typeof left.root !== 'string' || !Array.isArray(left.files)) return;
      const root = await read();
      if (root && root.name !== left.root) return note(null);
      if (!root || !await allowed(root).catch(() => false)) return;
      try {
        const folder = typeof left.inside === 'string' ? await root.getDirectoryHandle(left.inside) : root;
        for (const name of left.files) if (typeof name === 'string') {
          await folder.removeEntry(name + '.crswap').catch(() => {});
          const file = await folder.getFileHandle(name).then(h => h.getFile(), () => null);
          if (file && !file.size) await folder.removeEntry(name).catch(() => {});
        }
        // Refused by the browser as long as anything is in it.
        if (typeof left.inside === 'string') await root.removeEntry(left.inside).catch(() => {});
      } catch { /* It is gone already. */ }
      note(null);
    },
    async save(files: readonly Finished[], inside?: string): Promise<string> { return (await this.place(files, inside)).path; },
    /** Puts the files of one video there, the video first, into a folder of their own when `inside` is given. Nothing that lies there is ever replaced. */
    async place(files: readonly Finished[], inside?: string): Promise<Placed> {
      const root = await read();
      if (!root) throw new Error('Папка для готовых видео не выбрана.');
      if (!await allowed(root)) throw new Error(`Браузер просит ещё раз разрешить папку «${root.name}».`);
      let folder: FileSystemDirectoryHandle = root, path = root.name;
      const said = (error: unknown) => {
        const name = (error as Error)?.name;
        return new Error(name === 'QuotaExceededError' ? 'На диске не хватает места.' : name === 'NotFoundError' ? `Папки «${root.name}» больше нет. Выбери другую.` : `В папку «${root.name}» не записалось. Выбери её ещё раз.`, { cause: error });
      };
      const put = async (list: readonly Finished[]): Promise<FileSystemFileHandle | undefined> => {
        const written: string[] = [];
        let first: FileSystemFileHandle | undefined;
        try {
          for (const file of list) {
            const wanted = fileName(file.name);
            let n = 1;
            while (await taken(folder, numbered(wanted, n))) n++;
            written.push(numbered(wanted, n)); note({ root: root.name, ...(folder === root ? {} : { inside: folder.name }), files: written });
            const place = await folder.getFileHandle(numbered(wanted, n), { create: true }), out = await place.createWritable();
            first ??= place;
            try { await out.write(file.blob); await out.close(); }
            catch (error) { await out.abort().catch(() => {}); await folder.removeEntry(numbered(wanted, n)).catch(() => {}); throw error; }
          }
          return first;
        } catch (error) { throw said(error); } finally { note(null); }
      };
      try {
        if (inside) {
          const wanted = fileName(inside);
          let n = 1;
          // A folder with this name may hold an earlier video.
          for (; n < 1000; n++) { try { await root.getDirectoryHandle(numbered(wanted, n)); } catch (error) { if ((error as Error)?.name === 'NotFoundError') break; if ((error as Error)?.name !== 'TypeMismatchError') throw error; } }
          folder = await root.getDirectoryHandle(numbered(wanted, n), { create: true });
          path += '/' + numbered(wanted, n);
        }
      } catch (error) { throw said(error); }
      try { return { path, video: await put(files), add: async more => { await put(more); } }; }
      // An empty folder is of no use. The browser refuses when anything lies in it.
      catch (error) { if (folder !== root) await root.removeEntry(folder.name).catch(() => {}); throw error; }
    },
  };
}
export const saveFolder = createSaveFolder();
