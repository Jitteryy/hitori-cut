/** Gathers a file that is written out of order as pieces the browser may keep on the disk. Later bytes win. */
export function createParts() {
  let parts: { start: number; blob: Blob }[] = [];
  return {
    write(position: number, data: Uint8Array<ArrayBuffer>): void {
      if (!data.byteLength) return;
      const end = position + data.byteLength, kept: typeof parts = [];
      for (const { start, blob } of parts) {
        if (start < position) kept.push({ start, blob: blob.slice(0, Math.min(blob.size, position - start)) });
        if (start + blob.size > end) kept.push({ start: Math.max(start, end), blob: blob.slice(Math.max(0, end - start)) });
      }
      parts = [...kept, { start: position, blob: new Blob([data]) }].sort((a, b) => a.start - b.start);
    },
    finish(): Blob {
      let end = 0;
      for (const { start, blob } of parts) { if (start !== end) throw new Error('В готовом файле не хватает куска. Попробуй ещё раз.'); end += blob.size; }
      return new Blob(parts.map(part => part.blob), { type: 'video/mp4' });
    },
  };
}
