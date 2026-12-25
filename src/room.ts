/** How much fits on the disk. What the browser tells about free space is a made-up number, so the disk itself is asked: a file is stretched to the wanted size and thrown away at once. */
type Folder = Pick<FileSystemDirectoryHandle, 'getFileHandle' | 'removeEntry'>;
const MB = 1_000_000;
/** Everything that is downloaded for one video lies on the disk as well. */
export const NEED = { film: { best: 1050 * MB, light: 600 * MB, originals: 1000 * MB }, reel: { video: 80 * MB, originals: 500 * MB } };
/** The most that is asked for at once: a disk of an old format takes no file over 4 GB. */
export const MOST = 3;

/** Holds so many bytes until the returned function is called. Null when there is no room for them. */
export async function reserve(folder: Folder, bytes: number): Promise<(() => Promise<void>) | null> {
  const name = `hitori-cut-${Math.random().toString(36).slice(2, 10)}.tmp`, file = await folder.getFileHandle(name, { create: true });
  let out: FileSystemWritableFileStream | undefined;
  const end = async () => { await out?.abort().catch(() => {}); await folder.removeEntry(name).catch(() => {}); };
  try { out = await file.createWritable(); await out.truncate(bytes); return end; }
  catch (error) { await end(); if (['NotAllowedError', 'SecurityError', 'NotFoundError', 'TypeError'].includes((error as Error)?.name)) throw error; return null; }
}
/**
 * How many more videos fit, at most `MOST`; Infinity when nobody can tell. With a folder of the person a finished video lies only there, and inside
 * the page there is one for as long as it is being made. Without a folder every one stays inside. Both may be the same disk, so the first is held while the second is asked.
 */
export async function roomFor(video: number, originals: number, inside: () => Promise<Folder>, own: Folder | null): Promise<number> {
  const count = async (folder: Folder, extra: number) => { for (let n = MOST; n; n--) { const end = await reserve(folder, extra + n * video); if (end) { await end(); return n; } } return 0; };
  try {
    const place = await inside();
    if (!own) return await count(place, video + originals);
    const end = await reserve(place, video + originals);
    if (!end) return 0;
    try { return await count(own, 0); } finally { await end(); }
  } catch { return Infinity; }
}
/** `shelf` means that it is not the disk that is full but «Мои видео», which take no more than a few films. */
export type Room = { fits: number; shelf?: boolean };
/** Without a folder the shelf fills up first. */
export const tighter = (disk: number, shelf: number | null): Room => shelf !== null && shelf < Math.min(disk, MOST) ? { fits: Math.max(0, shelf), shelf: true } : { fits: disk };
const gigabytes = (bytes: number) => (Math.ceil(bytes / 1e8) / 10).toFixed(1).replace('.', ',').replace(',0', '');
export const noRoom = (bytes: number, shelf?: boolean): string => shelf ? 'В «Моих видео» кончилось место. Выбери папку для готовых видео или удали старые, потом нажми ещё раз.' : `На диске мало места: нужно примерно ${gigabytes(bytes)} ГБ. Освободи его и нажми ещё раз.`;
/** Said while there is still time to do something. Nothing as long as there is enough for what is left to make; `left` is 0 without an end. */
export const roomNote = ({ fits, shelf }: Room, left: number): string => fits < MOST && (!left || fits < left) ? shelf ? `Без папки места осталось на ${fits} видео.` : `Места на диске осталось на ${fits} видео.` : '';
