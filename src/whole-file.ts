/** Said about a recording that is only a part of itself. What is there can still be watched and cut. */
export const CUT_SHORT = 'файл обрезан, конец записи не откроется. Скопируй его ещё раз.';

/** Whether the browser can still read a file that was chosen before. Moved, changed or deleted since, it cannot, until the person chooses it again. */
export const readable = (file: Blob): Promise<boolean> => file.slice(0, 1).arrayBuffer().then(() => true, () => false);

/** Whether an MP4 or MOV ends before its own table of contents says: it was copied or came down only in part.
 * The table may stand at the front, then such a file opens like a whole one. Reads a few bytes of every box and no picture. */
export async function cutShort(file: Blob): Promise<boolean> {
  for (let at = 0, boxes = 0; at < file.size && boxes < 20_000; boxes++) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    if (head.byteLength < 8) return false;
    const name = String.fromCharCode(...[4, 5, 6, 7].map(i => head.getUint8(i)));
    if (!(boxes ? /^[ -~]{4}$/ : /^(ftyp|moov|mdat|wide|free|skip|pnot)$/).test(name)) return false;
    let size = head.getUint32(0);
    if (size === 1) { if (head.byteLength < 16) return false; size = Number(head.getBigUint64(8)); }
    if (size < 8) return false; // 0 goes on to the end of the file
    at += size;
    if (at > file.size) return name === 'mdat' || name === 'moof';
  }
  return false;
}
