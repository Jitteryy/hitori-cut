/** Covers of the finished films, for the list and for a second download. Small pictures, only the newest ones. */
const DATABASE = 'hitori-cut-covers', STORE = 'covers', MOST = 16;
type Row = { id: string; at: number; type: string; bytes: ArrayBuffer };
const wait = <T,>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
async function inside<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => { opening.result.createObjectStore(STORE, { keyPath: 'id' }); };
  const base = await wait(opening);
  try {
    const transaction = base.transaction(STORE, mode), finished = new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = transaction.onabort = () => reject(transaction.error); });
    const [result] = await Promise.all([work(transaction.objectStore(STORE)), finished]);
    return result;
  } finally { base.close(); }
}
export async function keepCover(id: string, cover: Blob): Promise<void> {
  const row: Row = { id, at: Date.now(), type: cover.type || 'image/jpeg', bytes: await cover.arrayBuffer() };
  await inside('readwrite', async store => {
    await wait(store.put(row));
    const rows = await wait(store.getAll()) as Row[];
    for (const old of rows.sort((a, b) => a.at - b.at).slice(0, -MOST)) await wait(store.delete(old.id));
  });
}
/** Null when there is none any more. */
export async function loadCover(id: string): Promise<Blob | null> {
  try { const row = await inside('readonly', store => wait(store.get(id))) as Row | undefined; return row ? new Blob([row.bytes], { type: row.type }) : null; } catch { return null; }
}
