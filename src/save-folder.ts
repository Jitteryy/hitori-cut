/** Where finished videos go by themselves. The person shows the folder once; the browser keeps the handle, the site never learns the path. */
export type Finished = { name: string; blob: Blob };
/** `ready` is false after a restart of the browser: then one click has to allow the folder again. */
export type Folder = { name: string; ready: boolean };

type Permission = { queryPermission?(mode: { mode: 'readwrite' }): Promise<PermissionState>; requestPermission?(mode: { mode: 'readwrite' }): Promise<PermissionState> };
export type Handle = FileSystemDirectoryHandle & Permission;
export type FolderStore = { read(): Promise<Handle | null>; write(handle: Handle | null): Promise<void> };
type Picker = (options: { id: string; mode: 'readwrite'; startIn: 'videos' }) => Promise<Handle>;

const DATABASE = 'hitori-cut-folder', STORE = 'handles', KEY = 'finished';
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

export function createSaveFolder(store: FolderStore = browserStore()) {
  const allowed = async (handle: Handle) => (await handle.queryPermission?.({ mode: 'readwrite' }) ?? 'granted') === 'granted';
  const read = () => store.read().catch(() => null);
  const taken = async (folder: FileSystemDirectoryHandle, name: string) => {
    try { await folder.getFileHandle(name); return true; }
    catch (error) { if ((error as Error)?.name === 'NotFoundError') return false; if ((error as Error)?.name === 'TypeMismatchError') return true; throw error; }
  };
  return {
    async state(): Promise<Folder | null> { const handle = await read(); return handle && { name: handle.name, ready: await allowed(handle).catch(() => false) }; },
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
    /** Puts the files of one video there, into a folder of their own when `inside` is given. Nothing that lies there is ever replaced. Returns where they are. */
    async save(files: readonly Finished[], inside?: string): Promise<string> {
      const root = await read();
      if (!root) throw new Error('Папка для готовых видео не выбрана.');
      if (!await allowed(root)) throw new Error(`Браузер просит ещё раз разрешить папку «${root.name}».`);
      try {
        let folder: FileSystemDirectoryHandle = root, path = root.name;
        if (inside) {
          const wanted = fileName(inside);
          let n = 1;
          // A folder with this name may hold an earlier video.
          for (; n < 1000; n++) { try { await root.getDirectoryHandle(numbered(wanted, n)); } catch (error) { if ((error as Error)?.name === 'NotFoundError') break; if ((error as Error)?.name !== 'TypeMismatchError') throw error; } }
          folder = await root.getDirectoryHandle(numbered(wanted, n), { create: true });
          path += '/' + numbered(wanted, n);
        }
        for (const file of files) {
          const wanted = fileName(file.name);
          let n = 1;
          while (await taken(folder, numbered(wanted, n))) n++;
          const out = await (await folder.getFileHandle(numbered(wanted, n), { create: true })).createWritable();
          try { await out.write(file.blob); await out.close(); }
          catch (error) { await out.abort().catch(() => {}); await folder.removeEntry(numbered(wanted, n)).catch(() => {}); throw error; }
        }
        return path;
      } catch (error) {
        const name = (error as Error)?.name;
        throw new Error(name === 'QuotaExceededError' ? 'На диске не хватает места.' : name === 'NotFoundError' ? `Папки «${root.name}» больше нет. Выбери другую.` : `В папку «${root.name}» не записалось. Выбери её ещё раз.`, { cause: error });
      }
    },
  };
}
export const saveFolder = createSaveFolder();
