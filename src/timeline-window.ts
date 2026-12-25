type Piece = {start:number; duration:number};

/** Show only the material in this viewport. Unlike an edit, slivers are valid here. */
export function visiblePieces<T extends Piece>(pieces:T[], from:number, to:number):T[] {
  const visible:T[] = [];
  let cursor = 0;
  for (const piece of pieces) {
    const stop = cursor + piece.duration;
    if (cursor >= to) break;
    if (stop > from) {
      const left = Math.max(from, cursor), right = Math.min(to, stop);
      visible.push(left === cursor && right === stop ? piece : {
        ...piece, start:piece.start + (left - cursor), duration:right - left,
      });
    }
    cursor = stop;
  }
  return visible;
}

export function windowStart(center:number, span:number, total:number) {
  return Math.max(0, Math.min(total - span, center - span / 2));
}
